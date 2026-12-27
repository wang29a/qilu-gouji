import { BOT_LEVEL_NAMES, SERIES_NAMES, type RoomSnapshot } from '@gouji/shared';
import { Bot, CheckCircle2, LogOut, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { BotMark } from '../BotMark.js';
import { relation } from '../Replay/review.js';
import { TableSurface } from '../Table/TableSurface.js';
import { ReadyDial } from './ReadyDial.js';
import { Dialog } from '../Dialog.js';
import { InviteLink, SeatPairs } from './Invites.js';

function Countdown({ until }: { until: number }) {
  const remaining = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    setSeconds(remaining());
    const timer = window.setInterval(() => {
      const left = remaining();
      setSeconds(left);
      if (!left) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return <time className="seat-seconds">{seconds} 秒</time>;
}

function ReleaseSeats({ room, close }: { room: RoomSnapshot; close: () => void }) {
  const { releaseBot, connected, errorMsg } = useGameStore();
  return <Dialog label="给牌友腾座" onClose={close}>
    <section className="join-panel p-5">
      <header><h2>给牌友腾座</h2><button aria-label="关闭腾座" onClick={close}><X size={20}/></button></header>
      <p className="seat-guide">只腾出选中的 AI 座位，其他人无需重新准备。{!room.privateRoom && '公开桌的空位对所有人开放。'}</p>
      <SeatPairs render={seat => {
        const s = room.seats[seat];
        const botId = s.isBot && s.playerId;
        return botId ? <button type="button" className="secondary" disabled={!connected}
          onClick={() => releaseBot(seat, botId)}>腾出 {seat + 1} 号位</button> :
          <span data-host={s.playerId === room.hostId}>{seat + 1} 号 · {s.playerId === room.hostId ? '房主' : s.playerId ? '牌友' : '空位'}</span>;
      }}/>
      {errorMsg && <p role="alert">{errorMsg}</p>}
      <button type="button" className="gold mt-4 w-full" onClick={close}>返回候场</button>
    </section>
  </Dialog>;
}

export function WaitingRoom({ room }: { room: RoomSnapshot }) {
  const { playerId, connected, leaveRoom, swapSeat, answerSwap, fillBots, setReady } = useGameStore();
  const [releasing, setReleasing] = useState(false);
  const me = room.seats.find(s => playerId && s.playerId === playerId);
  const swap = room.swap;
  const involved = swap && me && (swap.from === me.seat || swap.to === me.seat);
  const empty = room.seats.filter(s => !s.playerId).length;
  const offline = room.seats.filter(s => s.playerId && !s.connected).length;
  const waiting = room.seats.filter(s => s.playerId && s.connected && !s.ready);
  const unready = waiting.length;
  const ready = room.seats.filter(s => s.ready && s.playerId).length;
  const host = room.hostId === playerId;
  const canManageSeats = host && !involved;
  const hasBots = room.seats.some(s => s.isBot);
  const partner = swap && involved ? room.seats[swap.from === me.seat ? swap.to : swap.from] : null;
  const dialNote = empty > 0
    ? `还差 ${empty} 人`
    : offline > 0
      ? `掉线留座 ${offline}`
      : unready > 0
        ? `还差 ${unready} 人准备`
        : '全员已准备';
  function guidance() {
    if (!connected) return '正在重连，座次恢复后可继续操作';
    if (partner) return '换座后双方需重新准备';
    if (offline) return `掉线留座 ${offline} · ${unready ? '还差 ' + unready + ' 人准备' : '到时未回自动腾位'}`;
    if (empty && !unready) return host ? 'AI 补齐后立即开局' : '等待牌友入座或房主补位';
    if (empty && !me?.ready) return '可先准备，再等牌友';
    if (swap) return `${swap.from + 1} 号和 ${swap.to + 1} 号正在协商换座`;
    if (empty) return `还差 ${unready} 人准备`;
    if (!unready) return '全员已准备，正在开局';
    if (unready === 1) return me?.ready ? `等待 ${waiting[0]!.seat + 1} 号位准备` : '等你准备，确认后立即开局';
    return '全员准备后自动开局';
  }

  return (
    <main className="waiting-room">
      {canManageSeats && releasing && <ReleaseSeats room={room} close={() => setReleasing(false)}/>}
      <div className="wait-heading">
        <div className="min-w-0">
          <h1 className="truncate" title={room.name}>{room.name}</h1>
          <p>{room.rules.name} · {room.rules.deckCount} 副 · {SERIES_NAMES[room.seriesMode ?? 'free']}
            <span> · {BOT_LEVEL_NAMES[room.botLevel]} AI · {room.botTurnSeconds} 秒</span></p>
        </div>
        <button type="button" onClick={leaveRoom} disabled={!connected} className="secondary shrink-0">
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
          const canSwap = connected && !mine && !involved && (direct || (s.connected && !swap));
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
            data-pos={position} data-ally={s.team === me.team} data-vacant={!s.playerId} data-pending={pending}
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
                  {s.reservedUntilMs && !s.connected
                    ? <>留座 <Countdown until={s.reservedUntilMs}/></>
                    : s.playerId ? state : canSwap ? '点击换座' : '空位'}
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
        {swap && partner && <div className="invite-tools">
          <span className="swap-details" role="status">
            <span>{swap.to === me?.seat ? `${partner.nickname} 想和你换座` : `等待 ${partner.nickname} 同意换座`}</span>
            <b>换至 {partner.seat + 1} 号位 · {partner.team ? '乙' : '甲'}联邦</b>
          </span>
          {swap.expiresAtMs && <Countdown until={swap.expiresAtMs}/>}
          {swap.to === me?.seat && <button className="gold" disabled={!connected} onClick={() => answerSwap(swap.id,true)}>同意换座</button>}
          <button className="secondary" disabled={!connected} onClick={() => answerSwap(swap.id,false)}>
            {swap.to === me?.seat ? '拒绝' : '撤回'}
          </button>
        </div>}
        <div className="wait-actions" hidden={!!involved}>
          {empty > 0 && canManageSeats && (
            <button type="button" onClick={fillBots} disabled={!connected} className="secondary">
              <Bot size={17} />AI 补位 ({empty})
            </button>
          )}
          {canManageSeats && hasBots &&
            <button type="button" disabled={!connected} className="secondary" aria-label="给牌友腾座"
              onClick={() => setReleasing(true)}>{empty ? '腾座' : '给牌友腾座'}</button>}
          {me && (
            <button type="button" disabled={!connected || !!involved} onClick={() => setReady(!me.ready)} className={me.ready ? 'secondary' : 'gold'}>
              {me.ready ? '取消准备' : '准备开局'}
            </button>
          )}
        </div>
        <p role="status">
          {connected && !partner && empty > 0 && <>空位 {empty} · </>}{guidance()}
        </p>
      </div>
    </main>
  );
}
