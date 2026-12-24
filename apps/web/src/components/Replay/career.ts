import { BOT_LEVEL_NAMES, SERIES_NAMES, type PersonalRecord } from '@gouji/shared';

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
  let wins = 0, streak = 0, best = 0, rankSum = 0, score = 0;
  let opened = 0, eligible = 0, forfeited = 0, burns = 0, successes = 0, failed = 0;
  let traps = 0, trapped = 0, exposed = 0, teamNet = 0, net = 0;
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
    teamNet, net, dues,
  };
}
