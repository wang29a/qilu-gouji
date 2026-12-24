import type { Card, RuleConfig, SeatIndex } from '@gouji/shared';
import { canOpenPoint } from '../gouji.js';
import { groupHandByRank, parsePlay } from '../pattern.js';
import { capacity, type GameState } from '../state.js';
import { isSafe } from './memory.js';

export function cappedByBigJokers(count: number, rules: RuleConfig) {
  return count > 0 && (count > 1 || !rules.wildcard.doubleBeatsSingleBigJoker);
}

// In a scramble a player with three cards, one of them a reserved 3, can
// never beat a triple. A 2 may be worth more as the third card than as a
// high single. Test the whole route to the 3 before saving a stopper.
export function finishLine(state: GameState, seat: SeatIndex, countCards: boolean, replies?: Card[][]) {
  const me = state.seats[seat];
  const { rules } = state;
  if (!rules.bieSan.enabled || me.exemptBieSan || me.burningActive) return;
  const hand = me.hand.filter(c => c.rank !== '3');
  if (hand.length === 0 || hand.length === me.hand.length) return;
  // Preserve the opening plan (including any mandatory four) unless an
  // already legal reply takes us straight to the reserved threes.
  if (canOpenPoint(state, seat) && replies?.[0]?.length !== hand.length) return;
  const groups = groupHandByRank(hand);
  const ordinary = [...groups.values()].filter(g => g[0]!.weight < 15);
  if (ordinary.length > 2) return;
  const enemies = state.seats.filter(p => p.finishRank === null && p.team !== me.team);
  const width = Math.max(0, ...enemies.map(p => capacity(state, p.seat)));
  const big = groups.get('BJ') ?? [];
  if (!enemies.length || (!countCards && !big.length && hand.length <= width)) return;

  function controls(cards: Card[]) {
    const parsed = parsePlay(cards, rules);
    if (!parsed) return false;
    return cards.length > width || cappedByBigJokers(parsed.bigJokerCount, rules) ||
      (countCards && isSafe(state, seat, cards));
  }
  if (replies) {
    // A contested first move is worthwhile if it leaves a protected last
    // group. Never use this exception to take a partner's lead or cover a 3.
    const sub = state.turnSubState;
    const contest = sub.kind !== 'LEAD' && state.seats[sub.lastPlay.seat].team !== me.team;
    let attempt: Card[] | undefined;
    for (const cards of replies) {
      const rest = hand.filter(c => !cards.includes(c));
      if (rest.length && !controls(rest)) continue;
      if (controls(cards)) return cards;
      if (!contest || !rest.length || attempt) continue;
      const play = parsePlay(cards, rules)!;
      if (play.isPureTwo || (play.smallJokerCount > 0 && !play.bigJokerCount && ordinary.length === 2)) {
        attempt = cards;
      }
    }
    return attempt;
  }
  // Find a partition into two protected plays. Keep each rank intact and
  // distribute the wildcards, trying the fewest additions to the lead first.
  if (ordinary.length !== 2) return;
  const twos = groups.get('2') ?? [], small = groups.get('SJ') ?? [];
  // If both orders work, keep the lower lead and preserve the stronger
  // group as cover. The hand's input order may vary across replays.
  const first = ordinary[0]![0]!.weight < ordinary[1]![0]!.weight ? ordinary[0]! : ordinary[1]!;
  for (let b = 0; b <= big.length; b++) {
    for (let j = 0; j <= small.length; j++) {
      for (let n = 0; n <= twos.length; n++) {
        const lead = [...first, ...twos.slice(0, n), ...small.slice(0, j), ...big.slice(0, b)];
        if (controls(lead) && controls(hand.filter(c => !lead.includes(c)))) return lead;
      }
    }
  }
}
