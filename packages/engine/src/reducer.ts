import type {
  GameAction,
  PublicGameEvent,
  RuleConfig,
  SeatIndex,
  TributeRequirement,
} from '@gouji/shared';
import { dealSixHands } from './deck.js';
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

export interface CreateMatchParams {
  matchId: string;
  roundNumber?: number;
  seed: number;
  rules: RuleConfig;
  seats: [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
  firstLeadSeat?: SeatIndex;
  previousTributes?: TributeRequirement[];
}

export function createMatchState(params: CreateMatchParams): {
  state: GameState;
  events: PublicGameEvent[];
} {
  const roundNumber = params.roundNumber ?? 1;
  const hands = dealSixHands(params.rules, params.seed);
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
  let state: GameState = {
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
    recentTricks: [],
    playedFourSeats: [],
    buyThreeRecords: [],
    pendingTributes: [],
    tributeRecords: [],
    settlement: null,
  };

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
