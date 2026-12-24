import type { RuleConfig } from '../rules.js';

/** 预设 A：山东主流竞技【憋三买三版】 */
export const PRESET_SHANDONG_BIESAN: RuleConfig = {
  id: 'shandong_biesan',
  name: '山东竞技·单3单4',
  description: '每人一张 3、一张 4。憋三买三，纯够级赢牌权后发 4，单 3 被闷判落。',
  deckCount: 4,
  deckMode: 'single4',
  bieSan: {
    enabled: true,
    sixThrees: true,
    autoBuyThree: true,
    buyCurrency: ['2'],
    buyTargetOrder: ['opponent', 'clockwise'],
    noThreeFallback: 'exempt',
  },
  wildcard: {
    twoAsWildcard: true,
    allowMixedJokers: true,
    doubleBeatsSingleBigJoker: false,
  },
  goujiThreshold: {
    rankMinCount: { '10': 5, J: 4, Q: 3, K: 2, A: 2 },
    pureTwosMinCount: 1,
    withTwoIsGouji: false,
    withJokerIsGouji: true,
  },
  kaiDian: {
    enabled: true,
    unopenedPenaltyTribute: 1,
  },
  shaoPai: {
    enabled: true,
    burnFirst: false,
    canBurnTeammate: false,
    firstHandJieShao: false,
    allowCounterBurn: false,
    mustHangJokerEveryHand: true,
    allowJieShao: true,
    burnFailPenalty: 'extra_tribute',
  },
  menPai: {
    enabled: true,
    condition: 'last_three',
    menTributeCount: 1,
  },
  endgame: {
    playToFive: true,
    allowYield: false,
    luanChanTrigger: 4,
    deadOpponentGoujiMode: 'clockwise_free',
    jieFengMode: 'next_teammate',
  },
  tribute: {
    enabled: true,
    luoTribute: [2, 1],
    shaoTribute: 1,
    antiTributeRule: 'four_jokers',
  },
  timers: {
    turnSeconds: 60,
    burnDecisionSeconds: 20,
    tributeSeconds: 15,
  },
};

/** 预设 B：青岛传统【原味联邦版】 */
export const PRESET_QINGDAO_CLASSIC: RuleConfig = {
  id: 'qingdao_classic',
  name: '青岛传统·原味联邦版',
  description: '216张全牌（每人36张），开点发4，不憋三不买三，挂王不直接算够级（看底牌张数），烧漏直接判大落！',
  deckCount: 4,
  deckMode: 'full_216',
  bieSan: {
    enabled: false,
    sixThrees: false,
    autoBuyThree: false,
    buyCurrency: ['2'],
    buyTargetOrder: ['opponent', 'clockwise'],
    noThreeFallback: 'exempt',
  },
  wildcard: {
    twoAsWildcard: false,
    allowMixedJokers: true,
    doubleBeatsSingleBigJoker: false,
  },
  goujiThreshold: {
    rankMinCount: { '10': 5, J: 4, Q: 3, K: 2, A: 2 },
    pureTwosMinCount: 2,
    withTwoIsGouji: false,
    withJokerIsGouji: false,
  },
  kaiDian: {
    enabled: true,
    unopenedPenaltyTribute: 1,
  },
  shaoPai: {
    enabled: true,
    burnFirst: false,
    canBurnTeammate: false,
    firstHandJieShao: false,
    allowCounterBurn: false,
    mustHangJokerEveryHand: true,
    allowJieShao: true,
    burnFailPenalty: 'instant_big_luo',
  },
  menPai: {
    enabled: false,
    condition: 'unopened_last',
    menTributeCount: 1,
  },
  endgame: {
    playToFive: false,
    allowYield: true,
    luanChanTrigger: 4,
    deadOpponentGoujiMode: 'teammate_defend',
    jieFengMode: 'next_teammate',
  },
  tribute: {
    enabled: true,
    luoTribute: [2, 1],
    shaoTribute: 1,
    antiTributeRule: 'two_big_jokers_plus',
  },
  timers: {
    turnSeconds: 60,
    burnDecisionSeconds: 20,
    tributeSeconds: 15,
  },
};

/** 预设 C：济南特色【贴2大闷版】 */
export const PRESET_JINAN_TIE2: RuleConfig = {
  id: 'jinan_tie2',
  name: '济南特色·贴2大闷版',
  description: '216张全牌，开点发4，开启2当万能贴牌（2贴普通牌直接成够级），三户才乱缠，重闷贡！',
  deckCount: 4,
  deckMode: 'full_216',
  bieSan: {
    enabled: true,
    sixThrees: false,
    autoBuyThree: true,
    buyCurrency: ['2'],
    buyTargetOrder: ['opponent', 'clockwise'],
    noThreeFallback: 'exempt',
  },
  wildcard: {
    twoAsWildcard: true,
    allowMixedJokers: true,
    doubleBeatsSingleBigJoker: false,
  },
  goujiThreshold: {
    rankMinCount: { '10': 5, J: 4, Q: 3, K: 2, A: 2 },
    pureTwosMinCount: 1,
    withTwoIsGouji: true,
    withJokerIsGouji: true,
  },
  kaiDian: {
    enabled: true,
    unopenedPenaltyTribute: 1,
  },
  shaoPai: {
    enabled: true,
    burnFirst: false,
    canBurnTeammate: false,
    firstHandJieShao: false,
    allowCounterBurn: false,
    mustHangJokerEveryHand: true,
    allowJieShao: true,
    burnFailPenalty: 'extra_tribute',
  },
  menPai: {
    enabled: true,
    condition: 'unopened_last',
    menTributeCount: 2,
  },
  endgame: {
    playToFive: false,
    allowYield: true,
    luanChanTrigger: 3,
    deadOpponentGoujiMode: 'clockwise_free',
    jieFengMode: 'next_teammate',
  },
  tribute: {
    enabled: true,
    luoTribute: [2, 1],
    shaoTribute: 1,
    antiTributeRule: 'four_jokers',
  },
  timers: {
    turnSeconds: 60,
    burnDecisionSeconds: 20,
    tributeSeconds: 15,
  },
};

/** 预设 D：极速休闲【去34爽快版】 */
export const PRESET_FAST_168: RuleConfig = {
  id: 'fast_168',
  name: '极速休闲·去34爽快版',
  description: '去3去4（168张，每人28张），不憋三、不闷牌、节奏极快，适合快速开黑！',
  deckCount: 4,
  deckMode: 'no34_168',
  bieSan: {
    enabled: false,
    sixThrees: false,
    autoBuyThree: false,
    buyCurrency: ['2'],
    buyTargetOrder: ['opponent', 'clockwise'],
    noThreeFallback: 'exempt',
  },
  wildcard: {
    twoAsWildcard: false,
    allowMixedJokers: true,
    doubleBeatsSingleBigJoker: false,
  },
  goujiThreshold: {
    rankMinCount: { '10': 5, J: 4, Q: 3, K: 2, A: 2 },
    pureTwosMinCount: 1,
    withTwoIsGouji: true,
    withJokerIsGouji: true,
  },
  kaiDian: {
    enabled: true,
    unopenedPenaltyTribute: 1,
  },
  shaoPai: {
    enabled: true,
    burnFirst: false,
    canBurnTeammate: false,
    firstHandJieShao: false,
    allowCounterBurn: false,
    mustHangJokerEveryHand: true,
    allowJieShao: true,
    burnFailPenalty: 'extra_tribute',
  },
  menPai: {
    enabled: false,
    condition: 'never_played_non3',
    menTributeCount: 1,
  },
  endgame: {
    playToFive: false,
    allowYield: true,
    luanChanTrigger: 4,
    deadOpponentGoujiMode: 'clockwise_free',
    jieFengMode: 'next_teammate',
  },
  tribute: {
    enabled: true,
    luoTribute: [2, 1],
    shaoTribute: 1,
    antiTributeRule: 'four_jokers',
  },
  timers: {
    turnSeconds: 45,
    burnDecisionSeconds: 15,
    tributeSeconds: 12,
  },
};

export const PRESET_SHANDONG_NO4: RuleConfig = {
  ...PRESET_SHANDONG_BIESAN,
  id: 'shandong_no4',
  name: '山东竞技·去4留3版',
  description: '192 张，每人 32 张。去掉全部 4 和一半的 6，憋三买三，禁 2 贴牌，四户乱缠。',
  deckCount: 4,
  deckMode: 'no4_192',
  bieSan: { ...PRESET_SHANDONG_BIESAN.bieSan, sixThrees: false },
  wildcard: { ...PRESET_SHANDONG_BIESAN.wildcard, twoAsWildcard: false },
};

export const RULE_PRESETS: readonly RuleConfig[] = [
  PRESET_SHANDONG_BIESAN,
  PRESET_QINGDAO_CLASSIC,
  PRESET_JINAN_TIE2,
  PRESET_FAST_168,
  PRESET_SHANDONG_NO4,
] as const;

export function getPresetById(id: string): RuleConfig {
  return RULE_PRESETS.find((p) => p.id === id) ?? PRESET_SHANDONG_BIESAN;
}
