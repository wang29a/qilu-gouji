import type { PlayerTableView } from '@gouji/shared';
import { tributeAdjustment, tributeLedger, tributeNote, tributePlan } from '@gouji/table/tributes';
import { pigment } from './panelTheme.js';
import type { Board, Model } from './paint.js';

export function tributePage(b: Board, model: Model, view: PlayerTableView) {
  const { ink, jade, accent, rim, field, self, red } = b.panelTheme;
  const forecast = model.sheet==='dues';
  const plan=forecast?undefined:tributePlan(view,model.selected);
  const { lines, pay, receive, net } = tributeLedger(view, forecast?'dues':'exchange',plan);
  const match = model.lan?.board ?? model.match!;
  const arena = model.lan ? undefined : model.match?.arena;
  const complete = match.series.result!==null || arena?.lights===0;
  const title = !forecast ? '本局进还贡' : complete ? '本局计贡' : '下局贡单';
  const adjustment=forecast?'':tributeAdjustment(view);
  const x=b.w/2;
  if (!lines.length && adjustment) {
    const y=b.panel(530,330,title);
    const seats=view.antiTribute ?? [];
    seats.forEach((seat,i)=>{
      const cx=x+(i-(seats.length-1)/2)*80;
      b.photo('avatar'+match.avatars[seat]+'.png',cx-36,y+100,72,72);
    });
    b.text(adjustment,x,y+(seats.length?205:158),22,ink,464,true);
    b.button('back','返回',x,y+272,180,52,'green',19);
    return;
  }
  const y=b.panel(610,514,title);
  const pageSize=5, pages=Math.max(1,Math.ceil(lines.length/pageSize));
  const page=Math.min(pages-1,model.tributePage ?? 0);
  const pending=view.pendingTributes.length>0;
  b.rect(x-273,y+92,546,50,field,5);
  const due = forecast || pending ? '应' : '已';
  b.text('我'+due+'交 '+pay+' 张',x-174,y+117,19,ink,166,true);
  b.text('我'+due+'收 '+receive+' 张',x,y+117,19,ink,162,true);
  b.text('联邦净贡 '+(net>0?'+':'')+net,x+174,y+117,19,net<0?red:jade,168,true);
  for (const d of [-1,1]) b.rect(x+d*87,y+103,1,28,rim);
  const pos = forecast ? [-202,-60,80,213] : [-220,-119,-27,79,202];
  const labels = forecast ? ['交贡人','类型','收贡人','应交'] : ['交贡人','类型','收贡人','进贡','还贡'];
  labels.forEach((text,i)=>b.text(text,x+pos[i],y+166,16,accent,108,true));
  lines.slice(page*pageSize,page*pageSize+pageSize).forEach((line,i)=>{
    const cy=y+205+i*43;
    if (line.mine) b.rect(x-273,cy-20,546,40,self,4);
    else b.rect(x-268,cy-21,536,1,rim);
    for (const [column,name,seat] of [[0,line.from,line.fromSeat],[2,line.to,line.toSeat]] as const) {
      const cx=x+pos[column];
      if (forecast) b.photo('avatar'+match.avatars[seat]+'.png',cx-55,cy-16,32,32);
      b.text(name,cx+(forecast?16:0),cy,18,ink,forecast?86:92,seat===view.viewerSeat);
    }
    const cx=x+pos[1];
    b.rect(cx-28,cy-14,56,28,pigment.umber,3);
    b.text(line.label,cx,cy,16,pigment.cream,50,true);
    if (forecast) b.text(line.count+' 张',x+pos[3],cy,18,ink,86,true);
    else {
      const give=line.planned && plan?.giving, back=line.planned && !plan?.giving;
      const wide=(line.planned?.length??0)>4;
      b.text(line.payment+(pending && !(wide && give)?' '+line.count+' 张':''),
        x+pos[3]-(give?(wide?35:24):0),cy,16,ink,give?(wide?40:62):108,true);
      b.text(line.returned || '—',x+pos[4]-(back?25:0),cy,16,accent,back?45:114);
      if (line.planned) {
        const chip=x+(give?pos[3]+(wide?23:34):pos[4]+(wide?26:18));
        const {selected,selectedInk}=b.panelTheme;
        b.rect(chip-(wide?34:22),cy-15,wide?68:44,30,selected,4);
        b.text(line.planned,chip,cy,18,selectedInk,wide?63:40,true);
      }
    }
  });
  if (!lines.length) b.text('本局无贡牌',x,y+257,21,accent,528,true);
  const note = !forecast ? (adjustment || (plan && !plan.giving && plan.recipients.size>1
    ? '按选牌顺序还贡' : view.phase==='TRIBUTING'?'进贡结束后统一还牌':'')) :
    tributeNote(view,complete,!!arena);
  if (note) b.text(note,x,y+409,16,accent,510);
  if (pages>1) b.text((page+1)+' / '+pages,x+218,y+44,17,accent,88);
  if (page>0) b.button('prevTribute','上一页',x-190,y+459,138,50,'light',18);
  b.button('back','返回',x,y+459,190,52,'green',20);
  if (page+1<pages) b.button('nextTribute','下一页',x+190,y+459,138,50,'light',18);
}
