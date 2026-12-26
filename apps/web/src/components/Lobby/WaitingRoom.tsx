import { BOT_LEVEL_NAMES, SERIES_NAMES, type RoomSnapshot } from '@gouji/shared';
import { Bot, CheckCircle2, LogOut, Plus } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { BotMark } from '../BotMark.js';
import { relation } from '../Replay/review.js';
import { TableSurface } from '../Table/TableSurface.js';
import { ReadyDial } from './ReadyDial.js';
import { InviteLink } from './Invites.js';

export function WaitingRoom({ room }: { room: RoomSnapshot }) {
  const { playerId, connected, leaveRoom, swapSeat, answerSwap, fillBots, setReady } = useGameStore();
  const me = room.seats.find(s => playerId && s.playerId === playerId);
  const swap = room.swap;
  const involved = swap && me && (swap.from === me.seat || swap.to === me.seat);
  const empty = room.seats.filter(s => !s.playerId).length;
  const offline = room.seats.filter(s => s.playerId && !s.connected).length;
  const unready = room.seats.filter(s => s.playerId && s.connected && !s.ready).length;
  const ready = room.seats.filter(s => s.ready && s.playerId).length;
  const host = room.hostId === playerId;
  const dialNote = empty > 0
    ? `还差 ${empty} 人`
    : offline > 0
      ? `掉线留座 ${offline}`
      : unready > 0
        ? `还差 ${unready} 人准备`
        : '全员已准备';
  const waitParts = [
    empty > 0 && `空位 ${empty}`,
    offline > 0 && `掉线留座 ${offline}`,
    unready > 0 && `还差 ${unready} 人准备`,
  ].filter(Boolean);

  return (
    <main className="waiting-room">
      <div className="wait-heading">
        <div className="min-w-0">
          <h1 className="truncate" title={room.name}>{room.name}</h1>
          <p>{room.rules.name} · {room.rules.deckCount} 副 · {SERIES_NAMES[room.seriesMode ?? 'free']}
            <span> · {BOT_LEVEL_NAMES[room.botLevel]} AI · {room.botTurnSeconds} 秒</span></p>
        </div>
        <button type="button" onClick={leaveRoom} className="secondary shrink-0">
          <LogOut size={16} />离开
        </button>
      </div>
      <div className="wait-invite"><InviteLink room={room} /></div>
      {me && <section className="seating-plan" aria-label="相对座次">
        <TableSurface />
        <div className="ready-meter" role="status" aria-atomic="true">
          <ReadyDial seats={room.seats} viewer={me.seat} />
          <strong>{ready} <small>/ 6</small></strong>
          <span>已准备</span>
          <span>{dialNote}</span>
        </div>
        {room.seats.map(s => {
          const mine = s.seat === me.seat;
          const direct = !s.playerId || s.isBot;
          const canSwap = connected && !mine && (direct || (s.connected && !swap));
          const position = (s.seat - me.seat + 6) % 6;
          const team = s.team === 0 ? '甲' : '乙';
          const side = mine ? '自己' : relation(s.seat, me.seat);
          const action = direct ? '换座' : '申请换座';
          const pending = swap && (s.seat === swap.from || s.seat === swap.to);
          const state = !s.playerId ? '空位' : !s.connected ? '掉线留座' : s.ready ? '已准备' : '未准备';
          const label = [
            s.seat + 1 + ' 号座', team + '联邦', side === '联邦' ? '队友' : side, s.nickname,
            s.playerId === room.hostId && '房主', s.isBot && 'AI', state, canSwap && action,
          ].filter(Boolean).join(' ');
          return <button key={s.seat} type="button" className="waiting-seat" disabled={!canSwap}
            data-pos={position} data-ally={s.team === me.team} data-vacant={!s.playerId}
            aria-label={label} title={label} onClick={() => swapSeat(s.seat)}>
            <span className="seat-side">{team} · {side}</span>
            <span className="seat-member">
              {s.playerId ? <span className="seat-portrait">
                <Avatar id={s.avatar ?? s.seat} />
                <span className="seat-number">{s.seat + 1}</span>
              </span> : <span className="vacant-mark"><Plus size={17}/></span>}
              <span className="identity-lines">
                <strong>{s.nickname || (s.seat + 1) + ' 号空位'}</strong>
                <span data-ready={s.ready}>
                  {s.isBot && <><BotMark player={s}/>AI</>}
                  {s.playerId === room.hostId && '房主 '}
                  {s.ready && <CheckCircle2 size={13}/>}
                  {s.playerId ? state : connected ? '点击换座' : '空位'}
                </span>
              </span>
            </span>
            {s.playerId && !mine && s.connected && (canSwap || pending) && <span className="seat-intent">
              {pending ? '换座中' : action}
            </span>}
          </button>;
        })}
      </section>}
      <div className="wait-footer">
        {swap && involved && <div className="invite-tools" role="status">
          {swap.to === me?.seat ? <>
            <span>{room.seats[swap.from].nickname} 想和你换座</span>
            <button className="gold" onClick={() => answerSwap(swap.id,true)}>同意换座</button>
            <button className="secondary" onClick={() => answerSwap(swap.id,false)}>拒绝</button>
          </> : <>
            <span>等待 {room.seats[swap.to].nickname} 同意换座</span>
            <button className="secondary" onClick={() => answerSwap(swap.id,false)}>撤回</button>
          </>}
        </div>}
        <div className="wait-actions">
          {empty > 0 && host && (
            <button type="button" onClick={fillBots} disabled={!connected} className="secondary">
              <Bot size={17} />AI 补位 ({empty})
            </button>
          )}
          {me && (
            <button type="button" disabled={!connected || (!!involved && !me.ready)} onClick={() => setReady(!me.ready)} className={me.ready ? 'secondary' : 'gold'}>
              {me.ready ? '取消准备' : '准备开局'}
            </button>
          )}
        </div>
        <p>
          {me && <>我在{me.team === 0 ? '甲' : '乙'}联邦 · </>}
          {waitParts.length ? waitParts.join(' · ') : '全员已准备'} · 全员准备后自动开局
        </p>
      </div>
    </main>
  );
}
