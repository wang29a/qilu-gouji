import {
  RANK_DISPLAY,
  sortCardsDesc,
  type Card,
  type PlayerFinishRank,
  type PublicGameEvent,
  type SeatIndex,
} from '@gouji/shared';
import { canForfeitPoint, isFourLocked, validateBurnPlay } from '../gouji.js';
import { canBeat, parsePlay, validateBieSanPlay } from '../pattern.js';
import {
  routeAfterPass,
  routeAfterPlay,
  routeAfterYield,
} from '../router.js';
import {
  capacity,
  cloneState,
  lastAvailableRank,
  opponentOf,
  type GameState,
  type TrickPlay,
} from '../state.js';
import { finalizeRound, shouldEndRound } from './scoring.js';

function formatPlayLabel(play: TrickPlay): string {
  if (play.baseRank === 'SJ' || play.baseRank === 'BJ') {
    return `${play.totalCount}张王`;
  }
  const rankLabel = play.baseRank ? RANK_DISPLAY[play.baseRank] : '';
  return `${play.totalCount}个${rankLabel}${play.isBurn ? ' 🔥烧' : play.isGouji ? ' ⚡够级' : ''}`;
}

export function applyPlayCards(
  inputState: GameState,
  seat: SeatIndex,
  cardIds: number[],
  asBurn?: boolean
): { state: GameState; events: PublicGameEvent[] } {
  if (inputState.phase !== 'PLAYING') {
    throw new Error('当前不在出牌阶段');
  }

  const state = cloneState(inputState);
  const events: PublicGameEvent[] = [];
  const sub = state.turnSubState;

  if (sub.actor !== seat) {
    throw new Error('还没轮到你操作');
  }

  if (asBurn && sub.kind !== 'BURN_WINDOW') throw new Error('当前不能烧牌');
  delete state.uncontestedBurn;
  const player = state.seats[seat];
  const uniqueIds = new Set(cardIds);
  if (uniqueIds.size !== cardIds.length) {
    throw new Error('不能选择重复的牌');
  }

  const handMap = new Map(player.hand.map((c) => [c.id, c]));
  const selected: Card[] = [];
  for (const id of cardIds) {
    const c = handMap.get(id);
    if (!c) throw new Error('手牌中不存在所选牌');
    selected.push(c);
  }

  const parsed = parsePlay(selected, state.rules);
  if (!parsed) {
    throw new Error('不合法的牌型组合');
  }

  const openingWithFour = sub.kind === 'LEAD' && sub.mustPlayFour;
  const usesFour = selected.some(c => c.rank === '4');
  const forfeiting = usesFour && canForfeitPoint(state, seat);
  if (openingWithFour || forfeiting) {
    if (selected.some(c => c.rank !== '4') || selected.length !== player.hand.filter(c => c.rank === '4').length) {
      throw new Error(openingWithFour ? '请一次打出手中全部的 4 完成开点' : '弃点须单独领出手中全部的 4');
    }
  } else if (usesFour && isFourLocked(state, seat)) {
    throw new Error('4 暂时锁定，领牌时可以发 4 弃点');
  }

  // BieSan check
  if (!validateBieSanPlay(player.hand, selected, state.rules, player.exemptBieSan)) {
    throw new Error('违反憋三规则：非最后一手不能出 3，且必须保留至少一张 3');
  }

  const isFinishingPlay = selected.length === player.hand.length;

  // Validate against current TurnSubState
  if (sub.kind === 'LEAD') {
    if (sub.mustHangJoker && !parsed.hasJoker) {
      const isPureThreeFinish = isFinishingPlay && parsed.isPureThree;
      if (!isPureThreeFinish) {
        throw new Error('烧牌控场期间每手必须挂王');
      }
    }
  } else {
    const prevParsed = parsePlay(sub.lastPlay.cards, state.rules);
    if (!prevParsed || !canBeat(prevParsed, parsed, state.rules)) {
      throw new Error('所选牌无法压过上家');
    }
    if (sub.kind === 'BURN_WINDOW') {
      if (!asBurn) {
        throw new Error('烧牌窗口必须声明为烧牌');
      }
      if (!validateBurnPlay(player, selected, prevParsed, state.rules)) {
        throw new Error('不满足烧牌条件（需能压过且若非收尾需保留至少一张王）');
      }
    }
  }

  const isBurnPlay = sub.kind === 'BURN_WINDOW';

  // A counter transfers the risk to the new burner. It must not charge
  // one debt now and a second one when the new burner goes out.
  const previous = sub.kind !== 'LEAD' ? state.seats[sub.lastPlay.seat] : undefined;
  const counter = isBurnPlay && !!previous?.burningActive;
  if (previous?.burningActive) {
    const shao = state.rules.shaoPai;
    previous.burningActive = false;
    previous.burnTargetSeat = null;
    if (counter) {
      if (!shao.allowCounterBurn) throw new Error('本房间不允许反烧');
    } else if (shao.firstHandJieShao && sub.kind === 'GOUJI_OPPONENT') {
      events.push({ type: 'BURN_BROKEN', burner: previous.seat, bySeat: seat });
    } else {
      previous.wasBurnedCount += 1;
      if (shao.burnFailPenalty === 'extra_tribute') previous.burnCreditors.push(seat);
      events.push({ type: 'BURN_FAILED', burner: previous.seat, penalty: shao.burnFailPenalty });
      if (shao.burnFailPenalty === 'instant_big_luo') {
        previous.finishRank = lastAvailableRank(state);
        previous.lastActionLabel = '烧漏大落';
        if (!state.finishOrder.includes(previous.seat)) state.finishOrder.push(previous.seat);
        events.push({ type: 'PLAYER_FINISHED_RANK', seat: previous.seat, rank: previous.finishRank });
      }
    }
  }

  if (openingWithFour) {
    player.openedPoint = true;
    events.push({ type: 'POINT_OPENED', seat, viaBurn: false });
  } else if (forfeiting) {
    // Losing the right to open is immediate, even if the four gets beaten.
    // Settlement already charges every unopened seat exactly once.
    player.forfeitedPoint = true;
    events.push({ type: 'POINT_FORFEITED', seat });
  }

  if (isBurnPlay && sub.kind === 'BURN_WINDOW') {
    player.burningActive = true;
    player.burnTargetSeat = sub.lastPlay.seat;
    events.push({ type: 'BURN_STARTED', burner: seat, target: sub.lastPlay.seat, ...(counter && { counter: true }) });
  }

  // A single reserved three is trapped only when an enemy actually beats
  // the player's penultimate play. An ally overtaking it is not a trap.
  if (sub.kind !== 'LEAD' && state.rules.menPai.enabled && state.rules.menPai.condition === 'last_three') {
    const victim = state.seats[sub.lastPlay.seat];
    if (victim.finishRank === null && victim.team !== player.team && victim.hand.length === 1 &&
        victim.hand[0]!.rank === '3' && !victim.exemptBieSan) {
      victim.wasMenedBy = seat;
      victim.finishRank = lastAvailableRank(state);
      victim.lastActionLabel = '被闷';
      state.finishOrder.push(victim.seat);
      events.push({ type: 'MEN_EXECUTED', victim: victim.seat, bySeat: seat });
      events.push({ type: 'PLAYER_FINISHED_RANK', seat: victim.seat, rank: victim.finishRank });
    }
  }

  // Remove cards from hand
  player.hand = sortCardsDesc(player.hand.filter((c) => !uniqueIds.has(c.id)));
  if (!parsed.isPureThree) {
    player.hasPlayedNonThree = true;
  }

  const trickPlay: TrickPlay = {
    seat,
    cards: parsed.cards,
    baseRank: parsed.baseRank,
    totalCount: parsed.totalCount,
    isGouji: parsed.isGouji,
    isBurn: isBurnPlay,
  };

  for (const { rank } of selected) {
    state.playedRanks[rank] = (state.playedRanks[rank] ?? 0) + 1;
  }
  if (parsed.baseRank === '4' && state.rules.deckMode === 'single4') state.playedFourSeats.push(seat);
  player.lastPlayedCards = trickPlay.cards;
  player.lastActionLabel = formatPlayLabel(trickPlay);

  if (sub.kind === 'LEAD') {
    state.currentTrickLeader = seat;
    state.currentTrickHistory = [trickPlay];
    state.recentTricks.push({ count: parsed.totalCount, played: [seat], passedLow: [] });
    if (state.recentTricks.length > 6) state.recentTricks.shift();
  } else {
    state.currentTrickHistory.push(trickPlay);
    const trick = state.recentTricks.at(-1);
    if (trick && !trick.played.includes(seat)) trick.played.push(seat);
  }
  state.currentTrickLastPlay = trickPlay;

  events.push({
    type: 'CARDS_PLAYED',
    seat,
    count: trickPlay.totalCount,
    isGouji: trickPlay.isGouji,
    isBurn: isBurnPlay,
  });

  // Check if player just finished!
  if (player.hand.length === 0) {
    const usedRanks = new Set(
      state.seats.map((s) => s.finishRank).filter((r): r is PlayerFinishRank => r !== null)
    );
    const rank = ([1, 2, 3, 4, 5, 6] as PlayerFinishRank[]).find((r) => !usedRanks.has(r)) ?? 6;
    player.finishRank = rank;
    if (!state.finishOrder.includes(seat)) {
      state.finishOrder.push(seat);
    }
    events.push({ type: 'PLAYER_FINISHED_RANK', seat, rank });

    if (player.burningActive) {
      player.burningActive = false;
      player.shaoSuccessCount += 1;
      const target = player.burnTargetSeat ?? opponentOf(seat);
      player.burnTargetSeat = null;
      state.seats[target].wasBurnedCount += 1;
      state.seats[target].burnCreditors.push(seat);
      events.push({ type: 'BURN_SUCCEEDED', burner: seat, target });
    }

    if (shouldEndRound(state)) {
      finalizeRound(state, events);
      return { state, events };
    }
  }

  if (shouldEndRound(state)) {
    finalizeRound(state, events);
    return { state, events };
  }

  state.turnSubState = routeAfterPlay(state, trickPlay, events);

  return { state, events };
}

export function applyPass(
  inputState: GameState,
  seat: SeatIndex
): { state: GameState; events: PublicGameEvent[] } {
  if (inputState.phase !== 'PLAYING') {
    throw new Error('当前不在出牌阶段');
  }
  const state = cloneState(inputState);
  const events: PublicGameEvent[] = [];

  if (state.turnSubState.kind === 'LEAD') {
    throw new Error('领出阶段不能过牌');
  }
  if (state.turnSubState.actor !== seat) {
    throw new Error('还没轮到你操作');
  }

  // Do not count declining a high card, passing in a special window, or
  // leaving a partner with a lead that no opponent can still contest.
  const sub = state.turnSubState;
  const trick = state.recentTricks.at(-1);
  if (trick && sub.kind === 'NORMAL_CLOCKWISE' && !sub.lastPlay.isGouji && !sub.lastPlay.isBurn &&
      (state.seats[sub.lastPlay.seat].team !== state.seats[seat].team ||
       sub.queue.some(s => state.seats[s].team !== state.seats[seat].team &&
         capacity(state, s) >= sub.lastPlay.totalCount)) &&
      sub.lastPlay.cards.every(c => c.weight >= 5 && c.weight <= 10) &&
      !trick.passedLow.includes(seat)) trick.passedLow.push(seat);
  state.seats[seat].lastActionLabel = '过';
  state.seats[seat].lastPlayedCards = [];
  events.push({ type: 'PLAYER_PASSED', seat });

  state.turnSubState = routeAfterPass(state, seat, events);
  return { state, events };
}

export function applyYieldToTeam(
  inputState: GameState,
  seat: SeatIndex
): { state: GameState; events: PublicGameEvent[] } {
  if (inputState.phase !== 'PLAYING') {
    throw new Error('当前不在出牌阶段');
  }
  const state = cloneState(inputState);
  const events: PublicGameEvent[] = [];

  state.turnSubState = routeAfterYield(state, seat, events);

  state.seats[seat].lastActionLabel = '让牌';
  state.seats[seat].lastPlayedCards = [];
  events.push({ type: 'OPPONENT_YIELDED', seat });

  return { state, events };
}
