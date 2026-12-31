import { trapCases, trapCheck } from './trapDuel.js';
import { pairCheckpoint, checkPairResponse } from './highPair.js';
import { guardCheckpoint, checkGuardResponse } from './guardThree.js';
import { teamCheckpoint, checkTeamResponse } from './teamFinish.js';
import { windCheckpoint, checkWindResponse, counterCheckpoint, checkCounterResponse } from './interceptWind.js';

// Both native hosts must run exactly the same positions and assertions.
export function botChecks() {
  const checks=(['expert','master'] as const).flatMap(level=>[
    {id:'highPair',level,save:pairCheckpoint(level),check:checkPairResponse,frame:'reply',label:'拆对 Q 接单 J'},
    {id:'guardThree',level,save:guardCheckpoint(level),check:checkGuardResponse,frame:'guard',label:'留小王护对 A'},
    {id:'interceptWind',level,save:windCheckpoint(level),check:checkWindResponse,frame:'wind',label:'拆对 Q 拦接风'},
    {id:'counterWind',level,save:counterCheckpoint(level),check:checkCounterResponse,frame:'counter',label:'拆 K 反压单 Q'},
  ]);
  checks.push({id:'teamFinish',level:'master',save:teamCheckpoint(),check:checkTeamResponse,
    frame:'team',label:'联邦已有人被闷，出大王接单 4'});
  return [...checks,...trapCases.map(trapCheck)];
}
