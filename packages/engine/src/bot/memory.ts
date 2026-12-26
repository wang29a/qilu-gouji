import type { Card, SeatIndex } from '@gouji/shared';
import { createDeckForMode } from '../deck.js';
import { findBeatingPlays, parsePlay } from '../pattern.js';
import { capacity, opponentOf, reachesLuanChan, type GameState } from '../state.js';

// Pool every unknown card together. If even that pool cannot beat the play,
// no actual opponent can. A possible reply is never assumed to be certain.
export function isSafe(state: GameState, seat: SeatIndex, cards: Card[]) {
  const me = state.seats[seat];
  const play = parsePlay(cards, state.rules);
  if (!play) return false;
  const { rules } = state;
  const opposite = opponentOf(seat);
  // A Gouji normally goes to the opposite seat. If a trap or failed burn
  // could change the active seats on this play, use the wider bound.
  const last = state.currentTrickLastPlay;
  const target = last && state.seats[last.seat];
  const restricted = play.isGouji && !state.luanChanActive &&
    !reachesLuanChan(state, cards.length === me.hand.length) &&
    state.seats[opposite].finishRank === null && !target?.burningActive && target?.hand.length !== 1;
  const threat = state.seats.some(p => {
    if (p.team === me.team || capacity(state, p.seat) < cards.length) return false;
    if (!restricted || p.seat === opposite) return true;
    // A non-opponent must be eligible to burn. Only use public eligibility,
    // never the server's queue or the identities of other players' cards.
    return rules.shaoPai.enabled && (!rules.kaiDian.enabled || p.openedPoint);
  });
  if (!threat) return true;
  const unseen = unseenCards(state, seat);
  return findBeatingPlays(unseen, play, rules, {
    mustHangJoker: false, exemptBieSan: true, maxResults: 1,
  }).length === 0;
}

export function unseenCards(state: GameState, seat: SeatIndex): Card[] {
  const played = { ...state.playedRanks };
  const mine = new Set(state.seats[seat].hand.map(c => c.id));
  return createDeckForMode(state.rules).filter(({ rank, id }) => {
    if (mine.has(id)) return false;
    const count = played[rank] ?? 0;
    if (!count) return true;
    played[rank] = count - 1;
    return false;
  });
}
