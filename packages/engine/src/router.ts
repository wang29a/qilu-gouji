import type { PublicGameEvent, SeatIndex } from '@gouji/shared';
import { finalizeRound, shouldEndRound } from './phases/scoring.js';
import { canOpenPoint, canPlayerBurn, canYieldToTeam, isPureGouji, usesPointFour } from './gouji.js';
import {
  getActiveSeats,
  getClockwiseActiveSeatsAfter,
  isSeatActive,
  lastAvailableRank,
  opponentOf,
  teamOf,
  type GameState,
  type TrickPlay,
  type TurnSubState,
} from './state.js';

export function checkAndActivateLuanChan(
  state: GameState,
  events: PublicGameEvent[]
): void {
  const trigger = state.rules.endgame.luanChanTrigger;
  if (trigger === 0 || state.luanChanActive) return;

  const active = getActiveSeats(state);
  if (active.length <= trigger) {
    state.luanChanActive = true;
    events.push({ type: 'LUAN_CHAN_STARTED', remainingPlayers: active.length });
  }
}

function buildBurnQueue(
  state: GameState,
  attacker: SeatIndex,
  opponent: SeatIndex,
  lastPlay: TrickPlay
): SeatIndex[] {
  const rules = state.rules.shaoPai;
  if (state.luanChanActive || !rules.enabled || (state.seats[attacker].burningActive && !rules.allowCounterBurn)) return [];
  const queue = getClockwiseActiveSeatsAfter(state, attacker).filter(s =>
    canPlayerBurn(state.seats[s], attacker, opponent, lastPlay.cards, state.rules)
  );
  // Stable sort preserves seat order within each team.
  if (rules.canBurnTeammate) {
    queue.sort((a, b) => Number(teamOf(a) !== teamOf(attacker)) - Number(teamOf(b) !== teamOf(attacker)));
  }
  return queue;
}

function opponentTurn(state: GameState, play: TrickPlay, events: PublicGameEvent[], burnsOffered = false): TurnSubState {
  // Returning from a voluntary yield resumes the original duel.
  if (!burnsOffered || state.rules.shaoPai.burnFirst) {
    events.push({ type: 'GOUJI_TRIGGERED', attacker: play.seat, defender: opponentOf(play.seat) });
  }
  return {
    kind: 'GOUJI_OPPONENT', actor: opponentOf(play.seat), attacker: play.seat, lastPlay: play,
    ...(burnsOffered && { burnsOffered: true }),
  };
}

// The queue is consumed once per play. Only a yield or pre-emptive window
// sends the decision back to the opponent if every eligible player passes.
function offerBurn(state: GameState, play: TrickPlay, events: PublicGameEvent[], returnToOpponent: boolean): TurnSubState {
  const opponent = opponentOf(play.seat);
  const queue = buildBurnQueue(state, play.seat, opponent, play);
  if (!queue.length) {
    if (returnToOpponent) return opponentTurn(state, play, events, true);
    return awardLeadAfterTrick(state, events);
  }
  return {
    kind: 'BURN_WINDOW', actor: queue[0]!, queue: queue.slice(1), lastPlay: play,
    ...(returnToOpponent && { returnTo: opponent }),
  };
}

export function routeAfterPlay(
  state: GameState,
  play: TrickPlay,
  events: PublicGameEvent[]
): TurnSubState {
  checkAndActivateLuanChan(state, events);
  const attacker = play.seat;
  const opponent = opponentOf(attacker);
  const burning = state.seats[attacker].burningActive;
  const shao = state.rules.shaoPai;
  // A burn that traps a fifth player has already been declared. Finish
  // resolving it without granting bystanders a free break in the scramble.
  if (burning || (!state.luanChanActive && play.isGouji)) {
    const hasOpponent = isSeatActive(state.seats[opponent]);
    const mayBreak = shao.allowJieShao && (!shao.firstHandJieShao || play.isBurn);
    if (burning && (!hasOpponent || !mayBreak)) {
      // A protected follow-up can still be counter-burned under that option.
      const next = offerBurn(state, play, events, false);
      if (next.kind === 'LEAD') state.uncontestedBurn = play;
      return next;
    }
    if (hasOpponent) {
      return shao.enabled && shao.burnFirst
        ? offerBurn(state, play, events, true)
        : opponentTurn(state, play, events);
    }
    if (state.rules.endgame.deadOpponentGoujiMode === 'teammate_defend') {
      const queue = getClockwiseActiveSeatsAfter(state, opponent).filter(s => teamOf(s) === teamOf(opponent));
      if (queue.length) {
        return { kind: 'GOUJI_YIELDED', actor: queue[0]!, queue: queue.slice(1), attacker, lastPlay: play };
      }
    }
  }
  const queue = getClockwiseActiveSeatsAfter(state, attacker);
  if (!queue.length) return awardLeadAfterTrick(state, events);
  return { kind: 'NORMAL_CLOCKWISE', actor: queue[0]!, queue: queue.slice(1), lastPlay: play };
}

export function routeAfterPass(
  state: GameState,
  passingSeat: SeatIndex,
  events: PublicGameEvent[]
): TurnSubState {
  const sub = state.turnSubState;
  if (sub.kind === 'LEAD' || sub.actor !== passingSeat) throw new Error('当前不能过牌');
  if (sub.kind !== 'GOUJI_OPPONENT' && sub.queue.length) {
    return { ...sub, actor: sub.queue[0]!, queue: sub.queue.slice(1) };
  }
  if (sub.kind === 'BURN_WINDOW' && sub.returnTo !== undefined) {
    return opponentTurn(state, sub.lastPlay, events, true);
  }
  if (sub.kind === 'GOUJI_YIELDED' || (sub.kind === 'GOUJI_OPPONENT' && !sub.burnsOffered)) {
    return offerBurn(state, sub.lastPlay, events, false);
  }
  return awardLeadAfterTrick(state, events);
}

export function routeAfterYield(state: GameState, yieldingSeat: SeatIndex, events: PublicGameEvent[]): TurnSubState {
  const sub = state.turnSubState;
  if (sub.kind !== 'GOUJI_OPPONENT' || sub.actor !== yieldingSeat || !canYieldToTeam(state)) {
    throw new Error('当前不能让牌');
  }
  return offerBurn(state, sub.lastPlay, events, true);
}

function resolveLeadMustHangJoker(
  state: GameState,
  actor: SeatIndex,
  events: PublicGameEvent[]
): boolean {
  const player = state.seats[actor];
  if (!player.burningActive || !state.rules.shaoPai.mustHangJokerEveryHand) {
    return false;
  }
  const hasJoker = player.hand.some((c) => c.rank === 'SJ' || c.rank === 'BJ');
  if (hasJoker) return true;

  const onlyThrees =
    state.rules.bieSan.enabled &&
    !player.exemptBieSan &&
    player.hand.every((c) => c.rank === '3');
  if (onlyThrees) return false;

  // Out of jokers while burning -> burn failed!
  player.burningActive = false;
  player.wasBurnedCount += 1;
  if (state.rules.shaoPai.burnFailPenalty === 'extra_tribute') player.burnCreditors.push(player.burnTargetSeat ?? opponentOf(actor));
  player.burnTargetSeat = null;
  events.push({
    type: 'BURN_FAILED',
    burner: actor,
    penalty: state.rules.shaoPai.burnFailPenalty,
  });
  return false;
}

/**
 * Award lead to the last trick winner, or JieFeng (接风) if they finished.
 */
export function awardLeadAfterTrick(
  state: GameState,
  events: PublicGameEvent[]
): TurnSubState {
  const winnerSeat = state.currentTrickLastPlay?.seat ?? state.firstLeadSeat;

  const winningPlay = state.currentTrickLastPlay;
  const winner = state.seats[winnerSeat];
  let mustPlayFour = false;
  if (winningPlay && isPureGouji(winningPlay) && canOpenPoint(state, winnerSeat)) {
    mustPlayFour = usesPointFour(state.rules) && winner.hand.some(c => c.rank === '4');
    if (!mustPlayFour) {
      winner.openedPoint = true;
      events.push({ type: 'POINT_OPENED', seat: winnerSeat, viaBurn: false });
    }
  }

  // Clear trick state for next round
  state.currentTrickLeader = null;
  state.currentTrickLastPlay = null;
  state.currentTrickHistory = [];
  for (const seat of state.seats) {
    seat.lastPlayedCards = [];
    seat.lastActionLabel = null;
  }

  if (isSeatActive(state.seats[winnerSeat])) {
    const wasBurning = winner.burningActive;
    const mustHangJoker = resolveLeadMustHangJoker(state, winnerSeat, events);
    if (!wasBurning || winner.burningActive || state.rules.shaoPai.burnFailPenalty !== 'instant_big_luo') {
      return { kind: 'LEAD', actor: winnerSeat, mustHangJoker, mustPlayFour };
    }
    // A failed burn can also be caused by exhausting all jokers, without
    // another player beating the last play. Pass the lead on in this case.
    winner.finishRank = lastAvailableRank(state);
    state.finishOrder.push(winnerSeat);
    events.push({ type: 'PLAYER_FINISHED_RANK', seat: winnerSeat, rank: winner.finishRank });
    if (shouldEndRound(state)) {
      finalizeRound(state, events);
      return { kind: 'LEAD', actor: winnerSeat, mustHangJoker: false };
    }
    checkAndActivateLuanChan(state, events);
  }

  // Winner has finished! Find JieFeng recipient
  const active = getActiveSeats(state);
  if (active.length === 0) {
    return { kind: 'LEAD', actor: winnerSeat, mustHangJoker: false };
  }

  const finalSeat = jieFengRecipient(state, winnerSeat) ?? active[0]!;
  events.push({ type: 'JIE_FENG', seat: finalSeat });

  const mustHangJoker = resolveLeadMustHangJoker(state, finalSeat, events);

  return {
    kind: 'LEAD',
    actor: finalSeat,
    mustHangJoker,
  };
}

// Also used by bots to anticipate who would receive the lead if all passed.
export function jieFengRecipient(state: GameState, winner: SeatIndex): SeatIndex | undefined {
  const queue = getClockwiseActiveSeatsAfter(state, winner);
  const mode = state.rules.endgame.jieFengMode;
  if (mode === 'next_teammate') return queue.find(s => teamOf(s) === teamOf(winner)) ?? queue[0];
  if (mode === 'opponent' && queue.includes(opponentOf(winner))) return opponentOf(winner);
  return queue[0];
}
