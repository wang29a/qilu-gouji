import { BOT_LEVEL_NAMES, type RoomSnapshot } from '@gouji/shared';
import { Bot, CheckCircle2, LogOut } from 'lucide-react';
import { Avatar } from '../Avatar.js';
import { useGameStore } from '../../store/useGameStore.js';

export function WaitingRoom({ room }: { room: RoomSnapshot }) {
  const { playerId, leaveRoom, swapSeat, fillBots, setReady } = useGameStore();
  const me = room.seats.find((s) => s.playerId === playerId);
  const empty = room.seats.filter(s => !s.playerId).length;

  return (
    <main className="club-panel waiting-room">
      <div className="flex items-center justify-between gap-2 border-b border-slate-700 pb-4">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold text-amber-200 sm:text-2xl" title={room.name}>{room.name}</h2>
          <p className="mt-1 text-xs text-slate-300">{room.rules.name} · <span className="inline-block">{BOT_LEVEL_NAMES[room.botLevel]} AI · 约 {room.botTurnSeconds} 秒</span> <span className="inline-block sm:before:content-['·_']">房间号 {room.roomId}</span></p>
        </div>
        <button type="button" onClick={leaveRoom} className="secondary shrink-0">
          <LogOut size={16} />离开
        </button>
      </div>

      <div className="my-5 grid grid-cols-2 gap-3 sm:gap-6">
        {[0, 1].map(team => (
          <section key={team} className="flex flex-col gap-2 sm:gap-3">
            <h3 className={team === 0 ? 'text-sky-200' : 'text-orange-200'}>
              {team === 0 ? '甲联邦' : '乙联邦'}
              {me?.team === team && <small className="ml-2">我方</small>}
            </h3>
            {room.seats.filter(s => s.team === team).map(s => {
              const isMe = s.playerId === playerId;
              return (
                <div key={s.seat} className={`waiting-seat ${isMe ? 'mine' : ''}`}>
                  <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
                    <span className={s.playerId ? 'seat-portrait' : undefined}>
                      {s.playerId && <Avatar id={s.avatar ?? s.seat} />}
                      <span className="seat-number">{s.seat + 1}</span>
                    </span>
                    <span className="truncate text-sm font-semibold" title={s.nickname ?? undefined}>
                      {s.nickname || '空位'}
                    </span>
                    {s.isBot && <span className="text-xs text-slate-400">AI</span>}
                  </div>
                  <div className="flex min-h-8 items-center gap-2 text-xs">
                    {s.ready && <span className="flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 size={17} aria-hidden/><span className="sr-only">已准备</span>
                    </span>}
                    {(!s.playerId || s.isBot) ? (
                      <button type="button" aria-label={`换到 ${s.seat + 1} 号座`} onClick={() => swapSeat(s.seat)}
                        className="rounded-lg bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700">
                        换座
                      </button>
                    ) : !s.ready && <span className="text-slate-400">未准备</span>}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        {empty > 0 && (
          <button type="button" onClick={fillBots} className="secondary">
            <Bot size={17} />AI 补位 ({empty})
          </button>
        )}
        {me && (
          <button type="button" onClick={() => setReady(!me.ready)} className={me.ready ? 'secondary' : 'gold'}>
            {me.ready ? '取消准备' : '准备开局'}
          </button>
        )}
      </div>
      <p className="mt-4 text-center text-xs text-slate-400">全员准备后自动开局</p>
    </main>
  );
}
