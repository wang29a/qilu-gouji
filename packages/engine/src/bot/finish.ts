import type { Card, RuleConfig, SeatIndex } from '@gouji/shared';
import { canOpenPoint } from '../gouji.js';
import { groupHandByRank, parsePlay } from '../pattern.js';
import { capacity, type GameState } from '../state.js';
import { isSafe } from './memory.js';

export function cappedByBigJokers(count: number, rules: RuleConfig) {
  return count > 0 && (count > 1 || !rules.wildcard.doubleBeatsSingleBigJoker);
}

// With an opponent still holding a longer hand we can wait for another
// chance. Keep the last stopper for a bare single, or for a whole group
// in a scramble where any enemy can reply. Don't stall a short race.
export function exposesFinish(state: GameState, seat: SeatIndex, cards: Card[]) {
  const me = state.seats[seat];
  const left = me.hand.length - cards.length;
  if (left < 2 || (left > 2 && !state.luanChanActive)) return false;
  const rest = me.hand.filter(c => c.rank !== '3' && !cards.includes(c));
  if (rest.length !== left - 1 || rest.some(c => c.weight >= 15) || !parsePlay(rest, state.rules)) return false;
  return state.seats.some(p => p.team !== me.team && p.finishRank === null && p.hand.length > me.hand.length) &&
    !isSafe(state, seat, rest);
}

// When only two plain ranks and optional twos remain, compare both
// orders with the same kickers. Jokers have separate uses as stoppers.
export function keepProtectedGroup(state: GameState, seat: SeatIndex, candidates: Card[][]) {
  const { rules } = state, me = state.seats[seat];
  if (!rules.bieSan.enabled || me.exemptBieSan || me.burningActive ||
      !rules.menPai.enabled || rules.menPai.condition !== 'last_three' ||
      canOpenPoint(state, seat) || me.hand.some(c => c.weight > 15) ||
      me.hand.filter(c => c.rank === '3').length !== 1) return;
  // findLeadPlays supplies one intact group per rank in ascending order.
  const groups = candidates.filter(g => g[0]!.weight < 15);
  if (groups.length !== 2) return;
  const low = groups[0]!, high = groups[1]!;
  if (low.length <= high.length) return;
  const twos = me.hand.filter(c => c.rank === '2');
  const long = [...low, ...twos], short = [...high, ...twos];
  if (isSafe(state, seat, long) && parsePlay(short, rules) && !isSafe(state, seat, short)) return high;
}

// A long hand can run out before much shorter enemies if every play
// exceeds their public capacity or is capped. Spend big jokers where
// they replace the most attachments, then fill the remaining gaps.
export function protectedGroups(hand: Card[], width: number, rules: RuleConfig) {
  const groups = groupHandByRank(hand);
  const big = groups.get('BJ') ?? [];
  const small = groups.get('SJ') ?? [];
  const twos = rules.wildcard.twoAsWildcard ? groups.get('2') ?? [] : [];
  const piles = [...groups.values()].filter(g => g[0]!.weight < 15 ||
    (g[0]!.rank === '2' && !rules.wildcard.twoAsWildcard));
  if (!piles.length || groups.has('3')) return;
  const cap = rules.wildcard.doubleBeatsSingleBigJoker ? 2 : 1;
  const gap = (cards: Card[]) => Math.max(0, width + 1 - cards.length);
  piles.sort((a,b) => a.length - b.length || a[0]!.weight - b[0]!.weight);
  const total = big.length + small.length + twos.length;
  let cost = 0, usedBig = 0;
  for (const pile of piles) {
    const need = gap(pile);
    if (need > cap && big.length - usedBig >= cap) {
      pile.push(...big.slice(usedBig, usedBig + cap));
      usedBig += cap;
    } else cost += need;
    if (cost + usedBig > total) return;
  }
  const spare = [...twos, ...small, ...big.slice(usedBig)];
  let i = 0;
  for (const pile of piles) {
    if (pile.some(c => c.rank === 'BJ')) continue;
    const need = gap(pile);
    pile.push(...spare.slice(i, i + need));
    i += need;
  }
  // Keep the strongest pile for last. Check the actual play rules as
  // well as the size bound (rooms may forbid mixed jokers).
  piles.sort((a,b) => a[0]!.weight - b[0]!.weight);
  piles.at(-1)!.push(...spare.slice(i));
  for (const pile of piles) {
    const parsed = parsePlay(pile, rules);
    if (!parsed || (pile.length <= width && !cappedByBigJokers(parsed.bigJokerCount, rules))) return;
  }
  return piles;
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
  if (ordinary.length > 2 && !state.luanChanActive) return;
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
  if (ordinary.length > 2) {
    // With a partner still in and just one rival on a single and a 3,
    // spending a big joker to run out can lose the chance to trap them.
    // Keep the usual cheap reply or pass. A bare 3 is already exposed.
    const rival = enemies[0]!;
    if (replies && big.length && enemies.length === 1 && width === 1 &&
        rules.deckMode === 'single4' && !rival.exemptBieSan &&
        rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
        state.turnSubState.kind === 'NORMAL_CLOCKWISE' && state.turnSubState.lastPlay.seat === rival.seat &&
        state.seats.some(p => p.team === me.team && p.seat !== seat && p.finishRank === null)) return;
    // No claim about an ally taking the lead. This only proves that a
    // rival cannot beat any of our remaining groups if allies pass.
    const cap = rules.wildcard.doubleBeatsSingleBigJoker ? 2 : 1;
    if (hand.length < (ordinary.length - Math.floor(big.length / cap)) * (width + 1)) return;
    if (!replies) return protectedGroups(hand, width, rules)?.[0];
    for (const cards of replies) {
      if (!controls(cards)) continue;
      if (protectedGroups(hand.filter(c => !cards.includes(c)), width, rules)) return cards;
    }
    return;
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
