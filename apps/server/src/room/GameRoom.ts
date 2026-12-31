import {
  applyAction,
  chooseBotAction,
  createMatchState,
  botPauseMs,
  FORCED_PASS_HOLD_MS,
  isPublicForcedPass,
  projectStateForSeat,
  teamOf,
  type GameState,
} from '@gouji/engine';
import { arenaKey, arenaLevel, arenaLineup, continueArena, dailySeed, finishArenaRound, type Arena, type ArenaPrize } from '@gouji/shared';
import { newSeries, scoreRound, type SeriesMode, type SeriesScore, type ReplayGame, type WatchSpeed } from '@gouji/shared';
import { AVATAR_COUNT, journeyLineup, botLineup, BOT_PROFILES, BOT_TURN_SECONDS, DEFAULT_BOT_LEVEL, type BotLevel, type BotTurnSeconds } from '@gouji/shared';
import type {
  GameAction,
  PublicGameEvent,
  QuickSignalId,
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
export const SWAP_TIMEOUT_MS = 30_000;

function emptySeat(seat: SeatIndex): RoomSeatMember {
  return { seat, team: teamOf(seat), playerId: null, nickname: null, isBot: false, ready: false, connected: false };
}

interface SoloCheckpoint {
  room: RoomSnapshot;
  state: GameState;
  seq: number;
  series: SeriesScore;
  replay?: ReplayGame;
  remaining: number;
  decisionBudget: number | null;
  paused: boolean;
  speed: WatchSpeed;
}

export class GameRoom {
  public readonly roomId: string;
  public name: string;
  public hostId: string;
  public rules: RuleConfig;
  public status: 'WAITING' | 'PLAYING' = 'WAITING';
  public seats: RoomSeatMember[];

  private swap?: RoomSnapshot['swap'];
  private swapTimer?: ReturnType<typeof setTimeout>;
  private matchState: GameState | null = null;
  private replay?: ReplayRecorder;
  private roundNumber = 0;
  private series: SeriesScore;
  private speed: WatchSpeed | 'finish' = 1;
  private offlineRemaining: number | null = null;
  private lastTributes: TributeRequirement[] = [];
  private seq = 0;
  private deadlineMs: number | null = null;
  // A human keeps the original budget even while a faster trustee timer runs.
  private decisionDeadlineMs: number | null = null;
  private pause: { since: number; remaining: number; peek?: true } | null = null;
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPass = false;
  private humanTimer: ReturnType<typeof setTimeout> | null = null;
  private signalCooldowns = new Map<SeatIndex, number>();

  constructor(
    roomId: string,
    name: string,
    hostId: string,
    rules: RuleConfig,
    private db: AppDb,
    private sendToPlayer: SendToPlayerFn,
    public botLevel: BotLevel = DEFAULT_BOT_LEVEL,
    public readonly botTurnSeconds: BotTurnSeconds = BOT_TURN_SECONDS.default,
    public readonly seriesMode: SeriesMode = 'free',
    public readonly privateRoom = false,
    public readonly stage?: number,
    public arena?: Arena
  ) {
    this.series = newSeries(seriesMode);
    this.roomId = roomId;
    this.name = name;
    this.hostId = hostId;
    this.rules = rules;
    this.seats = ([0, 1, 2, 3, 4, 5] as const).map(emptySeat);
  }

  public getSnapshot(): RoomSnapshot {
    return {
      roomId: this.roomId,
      arena:this.arena, stage: this.stage, privateRoom: this.privateRoom, swap: this.swap,
      ...(this.status === 'WAITING' && { serverTimeMs: Date.now() }),
      name: this.name,
      hostId: this.hostId,
      status: this.status,
      rules: this.rules,
      seriesMode: this.seriesMode,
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
    // Preserve the daily bot cast even when a guest has taken a character name.
    if (this.arena && BOT_PROFILES.some(p=>p.nickname===nickname)) nickname+='（我）';
    const existing = this.findPlayerSeat(playerId);
    if (existing !== null) {
      // A reconnected or replacement tab no longer has the original key held.
      if (this.pause) delete this.pause.peek;
      const reconnected = !this.seats[existing].connected;
      delete this.seats[existing].reservedUntilMs;
      this.seats[existing].connected = true;
      this.seats[existing].nickname = nickname;
      this.seats[existing].avatar = avatar;
      if (this.matchState) {
        this.matchState.seats[existing].connected = true;
        this.matchState.seats[existing].nickname = nickname;
        if (this.offlineRemaining !== null) {
          const remaining = this.offlineRemaining;
          this.offlineRemaining = null;
          this.scheduleNextTurnIfNeeded(undefined, remaining);
        } else if (reconnected && !this.pendingPass && this.getActiveActorSeat() === existing && this.botTimer) {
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
    if (preferredSeat !== undefined) {
      if (this.seats[preferredSeat].playerId !== null) throw Error('该座位已被占用，请重新选座');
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

    this.cancelSwap(seat);
    if (this.matchState) {
      // Keep the hand and seat in play, but release the account entirely.
      const bot = this.createBot(seat);
      this.seats[seat] = bot;
      Object.assign(this.matchState.seats[seat], {
        playerId: bot.playerId, nickname: bot.nickname, isBot: true,
        connected: true, trustee: false,
      });
      if (!this.pendingPass && this.getActiveActorSeat() === seat) this.scheduleNextTurnIfNeeded();
    } else {
      this.seats[seat] = emptySeat(seat);
    }

    if (this.hostId === playerId) {
      const nextHuman = this.seats.find(s => s.playerId && !s.isBot && s.connected)
        ?? this.seats.find(s => s.playerId && !s.isBot);
      if (nextHuman?.playerId) this.hostId = nextHuman.playerId;
    }
    this.broadcastRoomSnapshot();
    this.broadcastViews();
    if (this.matchState?.phase === 'ROUND_END') this.checkNextRoundReady();
  }

  public markDisconnected(playerId: string, reservedUntilMs?: number): void {
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) return;
    this.cancelSwap(seat);
    if (this.status === 'WAITING') {
      this.seats[seat].ready = false;
      this.seats[seat].reservedUntilMs = reservedUntilMs;
    }
    this.seats[seat].connected = false;
    this.broadcastRoomSnapshot();
    if (this.matchState) {
      if (this.canSave) {
        this.checkpoint();
        if (!this.paused && this.deadlineMs !== null) {
          this.offlineRemaining = Math.max(0, this.deadlineMs - Date.now());
          this.clearTimers();
        }
      }
      this.matchState.seats[seat].connected = false;
      if (!this.canSave) this.broadcastViews();
      if (this.matchState.phase === 'ROUND_END') this.checkNextRoundReady();
    }
  }

  public swapSeat(playerId: string, targetSeat: SeatIndex): void {
    if (this.status !== 'WAITING') {
      throw new Error('对局进行中不能换座');
    }
    const currentSeat = this.findPlayerSeat(playerId);
    if (currentSeat === null) throw new Error('你不在房间中');
    if (currentSeat === targetSeat) return;
    if (this.swap && (this.swap.from === currentSeat || this.swap.to === currentSeat)) {
      throw Error('请先处理换座申请');
    }

    const target = this.seats[targetSeat];
    if (target.playerId && !target.isBot) {
      if (!target.connected) throw Error('该牌友掉线，座位保留中');
      if (this.swap) throw Error('还有换座申请未处理');
      this.seats[currentSeat].ready = false;
      const id = randomUUID();
      this.swap = { id, from: currentSeat, to: targetSeat, expiresAtMs: Date.now() + SWAP_TIMEOUT_MS };
      this.swapTimer = setTimeout(() => {
        if (this.swap?.id !== id) return;
        this.clearSwap();
        this.broadcastRoomSnapshot();
      }, SWAP_TIMEOUT_MS);
      this.broadcastRoomSnapshot();
      return;
    }
    this.exchange(currentSeat, targetSeat);
  }

  private cancelSwap(seat: SeatIndex) {
    if (this.swap?.from === seat || this.swap?.to === seat) this.clearSwap();
  }

  private clearSwap() {
    clearTimeout(this.swapTimer);
    this.swapTimer = undefined;
    this.swap = undefined;
  }

  answerSwap(player: string, id: string, accept: boolean) {
    const swap = this.swap;
    const seat = this.findPlayerSeat(player);
    if (this.status !== 'WAITING' || !swap || swap.id !== id ||
        (swap.expiresAtMs !== undefined && Date.now() >= swap.expiresAtMs)) throw Error('换座申请已失效');
    if (seat !== swap.to && (seat !== swap.from || accept)) throw Error('不能代替牌友确认');
    this.clearSwap();
    if (accept) this.exchange(swap.from, swap.to);
    else this.broadcastRoomSnapshot();
  }

  private exchange(from: SeatIndex, to: SeatIndex) {
    const a = this.seats[from], b = this.seats[to];
    this.seats[from] = { ...b, seat: from, team: teamOf(from), ready: b.isBot };
    this.seats[to] = { ...a, seat: to, team: teamOf(to), ready: false };
    this.broadcastRoomSnapshot();
  }

  private createBot(seat: SeatIndex, profile: number = seat) {
    const others = this.seats.filter(s => s.seat !== seat && s.playerId !== null);
    // A player can swap with a bot and later leave its original seat.
    while (!this.arena && others.some(s => s.nickname === BOT_PROFILES[profile]!.nickname)) {
      profile = (profile + 1) % BOT_PROFILES.length;
    }
    const { nickname, avatar: preferred } = BOT_PROFILES[profile]!;
    let avatar: number = this.arena && this.seats[0].avatar===preferred ? 0 : preferred;
    while (others.some(s => s.avatar === avatar)) avatar = (avatar + 1) % AVATAR_COUNT;
    return {
      seat, team: teamOf(seat), playerId: `bot_${this.roomId}_${profile}`,
      nickname, avatar, isBot: true, ready: true, connected: true,
    };
  }

  public releaseBot(playerId: string, targetSeat: SeatIndex, botId: string): void {
    if (this.status !== 'WAITING') throw Error('对局已开始，不能腾座');
    if (this.hostId !== playerId) throw Error('只有房主可以腾座');
    const target = this.seats[targetSeat];
    if (!target.isBot || target.playerId !== botId) throw Error('该座位已变动，请重新选座');
    this.seats[targetSeat] = emptySeat(targetSeat);
    this.broadcastRoomSnapshot();
  }

  public fillBots(): void {
    if (this.status !== 'WAITING') {
      throw new Error('对局进行中不能补位');
    }
    const empty = this.seats.filter(s => s.playerId === null);
    const lineup = this.stage !== undefined ? journeyLineup(this.stage, this.seats[0].nickname ?? '', this.seats[0].avatar ?? undefined) :
      botLineup(this.seats.filter(s => s.playerId !== null), Math.random, empty[0]?.seat);
    empty.forEach(({ seat }, i) => { this.seats[seat] = this.createBot(seat, lineup[i]); });
    this.broadcastRoomSnapshot();
    this.checkAutoStart();
  }

  public setReady(playerId: string, ready: boolean): void {
    if (this.status !== 'WAITING') return;
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) throw new Error('你不在房间中');
    if (ready && this.swap && (this.swap.from === seat || this.swap.to === seat)) throw Error('请先处理换座申请');
    this.seats[seat].ready = ready;
    this.broadcastRoomSnapshot();
    this.checkAutoStart();
  }

  public startNextRound(playerId?: string, prize?:ArenaPrize): void {
    if (this.matchState?.phase !== 'ROUND_END') {
      throw new Error('当前对局尚未结束');
    }
    let seat: SeatIndex | null = null;
    if (playerId !== undefined) {
      seat = this.findPlayerSeat(playerId);
      if (seat === null) throw new Error('你不在房间中');
    }
    if (this.arena) this.arena=continueArena(this.arena,prize);
    else if (prize) throw Error('当前不是守擂');
    const connectedHumans = this.seats.filter(s => s.playerId !== null && !s.isBot && s.connected);
    if (playerId === undefined || connectedHumans.length <= 1) {
      this.advanceToNextRound();
      return;
    }
    this.seats[seat!].ready = true;
    this.broadcastRoomSnapshot();
    this.checkNextRoundReady();
  }

  private checkNextRoundReady(): void {
    if (this.matchState?.phase !== 'ROUND_END') return;
    const connectedHumans = this.seats.filter(s => s.playerId !== null && !s.isBot && s.connected);
    if (connectedHumans.length > 0 && connectedHumans.every(s => s.ready)) {
      this.advanceToNextRound();
    }
  }

  private advanceToNextRound(): void {
    for (const s of this.seats) {
      if (s.playerId !== null) s.ready = true;
    }
    if (this.series.result !== null) {
      this.series = newSeries(this.seriesMode);
      this.roundNumber = 0;
      this.lastTributes = [];
    }
    this.startRound();
  }

  get canSave(): boolean {
    return this.matchState?.soloViewerSeat != null && this.series.result === null && this.arena?.lights !== 0;
  }

  saveForExit(playerId: string, matchId: string) {
    if (!this.canSave || this.matchState?.matchId !== matchId || this.hostId !== playerId) {
      throw Error('当前牌局无法存档');
    }
    this.writeCheckpoint();
    this.clearTimers();
  }

  private writeCheckpoint() {
    const state = this.matchState!;
    const now = Date.now();
    const at = this.pause?.since ?? now;
    const checkpoint: SoloCheckpoint = {
      room: this.getSnapshot(), state, seq: this.seq, series: this.series,
      remaining: this.pause?.remaining ?? Math.max(0, (this.deadlineMs ?? now) - now),
      decisionBudget: this.decisionDeadlineMs === null ? null : Math.max(0, this.decisionDeadlineMs - at),
      paused: this.paused, speed: this.speed === 'finish' ? 1 : this.speed, replay: this.replay?.pending,
    };
    this.db.saveSolo(this.hostId, {
      arena:this.arena, stage: this.stage, roomId: this.roomId, name: this.name, level: this.botLevel, preset: this.rules.name,
      round: this.roundNumber, series: this.series, savedAt: now,
    }, checkpoint);
  }

  private checkpoint() {
    if (this.matchState?.soloViewerSeat == null || !this.getHumanCount()) return;
    try {
      if (this.canSave) this.writeCheckpoint();
      else this.db.deleteSolo(this.hostId, this.roomId);
    } catch (error) {
      console.error('自动存档失败', this.roomId, error);
      this.sendToPlayer(this.hostId, { type: 'error', code: 'SAVE_FAILED', message: '自动存档失败，请稍后重试' });
    }
  }

  static restore(raw: string, playerId: string, nickname: string, avatar: number, db: AppDb, send: SendToPlayerFn) {
    const { room, state, seq, series, remaining, decisionBudget, paused, replay, speed }: SoloCheckpoint = JSON.parse(raw);
    const seat = state.soloViewerSeat;
    if (room.hostId !== playerId || seat === null || state.seats[seat].playerId !== playerId ||
        room.seats.some(p => p.seat !== seat && !p.isBot)) throw Error('无法恢复这份存档');
    const game = new GameRoom(room.roomId, room.name, playerId, state.rules, db, send,
      room.botLevel, room.botTurnSeconds, series.mode, room.privateRoom, room.stage, room.arena);
    game.status = 'PLAYING';
    game.seats = room.seats;
    game.matchState = state;
    game.series = series;
    game.seq = seq;
    game.speed = speed;
    game.roundNumber = state.roundNumber;
    game.lastTributes = state.settlement?.nextTributes ?? [];
    game.replay = new ReplayRecorder(db, game.name, game.botLevel, game.getSnapshot().seats, series.mode, replay);
    const now = Date.now();
    game.decisionDeadlineMs = decisionBudget === null ? null : now + decisionBudget;
    if (paused) game.pause = { since: now, remaining };
    game.scheduleNextTurnIfNeeded(undefined, remaining);
    game.joinPlayer(playerId, nickname, seat, avatar);
    return game;
  }

  setWatchSpeed(playerId: string, matchId: string, speed: WatchSpeed | 'finish') {
    const state = this.matchState;
    const seat = this.findPlayerSeat(playerId);
    if (!state || state.matchId !== matchId || state.phase !== 'PLAYING' || seat === null ||
        state.soloViewerSeat !== seat || !state.seats[seat].finishRank) {
      throw Error('仅限单人离场后使用');
    }
    if (this.speed === 'finish' || speed === this.speed) return;
    const remaining = this.pause?.remaining ?? Math.max(0, (this.deadlineMs ?? 0) - Date.now());
    const delay = speed === 'finish' ? 0 : Math.round(remaining * this.speed / speed);
    this.speed = speed;
    if (speed === 'finish') this.pause = null;
    if (this.pause) this.pause.remaining = delay;
    else this.scheduleNextTurnIfNeeded(undefined, delay);
    this.broadcastViews();
    if (this.speed !== 'finish' && !this.shouldCheckpoint()) this.checkpoint();
  }

  public get paused(): boolean {
    return this.pause !== null;
  }

  public setPaused(playerId: string, matchId: string, paused: boolean, peek = false): void {
    const state = this.matchState;
    // A release may cross settlement, a new deal, or an explicit pause.
    if (peek && (!state || state.matchId !== matchId || state.phase !== 'PLAYING' ||
        this.speed === 'finish' || (!paused && !this.pause?.peek))) return;
    if (!state || state.matchId !== matchId || state.phase === 'ROUND_END') {
      throw new Error('当前牌局已结束');
    }
    const seat = this.findPlayerSeat(playerId);
    if (seat === null || seat !== state.soloViewerSeat || state.seats[seat].isBot) {
      throw new Error('只有单人对局可以暂停');
    }
    if (this.speed === 'finish') throw Error('正在结算');
    if (paused && !peek && this.pause?.peek) {
      // Moving to the background takes ownership without restarting the clock.
      delete this.pause.peek;
      this.sendViewToSeat(seat);
      return;
    }
    if (paused === this.paused) return;
    if (paused) {
      if (this.deadlineMs === null) throw new Error('当前无法暂停');
      const since = Date.now();
      this.pause = { since, remaining: Math.max(0, this.deadlineMs - since), ...(peek && { peek:true }) };
      this.clearTimers();
    } else {
      const { since, remaining } = this.pause!;
      if (this.decisionDeadlineMs !== null) this.decisionDeadlineMs += Date.now() - since;
      this.pause = null;
      this.scheduleNextTurnIfNeeded(undefined, remaining);
    }
    this.broadcastViews();
    if (!this.shouldCheckpoint()) this.checkpoint();
  }

  public toggleTrustee(playerId: string, enabled: boolean): void {
    if (this.paused) throw new Error('请先继续对局');
    if (!this.matchState) return;
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) return;
    if (this.matchState.seats[seat].trustee === enabled) return;
    this.matchState.seats[seat].trustee = enabled;
    if (!this.pendingPass && this.getActiveActorSeat() === seat) this.scheduleNextTurnIfNeeded();
    this.broadcastViews();
    if (!this.shouldCheckpoint()) this.checkpoint();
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

    if (this.pendingPass) throw new Error('正在自动过牌');
    this.executeSeatAction(seat, action);
    if (this.speed !== 'finish' && this.matchState && !this.shouldCheckpoint()) this.checkpoint();
  }

  public dispose(): void {
    this.clearSwap();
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
    this.clearSwap();
    this.status = 'PLAYING';
    this.speed = 1;
    this.roundNumber += 1;
    this.seq = 0;

    const seed = Math.floor(Math.random() * 1_000_000_000);
    const dealSeed=this.arena?.mode==='daily'?dailySeed(this.arena.day,this.roundNumber):seed;
    if (this.arena) {
      this.botLevel=arenaLevel(this.roundNumber);
      const lineup=arenaLineup(this.arena,dealSeed);
      for (const p of this.seats.slice(1)) this.seats[p.seat]=emptySeat(p.seat);
      lineup.forEach((id,i)=>{
        const seat=(i+1) as SeatIndex;
        this.seats[seat]=this.createBot(seat,id);
      });
    }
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

    const { state, events } = createMatchState({
      matchId: `m_${randomUUID().slice(0, 10)}`,
      roundNumber: this.roundNumber,
      seed:dealSeed,
      rules: this.rules,
      seats: seatInputs,
      previousTributes: this.lastTributes,
    });

    this.replay = new ReplayRecorder(this.db, this.name, this.botLevel, this.getSnapshot().seats, this.seriesMode);
    const anti = events.find(e => e.type === 'ANTI_TRIBUTE_TRIGGERED');
    if (anti) this.replay.recordAntiTribute(state, anti.seats);
    this.matchState = state;
    this.broadcastRoomSnapshot();
    this.broadcastEvents(events);
    this.scheduleNextTurnIfNeeded();
    this.broadcastViews();
  }

  private executeSeatAction(seat: SeatIndex, action: GameAction, forced = false): void {
    if (!this.matchState) return;
    // Keep the existing deadline if validation rejects this action.
    const result = applyAction(this.matchState, seat, action);
    // Tribute submissions may arrive in parallel. Another seat submitting
    // does not grant the player currently on the clock a fresh timer.
    const advancesTurn = seat === this.getActiveActorSeat();
    if (advancesTurn) {
      this.clearTimers();
      this.decisionDeadlineMs = null;
    }
    this.replay?.record(this.matchState, seat, action, result.events, forced);
    // One live update for consecutive forced passes, one replay step per seat.
    // Let the normal router award the trick, open points, offer burns or pass the lead.
    let nextState = result.state;
    const events = result.events.filter(e => !forced || e.type !== 'PLAYER_PASSED');
    if (action.type === 'PASS' || action.type === 'YIELD_TO_TEAM') {
      while (isPublicForcedPass(nextState)) {
        const actor = nextState.turnSubState.actor;
        const pass = applyAction(nextState, actor, { type: 'PASS' });
        this.replay?.record(nextState, actor, { type: 'PASS' }, pass.events, true);
        events.push(...pass.events.filter(e => e.type !== 'PLAYER_PASSED'));
        nextState = pass.state;
      }
    }
    this.matchState = nextState;
    if (nextState.phase === 'ROUND_END') this.replay?.close(nextState);
    this.seq += 1;

    if (nextState.phase === 'ROUND_END' && nextState.settlement) {
      for (const s of this.seats) {
        if (!s.isBot) s.ready = false;
      }
      this.series = scoreRound(this.series, nextState.settlement);
      if (this.stage !== undefined && this.series.result === 0 && nextState.soloViewerSeat === 0) {
        this.db.winStage(this.hostId, this.stage);
      }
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
      if (this.arena && nextState.soloViewerSeat===0) {
        const a=this.arena=finishArenaRound(this.arena,nextState.settlement);
        if (!a.lights) {
          const key=arenaKey(a.mode,a.day);
          a.previousBest=Math.max(a.previousBest,this.db.arenaBest(this.hostId,key));
          try {
            a.replays=this.db.recordArena(this.hostId,key,a,this.roomId);
          } catch (error) {
            console.error('守擂战报未保存',this.roomId,error);
            this.sendToPlayer(this.hostId,{type:'error',code:'SAVE_FAILED',message:'本次守擂战报未保存'});
          }
        }
      }
    }

    // Run the same authoritative moves and replay recording, yielding between
    // turns, but skip intermediate network updates during instant settlement.
    if (this.speed === 'finish' && nextState.phase !== 'ROUND_END') {
      this.scheduleNextTurnIfNeeded(action.type);
      return;
    }
    this.broadcastEvents(events);
    if (advancesTurn) this.scheduleNextTurnIfNeeded(action.type);
    if (nextState.phase === 'ROUND_END') this.broadcastRoomSnapshot();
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
    this.pendingPass = !!this.matchState && isPublicForcedPass(this.matchState);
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
    if (this.pendingPass) {
      // Keep the just-played cards visible for the call and landing animation.
      // Nobody is on the clock, even when restoring a pre-upgrade save.
      this.decisionDeadlineMs = null;
      const delay = this.speed === 'finish' ? 0 : Math.min(remainingMs ?? Infinity, Math.round(FORCED_PASS_HOLD_MS / this.speed));
      this.deadlineMs = now + delay;
      this.botTimer = setTimeout(() => this.executeSeatAction(actor, { type: 'PASS' }, true), delay);
      return;
    }
    const seconds = phase === 'TRIBUTING' || phase === 'RETURNING_TRIB' ? this.rules.timers.tributeSeconds
      : turnSubState.kind === 'BURN_WINDOW' ? this.rules.timers.burnDecisionSeconds : this.rules.timers.turnSeconds;
    if (!seatState.isBot) this.decisionDeadlineMs ??= now + seconds * 1000;
    const budget = this.decisionDeadlineMs === null ? Infinity : Math.max(0, this.decisionDeadlineMs - now);

    if (isAuto) {
      const scale = seatState.isBot ? this.botTurnSeconds / BOT_TURN_SECONDS.default : 1;
      const delay = this.speed === 'finish' ? 0 : Math.min(budget, remainingMs ?? Math.round(
        (botPauseMs(this.matchState, previousAction) + Math.floor(Math.random() * 400)) * scale / this.speed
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
          if (this.speed === 'finish') {
            this.speed = 1;
            this.scheduleNextTurnIfNeeded();
            this.broadcastViews();
          }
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

  private shouldCheckpoint(): boolean {
    if (!this.matchState) return false;
    if (this.seq === 0 || this.matchState.phase === 'ROUND_END' || this.paused) return true;
    const actor = this.getActiveActorSeat();
    if (actor === null) return false;
    const seatState = this.matchState.seats[actor];
    return !seatState.isBot && !seatState.trustee && seatState.connected;
  }

  private broadcastViews(): void {
    if (!this.matchState) return;
    if ((this.speed !== 'finish' || this.matchState.phase === 'ROUND_END') && this.shouldCheckpoint()) {
      this.checkpoint();
    }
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
    if (this.pendingPass) {
      view.turnSubState.actor = null;
      view.allowedActions = [];
    }
    view.series = this.series;
    if (this.canSave && seat === this.matchState.soloViewerSeat) view.canSave = true;
    if (seat === this.matchState.soloViewerSeat && view.phase !== 'ROUND_END') {
      if (view.seats[seat].finishRank) view.watchSpeed = this.speed;
      view.soloPause = this.pause === null ? { paused: false }
        : { paused: true, remainingMs: this.pause.remaining, ...(this.pause.peek && { peek:true }) };
      if (this.paused) view.allowedActions = [];
    }
    this.sendToPlayer(playerId, {
      type: 'game:view_sync',
      seq: this.seq,
      serverTimeMs: Date.now(),
      view,
    });
  }

  public handleSignal(playerId: string, signalId: QuickSignalId): void {
    const seat = this.findPlayerSeat(playerId);
    if (seat === null) throw new Error('不在房间中');
    const now = Date.now();
    const last = this.signalCooldowns.get(seat) ?? 0;
    if (now - last < 2000) return;
    this.signalCooldowns.set(seat, now);
    for (const s of this.seats) {
      if (s.playerId && !s.isBot && s.connected) {
        this.sendToPlayer(s.playerId, { type: 'room:signal', seat, signalId });
      }
    }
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
