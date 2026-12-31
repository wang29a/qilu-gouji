import type { GameAction, PlayerTableView } from '@gouji/shared';
import { canOpenPoint, groupHandByRank, isLegalViewerPlay, isPureGouji, parsePlay,
  type chooseBotAction, type GameState } from '../src/index.js';

// The legacy probe only changes replies. Isolate the effect of leading a
// point hand early without changing the incumbent's choice among openings.
export function pressLead(view: PlayerTableView, base: GameAction): GameAction {
  const {turnSubState:turn,viewerSeat, rules, myHand}=view;
  if (turn.kind!=='LEAD' || turn.mustHangJoker || turn.mustPlayFour ||
      !canOpenPoint(view,viewerSeat) || base.type!=='PLAY_CARDS') return base;
  const played=parsePlay(myHand.filter(c=>base.cardIds.includes(c.id)),rules);
  if (!played || isPureGouji(played)) return base;
  const groups=[...groupHandByRank(myHand).values()];
  const strength=(group:typeof myHand)=>group[0]!.weight + 2*group.length;
  const best=groups.filter(g=>isPureGouji(parsePlay(g,rules)!) && isLegalViewerPlay(view,g))
    .sort((a,b)=>strength(b)-strength(a))[0];
  return best ? {type:'PLAY_CARDS',cardIds:best.map(c=>c.id)} : base;
}

// Keep seat zero on the frozen policy, then prefer intact openings and
// contest an otherwise passed small single with a spare 2.
export function aggressive(s: GameState, previous: typeof chooseBotAction, level: 'expert' | 'master') {
  const action = previous(s, 0, level);
  const sub = s.turnSubState;
  if (sub.kind !== 'NORMAL_CLOCKWISE' || s.seats[sub.lastPlay.seat].team === s.seats[0].team) return action;
  const hand = s.seats[0].hand;
  if (!sub.lastPlay.isGouji && canOpenPoint(s, 0)) {
    const group = [...groupHandByRank(hand).values()].find(g => g.length === sub.lastPlay.totalCount &&
      g[0]!.weight > sub.lastPlay.cards[0]!.weight && isPureGouji(parsePlay(g, s.rules)!));
    if (group) return { type: 'PLAY_CARDS' as const, cardIds: group.map(c => c.id) };
  }
  if (action.type === 'PASS' && sub.lastPlay.totalCount === 1 && sub.lastPlay.cards[0]!.weight < 15 &&
      hand.filter(c => c.weight >= 15).length > 1) {
    const two = hand.find(c => c.rank === '2');
    if (two) return { type: 'PLAY_CARDS' as const, cardIds: [two.id] };
  }
  return action;
}

export function moveCode(action: GameAction) {
  return action.type === 'PLAY_CARDS' ? (action.asBurn ? 'burn ' : 'play ') +
    [...action.cardIds].sort((a,b)=>a-b).join(',') : action.type;
}
