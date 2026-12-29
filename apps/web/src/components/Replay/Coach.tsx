import { useEffect, useState } from 'react';
import type { ReplayView } from '@gouji/shared';
import { coachLine, frequency, rememberLessons, takeaway, type Lesson, type StudyLog } from '@gouji/table/coach';
import { useGameStore } from '../../store/useGameStore.js';
import { PracticeBoard } from './PracticeBoard.js';
import './coach.css';

interface Report {
  id: string;
  lessons: Lesson[] | null;
  log: StudyLog;
}

export function useCoach(game?: ReplayView, remember = false) {
  const player = useGameStore(s => s.playerId);
  const [report, setReport] = useState<Report>();
  useEffect(() => {
    if (!game?.rules || !game.settlement || game.partial) return;
    const id = game.summary.matchId;
    const key = 'gouji_coach_' + player;
    let log:StudyLog = [];
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? '[]');
      if (Array.isArray(raw)) log = raw.filter(r=>typeof r?.id==='string' && Array.isArray(r.topics)).slice(0,20);
    } catch { /* The current game can still be studied without history. */ }
    let worker: Worker | undefined;
    const fail = () => { worker?.terminate(); setReport({ id, lessons:null, log:[] }); };
    try {
      worker = new Worker(new URL('./coach.worker.ts',import.meta.url), { type:'module' });
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<Lesson[] | null>) => {
        worker?.terminate();
        if (player && data?.length && remember) {
          log = rememberLessons(log,id,data);
          try { localStorage.setItem(key,JSON.stringify(log)); }
          catch { /* Private browsing can disable local history. */ }
        }
        setReport({ id, lessons:data, log });
      };
      worker.postMessage({ game,log:log.filter(r=>r.id!==id) });
    } catch { fail(); }
    return () => worker?.terminate();
  },[game,player,remember]);
  return report?.id===game?.summary.matchId ? report : undefined;
}

export function Coach({ game, report, back }: { game:ReplayView; report?:Report; back:()=>void }) {
  const [practice,setPractice] = useState<number>();
  if (practice != null) return <PracticeBoard coached game={game} start={practice} backLabel="返回教练" back={()=>setPractice(undefined)}/>;
  return <section className="coach-page">
    <header><h3>私人教练</h3><button type="button" onClick={back}>返回</button></header>
    <p>从手动决策中挑选。保留当时六家余牌，两种出法各由高手接打一遍。结果只代表这次推演。</p>
    {!report ? <p>正在比较走法…</p> : !report.lessons ? <p>这份牌谱无法完整还原。</p> :
      report.lessons.length===0 ? <p>没有可比较的手动决策。托管与强制过牌不出题。</p> :
      report.lessons.map(item => <LessonCard key={item.index} item={item} log={report.log} drill={()=>setPractice(item.index)}/>)}
  </section>;
}

export function LessonCard({item,log=[],round,drill}:{item:Lesson;log?:StudyLog;round?:number;drill:()=>void}) {
  return <article>
        <header><h4>{round && '第 '+round+' 擂 · '}第 {item.index+1} 步 · {item.topic}</h4><small>{frequency(log,item.topic)}</small></header>
        <p>{item.context}。{item.prompt}</p>
        <div className="coach-lines">
          <div><b>原走法 · {item.actual}</b><small>{coachLine(item.a)}</small></div>
          <div><b>{item.same ? '另一走法' : '大师建议'} · {item.alternative}</b><small>{coachLine(item.b)}</small></div>
        </div>
        <p>{item.explanation}</p>
        <footer><div>{takeaway(item)}{item.same && <small>原走法与大师一致</small>}</div>
          <button type="button" className="primary" onClick={drill}>重练此手</button></footer>
      </article>;
}
