import { actor, type Match } from '../src/match.js';
import { replayChoices } from './highPair.js';

// Same 114 accepted steps on both hosts. Seat 4 is already trapped.
// A pass and the big joker can both look good for seat 2 alone.
const moves = [
  [62,64],[21,182],[31,139],[40,42],[46,155],[49,104],[],[65,116],[122,176],[87,141],[41,97],[45,158],
  [],[174],[201],[44],[50],[],[77],[191],[197],[144],[48],[214],
  [],[63,117,119,172],[25,79,80,187],[95,96,150,151],[],[7],[102],[],[70,124,180,181],[37,91,147,198],[47,98,99,100],[],
  [6],[133],[156],[],[23,76,184],[26,27,81],[90,93,199],[],[5],[175],[131],[],
  [],[135],[200],[103],[],[17,71,72],[],[28,83,190],[],[],[],[],
  [],[20,75,128,129,130,185],[86,140,142,143,194,195],[36,39,92,146,159,212],[],[152,206,208,209],[],[4],[170],[],[],[19],
  [24],[193],[51],[],[13,14,15,67,68,177],[],[],[],[],[],[125,126,127],[34,88,89],
  [],[],[149,205,105],[],[16,18,73,178,179],[],[],[],[],[85,137],[33,35],[38,145],
  [202,204],[],[],[106],[161],[],[66,69,120],[132,134,186],[],[29,82,138],[],[],
  [],[154,207],[],[58],[],[],
];

export function teamCheckpoint() {
  const save=replayChoices('master',43,moves);
  const {state:s,seq,tape}=save.match;
  const last=s.currentTrickLastPlay;
  if (seq!==114 || tape?.actions.length!==119 || actor(s)!==2 || s.seats[4].finishRank!==6 ||
      last?.seat!==5 || last.baseRank!=='4' || last.totalCount!==1 ||
      s.seats[2].hand.map(c=>c.rank).join()!=='BJ,3') throw Error('联邦残局牌谱位置错误');
  return save;
}

export function checkTeamResponse(match: Match) {
  const move=match.tape?.actions[119];
  if (match.seq!==115 || move?.type!=='PLAY_CARDS' || move.asBurn ||
      move.cardIds.length!==1 || move.cardIds[0]!==53 || match.state.currentTrickLastPlay?.baseRank!=='BJ' ||
      match.state.seats[2].hand.map(c=>c.rank).join()!=='3') throw Error('应出大王接单 4');
}
