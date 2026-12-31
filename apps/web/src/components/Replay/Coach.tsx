import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ReplayView } from '@gouji/shared';
import { frequency, lessonCards, lessonPath, rememberLessons, takeaway, type Lesson, type StudyLog } from '@gouji/table/coach';
import { useGameStore } from '../../store/useGameStore.js';
import { PracticeBoard } from './PracticeBoard.js';
import { restoreDecision } from '@gouji/engine';
import { RouteReview } from './RouteReview.js';
import { PocketCards } from '../Table/TableFeel.js';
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
  return <StudyPage back={back} log={report?.log} items={report?.lessons?.map(lesson=>({lesson,source:game})) ?? []}>
    {!report ? <p>正在比较走法…</p> : !report.lessons ? <p>这份牌谱无法完整还原。</p> :
      report.lessons.length===0 && <p>没有可比较的手动决策。托管与强制过牌不出题。</p>}
  </StudyPage>;
}

type Example = { source:ReplayView; lesson:Lesson; round?:number };
const exampleId=({source,lesson}:Example)=>source.summary.matchId+'-'+lesson.index;

export function StudyPage({items,log=[],back,run,children}:{
  items:Example[]; log?:StudyLog; back:()=>void; run?:boolean; children:ReactNode;
}) {
  const [selected,select]=useState<string>();
  const [practice,drill]=useState<Example>();
  const [preview,show]=useState<{example:Example; route:ReturnType<typeof lessonPath>}>();
  const [frame,setFrame]=useState(0);
  const [error,warn]=useState(false);
  const open=useRef<HTMLButtonElement>(null);
  const retry=useRef<HTMLButtonElement>(null);
  const focus=useRef<'drill'|'watch'>(undefined);
  useLayoutEffect(()=>{
    if (preview || practice || !focus.current) return;
    (focus.current==='drill'?retry:open).current?.focus({preventScroll:true});
    focus.current=undefined;
  },[preview,practice]);
  if (practice) return <PracticeBoard coached game={practice.source} start={practice.lesson.index}
    backLabel={run?'返回全程教练':'返回教练'} back={()=>drill(undefined)}/>;
  if (preview) return <section className="practice">
    <RouteReview game={preview.example.source} {...preview.route} frame={frame} setFrame={setFrame} close={()=>show(undefined)}/>
  </section>;
  // As new rounds arrive the three best moves may change order.
  const current=items.find(i=>exampleId(i)===selected) ?? items[0];
  const item=current?.lesson;
  function watch(example:Example) {
    try {
      const {source,lesson}=example;
      const route=lessonPath(restoreDecision(source,lesson.index),lesson);
      focus.current='watch';
      setFrame(0);
      show({example,route});
    } catch { warn(true); }
  }
  return <section className="coach-page">
    <header><h3>{run?'全程教练':'私人教练'}</h3><button type="button" onClick={back}>{run?'返回战报':'返回'}</button></header>
    {children}
    {current && item && <>
      <nav aria-label="复盘选题">
        {items.map(example=><button type="button" key={exampleId(example)} aria-pressed={example===current}
          onClick={()=>{ select(exampleId(example)); warn(false); }}>
          <small>{run?'第 '+example.round+' 擂':'第 '+(example.lesson.index+1)+' 步'}</small>{example.lesson.topic}
        </button>)}
      </nav>
      <article key={exampleId(current)}>
        <h4>{run && '第 '+(item.index+1)+' 步 · '}{item.context}</h4>
        <p>{item.prompt}</p>
        <div className="coach-lines">
          {[item.a,item.b].map((line,i)=>{
            const cards=lessonCards(line,current.source.players[current.source.viewer].hand);
            return <div key={i}>
              <h5>{i ? (item.same?'另一走法':'大师建议') : '原走法'}<strong data-win={line.win}>{line.win?'胜':'负'}</strong></h5>
              <figure>{cards.length?<PocketCards cards={cards}/>:<b>{i?item.alternative:item.actual}</b>}</figure>
              <b>{cards.length ? (i?item.alternative:item.actual) : null}</b>
              <dl>
                <div><dt>名次和</dt><dd>{line.ranks}</dd></div>
                <div><dt>被闷</dt><dd>{line.traps}</dd></div>
                {current.source.rules?.tribute.enabled && <div><dt>净贡</dt><dd>{line.net>0?'+':''}{line.net}</dd></div>}
              </dl>
            </div>;
          })}
        </div>
        <p>{item.explanation}</p>
        <b>{takeaway(item)}</b>
        <small>{frequency(log,item.topic) || (item.same?'原走法与大师一致':'')}</small>
        <small>按当时六家余牌，高手各接打一次。</small>
        {error && <small role="alert">本手推演无法还原</small>}
        <footer>
          {item.a.moves && item.b.moves && <button type="button" ref={open} onClick={()=>{
            select(exampleId(current)); watch(current);
          }}>看推演</button>}
          <button type="button" ref={retry} className="primary" onClick={()=>{
            focus.current='drill'; select(exampleId(current)); drill(current);
          }}>重练此手</button>
        </footer>
      </article>
    </>}
  </section>;
}
