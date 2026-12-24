import { BOT_LEVEL_NAMES, type ReplayEntry, type ReplayView } from '@gouji/shared';
import { ChevronRight, History, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Dialog } from '../Dialog.js';
import { ReplayBoard } from './ReplayBoard.js';
import './replay.css';

export function ReplayDialog({ matchId, close }: { matchId?: string; close: () => void }) {
  const token = useGameStore(s => s.token);
  const [selected, setSelected] = useState(matchId);
  const [data, setData] = useState<ReplayEntry[] | ReplayView>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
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
  }, [selected, retry, token]);
  const back = selected && !matchId ? () => setSelected(undefined) : undefined;

  return <Dialog label="对局复盘" onClose={close}>
    <div className="review-shell">
      <header><History size={20}/><h2>对局复盘</h2>
        {back && <button type="button" onClick={back}>全部对局</button>}
        <button type="button" aria-label="关闭复盘" onClick={close}><X size={20}/></button>
      </header>
      {error ? <p>{error} <button onClick={() => setRetry(retry+1)}>重试</button></p>
        : !data ? <p>正在读取牌局…</p>
        : Array.isArray(data) ? <div className="review-games">
          {!data.length && <p>暂无复盘</p>}
          {data.map(g => <button key={g.matchId} onClick={() => setSelected(g.matchId)}>
            <b data-win={g.winner === g.viewer % 2}>{g.winner == null ? '未完' : g.winner === g.viewer % 2 ? '胜' : '负'}</b>
            <span><strong>{g.room} · 第 {g.round} 局</strong>
              <small>{new Date(g.createdAt).toLocaleString('zh-CN', {hour12:false})} · {g.level && BOT_LEVEL_NAMES[g.level] + ' AI · '}{g.count} 步</small></span>
            <ChevronRight size={18}/>
          </button>)}
        </div> : <ReplayBoard game={data}/>}
    </div>
  </Dialog>;
}
