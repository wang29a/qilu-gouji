// A matched 2 x 2 experiment on seat zero. All policies, including the
// other five seats, share the very same game engine, rules and opening deal.
import assert from 'node:assert/strict';
import { pressureEngine } from './pressure-engine.mjs';
import { createHash } from 'node:crypto';
import { appendFileSync,readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { verifyPressure } from './verify-pressure.mjs';
import { createAuditDir } from './freeze-bots.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const [level='expert',size='120',start='15382201',...extra]=process.argv.slice(2);
const n=Number(size),seedBase=Number(start);
assert(['expert','master'].includes(level) && !extra.length && Number.isSafeInteger(n) && n>0 &&
  Number.isSafeInteger(seedBase) && seedBase>=0 && seedBase+n<=2**32,
  'pnpm qa:pressure <expert|master> [副数] [起始种子]');
const dir=createAuditDir('pressure',level);
console.log('验收目录',dir);
const snapshot=join(dir,'engine.mjs');
writeFileSync(snapshot,await pressureEngine());
const engine=await import(pathToFileURL(snapshot));
const {botLineup,BOT_PROFILES,rules,mulberry32,moveCode,pressLead,aggressive,
  createMatchState,chooseBotAction,applyAction,projectStateForSeat,isPublicForcedPass}=engine;
const meta={level,n,seedBase,sha256:createHash('sha256').update(readFileSync(snapshot)).digest('hex')};
const save=(status,fields)=>writeFileSync(join(dir,'result.json'),JSON.stringify({status,...meta,...fields},null,2));
const modes=['usual','lead','reply','both'];
const file=join(dir,'deals.jsonl');

// Reuse identical prefixes. Never branch until the physical actions differ.
function simulate(initial,ids) {
  const games={};
  function play(s,ids,tape) {
    while (!s.settlement) {
      assert(tape.length<2000 && s.phase==='PLAYING');
      const {actor,kind}=s.turnSubState;
      const basic=isPublicForcedPass(s)?{type:'PASS'}:chooseBotAction(s,actor,level);
      let move=basic;
      if(actor===0 && (kind==='LEAD'||kind==='NORMAL_CLOCKWISE')) {
        const lead=kind==='LEAD';
        const changed=lead ? pressLead(projectStateForSeat(s,0),basic) : aggressive(s,()=>basic,level);
        const enabled=ids.filter(id=>id & (lead?1:2));
        if (enabled.length && moveCode(changed)!==moveCode(basic)) {
          if (enabled.length===ids.length) move=changed;
          else {
            play(applyAction(s,actor,changed).state,enabled,[...tape,changed]);
            ids=ids.filter(id=>!enabled.includes(id));
          }
        }
      }
      tape.push(move);
      s=applyAction(s,actor,move).state;
    }
    const result={actions:tape,rank:s.seats[0].finishRank,won:s.settlement.winningTeam===0,
      opened:s.seats[0].openedPoint,trapped:s.seats[0].wasMenedBy!==null};
    for(const id of ids) games[modes[id]]=result;
  }
  play(initial,ids,[]);
  return games;
}

save('RUNNING',{completed:0});
try {
  for(let i=0;i<n;i++) {
    const seed=Math.floor(mulberry32(seedBase+i)()*1e9);
    const profiles=botLineup([],mulberry32(seed ^ 0x51494c55)).slice(0,6);
    const seats=profiles.map((id,seat)=>({seat,playerId:'local'+seat,nickname:BOT_PROFILES[id].nickname,isBot:seat!==0}));
    const lead=i%6;
    const initial=createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:lead}).state;
    const games=simulate(initial,[0,1,2,3]);
    if(i<6) for(const id of [0,1,2,3])
      assert.deepEqual(simulate(initial,[id])[modes[id]],games[modes[id]],'独立对局与共享前缀结果不一致');
    appendFileSync(file,JSON.stringify({i,seed,profiles,lead,games})+'\n');
    if((i+1)%24===0 || i+1===n) {
      save('RUNNING',{completed:i+1});
      console.log(i+1+'/'+n);
    }
  }
  save('RECORDED',{completed:n});
} catch(error) {
  save('FAIL',{error:String(error.stack)});
  throw error;
}
await verifyPressure(dir);
