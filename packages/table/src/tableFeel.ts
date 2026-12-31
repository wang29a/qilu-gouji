import type { PlayerTableView, SeatIndex, TrickPlayView } from '@gouji/shared';
import { turnCue } from './tableLabels.js';

export const holdMs = 340;
export const revealMs = 2350;

export function myDecision(view: PlayerTableView) {
  return view.phase === 'PLAYING' && view.turnSubState.actor === view.viewerSeat &&
    !!view.allowedActions.length && !view.seats[view.viewerSeat]?.trustee;
}

// Only public signals. Having one card left doesn't prove it is a three.
export function pressure(v: PlayerTableView): { amount: number; seat?: SeatIndex } {
  if (v.phase !== 'PLAYING' || v.settlement) return { amount: 0 };
  const team = v.seats[v.viewerSeat]!.team;
  const live = v.seats.filter(s => !s.finishRank && s.handCount > 0);
  const foes = live.filter(s => s.team !== team).sort((a,b) => a.handCount - b.handCount);
  const play = v.currentTrick.lastPlay;
  const owner = play && v.seats[play.seat];
  if (play && owner && !owner.finishRank && owner.team === team && owner.handCount === 1 &&
    !owner.exemptBieSan && v.rules.bieSan.enabled && v.rules.menPai.enabled &&
    v.rules.menPai.condition === 'last_three' && foes.some(s => s.handCount - Number(!s.exemptBieSan) >= play.totalCount)) {
    return { amount: 1, seat: owner.seat };
  }
  const rival = foes[0];
  if (!rival || rival.handCount > 4) return { amount: 0 };
  if (!v.seats.some(s => s.finishRank === 1) && live.some(s => s.team === team && s.handCount <= 4))
    return { amount: 0.88, seat: rival.seat };
  return { amount: (4 - rival.handCount) * 0.23, seat: rival.seat };
}

// Open on the winning play. Split a long duel evenly, never deduplicate
// repeat turns or leave the last card alone on an otherwise empty page.
const pageCount=(plays?:TrickPlayView[])=>Math.ceil((plays?.length??0)/6);
function trickPage(plays:TrickPlayView[], requested?: number) {
  const count = Math.max(1, pageCount(plays));
  const index = Math.min(count-1, Math.max(0,requested ?? count-1));
  const cut = (page:number) => Math.floor(plays.length*page/count);
  const last = index === count-1;
  const capacity=Math.ceil(plays.length/count);
  const columns=capacity===4 ? 2 : Math.min(3,capacity);
  return { index, count, last, columns, capacity,
    hasReplies:plays.some(p=>p.replies?.length), plays:plays.slice(cut(index),cut(index+1)) };
}

export function previousPage(view: PlayerTableView, requested?: number) {
  const plays=view.previousTrick??[];
  const lead = view.currentTrick.leader ?? (view.turnSubState.kind === 'LEAD' ? view.turnSubState.actor : null);
  const recipient = plays.length && lead !== plays.at(-1)?.seat ? lead : null;
  return {...trickPage(plays,requested),recipient};
}

// The cursor spans both tricks. Page numbers and winner/lead information
// belong to one trick only. Start on the previous winner when one exists.
export function peekPage(view:PlayerTableView, requested?:number) {
  const {history,repliesByPlay}=view.currentTrick;
  const past=pageCount(view.previousTrick), now=pageCount(history);
  const cursor=Math.max(0,Math.min(past+now-1,requested??((past||now)-1)));
  const both=!!past && !!now;
  if (cursor<past || !now) return {...previousPage(view,cursor),cursor,both,live:false,cue:''};
  const plays=repliesByPlay?.length===history.length
    ? history.map((play,i)=>({...play,replies:repliesByPlay[i]})) : history;
  return {...trickPage(plays,cursor-past),cursor,both,live:true,recipient:null,cue:turnCue(view)?.text??''};
}

export const pageDrag = 40;
export function replyLine(play:TrickPlayView) {
  return (play.replies ?? []).map(({seat,kind},i,replies) => ({
    seat, mark:kind === replies[i-1]?.kind ? '' : kind==='PASS' ? '过' : '让',
  }));
}

export function finale(view: PlayerTableView) {
  const { rankings, winningTeam } = view.settlement!;
  const order = [...rankings].sort((a,b) => a.finishRank - b.finishRank);
  const won = winningTeam === view.seats[view.viewerSeat]!.team;
  const sweep = order.length >= 3 && order.slice(0,3).every(s => s.team === winningTeam);
  const reversal = order[0]?.team !== winningTeam;
  const outcome = sweep ? '包揽前三' : reversal ? '逆转' : '胜出';
  return { order, won, sweep, reversal, title: (won ? '我方' : '对方') + outcome };
}
