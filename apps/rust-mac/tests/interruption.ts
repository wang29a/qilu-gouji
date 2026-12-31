import { actor, advance, deal, defaults, viewFor } from '../src/match.js';

// Recorded decisions in a public burn window. Keep this independent of bot
// revisions so a future AI need not reproduce the same lead to test recovery.
const moves = [
  [170],[176],[77],[24],[30],[],[],[],[],[150],[98],[102],[],[172],[103],[],
  [15,69,121],[101,154,209],[],[6],[50],[],[16,17,70],[37,92,200],[40,41,96],
  [47,153,155],[],[7],[18],[29],[151],[],[],[48],[214],[],[19,71,126],
  [128,130,182],[88,89,142],[],[],[44,46,100],[],[4],[157],[],
];
function checkpoint(step:number) {
  const match=deal(defaults,undefined,1);
  for (const ids of moves.slice(0,step)) {
    const seat=actor(match.state)!;
    advance(match,ids.length ? {type:'PLAY_CARDS',cardIds:ids} : {type:'PASS'},undefined,seat);
  }
  if(match.seq!==step || actor(match.state)!==0) throw Error('回看牌谱位置错误');
  return match;
}
export function liveExchange(opening=false) {
  const match=checkpoint(opening?11:41);
  if(match.state.currentTrickHistory.length!==(opening?7:3)) throw Error('本轮牌谱变化');
  return match;
}
export function longExchange() {
  const match=checkpoint(13);
  if (match.state.previousTrick?.length!==8) throw Error('长轮牌谱变化');
  return match;
}
export function burnCheckpoint(scene=1, paperUI=false) {
  const match=checkpoint(moves.length);
  const view=viewFor(match);
  if (view.currentTrick.lastPlay?.seat!==1 || !view.allowedActions.includes('BURN_PLAY') || match.seq!==46)
    throw Error('问烧位置错误');
  return {version:1,match,settings:defaults,scene,paperUI,speed:1,muted:false,motion:true,preferences:{confirmPlay:true}};
}
