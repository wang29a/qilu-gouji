import {
  applyAction,
  chooseBotAction,
  createMatchState,
  botPauseMs,
  projectStateForSeat,
  teamOf,
  type GameState,
} from '@gouji/engine';
import { AVATAR_COUNT, BOT_PROFILES, BOT_TURN_SECONDS, DEFAULT_BOT_LEVEL, type BotLevel, type BotTurnSeconds } from '@gouji/shared';
import type {
  GameAction,
  PublicGameEvent,
  RoomSeatMember,
  RoomSnapshot,
  RuleConfig,
  S2CMessage,
  SeatIndex,
  TributeRequirement,
} from '@gouji/shared';
import { ReplayRecorder } from './ReplayRecorder.js';
import { randomUUID } from 'node:crypto';
import type { AppDb } from '../db/schema.js';

export type SendToPlayerFn = (playerId: string, msg: S2CMessage) => void;

export class GameRoom {
  public readonly roomId: string;
  public name: string;
  public hostId: string;
  public rules: RuleConfig;
  public status: 'WAITING' | 'PLAYING' = 'WAITING';
  public seats: RoomSeatMember[];

  private matchState: GameState | null = null;
  private replay?: ReplayRecorder;
  private roundNumber = 0;
  private lastTributes: TributeRequirement[] = [];
  private seq = 0;
  private deadlineMs: number | null = null;
  // A human keeps the original budget even while a faster trustee timer runs.
  private decisionDeadlineMs: number | null = null;
  private pause: { since: number; remaining: number } | null = null;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private humanTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    roomId: string,
    name: string,
    hostId: string,
    rules: RuleConfig,
    private db: AppDb,
    private sendToPlayer: SendToPlayerFn,
    public readonly botLevel: BotLevel = DEFAULT_BOT_LEVEL,
    public readonly botTurnSeconds: BotTurnSeconds = BOT_TURN_SECONDS.default
  ) {
    this.roomId = roomId;
    this.name = name;
    this.hostId = hostId;
    this.rules = rules;
    this.seats = [0, 1, 2, 3, 4, 5].map((s) => ({
      seat: s as SeatIndex,
      team: teamOf(s as SeatIndex),
      playerId: null,
      nickname: null,
      isBot: false,
      ready: false,
      connected: false,
    }));
  }

  public getSnapshot(): RoomSnapshot {
    return {
      roomId: this.roomId,
      name: this.name,
      hostId: this.hostId,
      status: this.status,
      rules: this.rules,
      botLevel: this.botLevel,
      botTurnSeconds: this.botTurnSeconds,
      seats: this.seats.map((s) => ({ ...s })),
    };
  }

  public getHumanCount(): number {
    return this.seats.filter((s) => s.playerId !== null && !s.isBot).length;
  }

  public getOccupiedCount(): number {
    return this.seats.filter((s) => s.playerId !== null).length;
  }

  public findPlayerSeat(playerId: string): SeatIndex | null {
    const found = this.seats.find((s) => s.playerId === playerId);
    return found ? found.seat : null;
  }

  public joinPlayer(playerId: string, nickname: string, preferredSeat?: SeatIndex, avatar = 0): SeatIndex {
    const existing = this.findPlayerSeat(playerId);
    if (existing !== null) {
      const reconnected = !this.seats[existing].connected;
      this.seats[existing].connected = true;
      this.seats[existing].nickname = nickname;
      this.seats[existing].avatar = avatar;
      if (this.matchState) {
        this.matchState.seats[existing].connected = true;
        this.matchState.seats[existing].nickname = nickname;
        if (reconnected && this.getActiveActorSeat() === existing && this.botTimer) {
          this.scheduleNextTurnIfNeeded();
        }
      }
      this.broadcastRoomSnapshot();
      if (this.matchState) {
        this.sendViewToSeat(existing);
      }
      return existing;
    }

    if (this.status === 'PLAYING') {
      throw new Error('对局已开始，无法加入新玩家');
    }

    let targetSeat: RoomSeatMember | undefined;
    if (preferredSeat !== undefined && this.seats[preferredSeat].playerId === null) {
      targetSeat = this.seats[preferredSeat];
    } else {
      targetSeat = this.seats.find((s) => s.playerId === null);
    }

    if (!targetSeat) {
      throw new Error('房间已满');
    }

    targetSeat.playerId = playerId;
    targetSeat.nickname = nickname;
    targetSeat.avatar = avatar;
    targetSeat.isBot = false;
    targetSeat.ready = false;
    targetSeat.connected = true;

    this.broadcastRoomSnapshot();
    return targetSeat.seat;
  }

  public leavePlayer(playerId: string): void {
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) return;

    if (this.matchState) {
      // Keep the hand and seat in play, but release the account entirely.
      const bot = this.createBot(seat);
      this.seats[seat] = bot;
      Object.assign(this.matchState.seats[seat], {
        playerId: bot.playerId, nickname: bot.nickname, isBot: true,
        connected: true, trustee: false,
      });
      if (this.getActiveActorSeat() === seat) this.scheduleNextTurnIfNeeded();
    } else {
      this.seats[seat] = {
        seat, team: teamOf(seat), playerId: null, nickname: null,
        isBot: false, ready: false, connected: false,
      };
    }

    if (this.hostId === playerId) {
      const nextHuman = this.seats.find(s => s.playerId && !s.isBot && s.connected)
        ?? this.seats.find(s => s.playerId && !s.isBot);
      if (nextHuman?.playerId) this.hostId = nextHuman.playerId;
    }
    this.broadcastRoomSnapshot();
    this.broadcastViews();
  }

  public markDisconnected(playerId: string): void {
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) return;
    this.seats[seat].connected = false;
    this.broadcastRoomSnapshot();
    if (this.matchState) {
      this.matchState.seats[seat].connected = false;
      this.broadcastViews();
    }
  }

  public swapSeat(playerId: string, targetSeat: SeatIndex): void {
    if (this.status !== 'WAITING') {
      throw new Error('对局进行中不能换座');
    }
    const currentSeat = this.findPlayerSeat(playerId);
    if (currentSeat === null) throw new Error('你不在房间中');
    if (currentSeat === targetSeat) return;

    const a = this.seats[currentSeat];
    const b = this.seats[targetSeat];
    if (b.playerId !== null && !b.isBot) {
      throw new Error('目标座位已有玩家');
    }

    // Swap
    const temp = { ...a };
    this.seats[currentSeat] = {
      ...b,
      seat: currentSeat,
      team: teamOf(currentSeat),
    };
    this.seats[targetSeat] = {
      ...temp,
      seat: targetSeat,
      team: teamOf(targetSeat),
      ready: false,
    };

    this.broadcastRoomSnapshot();
  }

  private createBot(seat: SeatIndex) {
    const others = this.seats.filter(s => s.seat !== seat && s.playerId !== null);
    // A player can swap with a bot and later leave its original seat.
    let profile: number = seat;
    while (others.some(s => s.nickname === BOT_PROFILES[profile]!.nickname)) {
      profile = (profile + 1) % BOT_PROFILES.length;
    }
    const { nickname, avatar: preferred } = BOT_PROFILES[profile]!;
    let avatar: number = preferred;
    while (others.some(s => s.avatar === avatar)) avatar = (avatar + 1) % AVATAR_COUNT;
    return {
      seat, team: teamOf(seat), playerId: `bot_${this.roomId}_${profile}`,
      nickname, avatar, isBot: true, ready: true, connected: true,
    };
  }

  public fillBots(): void {
    if (this.status !== 'WAITING') {
      throw new Error('对局进行中不能补位');
    }
    for (const { seat, playerId } of this.seats) {
      if (playerId === null) this.seats[seat] = this.createBot(seat);
    }
    this.broadcastRoomSnapshot();
    this.checkAutoStart();
  }

  public setReady(playerId: string, ready: boolean): void {
    if (this.status !== 'WAITING') return;
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) throw new Error('你不在房间中');
    this.seats[seat].ready = ready;
    this.broadcastRoomSnapshot();
    this.checkAutoStart();
  }

  public startNextRound(): void {
    if (this.matchState?.phase !== 'ROUND_END') {
      throw new Error('当前对局尚未结束');
    }
    this.startRound();
  }

  public get paused(): boolean {
    return this.pause !== null;
  }

  public setPaused(playerId: string, matchId: string, paused: boolean): void {
    const state = this.matchState;
    if (!state || state.matchId !== matchId || state.phase === 'ROUND_END') {
      throw new Error('当前牌局已结束');
    }
    const seat = this.findPlayerSeat(playerId);
    if (seat === null || seat !== state.soloViewerSeat || state.seats[seat].isBot) {
      throw new Error('只有单人对局可以暂停');
    }
    if (paused === this.paused) return;
    if (paused) {
      if (this.deadlineMs === null) throw new Error('当前无法暂停');
      const since = Date.now();
      this.pause = { since, remaining: Math.max(0, this.deadlineMs - since) };
      this.clearTimers();
    } else {
      const { since, remaining } = this.pause!;
      if (this.decisionDeadlineMs !== null) this.decisionDeadlineMs += Date.now() - since;
      this.pause = null;
      this.scheduleNextTurnIfNeeded(undefined, remaining);
    }
    this.broadcastViews();
  }

  public toggleTrustee(playerId: string, enabled: boolean): void {
    if (this.paused) throw new Error('请先继续对局');
    if (!this.matchState) return;
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) return;
    if (this.matchState.seats[seat].trustee === enabled) return;
    this.matchState.seats[seat].trustee = enabled;
    if (this.getActiveActorSeat() === seat) this.scheduleNextTurnIfNeeded();
    this.broadcastViews();
  }

  public handleAction(playerId: string, matchId: string, expectedSeq: number, action: GameAction): void {
    if (this.paused) throw new Error('请先继续对局');
    if (!this.matchState) throw new Error('对局未开始');
    if (matchId !== this.matchState.matchId || expectedSeq !== this.seq) {
      // Send resync to player
      const seat = this.findPlayerSeat(playerId);
      if (seat !== null) this.sendViewToSeat(seat);
      throw new Error('状态序号过期，已同步最新牌桌');
    }
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) throw new Error('你不在该牌局中');

    this.executeSeatAction(seat, action);
  }

  public dispose(): void {
    this.clearTimers();
    if (this.matchState && !this.getHumanCount()) this.replay?.close(this.matchState);
  }

  private checkAutoStart(): void {
    const allOccupied = this.seats.every((s) => s.playerId !== null);
    const allReady = this.seats.every((s) => s.ready);
    if (allOccupied && allReady) {
      this.startRound();
    }
  }

  private startRound(): void {
    this.clearTimers();
    this.pause = null;
    this.decisionDeadlineMs = null;
    this.status = 'PLAYING';
    this.roundNumber += 1;
    this.seq = 0;

    const seatInputs = this.seats.map((s) => ({
      seat: s.seat,
      playerId: s.playerId!,
      nickname: s.nickname!,
      isBot: s.isBot,
      connected: s.connected,
    })) as [
      { seat: 0; playerId: string; nickname: string; isBot: boolean; connected: boolean },
      { seat: 1; playerId: string; nickname: string; isBot: boolean; connected: boolean },
      { seat: 2; playerId: string; nickname: string; isBot: boolean; connected: boolean },
      { seat: 3; playerId: string; nickname: string; isBot: boolean; connected: boolean },
      { seat: 4; playerId: string; nickname: string; isBot: boolean; connected: boolean },
      { seat: 5; playerId: string; nickname: string; isBot: boolean; connected: boolean },
    ];

    const seed = Math.floor(Math.random() * 1_000_000_000);
    const { state, events } = createMatchState({
      matchId: `m_${randomUUID().slice(0, 10)}`,
      roundNumber: this.roundNumber,
      seed,
      rules: this.rules,
      seats: seatInputs,
      previousTributes: this.lastTributes,
    });

    this.replay = new ReplayRecorder(this.db, this.name, this.botLevel, this.getSnapshot().seats);
    this.matchState = state;
    this.broadcastRoomSnapshot();
    this.broadcastEvents(events);
    this.scheduleNextTurnIfNeeded();
    this.broadcastViews();
  }

  private executeSeatAction(seat: SeatIndex, action: GameAction): void {
    if (!this.matchState) return;
    // Keep the existing deadline if validation rejects this action.
    const { state: nextState, events } = applyAction(this.matchState, seat, action);
    // Tribute submissions may arrive in parallel. Another seat submitting
    // does not grant the player currently on the clock a fresh timer.
    const advancesTurn = seat === this.getActiveActorSeat();
    if (advancesTurn) {
      this.clearTimers();
      this.decisionDeadlineMs = null;
    }
    this.replay?.record(this.matchState, seat, action, events);
    this.matchState = nextState;
    if (nextState.phase === 'ROUND_END') this.replay?.close(nextState);
    this.seq += 1;

    try {
      this.db.insertMatchEvent({
        matchId: nextState.matchId,
        seq: this.seq,
        seat,
        actionJson: JSON.stringify(action),
        eventsJson: JSON.stringify(events),
        createdAt: Date.now(),
      });
    } catch {
      // Non-fatal persistence error
    }

    if (nextState.phase === 'ROUND_END' && nextState.settlement) {
      this.lastTributes = nextState.settlement.nextTributes;
      this.deadlineMs = null;
      try {
        this.db.insertMatch({
          id: nextState.matchId,
          roomId: this.roomId,
          roundNumber: nextState.roundNumber,
          presetId: nextState.rules.id,
          winningTeam: nextState.settlement.winningTeam,
          settlementJson: JSON.stringify(nextState.settlement),
          createdAt: Date.now(),
        });
      } catch {
        // Non-fatal
      }
    }

    this.broadcastEvents(events);
    if (advancesTurn) this.scheduleNextTurnIfNeeded(action.type);
    this.broadcastViews();
  }

  private getActiveActorSeat(): SeatIndex | null {
    if (!this.matchState) return null;
    if (this.matchState.phase === 'TRIBUTING') {
      return (
        this.matchState.pendingTributes.find((t) => t.submittedCards.length < t.count)?.fromSeat ??
        null
      );
    }
    if (this.matchState.phase === 'RETURNING_TRIB') {
      return (
        this.matchState.pendingTributes.find((t) => t.returnedCards.length < t.count)?.toSeat ??
        null
      );
    }
    if (this.matchState.phase === 'PLAYING') {
      return this.matchState.turnSubState.actor;
    }
    return null;
  }

  private scheduleNextTurnIfNeeded(previousAction?: GameAction['type'], remainingMs?: number): void {
    this.clearTimers();
    if (this.paused || !this.matchState || this.matchState.phase === 'ROUND_END') {
      this.deadlineMs = null;
      return;
    }

    const actor = this.getActiveActorSeat();
    if (actor === null) {
      this.deadlineMs = null;
      return;
    }

    const seatState = this.matchState.seats[actor];
    const isAuto = seatState.isBot || seatState.trustee || !seatState.connected;
    const now = Date.now();
    const { phase, turnSubState } = this.matchState;
    const seconds = phase === 'TRIBUTING' || phase === 'RETURNING_TRIB' ? this.rules.timers.tributeSeconds
      : turnSubState.kind === 'BURN_WINDOW' ? this.rules.timers.burnDecisionSeconds : this.rules.timers.turnSeconds;
    if (!seatState.isBot) this.decisionDeadlineMs ??= now + seconds * 1000;
    const budget = this.decisionDeadlineMs === null ? Infinity : Math.max(0, this.decisionDeadlineMs - now);

    if (isAuto) {
      const scale = seatState.isBot ? this.botTurnSeconds / BOT_TURN_SECONDS.default : 1;
      const delay = Math.min(budget, remainingMs ?? Math.round(
        (botPauseMs(this.matchState, previousAction) + Math.floor(Math.random() * 400)) * scale
      ));
      this.deadlineMs = now + delay;
      this.botTimer = setTimeout(() => {
        if (!this.matchState) return;
        try {
          // A human's auto-play keeps the same strategy in every room.
          const action = chooseBotAction(this.matchState, actor, this.matchState.seats[actor].isBot ? this.botLevel : 'regular');
          this.executeSeatAction(actor, action);
        } catch (err) {
          console.error('Bot action error:', err);
        }
      }, delay);
      return;
    }

    // Human turn timer
    const delay = budget;
    this.deadlineMs = now + delay;
    this.humanTimer = setTimeout(() => {
      if (!this.matchState) return;
      this.matchState.seats[actor].trustee = true;
      try {
        const action = chooseBotAction(this.matchState, actor);
        this.executeSeatAction(actor, action);
      } catch (err) {
        console.error('Timeout trustee action error:', err);
      }
    }, delay);
  }

  private clearTimers(): void {
    this.deadlineMs = null;
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.humanTimer) {
      clearTimeout(this.humanTimer);
      this.humanTimer = null;
    }
  }

  private broadcastRoomSnapshot(): void {
    const snapshot = this.getSnapshot();
    for (const s of this.seats) {
      if (s.playerId && !s.isBot && s.connected) {
        this.sendToPlayer(s.playerId, { type: 'room:snapshot', room: snapshot });
      }
    }
  }

  private broadcastViews(): void {
    if (!this.matchState) return;
    for (const s of this.seats) {
      if (s.playerId && !s.isBot && s.connected) {
        this.sendViewToSeat(s.seat);
      }
    }
  }

  private sendViewToSeat(seat: SeatIndex): void {
    if (!this.matchState) return;
    const playerId = this.seats[seat].playerId;
    if (!playerId) return;
    const view = projectStateForSeat(this.matchState, seat, this.humanTimer ? this.deadlineMs : null);
    if (seat === this.matchState.soloViewerSeat && view.phase !== 'ROUND_END') {
      view.soloPause = this.pause === null ? { paused: false }
        : { paused: true, remainingMs: this.pause.remaining };
      if (this.paused) view.allowedActions = [];
    }
    this.sendToPlayer(playerId, {
      type: 'game:view_sync',
      seq: this.seq,
      view,
    });
  }

  private broadcastEvents(events: PublicGameEvent[]): void {
    if (events.length === 0) return;
    for (const s of this.seats) {
      if (s.playerId && !s.isBot && s.connected) {
        this.sendToPlayer(s.playerId, {
          type: 'game:events',
          seq: this.seq,
          events,
        });
      }
    }
  }
}
