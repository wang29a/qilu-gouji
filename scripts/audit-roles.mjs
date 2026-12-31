// Four tables per deal: baseline, only opponents changed, only partners
// changed, and both changed. Replay the baseline on each worker as a control.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createAuditDir, freezeBots } from './freeze-bots.mjs';
import { writeRoleReview } from './role-review.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'}}});
const [level='expert',n='120',base='95403714']=positionals;
assert(['expert','master'].includes(level));
assert(Number.isSafeInteger(+n) && +n>0 && Number.isSafeInteger(+base));
const dir=createAuditDir('roles',level);
console.log('验收目录',dir);
const store=data=>writeFileSync(join(dir,'result.json'),JSON.stringify(data,null,2));
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const meta={level,n:+n,seedBase:+base};
store({...meta,status:'RUNNING'});
try {
  const {current,baseline,frozen}=await freezeBots(dir,values.against);
  Object.assign(meta,{baseline,previousSHA256:digest(frozen),candidateSHA256:digest(current)});
  const modes=['rivals','allies','probe'];
  const data=await Promise.all(modes.map(async mode=>{
    async function run(compare,count,filename) {
      const args=['--import','tsx','packages/engine/scripts/paired.ts',compare,level,count,base,'0',mode,join(dir,filename),current];
      const {stdout}=await promisify(execFile)(process.execPath,args);
      return JSON.parse(stdout);
    }
    const same=await run(current,'6',mode+'-control.jsonl');
    assert.deepEqual(same.changed,{wins:[0,0],first:[0,0],moves:0});
    const result=await run(frozen,n,mode+'.jsonl');
    const rows=readFileSync(join(dir,mode+'.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
    assert.equal(rows.length,+n);
    assert.equal(result.changed.moves,rows.filter(r=>r.split).length);
    for(const [i,row] of rows.entries()){
      assert.equal(row.i,i);
      if(row.split)assert(row.split.seat!==0 && (mode==='probe'||row.split.seat%2===Number(mode==='rivals')));
      else {
        assert.deepEqual(row.pair[0],row.pair[1]);
        assert.deepEqual(row.teams[0],row.teams[1]);
      }
      for(const j of [0,1])assert.equal(row.pair[j].won,row.teams[j].rankSum<=10);
    }
    return {mode,result,rows};
  }));
  const [rivals,allies,both]=data;
  for(let i=0;i<+n;i++){
    const a=rivals.rows[i],b=allies.rows[i],c=both.rows[i];
    for(const x of [b,c]){
      for(const k of ['profiles','seed','lead'])assert.deepEqual(x[k],a[k]);
      for(const k of ['pair','teams'])assert.deepEqual(x[k][1],a[k][1]);
    }
    // With both policies active the first changed action must be the
    // earlier of the two isolated changes, including the physical IDs.
    const first=[a.split,b.split].filter(Boolean).sort((x,y)=>x.step-y.step)[0];
    assert.deepEqual(c.split,first);
  }
  const tables={};
  for(const {mode,result,rows} of [...data,{mode:'baseline',rows:rivals.rows}]) {
    const side=mode==='baseline'?1:0;
    const sum=fn=>rows.reduce((n,row)=>n+Number(fn(row.pair[side],row.teams[side])),0);
    const wins=sum(p=>p.won), first=sum(p=>p.rank===1);
    if(result){
      assert.equal(result.wins[0],wins);
      assert.equal(result.first[0],first);
      assert.equal(result.wins[0]-result.wins[1],result.changed.wins[0]-result.changed.wins[1]);
    }
    tables[mode]={wins,first,opened:sum(p=>p.opened),trapped:sum(p=>p.mened),teamPoints:sum((_,t)=>t.points),
      teamTraps:sum((_,t)=>t.trapped),swept:sum((_,t)=>t.swept),rankSum:sum((_,t)=>t.rankSum),changed:result?.changed};
  }
  console.log(writeRoleReview(dir,{...meta,tables}));
  store({...meta,status:'PASS',tables});
  console.table(tables);
} catch(e){
  store({...meta,status:'FAIL',error:e.stack});
  throw e;
}
