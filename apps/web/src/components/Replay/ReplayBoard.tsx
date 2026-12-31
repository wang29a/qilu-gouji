import { Coach, useCoach } from './Coach.js';
import { KeyHands } from './KeyHands.js';
import { keyCaption, replayKeyReview } from '@gouji/table/roundMoment';
import { restoreDecision } from '@gouji/engine';
import { CourtBook } from '../Hand/CourtBook.js';
import { portraitIndex } from '../Hand/court.js';
import { BOT_LEVEL_NAMES, RANK_LABELS, type ReplayView } from '@gouji/shared';
import { Pause, Play, SkipBack, SkipForward, StepBack, StepForward } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeMasterDecision } from './advisor.js';
import { AllianceReview } from './AllianceReview.js';
import { matchesDecision, type MatchAnalysis } from './matchAnalysis.js';
import { reopenTrial, type SavedTrial } from '@gouji/table/savedTrial';
import { PracticeBoard } from './PracticeBoard.js';
import { Avatar } from '../Avatar.js';
import { SpectatorHand } from '../Hand/HandRows.js';
import { describeCards, describeStep, frame, highlight, relation } from './review.js';

export function ReplayBoard({ game, saved, initial = 0, blind, initialPractice, onExitPractice, practiceBackLabel }: { game: ReplayView; saved?:SavedTrial; initial?: number; blind?: boolean; initialPractice?: number; onExitPractice?: () => void; practiceBackLabel?: string }) {
  const { summary, steps, viewer, players, partial } = game;
  const [coaching, setCoaching] = useState(false);
  const coach = useCoach(coaching ? game : undefined);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MatchAnalysis>();
  const [position, setPosition] = useState(0);
  const [book, setBook] = useState(false);
  const [showMarks,setShowMarks] = useState(false);
  const [returnRow,setReturnRow] = useState<number>();
  const markButton = useRef<HTMLButtonElement>(null);
  const {marks,rewinds} = useMemo(() => blind ? {marks:[],rewinds:new Map<number,number>()} : replayKeyReview(game),[game,blind]);
  function closeMarks() {
    setShowMarks(false);
    setReturnRow(undefined);
    requestAnimationFrame(() => markButton.current?.focus({preventScroll:true}));
  }
  const [index, setIndex] = useState(initial);
  const [restored,setRestored]=useState(()=>{
    if (!saved) return;
    try { return reopenTrial(game,saved); }
    catch { return null; }
  });
  const [practice, setPractice] = useState<number | undefined>(() => {
    if (restored) return saved!.start;
    if (initialPractice != null && game.rules && game.settlement && !partial && steps[initialPractice]?.seat === viewer && !steps[initialPractice].forcedPass) {
      return initialPractice;
    }
    const first = steps.findIndex(s => s.seat === viewer && !s.forcedPass);
    return blind && game.rules && game.settlement && !partial && first >= 0 ? first : undefined;
  });
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (practice != null || showMarks || coaching || analyzing || book || !marks.length) return;
    const open = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.key.toLowerCase()!=='m') return;
      const button = markButton.current;
      if (!button || !(e.target instanceof Element) || e.target.closest('dialog')!==button.closest('dialog')) return;
      if (e.target.closest('select,textarea,[contenteditable=true],input:not([type=range])')) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener('keydown',open);
    return () => window.removeEventListener('keydown',open);
  },[practice,showMarks,coaching,analyzing,book,marks]);
  const [speed, setSpeed] = useState(1);
  const [opening, setOpening] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [filter, setFilter] = useState('all');
  const [skip, setSkip] = useState(false);
  const timeline = useRef<HTMLDivElement>(null);
  const names = useMemo(() => players.map((p, s) => viewer === s ? '我' : p.nickname), [players, viewer]);
  const opponent = (viewer + 3) % 6;
  const notes = useMemo(() => {
    const labels = steps.map(s => s.events.map(e => highlight(e, names)).filter(Boolean).join(' · '));
    for (const mark of marks) {
      const {index:i,kind,other}=mark;
      const caption=keyCaption(mark,s=>names[s]);
      if (kind==='闷牌') {
        const events=steps[i].events;
        const rank=events.find(e=>e.type==='PLAYER_FINISHED_RANK' && e.seat===other);
        if (rank?.type==='PLAYER_FINISHED_RANK') {
          const rest=events.filter(e=>e!==rank && !(e.type==='MEN_EXECUTED' && e.victim===other));
          labels[i]=[caption+'（'+RANK_LABELS[rank.rank]+'）',...rest.map(e=>highlight(e,names))].filter(Boolean).join(' · ');
        }
        continue;
      }
      if (kind!=='护三' && kind!=='接风' && !(kind==='开点' && !steps[i].events.some(e=>e.type==='POINT_OPENED'))) continue;
      labels[i] = [caption,labels[i]].filter(Boolean).join(' · ');
    }
    return labels;
  }, [steps,names,marks]);
  const current = steps[index - 1];
  const { hands, ranks, opened, forfeited, lastPlay } = useMemo(() => frame(game, index), [game, index]);
  const masterReview = useMemo(() => {
    if (blind || partial || !game.rules || !current || current.seat !== viewer || current.auto || current.forcedPass) return null;
    try {
      const state = restoreDecision(game, index - 1);
      const advice = analyzeMasterDecision(state, viewer);
      if (!advice) return null;
      const sameAction = matchesDecision(current, advice.action, state.seats[viewer].hand);
      return { advice, sameAction };
    } catch {
      return null;
    }
  }, [blind, partial, game, current, viewer, index]);
  const end = steps.length;
  function jump(n: number) { setPlaying(false); setIndex(n); }
  function adjacent(direction: 1 | -1) {
    let next = index + direction;
    while (next > 0 && next < end && (skip || (playing && steps[next - 1].forcedPass)) && steps[next - 1].kind === 'PASS' && !notes[next - 1]) next += direction;
    return Math.min(end, Math.max(0, next));
  }
  const next = adjacent(1);
  useEffect(() => {
    if (!playing) return;
    if (index === end) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setIndex(next), (notes[index - 1] ? 1950 : current?.kind === 'PASS' ? 650 : 1350) / speed);
    return () => window.clearTimeout(timer);
  }, [playing, speed, index, next, end, notes, current]);
  useEffect(() => {
    const box = timeline.current;
    const row = box && (box.querySelector<HTMLElement>('[aria-current=true]') ??
      [...box.querySelectorAll<HTMLButtonElement>('button')].reverse().find(el => Number(el.value) <= index));
    if (!box) return;
    // The dialog may not have opened yet on a direct jump from the report.
    const center = () => {
      if (box.clientHeight) box.scrollTop = row ? row.offsetTop - (box.clientHeight - row.clientHeight) / 2 : 0;
    };
    center();
    const resize = new ResizeObserver(center);
    resize.observe(box);
    return () => resize.disconnect();
  }, [index, filter, showLog, practice, analyzing]);
  if (practice != null) return <PracticeBoard game={game} restored={restored ?? undefined} start={practice}
    showChoice={!blind && !analyzing && !restored && rewinds.get(returnRow ?? index-1)===practice}
    backLabel={returnRow!=null ? '返回列表' : analyzing ? '返回分析' : practiceBackLabel}
    back={() => {
      setRestored(undefined);
      if (onExitPractice && returnRow==null) onExitPractice();
      else setPractice(undefined);
    }}
    onRevisit={blind ? undefined : step => {
      setReturnRow(undefined);
      setShowMarks(false);
      setRestored(undefined);
      setPractice(undefined);
      setAnalyzing(false);
      setFilter('all');
      setShowLog(false);
      jump(step + 1);
    }} />;
  if (blind) return <section className="practice">
    <p>本局没有可盲打的出牌回合。</p>
    {onExitPractice && <button type="button" className="primary" onClick={onExitPractice}>{practiceBackLabel ?? '返回列表'}</button>}
  </section>;
  if (coaching) return <Coach game={game} report={coach} back={()=>setCoaching(false)}/>;
  if (analyzing) return <AllianceReview game={game} names={names} report={analysis} save={setAnalysis}
    position={position} select={setPosition} back={() => setAnalyzing(false)}
    jump={step => { jump(step + 1); setAnalyzing(false); }} practice={setPractice} />;
  const mine = steps.flatMap((s,i) => s.seat === viewer && !s.forcedPass ? [i] : []);
  const marked = marks.some(m=>m.index===index-1);
  const decision = marked ? rewinds.get(index-1) : mine.find(i => i >= index-1) ?? mine.at(-1);
  const order = [0,3,2,4,1,5].map(n => (viewer + n) % 6);
  const rows = steps.flatMap((s,i) => {
    if (filter === 'keys' && (!notes[i] || notes[i] === '对头交锋')) return [];
    if (filter === 'mine' && s.seat !== viewer) return [];
    if (filter === 'duel' && s.seat !== viewer && s.seat !== opponent) return [];
    return [<button type="button" key={i} value={i+1} aria-current={i + 1 === index} onClick={() => jump(i+1)}>
      <small>{i+1}</small><span>{names[s.seat]}</span><strong>{describeStep(s)}</strong>
      {notes[i] && <em>{notes[i]}</em>}
    </button>];
  });

  const handOptions = <>
        <button aria-pressed={!opening} onClick={() => setOpening(false)}>当前</button>
        <button aria-pressed={opening} onClick={() => setOpening(true)}>{partial ? '全部已知' : '起手'}</button>
  </>;
  return <div className="replay-board" data-log={showLog}>
    {showMarks && <KeyHands game={game} names={names} marks={marks} index={index-1} close={closeMarks}
      rewinds={game.rules && summary.level ? rewinds : undefined} returnRow={returnRow}
      practice={(row,start)=>{ setReturnRow(row); setPractice(start); }}
      jump={i => { closeMarks(); setFilter('all'); jump(i+1); }}/>}
    {book && <CourtBook initial={portraitIndex(lastPlay?.cards ?? [])} close={() => setBook(false)}/>}
    <div className="review-meta">
      <strong>{summary.room} {summary.round ? '· 第 ' + summary.round + ' 局' : ''}</strong>
      <span>{summary.rules} {summary.level && BOT_LEVEL_NAMES[summary.level] + ' AI'}</span>
      {game.settlement && !partial && mine.length>0 && <div className="review-actions">
        {game.rules && summary.level && <button onClick={()=>{ setPlaying(false); setCoaching(true); }}>私人教练</button>}
        {game.rules && mine.some(i => !steps[i].auto) &&
          <button onClick={() => { setPlaying(false); setAnalyzing(true); }}>联邦分析</button>}
        {game.rules && summary.level ?
          decision!=null && <button className="primary" onClick={() => { setPlaying(false); setPractice(decision); }}>
            {marked && decision!==index-1 ? '改第'+(decision+1)+'手' : '换一手'}
          </button>
          : <small>旧局未保存完整规则</small>}
      </div>}
      <b>{summary.winner == null ? '未完局' : summary.winner === viewer % 2 ? '本方胜' : '本方负'}</b>
    </div>
    {restored===null && <div className="review-warning">对照无法还原，已打开原局</div>}
    {partial && <div className="review-warning">旧局仅显示已出的牌，暂以 1 号位为我。</div>}
    <section className="review-deck">
      <div className="review-now" aria-live="polite">
        <div>
          <strong>{current ? names[current.seat] + (current.auto ? '（代打）' : '') + (current.lead ? ' 领出' : '') + ' · ' + describeStep(current) : partial ? '已知牌面' : '起手牌'}</strong>
          {current && notes[index-1] && <span>{notes[index-1]}</span>}
        </div>
        {lastPlay && <div className="review-play">
          {!current.cards.length && <small>上手 · {names[lastPlay.seat]}</small>}
          <SpectatorHand cards={lastPlay.cards} />
        </div>}
      </div>
      {masterReview && (
        <div className="advisor-strip" role="status">
          <div className="advisor-body">
            <span className="jinshi-seal advisor-seal" data-unlocked="true" aria-hidden="true">
              {masterReview.sameAction ? '合' : '谋'}
            </span>
            <div className="advisor-copy">
              <div className="advisor-headline">
                <strong>
                  {masterReview.sameAction
                    ? `大师参谋：与大师走法一致（${masterReview.advice.label}）`
                    : `大师参谋建议：${masterReview.advice.label}`}
                </strong>
                {masterReview.advice.isIronPlay && <em className="iron-seal">铁牌</em>}
              </div>
              <small>{masterReview.advice.reason}</small>
            </div>
          </div>
          {!masterReview.sameAction && game.settlement && summary.level && (
            <button type="button" className="secondary" onClick={() => { setPlaying(false); setPractice(index - 1); }}>
              按此步重打
            </button>
          )}
        </div>
      )}
      <div className="review-controls">
        <div className="review-scrub">
          <span>{index} / {end}</span>
          <div className="review-track">
            <input type="range" min="0" max={end} value={index} aria-label="复盘进度" onChange={e => jump(Number(e.target.value))} />
            <div aria-hidden="true">{marks.map(mark => mark.index+1 !== index &&
              <i key={mark.index} style={{left:100*(mark.index+1)/end+'%'}}/>)}</div>
          </div>
          {!!marks.length && <button type="button" ref={markButton} aria-haspopup="dialog" aria-keyshortcuts="M"
            onClick={() => { setPlaying(false); setShowMarks(true); }}>关键手</button>}
          <button type="button" onClick={() => setSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1)}>{speed}×</button>
        </div>
        <div className="review-buttons">
          <button onClick={() => { setPlaying(false); setBook(true); }}>图鉴</button>
          <button aria-label="回到开局" disabled={!index} onClick={() => jump(0)}><SkipBack size={16}/></button>
          <button aria-label="上一步" disabled={!index} onClick={() => jump(adjacent(-1))}><StepBack size={17}/></button>
          <button className="review-start" aria-label={playing ? '暂停回放' : '播放回放'} onClick={() => {
            if (index === end) setIndex(0);
            setPlaying(!playing);
          }}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? '暂停' : '播放'}</button>
          <button aria-label="下一步" disabled={index === end} onClick={() => jump(next)}><StepForward size={17}/></button>
          <button aria-label="跳到最后" disabled={index === end} onClick={() => jump(end)}><SkipForward size={16}/></button>
          <button aria-pressed={skip} onClick={() => setSkip(!skip)}>省略过牌</button>
        </div>
      </div>
    </section>
    <div className="review-tabs">
      <button aria-pressed={!showLog} onClick={() => setShowLog(false)}>六家手牌</button>
      <button aria-pressed={showLog} onClick={() => setShowLog(true)}>出牌记录</button>
      {!showLog && <div className="hand-options">{handOptions}</div>}
    </div>
    <section className="review-hands">
      <div className="review-options"><strong>六家手牌</strong>
        {handOptions}
      </div>
      {order.map(seat => {
        const player = players[seat];
        const cards = opening ? player.hand : hands[seat];
        return <div className="review-player" key={seat} data-active={!opening && current?.seat === seat}>
          <div className="review-name">
            {player.avatar != null && <Avatar id={player.avatar}/>}
            <div><strong>{player.nickname}</strong>
              <small>{seat === viewer && player.nickname === '我' ? '' : relation(seat,viewer)} {opening ? '' : ranks.get(seat) || (forfeited.has(seat) ? '已弃点' : opened.has(seat) ? '已开点' : '')}</small>
            </div>
          </div>
          {cards.length ? <SpectatorHand cards={cards}/> : <small>{partial ? '无更多记录' : '已出完'}</small>}
        </div>;
      })}
      {!!(game.tributes.length || game.buyThree.length) && <details>
        <summary>开局换牌</summary>
        {game.buyThree.map((b,i) => <p key={i}>{names[b.buyer]} {b.exempted ? '免憋三' : b.seller != null ? '向 ' + names[b.seller] + (b.paidCard ? ' 用 ' + describeCards([b.paidCard]) + ' 买三' : ' 获赠 3') : '补三'}</p>)}
        {game.tributes.map((t,i) => <p key={i}>{names[t.fromSeat]} → {names[t.toSeat]} · {({LUO:'落',DIAN:'点',SHAO:'烧',MEN:'闷'})[t.reason]}贡 {describeCards(t.tributeCards)} · 还 {describeCards(t.returnCards)}</p>)}
      </details>}
    </section>
    <aside className="review-log">
      <div className="review-options">
        {Object.entries({all:'全部', keys:'关键', mine:'我的', duel:'对头'}).map(([key,label]) =>
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      <div ref={timeline} className="review-list">{rows.length ? rows : <p>暂无相关记录</p>}</div>
    </aside>
  </div>;
}
