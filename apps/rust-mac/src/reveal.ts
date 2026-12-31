import { RANK_LABELS, type Card, type PlayerTableView } from '@gouji/shared';
import { finale, peekPage, replyLine, revealMs } from '@gouji/table/tableFeel';
import { tableName, trickCardLabel } from '@gouji/table/tableLabels';
import { pigment } from './panelTheme.js';
import type { Board, Op } from './paint.js';

const face = (c: Card) => 'card' + c.rank + (c.suit ?? '') + '.png';
const ease = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3;
export function cards(out: Op[], hand: Card[], x: number, y: number, w: number, max: number) {
  const step = Math.min(w * 0.59, (max - w) / Math.max(1, hand.length - 1));
  hand.forEach((card, i) => out.push([1, x - w/2 + (i - (hand.length-1)/2)*step, y-w*5/7, w, w*10/7, face(card), 1]));
}
export function magnify(out: Op[], b: Board, card: Card, x: number, y: number) {
  const w = Math.min(128, b.h * 0.29, b.w * 0.34);
  const cx = Math.max(w*.6, Math.min(b.w-w*.6, x));
  const cy = Math.max(w*.8, y - w*.8 - 42);
  out.push([1,cx-w,cy-w*1.2,w*2,w*2.4,'pool.png',.68]);
  out.push([0,cx-w/2-2,cy-w*5/7-2,w+4,w*10/7+4,b.panelTheme.gold,w*.08]);
  cards(out,[card],cx,cy,w,w);
}

export function peek(out: Op[], b: Board, v: PlayerTableView, avatars:number[], page?:number) {
  const {plays,last:finalPage,index,count,recipient,columns,capacity,hasReplies,live,both,cue} = peekPage(v,page);
  if (!plays.length) return;
  const cols = b.portrait ? Math.min(2,columns) : columns;
  const rows = Math.ceil(capacity / cols);
  const row = hasReplies ? 162 : 132;
  const inset = hasReplies && !plays.some(p=>p.replies?.length) ? 15 : 0;
  const foot=live?cue:recipient===null?'':tableName(v.seats[recipient])+'接风';
  const height = rows*row+68+(foot?32:0);
  const width=Math.max(cols*172+16,both || live?290:0);
  const k = Math.min(1.2, (b.w-24)/width, (b.h-32)/height);
  const w = width*k, h = height*k;
  const left = (b.w-w)/2, top = (b.h-h)/2;
  const theme = b.panelTheme;
  out.push(b.veil(.50), [1,left,top,w,h,theme.ledger,1],
    [2,b.w/2,top+28*k,90*k,21*k,live?'本轮':'上一轮',theme.ink,1]);
  const forward=both && !live && finalPage;
  const backward=both && live && !index;
  if(forward || backward) out.push([2,forward?left+w-60*k:left+60*k,top+28*k,86*k,16*k,
    forward?'本轮  ›':'‹  上一轮',theme.accent,1]);
  for (const sign of [-1,1]) {
    const length = Math.max(0,Math.min(89*k,w/2-(count>1 || forward || backward?156:62)*k));
    const start = b.w/2 + sign*50*k;
    out.push([0,sign < 0 ? start-length : start,top+28*k,length,k,theme.rim,0],
      [0,start-1.5*k,top+27*k,3*k,3*k,theme.gold,1.5*k]);
  }
  if (count>1) {
    out.push([2,forward?left+65*k:left+w-65*k,top+28*k,100*k,16*k,
      (index?'‹  ':'')+(index+1)+' / '+count+(finalPage?'':'  ›'),theme.accent,1]);
  }
  if (finalPage && foot) {
    out.push([2,b.w/2,top+h-27*k,w-36*k,17*k,foot,live?theme.jade:theme.accent,1]);
  }
  plays.forEach((play,i) => {
    const last = finalPage && i === plays.length-1;
    const ink = last ? live?theme.jade:theme.lastInk : theme.ink;
    const x = b.w/2 + (i%cols - (Math.min(cols,plays.length-Math.floor(i/cols)*cols)-1)/2)*172*k;
    const cy = top+(115+Math.floor(i/cols)*row)*k;
    const y = cy + inset*k;
    out.push([0,x-82*k,cy-62*k,164*k,(row-8)*k,last ? live?theme.jade:theme.gold : theme.rim,5*k],
      [0,x-81*k,cy-61*k,162*k,(row-10)*k,last ? live?theme.self:theme.last : theme.tile,4*k]);
    out.push([2,x,y-45*k,play.isBurn?100*k:150*k,16*k,tableName(v.seats[play.seat]),ink,1]);
    if (play.isBurn) out.push([0,x+53*k,y-56*k,22*k,22*k,pigment.seal,2*k],
      [2,x+64*k,y-45*k,20*k,15*k,'烧',pigment.cream,1]);
    cards(out,play.cards,x,y,45*k,150*k);
    out.push([2,x,y+46*k,150*k,14*k,trickCardLabel(play.cards),last ? ink : theme.accent,1]);
    const replies = replyLine(play);
    if (!replies.length) return;
    const labels = replies.filter(r=>r.mark).length;
    const size = Math.min(24,(150-labels*18)/replies.length-2);
    let left = x-(replies.length*(size+2)+labels*18)*k/2;
    out.push([0,x-70*k,y+58*k,140*k,k,last?theme.gold:theme.rim,0]);
    for (const {seat,mark} of replies) {
      if (mark) {
        out.push([2,left+8*k,y+74*k,17*k,14*k,mark,ink,1]);
        left+=18*k;
      }
      out.push([1,left+k,y+(74-size/2)*k,size*k,size*k,'avatar'+avatars[seat]+'.png',1]);
      left+=(size+2)*k;
    }
  });
}

// Cover only the report body. Its bottom buttons are available from the first frame.
export function reveal(out: Op[], ledger: Op, v: PlayerTableView, avatars: number[], age: number, theme: Board['panelTheme']) {
  const [,left,top,width,height] = ledger;
  const k = width/626, cx = left+width/2, h = height-93*k;
  const { order, won, sweep, reversal, title } = finale(v);
  const moment = v.moment;
  const opacity = ease((revealMs-age)/360);
  const alpha = Math.round(255*opacity).toString(16).padStart(2,'0');
  const accent = won ? theme.winner : theme.muted;
  const ops: Op[] = [];
  ops.push([0,left+10*k,top+10*k,width-20*k,h-7*k,alpha+theme.base,6*k],
    [1,cx-width*.44,top,width*.88,h*.64,'glow.png',(won ? .22 : .08)*opacity]);
  for (const sign of [-1,1])
    ops.push([0,cx+(sign*185-57)*k,top+64*k,114*k,k,alpha+theme.gold,0],
      [1,cx+(sign*185-63)*k,top+62*k,126*k,6*k,'gold-ray.png',opacity*.65]);
  const titleAt = reversal ? 640 : 60;
  if (age > titleAt && opacity > .56)
    ops.push([2,cx,top+(65+10*(1-ease((age-titleAt)/310)))*k,264*k,36*k,title,accent,1]);
  order.forEach((r,i) => {
    const t = ease((age-85*i)/265);
    if (!t) return;
    const x = cx+(i-2.5)*96*k;
    const y = top+(181+22*(1-t))*k;
    const bright = r.team === v.settlement!.winningTeam;
    const sz = (i===0 || (sweep && bright) ? 78 : 68)*k;
    if (bright) ops.push([1,x-73*k,y-78*k,146*k,156*k,'glow.png',t*opacity*(sweep ? .75 : .36)]);
    ops.push([0,x-sz/2-2*k,y-sz/2-2*k,sz+4*k,sz+4*k,alpha+(bright?theme.gold:theme.rim),4*k],
      [1,x-sz/2,y-sz/2,sz,sz,'avatar'+avatars[r.seat]+'.png',t*opacity]);
    if (opacity > .56 && t > .4)
      ops.push([2,x,y-56*k,85*k,18*k,RANK_LABELS[r.finishRank],bright?theme.winner:theme.muted,1],
        [2,x,y+57*k,88*k,15*k,tableName(v.seats[r.seat]),theme.ink,1]);
  });
  if (sweep || reversal) {
    const p = ease((age-590)/800);
    ops.push([1,cx+((p-.5)*376-95)*k,top+97*k,190*k,13*k,'gold-ray.png',Math.sin(p*Math.PI)*opacity]);
  }
  if (moment && age > 670 && opacity > .56) {
    const y = top+h-68*k+12*k*(1-ease((age-670)/300));
    const side = moment.kind === '护三' ? 74 : 64;
    ops.push([0,cx-232*k,top+265*k,464*k,k,alpha+theme.rim,0],
      [1,cx-189*k,y-20*k,80*k,40*k,'seal-button.png',opacity],
      [2,cx-149*k,y,72*k,21*k,moment.kind,'FFF2D7',1],
      [2,cx-32*k,y,109*k,18*k,tableName(v.seats[moment.seat]),theme.ink,1]);
    cards(ops,moment.cards,cx+127*k,y,side*k,182*k);
  }
  out.push(...ops);
}
