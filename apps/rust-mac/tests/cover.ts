import { isPublicForcedPass } from '@gouji/engine';
import { actor, advance, deal, defaults, type Match } from '../src/match.js';

// Frozen deal 30, through the penultimate action. [] is a pass. There are
// no yields or burns in this recording. Only a single 3 remains to play.
// UI checks must not constrain future changes to bot strategy.
const plays: number[][] = [
  [63,117], [70,124], [24,134], [30,193], [98,99], [], [58], [85], [44], [51],
  [106], [], [175], [198], [], [], [], [], [43], [48],
  [], [], [119,170], [66,69], [36,200], [41,151], [45,46], [], [], [59],
  [], [173], [32], [49], [], [], [62,118,171,172], [29,84,190,192], [100,152,154,155], [],
  [], [15,120,176], [95,148,205], [47,101,153], [], [], [6], [131], [140], [],
  [], [], [], [209], [50], [], [], [17,180], [93,199], [42,96],
  [105,214], [], [18,19,178], [25,78,80], [86,87,194], [], [], [37,91,144], [], [16,73,179],
  [26,81,188], [], [], [], [], [89,197,156], [39,90,92], [], [], [34,141,195,53],
  [], [107,210,146,201], [], [0], [189], [], [83], [], [], [143],
  [], [], [], [], [21,185], [], [], [202,204], [206,207], [102,159],
  [], [7], [183], [], [], [133], [82], [145], [], [],
  [], [], [184], [], [], [], [136], [208], [], [104],
  [], [28,31,137,138,139,191], [], [4], [181], [], [], [], [], [33,35,88,142,196],
  [], [], [], [], [5], [], [], [], [], [12,14,123,174,177],
  [71,72,125,126,127], [], [], [], [22,23,130,182,52], [], [], [], [], [215,211,149,203],
  [], [], [], [], [1], [], [], [40], [212], [],
  [], [], [20,74,76,128], [], [], [], [213,79,132,135,186], [], [94,97,157,158,161], [],
  [], [27], [], [], [187], [150], [], [], [103], [160],
  [], [64,65,116], [], [13,67,68,121,122], [], [75,77,129], [], [38,147], [],
];

export function coverRound() {
  const match = deal({...defaults,level:'master'},undefined,30);
  let hand: Match | undefined;
  while (match.tape!.actions.length < plays.length) {
    const seat=actor(match.state);
    if (seat===null) throw Error('演示牌谱提前结束');
    if (!hand && seat===0 && (match.state.previousTrick?.length??0)>=5) hand=structuredClone(match);
    const index=match.tape!.actions.length;
    const ids=plays[index];
    const action=ids.length ? {type:'PLAY_CARDS' as const,cardIds:ids} : {type:'PASS' as const};
    advance(match,isPublicForcedPass(match.state)?undefined:action,undefined,seat);
    // The native host may bundle forced passes into the preceding turn.
    for (let i=index;i<match.tape!.actions.length;i++) {
      const step=match.tape!.actions[i];
      if (step.type==='PASS' && plays[i].length) throw Error('演示牌谱过牌不符 '+i);
    }
  }
  if (!hand) throw Error('缺少上一轮回看局面');
  const last=structuredClone(match);
  advance(match);
  if (!match.state.settlement || match.state.moment?.kind!=='护三') throw Error('护三牌谱未正确结算');
  return {hand,last,match};
}
