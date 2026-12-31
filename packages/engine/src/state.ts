import type {
  BuyThreeRecord,
  Card,
  MatchPhase,
  PlayerFinishRank,
  Rank,
  RoundMoment,
  RoundSettlement,
  RuleConfig,
  SeatIndex,
  TeamIndex,
  TributeExchangeRecord,
  TributeRequirement,
  TrickPlayView,
} from '@gouji/shared';
import type { BurnHistory } from './burnHistory.js';

export interface PlayerSeatState {
  seat: SeatIndex;
  team: TeamIndex;
  playerId: string;
  nickname: string;
  isBot: boolean;
  connected: boolean;
  trustee: boolean;
  hand: Card[];
  openedPoint: boolean;
  forfeitedPoint: boolean;
  burningActive: boolean;
  burnTargetSeat: SeatIndex | null;
  shaoSuccessCount: number;
  wasBurnedCount: number;
  burnCreditors: SeatIndex[];
  wasMenedBy: SeatIndex | null;
  exemptBieSan: boolean;
  hasPlayedNonThree: boolean;
  finishRank: PlayerFinishRank | null;
  lastActionLabel: string | null;
  lastPlayedCards: Card[];
}

export type TrickPlay = TrickPlayView;

export type TurnSubState =
  | { kind: 'LEAD'; actor: SeatIndex; mustHangJoker: boolean; mustPlayFour?: boolean }
  | { kind: 'NORMAL_CLOCKWISE'; actor: SeatIndex; queue: SeatIndex[]; lastPlay: TrickPlay }
  | { kind: 'GOUJI_OPPONENT'; burnsOffered?: true; actor: SeatIndex; attacker: SeatIndex; lastPlay: TrickPlay }
  | { kind: 'GOUJI_YIELDED'; actor: SeatIndex; queue: SeatIndex[]; attacker: SeatIndex; lastPlay: TrickPlay }
  | { kind: 'BURN_WINDOW'; returnTo?: SeatIndex; actor: SeatIndex; queue: SeatIndex[]; lastPlay: TrickPlay };

export interface PendingTributeState {
  fromSeat: SeatIndex;
  toSeat: SeatIndex;
  count: number;
  reason: 'LUO' | 'DIAN' | 'SHAO' | 'MEN';
  submittedCards: Card[];
  returnedCards: Card[];
}

export interface GameState {
  /** Authored exercises depend on replaying the same neutral decisions. */
  neutralBots?: boolean;
  matchId: string;
  readonly soloViewerSeat: SeatIndex | null;
  roundNumber: number;
  seed: number;
  rules: RuleConfig;
  phase: MatchPhase;
  seats: [
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
    PlayerSeatState,
  ];
  firstLeadSeat: SeatIndex;
  finishOrder: SeatIndex[];
  luanChanActive: boolean;
  turnSubState: TurnSubState;
  currentTrickLeader: SeatIndex | null;
  currentTrickLastPlay: TrickPlay | null;
  previousTrick?: TrickPlay[];
  moment?: RoundMoment;
  currentTrickHistory: TrickPlay[];
  uncontestedBurn?: TrickPlay;
  /** Counts only face-up plays, retained after each trick is cleared. */
  playedRanks: Partial<Record<Rank, number>>;
  /** Optional public evidence for offline policy comparisons. */
  burnHistory?: BurnHistory;
  /** Public evidence by trick, including the one in progress. */
  recentTricks: { count: number; played: SeatIndex[]; passedLow: SeatIndex[] }[];
  playedFourSeats: SeatIndex[];
  buyThreeRecords: BuyThreeRecord[];
  antiTribute?: SeatIndex[];
  tributeShortfall?: number;
  pendingTributes: PendingTributeState[];
  tributeRecords: TributeExchangeRecord[];
  settlement: RoundSettlement | null;
}

export interface SeatInput {
  seat: SeatIndex;
  playerId: string;
  nickname: string;
  isBot: boolean;
  connected?: boolean;
}

export function teamOf(seat: SeatIndex): TeamIndex {
  return (seat % 2) as TeamIndex;
}

export function opponentOf(seat: SeatIndex): SeatIndex {
  return ((seat + 3) % 6) as SeatIndex;
}

export function nextSeatClockwise(seat: SeatIndex): SeatIndex {
  return ((seat + 1) % 6) as SeatIndex;
}

export function isSeatActive(seatState: PlayerSeatState): boolean {
  return seatState.finishRank === null;
}

type PublicRanks = { seats: readonly Pick<PlayerSeatState, 'seat' | 'finishRank'>[] };

export function getActiveSeats(state: PublicRanks): SeatIndex[] {
  return state.seats.filter((s) => s.finishRank === null).map((s) => s.seat);
}

// The response queue is built after assigning finish ranks, including the
// current play. Both public hints and bots need this same boundary.
export function reachesLuanChan(state: PublicRanks & Pick<GameState, 'rules'>, finishing = false) {
  const trigger = state.rules.endgame.luanChanTrigger;
  return trigger > 0 && getActiveSeats(state).length - Number(finishing) <= trigger;
}

export function getClockwiseActiveSeatsAfter(state: PublicRanks, fromSeat: SeatIndex): SeatIndex[] {
  const result: SeatIndex[] = [];
  let curr = nextSeatClockwise(fromSeat);
  for (let i = 0; i < 5; i++) {
    if (state.seats[curr].finishRank === null) {
      result.push(curr);
    }
    curr = nextSeatClockwise(curr);
  }
  return result;
}

// Public upper bound. A player bound by 憋三 cannot spend the last 3 to beat a play.
export function capacity(state: GameState, seat: SeatIndex) {
  const p = state.seats[seat];
  const reserve = state.rules.bieSan.enabled && !p.exemptBieSan;
  return p.finishRank === null ? p.hand.length - Number(reserve) : 0;
}

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function getInitialTributesFromPrevious(
  prevTributes?: TributeRequirement[]
): TributeRequirement[] {
  return prevTributes ? structuredClone(prevTributes) : [];
}

export function lastAvailableRank(state: GameState): PlayerFinishRank {
  const ranks = [6, 5, 4, 3, 2, 1] as const;
  return ranks.find(rank => !state.seats.some(s => s.finishRank === rank))!;
}
