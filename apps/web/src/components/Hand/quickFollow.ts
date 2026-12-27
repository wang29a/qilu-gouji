import { canBeat, parsePlay, passesPostPlayChecks } from '@gouji/engine';
import { RANK_WEIGHT, type Card, type PlayerTableView, type Rank } from '@gouji/shared';
import { selectionIssue, suggestedPlays } from '../ActionBar/decision.js';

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
      exemptBieSan, mustHangJoker: view.turnSubState.mustHangJoker,
      reserveOneJokerForNextHand: burning && rules.shaoPai.mustHangJokerEveryHand,
    })) {
      choices.set(rank, group);
    }
  }
  return choices;
}

// The toolbar and G key use the same choice, regardless of rack layout.
// Preserve the higher ranks and never add a wildcard on an ordinary follow.
export function quickGouji(view: PlayerTableView, columns: { rank: Rank; cards: Card[] }[], responses = quickFollows(view, columns)) {
  if (view.phase !== 'PLAYING' || view.turnSubState.mustPlayFour ||
      !(view.allowedActions.includes('PLAY_CARDS') || view.allowedActions.includes('BURN_PLAY'))) return;
  const lead = view.turnSubState.kind === 'LEAD';
  if (lead && view.turnSubState.mustHangJoker) {
    return suggestedPlays(view).find(cards => parsePlay(cards, view.rules)?.isGouji && !selectionIssue(view, cards));
  }
  for (const col of [...columns].sort((a, b) => RANK_WEIGHT[a.rank] - RANK_WEIGHT[b.rank])) {
    const cards = lead ? col.cards : responses.get(col.rank);
    if (cards && parsePlay(cards, view.rules)?.isGouji && !selectionIssue(view, cards)) return cards;
  }
}
