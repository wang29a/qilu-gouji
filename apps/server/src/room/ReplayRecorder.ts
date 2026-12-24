import type { GameState } from '@gouji/engine';
import type { BotLevel, GameAction, PublicGameEvent, ReplayGame, RoomSeatMember, SeatIndex } from '@gouji/shared';
import type { AppDb } from '../db/schema.js';

export class ReplayRecorder {
  // A departing human may later be replaced. Access belongs to the original participants.
  private owners: { id: string; seat: SeatIndex }[];
  private game?: ReplayGame;

  constructor(private db: AppDb, private room: string, private level: BotLevel, private seats: RoomSeatMember[]) {
    this.owners = seats.flatMap(s => s.isBot || !s.playerId ? [] : [{ id: s.playerId, seat: s.seat }]);
  }

  record(before: GameState, seat: SeatIndex, action: GameAction, events: PublicGameEvent[]) {
    if (before.phase !== 'PLAYING' || action.type === 'SUBMIT_TRIBUTE' || action.type === 'RETURN_TRIBUTE') return;
    // Record actual hands at the first playable turn, after all forced exchanges.
    const game: ReplayGame = this.game ??= {
      summary: {
        matchId: before.matchId, room: this.room, round: before.roundNumber, rules: before.rules.name,
        level: this.level, createdAt: Date.now(), count: 0,
      },
      players: this.seats.map(s => ({
        nickname: s.isBot ? s.nickname!.replace(/\(AI\)$/, '') : s.nickname!,
        avatar: s.avatar, hand: before.seats[s.seat].hand.slice(),
      })),
      steps: [], buyThree: before.buyThreeRecords, tributes: before.tributeRecords, settlement: null,
    };
    const actor = before.seats[seat];
    game.steps.push({
      seat, kind: action.type, events, lead: before.turnSubState.kind === 'LEAD',
      cards: action.type === 'PLAY_CARDS' ? actor.hand.filter(c => action.cardIds.includes(c.id)) : [],
      auto: !this.seats[seat].isBot && (actor.isBot || actor.trustee || !actor.connected),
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
