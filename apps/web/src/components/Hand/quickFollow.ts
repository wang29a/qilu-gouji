import { canBeat, parsePlay, passesPostPlayChecks } from '@gouji/engine';
import type { Card, PlayerTableView, Rank } from '@gouji/shared';

// Suggest only a natural, single-rank response. Spending a wildcard is a manual decision.
export function quickFollows(view: PlayerTableView, columns: {rank: Rank; cards: Card[]}[]) {
  const choices = new Map<Rank, Card[]>();
  const last = view.currentTrick.lastPlay;
  const burning = view.allowedActions.includes('BURN_PLAY');
  if (view.phase !== 'PLAYING' || !last || (!burning && !view.allowedActions.includes('PLAY_CARDS'))) {
    return choices;
  }
  const { rules, myHand } = view;
  const prev = parsePlay(last.cards, rules);
  if (!prev) return choices;
  const { exemptBieSan } = view.seats[view.viewerSeat]!;
  const needed = prev.totalCount;
  for (const { rank, cards } of columns) {
    if (view.fourLocked && rank === '4') continue;
    if (cards.length < needed) continue;
    const group = cards.slice(0, needed);
    const play = parsePlay(group, rules);
    if (play && canBeat(prev, play, rules) && passesPostPlayChecks(myHand, group, rules, {
      exemptBieSan, mustHangJoker: false,
      reserveOneJokerForNextHand: burning && rules.shaoPai.mustHangJokerEveryHand,
    })) {
      choices.set(rank, group);
    }
  }
  return choices;
}
