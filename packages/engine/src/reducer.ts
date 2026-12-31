import type {
  GameAction, ReplayView, Card,
  PublicGameEvent,
  RuleConfig,
  SeatIndex,
  TributeRequirement,
} from '@gouji/shared';
import { dealSixHands } from './deck.js';
import { parsePlay } from './pattern.js';
import { applyPass, applyPlayCards, applyYieldToTeam } from './phases/playing.js';
import {
  applyReturnTribute,
  applySubmitTribute,
  initTributePhase,
  resolveBuyThree,
} from './phases/tribute.js';
import {
  teamOf,
  type GameState,
  type PlayerSeatState,
  type SeatInput,
} from './state.js';

import { trackBurns } from './burnHistory.js';

export interface CreateMatchParams {
  matchId: string;
  roundNumber?: number;
  seed: number;
  rules: RuleConfig;
  seats: [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
  firstLeadSeat?: SeatIndex;
  previousTributes?: TributeRequirement[];
}

function initialState(params: CreateMatchParams, hands: Card[][]): GameState {
  const roundNumber = params.roundNumber ?? 1;
  const firstLeadSeat: SeatIndex =
    params.firstLeadSeat ?? ((params.seed % 6) as SeatIndex);

  const seatStates = params.seats.map((s, idx) => {
    const seat = idx as SeatIndex;
    const state: PlayerSeatState = {
      seat,
      team: teamOf(seat),
      playerId: s.playerId,
      nickname: s.nickname,
      isBot: s.isBot,
      connected: s.connected ?? true,
      trustee: false,
      hand: hands[seat],
      openedPoint: false,
      forfeitedPoint: false,
      burningActive: false,
      burnTargetSeat: null,
      shaoSuccessCount: 0,
      wasBurnedCount: 0,
      burnCreditors: [],
      wasMenedBy: null,
      exemptBieSan: false,
      hasPlayedNonThree: false,
      finishRank: null,
      lastActionLabel: null,
      lastPlayedCards: [],
    };
    return state;
  }) as [
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
  ];

  // Pin eligibility at the deal. Leaving mid-round can turn a human seat into a bot.
  const humans = seatStates.filter(s => !s.isBot);
  return {
    matchId: params.matchId,
    soloViewerSeat: humans.length === 1 ? humans[0]!.seat : null,
    roundNumber,
    seed: params.seed,
    rules: params.rules,
    phase: 'BUYING_THREE',
    seats: seatStates,
    firstLeadSeat,
    finishOrder: [],
    luanChanActive: false,
    turnSubState: {
      kind: 'LEAD',
      actor: firstLeadSeat,
      mustHangJoker: false,
    },
    currentTrickLeader: null,
    currentTrickLastPlay: null,
    currentTrickHistory: [],
    playedRanks: {},
    ...(trackBurns && { burnHistory: {} }),
    recentTricks: [],
    playedFourSeats: [],
    buyThreeRecords: [],
    pendingTributes: [],
    tributeRecords: [],
    settlement: null,
  };
}

// Practice starts after buying threes and paying tribute. No redeal or live room data.
export function restoreDecision(game: ReplayView, index: number): GameState {
  if (game.steps[index]?.seat !== game.viewer) throw Error('这一步无法重打');
  for (const decision of replayDecisions(game)) {
    if (decision.index === index) return decision.state;
  }
  throw Error('无法还原此回合');
}

// Reconstruct once in recorded order. Each state is the position BEFORE the
// viewer acted. applyAction copies it, so analysing a branch cannot move the cursor.
export function* replayDecisions(game: ReplayView) {
  for (const position of replayPositions(game)) {
    if (game.steps[position.index].seat === game.viewer) yield position;
  }
}

export function* replayPositions(game: ReplayView) {
  const first = game.steps[0];
  if (!game.rules || !game.settlement || game.partial || !first?.lead || game.players.length !== 6)
    throw Error('这一步无法重打');
  let state = initialState({
    matchId: game.summary.matchId, roundNumber: game.summary.round, seed: 0,
    rules: game.rules, firstLeadSeat: first.seat,
    seats: game.players.map((p, i) => ({
      seat: i, playerId: String(i), nickname: p.nickname, isBot: i !== game.viewer,
    })) as CreateMatchParams['seats'],
  }, game.players.map(p => [...p.hand]));
  state.phase = 'PLAYING';
  state.buyThreeRecords = game.buyThree;
  state.tributeRecords = game.tributes;
  if (game.antiTribute?.length) state.antiTribute = [...game.antiTribute];
  if (game.tributeShortfall) state.tributeShortfall = game.tributeShortfall;
  for (const p of state.seats) p.exemptBieSan = !!game.players[p.seat].exemptBieSan;
  for (const [index, step] of game.steps.entries()) {
    if (state.phase !== 'PLAYING' || state.turnSubState.actor !== step.seat || (state.turnSubState.kind === 'LEAD') !== step.lead)
      throw Error('牌谱与当前规则不兼容');
    const action: GameAction = step.kind === 'PLAY_CARDS'
      ? { type: step.kind, cardIds: step.cards.map(c => c.id), asBurn: state.turnSubState.kind === 'BURN_WINDOW' }
      : { type: step.kind };
    yield { index, state, action };
    // Older Qingdao records counted attached jokers towards the threshold
    // for twos. Preserve the recorded response order only for that past play.
    const threshold = game.rules.goujiThreshold;
    if (step.kind === 'PLAY_CARDS' && !threshold.withJokerIsGouji &&
        step.events.some(e => e.type === 'CARDS_PLAYED' && e.isGouji)) {
      const parsed = parsePlay(step.cards, game.rules);
      if (parsed?.baseRank === '2' && !parsed.isGouji && parsed.totalCount >= threshold.pureTwosMinCount) {
        state = { ...state, rules: { ...game.rules, goujiThreshold: { ...threshold, pureTwosMinCount: parsed.twoCount } } };
      }
    }
    state = applyAction(state, step.seat, action).state;
    state.rules = game.rules;
  }
  if (!state.settlement) throw Error('牌谱缺少结算步骤');
}

export function createMatchState(params: CreateMatchParams): {
  state: GameState;
  events: PublicGameEvent[];
} {
  let state = initialState(params, dealSixHands(params.rules, params.seed));
  const { roundNumber } = state;
  const events: PublicGameEvent[] = [{ type: 'ROUND_STARTED', roundNumber }];

  // 1. Resolve Buy-Three
  const buyRes = resolveBuyThree(state);
  state = buyRes.state;
  events.push(...buyRes.events);

  // 2. Resolve Tributes (or go directly to PLAYING)
  const tribRes = initTributePhase(state, params.previousTributes ?? []);
  state = tribRes.state;
  events.push(...tribRes.events);

  return { state, events };
}

export function applyAction(
  state: GameState,
  seat: SeatIndex,
  action: GameAction
): { state: GameState; events: PublicGameEvent[] } {
  switch (action.type) {
    case 'PLAY_CARDS':
      return applyPlayCards(state, seat, action.cardIds, action.asBurn);
    case 'PASS':
      return applyPass(state, seat);
    case 'YIELD_TO_TEAM':
      return applyYieldToTeam(state, seat);
    case 'SUBMIT_TRIBUTE':
      return applySubmitTribute(state, seat, action.cardIds);
    case 'RETURN_TRIBUTE':
      return applyReturnTribute(state, seat, action.cardIds);
  }
}
