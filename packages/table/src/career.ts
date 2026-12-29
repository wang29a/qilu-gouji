import type { Achievement } from '@gouji/shared';

export const CAREER_TIERS: ReadonlyArray<readonly [number, string]> = [
  [0, '初入牌坛'],
  [80, '明湖牌客'],
  [240, '泉城熟手'],
  [520, '齐鲁名手'],
  [960, '泰山国手'],
  [1600, '够级宗师'],
];

export interface CareerTierInfo {
  level: number;
  title: string;
  nextTitle: string | null;
  exp: number;
  floor: number;
  nextAt: number | null;
  progressPct: number;
}

export function computeCareerTier(stats: {
  count: number;
  wins: number;
  places: readonly number[];
  successes: number;
  traps: number;
  uniqueBadges: { size: number };
}, solvedPuzzles = 0): CareerTierInfo {
  const exp =
    stats.count * 10 +
    stats.wins * 15 +
    stats.places[0]! * 20 +
    stats.successes * 18 +
    stats.traps * 18 +
    stats.uniqueBadges.size * 35 +
    solvedPuzzles * 12;

  let idx = 0;
  for (let i = CAREER_TIERS.length - 1; i >= 0; i--) {
    if (exp >= CAREER_TIERS[i]![0]) {
      idx = i;
      break;
    }
  }
  const [floor, title] = CAREER_TIERS[idx]!;
  const next = CAREER_TIERS[idx + 1];
  const progressPct = next
    ? Math.max(0, Math.min(100, Math.round(((exp - floor) / (next[0] - floor)) * 100)))
    : 100;
  return {
    level: idx + 1,
    title,
    nextTitle: next ? next[1] : null,
    exp,
    floor,
    nextAt: next ? next[0] : null,
    progressPct,
  };
}

export const ACHIEVEMENT_SEAL_GLYPHS: Record<Achievement, string> = {
  resist: '抗',
  comeback: '翻',
  counter: '反',
  opened: '点',
  double: '闷',
  sweep: '统',
  blaze: '烈',
  rescue: '解',
  windwin: '风',
  purethree: '鼎',
  harvest: '纳',
  masterwin: '尊',
};
