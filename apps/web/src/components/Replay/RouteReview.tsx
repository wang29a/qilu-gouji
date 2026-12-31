import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { RANK_LABELS, type ReplayView } from '@gouji/shared';
import { changeLabel, choiceAt, nextFinish, nextPoint, routeCaption, type FinishLink, type Rematch } from '@gouji/table/rematch';
import { Avatar } from '../Avatar.js';
import { CardTile } from '../Hand/CardTile.js';

// Coach playback is read-only. Only a player's own replays have a revision entry.
export function RouteReview({game,labels,path,frame,setFrame,close,revise,pin}:{
  game:ReplayView; labels:readonly string[]; path:Rematch['path']; frame:number; pin?:FinishLink;
  setFrame:(frame:number)=>void; close:()=>void; revise?:(index:number,right:boolean)=>void;
}) {
  const {viewer,players}=game;
  const name=(seat:number)=>seat===viewer?'我':players[seat].nickname;
  const title=revise?'牌路对照':'两路推演';
  const route=useRef<HTMLElement>(null);
  const onClose=useRef(close);
  onClose.current=close;
  useLayoutEffect(()=>{
    const section=route.current!;
    section.closest('.practice')?.scrollTo(0,0);
    section.focus({preventScroll:true});
    const dialog=section.closest('dialog');
    const back=(event:Event)=>{
      event.preventDefault();
      event.stopPropagation();
      onClose.current();
    };
    dialog?.addEventListener('cancel',back);
    return ()=>dialog?.removeEventListener('cancel',back);
  },[]);
  const {frames,swing}=path;
  const finish=nextFinish(frames,frame);
  const point=nextPoint(frames,frame);
  const moveBy=(delta:number)=>setFrame(Math.max(0,Math.min(frames.length-1,frame+delta)));
  return <section ref={route} className="route-review" tabIndex={-1} aria-label={title}
    onKeyDown={e=>{
      if (e.key==='Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      if (e.target instanceof HTMLInputElement) return;
      if (e.key==='ArrowLeft'||e.key==='ArrowRight') {
        e.preventDefault(); e.stopPropagation(); moveBy(e.key==='ArrowLeft'?-1:1);
      }
    }}>
    <div className="route-nav">
      <button aria-pressed={frame===0} onClick={()=>setFrame(0)}>首次分歧</button>
      <h3>{title}</h3>
      {swing!==undefined && <button aria-pressed={frame===swing} onClick={()=>setFrame(swing)}>领牌变化</button>}
    </div>
    <div className="route-pair" aria-live="polite">
      {frames[frame]!.map((move,i)=>{
        const choice=revise && choiceAt(frames,frame,i===0?0:1);
        const stamp=typeof move!=='string' && move.point;
        return <div className="route-side" key={i}>
        <h4>{labels[i]}{typeof move!=='string' && <span>第 {move.index+1} 步</span>}</h4>
        {typeof move==='string' ? <div className="route-done">{move}</div> : <>
          <div className="route-owner"><Avatar id={players[move.seat].avatar ?? 0}/>
            <b>{name(move.seat)}</b>{stamp && stamp.seat===move.seat
              ? <em data-point={stamp.kind}>{stamp.kind}</em> : move.lead && <em>领牌</em>}
          </div>
          <div className="route-cards" style={{'--count':move.cards.length} as CSSProperties}>
            {move.cards.length ? move.cards.map(c=><CardTile key={c.id} card={c} mini/>):<strong>{move.label}</strong>}
            {stamp && stamp.seat!==move.seat && <b className="route-winner">{name(stamp.seat)} · {stamp.kind}</b>}
          </div>
          <div className="route-kind">
            {move.finishes.length ? move.finishes.map(({seat,rank,trapped})=>{
              const title=name(seat)+' · '+(trapped?'被闷 · ':'')+RANK_LABELS[rank];
              const target=pin?.frame===frame && pin.side===i && pin.seat===seat;
              const single=move.finishes.length===1;
              if (single && seat===move.seat && !trapped) {
                return <span className="route-place" key={seat} aria-label={title} data-target={target}>
                  <b>{RANK_LABELS[rank]}</b>
                </span>;
              }
              return <span key={seat} title={title} aria-label={title} data-trapped={trapped} data-target={target}>
                <Avatar id={players[seat].avatar ?? 0}/>
                {single && <span>{name(seat)}</span>}
                <b>{trapped && (single?'被闷 · ':'闷')}{RANK_LABELS[rank]}</b>
              </span>;
            }) : move.cards.length ? <b>{routeCaption(move)}</b> : null}
          </div>
          <div className="route-passes" aria-label={move.passed.length?'过牌 · '+move.passed.map(name).join('、'):undefined}>
            {move.passed.length>0 && '过'}{move.passed.map((seat,n)=><span key={n} title={name(seat)}><Avatar id={players[seat].avatar ?? 0}/></span>)}
          </div>
        </>}
        {revise && <div className="route-revise">{choice!==undefined &&
          <button aria-label={labels[i]+' · '+changeLabel(choice)}
            onClick={()=>revise(choice,i===1)}>{changeLabel(choice)}</button>}</div>}
      </div>})}
    </div>
    <div className="route-progress"><span>{frame+1} / {frames.length}</span>
      <input aria-label="牌路进度" type="range" min={1} max={frames.length} value={frame+1}
        onChange={e=>setFrame(+e.target.value-1)}/>
      {nextPoint(frames,-1)!==undefined && <button disabled={point===undefined}
        onClick={()=>point!==undefined && setFrame(point)}>开点变化</button>}
      <button disabled={finish===undefined} onClick={()=>finish!==undefined && setFrame(finish)}>跳到走科</button>
    </div>
    <div className="practice-actions">
      <button disabled={!frame} onClick={()=>moveBy(-1)}>上一步</button>
      <button className="primary" onClick={()=>close()}>{revise?'返回对照':'返回教练'}</button>
      <button disabled={frame===frames.length-1} onClick={()=>moveBy(1)}>下一步</button>
    </div>
  </section>;
}
