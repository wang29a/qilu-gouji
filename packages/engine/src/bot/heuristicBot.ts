import {
  botProfile,
  type BotLevel,
  type BotStyle,
  type Card,
  type GameAction,
  type PlayerTableView,
  type RuleConfig,
  type SeatIndex,
} from '@gouji/shared';
import { groupHandByRank, findBeatingPlays, findLeadPlays, parsePlay, passesPostPlayChecks } from '../pattern.js';
import { getClockwiseActiveSeatsAfter, type GameState } from '../state.js';
import { canForfeitPoint, canOpenPoint, duelLength, hasOpeningGroup, isFourLocked, isPureGouji } from '../gouji.js';
import { returnableCards, tributePayment } from '../phases/tribute.js';
import { BOT_SKILLS, type BotSkills } from './skills.js';
import { behindOnPoints, canSwingRound, changeWidth, needsOpening, openingChances, styleLead, supportLead } from './partnership.js';
import { isSafe } from './memory.js';
import { finishLine, keepProtectedGroup } from './finish.js';
import { solveDuel } from './duel.js';
import { planEndgame } from './endgame.js';
import { chooseReply } from './reply.js';

// One display interval for the whole chain of publicly forced passes.
export const FORCED_PASS_HOLD_MS = 1700;

// Active seat order stays fixed until someone plays again. Old pass
// labels can survive a change of leader within this trick.
export function successivePasses(state: GameState | PlayerTableView) {
  const sub = state.turnSubState;
  if (sub.kind !== 'NORMAL_CLOCKWISE' || sub.actor == null) return 0;
  const last = 'currentTrick' in state ? state.currentTrick.lastPlay : state.currentTrickLastPlay;
  if (!last) return 0;
  return Math.max(0, getClockwiseActiveSeatsAfter(state, last.seat).indexOf(sub.actor));
}

/** Allow time to read the table without revealing anything about the bot's next move. */
export function botPauseMs(state: GameState, previousAction?: GameAction['type']): number {
  if (state.phase !== 'PLAYING') return 1400;
  const { kind } = state.turnSubState;
  if (kind === 'LEAD') return 2300;
  const last = state.currentTrickLastPlay;
  const previous = state.currentTrickHistory.at(-2);
  const highlight = previousAction === 'PLAY_CARDS' && last && (last.isBurn ||
    state.seats[last.seat].finishRank === 1 || (previous && state.seats[previous.seat].wasMenedBy === last.seat));
  const hold = highlight ? 450 : 0;
  if (kind === 'GOUJI_OPPONENT') {
    return (duelLength(state.currentTrickHistory) > 1 ? 2600 : 3100) + hold;
  }
  if (kind === 'NORMAL_CLOCKWISE' && previousAction === 'PASS') return successivePasses(state) > 1 ? 780 : 1000;
  return previousAction === 'PASS' || previousAction === 'YIELD_TO_TEAM' ? 1300 : 2100 + hold;
}

/**
 * Choose a smart, always-legal GameAction for `seat` in the current GameState.
 */
export function chooseBotAction(state: GameState, seat: SeatIndex, level: BotLevel = 'regular'): GameAction {
  const skills = BOT_SKILLS[level];
  const style = state.neutralBots ? undefined : botProfile(state.seats[seat])?.style;
  return chooseWithSkills(state, seat, skills, style);
}

// Internal entry point for controlled comparisons with one capability removed.
export function chooseWithSkills(state: GameState, seat: SeatIndex, skills: BotSkills, style?: BotStyle): GameAction {
  const replies: Card[][] | undefined = skills.lookAhead ? [] : undefined;
  const action = chooseTacticalAction(state, seat, skills, replies, style);
  if (state.phase !== 'PLAYING') return action;
  if (!replies) {
    if (skills.guardFinish && state.luanChanActive && state.finishOrder.length === 4 && canSwingRound(state.seats)) {
      const rival = state.seats.find(p => p.finishRank === null && p.team !== state.seats[seat].team);
      if (rival) return solveDuel(state, seat, rival.seat, action, 'round') ?? action;
    }
    return action;
  }
  const policy = skills.raceForFirst && skills.teamPoints === BOT_SKILLS.expert.teamPoints ? BOT_SKILLS.expert :
    { ...BOT_SKILLS.expert, raceForFirst: skills.raceForFirst, teamPoints: skills.teamPoints };
  return planEndgame(state, seat, action, replies, skills.teamEndgame,
    (s, actor) => chooseTacticalAction(s, actor, policy));
}

export function chooseTacticalAction(state: GameState, seat: SeatIndex, skills: BotSkills, replies?: Card[][], style?: BotStyle): GameAction {
  const player = state.seats[seat];
  const rules: RuleConfig = state.rules;

  // 1. Tributing phase: submit largest cards
  if (state.phase === 'TRIBUTING') {
    const myPending = state.pendingTributes.filter(
      (t) => t.fromSeat === seat && t.submittedCards.length < t.count
    );
    const needed = myPending.reduce((acc, t) => acc + (t.count - t.submittedCards.length), 0);
    const largest = tributePayment(player.hand, needed);
    return { type: 'SUBMIT_TRIBUTE', cardIds: largest.map((c) => c.id) };
  }

  // 2. Returning tribute phase: return smallest non-3 (or 3 if extra 3s)
  if (state.phase === 'RETURNING_TRIB') {
    const myPending = state.pendingTributes.filter(
      (t) => t.toSeat === seat && t.returnedCards.length < t.count
    );
    const needed = myPending.reduce((acc, t) => acc + (t.count - t.returnedCards.length), 0);
    const pool = returnableCards(player.hand, rules, player.exemptBieSan);
    // Remove whole low ranks before breaking a group. Never pay a
    // higher honour instead of an available low card for this purpose.
    const chosen: Card[] = [];
    if (skills.teamwork) {
      const low = [...groupHandByRank(pool.filter(c => c.weight >= 5 && c.weight < 10)).values()];
      low.sort((a, b) => a.length - b.length);
      for (const group of low) {
        if (group.length > needed - chosen.length) break;
        chosen.push(...group);
      }
    }
    chosen.push(...pool.filter(c => !chosen.includes(c)).slice(0, needed - chosen.length));
    return { type: 'RETURN_TRIBUTE', cardIds: chosen.map(c => c.id) };
  }

  if (state.phase !== 'PLAYING') {
    return { type: 'PASS' };
  }

  const sub = state.turnSubState;

  const mayForfeit = canForfeitPoint(state, seat);
  const fourLocked = isFourLocked(state, seat) || mayForfeit;
  // 3. LEAD
  if (sub.kind === 'LEAD') {
    if (sub.mustPlayFour || (mayForfeit && !hasOpeningGroup(player.hand, rules))) {
      return { type: 'PLAY_CARDS', cardIds: player.hand.filter(c => c.rank === '4').map(c => c.id) };
    }
    // Keep the last three behind a single strong play instead of shedding
    // its kickers separately. This also protects an unlocked four in the endgame.
    const last = rules.bieSan.enabled && !player.exemptBieSan
      ? player.hand.filter(c => c.rank !== '3') : player.hand;
    if ((sub.mustHangJoker || !canOpenPoint(state, seat)) && parsePlay(last, rules) && passesPostPlayChecks(player.hand, last, rules, {
      fourLocked, exemptBieSan: player.exemptBieSan, mustHangJoker: sub.mustHangJoker,
    })) {
      return { type: 'PLAY_CARDS', cardIds: last.map(c => c.id) };
    }

    if (skills.guardFinish && !sub.mustHangJoker) {
      const line = finishLine(state, seat, skills.countCards);
      if (line) return { type: 'PLAY_CARDS', cardIds: line.map(c => c.id) };
    }

    const candidates = findLeadPlays(player.hand, rules, {
      fourLocked, exemptBieSan: player.exemptBieSan,
      mustHangJoker: sub.mustHangJoker,
      reserveOneJokerForNextHand: player.burningActive && rules.shaoPai.mustHangJokerEveryHand,
    });

    if (candidates.length === 0) {
      // Fallback without reserve constraint if burning player is stuck
      const fallback = findLeadPlays(player.hand, rules, {
        fourLocked, exemptBieSan: player.exemptBieSan,
        mustHangJoker: sub.mustHangJoker,
        reserveOneJokerForNextHand: false,
      });
      const pick = fallback[0] ?? [player.hand[0]!];
      return { type: 'PLAY_CARDS', cardIds: pick.map((c) => c.id) };
    }

    const behind = skills.teamPoints && behindOnPoints(state, seat);
    // Win the lead with a natural group while the opening window is still available.
    if (canOpenPoint(state, seat) && !sub.mustHangJoker) {
      // A new leader may still have a full hand several tricks into the deal.
      // Shed an intact low group while there is time to contest the point later.
      const firstTrick = Object.keys(state.playedRanks).length === 0;
      const early = player.hand.length >= 20 && state.seats.every(p => p.finishRank === null && p.hand.length > 12);
      const press = !skills.teamwork && style === 'press' && !firstTrick && player.hand.some(c => c.weight >= 15);
      // A natural opening unlocks the burn window without spending either joker.
      const prepareBurn = style === 'burn' && skills.planBurn && rules.shaoPai.enabled &&
        player.hand.some(c => c.rank === 'BJ') && player.hand.some(c => c.rank === 'SJ');
      const catchUp = (behind || (style && (!skills.teamwork || player.hand.length < 16) && behindOnPoints(state, seat))) && needsOpening(state, seat);
      const chances = skills.teamwork && early && !firstTrick ? openingChances(state, seat, candidates) : [];
      if ((firstTrick || early) && !press && !prepareBurn && !catchUp && !chances.length) {
        const small = candidates.find(cards => cards[0]!.weight < (firstTrick ? 15 : 10) &&
          !parsePlay(cards, rules)!.isGouji);
        if (small) {
          const feed = skills.teamwork && !firstTrick && changeWidth(state, seat, small.length, candidates);
          const alternative = !feed && styleLead(state, seat, candidates, style);
          return { type: 'PLAY_CARDS', cardIds: (feed || alternative || small).map(c => c.id) };
        }
      }
      // Beginners lead long natural groups but keep top pairs for later.
      const openings = chances.length ? chances : candidates.filter(cards =>
        (skills.seekPoint || cards.length >= 3) && isPureGouji(parsePlay(cards, rules)!));
      // More cards and higher ranks both narrow the opponent's replies.
      const strength = (cards: Card[]) => cards[0]!.weight + 2 * cards.length;
      openings.sort((a, b) => strength(b) - strength(a));
      if (openings.length) return { type: 'PLAY_CARDS', cardIds: openings[0]!.map(c => c.id) };
    }

    if (skills.saveBigJoker && !sub.mustHangJoker && !canOpenPoint(state, seat)) {
      // Do not spend a second big joker on a group already protected by the first.
      const big = player.hand.filter(c => c.rank === 'BJ');
      const plain = candidates.filter(cards => cards[0]!.weight < 15);
      if (plain.length > 1 && big.length >= plain.length && !rules.wildcard.doubleBeatsSingleBigJoker) {
        return { type: 'PLAY_CARDS', cardIds: [...plain[0]!, big[0]!].map(c => c.id) };
      }
    }
    if (skills.teamwork && !sub.mustHangJoker) {
      const feed = supportLead(state, seat, candidates, behind);
      if (feed) return { type: 'PLAY_CARDS', cardIds: feed.map(c => c.id) };
    }

    if (skills.guardFinish && !sub.mustHangJoker) {
      const lead = keepProtectedGroup(state, seat, candidates);
      if (lead) return { type: 'PLAY_CARDS', cardIds: lead.map(c => c.id) };
    }
    if (!sub.mustHangJoker) {
      const preference = styleLead(state, seat, candidates, style);
      if (preference) return { type: 'PLAY_CARDS', cardIds: preference.map(c => c.id) };
    }

    // Shed small complete groups before spending control cards.
    candidates.sort((a, b) => {
      const pa = parsePlay(a, rules)!;
      const pb = parsePlay(b, rules)!;
      if (pa.hasJoker !== pb.hasJoker) return pa.hasJoker ? 1 : -1;
      if ((pa.baseRank === '2') !== (pb.baseRank === '2')) return pa.baseRank === '2' ? 1 : -1;
      // Prefer larger count of low cards to shed cards faster
      if (pa.baseWeight !== pb.baseWeight) return pa.baseWeight - pb.baseWeight;
      return b.length - a.length;
    });

    if (skills.guardFinish && !sub.mustHangJoker) {
      // A small joker controls a whole low group while the big one guards the last three.
      const small = player.hand.find(c => c.rank === 'SJ');
      const big = player.hand.some(c => c.rank === 'BJ');
      const plain = candidates.filter(cards => cards[0]!.weight < 15);
      if (small && big && plain.length === 2) {
        return { type: 'PLAY_CARDS', cardIds: [...plain[0]!, small].map(c => c.id) };
      }
    }

    if (skills.countCards && !sub.mustHangJoker && candidates.length > 1 && candidates.length <= 4) {
      // Keep an unanswerable group for the penultimate play.
      const loose = candidates.find(cards => !isSafe(state, seat, cards));
      if (loose) return { type: 'PLAY_CARDS', cardIds: loose.map(c => c.id) };
    }
    return { type: 'PLAY_CARDS', cardIds: candidates[0]!.map((c) => c.id) };
  }

  // 4. Responding to existing play
  const prevParsed = parsePlay(sub.lastPlay.cards, rules);
  if (!prevParsed) return { type: 'PASS' };

  const isBurn = sub.kind === 'BURN_WINDOW';
  const beating = findBeatingPlays(player.hand, prevParsed, rules, {
    fourLocked, exemptBieSan: player.exemptBieSan,
    mustHangJoker: false,
    reserveOneJokerForNextHand: isBurn && rules.shaoPai.mustHangJokerEveryHand,
    maxResults: isBurn ? Infinity : 24,
  });
  return chooseReply(state, seat, beating, skills, replies, style);
}
