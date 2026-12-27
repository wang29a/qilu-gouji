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

// Each row faces its opposite, each column forms one alliance.
const sides = [[0, 2, 4], [3, 5, 1]] as const;
type Seat = typeof sides[number][number];

export function SeatPairs({ render }: { render: (seat: Seat) => React.ReactNode }) {
  return <div className="join-seats">{sides.map((seats, team) => <div key={team}>
    <strong>{team ? '乙联邦' : '甲联邦'}</strong>
    {seats.map(seat => <div className="seat-choice" key={seat}>{render(seat)}</div>)}
  </div>)}</div>;
}

export function JoinByCode({ invite, onChange }: {
  invite?: string;
  onChange: (value?: string) => void;
}) {
  const { connected, enteringRoom } = useGameStore();
  useEffect(() => {
    function fromLink() {
      if (location.hash.startsWith('#room=')) onChange(location.hash);
    }
    fromLink();
    window.addEventListener('hashchange', fromLink);
    return () => window.removeEventListener('hashchange', fromLink);
  }, [onChange]);
  function close() {
    if (location.hash.startsWith('#room=')) history.replaceState(history.state, '', location.pathname + location.search);
    onChange();
  }
  return <>
    <button className="secondary" disabled={!connected || enteringRoom} onClick={() => onChange('')}>
      <DoorOpen size={16}/>房号加入
    </button>
    {invite !== undefined && <JoinPanel key={invite} initial={invite} close={close}/>}
  </>;
}

function JoinPanel({ initial, close }: { initial: string; close: () => void }) {
  const { connected, preview, inspectRoom, joinRoom, enteringRoom, errorMsg } = useGameStore();
  const [text, setText] = useState(() => code(initial).slice(2) || initial);
  const id = code(text);
  const [requested, setRequested] = useState('');
  const result = requested === id && preview?.roomId === id ? preview.preview : undefined;
  useEffect(() => {
    if (!connected || !id) {
      setRequested('');
      return;
    }
    inspectRoom(id);
    setRequested(id);
    return () => inspectRoom(null);
  }, [connected, id, inspectRoom]);

  return <Dialog label="房号加入" onClose={close}>
    <section className="join-panel p-5">
      <header><h2>加入牌桌</h2><button aria-label="关闭邀请" onClick={close}><X size={20}/></button></header>
      <form onSubmit={e => { e.preventDefault(); if (id && connected && !enteringRoom) inspectRoom(id); }}>
        <input aria-label="房号或邀请链接" placeholder="房号或邀请链接" value={text} disabled={enteringRoom}
          onChange={e => setText(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false}/>
        <button className="secondary" disabled={!id || !connected || enteringRoom}>{result === undefined ? '查看' : '刷新'}</button>
      </form>
      {!connected ? <p role="status">连接恢复后自动更新座位</p> : !id ?
        <small>{text ? '请输入完整房号或邀请链接' : '公开桌 6 位，私人桌 16 位，也可直接粘贴邀请链接'}</small>
        : result === null ? <p role="status">房间不存在或已开局</p>
        : !result ? <p role="status">正在查看座位…</p> : <>
          <h3>{result.name} · {result.privateRoom ? '私人桌' : '公开桌'}</h3>
          <p>{result.rules.name} · {SERIES_NAMES[result.seriesMode]}</p>
          <small>{deckLabel(result.rules)} · {BOT_LEVEL_NAMES[result.botLevel]} AI · {result.botTurnSeconds} 秒</small>
          <details key={id}><summary>本桌规则</summary><RoomOptions rules={result.rules} compact/></details>
          <p className="seat-guide" role="status">{enteringRoom ? '正在入座…' : result.available.length
            ? '同列是队友，左右相对是对头' : '座位已满，空位会自动更新'}</p>
          <SeatPairs render={seat => result.available.includes(seat)
            ? <button type="button" className="secondary" disabled={enteringRoom} onClick={() => joinRoom(id, seat)}>坐 {seat+1} 号位</button>
            : <span data-host={seat === result.hostSeat}>{seat+1} 号 · {seat === result.hostSeat ? '房主' :
              result.botSeats?.includes(seat) ? 'AI' : '已入座'}</span>}/>
        </>}
      {requested === id && id && errorMsg && <p role="alert">{errorMsg}</p>}
    </section>
  </Dialog>;
}
