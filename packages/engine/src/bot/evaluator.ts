import { isJoker, type Card, type RuleConfig } from '@gouji/shared';
import { groupHandByRank, parsePlay } from '../pattern.js';

export interface HandEvaluation {
  estimatedTurns: number;
  jokerCount: number;
  twoCount: number;
  goujiGroupCount: number;
}

export function evaluateHand(hand: readonly Card[], rules: RuleConfig): HandEvaluation {
  const groups = groupHandByRank(hand);
  const jokerCount = (groups.get('SJ')?.length ?? 0) + (groups.get('BJ')?.length ?? 0);
  const twoCount = groups.get('2')?.length ?? 0;

  let goujiGroupCount = 0;
  let normalGroups = 0;

  for (const [rank, cards] of groups.entries()) {
    if (isJoker(rank) || rank === '2') continue;
    normalGroups++;
    const parsed = parsePlay(cards, rules);
    if (parsed?.isGouji) {
      goujiGroupCount++;
    }
  }

  // Approximate turns needed (accounting for hanging jokers on weak groups)
  const estimatedTurns = Math.max(1, normalGroups + (twoCount > 0 ? 1 : 0));

  return {
    estimatedTurns,
    jokerCount,
    twoCount,
    goujiGroupCount,
  };
}
