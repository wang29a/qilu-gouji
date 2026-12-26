import { CalendarDays, CheckCircle2, ChevronRight, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Dialog } from '../Dialog.js';
import { useGameStore } from '../../store/useGameStore.js';
import {
  dayNumber,
  makeDaily,
  makePuzzle,
  markPuzzleSolved,
  puzzles,
  readSolvedPuzzles,
  themes,
  type Daily,
  type Goal,
} from './daily.js';
import './replay.css';

const PracticeBoard = lazy(async () => ({ default:(await import('./PracticeBoard.js')).PracticeBoard }));

function readSolved(key: string) {
  const raw = localStorage.getItem(key);
  return raw === null ? -1 : Number(raw);
}

const GOAL_KEYS = Object.keys(themes) as Goal[];

export function DailyChallenge() {
  const player = useGameStore(s => s.playerId);
  const [day, setDay] = useState(() => dayNumber());
  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'play' | 'catalog'>('play');
  const [filterGoal, setFilterGoal] = useState<Goal | 'all'>('all');
  const [daily, setDaily] = useState<Daily>();
  const key = 'gouji_daily_' + player;
  const [solvedDay, setSolvedDay] = useState(() => readSolved(key));
  const [solvedSet, setSolvedSet] = useState<Set<number>>(() => readSolvedPuzzles(player));

  useEffect(() => {
    setSolvedDay(readSolved(key));
    setSolvedSet(readSolvedPuzzles(player));
  }, [key, player]);

  useEffect(() => {
    const refresh = () => setDay(dayNumber());
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);

  const close = () => {
    setOpen(false);
    setDaily(undefined);
    setViewMode('play');
  };

  const openToday = () => {
    setDaily(makeDaily(day));
    setViewMode('play');
    setOpen(true);
  };

  const openPuzzle = (index: number) => {
    setDaily(makePuzzle(index));
    setViewMode('play');
    setOpen(true);
  };

  const todayIdx = ((day % puzzles.length) + puzzles.length) % puzzles.length;
  const goal = puzzles[todayIdx]![0];
  const filtered = puzzles
    .map((entry, idx) => ({ idx, goal: entry[0] }))
    .filter(item => filterGoal === 'all' || item.goal === filterGoal);

  return <>
    <button className="daily-entry" onClick={openToday}>
      <span>{solvedDay === day ? <CheckCircle2 size={16}/> : <CalendarDays size={16}/>}每日残局</span>
      <b>{themes[goal][0]}{solvedSet.size > 0 ? ` · 破 ${solvedSet.size}/${puzzles.length}` : ''}</b>
      <ChevronRight size={18}/>
    </button>
    {open && <Dialog label="每日残局" onClose={close}>
      <div className="review-shell">
        <header className="daily-heading">
          <h2>
            {viewMode === 'catalog'
              ? `残局专修题库 · 已破 ${solvedSet.size}/${puzzles.length}`
              : `${daily?.game.summary.room === '每日残局' ? '每日残局' : `专修 #${(daily?.index ?? 0) + 1}`} · ${daily ? themes[daily.goal][0] : ''}`}
          </h2>
          {viewMode === 'play' && daily && (
            <small>{daily.goal === 'safe' ? '确定解' : '实战权衡'}<span> · 山东单3单4</span></small>
          )}
          <button
            type="button"
            className="secondary puzzle-bank-toggle"
            onClick={() => {
              if (viewMode === 'catalog') {
                if (!daily) setDaily(makeDaily(day));
                setViewMode('play');
              } else {
                setViewMode('catalog');
              }
            }}
          >
            <span className="jinshi-slip-mark" aria-hidden="true" />
            {viewMode === 'catalog' ? '返回残局' : `专修题库 (${solvedSet.size}/${puzzles.length})`}
          </button>
          <button aria-label="关闭残局" onClick={close}><X size={20}/></button>
        </header>

        {viewMode === 'catalog' ? (
          <section className="puzzle-catalog" aria-label="残局专修题库">
            <div className="puzzle-filters" role="group" aria-label="按战法筛选">
              <button type="button" aria-pressed={filterGoal === 'all'} onClick={() => setFilterGoal('all')}>
                全部 ({puzzles.length})
              </button>
              {GOAL_KEYS.map(g => (
                <button key={g} type="button" aria-pressed={filterGoal === g} onClick={() => setFilterGoal(g)}>
                  {themes[g][0]}
                </button>
              ))}
            </div>
            <div className="puzzle-grid">
              {filtered.map(({ idx, goal: itemGoal }) => {
                const done = solvedSet.has(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    className="puzzle-card"
                    data-solved={done}
                    onClick={() => openPuzzle(idx)}
                  >
                    <div className="puzzle-card-top">
                      <span>
                        第 {idx + 1} 关{idx === todayIdx ? <i className="puzzle-today-tag">今日</i> : null}
                      </span>
                      <em className="puzzle-seal" data-solved={done}>
                        {done ? '破' : '演'}
                      </em>
                    </div>
                    <strong>{themes[itemGoal][0]}</strong>
                    <small className="puzzle-sub">{themes[itemGoal][1]}</small>
                  </button>
                );
              })}
            </div>
          </section>
        ) : daily ? (
          <Suspense fallback={<p>正在准备残局…</p>}>
            <PracticeBoard
              key={daily.game.summary.matchId}
              game={daily.game}
              start={daily.game.steps.length}
              back={close}
              daily={daily}
              onNextPuzzle={() => openPuzzle((daily.index + 1) % puzzles.length)}
              solved={() => {
                const updated = markPuzzleSolved(player, daily.index);
                setSolvedSet(updated);
                if (daily.game.summary.room === '每日残局') {
                  setSolvedDay(daily.day);
                  try { localStorage.setItem(key, String(daily.day)); } catch { /* still playable */ }
                }
              }}
            />
          </Suspense>
        ) : null}
      </div>
    </Dialog>}
  </>;
}
