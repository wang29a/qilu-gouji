import { trickCardLabel } from '@gouji/table/tableLabels';
import { canForfeitPoint, isPublicForcedPass, projectStateForSeat, restoreDecision } from '@gouji/engine';
import { BOT_LEVEL_NAMES, RANK_LABELS, type Card, type GameAction, type ReplayView } from '@gouji/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { RouteReview } from './RouteReview.js';
import { groupCards, SpectatorHand } from '../Hand/HandRows.js';
import { quickFollows } from '@gouji/table/quickFollow';
import { burnActionLabel, selectionLabel } from '@gouji/table/tableLabels';
import { describeStep, highlight, relation } from './review.js';
import { analyzeMasterDecision } from './advisor.js';
import { outcome, themes, type Daily } from './daily.js';
import { compareRoutes, replayRoute, trialChoice, trialReplay, type FinishLink } from '@gouji/table/rematch';
import type { TrialReference } from '@gouji/table/savedTrial';
import { advance, rememberPractice, type Branch } from './practice.js';

type PathPosition={frame:number;pin?:FinishLink};
type ReturnPath={branch:Branch;reference?:TrialReference;index:number;position:PathPosition};

export function PracticeBoard({ game, start, restored, back, backLabel = '返回复盘', showChoice, coached, daily, solved, onNextPuzzle, onRevisit }: {
  showChoice?: boolean;
  restored?: {reference?:TrialReference; branch:Branch};
  onRevisit?: (step: number) => void;
  game: ReplayView; start: number; back: () => void; backLabel?: string; coached?: boolean; daily?: Daily; solved?: () => void; onNextPuzzle?: () => void;
}) {
  const [reference,setReference]=useState<TrialReference | undefined>(restored?.reference);
  const baseline=reference?.game ?? game;
  const { viewer, steps, summary } = baseline;
  const player = useGameStore(s => s.playerId);
  const [index, setIndex] = useState(start);
  const [branch, setBranch] = useState<Branch | undefined>(restored?.branch);
  const [previous,setPrevious]=useState<ReturnPath>();
  const [position,setPosition]=useState<PathPosition>();
  const [selected, setSelected] = useState<number[]>([]);
  const [fullLog, setFullLog] = useState(false);
  const [auto, setAuto] = useState(false);
  const [showAdvice, setShowAdvice] = useState(false);
  const [error, setError] = useState('');
  const opening = useMemo(() => {
    if (daily) return { state: daily.opening, moves: [] };
    try { return { state: restoreDecision(baseline, index), moves: [] }; }
    catch { return undefined; }
  }, [baseline, index, daily]);
  const current = branch ?? opening;
  const result = daily && current && outcome(daily,current);
  const view = current && projectStateForSeat(current.state, viewer);
  const myTurn = current && view?.turnSubState.actor === viewer && !isPublicForcedPass(current.state);
  const choices = steps.flatMap((s,i) => i >= (reference?.origin ?? 0) && s.seat === viewer && !s.forcedPass ? [i] : []);
  const name = (s: number) => viewer === s ? '我' : game.players[s].nickname;
  function reset(i: number) {
    setPosition(undefined);
    setAuto(false);
    setFullLog(false);
    setShowAdvice(false);
    setBranch(undefined);
    setIndex(i);
    setSelected([]);
    setError('');
  }

  function run(from: Branch, action?: GameAction) {
    try {
      let next = advance(game, from, action);
      // Yield to the browser between small batches, including when skipping to settlement.
      for (let i = 1; i < 8 && (!daily || outcome(daily,next) === undefined) && next.state.phase === 'PLAYING' &&
        (auto || next.state.turnSubState.actor !== viewer || next.state.seats[viewer].finishRank || isPublicForcedPass(next.state)); i++) {
        next = advance(game, next);
      }
      if (daily && outcome(daily,next)) solved?.();
      if (next.state.settlement) setPrevious(undefined);
      setBranch(next);
      setSelected([]);
      setShowAdvice(false);
      setError(!daily && player && next.state.settlement ? rememberPractice(player, game, index, next,reference) || '' : '');
    } catch (e) {
      setAuto(false);
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!current || result !== undefined || current.state.settlement || error || (!auto && myTurn)) return;
    const timer = window.setTimeout(() => run(current), 16);
    return () => window.clearTimeout(timer);
  }, [current, myTurn, auto, error, result]);

  const names = game.players.map((_,n) => name(n));
  const log = [...steps.slice(0,index), ...(current?.moves ?? [])];
  const offset = daily && !fullLog ? Math.min(index, Math.max(0,log.length-3)) : 0;
  const last = view?.currentTrick.lastPlay;
  const allowed = view?.allowedActions ?? [];
  const forced = view?.turnSubState.mustPlayFour;
  const picked = view?.myHand.filter(c => forced ? c.rank === '4' : selected.includes(c.id)) ?? [];
  function pick(card: Card) {
    if (!view || forced) return;
    if (canForfeitPoint(view, viewer)) {
      const fours = view.myHand.filter(c => c.rank === '4').map(c => c.id);
      if (card.rank === '4' || fours.some(id => selected.includes(id))) {
        setSelected(card.rank !== '4' ? [card.id] : selected.includes(card.id) ? [] : fours);
        setError('');
        return;
      }
    }
    const follow = !selected.length && quickFollows(view, groupCards(view.myHand)).get(card.rank);
    if (follow) {
      setSelected([card, ...view.myHand.filter(c => c.rank === card.rank && c.id !== card.id)].slice(0,follow.length).map(c => c.id));
    } else setSelected(selected.includes(card.id) ? selected.filter(id => id !== card.id) : [...selected, card.id]);
    setError('');
  }
  const busy = !myTurn || auto;
  const settled = current?.state.settlement;
  const board = useRef<HTMLElement>(null);
  function leaveRevision() {
    if (!previous) return back();
    reset(previous.index);
    setReference(previous.reference);
    setBranch(previous.branch);
    setPosition(previous.position);
    setPrevious(undefined);
  }
  useLayoutEffect(()=>{
    if (!previous) return;
    const dialog=board.current?.closest('dialog');
    function cancel(e:Event) {
      e.preventDefault();
      e.stopPropagation();
      leaveRevision();
    }
    dialog?.addEventListener('cancel',cancel);
    return ()=>dialog?.removeEventListener('cancel',cancel);
  },[previous]);
  useEffect(() => { if (!daily) board.current?.scrollTo(0, 0); }, [settled, daily, index]);
  const advice = useMemo(
    () => (showAdvice && current && myTurn ? analyzeMasterDecision(current.state, viewer, daily, current.moves) : null),
    [showAdvice, current, myTurn, viewer, daily]
  );
  return <section ref={board} className="practice" data-daily={daily?.goal}>
    <div className="practice-nav">
      {daily ? <strong>{themes[daily.goal][1]}</strong> : <>
      <button onClick={leaveRevision}>{previous?'返回牌路':backLabel}</button>
      <select aria-label="选择重打步骤" value={index} onChange={e => reset(+e.target.value)}>
        {choices.map(i => <option key={i} value={i}>{reference?'上次 · ':''}第 {i+1} 步 · {steps[i].lead ? '领牌' : '应牌'}</option>)}
      </select></>}
      {result === undefined && !settled && <button onClick={() => reset(index)}>重来</button>}
      <small>练习 · {summary.level && BOT_LEVEL_NAMES[summary.level]} AI</small>
    </div>
    {daily && result !== undefined ? <div className="practice-target" role="status">
      <strong>{result ? '挑战成功' : '未达目标'}</strong>
      {!result && <p>{themes[daily.goal][2]}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button className={result && onNextPuzzle ? 'secondary' : 'primary'} onClick={() => reset(index)}>重试</button>
        {result && onNextPuzzle && <button type="button" className="primary" onClick={onNextPuzzle}>下一关</button>}
      </div>
    </div> : !view || !current ? <p>无法还原此步，请换一个回合。</p> : settled ?
      <Comparison game={baseline} origin={reference?.origin} index={index} branch={current} position={position}
        revise={(step,from,trial)=>{
          setPrevious({branch:current,index,reference,position:from});
          if(trial) setReference({game:trial,origin:reference?.origin ?? index});
          reset(step);
        }} retry={() => reset(index)} revisit={onRevisit}/> :
      <>
        <div className="practice-table">
          {(daily ? [2,3,4,1,0,5].map(n=>view.seats[(viewer+n)%6]) : view.seats).map(s =>
          <div key={s.seat} data-finished={!!s.finishRank} data-current={view.turnSubState.actor === s.seat}>
            {daily && <Avatar id={game.players[s.seat].avatar ?? 0}/>}
            <b>{name(s.seat)}</b><small>{s.seat !== viewer && relation(s.seat, viewer) + ' · '}{s.finishRank ? RANK_LABELS[s.finishRank] : (daily && daily.goal !== 'point') || coached ? '余 '+s.handCount+' 张' : s.openedPoint ? '已开点' : s.forfeitedPoint ? '弃点' : view.rules.kaiDian.enabled ? '未开点' : '在场'}</small>
          </div>)}
        </div>
        {(!daily || last || forced || view.turnSubState.mustHangJoker) && <div className="practice-target">
          <strong>{last ? name(last.seat) + ' · ' + trickCardLabel(last.cards) : forced ? '发 4 开点' : view.turnSubState.mustHangJoker ? '领牌需挂王' : '领牌'}
            {(showChoice || previous) && !busy && !current.moves.length && <small>{trialChoice(steps[index],!!reference)}</small>}
          </strong>
          {last && <SpectatorHand cards={last.cards} />}
        </div>}
        <div className="practice-rack">
          <SpectatorHand cards={view.myHand} selected={new Set(picked.map(c => c.id))} onPick={busy || forced ? undefined : pick}/>
        </div>
        <div className="practice-actions">
          {busy ? <span role="status">AI 推演中 · 已走 {current.moves.length} 步</span> : <>
            <button className="primary" disabled={!picked.length} onClick={() => run(current, {
              type: 'PLAY_CARDS', cardIds: picked.map(c => c.id), asBurn: allowed.includes('BURN_PLAY'),
            })}>{forced ? '发 4 开点' : burnActionLabel(view) ?? '出牌'} {picked.length ? selectionLabel(picked,view) : ''}</button>
            {allowed.includes('PASS') && <button onClick={() => run(current, {type:'PASS'})}>过</button>}
            {allowed.includes('YIELD_TO_TEAM') && <button onClick={() => run(current, {type:'YIELD_TO_TEAM'})}>让牌</button>}
            <button disabled={!selected.length} onClick={() => { setSelected([]); setError(''); }}>清空</button>
            {!daily && <><button onClick={() => run(current)}>AI 走一步</button>
            <button onClick={() => { setError(''); setAuto(true); }}>AI 打完</button></>}
            <button type="button" aria-pressed={showAdvice} onClick={() => setShowAdvice(v => !v)}>
              {showAdvice ? '收起参谋' : '参谋提示'}
            </button>
          </>}
        </div>
        {advice && (
          <div className="advisor-strip" role="status">
            <div className="advisor-body">
              <span className="jinshi-seal advisor-seal" data-unlocked="true" aria-hidden="true">谋</span>
              <div className="advisor-copy">
                <div className="advisor-headline">
                  <strong>大师参谋：{advice.label}</strong>
                  {advice.isIronPlay && <em className="iron-seal">铁牌</em>}
                </div>
                <small>{advice.reason}</small>
              </div>
            </div>
            {advice.cardIds.length > 0 && !forced ? (
              <button type="button" className="secondary" onClick={() => setSelected(advice.cardIds)}>
                填入推荐牌
              </button>
            ) : (advice.action.type === 'PASS' || advice.action.type === 'YIELD_TO_TEAM') && current ? (
              <button type="button" className="secondary" onClick={() => run(current, advice.action)}>
                采用此策
              </button>
            ) : null}
          </div>
        )}
      </>}
    {error && <p role="alert">{error}</p>}
    {daily && <button className="daily-history" aria-expanded={fullLog} onClick={() => setFullLog(!fullLog)}>
      {fullLog ? '收起牌谱' : '查看完整牌谱'}
    </button>}
    <div className="practice-log">
      {log.slice(offset).map((s,i) => <div key={i+offset} data-changed={i+offset>=index}>
        <span>{i+offset+1} · {name(s.seat)}</span><b>{s.lead && '领出 '}{describeStep(s)}</b>
        <small>{s.events.map(e => highlight(e,names)).filter(Boolean).join(' · ')}</small>
      </div>).reverse()}
    </div>
  </section>;
}

function Comparison({ game, index, branch, retry, revisit, origin, revise, position }: {
  game: ReplayView; index: number; branch: Branch; retry: () => void; revisit?: (step: number) => void;
  origin?:number; position?:PathPosition; revise:(step:number,from:PathPosition,trial?:ReplayView)=>void;
}) {
  const { viewer, players } = game;
  const trial=useMemo(()=>trialReplay(game,index,branch.moves,branch.state.settlement!),[game,index,branch]);
  const { change, changedLeader, sides, path, labels } = useMemo(() => {
    // A historical replay can be compatible up to the starting hand only.
    // Keep the recorded comparison readable if its later choices cannot be restored.
    function route(replay:ReplayView) {
      try { return replayRoute(replay,index); }
      catch { return {moves:replay.steps.slice(index),end:replay.settlement!}; }
    }
    return compareRoutes(viewer,index,route(game),route(trial),origin);
  },[game,index,trial,viewer,origin]);
  const name = (seat: number) => seat === viewer ? '我' : players[seat].nickname;
  const [frame,setFrame] = useState<number|undefined>(position?.frame);
  const [pin,setPin] = useState<FinishLink|undefined>(position?.pin);
  const open = useRef<HTMLButtonElement>(null);
  const visible=frame!==undefined;
  const restoreFocus=useRef(false);
  useLayoutEffect(()=>{
    if (visible) restoreFocus.current=true;
    else if (restoreFocus.current) open.current?.focus({preventScroll:true});
  },[visible]);
  if (frame!==undefined) return <RouteReview game={game} path={path} labels={labels} frame={frame} pin={pin}
    setFrame={setFrame} close={()=>setFrame(undefined)} revise={(choice,right)=>revise(choice,{frame,pin},right?trial:undefined)}/>;
  return <section className="rematch" aria-label="重打对照">
    <div className="rematch-title">
      <h3 role="status">{change ? `第 ${change.index+1} 步 · ${name(change.seat)}的选择` : '两条走法一致'}</h3>
      {change && <button ref={pin ? undefined : open} onClick={()=>{setPin(undefined); setFrame(0);}}>看牌路</button>}
    </div>
    <div className="comparison">{sides.map((side,i) =>
      <div key={i} data-won={side.won}>
        <h4>{labels[i]}<span>联邦{side.won ? '胜' : '负'}</span></h4>
        <strong>{side.action}</strong>
        {side.ranks.map(r => {
          const {stop,seat}=r;
          const rank=RANK_LABELS[r.finishRank];
          const content=<>
            <Avatar id={players[seat].avatar ?? 0}/>
            <span>{name(seat)}</span>
            {r.wasMened && <small>被闷</small>}
            <b>{rank}</b>
          </>;
          return stop ? <button className="finish-row" key={seat} data-self={seat===viewer}
            ref={pin?.side===i && pin.seat===seat ? open : undefined}
            aria-label={labels[i]+' · '+name(seat)+(r.wasMened?' · 被闷':'')+' · '+rank}
            onClick={()=>{setPin(stop);setFrame(stop.frame);}}>{content}</button> :
            <div className="finish-row" key={seat} data-self={seat===viewer}>{content}</div>;
        })}
        <footer>名次和 {side.sum}{game.rules?.tribute.enabled && <span>净贡 {side.net > 0 ? '+' : ''}{side.net}</span>}</footer>
        {changedLeader && <small>{side.lead ?
          `第 ${side.lead.index+1} 步 · ${name(side.lead.seat)}领牌` : '本局已结束'}</small>}
      </div>)}</div>
    {!changedLeader && change && <small>后续领牌顺序相同</small>}
    <div className="practice-actions">
      {revisit && <button onClick={() => revisit(origin ?? change?.index ?? index)}>{origin===undefined?'回看原手':'回到原局'}</button>}
      <button className="primary" onClick={retry}>再试一次</button>
    </div>
  </section>;
}
