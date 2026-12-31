import type { PlayerTableView } from '@gouji/shared';
import { tributeAdjustment, tributeLedger, tributeNote, tributePlan, tributePrompt } from '@gouji/table/tributes';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { Dialog } from '../Dialog.js';
import './tribute.css';

export function ExchangeButton({view,canvas=false}: {view:PlayerTableView; canvas?:boolean}) {
  const [open,setOpen]=useState(false);
  const ids=useGameStore(s=>s.selectedCardIds);
  const turn=tributePrompt(view,undefined,ids);
  if (!turn || view.soloPause?.paused) return null;
  return <>
    <button type="button" className="exchange-open" data-canvas={canvas} aria-haspopup="dialog"
      aria-label={turn.title+' '+turn.detail+'，查看进还贡'} onClick={()=>setOpen(true)}>
      {!canvas && <strong>{turn.title}<small className="block">{turn.detail}</small></strong>}
    </button>
    {open && createPortal(<ExchangeSheet view={view} ids={ids} back={()=>setOpen(false)}/>,document.body)}
  </>;
}

function ExchangeSheet({view,ids,back}: {view:PlayerTableView;ids:number[];back:()=>void}) {
  const plan=tributePlan(view,ids);
  const {pay,receive,net,lines}=tributeLedger(view,'exchange',plan);
  const note=tributeAdjustment(view) || (plan && !plan.giving && plan.recipients.size>1?'按选牌顺序还贡':'');
  return <Dialog label="本局进还贡" onClose={back}>
    <section className="tribute-sheet exchange-sheet">
      <h2>本局进还贡</h2>
      <div className="tribute-totals">
        <b>我应交 {pay} 张</b><b>我应收 {receive} 张</b>
        <b data-debt={net<0}>联邦净贡 {net>0?'+':''}{net}</b>
      </div>
      <div className="tribute-scroll" tabIndex={0}>
        <table>
          <thead><tr><th>交贡人</th><th>类型</th><th>收贡人</th><th>进贡</th><th>还贡</th></tr></thead>
          <tbody>{lines.map((t,i)=><tr key={i} data-mine={t.mine}>
            <td>{t.from}</td><td><b>{t.label}</b></td><td>{t.to}</td>
            <td>{t.payment} {t.count} 张{plan?.giving && t.planned && <strong>{t.planned}</strong>}</td>
            <td>{t.returned || '—'}{!plan?.giving && t.planned && <strong>{t.planned}</strong>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {note && <small>{note}</small>}
      <button type="button" onClick={back}>返回牌桌</button>
    </section>
  </Dialog>;
}

export function TributeSheet({view, avatars, complete, arena, back}: {
  view: PlayerTableView; avatars: number[]; complete:boolean; arena:boolean; back:()=>void;
}) {
  const title=complete?'本局计贡':'下局贡单';
  const {pay,receive,net,lines}=tributeLedger(view,'dues');
  return <Dialog label={title} onClose={back}>
    <section className="tribute-sheet">
      <h2>{title}</h2>
      <div className="tribute-totals">
        <b>我应交 {pay} 张</b><b>我应收 {receive} 张</b>
        <b data-debt={net<0}>联邦净贡 {net>0?'+':''}{net}</b>
      </div>
      <div className="tribute-scroll" tabIndex={0}>
        <table>
          <thead><tr><th>交贡人</th><th>类型</th><th>收贡人</th><th>应交</th></tr></thead>
          <tbody>{lines.map((line,i)=><tr key={i} data-mine={line.mine}>
            <td><div><Avatar id={avatars[line.fromSeat] ?? line.fromSeat}/><span>{line.from}</span></div></td>
            <td><b>{line.label}</b></td>
            <td><div><Avatar id={avatars[line.toSeat] ?? line.toSeat}/><span>{line.to}</span></div></td>
            <td>{line.count} 张</td>
          </tr>)}</tbody>
        </table>
      </div>
      <small>{tributeNote(view,complete,arena)}</small>
      <button type="button" onClick={back}>返回战报</button>
    </section>
  </Dialog>;
}
