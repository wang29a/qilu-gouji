import type { Card, GameAction, SeatIndex } from '@gouji/shared';
import { canBeat, groupHandByRank, parsePlay, type ParsedPlay } from '../pattern.js';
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
export function solveDuel(state: GameState, seat: SeatIndex, other: SeatIndex, base: GameAction, goal: 'place' | 'round' = 'place'): GameAction | undefined {
  const { rules, turnSubState: sub } = state;
  if (!state.luanChanActive || (sub.kind !== 'LEAD' && sub.kind !== 'NORMAL_CLOCKWISE') ||
      (sub.kind === 'LEAD' && (sub.mustPlayFour || sub.mustHangJoker)) ||
      state.seats.some(p => p.burningActive)) return;
  const roundOnly = goal === 'round';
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
  // A mandatory pile of threes is never split or used in a reply.
  // Keep it implicit: code zero now means the final lead of all threes.
  const players = [me, them] as const;
  const piles = [me.hand, pool].map(groupHandByRank);
  const reserved = [0, 0];
  for (const [side, player] of players.entries()) {
    if (!rules.bieSan.enabled || player.exemptBieSan) continue;
    const pile = piles[side]!.get('3');
    if (!pile) return;
    reserved[side] = pile.length;
    piles[side]!.delete('3');
  }
  if (!piles[0]!.size) return;
  const groups = piles.map(byRank => [...byRank.values()]);
  const sizes = groups.map(hand => hand.reduce((n, pile) => n * (pile.length + 1), 1));
  const radix = Math.max(...sizes);
  const pairs = sizes[0]! * sizes[1]!;
  if (roundOnly && (radix > 512 || pairs > 8192)) return;
  if (radix > 2048 || pairs > 65536) {
    if (sub.kind === 'NORMAL_CLOCKWISE' && sub.lastPlay.seat === other &&
        canWaitForTrap(state, seat, pool)) return { type: 'PASS' };
    return;
  }

  // Use subsets of the two known hands. Include splits and wildcard plays
  // even if the normal heuristics would have saved the last joker or two.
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
  const ordered = candidates.map(list => [...list].sort((a, b) => b.play.totalCount - a.play.totalCount));
  const legal = [new Map<number, Move[]>(), new Map<number, Move[]>()] as const;
  function moves(side: Side, hand: number, last = 0): Move[] {
    const key = hand * radix + last;
    const cached = legal[side].get(key);
    if (cached) return cached;
    // Every pile uses the same prefix of card copies. Membership checks
    // therefore also enforce the available count for each rank.
    const held = subsets[side]![hand]!;
    const prev = parsed[1 - side]![last];
    const result = prev ? moves(side, hand).filter(({ play }) => canBeat(prev, play, rules)) :
      ordered[side]!.filter(({ play }) => play.cards.every(c => held.includes(c)));
    legal[side].set(key, result);
    return result;
  }

  const canTrap = rules.menPai.enabled && rules.menPai.condition === 'last_three';
  function lastThree(side: Side, hand: number) {
    if (!canTrap || players[side].exemptBieSan) return false;
    const held = subsets[side]![hand]!;
    return reserved[side] ? hand === 0 && reserved[side] === 1 : held.length === 1 && held[0]!.rank === '3';
  }

  // In a duel the defender can pass until the leader exposes a single 3.
  // If every possible final group can be beaten, this forces a trap.
  // Otherwise the leader can save one unbeatable group for last. If the
  // defender ever takes the lead earlier, the former leader can just pass.
  function safeLead(side: Side, hand: number, rival: number) {
    if (!canTrap || reserved[side] !== 1 || hand === 0) return true;
    const foe = side === 0 ? 1 : 0;
    return moves(side, hand).some(move => !moves(foe, rival, move.code).length);
  }
  function safeAfter(side: Side, hand: number, rival: number, move: Move) {
    const rest = hand - move.code;
    const foe = side === 0 ? 1 : 0;
    if (lastThree(side, rest)) return !moves(foe, rival, move.code).length;
    return safeLead(side, rest, rival);
  }

  // Reserve the bounded search for deciding who can go out first.
  const memo = new Map<number, boolean>();
  const exhausted = Symbol();
  let remaining = roundOnly ? 16384 : 65536;
  function winsAfter(side: Side, hand: number, rival: number, overRival: boolean, move: Move): boolean {
    const foe = side === 0 ? 1 : 0;
    if (overRival && lastThree(foe, rival)) return true;
    if (hand === move.code && !reserved[side]) return true;
    return !wins(foe, rival, hand - move.code, move.code);
  }
  function wins(side: Side, hand: number, rival: number, last: number): boolean {
    if (!hand && !last) return true; // Free lead with all reserved threes.
    const key = ((side * radix + hand) * radix + rival) * radix + last;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    if (--remaining < 0) throw exhausted;
    const foe = side === 0 ? 1 : 0;
    let ok = false;
    for (const move of moves(side, hand, last)) {
      if (winsAfter(side, hand, rival, !!last, move)) {
        ok = true;
        break;
      }
    }
    if (!ok && last) ok = !wins(foe, rival, hand, 0);
    memo.set(key, ok);
    return ok;
  }

  const own = sizes[0]! - 1, rival = sizes[1]! - 1;
  const prev = sub.kind === 'LEAD' ? null : parsePlay(sub.lastPlay.cards, rules);
  const overRival = sub.kind !== 'LEAD' && sub.lastPlay.seat === other;
  // Trap margin: +1 forces a trap, -1 exposes us to a forced trap.
  type Option = { action: GameAction; win: () => boolean; margin: () => number };
  const options: Option[] = [];
  if (sub.kind === 'NORMAL_CLOCKWISE') {
    // A third player may just have gone out. Resolve the real queue and
    // 接风 recipient, including the remaining player's right to overcall.
    const passed = applyPass(state, seat).state;
    const canReply = passed.turnSubState.kind === 'NORMAL_CLOCKWISE';
    const next = canReply ? applyPass(passed, other).state : passed;
    const ourLead = next.turnSubState.actor === seat;
    const replies = canReply && prev ? moves(1, rival).filter(move => canBeat(prev, move.play, rules)) : [];
    options.push({
      action: { type: 'PASS' },
      win() {
        if (replies.some(move => winsAfter(1, rival, own, false, move))) return false;
        return ourLead ? wins(0, own, rival, 0) : !wins(1, rival, own, 0);
      },
      margin() {
        if (ourLead) return safeLead(0, own, rival) ? 0 : -1;
        if (safeLead(1, rival, own) || replies.some(move => safeAfter(1, rival, own, move))) return 0;
        return 1;
      },
    });
  }
  const ranks = (cards: Card[]) => cards.map(c => c.rank).sort().join();
  const preferred = base.type === 'PLAY_CARDS' ? ranks(me.hand.filter(c => base.cardIds.includes(c.id))) : null;
  for (const move of candidates[0]!) {
    if (prev && !canBeat(prev, move.play, rules)) continue;
    const match = preferred === ranks(move.play.cards);
    const option: Option = {
      action: match ? base : { type: 'PLAY_CARDS', cardIds: move.play.cards.map(c => c.id) },
      win: () => winsAfter(0, own, rival, overRival, move),
      margin() {
        if (overRival && lastThree(1, rival)) return 1;
        return safeAfter(0, own, rival, move) ? 0 : -1;
      },
    };
    if (match) options.unshift(option);
    else options.push(option);
  }
  // A forced trap also guarantees the better place. Expert retains a
  // winning tactical move, even if another move could earn tribute.
  const weighTraps = !roundOnly && canTrap;
  if (weighTraps) {
    const trap = options.find(o => o.margin() > 0);
    if (trap) return trap.action;
  }
  try {
    const win = options.find(o => o.win());
    if (win || roundOnly) return win?.action;
    if (weighTraps) return (options.find(o => o.margin() >= 0) ?? options[0])?.action;
    return options[0]?.action;
  } catch (error) {
    if (error !== exhausted) throw error;
    // Never use a partially explored line.
    return;
  }
}
