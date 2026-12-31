import { SERIES_MODES, type SeriesMode, type SeriesScore } from './series.js';
import { z } from 'zod';
import { RuleConfigSchema, type RuleConfig, type RuleConfigOverrides } from './rules.js';
import type { PlayerTableView, PublicGameEvent, SeatIndex, TeamIndex } from './view.js';

export const SeatIndexSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

export const GameActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PLAY_CARDS'),
    cardIds: z.array(z.number().int().min(0).max(323)).min(1),
    asBurn: z.boolean().optional(),
  }),
  z.object({ type: z.literal('PASS') }),
  z.object({ type: z.literal('YIELD_TO_TEAM') }),
  z.object({
    type: z.literal('SUBMIT_TRIBUTE'),
    cardIds: z.array(z.number().int().min(0).max(323)).min(1),
  }),
  z.object({
    type: z.literal('RETURN_TRIBUTE'),
    cardIds: z.array(z.number().int().min(0).max(323)).min(1),
  }),
]);

export type GameAction = z.infer<typeof GameActionSchema>;

export const BOT_LEVELS = ['beginner', 'regular', 'expert', 'master'] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export const DEFAULT_BOT_LEVEL: BotLevel = 'expert';
export const BOT_LEVEL_NAMES: Record<BotLevel, string> = {
  beginner: '新手', regular: '熟手', expert: '高手', master: '大师',
};

// Typical time to lead a trick, in seconds. Other actions keep their relative pace.
export const BOT_TURN_SECONDS = { choices: [2.5, 5, 10, 20], default: 2.5 } as const;
export type BotTurnSeconds = (typeof BOT_TURN_SECONDS.choices)[number];
export const BotTurnSecondsSchema = z.number().refine(
  (value): value is BotTurnSeconds => BOT_TURN_SECONDS.choices.some(seconds => seconds === value),
  '请选择 2.5、5、10 或 20 秒'
);

export const AVATAR_COUNT = 18;

// The position in this list is the voice track, independent of seat changes.
export const BOT_PROFILES = [
  { nickname: '唐赛儿', avatar: 9, style: 'burn' },
  { nickname: '李清照', avatar: 11, style: 'patient' },
  { nickname: '秦琼', avatar: 6, style: 'press' },
  { nickname: '吕雉', avatar: 7, style: 'finish' },
  { nickname: '王羲之', avatar: 8, style: 'assist' },
  { nickname: '鲁班', avatar: 10, style: 'pin' },
] as const;

export const WatchSpeedSchema = z.union([z.literal(1), z.literal(2), z.literal(4)]);
export type WatchSpeed = z.infer<typeof WatchSpeedSchema>;

export const QUICK_SIGNAL_IDS = ['good', 'wind', 'burn', 'steady', 'hurry', 'thanks'] as const;
export type QuickSignalId = (typeof QUICK_SIGNAL_IDS)[number];
export const QUICK_SIGNALS: Readonly<Record<QuickSignalId, string>> = {
  good: '好牌！',
  wind: '联邦接风',
  burn: '留神烧牌',
  steady: '稳住别慌',
  hurry: '快点出牌',
  thanks: '多谢配合',
};

export interface SoloSummary {
  arena?: import('./arena.js').Arena;
  stage?: number;
  roomId: string;
  name: string;
  level: BotLevel;
  preset: string;
  round: number;
  series: SeriesScore;
  savedAt: number;
}

export const LobbyRuleOverridesSchema = z.object({
  deckMode: RuleConfigSchema.shape.deckMode.optional(),
  deckCount: RuleConfigSchema.shape.deckCount.optional(),
  bieSan: RuleConfigSchema.shape.bieSan.partial().optional(),
  wildcard: RuleConfigSchema.shape.wildcard.partial().optional(),
  kaiDian: RuleConfigSchema.shape.kaiDian.partial().optional(),
  shaoPai: RuleConfigSchema.shape.shaoPai.partial().optional(),
  menPai: RuleConfigSchema.shape.menPai.partial().optional(),
  endgame: RuleConfigSchema.shape.endgame.partial().optional(),
  tribute: RuleConfigSchema.shape.tribute.partial().optional(),
}).strict();

export const C2SMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('auth:guest'),
    nickname: z.string().trim().min(1).max(20),
    avatar: z.number().int().min(0).max(AVATAR_COUNT - 1).optional(),
    token: z.string().optional(),
  }),
  z.object({
    type: z.literal('lobby:list_rooms'),
  }),
  z.object({
    type: z.literal('lobby:create_room'),
    name: z.string().trim().min(1).max(32),
    presetId: z.string().min(1),
    botLevel: z.enum(BOT_LEVELS).optional(),
    botTurnSeconds: BotTurnSecondsSchema.optional(),
    seriesMode: z.enum(SERIES_MODES).optional(),
    arena: z.enum(['endless','daily']).optional(),
    stage: z.number().int().nonnegative().optional(),
    solo: z.boolean().optional(),
    privateRoom: z.boolean().optional(),
    customOverrides: LobbyRuleOverridesSchema.optional(),
  }),
  z.object({
    type: z.literal('lobby:join_room'),
    roomId: z.string().min(1),
    preferredSeat: SeatIndexSchema.optional(),
  }),
  // A socket watches at most one seating plan. Null closes it.
  z.object({ type: z.literal('lobby:preview'), roomId: z.string().min(1).max(32).nullable() }),
  z.object({ type: z.literal('room:answer_swap'), id: z.string().max(48), accept: z.boolean() }),
  z.object({ type: z.literal('lobby:resume'), roomId: z.string().min(1) }),
  z.object({ type: z.literal('lobby:delete_save'), roomId: z.string().min(1) }),
  z.object({ type: z.literal('room:save_exit'), matchId: z.string().min(1) }),
  z.object({ type: z.literal('game:watch'), matchId: z.string().min(1),
    speed: z.union([WatchSpeedSchema, z.literal('finish')]) }),
  z.object({
    type: z.literal('room:leave'),
  }),
  z.object({
    type: z.literal('room:swap_seat'),
    targetSeat: SeatIndexSchema,
  }),
  z.object({
    type: z.literal('room:fill_bots'),
  }),
  z.object({
    type: z.literal('room:release_bot'),
    targetSeat: SeatIndexSchema,
    botId: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal('room:ready'),
    ready: z.boolean(),
  }),
  z.object({
    type: z.literal('room:start_next_round'),
    prize: z.union([
      z.object({ kind:z.enum(['lamp','shield']) }),
      z.object({ kind:z.literal('partner'), profile:z.number().int().min(0).max(BOT_PROFILES.length-1) }),
    ]).optional(),
  }),
  z.object({
    type: z.literal('game:action'),
    matchId: z.string().min(1),
    expectedSeq: z.number().int().nonnegative(),
    action: GameActionSchema,
  }),
  z.object({
    type: z.literal('game:set_paused'),
    matchId: z.string().min(1),
    paused: z.boolean(),
    // Releasing a held trick may only undo a pause made by that gesture.
    peek: z.literal(true).optional(),
  }),
  z.object({
    type: z.literal('game:toggle_trustee'),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal('room:signal'),
    signalId: z.enum(QUICK_SIGNAL_IDS),
  }),
  z.object({
    type: z.literal('ping'),
    ts: z.number(),
  }),
]);

export type C2SMessage = z.infer<typeof C2SMessageSchema>;

export interface RoomSeatMember {
  seat: SeatIndex;
  team: TeamIndex;
  playerId: string | null;
  nickname: string | null;
  avatar?: number;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
  reservedUntilMs?: number;
}

export interface RoomPreview {
  roomId: string;
  name: string;
  seriesMode: SeriesMode;
  rules: RuleConfig;
  botLevel: BotLevel;
  botTurnSeconds: BotTurnSeconds;
  available: SeatIndex[];
  hostSeat?: SeatIndex | null;
  botSeats?: SeatIndex[];
  privateRoom: boolean;
}

export interface RoomSnapshot {
  arena?: import('./arena.js').Arena;
  stage?: number;
  privateRoom?: boolean;
  serverTimeMs?: number;
  swap?: { id: string; from: SeatIndex; to: SeatIndex; expiresAtMs?: number };
  seriesMode?: SeriesMode;
  botLevel: BotLevel;
  botTurnSeconds: BotTurnSeconds;
  roomId: string;
  name: string;
  hostId: string;
  status: 'WAITING' | 'PLAYING';
  rules: RuleConfig;
  seats: RoomSeatMember[];
}

export interface RoomSummary {
  seriesMode?: SeriesMode;
  botLevel: BotLevel;
  botTurnSeconds: BotTurnSeconds;
  roomId: string;
  name: string;
  presetName: string;
  deckMode: RuleConfig['deckMode'];
  status: 'WAITING' | 'PLAYING';
  humanCount: number;
  occupiedCount: number;
}

export type S2CMessage =
  | { type: 'lobby:preview'; roomId: string; preview: RoomPreview | null }
  | { type: 'lobby:saves'; day?: string; lastArenas?: Partial<Record<import('./arena.js').ArenaMode,import('./arena.js').Arena>>; records?: import('./arena.js').ArenaRecords; cleared?: number; saves: SoloSummary[] }
  | {
      type: 'auth:ok';
      playerId: string;
      nickname: string;
      avatar: number;
      token: string;
      activeRoomId: string | null;
    }
  | {
      type: 'lobby:rooms';
      rooms: RoomSummary[];
    }
  | {
      type: 'room:snapshot';
      room: RoomSnapshot;
    }
  | {
      type: 'room:left';
    }
  | {
      type: 'game:view_sync';
      seq: number;
      /** Same clock as view.deadlineMs. Older servers omit this field. */
      serverTimeMs?: number;
      view: PlayerTableView;
    }
  | {
      type: 'game:events';
      seq: number;
      events: PublicGameEvent[];
    }
  | {
      type: 'room:signal';
      seat: SeatIndex;
      signalId: QuickSignalId;
    }
  | {
      type: 'pong';
      ts: number;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };

export type { RuleConfigOverrides };
