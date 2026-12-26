import { BOT_LEVEL_NAMES, SERIES_NAMES, type Achievement, type PersonalRecord } from '@gouji/shared';

export const won = (r: PersonalRecord) => r.winner === r.viewer % 2;
export const rate = (n: number, total: number) => total ? +(100*n/total).toFixed(1) + '%' : '—';
export const signed = (n: number) => n > 0 ? '+' + n : String(n);
export const fields = {
  赛制: (r: PersonalRecord) => r.mode && SERIES_NAMES[r.mode],
  规则: (r: PersonalRecord) => r.rules,
  难度: (r: PersonalRecord) => r.level && BOT_LEVEL_NAMES[r.level],
  真人: (r: PersonalRecord) => r.humans && (r.humans === 1 ? '单人' : r.humans + ' 位真人'),
  操作: (r: PersonalRecord) => r.auto == null ? undefined : r.auto ? '含托管' : '全程手动',
};
export const options = Object.entries(fields);
export const reasons = {DIAN:'点贡', SHAO:'烧贡', MEN:'闷贡', LUO:'落贡'} as const;
export const ranks = [1,2,3,4,5,6] as const;

export function countBits12(mask: number): number {
  let n = mask & 0xfff;
  let c = 0;
  while (n) {
    c += n & 1;
    n >>= 1;
  }
  return c;
}

// Records arrive newest first. Limits refer to games matching the chosen filters.
export function selectGames(rows: PersonalRecord[], filters: Record<string,string>, limit: number) {
  const games = rows.filter(r => options.every(([k,label]) => !filters[k] || (label(r) || '未记录') === filters[k]));
  return limit ? games.slice(0,limit) : games;
}

export function careerStats(games: PersonalRecord[]) {
  const count = games.length;
  const places = ranks.map(() => 0);
  const dues = (Object.keys(reasons) as (keyof typeof reasons)[]).map(reason => ({
    reason, received: 0, paid: 0,
  }));
  const uniqueBadges = new Set<Achievement>();
  let wins = 0, streak = 0, best = 0, rankSum = 0, score = 0;
  let opened = 0, eligible = 0, forfeited = 0, burns = 0, successes = 0, failed = 0;
  let traps = 0, trapped = 0, exposed = 0, teamNet = 0, net = 0, courtMask = 0;
  for (const g of games) {
    if (won(g)) { wins++; streak++; } else streak = 0;
    best = Math.max(streak, best);
    places[g.rank-1]++;
    rankSum += g.rank;
    score += g.score;
    if (g.opened != null) {
      eligible++;
      if (g.opened) opened++;
      if (g.forfeited) forfeited++;
    }
    if (g.trapped != null) {
      exposed++;
      if (g.trapped) trapped++;
    }
    traps += g.traps;
    burns += g.burns;
    successes += g.successes;
    failed += g.failedBurns;
    teamNet += g.net;
    courtMask |= (g.courtMask ?? 0) & 0xfff;
    for (const b of g.badges) uniqueBadges.add(b);
    for (const {reason, delta} of g.dues) {
      const row = dues.find(r => r.reason === reason)!;
      if (delta > 0) row.received += delta;
      else row.paid -= delta;
      net += delta;
    }
  }
  const current = games.findIndex(g => won(g) !== won(games[0]));
  return {
    count, wins, best, streak: current < 0 ? count : current, places, score,
    mean: count ? (rankSum/count).toFixed(2) : '—',
    opened, eligible, forfeited, burns, successes, failed, traps, trapped, exposed,
    teamNet, net, dues, courtMask, courtCount: countBits12(courtMask), uniqueBadges,
  };
}

export type CareerStats = ReturnType<typeof careerStats>;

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

export function computeCareerTier(stats: CareerStats, solvedPuzzles = 0): CareerTierInfo {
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

export interface CareerMilestone {
  id: string;
  title: string;
  desc: string;
  current: number;
  target: number;
  unlocked: boolean;
}

export function computeCareerMilestones(stats: CareerStats, solvedPuzzles = 0): CareerMilestone[] {
  const defs: Array<[string, string, string, number, number]> = [
    ['first_head', '初夺头科', '生涯首次拿下头科', stats.places[0]!, 1],
    ['ten_wins', '十战奏凯', '联邦累计获胜 10 局', stats.wins, 10],
    ['streak_3', '三连胜捷', '生涯达成 3 连胜', stats.best, 3],
    ['burn_5', '烈火名家', '累计烧成 5 次', stats.successes, 5],
    ['trap_5', '铁壁抓闷', '累计抓闷 5 次', stats.traps, 5],
    ['puzzle_6', '残局初通', '专修题库破局 6 关', solvedPuzzles, 6],
    ['puzzle_20', '神机妙算', '专修题库破局 20 关', solvedPuzzles, 20],
    ['court_12', '齐鲁群贤', '图鉴点亮全部 12 位名士结缘印', stats.courtCount, 12],
  ];
  return defs.map(([id, title, desc, rawCurrent, target]) => ({
    id,
    title,
    desc,
    current: Math.min(rawCurrent, target),
    target,
    unlocked: rawCurrent >= target,
  }));
}

export const TIER_SEAL_GLYPHS: readonly string[] = ['初', '客', '士', '豪', '手', '宗'];

export const MILESTONE_SEAL_GLYPHS: Record<string, string> = {
  first_head: '魁',
  ten_wins: '凯',
  streak_3: '捷',
  burn_5: '焰',
  trap_5: '闷',
  puzzle_6: '破',
  puzzle_20: '算',
  court_12: '贤',
};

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

export const HONOR_CHANGE_EVENT = 'gouji-honor-change';

export function readHonorTitle(playerId: string | null): string | null {
  if (!playerId) return null;
  try {
    const raw = localStorage.getItem('gouji_honor_' + playerId)?.trim();
    return raw ? raw : null;
  } catch {
    return null;
  }
}

export function writeHonorTitle(playerId: string | null, title: string | null): void {
  if (!playerId) return;
  try {
    const key = 'gouji_honor_' + playerId;
    if (title && title.trim()) localStorage.setItem(key, title.trim());
    else localStorage.removeItem(key);
  } catch {
    /* ignore storage errors */
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(HONOR_CHANGE_EVENT));
  }
}
