import { actor, advance, deal, defaults } from '../src/match.js';
import { isPublicForcedPass } from '@gouji/engine';

// Same accepted history on both hosts. Do not require the current policy
// to reproduce the decisions of all five seats en route to this position.
const moves = [
  [62,171],[32,34],[47,209],[],[59],[120],[125],[136],[],[],[48],[52],
  [],[116],[16],[128],[49],[],[118],[131],[192],[157],[],[12,68,123],
  [44,99,153],[],[6],[66],[31],[88],[50],[],[15,121,175,177],[90,92,93,199],[95,96,205,51],[],
  [67,174],[17,73],[43,97],[46,98],[105,159],[],[20,21,74],[35,86,196],[],[],[],[],
  [91,144,146],[],[4],[186],[84],[151],[103],[],[70,71,179],[24,25,27],[45,100,152],[],
  [79,80,81,214],[],[53,212,33,87,89,143],[],[0],[189],[191],[101],[],[],[],[158],
  [],[13,14,69,122,176],[36,37,39,145,200],[],[],[],[],[5],[193],[197],[],[],
  [],
];
export function replayChoices(level:'expert'|'master', seed:number, moves:number[][]) {
  const settings={...defaults,level};
  const match=deal(settings,undefined,seed);
  for(const ids of moves) {
    const seat=actor(match.state);
    if(seat===null)throw Error('固定牌谱提前结束');
    if(isPublicForcedPass(match.state)) {
      if(ids.length)throw Error('强制过牌时不能出牌');
      advance(match);
    } else advance(match,ids.length ? {type:'PLAY_CARDS',cardIds:ids} : {type:'PASS'},undefined,seat);
  }
  return {version:1,match,settings,scene:1,speed:1,muted:true,motion:false};
}

export function pairCheckpoint(level:'expert'|'master') {
  const save=replayChoices(level,15,moves);
  const {match}=save;
  const s=match.state, last=s.currentTrickLastPlay;
  if(actor(s)!==5 || last?.seat!==0 || last.totalCount!==1 || last.baseRank!=='J' || match.seq!==85)
    throw Error('接单 J 位置错误');
  return save;
}

export function checkPairResponse(match:ReturnType<typeof deal>) {
  const move=match.tape?.actions[85], hand=match.state.seats[5].hand;
  if (match.seq!==86 || move?.type!=='PLAY_CARDS' || move.asBurn ||
      move.cardIds.length!==1 || move.cardIds[0]!==147 || match.state.currentTrickLastPlay?.baseRank!=='Q' ||
      hand.filter(c=>c.rank==='Q').length!==1 || !hand.some(c=>c.rank==='BJ'))
    throw Error('应当拆对 Q 接单 J，留下另一张 Q 和大王');
}
