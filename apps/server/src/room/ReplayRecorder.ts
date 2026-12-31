import type { GameState } from '@gouji/engine';
import type { BotLevel, GameAction, PublicGameEvent, ReplayGame, RoomSeatMember, SeatIndex, SeriesMode } from '@gouji/shared';
import type { AppDb } from '../db/schema.js';

export class ReplayRecorder {
  // A departing human may later be replaced. Access belongs to the original participants.
  private owners: { id: string; seat: SeatIndex }[];
  private antiTribute?: SeatIndex[];
  get pending() { return this.game; }

  constructor(private db: AppDb, private room: string, private level: BotLevel, private seats: RoomSeatMember[], private mode: SeriesMode, private game?: ReplayGame) {
    this.owners = seats.flatMap(s => s.isBot || !s.playerId ? [] : [{ id: s.playerId, seat: s.seat }]);
  }

  private opening(before: GameState): ReplayGame {
    const anti = before.antiTribute ?? this.antiTribute;
    // Record actual hands at the first playable turn, after all forced exchanges.
    return this.game ??= {
      summary: {
        matchId: before.matchId, room: this.room, round: before.roundNumber, rules: before.rules.name,
        mode: this.mode, humans: this.owners.length, level: this.level, createdAt: Date.now(), count: 0,
      },
      rules: before.rules,
      ...(anti && { antiTribute: anti }),
      ...(before.tributeShortfall && { tributeShortfall: before.tributeShortfall }),
      players: this.seats.map(s => ({
        nickname: s.isBot ? s.nickname!.replace(/\(AI\)$/, '') : s.nickname!,
        avatar: s.avatar, exemptBieSan: before.seats[s.seat].exemptBieSan, hand: before.seats[s.seat].hand.slice(),
      })),
      steps: [], buyThree: before.buyThreeRecords, tributes: before.tributeRecords, settlement: null,
    };
  }

  recordAntiTribute(state: GameState, seats: SeatIndex[]) {
    this.antiTribute = seats;
    if (state.phase === 'PLAYING') this.opening(state).antiTribute = seats;
  }

  record(before: GameState, seat: SeatIndex, action: GameAction, events: PublicGameEvent[], forcedPass = false) {
    if (before.phase !== 'PLAYING' || action.type === 'SUBMIT_TRIBUTE' || action.type === 'RETURN_TRIBUTE') return;
    const game = this.opening(before);
    const actor = before.seats[seat];
    game.steps.push({
      seat, kind: action.type, events, lead: before.turnSubState.kind === 'LEAD',
      cards: action.type === 'PLAY_CARDS' ? actor.hand.filter(c => action.cardIds.includes(c.id)) : [],
      ...(forcedPass && { forcedPass: true as const }),
      auto: !forcedPass && this.owners.some(owner => owner.seat === seat) && (actor.isBot || actor.trustee || !actor.connected),
    });
  }

  // Never publish hands while anyone can still play the round.
  close(state: GameState) {
    const game = this.game;
    if (!game) return;
    game.settlement = state.settlement;
    game.summary.winner = state.settlement?.winningTeam;
    game.summary.count = game.steps.length;
    try {
      this.db.saveReplay(game, this.owners);
      this.game = undefined;
    } catch (error) {
      console.error('保存复盘失败', state.matchId, error);
    }
  }
}
