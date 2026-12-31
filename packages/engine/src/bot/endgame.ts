import { sortCardsDesc, type Card, type GameAction, type SeatIndex } from '@gouji/shared';
import { shuffleCards } from '../deck.js';
import { burnFilter, trackBurns } from '../burnHistory.js';
import { canForfeitPoint, canYieldToTeam, hasOpeningGroup, isFourLocked } from '../gouji.js';
import { findLeadPlays, groupHandByRank } from '../pattern.js';
import { beginRollout } from '../phases/playing.js';
import type { GameState } from '../state.js';
import { isSafe, unseenCards } from './memory.js';
import { canWaitForTrap, solveDuel } from './duel.js';
import { canSwingRound, struggled, teamLeads } from './partnership.js';

type Policy = (state: GameState, seat: SeatIndex) => GameAction;

// Late in a round short hands often consist of a single rank with a
// stopper. Deal whole ranks from the shuffled pool when possible, starting
// with the shortest hands. Never move an already reserved three or four.
function dealGroups(shuffled: Card[], slots: SeatIndex[], reserved: GameState['seats']) {
  const hands = new Map<SeatIndex, Card[]>();
  const sizes = [...new Set(slots)].map(seat => ({ seat, size: slots.filter(s => s === seat).length }));
  const take = (index: number) => shuffled.splice(index, 1)[0]!;
  for (const { seat, size } of sizes.sort((a,b) => a.size - b.size)) {
    const hand: Card[] = [];
    hands.set(seat, hand);
    if (size === shuffled.length) {
      hand.push(...shuffled);
      break;
    }
    if (size === 1 || reserved[seat].hand.some(c => c.rank === '4')) {
      const stopper = shuffled.findIndex(c => c.weight >= 15);
      if (stopper >= 0) hand.push(take(stopper));
    }
    while (hand.length < size) {
      const groups = groupHandByRank(shuffled);
      const group = [...groups.values()].find(g => g[0]!.weight < 15 && g.length <= size - hand.length);
      if (!group) {
        hand.push(take(0));
        continue;
      }
      for (const card of group) hand.push(take(shuffled.indexOf(card)));
      const spare = shuffled.filter(c => c.weight >= 15);
      if (spare.length >= size - hand.length) {
        for (const card of spare.slice(0, size - hand.length)) hand.push(take(shuffled.indexOf(card)));
      }
    }
  }
  return [...new Set(slots)].flatMap(s => hands.get(s)!);
}

// Build alternative deals from public information. Never use the deal seed,
// other players' actual card identities, or the server's burn eligibility queue.
export function hiddenDeals(state: GameState, seat: SeatIndex, unseen: Card[], budget: number, grouped = 0,
    exactOnly = false) {
  const pool = unseen.slice();
  const seats = state.seats.map(p => p.seat === seat ? p : { ...p, hand: [] }) as GameState['seats'];
  // Relative order makes a rotated position produce identical samples.
  const clockwise = [...seats.slice(seat + 1), ...seats.slice(0, seat)];
  // Allocate forced cards before filling any free slots, including after
  // the four has been unlocked without opening in the scramble.
  for (const p of clockwise) {
    if (!state.seats[p.seat].hand.length) continue;
    const reserved: string[] = [];
    if (state.rules.bieSan.enabled && !p.exemptBieSan) reserved.push('3');
    if (state.rules.deckMode === 'single4' && !state.playedFourSeats.includes(p.seat)) reserved.push('4');
    if (reserved.length > state.seats[p.seat].hand.length) return;
    for (const rank of reserved) {
      const index = pool.findIndex(c => c.rank === rank);
      if (index < 0) return;
      p.hand.push(...pool.splice(index, 1));
    }
  }
  // The list of unknown slots is fixed by the public hand sizes. Never
  // use the original hands as a shortcut, even when there is only one deal.
  const slots = clockwise.flatMap(p =>
    Array<SeatIndex>(state.seats[p.seat].hand.length - p.hand.length).fill(p.seat));
  if (slots.length !== pool.length) return;
  function assign(cards: Card[]): GameState {
    const result = seats.map(p => p.seat === seat ? p : { ...p, hand: p.hand.slice() }) as GameState['seats'];
    cards.forEach((card, i) => result[slots[i]!]!.hand.push(card));
    for (const p of result) if (p.seat !== seat) p.hand = sortCardsDesc(p.hand);
    return { ...state, seats: result };
  }
  // With two unknown hands, enumerate each allocation if it fits inside
  // the same search budget. Keep distinct physical copies equiprobable:
  // drawing one of two kings is twice as likely as drawing a lone queen.
  const receivers = new Set(slots);
  if (receivers.size <= 1) return grouped ? [] : [assign(pool)];
  if (receivers.size === 2 && pool.length <= budget) {
    const take = slots.indexOf(slots.at(-1)!);
    let ways = 1;
    for (let n = 1; n <= take; n++) ways = ways * (pool.length - n + 1) / n;
    if (ways <= budget) {
      if (grouped) return []; // All allocations were already scored.
      const deals: GameState[] = [];
      const first: Card[] = [];
      function visit(start: number) {
        if (first.length === take) {
          deals.push(assign([...first, ...pool.filter(c => !first.includes(c))]));
          return;
        }
        for (let i = start; i <= pool.length - take + first.length; i++) {
          first.push(pool[i]!);
          visit(i + 1);
          first.pop();
        }
      }
      visit(0);
      return deals;
    }
  }
  if (exactOnly) return;
  return Array.from({length: grouped || budget}, (_, i) => {
    const cards = shuffleCards(pool, 7919 * (i + 1) + pool.length);
    return assign(grouped ? dealGroups(cards, slots, seats) : cards);
  });
}

// A few lucky survivors of rejection sampling can dominate all other
// moves. Only replace the normal estimate if we can check every split
// AND play every remaining case within the existing largest rollout budget.
export function burnDeals(state: GameState, seat: SeatIndex, unseen: Card[]) {
  if (!state.luanChanActive || !state.burnHistory || state.rules.deckMode !== 'single4' ||
      !state.rules.bieSan.enabled || !state.rules.bieSan.sixThrees) return;
  const all = hiddenDeals(state, seat, unseen, 96, 0, true);
  if (!all || all.length <= 1) return;
  const accept = burnFilter(state, seat);
  if (!accept) return;
  const possible = all.filter(accept);
  if (!possible.length || possible.length === all.length || possible.length > 12) return;
  return possible;
}

function playOut(start: GameState, action: GameAction, policy: Policy) {
  return runRollout(beginRollout(start), action, policy);
}

// Offline audits attach a recording step to the same simulator, so the
// timing-sensitive live path does not have to build a second transcript.
export function runRollout(rollout: ReturnType<typeof beginRollout>, action: GameAction, policy: Policy) {
  const next = rollout.state;
  rollout.step(action);
  for (let step = 0; step < 160 && next.phase === 'PLAYING'; step++) {
    const sub = next.turnSubState;
    const actor = sub.actor;
    // The normal rollout policy often takes a cheap trick immediately.
    // In a heads-up finish the other master can instead force a trap.
    const wait = next.finishOrder.length === 4 && sub.kind === 'NORMAL_CLOCKWISE' &&
      canWaitForTrap(next, actor, next.seats[sub.lastPlay.seat].hand);
    rollout.step(wait ? { type: 'PASS' } : policy(next, actor));
  }
  return next.settlement;
}

function score(start: GameState, seat: SeatIndex, action: GameAction, policy: Policy) {
  const result = playOut(start, action, policy);
  if (!result) return;
  const team = start.seats[seat].team;
  // Only transfers across teams matter here. A teammate giving a tribute
  // to another teammate is neither a team gain nor a team loss.
  let net = 0;
  for (const t of result.nextTributes) {
    if (start.seats[t.toSeat].team === team) net += t.count;
    if (start.seats[t.fromSeat].team === team) net -= t.count;
  }
  const margin = result.rankings.reduce((sum, p) =>
    sum + (p.team === team ? p.scoreDelta : -p.scoreDelta), 0);
  // Break ties on actual overlapping cross-team debts. A trap may
  // carry no tribute, or the last player may owe a teammate instead.
  let trapMargin = 0;
  for (const t of result.nextTributes) {
    if (t.reason !== 'MEN' || start.seats[t.fromSeat].team === start.seats[t.toSeat].team) continue;
    const alsoOwesLuo = result.nextTributes.some(u => u.reason === 'LUO' && u.fromSeat === t.fromSeat &&
      start.seats[u.toSeat].team !== start.seats[t.fromSeat].team);
    if (alsoOwesLuo) trapMargin += start.seats[t.fromSeat].team === team ? -1 : 1;
  }
  const ours = result.rankings.filter(p => p.team === team);
  const rankSum = ours.reduce((sum, p) => sum + p.finishRank, 0);
  const last = Number(ours.some(p => p.finishRank === 6));
  const trapped = ours.filter(p => p.wasMened).length;
  return { win: Number(result.winningTeam === team), rankSum, last, net, trapped, trapMargin, margin };
}

// Compare a few alternatives on identical deals. On a tie keep the tactical choice.
export function planEndgame(state: GameState, seat: SeatIndex, base: GameAction, replies: Card[][], teamEndgame: boolean, policy: Policy): GameAction {
  const { turnSubState: sub, rules } = state;
  const me = state.seats[seat];
  if (me.burningActive || sub.kind === 'BURN_WINDOW' || sub.kind === 'GOUJI_YIELDED' ||
      (sub.kind === 'LEAD' && (sub.mustPlayFour || sub.mustHangJoker))) return base;
  const active = state.seats.filter(p => p.finishRank === null);
  const enemy = active.find(p => p.team !== me.team);
  // Going out with five seats active closes the opening window, changes
  // who can reply to a Gouji and may strand an ally's four. Look ahead
  // before committing even if the other hands are still relatively long.
  const atTransition = active.length === 5 && rules.endgame.luanChanTrigger === 4 &&
    sub.kind !== 'LEAD' && replies.length > 0 && base.type === 'PLAY_CARDS' &&
    me.hand.length - base.cardIds.length <= 4;
  const remaining = active.reduce((n, p) => n + p.hand.length, 0);
  if (!enemy || remaining > (atTransition ? 72 : 42)) return base;
  if (active.length === 2) {
    const solved = solveDuel(state, seat, enemy.seat, base);
    if (solved) return solved;
  }
  // Only reconsider responses that survived the tactical checks.
  if (sub.kind !== 'LEAD' && !replies.length) return base;
  if (base.type === 'PLAY_CARDS' && base.cardIds.length === me.hand.length) return base;
  const moves = sub.kind === 'LEAD' ? findLeadPlays(me.hand, rules, {
    exemptBieSan: me.exemptBieSan, mustHangJoker: false,
    fourLocked: isFourLocked(state, seat) || (canForfeitPoint(state, seat) && hasOpeningGroup(me.hand, rules)),
  }) : replies;
  const options = [base];
  if (canYieldToTeam(state) && base.type !== 'YIELD_TO_TEAM') {
    options.push({ type: 'YIELD_TO_TEAM' });
  }
  if (sub.kind !== 'LEAD' && base.type !== 'PASS') options.push({ type: 'PASS' });
  const candidates = [moves[0], moves[1], moves.at(-1)];
  if (teamEndgame && sub.kind === 'LEAD' && state.luanChanActive && active.length >= 3) {
    candidates.push(...teamLeads(state, seat, moves));
  }
  // With only one natural group and the reserved 3, the ordinary lead
  // generator has just one choice. Compare two ways to hold a card back
  // before exposing that 3. Never split a guaranteed winner.
  const last = moves[0];
  const compareSplits = sub.kind === 'LEAD' && active.length >= 3 &&
    rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
    rules.bieSan.enabled && !me.exemptBieSan && me.hand.some(c => c.rank === '3') &&
    last && last.length === me.hand.length - 1 && last.length >= 2 &&
    last[0]!.weight >= 5 && last[0]!.weight <= 14 && !isSafe(state, seat, last);
  if (compareSplits) candidates.push(last.slice(0, 1), last.slice(0, -1));
  for (const cards of candidates) {
    if (!cards || options.some(a => a.type === 'PLAY_CARDS' && a.cardIds.length === cards.length &&
      cards.every(c => a.cardIds.includes(c.id)))) continue;
    options.push({ type: 'PLAY_CARDS', cardIds: cards.map(c => c.id) });
  }
  if (options.length < 2) return base;

  // Suits and deck copies cannot affect the distribution of unknown ranks.
  const unseen = sortCardsDesc(unseenCards(state, seat));
  if (unseen.length !== state.seats.reduce((n, p) => n + (p.seat === seat ? 0 : p.hand.length), 0)) return base;
  const scores = options.map(() => ({
    wins: 0, groupWins: 0, rankSum: 0, last: 0, net: 0, trapped: 0, trapMargin: 0, margin: 0,
  }));
  const known = active.length === 2 && state.seats.every(p => p.finishRank === null || !p.hand.length);
  // Once down to a singleton and the reserved 3, the next lead is
  // forced. Compare outcomes before breaking up the last protected group.
  const nearTrap = rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
    rules.bieSan.enabled && !me.exemptBieSan && me.hand.filter(c => c.rank === '3').length === 1 &&
    options.some(a => a.type === 'PLAY_CARDS' && me.hand.length - a.cardIds.length <= 2);
  const samples = known ? 1 : (nearTrap || atTransition) ? 12 : 5;
  // Two low passes of the same width are weak evidence, never a void.
  // A sampled hand with a cheap intact answer is less plausible. Halve
  // its influence for ALL moves together. Never inspect real hidden ranks.
  const misses: { player: SeatIndex; width: number }[] = [];
  if (teamEndgame && active.length >= 3) {
    const widths = new Set(state.recentTricks.map(t => t.count));
    for (const p of active) if (p.seat !== seat) {
      for (const width of widths) {
        if (p.hand.length >= width && struggled(state, p.seat, width)) misses.push({ player: p.seat, width });
      }
    }
  }
  const exact = trackBurns && active.length >= 3 ? burnDeals(state, seat, unseen) : undefined;
  const deals = exact ?? hiddenDeals(state, seat, unseen, samples);
  if (!deals) return base;
  for (const deal of deals) {
    const weight = misses.some(({player, width}) =>
      [...groupHandByRank(deal.seats[player].hand).values()].some(g =>
        g.length === width && g[0]!.weight >= 11 && g[0]!.weight <= 13)) ? 0.5 : 1;
    const outcomes = options.map(a => score(deal, seat, a, policy));
    // Never compare a completed result with a rollout cut off mid-trick.
    if (outcomes.some(outcome => !outcome)) continue;
    outcomes.forEach((outcome, j) => {
      scores[j]!.wins += weight * outcome!.win;
      scores[j]!.rankSum += weight * outcome!.rankSum;
      scores[j]!.last += weight * outcome!.last;
      scores[j]!.net += weight * outcome!.net;
      scores[j]!.trapped += weight * outcome!.trapped;
      scores[j]!.trapMargin += weight * outcome!.trapMargin;
      scores[j]!.margin += weight * outcome!.margin;
    });
  }
  // A tie between passing and overcalling can hide a short rival ready
  // to go out, or an ally who can take the trick. Test those alternatives
  // on the same three grouped deals before comparing places and tribute.
  // These are stress cases, not additional equally likely random samples.
  if (!exact && teamEndgame && sub.kind === 'NORMAL_CLOCKWISE' && active.length >= 3 &&
      rules.bieSan.enabled && rules.wildcard.twoAsWildcard) {
    const most = Math.max(...scores.map(s => s.wins));
    const tied = scores.map((_, i) => i).filter(i => scores[i]!.wins === most);
    // These extra worlds break ties on team wins only. Once the
    // remaining places cannot change the winning team, all their votes
    // are identical. The main search still scores places, traps and tribute.
    if (tied.length > 1 && canSwingRound(state.seats)) {
      for (const deal of hiddenDeals(state, seat, unseen, samples, 3) ?? []) {
        const outcomes = tied.map(i => playOut(deal, options[i]!, policy));
        if (outcomes.some(o => !o)) continue;
        tied.forEach((i,j) => { scores[i]!.groupWins += Number(outcomes[j]!.winningTeam === me.team); });
      }
    }
  }
  // One extra team win always takes precedence. For equal wins, a place
  // gained by any ally offsets one card of tribute or one exposure to a
  // trap. This preserves close calls without letting one trap veto a run
  // which moves multiple partners up the table.
  const balance = (s: typeof scores[number]) => s.net - s.rankSum - s.trapped;
  let best = 0;
  scores.forEach((value, i) => {
    const incumbent = scores[best]!;
    const advantage = (value.wins - incumbent.wins) ||
      (value.groupWins - incumbent.groupWins) ||
      (balance(value) - balance(incumbent)) ||
      (value.net - incumbent.net) || (incumbent.trapped - value.trapped) ||
      (incumbent.last - value.last) ||
      (value.trapMargin - incumbent.trapMargin) ||
      (value.margin - incumbent.margin);
    if (advantage > 0) best = i;
  });
  return options[best]!;
}
