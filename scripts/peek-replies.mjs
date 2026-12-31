import { isDeepStrictEqual } from 'node:util';

// A native tick emits its first reply, then collapses any publicly forced
// passes into that same update. The event identifies the FIRST new entry.
export function replyBatch(before,after,event) {
  const row=after.history.length-1;
  const previous=before.repliesByPlay?.[row]??[];
  const updated=after.repliesByPlay?.[row]??[];
  const extra=updated.slice(previous.length);
  const kind=event.type==='PLAYER_PASSED'?'PASS':'YIELD_TO_TEAM';
  if(row<0 || after.repliesByPlay?.length!==after.history.length ||
      !isDeepStrictEqual(before.history,after.history) || after.history.some(p=>p.replies) ||
      !isDeepStrictEqual(previous,updated.slice(0,previous.length)) ||
      extra[0]?.seat!==event.seat || extra[0]?.kind!==kind ||
      extra.slice(1).some(r=>r.kind!=='PASS')) return 0;
  return extra.length;
}
