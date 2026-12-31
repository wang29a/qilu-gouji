import type { Card, Rank } from './card.js';
import type { RuleConfig } from './rules.js';

export type SeatIndex = 0 | 1 | 2 | 3 | 4 | 5;
export type TeamIndex = 0 | 1;

/** 1=头科, 2=二科, 3=三科, 4=四科, 5=二落, 6=大落 */
export type PlayerFinishRank = 1 | 2 | 3 | 4 | 5 | 6;

export const RANK_LABELS: Record<PlayerFinishRank, string> = {
  1: '头科',
  2: '二科',
  3: '三科',
  4: '四科',
  5: '二落',
  6: '大落',
};

export type MatchPhase =
  | 'WAITING'
  | 'BUYING_THREE'
  | 'TRIBUTING'
  | 'RETURNING_TRIB'
  | 'PLAYING'
  | 'ROUND_END';

export type TurnSubStateKind =
  | 'LEAD'
  | 'NORMAL_CLOCKWISE'
  | 'GOUJI_OPPONENT'
  | 'GOUJI_YIELDED'
  | 'BURN_WINDOW';

export type AllowedActionType =
  | 'PLAY_CARDS'
  | 'PASS'
  | 'YIELD_TO_TEAM'
  | 'BURN_PLAY'
  | 'SUBMIT_TRIBUTE'
  | 'RETURN_TRIBUTE';

export interface TrickPlayView {
  seat: SeatIndex;
  cards: Card[];
  baseRank: Rank | null;
  totalCount: number;
  isGouji: boolean;
  isBurn: boolean;
  /** Public decisions made after these cards, in order. Older saves may omit them. */
  replies?: { seat: SeatIndex; kind: 'PASS' | 'YIELD_TO_TEAM' }[];
}

export interface BuyThreeRecord {
  buyer: SeatIndex;
  seller: SeatIndex | null;
  paidCard: Card | null;
  receivedThree: Card | null;
  exempted: boolean;
}

export interface TributeRequirement {
  fromSeat: SeatIndex;
  toSeat: SeatIndex;
  count: number;
  reason: 'LUO' | 'DIAN' | 'SHAO' | 'MEN';
}

export interface TributeExchangeRecord {
  fromSeat: SeatIndex;
  toSeat: SeatIndex;
  reason: 'LUO' | 'DIAN' | 'SHAO' | 'MEN';
  tributeCards: Card[];
  returnCards: Card[];
  /** Present when face-down return cards are masked for third-party viewers. */
  returnCount?: number;
}

export interface PublicSeatState {
  seat: SeatIndex;
  team: TeamIndex;
  playerId: string;
  nickname: string;
  isBot: boolean;
  connected: boolean;
  trustee: boolean;
  handCount: number;
  openedPoint: boolean;
  forfeitedPoint: boolean;
  burningActive: boolean;
  exemptBieSan: boolean;
  finishRank: PlayerFinishRank | null;
  lastActionLabel: string | null;
  lastPlayedCards: Card[];
}

export interface RoundSettlement {
  roundNumber: number;
  winningTeam: TeamIndex;
  rankings: Array<{
    seat: SeatIndex;
    nickname: string;
    team: TeamIndex;
    finishRank: PlayerFinishRank;
    openedPoint: boolean;
    shaoCount: number;
    wasBurnedCount: number;
    wasMened: boolean;
    scoreDelta: number;
  }>;
  nextTributes: TributeRequirement[];
}

export interface RoundMoment {
  kind: '护三' | '闷牌' | '烧成' | '反烧' | '头科';
  seat: SeatIndex;
  cards: Card[];
}

export interface PlayerTableView {
  matchId: string;
  roundNumber: number;
  viewerSeat: SeatIndex;
  phase: MatchPhase;
  rules: RuleConfig;
  seats: PublicSeatState[];
  myHand: Card[];
  /** Live, read-only hands for the finished human in a solo round. */
  spectatorHands?: Array<{ seat: SeatIndex; cards: Card[] }>;
  fourLocked: boolean;
  luanChanActive: boolean;
  turnSubState: {
    kind: TurnSubStateKind;
    actor: SeatIndex | null;
    mustHangJoker: boolean;
    mustPlayFour: boolean;
    attacker: SeatIndex | null;
  };
  previousTrick?: TrickPlayView[];
  moment?: RoundMoment;
  currentTrick: {
    leader: SeatIndex | null;
    lastPlay: TrickPlayView | null;
    /** Display only, never a legal target for a response. */
    uncontestedBurn?: TrickPlayView;
    history: TrickPlayView[];
    /** Public passes and yields after each face-up play. Older hosts omit this. */
    repliesByPlay?: NonNullable<TrickPlayView['replies']>[];
  };
  /** Public adjustments to last round's bill. No card ranks or hands. */
  antiTribute?: SeatIndex[];
  tributeShortfall?: number;
  pendingTributes: Array<{
    fromSeat: SeatIndex;
    toSeat: SeatIndex;
    count: number;
    reason: 'LUO' | 'DIAN' | 'SHAO' | 'MEN';
    submittedCount: number;
    returnedCount: number;
  }>;
  buyThreeRecords: BuyThreeRecord[];
  tributeRecords: TributeExchangeRecord[];
  /** Counts only face-up plays already shown to the table. */
  playedRanks?: Partial<Record<Rank, number>>;
  allowedActions: AllowedActionType[];
  /** Only present for the sole human at the deal, until settlement. */
  series?: import('./series.js').SeriesScore;
  canSave?: boolean;
  watchSpeed?: import('./protocol.js').WatchSpeed | 'finish';
  soloPause?: { paused: false } | { paused: true; remainingMs: number; peek?: true };
  deadlineMs: number | null;
  settlement: RoundSettlement | null;
}

export type PublicGameEvent =
  | { type: 'ROUND_STARTED'; roundNumber: number }
  | { type: 'BUY_THREE_SUMMARY'; records: BuyThreeRecord[] }
  | { type: 'ANTI_TRIBUTE_TRIGGERED'; seats: SeatIndex[] }
  | { type: 'TRIBUTE_EXCHANGED'; fromSeat: SeatIndex; toSeat: SeatIndex; count: number }
  | { type: 'CARDS_PLAYED'; seat: SeatIndex; count: number; isGouji: boolean; isBurn: boolean }
  | { type: 'PLAYER_PASSED'; seat: SeatIndex }
  | { type: 'OPPONENT_YIELDED'; seat: SeatIndex }
  | { type: 'GOUJI_TRIGGERED'; attacker: SeatIndex; defender: SeatIndex }
  | { type: 'POINT_FORFEITED'; seat: SeatIndex }
  | { type: 'POINT_OPENED'; seat: SeatIndex; viaBurn: boolean }
  | { type: 'BURN_STARTED'; burner: SeatIndex; target: SeatIndex; counter?: true }
  | { type: 'BURN_BROKEN'; burner: SeatIndex; bySeat: SeatIndex }
  | { type: 'BURN_SUCCEEDED'; burner: SeatIndex; target: SeatIndex }
  | { type: 'BURN_FAILED'; burner: SeatIndex; penalty: 'instant_big_luo' | 'extra_tribute' }
  | { type: 'LUAN_CHAN_STARTED'; remainingPlayers: number }
  | { type: 'JIE_FENG'; seat: SeatIndex }
  | { type: 'MEN_EXECUTED'; victim: SeatIndex; bySeat: SeatIndex }
  | { type: 'PLAYER_FINISHED_RANK'; seat: SeatIndex; rank: PlayerFinishRank }
  | { type: 'ROUND_ENDED'; winningTeam: TeamIndex };
