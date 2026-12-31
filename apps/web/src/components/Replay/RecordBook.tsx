import {
  ACHIEVEMENT_GROUPS,
  ACHIEVEMENTS,
  RANK_LABELS,
  type Achievement,
  type PersonalRecord,
} from '@gouji/shared';
import { ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { readSolvedPuzzles } from './daily.js';
import type { SavedTrial } from '@gouji/table/savedTrial';
import { practices, practiceGroups } from './practice.js';
import {
  ACHIEVEMENT_SEAL_GLYPHS,
  careerStats,
  computeCareerMilestones,
  computeCareerTier,
  MILESTONE_SEAL_GLYPHS,
  options,
  ranks,
  rate,
  readHonorTitle,
  reasons,
  selectGames,
  signed,
  TIER_SEAL_GLYPHS,
  won,
  writeHonorTitle,
} from './career.js';
import './career.css';

type Open = (id: string, saved?:SavedTrial) => void;
type Rank = PersonalRecord['rank'];
const tabs = ['总览', '成就', '对局', '本机练习'] as const;

function Overview({
  games,
  allGames,
  solvedPuzzles,
  honorTitle,
  open,
  byRank,
}: {
  games: PersonalRecord[];
  allGames: PersonalRecord[];
  solvedPuzzles: number;
  honorTitle: string | null;
  open: Open;
  byRank: (rank: Rank) => void;
}) {
  const avatar = useGameStore((s) => s.avatar);
  const nickname = useGameStore((s) => s.nickname);
  const s = careerStats(games);
  const tier = computeCareerTier(careerStats(allGames), solvedPuzzles);
  const recent = games.slice(0, 10).reverse();
  return (
    <>
      <section className="career-banner">
        <div className="career-player">
          <Avatar id={avatar} />
          <div>
            <b className="career-name-row">
              <span>{nickname}</span>
              <em className="career-tier-pill">{honorTitle ?? tier.title}</em>
            </b>
            <span>
              {s.count} 局 · {s.wins} 胜 {s.count - s.wins} 负 · 历练 {tier.exp}
            </span>
          </div>
        </div>
        <div className="career-rate">
          <b>{rate(s.wins, s.count)}</b>
          <span>联邦胜率</span>
        </div>
        <dl>
          {Object.entries({
            平均名次: s.mean,
            个人积分: signed(s.score),
            近期战绩: (s.streak === 1 ? '上局' : s.streak + ' 连') + (won(games[0]!) ? '胜' : '负'),
            最长连胜: s.best + ' 局',
          }).map(([title, value]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="career-form">
        <h3>
          近 {recent.length} 局
        </h3>
        <div>
          {recent.map((g) => (
            <button
              key={g.matchId}
              onClick={() => open(g.matchId)}
              data-win={won(g)}
              aria-label={g.room + ' 第' + g.round + '局 ' + (won(g) ? '胜' : '负') + ' ' + RANK_LABELS[g.rank]}
            >
              {won(g) ? '胜' : '负'}
              <span>{RANK_LABELS[g.rank]}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="career-columns">
        <section className="career-distribution">
          <h3>
            名次分布 <small>头科率 {rate(s.places[0]!, s.count)}</small>
          </h3>
          <div className="career-places">
            {ranks.map((rank) => {
              const n = s.places[rank - 1]!;
              return (
                <button key={rank} onClick={() => byRank(rank)} disabled={!n} data-rank={rank}>
                  <span>{RANK_LABELS[rank]}</span>
                  <span className="place-track">
                    <i style={{ '--share': (100 * n) / s.count + '%' } as CSSProperties} />
                  </span>
                  <b>{n} 局</b>
                  <small>{rate(n, s.count)}</small>
                  <ChevronRight size={13} />
                </button>
              );
            })}
          </div>
        </section>
        <section>
          <h3>
            点烧闷落 <small>联邦净贡 {signed(s.teamNet)} 张</small>
          </h3>
          <dl className="career-skills">
            <div>
              <dt>
                开点率 <b>{rate(s.opened, s.eligible)}</b>
              </dt>
              <dd>
                开点 {s.opened} 局 · 弃点 {s.forfeited} 局
              </dd>
            </div>
            <div>
              <dt>
                烧成率 <b>{rate(s.successes, s.burns)}</b>
              </dt>
              <dd>
                发起 {s.burns} 次 · 烧成 {s.successes} 次 · 烧漏 {s.failed} 次
              </dd>
            </div>
            <div>
              <dt>
                被闷率 <b>{rate(s.trapped, s.exposed)}</b>
              </dt>
              <dd>
                抓闷 {s.traps} 次 · 被闷 {s.trapped} 局
              </dd>
            </div>
            <div>
              <dt>
                大落率 <b>{rate(s.places[5]!, s.count)}</b>
              </dt>
              <dd>
                二落 {s.places[4]} 局 · 大落 {s.places[5]} 局
              </dd>
            </div>
          </dl>
        </section>
        <section className="career-ledger">
          <h3>
            个人贡牌 <small>净贡 {signed(s.net)} 张</small>
          </h3>
          <table className="career-dues">
            <thead>
              <tr>
                <th>类别</th>
                <th>应收</th>
                <th>应交</th>
                <th>净贡</th>
              </tr>
            </thead>
            <tbody>
              {s.dues.map(({ reason, received, paid }) => (
                <tr key={reason}>
                  <th scope="row">{reasons[reason]}</th>
                  <td>{received}</td>
                  <td>{paid}</td>
                  <td>{signed(received - paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <details className="career-help">
        <summary>统计说明</summary>
        <p>仅统计当前访客已结算的完整牌谱，按开局时间排序。胜负看联邦，积分和名次看个人。默认含托管，练习不计入。</p>
        <p>开点率和被闷率排除已知关闭该规则的对局。烧成率按实际发起次数计算，解烧和反烧中断不算烧漏。缺少规则设置的旧牌谱沿用结算记录。</p>
        <p>贡牌按结算应收减应交计算，未扣抗贡和无牌可交。联邦净贡只计跨联邦的贡牌。</p>
      </details>
    </>
  );
}

function AchievementHall({
  games,
  solvedPuzzles,
  honorTitle,
  onEquip,
  open,
}: {
  games: PersonalRecord[];
  solvedPuzzles: number;
  honorTitle: string | null;
  onEquip: (title: string | null) => void;
  open: Open;
}) {
  const stats = careerStats(games);
  const tier = computeCareerTier(stats, solvedPuzzles);
  const milestones = computeCareerMilestones(stats, solvedPuzzles);
  const unlockedMilestones = milestones.filter((m) => m.unlocked).length;
  const totalSingle = Object.keys(ACHIEVEMENTS).length;

  return (
    <div className="achievement-hall">
      <section className="tier-card" aria-label="齐鲁牌阶">
        <div className="tier-head">
          <div className="tier-title-group">
            <span className="jinshi-seal tier-seal" data-unlocked="true" aria-hidden="true">
              {TIER_SEAL_GLYPHS[tier.level - 1] ?? '印'}
            </span>
            <div>
              <small>第 {tier.level} 阶</small>
              <h3>{tier.title}</h3>
            </div>
          </div>
          <div className="tier-actions">
            <span className="tier-exp">
              历练 <b>{tier.exp}</b>
              {tier.nextAt != null && ` / ${tier.nextAt} → ${tier.nextTitle}`}
            </span>
            <button
              type="button"
              className="equip-btn"
              aria-pressed={honorTitle === tier.title}
              onClick={() => onEquip(honorTitle === tier.title ? null : tier.title)}
            >
              {honorTitle === tier.title ? '卸下佩印' : '佩戴牌阶印'}
            </button>
          </div>
        </div>
        <div className="tier-track" role="progressbar" aria-valuenow={tier.progressPct} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${tier.progressPct}%` }} />
        </div>
        <div className="tier-meta">
          <span>雅号 <b>{honorTitle ?? '未佩戴'}</b></span>
          <span>残局通关 {solvedPuzzles}</span>
        </div>
      </section>

      <section className="ach-section" aria-label="生涯里程碑">
        <h3>
          生涯里程碑 <small>{unlockedMilestones} / {milestones.length}</small>
        </h3>
        <div className="milestone-grid">
          {milestones.map((m) => {
            const equipped = honorTitle === m.title;
            const pct = Math.round((m.current / m.target) * 100);
            return (
              <div key={m.id} className="milestone-card" data-unlocked={m.unlocked}>
                <div className="milestone-top">
                  <span className="jinshi-seal" data-unlocked={m.unlocked} aria-hidden="true">
                    {MILESTONE_SEAL_GLYPHS[m.id] ?? '印'}
                  </span>
                  <strong>{m.title}</strong>
                  <span>
                    {m.current}/{m.target}
                  </span>
                  {m.unlocked && (
                    <button
                      type="button"
                      className="equip-btn"
                      aria-pressed={equipped}
                      onClick={() => onEquip(equipped ? null : m.title)}
                    >
                      {equipped ? '已佩戴' : '佩印'}
                    </button>
                  )}
                </div>
                <small>{m.desc}</small>
                <div className="milestone-bar">
                  <i style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="ach-section" aria-label="单局实战印谱">
        <h3>
          单局实战印谱 <small>{stats.uniqueBadges.size} / {totalSingle}</small>
        </h3>
        {ACHIEVEMENT_GROUPS.map((group) => (
          <div key={group.id} className="ach-group">
            <h4>{group.label}</h4>
            <div className="record-badges">
              {group.keys.map((k: Achievement) => {
                const earned = games.filter((g) => g.badges.includes(k));
                const title = ACHIEVEMENTS[k][0];
                const desc = ACHIEVEMENTS[k][1];
                const equipped = honorTitle === title;
                const unlocked = earned.length > 0;
                return (
                  <div key={k} className="ach-card" data-unlocked={unlocked}>
                    <button
                      type="button"
                      className="ach-main"
                      disabled={!unlocked}
                      onClick={() => open(earned[0]!.matchId)}
                    >
                      <span className="jinshi-seal" data-unlocked={unlocked} aria-hidden="true">
                        {ACHIEVEMENT_SEAL_GLYPHS[k]}
                      </span>
                      <span className="ach-copy">
                        <b>
                          {title}
                          {unlocked ? ' × ' + earned.length : ''}
                        </b>
                        <small>{desc}</small>
                      </span>
                    </button>
                    {unlocked && (
                      <button
                        type="button"
                        className="equip-btn"
                        aria-pressed={equipped}
                        onClick={() => onEquip(equipped ? null : title)}
                      >
                        {equipped ? '已佩戴' : '佩印'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

export default function RecordBook({ open, hidden }: { open: Open; hidden: boolean }) {
  const panel = useRef<HTMLElement>(null);
  const token = useGameStore((s) => s.token);
  const player = useGameStore((s) => s.playerId);
  const [rows, setRows] = useState<PersonalRecord[]>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(0);
  const [rank, setRank] = useState<Rank>();
  const [tab, setTab] = useState<(typeof tabs)[number]>('总览');
  const [shown, setShown] = useState(20);
  const [honorTitle, setHonorTitle] = useState<string | null>(() => readHonorTitle(player));

  useEffect(() => {
    setHonorTitle(readHonorTitle(player));
  }, [player]);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setRows(undefined);
    fetch('/api/replays?records=1', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data: PersonalRecord[] = await r.json();
        if (!controller.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [token, retry]);

  const allGames = rows ?? [];
  const games = selectGames(allGames, filters, limit);
  const solvedPuzzles = readSolvedPuzzles(player).size;
  const saved = player && !hidden && tab==='本机练习' ? practiceGroups(practices(player)) : [];
  const active = Object.values(filters).filter(Boolean).length;
  const list = rank ? games.filter((g) => g.rank === rank) : games;

  function switchTab(next: typeof tab, filterRank?: Rank) {
    if (panel.current) panel.current.scrollTop = 0;
    setTab(next);
    setShown(20);
    setRank(filterRank);
  }

  function equipHonor(next: string | null) {
    writeHonorTitle(player, next);
    setHonorTitle(next);
  }

  return (
    <section ref={panel} hidden={hidden} className="record-book">
      <div className="career-tools">
        <nav className="career-tabs" aria-label="生涯栏目">
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => switchTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        {(tab === '总览' || tab === '对局') && !!rows?.length && (
          <div className="career-range">
            {[0, 20, 50].map((n) => (
              <button
                key={n}
                aria-pressed={limit === n}
                onClick={() => {
                  setLimit(n);
                  switchTab(tab);
                }}
              >
                {n ? '近 ' + n + ' 局' : '全部'}
              </button>
            ))}
            <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              <SlidersHorizontal size={14} />
              筛选{active ? ' · ' + active : ''}
            </button>
          </div>
        )}
      </div>
      {tab === '本机练习' ? (
        <>
          {!saved.length && <p>在已完局的新牌谱中选择「换一手」开始练习。</p>}
          {saved.map(({row:r,count}) => (
            <button className="record-row trial-row" key={r.id} onClick={() => open(r.matchId,r.saved)}>
              <b data-won={r.won}>{r.won ? '胜' : '负'}</b>
              <span>
                <strong>{typeof r.label==='string' ? r.label : r.saved ? '重打对照' : '原局'}</strong>
                <small>第 {r.step} 步 · 净贡 {signed(r.net)}{count>1 && ' · '+count+' 次'}</small>
              </span>
              <span className="trial-link">
                {r.saved?'看对照':'看原局'}
                <small>{new Date(r.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</small>
              </span>
              <ChevronRight size={15} aria-hidden="true"/>
            </button>
          ))}
        </>
      ) : failed ? (
        <button onClick={() => setRetry(retry + 1)}>加载失败，点击重试</button>
      ) : !rows ? (
        <p>正在读取战绩…</p>
      ) : (
        <>
          {expanded && (tab === '总览' || tab === '对局') && (
            <div className="record-filters">
              {options.map(([k, label]) => (
                <select
                  key={k}
                  aria-label={k}
                  value={filters[k] || ''}
                  onChange={(e) => {
                    setFilters({ ...filters, [k]: e.target.value });
                    switchTab(tab);
                  }}
                >
                  <option value="">全部{k}</option>
                  {[...new Set(rows.map((r) => label(r) || '未记录'))].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              ))}
              <button
                onClick={() => {
                  setFilters({});
                  switchTab(tab);
                }}
              >
                重置
              </button>
            </div>
          )}
          {tab === '成就' ? (
            <AchievementHall
              games={allGames}
              solvedPuzzles={solvedPuzzles}
              honorTitle={honorTitle}
              onEquip={equipHonor}
              open={open}
            />
          ) : !games.length ? (
            <p className="career-empty">
              {rows.length ? '没有符合筛选条件的对局。' : '打完第一局，就能在这里看到生涯战绩。'}
            </p>
          ) : tab === '总览' ? (
            <Overview
              games={games}
              allGames={allGames}
              solvedPuzzles={solvedPuzzles}
              honorTitle={honorTitle}
              open={open}
              byRank={(n) => switchTab('对局', n)}
            />
          ) : (
            <>
              <h3>
                {rank ? RANK_LABELS[rank] : '对局'} · {list.length} 局
                {rank && <button onClick={() => switchTab(tab)}>清除名次</button>}
              </h3>
              {list.slice(0, shown).map((r) => (
                <button className="record-row" key={r.matchId} onClick={() => open(r.matchId)}>
                  <b>
                    {won(r) ? '胜' : '负'} · {RANK_LABELS[r.rank]}
                  </b>
                  {r.room} · 第 {r.round} 局
                  <small>{new Date(r.createdAt).toLocaleString('zh-CN')}</small>
                </button>
              ))}
              {list.length > shown && <button onClick={() => setShown(shown + 20)}>查看更多</button>}
            </>
          )}
        </>
      )}
    </section>
  );
}
