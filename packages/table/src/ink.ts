import type { PublicGameEvent, SeatIndex } from '@gouji/shared';

export const inkWords = {
  head: '头科', burn: '烧成', broken: '解烧', fail: '烧漏', start: '烧', counter: '反烧',
  trap: '抓闷', trapped: '被闷', point: '开点', giveUp: '弃点', wind: '接风',
};
export type Ink = keyof typeof inkWords;
export type InkMark = { seat: SeatIndex; kind: Ink };
export function marksFor(ev: PublicGameEvent): InkMark[] {
  switch (ev.type) {
    case 'MEN_EXECUTED': return [{ seat: ev.bySeat, kind:'trap' }, { seat: ev.victim, kind:'trapped' }];
    case 'POINT_FORFEITED': return [{ seat:ev.seat, kind:'giveUp' }];
    case 'POINT_OPENED': return [{ seat:ev.seat, kind:'point' }];
    case 'BURN_BROKEN': return [{ seat:ev.bySeat, kind:'broken' }];
    case 'BURN_STARTED': return [{ seat:ev.burner, kind:ev.counter ? 'counter' : 'start' }];
    case 'BURN_SUCCEEDED': return [{ seat:ev.burner, kind:'burn' }];
    case 'BURN_FAILED': return [{ seat:ev.burner, kind:'fail' }];
    case 'PLAYER_FINISHED_RANK': return ev.rank === 1 ? [{ seat:ev.seat, kind:'head' }] : [];
    case 'JIE_FENG': return [{ seat:ev.seat, kind:'wind' }];
    default: return [];
  }
}

// A finishing burn may start, succeed and earn first place on the very same play.
export function seatInk(marks: InkMark[], seat: number) {
  const order: Ink[] = ['head','burn','trapped','fail','broken','counter','trap','start','point','giveUp','wind'];
  const kinds = order.filter(k => marks.some(m => m.seat === seat && m.kind === k));
  if (!kinds.length) return;
  return { main: kinds[0], seal: kinds[1] === 'start' ? undefined : kinds[1] };
}
