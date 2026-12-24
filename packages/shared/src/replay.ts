import type { Card } from './card.js';
import type { BotLevel } from './protocol.js';
import type { BuyThreeRecord, PublicGameEvent, RoundSettlement, SeatIndex, TributeExchangeRecord } from './view.js';

export interface ReplayStep {
  seat: SeatIndex;
  kind: 'PLAY_CARDS' | 'PASS' | 'YIELD_TO_TEAM';
  cards: Card[];
  events: PublicGameEvent[];
  lead: boolean;
  auto?: boolean;
}

export interface ReplaySummary {
  matchId: string;
  room: string;
  round: number;
  rules: string;
  level?: BotLevel;
  createdAt: number;
  count: number;
  winner?: number;
}

export interface ReplayGame {
  summary: ReplaySummary;
  players: { nickname: string; avatar?: number; hand: Card[] }[];
  steps: ReplayStep[];
  settlement: RoundSettlement | null;
  buyThree: BuyThreeRecord[];
  tributes: TributeExchangeRecord[];
  partial?: boolean;
}

export type ReplayEntry = ReplaySummary & { viewer: SeatIndex };
export type ReplayView = ReplayGame & { viewer: SeatIndex };
