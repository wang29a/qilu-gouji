import { useEffect, useState } from 'react';
import type { ReplayView } from '@gouji/shared';
import { runLessons, type Lesson, type RunLesson } from '@gouji/table/coach';
import { useGameStore } from '../../store/useGameStore.js';
import { PracticeBoard } from './PracticeBoard.js';
import { LessonCard } from './Coach.js';

type Pick = RunLesson<ReplayView>;

// Read one finished game at a time through the signed-in player's replay API.
// Retain only the three best examples and cancel work on exit.
export function RunCoach({ids,back}:{ids?:string[];back:()=>void}) {
  const token=useGameStore(s=>s.token);
  const [drill,practice]=useState<Pick>();
  const [progress,setProgress]=useState({count:0,failed:0,items:[] as Pick[]});
  useEffect(()=>{
    if (!token || !ids?.length) return;
    const controller=new AbortController();
    const worker=new Worker(new URL('./coach.worker.ts',import.meta.url),{type:'module'});
    let items:Pick[]=[], count=0, failed=0;
    async function study(){
      for (const id of ids!) {
        if (controller.signal.aborted) return;
        try {
          const response=await fetch('/api/replays?matchId='+encodeURIComponent(id),{
            headers:{Authorization:'Bearer '+token},signal:controller.signal,
          });
          if (!response.ok) throw Error();
          const game:ReplayView=await response.json();
          if (controller.signal.aborted) return;
          if (game.summary.matchId!==id || !game.settlement || game.partial) throw Error();
          const lessons=await new Promise<Lesson[]|null>((resolve,reject)=>{
            worker.onmessage=e=>resolve(e.data);
            worker.onerror=worker.onmessageerror=()=>reject(Error());
            worker.postMessage({game,log:[]});
          });
          if (!lessons) throw Error();
          items=runLessons(items,game,game.summary.round,lessons);
        } catch { failed++; }
        if (!controller.signal.aborted) setProgress({items,failed,count:++count});
      }
      worker.terminate();
    }
    void study();
    return ()=>{controller.abort();worker.terminate();};
  },[ids,token]);
  if (drill) return <PracticeBoard coached game={drill.source} start={drill.lesson.index}
    backLabel="返回全程教练" back={()=>practice(undefined)}/>;
  return <section className="coach-page">
    <header><h3>全程教练</h3><button type="button" onClick={back}>返回战报</button></header>
    <p>从整次守擂中精选最多三手。按当时六家余牌各推演一次，结果仅供复盘。</p>
    {!ids?.length ? <p>没有可用的完整牌谱。</p> : progress.count<ids.length ?
      <p>正在逐擂比较走法 · {progress.count} / {ids.length}</p> : !progress.items.length && <p>未找到可重练的手动决策。托管和强制过牌不出题。</p>}
    {progress.failed>0 && <p>{progress.failed} 局无法还原，已跳过。</p>}
    {progress.items.map(p=><LessonCard key={p.round+'-'+p.lesson.index} item={p.lesson}
      round={p.round} drill={()=>practice(p)}/>)}
  </section>;
}
