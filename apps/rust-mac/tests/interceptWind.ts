import { jieFengRecipient } from '@gouji/engine';
import { actor, type Match } from '../src/match.js';
import { replayChoices } from './highPair.js';

// Keep the accepted plays fixed. Both teams hold places adding to five.
// If everyone passes, seat 5 gets a free lead for the deciding place.
const moves = [
  [118],[19],[139],[149],[48],[],[170],[122],[73],[130],[193],[51],
  [],[63,171],[75,183],[80,132],[93,144],[150,204],[47,207],[102,158],[],[116,119],[20,77],[186,189],
  [86,194],[99,153],[],[58],[127],[185],[211],[],[62,117,173],[12,14,66],[18,70,126],[36,38,91],
  [96,151,202],[],[59],[120],[180],[195],[],[],[],[],[],[64,65,172],
  [42,94,148],[46,100,154],[],[],[6],[26],[85],[],[],[],[],[],
  [177],[79],[34],[],[],[],[],[],[13,15,68],[78,187,188],[88,89,140],[41,95,97],
  [44,45,101],[],[],[5],[174],[84],[203],[],[],[],[],[206],
  [156],[],[],[4],[137],[],[143],[],[],[],[],[],
  [24,25,27,81,135],[37,39,198,200,52],[],[182],[197],[],[],[],[],[],[16,72,125,178,179,160],[],
  [215,104,212,90,145],[],[3],[134],[],[],[],[],[69,121,123,176],[17,71,124,181],[35,141,142,196],[],
  [],[],[],[7],[],[],[],[],[67,175],[],[],[],
  [],[22,23,128,129],[31,83,138,190],[32,33,87,106],[],[107,214,98,155,209],[],[2],[],[],[],[152],
  [],[],[49],[],[],[],[133,53],[],[161,50,103,105,157,28,136,192],[],[54],[208],
  [],[],[210,213],[],[55],
];

export function windCheckpoint(level:'expert'|'master') {
  const save=replayChoices(level,564,moves);
  const {state:s,seq,tape}=save.match;
  const last=s.currentTrickLastPlay;
  if (seq!==161 || tape?.actions.length!==166 || actor(s)!==4 || last?.seat!==1 ||
      last.baseRank!=='3' || jieFengRecipient(s,1)!==5 ||
      s.seats[4].hand.map(c=>c.rank).join()!=='2,Q,Q,10,10,10,10,3')
    throw Error('接风牌谱位置错误');
  return save;
}

export function checkWindResponse(match:Match) {
  const action=match.tape?.actions[166];
  if (match.seq!==162 || action?.type!=='PLAY_CARDS' || action.cardIds.length!==1 ||
      action.cardIds[0]!==92 || match.state.currentTrickLastPlay?.baseRank!=='Q' ||
      match.state.seats[4].hand.map(c=>c.rank).join()!=='2,Q,10,10,10,10,3')
    throw Error('应拆对 Q 拦接风，保留四张 10 和 2');
}

// Keep seat 4's Q fixed. The next bot must find the K independently
// after reloading, even when it was the free lead's intended recipient.
export function counterCheckpoint(level:'expert'|'master') {
  const save=replayChoices(level,564,[...moves,[92]]);
  checkWindResponse(save.match);
  if (actor(save.match.state)!==5) throw Error('反压牌谱位置错误');
  return save;
}

export function checkCounterResponse(match:Match) {
  const last=match.state.currentTrickLastPlay;
  if (match.seq!==163 || last?.seat!==5 || last.baseRank!=='K' || last.totalCount!==1 ||
      match.state.seats[5].hand.map(c=>c.rank).join()!=='K,K,Q,Q,Q,8,8,8,8,8,3')
    throw Error('应拆 K 反压单 Q，保留对 K、三张 Q 和五张 8');
}
