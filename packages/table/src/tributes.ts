import { returnTributeIssue, suggestedTribute } from '@gouji/engine';
import { RANK_DISPLAY, sortCardsDesc, type Card, type PlayerTableView, type SeatIndex, type TributeRequirement } from '@gouji/shared';
import { tableName, trickCardLabel } from './tableLabels.js';

export const tributeNames = { DIAN:'点贡', SHAO:'烧贡', MEN:'闷贡', LUO:'落贡' } as const;

export function hasTributeExchange(round: {
  pendingTributes: readonly unknown[];
  tributeRecords: readonly unknown[];
  antiTribute?: readonly SeatIndex[];
  tributeShortfall?: number;
}) {
  return round.pendingTributes.length > 0 || round.tributeRecords.length > 0 ||
    !!round.antiTribute?.length || !!round.tributeShortfall;
}

type LedgerView = Pick<PlayerTableView,'seats'|'viewerSeat'|'pendingTributes'|'tributeRecords'|'settlement'>;
type Transfer = TributeRequirement & { payment?:string; returned?:string; planned?:string };

export function ledgerName(view: Pick<LedgerView,'viewerSeat'|'seats'>, seat: number) {
  if (seat === view.viewerSeat) return '我';
  // Old offline tapes can contain a literal “我” for the original player.
  // A second person with the same display name must remain distinguishable.
  const name = tableName(view.seats[seat]!).trim();
  return !name || name==='我' || view.seats.some(p=>p.seat!==seat && tableName(p).trim()===name)
    ? (seat+1)+'号位' : name;
}

function ranks(cards: Card[]) {
  const groups = new Map<Card['rank'],Card[]>();
  for (const c of cards) {
    const group = groups.get(c.rank);
    if (group) group.push(c);
    else groups.set(c.rank,[c]);
  }
  return [...groups].map(([rank,group])=>group.length>1?trickCardLabel(group):RANK_DISPLAY[rank]).join('、');
}

// Use the sender's projected hand only. The engine sorts payments by rank,
// but gives each return recipient the next cards in the submitted ID order.
// Keep original debt indices even when the ledger puts the viewer first.
export function tributePlan(view: PlayerTableView, ids: Iterable<number>) {
  const giving=view.phase==='TRIBUTING';
  if ((!giving && view.phase!=='RETURNING_TRIB') ||
      !view.allowedActions.includes(giving?'SUBMIT_TRIBUTE':'RETURN_TRIBUTE')) return;
  const mine=view.viewerSeat;
  const hand=new Map(view.myHand.map(c=>[c.id,c]));
  const picked:Card[]=[];
  for (const id of ids) {
    const c=hand.get(id);
    if (!c) return;
    picked.push(c);
    hand.delete(id);
  }
  const cards=giving?sortCardsDesc(picked):picked;
  if (giving) {
    const required=suggestedTribute(view);
    if (cards.length!==required.length || required.some((c,i)=>c.rank!==cards[i]?.rank)) return;
  } else if (returnTributeIssue(view.myHand,cards,view.rules,view.seats[mine]!.exemptBieSan)) return;
  const rows=new Map<number,string>();
  const recipients=new Map<SeatIndex,Card[]>();
  let offset=0;
  for(const [index,t] of view.pendingTributes.entries()) {
    if ((giving?t.fromSeat:t.toSeat)!==mine) continue;
    const count=t.count-(giving?t.submittedCount:t.returnedCount);
    if(count<=0) continue;
    const target=giving?t.toSeat:t.fromSeat;
    const part=cards.slice(offset,offset+count);
    if(part.length) rows.set(index,ranks(part));
    recipients.set(target,[...(recipients.get(target)??[]),...part]);
    offset+=count;
  }
  if(!offset || cards.length>offset || (giving && cards.length!==offset)) return;
  return {giving,rows,recipients,complete:offset===cards.length};
}

// Current transfers use the viewer's projection. In particular, other players'
// face-down returns have a count but no card IDs or ranks during a live round.
export function tributeLedger(view: LedgerView, scope: 'dues'|'exchange', plan?: ReturnType<typeof tributePlan>) {
  const viewer = view.viewerSeat;
  const rows: Transfer[] = scope === 'dues' ? (view.settlement?.nextTributes ?? [])
    : view.pendingTributes.length ? view.pendingTributes.map((t,i) => ({
      ...t, payment:t.submittedCount===t.count?'已交':'待交',
      returned:t.returnedCount===t.count?'已还':t.submittedCount===t.count?'待还':'',
      ...(plan?.rows.has(i) && {planned:plan.rows.get(i)}),
    })) : view.tributeRecords.map(t => ({
      fromSeat:t.fromSeat, toSeat:t.toSeat, reason:t.reason, count:t.tributeCards.length,
      payment:ranks(t.tributeCards),
      returned:t.returnCards.length ? ranks(t.returnCards) : '暗还 '+(t.returnCount ?? t.tributeCards.length)+' 张',
    }));
  const mine = (t: Transfer) => t.fromSeat===viewer || t.toSeat===viewer;
  let pay=0, receive=0, net=0;
  for (const t of rows) {
    if (t.fromSeat===viewer) pay+=t.count;
    if (t.toSeat===viewer) receive+=t.count;
    if (t.fromSeat%2!==t.toSeat%2) net+=t.toSeat%2===viewer%2?t.count:-t.count;
  }
  // Preserve settlement order within each group and never sort a live array.
  const lines = rows.map(t=>({...t,mine:mine(t),from:ledgerName(view,t.fromSeat),to:ledgerName(view,t.toSeat),
    label:tributeNames[t.reason]})).sort((a,b)=>Number(b.mine)-Number(a.mine));
  return { pay, receive, net, lines };
}

// Room submissions can arrive simultaneously. A native table may instead
// advance one actor per tick, so honour the host's current actor when supplied.
export function tributePrompt(view: PlayerTableView, actor?: SeatIndex | null, ids?: Iterable<number>) {
  const giving = view.phase==='TRIBUTING';
  if (!giving && view.phase!=='RETURNING_TRIB') return;
  const verb = giving?'进贡':'还贡';
  const left = view.pendingTributes.map(t=>({
    sender:giving?t.fromSeat:t.toSeat, target:giving?t.toSeat:t.fromSeat,
    count:t.count-(giving?t.submittedCount:t.returnedCount), reason:t.reason,
  })).filter(t=>t.count>0);
  const canAct = view.allowedActions.includes(giving?'SUBMIT_TRIBUTE':'RETURN_TRIBUTE');
  const seat = actor ?? (canAct?view.viewerSeat:left[0]?.sender);
  const moves = left.filter(t=>t.sender===seat);
  if (seat==null || !moves.length) return {title:'等待'+verb, detail:'', count:0};
  const totals = new Map<SeatIndex,number>();
  let count=0;
  for (const m of moves) {
    count+=m.count;
    totals.set(m.target,(totals.get(m.target) ?? 0)+m.count);
  }
  const name=(s:SeatIndex)=>{
    const chars=Array.from(ledgerName(view,s));
    return chars.length>5?chars.slice(0,4).join('')+'…':chars.join('');
  };
  const transfers=[...totals];
  const plan=ids && seat===view.viewerSeat ? tributePlan(view,ids) : undefined;
  if (plan && plan.rows.size) {
    const preview=transfers.map(([target,n])=>{
      const cards=plan.recipients.get(target) ?? [];
      const value=cards.length===n?ranks(cards):cards.length?cards.length+'/'+n:'待选';
      return name(target)+' '+value;
    });
    const full=preview.join(' · ');
    const summary=transfers.length===1?name(transfers[0]![0])+' '+count+' 张':preview[0]+' 等'+transfers.length+'家';
    const detail='给'+(full.length<=21?full:summary);
    return {title:name(seat)+verb+' '+count+' 张',detail,count};
  }
  const detail=transfers.length===1
    ? '给'+name(transfers[0]![0])+(moves.length===1?' · '+tributeNames[moves[0]!.reason]:'')
    : '给'+transfers.slice(0,2).map(([target,n])=>name(target)+' '+n+' 张').join(' · ')+
      (transfers.length>2?' 等'+transfers.length+'家':'');
  return { title:name(seat)+verb+' '+count+' 张', detail, count };
}

export function tributeAdjustment(view: PlayerTableView) {
  if (view.antiTribute?.length) return view.antiTribute.map(s=>ledgerName(view,s)).join('、')+'抗贡 · 全桌免交';
  if (view.tributeShortfall) return '王和 2 不足 · 全桌少交 '+view.tributeShortfall+' 张';
  return '';
}

export function tributeNote(view: PlayerTableView, complete: boolean, arena: boolean) {
  if (complete) return '本场结束，下一场清零';
  const rule = view.rules.tribute.antiTributeRule;
  return [arena?'按座位交贡':'', '王和 2 交完即止', rule==='none'?'':'抗贡全桌免交'].filter(Boolean).join(' · ');
}
