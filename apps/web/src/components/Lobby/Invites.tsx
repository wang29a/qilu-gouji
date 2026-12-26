import { BOT_LEVEL_NAMES, SERIES_NAMES, deckLabel, type RoomSnapshot } from '@gouji/shared';
import { Copy, DoorOpen, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { RoomOptions } from '../Rules/RulesPage.js';
import { Dialog } from '../Dialog.js';
import './social.css';

function code(text: string) {
  const raw = text.trim().toLowerCase().split('#room=').at(-1)!;
  if (/^(p_[a-f0-9]{16}|r_[a-f0-9]{6})$/.test(raw)) return raw;
  if (/^[a-f0-9]{6}$/.test(raw)) return 'r_' + raw;
  return /^[a-f0-9]{16}$/.test(raw) ? 'p_' + raw : '';
}

export function InviteLink({ room }: { room: RoomSnapshot }) {
  const [status, setStatus] = useState('');
  const resetTimer = useRef<number | undefined>(undefined);
  const link = location.origin + '/#room=' + room.roomId;
  useEffect(() => {
    setStatus('');
    return () => window.clearTimeout(resetTimer.current);
  }, [room.roomId]);
  async function copy() {
    window.clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(link);
      setStatus('已复制');
      resetTimer.current = window.setTimeout(() => setStatus(''), 2000);
    } catch { setStatus('手动复制'); }
  }
  return <div className="invite-tools">
    <span>{room.privateRoom ? '私人桌' : '公开桌'} · 房号 <b>{room.roomId.slice(2)}</b></span>
    <button className="secondary" onClick={copy}><Copy size={15}/>{status || '复制邀请链接'}</button>
    {status === '手动复制' && <input readOnly aria-label="邀请链接" onFocus={e => e.target.select()} value={link}/>}
  </div>;
}

export function JoinByCode() {
  const { connected, preview, inspectRoom, joinRoom, errorMsg } = useGameStore();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const id = code(text);
  const result = preview?.roomId === id ? preview.preview : undefined;
  useEffect(() => {
    function fromLink() {
      if (!location.hash.startsWith('#room=')) return;
      const room = code(location.hash);
      setOpen(true);
      setText(room ? room.slice(2) : location.hash);
      if (room && connected) inspectRoom(room);
    }
    fromLink();
    window.addEventListener('hashchange', fromLink);
    return () => window.removeEventListener('hashchange', fromLink);
  }, [connected, inspectRoom]);
  function close() {
    if (location.hash.startsWith('#room=')) history.replaceState(history.state, '', location.pathname);
    setOpen(false);
  }
  return <>
    <button className="secondary" onClick={() => {setOpen(true);setText('');}}><DoorOpen size={16}/>房号加入</button>
    {open && <Dialog label="房号加入" onClose={close}>
      <section className="join-panel p-5">
        <header><h2>加入牌桌</h2><button aria-label="关闭邀请" onClick={close}><X size={20}/></button></header>
        <form onSubmit={e => {e.preventDefault(); if (id) inspectRoom(id);}}>
          <input aria-label="房号或邀请链接" placeholder="房号或邀请链接" value={text}
            onChange={e=>setText(e.target.value)} autoCapitalize="none"/>
          <button className="secondary" disabled={!id || !connected}>查看</button>
        </form>
        {text && !id && <small>请输入完整房号或邀请链接</small>}
        {result === null && <p>房间不存在或已开局</p>}
        {result && <>
          <h3>{result.name} · {result.privateRoom ? '私人桌' : '公开桌'}</h3>
          <p>{result.rules.name} · {SERIES_NAMES[result.seriesMode]}</p>
          <small>{deckLabel(result.rules)} · {BOT_LEVEL_NAMES[result.botLevel]} AI · {result.botTurnSeconds} 秒</small>
          <details><summary>本桌规则</summary><RoomOptions rules={result.rules} compact/></details>
          <div className="join-seats">{[0,1].map(team=><div key={team}>
            <strong>{team ? '乙联邦' : '甲联邦'}</strong>
            {result.available.filter(s => s%2===team).map(seat=>
              <button key={seat} className="secondary" disabled={!connected} onClick={()=>joinRoom(id,seat)}>坐 {seat+1} 号位</button>)}
            {!result.available.some(s => s%2===team) && <small>已满</small>}
          </div>)}</div>
        </>}
        {errorMsg && <p role="alert">{errorMsg}</p>}
      </section>
    </Dialog>}
  </>;
}
