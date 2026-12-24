import type { Card, GameAction, SeatIndex } from '@gouji/shared';
import { canBeat, groupHandByRank, parsePlay, validateBieSanPlay, type ParsedPlay } from '../pattern.js';
import { applyPass } from '../phases/playing.js';
import type { GameState } from '../state.js';
import { unseenCards } from './memory.js';

// The rival led and will be forced to lead their only non-three if we
// pass. In a real game rivalCards must be reconstructed from the ledger.
// During lookahead these are the cards of a hypothetical deal.
export function canWaitForTrap(state: GameState, seat: SeatIndex, rivalCards: readonly Card[]) {
  const { rules, turnSubState: sub } = state;
  if (rivalCards.length !== 2 || sub.kind !== 'NORMAL_CLOCKWISE' || !state.luanChanActive ||
      !rules.menPai.enabled || rules.menPai.condition !== 'last_three' || !rules.bieSan.enabled) return false;
  const rival = state.seats[sub.lastPlay.seat], me = state.seats[seat];
  if (rival.team === me.team || rival.finishRank !== null || rival.exemptBieSan ||
      rival.burningActive || me.burningActive || !rivalCards.some(c => c.rank === '3')) return false;
  const forced = rivalCards.find(c => c.rank !== '3');
  // In single-card play no wildcard attachment is possible.
  return !!forced && me.hand.some(c => c.weight > forced.weight);
}

// A pile of n identical ranks has n + 1 possible remaining counts.
// Each digit counts one rank. The full hand is the last index, and a
// legal move can be subtracted without borrowing across digits.
function rankSubsets(groups: Card[][]) {
  const hands: Card[][] = [[]];
  for (const group of groups) {
    const stride = hands.length;
    for (let n = 1; n <= group.length; n++) {
      const pile = group.slice(0, n);
      for (let i = 0; i < stride; i++) hands.push([...hands[i]!, ...pile]);
    }
  }
  return hands;
}

// Two opponents left in 乱缠. A finished seat can still be holding its
// publicly known trapped 3. Never infer the contents of a failed burn.
export function solveDuel(state: GameState, seat: SeatIndex, other: SeatIndex, base: GameAction): GameAction | undefined {
  const { rules, turnSubState: sub } = state;
  if (!state.luanChanActive || (sub.kind !== 'LEAD' && sub.kind !== 'NORMAL_CLOCKWISE') ||
      state.seats.some(p => p.burningActive)) return;
  const me = state.seats[seat], them = state.seats[other];
  const pool = unseenCards(state, seat);
  for (const p of state.seats) {
    if (p.finishRank === null || !p.hand.length) continue;
    if (p.wasMenedBy === null || p.hand.length !== 1 || rules.menPai.condition !== 'last_three') return;
    const index = pool.findIndex(c => c.rank === '3');
    if (index < 0) return;
    pool.splice(index, 1);
  }
  if (pool.length !== them.hand.length) return;
  // Keep the previous joint search budget (2^16 pairs of hands), but
  // spend it on distinct choices rather than suits or deck copies.
  const groups = [me.hand, pool].map(cards => [...groupHandByRank(cards).values()]);
  const sizes = groups.map(piles => piles.reduce((n, pile) => n * (pile.length + 1), 1));
  const radix = Math.max(...sizes);
  if (radix > 2048 || sizes[0]! * sizes[1]! > 65536) {
    if (sub.kind === 'NORMAL_CLOCKWISE' && sub.lastPlay.seat === other &&
        canWaitForTrap(state, seat, pool)) return { type: 'PASS' };
    return;
  }

  // Use subsets of the two known hands. Include splits and wildcard plays
  // even if the normal heuristics would have saved the last joker or two.
  const players = [me, them] as const;
  type Side = 0 | 1;
  type Move = { code: number; play: ParsedPlay };
  const subsets = groups.map(rankSubsets);
  const parsed = subsets.map(sets => sets.map(set => parsePlay(set, rules)));
  const candidates = parsed.map(plays => {
    const result: Move[] = [];
    for (let code = plays.length - 1; code > 0; code--) {
      const play = plays[code];
      if (play) result.push({ code, play });
    }
    return result;
  });
  const legal = [new Map<number, Move[]>(), new Map<number, Move[]>()] as const;
  function moves(side: Side, hand: number) {
    const cached = legal[side].get(hand);
    if (cached) return cached;
    // Every pile uses the same prefix of card copies. Membership checks
    // therefore also enforce the available count for each rank.
    const held = subsets[side]![hand]!;
    const result = candidates[side]!.filter(({ play }) =>
      play.cards.every(c => held.includes(c)) &&
      validateBieSanPlay(held, play.cards, rules, players[side].exemptBieSan));
    legal[side].set(hand, result);
    return result;
  }

  // Values are from the acting side's perspective. Winning the higher
  // place dominates the extra tribute for trapping or being trapped.
  const memo = new Map<number, number>();
  const canTrap = rules.menPai.enabled && rules.menPai.condition === 'last_three';
  function value(side: Side, hand: number, rival: number, overRival: boolean, move: Move): number {
    const foe = side === 0 ? 1 : 0;
    const rest = subsets[foe]![rival]!;
    if (overRival && canTrap && !players[foe].exemptBieSan && rest.length === 1 && rest[0]!.rank === '3') return 2;
    if (hand === move.code) return 1;
    return -search(foe, rival, hand - move.code, move.code);
  }
  function search(side: Side, hand: number, rival: number, last: number): number {
    // Avoid 32-bit truncation on larger hands. Zero last means free lead.
    const key = ((side * radix + hand) * radix + rival) * radix + last;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const foe = side === 0 ? 1 : 0;
    const prev = parsed[foe]![last];
    let best = -Infinity;
    for (const move of moves(side, hand)) {
      if (prev && !canBeat(prev, move.play, rules)) continue;
      best = Math.max(best, value(side, hand, rival, !!prev, move));
      if (best === 2) break;
    }
    if (prev && best < 2) best = Math.max(best, -search(foe, rival, hand, 0));
    memo.set(key, best);
    return best;
  }

  const own = sizes[0]! - 1, rival = sizes[1]! - 1;
  const prev = sub.kind === 'LEAD' ? null : parsePlay(sub.lastPlay.cards, rules);
  let best = -Infinity;
  let pick: GameAction = { type: 'PASS' };
  if (sub.kind === 'NORMAL_CLOCKWISE') {
    // The last play may belong to a third player who just went out.
    // Let the real queue and 接风 rules resolve any passes over that play.
    const passed = applyPass(state, seat).state;
    const canReply = passed.turnSubState.kind === 'NORMAL_CLOCKWISE';
    const next = canReply ? applyPass(passed, other).state : passed;
    best = next.turnSubState.actor === seat ? search(0, own, rival, 0) : -search(1, rival, own, 0);
    if (canReply && prev) {
      for (const move of moves(1, rival)) {
        if (canBeat(prev, move.play, rules)) best = Math.min(best, -value(1, rival, own, false, move));
      }
    }
  }
  for (const move of moves(0, own)) {
    if (prev && !canBeat(prev, move.play, rules)) continue;
    const score = value(0, own, rival, sub.kind !== 'LEAD' && sub.lastPlay.seat === other, move);
    const ids = move.play.cards.map(c => c.id);
    const preferred = base.type === 'PLAY_CARDS' && ids.length === base.cardIds.length && ids.every(id => base.cardIds.includes(id));
    if (score > best || (score === best && preferred)) {
      best = score;
      pick = { type: 'PLAY_CARDS', cardIds: ids };
    }
  }
  return Number.isFinite(best) ? pick : undefined;
}
