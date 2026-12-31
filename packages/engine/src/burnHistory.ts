import { RANK_WEIGHT, type Card, type Rank, type SeatIndex } from '@gouji/shared';
import { findBeatingPlays, parsePlay } from './pattern.js';
import { opponentOf, type GameState, type TrickPlay } from './state.js';

// Only a frozen comparison build opts in. Live saves and replays keep
// their usual shape and the baseline master policy.
declare const __QILU_BURN_HISTORY__: boolean;
export const trackBurns = typeof __QILU_BURN_HISTORY__ !== 'undefined' && __QILU_BURN_HISTORY__;

// Only public actions, never the unconsumed burn queue. Offset indexes cards
// this seat exposed AFTER a particular offer. Arrays are copy-on-write since
// the private simulation shares old observations with its parent.
export type BurnHistory = Partial<Record<SeatIndex, {
  shown: Rank[];
  windows: { against: Rank[]; offset: number; offered: boolean; exempt: boolean }[];
}>>;

export function observePlayed(state: GameState, seat: SeatIndex, cards: Card[]) {
  const old = state.burnHistory?.[seat];
  if (!old) return;
  state.burnHistory = { ...state.burnHistory,
    [seat]: { ...old, shown: old.shown.concat(cards.map(c => c.rank)) } };
}

// Called only when passing has actually closed the trick. The opponent
// passed first, then every eligible burner was given a turn and passed.
// Yield, pre-emptive burn, counter-burn and interrupted queues are ignored.
export function observeClosedWindow(state: GameState, play: TrickPlay) {
  const { rules } = state;
  if (state.luanChanActive || !rules.shaoPai.enabled || rules.shaoPai.burnFirst ||
      !play.isGouji || play.isBurn || state.seats[play.seat].burningActive) return;
  const opponent = opponentOf(play.seat);
  const replies = play.replies;
  if (!replies || replies[0]?.seat !== opponent || replies.some(r => r.kind !== 'PASS')) return;
  const against = play.cards.map(c => c.rank);
  for (const p of state.seats) {
    if (p.seat === play.seat || p.seat === opponent || p.finishRank !== null ||
        (rules.kaiDian.enabled && !p.openedPoint) ||
        (!rules.shaoPai.canBurnTeammate && p.team === state.seats[play.seat].team)) continue;
    const old = state.burnHistory?.[p.seat] ?? { shown: [], windows: [] };
    const window = { against, offset: old.shown.length, offered: replies.some(r => r.seat === p.seat),
      exempt: p.exemptBieSan };
    state.burnHistory = { ...state.burnHistory,
      [p.seat]: { shown: old.shown, windows: [...old.windows, window] } };
  }
}

// A sample's physical IDs come from a reference deck. Use disjoint IDs
// when adding previously exposed ranks back into a hypothetical hand.
function exposed(rank: Rank, i: number): Card {
  return { rank, id: -1 - i, weight: RANK_WEIGHT[rank], suit: null, deck: 0 };
}

export function burnFilter(state: GameState, viewer: SeatIndex) {
  if (!state.burnHistory) return;
  const { rules } = state;
  const tests: ((sample: GameState) => boolean)[] = [];
  for (const p of state.seats) {
    if (p.seat === viewer || p.finishRank !== null) continue;
    const history = state.burnHistory[p.seat];
    if (!history) continue;
    const shown = history.shown.map(exposed);
    for (const w of history.windows) {
      const prev = parsePlay(w.against.map(exposed), rules);
      if (!prev) continue;
      const later = shown.slice(w.offset);
      const opts = { exemptBieSan: w.exempt, mustHangJoker: false,
        reserveOneJokerForNextHand: rules.shaoPai.mustHangJokerEveryHand, maxResults: 1 };
      tests.push(sample => {
        const hand = sample.seats[p.seat].hand;
        const couldBurn = findBeatingPlays(later.length ? hand.concat(later) : hand, prev, rules, opts).length > 0;
        return couldBurn === w.offered;
      });
    }
  }
  if (tests.length) return (sample: GameState) => tests.every(test => test(sample));
}
