import { CalendarDays, CheckCircle2, ChevronRight, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Dialog } from '../Dialog.js';
import { useGameStore } from '../../store/useGameStore.js';
import { dayNumber, makeDaily, puzzles, themes, type Daily } from './daily.js';
import './replay.css';

const PracticeBoard = lazy(async () => ({ default:(await import('./PracticeBoard.js')).PracticeBoard }));

export function DailyChallenge() {
  const player = useGameStore(s => s.playerId);
  const [day,setDay] = useState(() => dayNumber());
  const [daily,setDaily] = useState<Daily>();
  const key = 'gouji_daily_' + player;
  const [solved,setSolved] = useState(() => Number(localStorage.getItem(key)));
  useEffect(() => {
    const refresh = () => setDay(dayNumber());
    const timer = window.setInterval(refresh,30000);
    window.addEventListener('focus',refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus',refresh); };
  }, []);
  const close = () => setDaily(undefined);
  const goal = puzzles[day % puzzles.length][0];
  return <>
    <button className="daily-entry" onClick={() => setDaily(makeDaily(day))}>
      <span>{solved === day ? <CheckCircle2 size={16}/> : <CalendarDays size={16}/>}每日残局</span>
      <b>{themes[goal][0]}</b><ChevronRight size={18}/>
    </button>
    {daily && <Dialog label="每日残局" onClose={close}>
      <div className="review-shell">
        <header className="daily-heading"><h2>每日残局 · {themes[daily.goal][0]}</h2>
          <small>{daily.goal === 'safe' ? '确定解' : '实战权衡'}<span> · 山东单3单4</span></small>
          <button aria-label="关闭残局" onClick={close}><X size={20}/></button>
        </header>
        <Suspense fallback={<p>正在准备残局…</p>}>
          <PracticeBoard game={daily.game} start={daily.game.steps.length} back={close} daily={daily}
            solved={() => {
              setSolved(daily.day);
              try { localStorage.setItem(key,String(daily.day)); } catch { /* still playable */ }
            }}/>
        </Suspense>
      </div>
    </Dialog>}
  </>;
}
