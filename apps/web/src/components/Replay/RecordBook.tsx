import { ACHIEVEMENTS, RANK_LABELS, type Achievement, type PersonalRecord } from '@gouji/shared';
import { Award, ChevronRight, LockKeyhole, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { practices } from './practice.js';
import { careerStats, options, ranks, rate, reasons, selectGames, signed, won } from './career.js';
import './career.css';

type Open = (id: string) => void;
type Rank = PersonalRecord['rank'];
const tabs = ['总览', '成就', '对局', '本机练习'] as const;

function Overview({games, open, byRank}: {games: PersonalRecord[]; open: Open; byRank: (rank: Rank) => void}) {
  const avatar = useGameStore(s => s.avatar);
  const nickname = useGameStore(s => s.nickname);
  const s = careerStats(games);
  const recent = games.slice(0,10).reverse();
  return <>
    <section className="career-banner">
      <div className="career-player">
        <Avatar id={avatar}/>
        <div><b>{nickname}</b><span>{s.count} 局 · {s.wins} 胜 {s.count-s.wins} 负</span></div>
      </div>
      <div className="career-rate"><b>{rate(s.wins,s.count)}</b><span>联邦胜率</span></div>
      <dl>{Object.entries({
        平均名次:s.mean, 个人积分:signed(s.score),
        近期战绩:(s.streak === 1 ? '上局' : s.streak + ' 连') + (won(games[0])?'胜':'负'), 最长连胜:s.best + ' 局',
      }).map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
    </section>
    <section className="career-form">
      <h3>近 {recent.length} 局 <small>左旧右新 · 点按复盘</small></h3>
      <div>{recent.map(g=><button key={g.matchId} onClick={()=>open(g.matchId)} data-win={won(g)}
        aria-label={g.room+' 第'+g.round+'局 '+(won(g)?'胜':'负')+' '+RANK_LABELS[g.rank]}>
        {won(g)?'胜':'负'}<span>{RANK_LABELS[g.rank]}</span>
      </button>)}</div>
    </section>
    <div className="career-columns">
      <section className="career-distribution">
        <h3>名次分布 <small>头科率 {rate(s.places[0],s.count)}</small></h3>
        <div className="career-places">{ranks.map(rank=>{
          const n = s.places[rank-1];
          return <button key={rank} onClick={()=>byRank(rank)} disabled={!n} data-rank={rank}>
            <span>{RANK_LABELS[rank]}</span>
            <span className="place-track"><i style={{'--share':100*n/s.count+'%'} as CSSProperties}/></span>
            <b>{n} 局</b><small>{rate(n,s.count)}</small><ChevronRight size={13}/>
          </button>;
        })}</div>
      </section>
      <section>
        <h3>点烧闷落 <small>联邦净贡 {signed(s.teamNet)} 张</small></h3>
        <dl className="career-skills">
          <div><dt>开点率 <b>{rate(s.opened,s.eligible)}</b></dt><dd>开点 {s.opened} 局 · 弃点 {s.forfeited} 局</dd></div>
          <div><dt>烧成率 <b>{rate(s.successes,s.burns)}</b></dt><dd>发起 {s.burns} 次 · 烧成 {s.successes} 次 · 烧漏 {s.failed} 次</dd></div>
          <div><dt>被闷率 <b>{rate(s.trapped,s.exposed)}</b></dt><dd>抓闷 {s.traps} 次 · 被闷 {s.trapped} 局</dd></div>
          <div><dt>大落率 <b>{rate(s.places[5],s.count)}</b></dt><dd>二落 {s.places[4]} 局 · 大落 {s.places[5]} 局</dd></div>
        </dl>
      </section>
      <section className="career-ledger">
    <h3>个人贡牌 <small>净贡 {signed(s.net)} 张</small></h3>
    <table className="career-dues">
      <thead><tr><th>类别</th><th>应收</th><th>应交</th><th>净贡</th></tr></thead>
      <tbody>{s.dues.map(({reason,received,paid})=><tr key={reason}>
        <th scope="row">{reasons[reason]}</th><td>{received}</td><td>{paid}</td><td>{signed(received-paid)}</td>
      </tr>)}</tbody>
    </table>
      </section>
    </div>
    <details className="career-help"><summary>统计说明</summary>
      <p>仅统计当前访客已结算的完整牌谱，按开局时间排序。胜负看联邦，积分和名次看个人。默认含托管，练习不计入。</p>
      <p>开点率和被闷率排除已知关闭该规则的对局。烧成率按实际发起次数计算，解烧和反烧中断不算烧漏。缺少规则设置的旧牌谱沿用结算记录。</p>
      <p>贡牌按结算应收减应交计算，未扣抗贡和无牌可交。联邦净贡只计跨联邦的贡牌。</p>
    </details>
  </>;
}

export default function RecordBook({ open, hidden }: { open: Open; hidden: boolean }) {
  const panel = useRef<HTMLElement>(null);
  const token = useGameStore(s => s.token);
  const player = useGameStore(s => s.playerId);
  const [rows, setRows] = useState<PersonalRecord[]>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [filters, setFilters] = useState<Record<string,string>>({});
  const [expanded, setExpanded] = useState(false);
  const [limit,setLimit] = useState(0);
  const [rank,setRank] = useState<Rank>();
  const [tab,setTab] = useState<typeof tabs[number]>('总览');
  const [shown,setShown] = useState(20);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setRows(undefined);
    fetch('/api/replays?records=1', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: controller.signal })
      .then(async r => {
        if (!r.ok) throw Error();
        const data: PersonalRecord[] = await r.json();
        if (!controller.signal.aborted) setRows(data);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [token, retry]);
  const games = selectGames(rows ?? [],filters,limit);
  const saved = player ? practices(player) : [];
  const active = Object.values(filters).filter(Boolean).length;
  const list = rank ? games.filter(g=>g.rank===rank) : games;
  function switchTab(next: typeof tab, filterRank?: Rank) {
    if (panel.current) panel.current.scrollTop = 0;
    setTab(next);
    setShown(20);
    setRank(filterRank);
  }
  return <section ref={panel} hidden={hidden} className="record-book">
    <div className="career-tools">
    <nav className="career-tabs" aria-label="生涯栏目">
      {tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>switchTab(t)}>{t}</button>)}
    </nav>
    {tab !== '本机练习' && !!rows?.length &&
        <div className="career-range">
          {[0,20,50].map(n=><button key={n} aria-pressed={limit===n} onClick={()=>{setLimit(n);switchTab(tab);}}>
            {n ? '近 '+n+' 局' : '全部'}
          </button>)}
          <button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SlidersHorizontal size={14}/>筛选{active ? ' · '+active : ''}</button>
        </div>
    }
    </div>
    {tab === '本机练习' ? <>
      <small>仅保留最近 50 次重打结果，点击查看原局。</small>
      {!saved.length && <p>在已完局的新牌谱中选择「换一手」开始练习。</p>}
      {saved.map(r => <button className="record-row" key={r.id} onClick={() => open(r.matchId)}>
        <b>{r.won ? '胜' : '负'} · 净贡 {r.net}</b> 第 {r.step} 步重打 <small>{new Date(r.at).toLocaleString('zh-CN')}</small>
      </button>)}
    </> : failed ? <button onClick={() => setRetry(retry+1)}>加载失败，点击重试</button>
      : !rows ? <p>正在读取战绩…</p> : <>
        {expanded && <div className="record-filters">{options.map(([k,label]) =>
          <select key={k} aria-label={k} value={filters[k] || ''} onChange={e => {
            setFilters({...filters,[k]:e.target.value}); switchTab(tab);
          }}>
            <option value="">全部{k}</option>
            {[...new Set(rows.map(r => label(r) || '未记录'))].map(v => <option key={v}>{v}</option>)}
          </select>)}
          <button onClick={()=>{setFilters({});switchTab(tab);}}>重置</button>
        </div>}
        {!games.length && <p className="career-empty">{rows.length ? '没有符合筛选条件的对局。' : '打完第一局，就能在这里看到生涯战绩。'}</p>}
        {tab==='总览' && !!games.length && <Overview games={games} open={open} byRank={n=>switchTab('对局',n)}/>}
        {tab==='成就' && <div className="record-badges">{(Object.keys(ACHIEVEMENTS) as Achievement[]).map(k => {
          const earned = games.filter(g => g.badges.includes(k));
          const Icon = earned.length ? Award : LockKeyhole;
          return <button key={k} disabled={!earned.length} onClick={() => open(earned[0].matchId)}>
            <Icon size={20} /><span>{ACHIEVEMENTS[k][0]}{earned.length ? ' × '+earned.length : ''}<small>{ACHIEVEMENTS[k][1]}</small></span>
          </button>;
        })}</div>}
        {tab==='对局' && <>
          <h3>{rank ? RANK_LABELS[rank] : '对局'} · {list.length} 局
            {rank && <button onClick={()=>switchTab(tab)}>清除名次</button>}
          </h3>
          {list.slice(0,shown).map(r => <button className="record-row" key={r.matchId} onClick={() => open(r.matchId)}>
            <b>{won(r) ? '胜' : '负'} · {RANK_LABELS[r.rank]}</b>{r.room} · 第 {r.round} 局
            <small>{new Date(r.createdAt).toLocaleString('zh-CN')}</small>
          </button>)}
          {list.length>shown && <button onClick={()=>setShown(shown+20)}>查看更多</button>}
        </>}
      </>}
  </section>;
}
