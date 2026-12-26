import { z } from 'zod';

export const DeckModeSchema = z.enum(['single4', 'full_216', 'no4_192', 'no34_168']);
export type DeckMode = z.infer<typeof DeckModeSchema>;

export const RuleConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),

  deckMode: DeckModeSchema,
  deckCount: z.union([z.literal(4), z.literal(6)]),

  bieSan: z.object({
    enabled: z.boolean(),
    autoBuyThree: z.boolean(),
    sixThrees: z.boolean(),
    buyCurrency: z.tuple([z.literal('2')]),
    buyTargetOrder: z.array(z.enum(['opponent', 'teammate', 'clockwise'])).min(1),
    noThreeFallback: z.enum(['exempt', 'redealt']),
  }),

  wildcard: z.object({
    twoAsWildcard: z.boolean(),
    allowMixedJokers: z.boolean(),
    doubleBeatsSingleBigJoker: z.boolean().default(false),
  }),

  goujiThreshold: z.object({
    rankMinCount: z.object({
      '10': z.number().int().min(1).max(16),
      J: z.number().int().min(1).max(16),
      Q: z.number().int().min(1).max(16),
      K: z.number().int().min(1).max(16),
      A: z.number().int().min(1).max(16),
    }),
    pureTwosMinCount: z.number().int().min(1).max(16),
    withTwoIsGouji: z.boolean(),
    withJokerIsGouji: z.boolean(),
  }),

  kaiDian: z.object({
    enabled: z.boolean(),
    unopenedPenaltyTribute: z.number().int().min(0).max(4),
  }),

  shaoPai: z.object({
    enabled: z.boolean(),
    burnFirst: z.boolean().default(false),
    canBurnTeammate: z.boolean(),
    firstHandJieShao: z.boolean().default(false),
    allowCounterBurn: z.boolean().default(false),
    mustHangJokerEveryHand: z.boolean(),
    allowJieShao: z.boolean(),
    burnFailPenalty: z.enum(['instant_big_luo', 'extra_tribute']),
  }),

  menPai: z.object({
    enabled: z.boolean(),
    condition: z.enum(['last_three', 'never_played_non3', 'holding_joker_or_2_when_caught', 'unopened_last']),
    menTributeCount: z.number().int().min(1).max(4),
  }),

  endgame: z.object({
    playToFive: z.boolean(),
    allowYield: z.boolean(),
    luanChanTrigger: z.union([z.literal(4), z.literal(3), z.literal(0)]),
    deadOpponentGoujiMode: z.enum(['clockwise_free', 'teammate_defend']),
    jieFengMode: z.enum(['next_teammate', 'clockwise_next', 'opponent']),
  }),

  tribute: z.object({
    enabled: z.boolean(),
    luoTribute: z.tuple([z.number().int().min(0).max(4), z.number().int().min(0).max(4)]),
    shaoTribute: z.number().int().min(0).max(4),
    antiTributeRule: z.enum(['four_jokers', 'two_big_jokers_plus', 'none']),
  }),

  timers: z.object({
    turnSeconds: z.number().int().min(5).max(120),
    burnDecisionSeconds: z.number().int().min(3).max(60),
    tributeSeconds: z.number().int().min(5).max(60),
  }),
});

export type RuleConfig = z.infer<typeof RuleConfigSchema>;

export interface RuleConfigOverrides {
  name?: string;
  description?: string;
  deckMode?: DeckMode;
  deckCount?: 4 | 6;
  bieSan?: Partial<RuleConfig['bieSan']>;
  wildcard?: Partial<RuleConfig['wildcard']>;
  goujiThreshold?: Omit<Partial<RuleConfig['goujiThreshold']>, 'rankMinCount'> & {
    rankMinCount?: Partial<RuleConfig['goujiThreshold']['rankMinCount']>;
  };
  kaiDian?: Partial<RuleConfig['kaiDian']>;
  shaoPai?: Partial<RuleConfig['shaoPai']>;
  menPai?: Partial<RuleConfig['menPai']>;
  endgame?: Partial<RuleConfig['endgame']>;
  tribute?: Partial<RuleConfig['tribute']>;
  timers?: Partial<RuleConfig['timers']>;
}

export function mergeRuleConfig(base: RuleConfig, overrides?: RuleConfigOverrides): RuleConfig {
  if (!overrides) return structuredClone(base);
  const merged: RuleConfig = {
    ...structuredClone(base),
    ...(overrides.name !== undefined ? { name: overrides.name } : {}),
    ...(overrides.description !== undefined ? { description: overrides.description } : {}),
    deckCount: overrides.deckCount ?? base.deckCount,
    ...(overrides.deckMode !== undefined ? { deckMode: overrides.deckMode } : {}),
    // Older lobbies submit a full preset, including the former joker fallback.
    bieSan: { ...base.bieSan, ...overrides.bieSan, buyCurrency: ['2'] },
    wildcard: { ...base.wildcard, ...overrides.wildcard },
    goujiThreshold: {
      ...base.goujiThreshold,
      ...overrides.goujiThreshold,
      rankMinCount: {
        ...base.goujiThreshold.rankMinCount,
        ...overrides.goujiThreshold?.rankMinCount,
      },
    },
    kaiDian: { ...base.kaiDian, ...overrides.kaiDian },
    shaoPai: { ...base.shaoPai, ...overrides.shaoPai },
    menPai: { ...base.menPai, ...overrides.menPai },
    endgame: { ...base.endgame, ...overrides.endgame },
    tribute: { ...base.tribute, ...overrides.tribute },
    timers: { ...base.timers, ...overrides.timers },
  };
  if (merged.deckMode === 'no34_168') {
    merged.bieSan.enabled = false;
    merged.bieSan.sixThrees = false;
  }
  if (merged.bieSan.sixThrees && merged.bieSan.enabled) merged.bieSan.autoBuyThree = true;
  if (merged.menPai.condition === 'last_three' && !merged.bieSan.enabled) merged.menPai.enabled = false;
  if (merged.menPai.condition === 'unopened_last' && !merged.kaiDian.enabled) merged.menPai.enabled = false;
  return RuleConfigSchema.parse(merged);
}


// Old mode IDs remain valid for saved rooms. The counts below also cover six decks.
export function deckSpec(rules: Pick<RuleConfig, 'deckMode' | 'deckCount'> & { bieSan: { sixThrees: boolean } }) {
  const { deckMode, deckCount, bieSan } = rules;
  const fullRank = deckCount * 4;
  const threes = deckMode === 'no34_168' ? 0 : bieSan.sixThrees ? 6 : fullRank;
  const fours = deckMode === 'single4' ? 6 : deckMode === 'full_216' ? fullRank : 0;
  const beforeTrim = deckCount * 46 + threes + fours;
  // Legacy short decks remove sixes. Custom deals trim only enough fives
  // to divide evenly, including four fives in the standard single-3/4 deal.
  const legacy = deckMode === 'no34_168' || (deckMode === 'no4_192' && threes === fullRank);
  const trimRank = legacy ? '6' : '5';
  const trimCount = deckMode === 'no34_168' ? fullRank
    : legacy && deckCount === 4 ? 8 : beforeTrim % 6;
  const total = beforeTrim - trimCount;
  return { threes, fours, trimCount, trimRank, total, perSeat: total / 6 };
}

export function deckLabel(rules: RuleConfig) {
  const { threes, fours, total, perSeat } = deckSpec(rules);
  const threeText = threes === 6 ? '每人一张 3' : threes ? '全 3' : '去 3';
  const fourText = fours === 6 ? '每人一张 4' : fours ? '全 4' : '去 4';
  return `${rules.deckCount} 副 · ${threeText} · ${fourText}（${total} 张，每人 ${perSeat} 张）`;
}
