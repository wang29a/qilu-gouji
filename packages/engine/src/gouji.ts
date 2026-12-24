import { isJoker, type Card, type PlayerTableView, type RuleConfig, type SeatIndex } from '@gouji/shared';
import { canBeat, passesPostPlayChecks, findBeatingPlays, groupHandByRank, parsePlay, type ParsedPlay } from './pattern.js';
import type { PlayerSeatState } from './state.js';
import { getActiveSeats, opponentOf, teamOf, type GameState, type TrickPlay } from './state.js';

export function usesPointFour(rules: RuleConfig): boolean {
  return rules.kaiDian.enabled && (rules.deckMode === 'full_216' || rules.deckMode === 'single4');
}

export function canOpenPoint(state: GameState | PlayerTableView, seat: SeatIndex): boolean {
  return state.rules.kaiDian.enabled && !state.seats[seat].openedPoint && !state.seats[seat].forfeitedPoint &&
    !state.luanChanActive && getActiveSeats(state).length > 4;
}

// With no draws during play, an absent natural opening group can never
// be built later. Twos and jokers cannot make a group eligible.
export function hasOpeningGroup(hand: readonly Card[], rules: RuleConfig): boolean {
  return [...groupHandByRank(hand).values()].some(g => isPureGouji(parsePlay(g, rules)!));
}

export function canForfeitPoint(state: GameState | PlayerTableView, seat: SeatIndex): boolean {
  const sub = state.turnSubState;
  if (state.phase !== 'PLAYING' || sub.kind !== 'LEAD' || sub.actor !== seat ||
      sub.mustPlayFour || sub.mustHangJoker || !usesPointFour(state.rules) || !canOpenPoint(state, seat)) return false;
  const hand = 'myHand' in state ? (state.viewerSeat === seat ? state.myHand : []) : state.seats[seat].hand;
  return hand.some(c => c.rank === '4');
}

// Only an unforced lead can voluntarily forfeit. Keep the previous release
// for a player down to fours and threes or after the opening window closes.
export function isFourLocked(state: GameState, seat: SeatIndex): boolean {
  const sub = state.turnSubState;
  if (state.phase !== 'PLAYING' || (sub.kind === 'LEAD' && sub.actor === seat && !sub.mustHangJoker)) return false;
  return usesPointFour(state.rules) && canOpenPoint(state, seat) && state.seats[seat].hand.some(c => c.rank !== '3' && c.rank !== '4');
}

export function isPureGouji(play: Pick<TrickPlay, 'cards' | 'baseRank' | 'isGouji'>): boolean {
  return play.isGouji && !!play.baseRank && ['10', 'J', 'Q', 'K', 'A'].includes(play.baseRank) &&
    play.cards.every(c => c.rank === play.baseRank);
}

// Offer the action based on public information only. The burn queue
// checks the actual hands only after the opponent commits to yielding.
export function canYieldToTeam(state: GameState): boolean {
  const { turnSubState: sub, rules } = state;
  if (state.luanChanActive || sub.kind !== 'GOUJI_OPPONENT' || sub.burnsOffered || rules.shaoPai.burnFirst ||
      (state.seats[sub.attacker].burningActive && !rules.shaoPai.allowCounterBurn) ||
      !rules.endgame.allowYield || !rules.shaoPai.enabled) return false;
  return state.seats.some(p => p.seat !== sub.actor && p.team === state.seats[sub.actor].team &&
    p.finishRank === null && (!rules.kaiDian.enabled || p.openedPoint) &&
    p.hand.length >= sub.lastPlay.totalCount + Number(rules.bieSan.enabled && !p.exemptBieSan));
}

/**
 * Check if `candidateSeat` is eligible and capable of burning `lastPlay`.
 */
export function canPlayerBurn(
  candidate: PlayerSeatState,
  attackerSeat: SeatIndex,
  opponentSeat: SeatIndex,
  lastPlayCards: readonly Card[],
  rules: RuleConfig
): boolean {
  if (!rules.shaoPai.enabled) return false;
  if (rules.kaiDian.enabled && !candidate.openedPoint) return false;
  if (candidate.finishRank !== null) return false;
  if (candidate.seat === attackerSeat || candidate.seat === opponentSeat) return false;

  if (!rules.shaoPai.canBurnTeammate && teamOf(candidate.seat) === teamOf(attackerSeat)) {
    return false;
  }

  const parsedPrev = parsePlay(lastPlayCards, rules);
  if (!parsedPrev) return false;

  const beating = findBeatingPlays(candidate.hand, parsedPrev, rules, {
    exemptBieSan: candidate.exemptBieSan,
    mustHangJoker: false,
    reserveOneJokerForNextHand: rules.shaoPai.mustHangJokerEveryHand,
    maxResults: 1,
  });

  return beating.length > 0;
}

/**
 * Validate whether a specific `selectedCards` play is a legal burn against `prevPlay`.
 */
export function validateBurnPlay(
  burner: PlayerSeatState,
  selectedCards: readonly Card[],
  prevPlay: ParsedPlay,
  rules: RuleConfig
): boolean {
  if (!rules.shaoPai.enabled) return false;
  if (rules.kaiDian.enabled && !burner.openedPoint) return false;
  const parsedNext = parsePlay(selectedCards, rules);
  if (!parsedNext) return false;

  return canBeat(prevPlay, parsedNext, rules) && passesPostPlayChecks(burner.hand, selectedCards, rules, {
    exemptBieSan: burner.exemptBieSan,
    mustHangJoker: false,
    reserveOneJokerForNextHand: rules.shaoPai.mustHangJokerEveryHand,
  });
}

/**
 * Check if a seat qualifies for Anti-Tribute (抗贡).
 */
export function checkSeatAntiTribute(hand: readonly Card[], rules: RuleConfig): boolean {
  if (rules.tribute.antiTributeRule === 'none') return false;
  const bjCount = hand.filter((c) => c.rank === 'BJ').length;
  const sjCount = hand.filter((c) => c.rank === 'SJ').length;
  const totalJokers = bjCount + sjCount;

  if (rules.tribute.antiTributeRule === 'four_jokers') {
    return totalJokers >= 4;
  }
  // two_big_jokers_plus: 2+ BJ or 3+ total jokers
  return bjCount >= 2 || totalJokers >= 3;
}

export function handHasJoker(hand: readonly Card[]): boolean {
  return hand.some((c) => isJoker(c.rank));
}

/** Number of consecutive Gouji plays between the same opposite seats. */
export function duelLength(history: readonly TrickPlay[]): number {
  let count = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const play = history[i]!;
    if (!play.isGouji || (count && opponentOf(play.seat) !== history[i + 1]!.seat)) break;
    count++;
  }
  return count;
}
