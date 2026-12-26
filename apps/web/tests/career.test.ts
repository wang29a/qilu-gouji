import { expect, it, vi } from 'vitest';
import type { PersonalRecord } from '@gouji/shared';
import {
  careerStats,
  computeCareerMilestones,
  computeCareerTier,
  rate,
  readHonorTitle,
  selectGames,
  writeHonorTitle,
} from '../src/components/Replay/career.js';

const row = (patch: Partial<PersonalRecord> = {}): PersonalRecord => ({
  matchId:'id', viewer:1, winner:1, level:'master', mode:'best3', humans:1,
  rules:'山东', room:'练牌', createdAt:1, count:0, round:1,
  rank:2, score:2, net:0, badges:[], opened:true, trapped:false, forfeited:false, auto:false,
  burns:0, successes:0, failedBurns:0, traps:0, dues:[], ...patch,
});

it('联邦胜负独立于个人名次，当前连负与历史连胜按时间顺序计算', () => {
  const rows = [row({rank:1,winner:0}),row({winner:0}),row({rank:6}),row(),row(),row({winner:0})];
  expect(careerStats(rows)).toMatchObject({
    wins:3,count:6,places:[1,4,0,0,0,1],mean:'2.50',streak:2,best:3,score:12,
  });
  expect(careerStats([row(),row()])).toMatchObject({streak:2,best:2});
  expect(careerStats([])).toMatchObject({mean:'—',streak:0,best:0});
});

it('不混用局数、发起次数和贡牌张数，关闭玩法的局不进入对应分母', () => {
  const s=careerStats([
    row({burns:3,successes:1,failedBurns:1,dues:[{reason:'LUO',delta:2},{reason:'DIAN',delta:-1}]}),
    row({trapped:true,opened:false,forfeited:true,dues:[{reason:'MEN',delta:-1}],net:-1}),
    row({trapped:null,opened:null,net:3}),
  ]);
  expect(s).toMatchObject({wins:3,exposed:2,trapped:1,eligible:2,opened:1,forfeited:1,failed:1,teamNet:2,net:0});
  expect(s.dues.find(d=>d.reason==='LUO')).toEqual({reason:'LUO',received:2,paid:0});
  expect(rate(s.successes,s.burns)).toBe('33.3%');
  expect(rate(0,0)).toBe('—');
});

it('先按玩法、托管和难度筛选，再取最近局数，全部生涯不受复盘列表 50 局限制', () => {
  const rows = Array.from({length:120},(_,i)=>row({
    matchId:String(i), level:i%2?'regular':'master',auto:i<10?true:i===10?null:false,
  }));
  expect(selectGames(rows,{},0)).toHaveLength(120);
  const recent = selectGames(rows,{难度:'大师',操作:'全程手动',真人:'单人'},20);
  expect(recent).toHaveLength(20);
  expect(recent[0].matchId).toBe('12');
  expect(recent.at(-1)?.matchId).toBe('50');
  expect(selectGames(rows,{操作:'未记录'},50)).toEqual([rows[10]]);
});

it('齐鲁牌阶、生涯里程碑与可佩戴雅号按实战数据与残局进度准确计算', () => {
  const emptyStats = careerStats([]);
  expect(computeCareerTier(emptyStats, 0)).toMatchObject({ level: 1, title: '初入牌坛', nextTitle: '明湖牌客', exp: 0, progressPct: 0 });
  expect(computeCareerTier(emptyStats, 7)).toMatchObject({ level: 2, title: '明湖牌客', exp: 84 });

  const richGames = Array.from({ length: 12 }, (_, i) =>
    row({
      matchId: `g-${i}`,
      rank: i < 4 ? 1 : 2,
      successes: i < 5 ? 1 : 0,
      traps: i < 5 ? 1 : 0,
      badges: i === 0 ? ['sweep', 'blaze', 'masterwin'] : [],
      courtMask: 0xfff,
    })
  );
  const stats = careerStats(richGames);
  expect(stats.courtCount).toBe(12);
  expect(stats.uniqueBadges.size).toBe(3);

  const tier = computeCareerTier(stats, 20);
  expect(tier.level).toBeGreaterThanOrEqual(4);

  const milestones = computeCareerMilestones(stats, 20);
  expect(milestones).toHaveLength(8);
  expect(milestones.every((m) => m.unlocked)).toBe(true);

  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  try {
    expect(readHonorTitle('p1')).toBeNull();
    writeHonorTitle('p1', '三户头二三');
    expect(readHonorTitle('p1')).toBe('三户头二三');
    writeHonorTitle('p1', null);
    expect(readHonorTitle('p1')).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('筛选掉含托管败局仅影响统计视图，绝不能把间断胜局误判为三连胜成就', () => {
  // 依时间新到旧：胜(手动)、负(托管)、胜(手动)、负(托管)、胜(手动)
  const allRows: PersonalRecord[] = [
    row({ matchId: 'g5', winner: 1, auto: false, rank: 2 }),
    row({ matchId: 'g4', winner: 0, auto: true, rank: 5 }),
    row({ matchId: 'g3', winner: 1, auto: false, rank: 2 }),
    row({ matchId: 'g2', winner: 0, auto: true, rank: 6 }),
    row({ matchId: 'g1', winner: 1, auto: false, rank: 2 }),
  ];
  const filtered = selectGames(allRows, { 操作: '全程手动' }, 0);
  expect(filtered).toHaveLength(3);
  // 筛选视图确实仅剩 3 场胜局
  expect(careerStats(filtered).best).toBe(3);

  // 永久成就与牌阶基于完整 allRows 计算：最高连胜仍为 1，「三连胜捷」未解锁
  const fullStats = careerStats(allRows);
  expect(fullStats.best).toBe(1);
  expect(computeCareerTier(fullStats, 0).exp).toBe(95);
  const streak3 = computeCareerMilestones(fullStats, 0).find((m) => m.id === 'streak_3')!;
  expect(streak3.unlocked).toBe(false);
  expect(streak3.current).toBe(1);
});
