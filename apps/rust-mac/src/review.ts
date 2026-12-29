import { applyAction, isPublicForcedPass, type GameState } from '@gouji/engine';
import { BOT_LEVELS, type GameAction, type SeriesScore, type PlayerFinishRank } from '@gouji/shared';
import { actor, type Match } from './match.js';
import { trickCardLabel } from '@gouji/table/tableLabels';

// A round records accepted actions, not regenerated bot choices. The starting
// state already includes the deal and buy-three operations. The tape also
// covers tribute and automatic passes.
export interface RoundTape {
  manual?: number[];
  lessons?: import('@gouji/table/coach').Lesson[] | null;
  start: GameState;
  series: SeriesScore;
  actions: GameAction[];
}
export interface Cursor {
  index: number;
  count: number;
  description: string;
  retry: boolean;
}

export type ArchivedRound = Pick<Match, 'settings' | 'avatars'> & {
  tape: RoundTape;
  rank: PlayerFinishRank;
  won: boolean;
  score: number;
};

const capacity = 6;
export function recentRounds(raw: unknown, match?: Match): ArchivedRound[] {
  const rounds: ArchivedRound[] = Array.isArray(raw) ? raw.filter(r =>
    r?.tape?.start?.seats?.length === 6 && typeof r.tape.start.matchId === 'string' &&
    Array.isArray(r.tape.actions) && r.tape.actions.length && r.tape.series?.wins?.length === 2 &&
    r.avatars?.length === 6 && BOT_LEVELS.includes(r.settings?.level) &&
    Number.isInteger(r.rank) && r.rank >= 1 && r.rank <= 6 && Number.isFinite(r.score)
  ) : [];
  const me = match?.state.settlement?.rankings.find(p => p.seat === 0);
  if (me && match?.tape?.actions.length) {
    const { settings, avatars, tape } = match;
    const old = rounds.findIndex(r => r.tape.start.matchId === match.state.matchId);
    if (old >= 0) rounds.splice(old, 1);
    rounds.unshift({ settings, avatars, tape, rank: me.finishRank, won: match.state.settlement!.winningTeam === 0, score: me.scoreDelta });
  }
  return rounds.slice(0, capacity);
}

export class Review {
  private cache = new Map<number, GameState>();
  private tape: RoundTape;
  private source: Pick<Match, 'settings' | 'avatars'>;
  constructor(readonly original?: Match, readonly archived?: ArchivedRound) {
    const source = archived ?? original;
    if ((!archived && !original?.state.settlement) || !source?.tape?.actions.length) throw Error('这局没有完整牌谱');
    this.source = source;
    this.tape = source.tape;
    this.cache.set(0, this.tape.start);
  }
  private position(target: number) {
    let start = target;
    while (start > 0 && !this.cache.has(start)) start--;
    let state = this.cache.get(start)!;
    for (let i = start; i < target; i++) {
      const seat = actor(state);
      if (seat === null) throw Error('这局牌谱不完整');
      state = applyAction(state, seat, this.tape.actions[i]).state;
      if ((i + 1) % 16 === 0) this.cache.set(i + 1, state);
    }
    return state;
  }
  seek(index: number) {
    const { actions, series } = this.tape;
    index = Math.max(0, Math.min(actions.length - 1, index));
    const state = this.position(index);
    const seat = actor(state);
    if (seat === null) throw Error('无法还原此手');
    const move = actions[index];
    const player = state.seats[seat];
    const cards = 'cardIds' in move ? player.hand.filter((c) => move.cardIds.includes(c.id)) : [];
    const action =
      move.type === 'PASS'
        ? '过'
        : move.type === 'YIELD_TO_TEAM'
          ? '让牌'
          : move.type === 'SUBMIT_TRIBUTE'
            ? '进贡'
            : move.type === 'RETURN_TRIBUTE'
              ? '还贡'
              : move.asBurn
                ? '烧牌'
                : '出';
    const description = player.nickname + ' ' + action + ' ' + (cards.length ? trickCardLabel(cards) : '');
    const cursor: Cursor = {
      index,
      count: actions.length,
      description,
      retry: seat === 0 && !isPublicForcedPass(state),
    };
    const match: Match = {
      avatars: this.source.avatars,
      settings: this.source.settings,
      state,
      series,
      seq: index,
      previous: actions[index - 1]?.type,
      log: [],
      tape: undefined,
      facts: undefined,
      reward: undefined,
    };
    return { match, cursor };
  }
  nextDecision(from: number) {
    const total = this.tape.actions.length;
    for (let i = 1; i <= total; i++) {
      const index = (from + i) % total;
      const s = this.position(index);
      if (actor(s) === 0 && !isPublicForcedPass(s)) return this.seek(index);
    }
    throw Error('这局没有可重打的决定');
  }
}
