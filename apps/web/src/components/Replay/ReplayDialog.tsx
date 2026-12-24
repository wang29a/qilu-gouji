import { BOT_LEVEL_NAMES, type ReplayEntry, type ReplayView } from '@gouji/shared';
import { ChartNoAxesColumn, ChevronRight, History, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Dialog } from '../Dialog.js';

import './replay.css';

const ReplayBoard = lazy(async () => ({ default: (await import('./ReplayBoard.js')).ReplayBoard }));
const RecordBook = lazy(() => import('./RecordBook.js'));

export function ReplayDialog({ matchId, initial, loaded, career = false, close }: { initial?: number; loaded?: ReplayView; matchId?: string; career?: boolean; close: () => void }) {
  const token = useGameStore(s => s.token);
  const [blind, setBlind] = useState(false);
  const [stats, setStats] = useState(career);
  const [selected, setSelected] = useState(matchId);
  const [data, setData] = useState<ReplayEntry[] | ReplayView | undefined>(loaded);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (loaded || (stats && !selected)) return;
    const controller = new AbortController();
    setError('');
    setData(undefined);
    fetch('/api/replays' + (selected ? '?matchId=' + encodeURIComponent(selected) : ''), {
      headers: { Authorization: 'Bearer ' + token }, signal: controller.signal, cache: 'no-store',
    }).then(async response => {
      if (!response.ok) throw new Error(response.status === 404 ? '没有这局的记录' : '复盘加载失败');
      return response.json();
    }).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [selected, stats, retry, token, loaded]);
  const book = stats && !selected;
  const back = selected && !matchId ? () => { setSelected(undefined); setBlind(false); } : undefined;

  return <Dialog label={book ? '生涯统计' : '对局复盘'} onClose={close}>
    <div className="review-shell">
      <header>{book ? <ChartNoAxesColumn size={20}/> : <History size={20}/>}<h2>{book ? '生涯统计' : '对局复盘'}</h2>
        {!selected && <button className="primary" onClick={() => setStats(!stats)}>{book ? '全部复盘' : '生涯统计'}</button>}
        {back && <button type="button" onClick={back}>{stats ? '返回生涯' : '全部对局'}</button>}
        <button type="button" aria-label={book ? '关闭生涯统计' : '关闭复盘'} onClick={close}><X size={20}/></button>
      </header>
      {stats && <Suspense fallback={<p>正在读取战绩…</p>}><RecordBook hidden={!book} open={setSelected} /></Suspense>}
      {book ? null : error ? <p>{error} <button onClick={() => setRetry(retry+1)}>重试</button></p>
        : !data ? <p>正在读取牌局…</p>
        : Array.isArray(data) ? <div className="review-games">
          {!data.length && <p>暂无复盘</p>}
          {data.map(g => <div className="review-entry" key={g.matchId}><button onClick={() => setSelected(g.matchId)}>
            <b data-win={g.winner === g.viewer % 2}>{g.winner == null ? '未完' : g.winner === g.viewer % 2 ? '胜' : '负'}</b>
            <span><strong>{g.room} · 第 {g.round} 局</strong>
              <small>{new Date(g.createdAt).toLocaleString('zh-CN', {hour12:false})} · {g.level && BOT_LEVEL_NAMES[g.level] + ' AI · '}{g.count} 步</small></span>
            <ChevronRight size={18}/>
          </button>
          {g.mode && g.winner != null && <button className="primary" onClick={() => {
            setBlind(true); setSelected(g.matchId);
          }}>盲打</button>}
          </div>)}
        </div> : <Suspense fallback={<p>正在还原牌局…</p>}><ReplayBoard game={data} blind={blind} initial={initial}/></Suspense>}
    </div>
  </Dialog>;
}
