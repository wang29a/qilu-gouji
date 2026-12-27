import type { Card, SeatIndex } from '@gouji/shared';
import { canOpenPoint, isPureGouji } from '../gouji.js';
import { groupHandByRank, parsePlay } from '../pattern.js';
import { jieFengRecipient } from '../router.js';
import { capacity, getClockwiseActiveSeatsAfter, type GameState } from '../state.js';
import { isSafe } from './memory.js';
import { cappedByBigJokers, finishLine } from './finish.js';

// A single refusal may be tactical. Require two different tricks for the
// same player and width, and discard that inference as soon as they play it.
function struggled(state: GameState, seat: SeatIndex, count: number) {
  let misses = 0;
  for (let i = state.recentTricks.length - 1; i >= 0; i--) {
    const trick = state.recentTricks[i]!;
    if (trick.count !== count) continue;
    if (trick.played.includes(seat)) return false;
    if (trick.passedLow.includes(seat) && ++misses === 2) return true;
  }
  return false;
}

// Try a different width using only intact, ordinary groups. The same test
// applies before contesting the lead and again when we actually win it.
export function changeWidth(state: GameState, seat: SeatIndex, count: number, groups: Card[][]) {
  const me = state.seats[seat];
  if (state.recentTricks.length < 2 || me.hand.length <= 6 || me.burningActive) return;
  const order = getClockwiseActiveSeatsAfter(state, seat);
  const enemies = order.filter(s => state.seats[s].team !== me.team);
  for (const next of order) {
    const n = capacity(state, next);
    if (n <= 0 || state.seats[next].team !== me.team || !struggled(state, next, count)) continue;
    // Keep an enemy pinned if they too have been missing this width.
    // Don't offer them a way out before the intended partner gets a turn.
    let best: Card[] | undefined;
    let cost = Infinity;
    candidate: for (const cards of groups) {
      const width = cards.length;
      const rank = cards[0]!.weight;
      if (width === count || width > n || rank < 5 || rank > 10 ||
          struggled(state, next, width) || parsePlay(cards, state.rules)!.isGouji) continue;
      let risk = 0;
      for (const enemy of enemies) {
        const room = capacity(state, enemy);
        if (room < width) continue;
        if (room === width || (room <= 4 && room < count)) continue candidate;
        if (order.indexOf(enemy) > order.indexOf(next) || struggled(state, enemy, width)) continue;
        if (struggled(state, enemy, count)) continue candidate;
        risk++;
      }
      const price = rank + 3 * risk;
      if (price < cost) { best = cards; cost = price; }
    }
    if (best) return best;
  }
}

// Give the nearest short partner a low, complete group to follow. Don't feed
// an equally short enemy first or assume that all remaining cards match.
export function supportLead(state: GameState, seat: SeatIndex, candidates: Card[][]) {
  const me = state.seats[seat];
  if (me.hand.length <= 6 || me.burningActive) return;
  const low = candidates.filter(c => c.every(x => x.weight <= 10) && !parsePlay(c, state.rules)!.isGouji);
  const blocked = new Set<number>();
  for (const next of getClockwiseActiveSeatsAfter(state, seat)) {
    const n = capacity(state, next);
    if (n < 1 || n > 3) continue;
    if (state.seats[next].team !== me.team) blocked.add(n);
    else if (!blocked.has(n) && !struggled(state, next, n)) {
      const feed = low.find(cards => cards.length === n);
      if (feed) return feed;
    }
  }
  if (blocked.size && low.length > 1 && blocked.has(low[0]!.length)) {
    return low.find(cards => !blocked.has(cards.length));
  }
  if (low.length > 1) return changeWidth(state, seat, low[0]!.length, low);
}

export function supportReply(state: GameState, seat: SeatIndex, beating: Card[][], countCards: boolean) {
  const sub = state.turnSubState;
  if (sub.kind !== 'NORMAL_CLOCKWISE' || !beating.length) return;
  const ally = state.seats[sub.lastPlay.seat];
  const me = state.seats[seat];
  if (ally.burningActive || ally.finishRank !== null) return;
  const rules = state.rules;
  const n = sub.lastPlay.totalCount;
  if (ally.hand.length === 1 && rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
      !ally.exemptBieSan && rules.bieSan.enabled) {
    // In a three-seat scramble the last enemy may be waiting behind us.
    // The partner's 3 is public under bieSan. Taking over their play
    // cancels the trap even when we cannot immediately finish ourselves.
    const threats = sub.queue.filter(s => state.seats[s].team !== me.team && capacity(state, s) >= n);
    if (!threats.length) return;
    if (countCards && isSafe(state, seat, sub.lastPlay.cards)) return;
    if (countCards && state.luanChanActive && state.seats.filter(p => p.finishRank === null).length === 3) {
      const line = finishLine(state, seat, true, beating);
      if (line) return line;
      // Do not simply move the exposed 3 to our own seat.
      if (me.exemptBieSan || me.hand.length - n !== 1) return beating[0];
      return beating.find(cards => isSafe(state, seat, cards));
    }
    if (jieFengRecipient(state, seat) !== ally.seat || sub.lastPlay.isGouji) return;
    // We may need one more protected lead before our 3. The wind can
    // still be intercepted, but covering now removes the immediate trap.
    return finishLine(state, seat, countCards, beating);
  }
  // A feed needs a receiver. Never take away a partner's closing lead
  // or their Gouji. A protected run to the 3 can use a stopper here.
  if (ally.hand.length <= 4 || sub.lastPlay.isGouji) return;
  const run = finishLine(state, seat, countCards, beating);
  if (run) return run;

  if (ally.hand.length <= 8 || sub.lastPlay.cards.some(c => c.weight > 10)) return;
  const groups = groupHandByRank(me.hand);
  const intact = beating.filter(cards => {
    const rank = cards[0]!.rank;
    return groups.get(rank)!.length === n && cards.every(c => c.rank === rank);
  });
  if (canOpenPoint(state, seat) && ally.openedPoint) {
    const point = intact.find(cards => isPureGouji(parsePlay(cards, rules)!));
    if (point) return point;
  }

  // If we pass last, our partner already owns the lead. Otherwise let
  // both of us clear a weak group before opponents raise the price.
  if (!sub.queue.some(s => state.seats[s].team !== me.team && capacity(state, s) >= n)) return;
  const cheap = intact.find(cards => cards[0]!.weight <= 11 && !parsePlay(cards, rules)!.isGouji);
  if (!cheap || (me.hand.length > 6 && me.hand.length - n > 3)) return cheap;
  // Near the finish, accept a low feed only if even losing this trick
  // leaves one complete, capped group in front of the reserved three.
  if (canOpenPoint(state, seat) || !rules.bieSan.enabled || me.exemptBieSan) return;
  const rest = me.hand.filter(c => c.rank !== '3' && !cheap.includes(c));
  const last = parsePlay(rest, rules);
  if (last && cappedByBigJokers(last.bigJokerCount, rules)) return cheap;
}

export function allyCanReceive(state: GameState, seat: SeatIndex, count: number) {
  return state.seats.some(s => s.team === state.seats[seat].team && s.seat !== seat &&
    capacity(state, s.seat) >= count && (capacity(state, s.seat) === count || canOpenPoint(state, s.seat)));
}

// Extra candidates for the master's paired rollouts only. In a scramble a
// teammate down to their reserved 3 can be trapped by the next enemy.
// Compare a cheap cover and a stopper with passing, but never move the
// exposed 3 to our own seat. The queue here is public clockwise order.
export function rescueOptions(state: GameState, seat: SeatIndex, beating: Card[][]): Card[][] {
  const { rules, turnSubState: sub } = state;
  if (!state.luanChanActive || sub.kind !== 'NORMAL_CLOCKWISE' || !beating.length ||
      !rules.bieSan.enabled || !rules.menPai.enabled || rules.menPai.condition !== 'last_three') return [];
  const me = state.seats[seat], ally = state.seats[sub.lastPlay.seat];
  const width = sub.lastPlay.totalCount;
  if (ally.team !== me.team || ally.hand.length !== 1 || ally.exemptBieSan || ally.finishRank !== null ||
      !sub.queue.some(s => state.seats[s].team !== me.team && capacity(state, s) >= width) ||
      isSafe(state, seat, sub.lastPlay.cards)) return [];
  const safe = beating.find(cards => isSafe(state, seat, cards));
  if (!me.exemptBieSan && me.hand.length === width + 1) return safe ? [safe] : [];
  return safe ? [beating[0]!, safe] : [beating[0]!, beating[beating.length - 1]!];
}

// Ordinary lead generation keeps ranks intact. Also try changing the
// width to give a short partner a chance, or to shut every enemy out.
export function teamLeads(state: GameState, seat: SeatIndex, groups: Card[][]): Card[][] {
  const me = state.seats[seat];
  const order = getClockwiseActiveSeatsAfter(state, seat);
  const enemies = order.filter(s => state.seats[s].team !== me.team);
  const maxEnemy = Math.max(...enemies.map(s => capacity(state, s)));
  const twos = state.rules.wildcard.twoAsWildcard ? me.hand.filter(c => c.rank === '2') : [];
  const ordinary = groups.filter(g => g[0]!.weight >= 5 && g[0]!.weight <= 14);
  const options: Card[][] = [];
  const widen = (g: Card[], n: number) => [...g, ...twos.slice(0, n - g.length)];
  // Prefer spending fewer twos. Keep triples, pairs and kickers available
  // separately in the original options; the simulations decide the cost.
  const lock = ordinary.filter(g => g.length <= maxEnemy && g.length + twos.length > maxEnemy)
    .sort((a,b) => b.length - a.length)[0];
  if (lock) options.push(widen(lock, maxEnemy + 1));
  for (const partner of order) {
    if (state.seats[partner].team !== me.team) continue;
    const n = capacity(state, partner);
    if (n < 1 || n > 4 || struggled(state, partner, n)) continue;
    if (enemies.some(s => capacity(state, s) === n && order.indexOf(s) < order.indexOf(partner))) continue;
    const feed = ordinary.find(g => g[0]!.weight <= 10 && g.length === n) ??
      ordinary.find(g => g[0]!.weight <= 10 && g.length + twos.length >= n);
    if (!feed) continue;
    options.push(feed.length > n ? feed.slice(0, n) : widen(feed, n));
    break;
  }
  return options;
}
