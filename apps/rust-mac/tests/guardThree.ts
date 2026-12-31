import { actor, type Match } from '../src/match.js';
import { replayChoices } from './highPair.js';

// These are accepted inputs, including the manual seat and collapsed
// passes. The tested decision is the next one, independent of bot drift.
const moves = [
  [116],[12],[72],[135],[],[],[87],[48],[],[118,172],[22,77],[],
  [80,134],[29,83],[40,203],[47,49],[],[117,171],[71,181],[43,149],[46,99],[],[59],[179],
  [51],[52],[],[18,125,126,127],[91,92,145,200],[],[62,65],[],[95,150],[45,101],[103,104],[],
  [63,119,170,173],[32,142,195,197],[41,42,97,148],[],[69],[30],[153],[],[],[158],[],[183],
  [196],[38],[105],[214],[],[94,202,204],[],[],[4],[73],[],[],
  [],[],[212],[],[25,27,79,189],[31,138,139,191],[34,88,141,194],[39,93,198,199],[],[58],[],[185],
  [],[],[],[],[],[192],[96],[],[],[],[],[],
  [6],[21],[],[],[],[],[],[33,35,86,89,140,143],[],[5],[64],[70],
  [],[],[],[129],[],[],[],[],[],[15,67,175,177],[16,17,19,124],[26,78,133,188],
  [],[],[],[],[75,182,184],[28,85,136],[154,206,207],[],[215,151,205],[],[55],[],
  [90],[],[],[152],[],[],[],[102],[],[13,14,120,176],[],[23,128,130,131],
  [],[],[82,84,137,190],[],[],[],[180],[208],[],[],[],[],
  [107,146,201],[],[3],[],[144],[98],[],[],[161],[],[54],[7],
  [193],[50],[],
];

export function guardCheckpoint(level:'expert'|'master') {
  const save=replayChoices(level,255,moves);
  const {state:s,seq,tape}=save.match;
  const last=s.currentTrickLastPlay;
  if (seq!==159 || tape?.actions.length!==163 || actor(s)!==3 ||
      last?.baseRank!=='2' || last.totalCount!==1 || s.seats[3].hand.map(c=>c.rank).join()!=='SJ,A,A,3')
    throw Error('护三牌谱位置错误');
  return save;
}

export function checkGuardResponse(match:Match) {
  if (match.seq!==160 || match.tape?.actions[163]?.type!=='PASS' ||
      match.state.seats[3].hand.map(c=>c.rank).join()!=='SJ,A,A,3')
    throw Error('应让过单 2，留下小王护对 A');
}
