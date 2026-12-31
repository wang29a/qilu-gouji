import { createAuditDir, freezeBots } from './freeze-bots.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { diagnose } from './rival-cases.mjs';
import { writeRivalReview } from './rival-review.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'}}});
const [level='expert',count='120',base='48136573']=positionals;
assert(positionals.length<=3,'pnpm qa:rivals <expert|master> [副数] [种子基数] [--against 引擎快照]');
assert(['expert','master'].includes(level));
assert(Number.isSafeInteger(+count) && +count>=1 && Number.isSafeInteger(+base));
const dir=createAuditDir('rivals',level);
console.log('验收目录',dir);
const {baseline,current,frozen}=await freezeBots(dir,values.against);
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const input={level,count:+count,seedBase:+base,baseline,candidateSHA256:digest(current),previousSHA256:digest(frozen)};
const save=(status,data)=>writeFileSync(join(dir,'result.json'),JSON.stringify({status,...input,...data},null,2));
const file=join(dir,'pairs.jsonl');
function run(policy,n,output) {
  const args=['--import','tsx','packages/engine/scripts/paired.ts',policy,level,String(n),base,'0','rivals'];
  args.push(output??'',current);
  return JSON.parse(execFileSync(process.execPath,args,{encoding:'utf8'}));
}
save('RUNNING');
try {
  // Null control catches accidental seat, deal, policy or first-lead changes.
  const same=run(current,6);
  assert.deepEqual(same.changed,{wins:[0,0],first:[0,0],moves:0});
  const result=run(frozen,+count,file);
  const pairs=readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(pairs.length,+count);
  for (const i of [0,1]) {
    assert.equal(result.wins[i],pairs.filter(row=>row.pair[i].won).length);
    assert.equal(result.first[i],pairs.filter(row=>row.pair[i].rank===1).length);
    assert.equal(result.trapped[i],pairs.filter(row=>row.pair[i].mened).length);
    assert.equal(result.opened[i],pairs.filter(row=>row.pair[i].opened).length);
  }
  assert.equal(result.changed.moves,pairs.filter(row=>row.split).length);
  assert.equal(result.wins[0]-result.wins[1],result.changed.wins[0]-result.changed.wins[1]);
  const cases=await diagnose(dir,result,pairs);
  console.log(writeRivalReview(dir,[cases]));
  save('PASS',{same,result,branches:cases.summary});
  console.log(JSON.stringify(result));
} catch(error) {
  save('FAIL',{error:String(error.stack??error)});
  throw error;
}
