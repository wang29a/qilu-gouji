import type { RoundSettlement, TeamIndex } from './view.js';

export const SERIES_MODES = ['free', 'best3', 'best5', 'points6'] as const;
export type SeriesMode = typeof SERIES_MODES[number];
export const SERIES_NAMES: Record<SeriesMode, string> = {
  free: '无限连局', best3: '三局两胜', best5: '五局三胜', points6: '六局积分赛',
};

export interface SeriesScore {
  mode: SeriesMode;
  wins: [number, number];
  points: [number, number];
  // Contracted cross-team tribute, before exemptions and the next deal.
  netA: number;
  streak: number;
  lastWinner: TeamIndex | null;
  result: TeamIndex | 'draw' | null;
}

export function newSeries(mode: SeriesMode): SeriesScore {
  return { mode, wins: [0, 0], points: [0, 0], netA: 0, streak: 0, lastWinner: null, result: null };
}

export function scoreRound(previous: SeriesScore, round: RoundSettlement): SeriesScore {
  if (previous.result !== null || round.roundNumber !== previous.wins[0] + previous.wins[1] + 1) {
    throw Error('比赛轮次不匹配');
  }
  const winner = round.winningTeam;
  const next: SeriesScore = { ...previous, wins: [...previous.wins], points: [...previous.points],
    lastWinner: winner, streak: previous.lastWinner === winner ? previous.streak + 1 : 1 };
  next.wins[winner]++;
  for (const p of round.rankings) next.points[p.team] += p.scoreDelta;
  for (const t of round.nextTributes) next.netA += (t.fromSeat % 2 - t.toSeat % 2) * t.count;
  if (next.mode === 'points6' && round.roundNumber === 6) {
    const margin = next.points[0] - next.points[1] || next.wins[0] - next.wins[1];
    next.result = margin === 0 ? 'draw' : margin > 0 ? 0 : 1;
  } else if ((next.mode === 'best3' && next.wins[winner] === 2) ||
             (next.mode === 'best5' && next.wins[winner] === 3)) {
    next.result = winner;
  }
  return next;
}
