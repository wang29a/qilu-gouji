import type { BotSkills } from './skills.js';
import type { BotStyle, Card, GameAction, SeatIndex } from '@gouji/shared';
import { canOpenPoint, canYieldToTeam, hasOpeningGroup, isPureGouji } from '../gouji.js';
import { groupHandByRank, parsePlay } from '../pattern.js';
import { allyCanReceive, behindOnPoints, changeWidth, facingPointSweep, interceptWind, needsOpening, openingChances, rescueOptions, supportReply } from './partnership.js';
import { jieFengRecipient } from '../router.js';
import { isSafe } from './memory.js';
import { cappedByBigJokers, exposesFinish, finishLine } from './finish.js';
import { capacity, opponentOf, type GameState } from '../state.js';

const play = (cards: Card[]): GameAction => ({ type: 'PLAY_CARDS', cardIds: cards.map(c => c.id) });

// A single 2 can buy a fresh lead without breaking a natural group. This
// decision is only for quiet single-card replies, never for a wildcard 2.
function takeSingleLead(state: GameState, seat: SeatIndex, skills: BotSkills,
  groups: ReturnType<typeof groupHandByRank>, jokers: number, opening: boolean) {
  const sub = state.turnSubState;
  const twos = groups.get('2');
  if (!twos || sub.kind !== 'NORMAL_CLOCKWISE' || sub.lastPlay.totalCount !== 1) return false;
  const target = state.seats[sub.lastPlay.seat];
  const me = state.seats[seat];
  if (target.team === me.team || target.finishRank !== null) return false;
  const weight = sub.lastPlay.cards[0]!.weight;
  if (weight >= 15) return false;
  if (!skills.flexibleReplies) return weight === 14 && twos.length >= 3;

  const ordinary = [...groups.values()].filter(g => g[0]!.weight >= 5 && g[0]!.weight < 15);
  const point = opening && ordinary.some(g => isPureGouji(parsePlay(g, state.rules)!));
  const lowGroup = ordinary.some(g => g.length >= 4 && g[0]!.weight < 10);
  const pressing = target.hand.length <= 7;
  if (skills.countCards && (point || lowGroup || pressing) && isSafe(state, seat, [twos[0]!])) return true;

  // Keep a stopper for the last few groups. A single 2 normally limits
  // the reply to the opposite seat, but not in free play or every preset.
  if (twos.length + jokers < 2) return false;
  if (skills.teamwork && pressing && weight >= 10) return true;
  // In free play a small joker may still lose to a big one. Only force
  // a new lead with a low group to shed and a protected finish.
  if (skills.teamwork && state.luanChanActive && jokers && me.hand.length <= 14 &&
      ordinary.some(g => g.length >= 3 && g[0]!.weight <= 10) &&
      !ordinary.some(g => g.length === 1 && g[0]!.weight > weight)) {
    const big = groups.get('BJ') ?? [];
    const cover = [...big, ...(groups.get('SJ') ?? [])];
    if (cappedByBigJokers(big.length, state.rules) ||
        (skills.countCards && isSafe(state, seat, cover))) return true;
  }
  if (state.luanChanActive || state.rules.goujiThreshold.pureTwosMinCount !== 1 ||
      state.seats[opponentOf(seat)].finishRank !== null) return false;
  if (weight === 14 && (point || lowGroup)) return true;
  if (twos.length < 3) return false;
  if (weight >= 13) return point || lowGroup;
  // A small single early on is cheap to pass. Wait for the table to
  // develop and a chance to unload a long low group or contest the point.
  return skills.teamwork && lowGroup && (me.openedPoint || (point && state.seats.some(p => p.openedPoint)));
}

// Compare complete burn lines, counting the jokers left after the first
// response. With wild twos we can fold them into the final hanging group.
function chooseBurn(state: GameState, seat: SeatIndex, beating: Card[][], skills: BotSkills, style?: BotStyle): GameAction {
  const sub = state.turnSubState;
  if (sub.kind !== 'BURN_WINDOW') return { type: 'PASS' };
  const target = state.seats[sub.lastPlay.seat];
  const ally = target.team === state.seats[seat].team;
  // Never take over a teammate's burn, opening attempt or imminent finish.
  if (ally && (!skills.teamwork || target.burningActive || target.finishRank !== null ||
      target.hand.length <= 4 || (canOpenPoint(state, target.seat) && isPureGouji(sub.lastPlay)))) {
    return { type: 'PASS' };
  }
  if (!skills.planBurn && !target.burningActive) return { type: 'PASS' };
  const player = state.seats[seat];
  const { wildcard, bieSan, shaoPai } = state.rules;
  let best: Card[] | undefined;
  const protectedRun = shaoPai.firstHandJieShao && (!shaoPai.allowCounterBurn ||
      (skills.teamwork && !state.seats.some(p => p.team !== player.team && p.seat !== opponentOf(seat) &&
        p.finishRank === null && (!state.rules.kaiDian.enabled || p.openedPoint))));
  let bestRisk = Infinity;
  for (const cards of beating) {
    const groups = groupHandByRank(player.hand.filter(c => !cards.includes(c)));
    if (bieSan.enabled && !player.exemptBieSan) groups.delete('3');
    const big = groups.get('BJ')?.length ?? 0;
    const small = groups.get('SJ')?.length ?? 0;
    groups.delete('SJ');
    groups.delete('BJ');
    if (wildcard.twoAsWildcard && groups.size > 1) groups.delete('2');
    if (shaoPai.mustHangJokerEveryHand && groups.size > big + small) continue;

    // A big joker can protect one move. Avoid exposing several moves in
    // a row, especially when even the initial burn can easily be beaten.
    const first = parsePlay(cards, state.rules)!;
    const capped = cappedByBigJokers(first.bigJokerCount, state.rules);
    const safeFirst = capped || (skills.countCards && isSafe(state, seat, cards));
    const moves = Math.max(groups.size, Number(big + small > 0));
    // Beginners only counter with a sealed finish. Against our own team
    // require a short, safe exit, even when we have first refusal.
    if (!skills.planBurn && (moves || !safeFirst)) continue;
    const exposed = Number(!safeFirst) + (protectedRun ? 0 : Math.max(0, groups.size - big));
    // Take a short burn against a closing enemy only if one complete
    // hanging hand remains. Never raise the risk for an ally's play.
    const race = style === 'burn' && !ally && target.finishRank === null &&
      capacity(state, target.seat) <= first.totalCount && moves === 1 && small > 0 &&
      !shaoPai.allowCounterBurn && !shaoPai.firstHandJieShao;
    if ((exposed > 1 && !race) || (ally && (exposed || moves > 1))) continue;
    // In first-hand-only rooms prefer protecting the entry to the run.
    const risk = exposed * 10 + moves * 2 + Number(!safeFirst) * (shaoPai.firstHandJieShao ? 6 : 1);
    if (risk < bestRisk) {
      bestRisk = risk;
      best = cards;
    }
  }
  return best ? { type: 'PLAY_CARDS', cardIds: best.map(c => c.id), asBurn: true } : { type: 'PASS' };
}

export function chooseReply(state: GameState, seat: SeatIndex, beating: Card[][], skills: BotSkills, replies?: Card[][], style?: BotStyle): GameAction {
  const { turnSubState: sub, rules } = state;
  const player = state.seats[seat];
  const pass = { type: 'PASS' } as const;
  if (sub.kind === 'LEAD') return pass;
  const target = state.seats[sub.lastPlay.seat];
  const { hand } = player;
  const { teamwork, guardFinish, flexibleReplies, countCards } = skills;
  if (sub.kind === 'BURN_WINDOW') return chooseBurn(state, seat, beating, skills, style);
  if (target.burningActive && target.team === player.team) return pass;
  const behind = skills.teamPoints && behindOnPoints(state, seat);
  // A teammate who has gone out no longer needs the lead. Their last
  // three can still be intercepted before our team gets the wind.
  const protectWind = teamwork && target.finishRank !== null && sub.kind === 'NORMAL_CLOCKWISE' &&
    sub.queue.some(s => state.seats[s].team !== player.team && capacity(state, s) >= sub.lastPlay.totalCount);
  if (target.team === player.team && !protectWind) {
    if (skills.teamEndgame && replies && !player.burningActive) {
      replies.push(...rescueOptions(state, seat, beating));
    }
    const support = teamwork && supportReply(state, seat, beating, countCards, behind);
    if (support) {
      // With three seats left, spending the last stopper to cover a 3
      // can give the enemy the very place needed to win the match.
      // Compare both continuations before committing to the rescue.
      if (target.hand.length > 1 || (countCards && state.luanChanActive &&
          state.seats.filter(p => p.finishRank === null).length === 3)) replies?.push(support);
      return play(support);
    }
    const out = beating.find(cards => cards.length === hand.length);
    return out ? play(out) : pass;
  }

  const recipient = teamwork && target.finishRank !== null ? jieFengRecipient(state, target.seat) : undefined;
  if (!protectWind && recipient !== undefined && state.seats[recipient].team === player.team &&
      !beating.some(c => c.length === hand.length)) return pass;
  if (guardFinish && beating.length && target.team !== player.team) {
    const line = finishLine(state, seat, countCards, beating);
    if (line) {
      // The second player out closes the point window for both teams.
      // Let the master compare going out immediately against passing.
      replies?.push(line);
      return play(line);
    }
  }
  const cutWind = recipient !== undefined && capacity(state, recipient) <= 3;
  const receivingWind = protectWind && recipient === seat && target.team === player.team;
  const groups = groupHandByRank(hand);
  const opening = canOpenPoint(state, seat);
  const denyPoint = isPureGouji(sub.lastPlay) && canOpenPoint(state, target.seat);
  const trap = rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
    target.finishRank === null && target.hand.length === 1 && !target.exemptBieSan;
  const jokers = (groups.get('SJ')?.length ?? 0) + (groups.get('BJ')?.length ?? 0);
  const urgent = trap || target.burningActive;
  const close = hand.length <= 6 || (target.finishRank === null && target.hand.length <= 4);
  // Leave short endings to the search. While the table is crowded, a
  // rival with two cards in single4 must lead a single before their 3.
  // Save a high single for that turn instead of taking this trick.
  const crowded = !state.luanChanActive && !state.seats.some(p => p.finishRank === 1);
  if (teamwork && crowded && !urgent && !denyPoint && !opening && !player.burningActive &&
      rules.bieSan.enabled && rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
      target.team !== player.team && target.finishRank === null && !target.exemptBieSan &&
      rules.deckMode === 'single4' && target.hand.length === 2 && hand.length > 4 && sub.kind === 'NORMAL_CLOCKWISE' &&
      beating.length && hand.some(c => c.weight >= 14) && !beating.some(g => g.length === hand.length)) return pass;
  // Before first place is settled a single 2 usually buys the lead for
  // free if the opposite seat always saves every joker. Contest it with
  // a spare joker, or trade the small one late if a 2 can win back a lead.
  const racing = skills.raceForFirst && crowded &&
    target.team !== player.team && rules.goujiThreshold.pureTwosMinCount === 1;
  const counterTwo = racing && sub.kind === 'GOUJI_OPPONENT' &&
    sub.lastPlay.baseRank === '2' && sub.lastPlay.totalCount === 1 &&
    (jokers > 1 || (hand.length > 6 && groups.has('SJ') && groups.has('2') && target.hand.length <= 10));
  // Keep a big joker for the finish. Admit a single 2 as a fallback
  // after the opening exchanges, without preferring it to a cheap single.
  const covered = racing && groups.has('BJ');
  const spareTwo = (groups.get('2')?.length ?? 0) > 1;
  const spare = jokers > 1 || spareTwo;
  // A small joker alone is not a cap. With two 2s after opening we can
  // lose one contest and still have a second entry and a covered group.
  const secondEntry = racing && !opening && groups.has('SJ') && spareTwo;
  const raceSingle = (covered || secondEntry) && sub.kind === 'NORMAL_CLOCKWISE' &&
    (spare || hand.length > 10 || target.hand.length < hand.length) &&
    (player.hasPlayedNonThree || target.hand.length <= 10 || hand.length <= 16);
  const raceGroup = covered && !opening && hand.length <= 16;
  // Only contest an enemy's ordinary play when a different low group
  // will remain to lead. Don't spend control cards or derail a point plan.
  const redirect = teamwork && !urgent && !close && !opening && sub.kind === 'NORMAL_CLOCKWISE' &&
    target.team !== player.team && target.finishRank === null && !sub.lastPlay.isGouji &&
    hand.length - sub.lastPlay.totalCount > 6 &&
    changeWidth(state, seat, sub.lastPlay.totalCount, [...groups.values()]);
  const takeLead = !urgent && !close && takeSingleLead(state, seat, skills, groups, jokers, opening);
  // Keep a point hand in reserve when our first chance to act is just
  // a low ordinary play. A live challenge from the opposite seat takes priority.
  const challenge = opening && !urgent && target.team !== player.team;
  const catchUp = challenge && (behind || (style && (!teamwork || hand.length < 16) && behindOnPoints(state, seat))) && needsOpening(state, seat);
  const press = challenge && style === 'press' && (!teamwork || hand.length < 20) && !close && (jokers > 0 || groups.has('2') || denyPoint);
  const prepareBurn = challenge && style === 'burn' && skills.planBurn && rules.shaoPai.enabled &&
    !close && groups.has('BJ') && groups.has('SJ');
  const chances = teamwork && challenge && !close && sub.kind === 'NORMAL_CLOCKWISE' &&
    sub.lastPlay.totalCount > 1 ? openingChances(state, seat, [...groups.values()]) : [];
  const seekPoint = catchUp || press || prepareBurn;
  const patient = style === 'patient' && challenge && !seekPoint && !close &&
    !sub.lastPlay.isGouji && (jokers > 0 || groups.has('2'));
  const lowOpener = opening && !seekPoint && !player.hasPlayedNonThree && !sub.lastPlay.isGouji &&
    sub.kind === 'NORMAL_CLOCKWISE' && sub.lastPlay.cards.every(c => c.weight < 10);
  // Only extend the defence budget against a live opposing opening.
  // The last natural opening group and the final stopper stay reserved.
  const defend = denyPoint && (behind || (teamwork && behindOnPoints(state, seat)));
  const preservePoint = defend && opening && hasOpeningGroup(hand, rules);
  // Without a natural group we cannot convert the lead into our own point.
  // Keep normal cheap blocks, and pay extra only to stop a third opening.
  const extraDefense = defend && (!opening || preservePoint || facingPointSweep(state, seat));
  let best: Card[] | undefined;
  let bestCost = Infinity;
  let bestPriority = 0;
  for (const cards of beating) {
    if (cards.length === hand.length) return play(cards);
    const p = parsePlay(cards, rules)!;
    const pool = groups.get(p.baseRank!)!;
    const split = pool.length > p.baseCount;
    const natural = isPureGouji(p);
    const tryOpening = natural && !split && chances.some(g => g[0]!.rank === p.baseRank);
    const breaksOpening = opening && !natural && !p.isPureJoker && isPureGouji(parsePlay(pool, rules)!);
    const control = p.hasJoker || p.twoCount > 0;
    // A natural overcall can both stop their point and earn ours. When
    // spending wildcards, retain a way to open and a stopper for later.
    const pointBlock = extraDefense && control && !p.bigJokerCount &&
      !p.isPureTwo && !p.isPureJoker && (!p.hasJoker || p.smallJokerCount < jokers) &&
      jokers + (groups.get('2')?.length ?? 0) > p.twoCount + p.smallJokerCount &&
      (!preservePoint || hasOpeningGroup(hand.filter(c => !cards.includes(c)), rules));
    // Do not turn a low pair into a stray single to cover our own wind.
    // A triple can still leave a playable pair behind.
    if (receivingWind && cards.length === 1 && pool.length === 2 && !control && p.baseWeight <= 10) continue;
    // A lone small joker can still protect an entire low group. Even
    // when short, avoid volunteering it on an ordinary exchange.
    if (guardFinish && crowded && !urgent && !counterTwo && !pointBlock &&
        rules.bieSan.enabled && !player.exemptBieSan && p.hasJoker &&
        p.smallJokerCount + p.bigJokerCount === jokers &&
        hand.some(c => c.weight >= 4 && c.weight < 12 && !cards.includes(c))) continue;
    const regain = redirect && !split && !control && p.baseWeight >= 12;
    const singleTwo = p.isPureTwo && cards.length === 1;
    const claim = singleTwo && (takeLead || (cutWind && target.team !== player.team && jokers > 0));
    // With a takeover available, compare against intact singles only.
    if (takeLead && split && !control) continue;
    // A cheap-looking two attachment can cost the entire remaining high
    // group. Count what can win the lead back after blocking the point.
    if (guardFinish && denyPoint && control && !urgent && !close && hand.length >= 12) {
      const rest = hand.filter(c => c.weight >= 5 && !cards.includes(c));
      if (rest.every(c => c.weight <= 11) && groupHandByRank(rest).size >= 4) continue;
    }
    // Keep potentially useful opening combinations intact even against a
    // short opponent, unless this is a direct rescue or our own last few cards.
    if (!urgent && hand.length > 6 && breaksOpening && !pointBlock) continue;
    if (!flexibleReplies && !urgent && hand.length > 6 && !control && split && !natural) continue;
    if (skills.saveBigJoker && !urgent && !denyPoint &&
        p.bigJokerCount && groups.get('BJ')!.length === p.bigJokerCount &&
        hand.some(c => c.rank !== '3' && c.weight < 15 && !cards.includes(c))) continue;
    if (guardFinish && !urgent && !denyPoint) {
      if (control && !opening && target.team !== player.team && !player.burningActive &&
          rules.bieSan.enabled && !player.exemptBieSan && rules.menPai.enabled &&
          rules.menPai.condition === 'last_three' && exposesFinish(state, seat, cards)) continue;
      // Even with no 2 left, spending our last joker can expose the
      // reserved 3 behind a low group. A high group may stand on its own.
      const lastCover = rules.bieSan.enabled && !player.exemptBieSan && p.hasJoker &&
        p.smallJokerCount + p.bigJokerCount === jokers;
      const canReenter = (groups.get('2')?.length ?? 0) > p.twoCount;
      if (lastCover && !counterTwo && hand.some(c => c.rank !== '3' && !cards.includes(c) &&
          (canReenter ? c.weight < 15 : !state.luanChanActive && c.weight < 12))) continue;
      if (!claim && p.twoCount && !jokers && p.twoCount === groups.get('2')!.length &&
          hand.some(c => c.rank !== '3' && !cards.includes(c) && c.weight < 12)) continue;
    }
    if (!urgent && rules.bieSan.enabled && !player.exemptBieSan &&
        rules.menPai.enabled && rules.menPai.condition === 'last_three' &&
        cards.length === hand.length - 1 && !p.hasJoker && p.baseWeight < 15 &&
        state.seats.some(s => s.team !== player.team && capacity(state, s.seat) >= cards.length) &&
        !(countCards && isSafe(state, seat, cards))) {
      // The unknown pool can beat this play, but the relevant cards may
      // be spread across several seats. Let the master compare a sprint
      // with passing instead of discarding the only route to the last 3.
      // Keep the normal pass as the fallback outside the search horizon.
      if (state.luanChanActive && target.team !== player.team && target.finishRank === null &&
          !player.burningActive && hand.some(c => c.rank === '3')) replies?.push(cards);
      continue;
    }
    // An ordinary trick is rarely worth a joker, a 2 or our opening group.
    // A spare joker can carry an entire rank off the table. Admit the
    // option at normal cost, so a cheaper intact group still goes first.
    const carry = covered && !opening && !split && cards.length > 1 &&
      !p.twoCount && p.smallJokerCount + p.bigJokerCount === 1 &&
      cappedByBigJokers(groups.get('BJ')!.length - p.bigJokerCount, rules);
    const contest = pointBlock || counterTwo || carry || (raceSingle && singleTwo) ||
      (raceGroup && !split && !p.hasJoker && !p.isPureTwo);
    if (!urgent && !close && !claim && !contest) {
      if (lowOpener && natural && !tryOpening) continue;
      // A pair of twos can stop a pure K/A pair if there is still a 2
      // in reserve. Never spend the only joker just to deny an opening.
      const economicalBlock = flexibleReplies && denyPoint && !p.bigJokerCount && (
        (p.twoCount === 1 && !p.hasJoker) ||
        (p.isPureTwo && p.twoCount === 2 && pool.length > 2) ||
        (p.smallJokerCount === 1 && jokers > 1 && !p.twoCount)
      );
      if (control && !economicalBlock) continue;
      // Match a high single with half a high pair after our opening
      // window closes. Keep the big joker for the finish and the other half
      // to re-enter. A low single is still cheap to pass.
      const highPair = teamwork && !opening && target.team !== player.team &&
        sub.kind === 'NORMAL_CLOCKWISE' && !sub.lastPlay.isGouji && sub.lastPlay.cards[0]!.weight >= 10 &&
        cards.length === 1 && pool.length === 2 && p.baseWeight >= 12 && !control &&
        cappedByBigJokers(groups.get('BJ')?.length ?? 0, rules);
      if (split && !natural && !economicalBlock && !highPair &&
          (p.baseWeight >= 12 || pool.length >= cards.length + 2)) continue;
      if (!regain && !(natural && opening) && p.baseWeight >= 13 && sub.lastPlay.cards.every(c => c.weight < 10)) continue;
    }
    // Do not spend the last joker on an ordinary trick when it can
    // protect a weak penultimate hand instead.
    if (!urgent && !denyPoint && !counterTwo && p.hasJoker && p.bigJokerCount + p.smallJokerCount === jokers &&
        target.hand.length > 4 && rules.bieSan.enabled && !player.exemptBieSan &&
        hand.some(c => c.rank !== '3' && !cards.includes(c) && c.weight < 12)) continue;
    // Search can only reconsider moves that also passed the tactical limits.
    if (!flexibleReplies) return play(cards);
    replies?.push(cards);
    // Prefer complete groups and protect the big joker for the final three.
    const secure = countCards && (close || cutWind) && !trap && isSafe(state, seat, cards);
    // Price a planned single 2 at face value, above every plain singleton.
    const cost = p.baseWeight - (secure ? 14 : 0) + (breaksOpening ? 12 : 0) +
      (claim ? 0 : (split ? 4 : 0) + 8 * p.twoCount) + 16 * p.smallJokerCount + 24 * p.bigJokerCount -
      (natural && opening ? 4 : 0) - (regain ? 8 : 0);
    const priority = tryOpening ? 2 : Number(!split && (seekPoint && natural ||
      patient && !p.isGouji && !control && p.baseWeight <= 11));
    if (priority !== bestPriority ? priority > bestPriority : cost < bestCost) {
      best = cards;
      bestCost = cost;
      bestPriority = priority;
    }
  }
  if (best) return play(best);
  // The last stopper may be worthless if an enemy goes out first. Only
  // reopen a tactical pass, preserving the original ranked replies.
  if (skills.teamEndgame && replies && !replies.length && beating.length && state.luanChanActive &&
      sub.kind === 'NORMAL_CLOCKWISE' && !player.burningActive && target.team !== player.team &&
      state.seats.filter(p => p.finishRank === null).length >= 3 &&
      capacity(state, recipient ?? target.seat) <= 3) {
    const controls = beating.filter(cards => cards.some(c => c.weight >= 15));
    const stopper = controls.find(cards => isSafe(state, seat, cards)) ?? controls[0];
    if (stopper) replies.push(stopper);
  }
  if (teamwork && recipient !== undefined && beating.length) {
    const single = interceptWind(state, seat, recipient, beating);
    if (single) {
      replies?.push(single);
      return play(single);
    }
  }
  if (canYieldToTeam(state) &&
      (denyPoint || urgent || close || (teamwork && allyCanReceive(state, seat, sub.lastPlay.totalCount)))) {
    return { type: 'YIELD_TO_TEAM' };
  }
  return pass;
}
