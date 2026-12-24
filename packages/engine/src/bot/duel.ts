import type { Card, GameAction, SeatIndex } from '@gouji/shared';
import { canBeat, parsePlay, validateBieSanPlay, type ParsedPlay } from '../pattern.js';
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

// Two opponents left in 乱缠. A finished seat can still be holding its
// publicly known trapped 3. Never infer the contents of a failed burn.
export function solveDuel(state: GameState, seat: SeatIndex, other: SeatIndex, base: GameAction): GameAction | undefined {
  const { rules, turnSubState: sub } = state;
  if (!state.luanChanActive || (sub.kind !== 'LEAD' && sub.kind !== 'NORMAL_CLOCKWISE') ||
      state.seats.some(p => p.burningActive)) return;
  const me = state.seats[seat], them = state.seats[other];
  const large = Math.max(me.hand.length, them.hand.length) > 9 || me.hand.length + them.hand.length > 16;
  if (large && (them.hand.length !== 2 || sub.kind !== 'NORMAL_CLOCKWISE' || sub.lastPlay.seat !== other)) return;
  const pool = unseenCards(state, seat);
  for (const p of state.seats) {
    if (p.finishRank === null || !p.hand.length) continue;
    if (p.wasMenedBy === null || p.hand.length !== 1 || rules.menPai.condition !== 'last_three') return;
    const index = pool.findIndex(c => c.rank === '3');
    if (index < 0) return;
    pool.splice(index, 1);
  }
  if (pool.length !== them.hand.length) return;
  if (large) return canWaitForTrap(state, seat, pool) ? { type: 'PASS' } : undefined;

  // Use subsets of the two known hands. Include splits and wildcard plays
  // even if the normal heuristics would have saved the last joker or two.
  const players = [me, them] as const;
  const cards = [me.hand, pool] as const;
  type Side = 0 | 1;
  type Move = { mask: number; play: ParsedPlay };
  const subsets = cards.map(hand => Array.from({ length: 1 << hand.length },
    (_, mask) => hand.filter((_, i) => mask & (1 << i))));
  const parsed = subsets.map(sets => sets.map(set => parsePlay(set, rules)));
  const legal = [new Map<number, Move[]>(), new Map<number, Move[]>()] as const;
  function moves(side: Side, hand: number) {
    const cached = legal[side].get(hand);
    if (cached) return cached;
    const result: Move[] = [];
    const seen = new Set<string>();
    for (let mask = hand; mask; mask = (mask - 1) & hand) {
      const play = parsed[side]![mask];
      if (!play || !validateBieSanPlay(subsets[side]![hand]!, play.cards, rules, players[side].exemptBieSan)) continue;
      const ranks = play.cards.map(c => c.rank).join(',');
      if (seen.has(ranks)) continue;
      seen.add(ranks);
      result.push({ mask, play });
    }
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
    if (hand === move.mask) return 1;
    return -search(foe, rival, hand ^ move.mask, move.mask);
  }
  function search(side: Side, hand: number, rival: number, last: number): number {
    // Nine bits per mask. Zero last means free lead.
    const key = (side << 27) | (hand << 18) | (rival << 9) | last;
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

  const own = (1 << me.hand.length) - 1, rival = (1 << pool.length) - 1;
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
