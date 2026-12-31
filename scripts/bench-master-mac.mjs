// Compare decision latency in JavaScriptCore or Android QuickJS, excluding
// position setup, UI animation, JSON encoding and the deliberate AI pause.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { BOT_PROFILES,botLineup,PRESET_SHANDONG_BIESAN as rules } from '../packages/shared/src/index.ts';
import { moveCode } from '../packages/engine/scripts/probe.ts';
import { writeTimingReview } from './timing-review.mjs';
import { createAuditDir, freezeBots } from './freeze-bots.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {positionals,values}=parseArgs({allowPositionals:true,options:{
  level:{type:'string',default:'master'},duels:{type:'boolean',default:false},
  'burn-history':{type:'boolean',default:false},
  against:{type:'string'},intermediate:{type:'string'},identical:{type:'boolean'},android:{type:'boolean'},
}});
const [n='12',base='701125']=positionals;
assert(process.platform==='darwin' && Number.isSafeInteger(+n) && +n>0 && Number.isSafeInteger(+base));
const {level,duels,android=false}=values;
assert(['expert','master'].includes(level));
const dir=createAuditDir(android?'timing-android':'timing',level);
console.log('验收目录',dir);
const runtime=android?'Android 15 模拟器 · QuickJS':'Mac · JavaScriptCore';
const burnHistory=values['burn-history'];
const save=data=>writeFileSync(join(dir,'result.json'),JSON.stringify({n:+n,seedBase:+base,level,duels,runtime,burnHistory,...data},null,2));
async function measureAndroid(input,engines) {
  const {privateEmulator}=await import('../apps/android/qa-emulator.mjs');
  execFileSync('bash',['-ec','source toolchain.sh && cargo build --locked --release --target aarch64-linux-android --example measure'],
    {cwd:'apps/android',stdio:'inherit'});
  const device=await privateEmulator(dir);
  try {
    await device.boot();
    assert.equal(device.shell('getprop ro.build.version.sdk'),'35');
    assert.equal(device.shell('getprop ro.product.cpu.abi'),'arm64-v8a');
    const exe='apps/android/target/aarch64-linux-android/release/examples/measure';
    const files=[exe,input,...engines].map((path,i)=>{
      const dest='/data/local/tmp/benchmark-'+i;
      device.adb('push',path,dest);
      return dest;
    });
    device.shell('chmod 700 '+files[0]);
    return device.timed(600000,'exec-out',...files);
  } finally {
    await device.close();
  }
}
save({status:'RUNNING'});
try {
  const {current,baseline,frozen}=await freezeBots(dir,values.against,{burnHistory});
  const files=[frozen,...(values.intermediate?[resolve(values.intermediate)]:[]),current];
  const sha256=files.map(file=>createHash('sha256').update(readFileSync(file)).digest('hex'));
  const engines=[];
  for (const [i,file] of files.entries()) {
    const outfile=join(dir,'policy-'+i+'.js');
    await build({stdin:{contents:"import './apps/rust-mac/src/match.ts'; export { chooseBotAction } from "+JSON.stringify(file)+"; export const level="+JSON.stringify(level),
      resolveDir:process.cwd()},bundle:true,format:'iife',globalName:'Bot',outfile});
    engines.push(outfile);
  }
  const {createMatchState,applyAction,chooseBotAction,isPublicForcedPass,mulberry32}=await import(pathToFileURL(current));
  const positions=[];
  for (let i=0;i<+n;i++) {
    const seed=Math.floor(mulberry32(+base+i)()*1e9);
    const profiles=botLineup([],mulberry32(seed ^ 0x51494c55));
    const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
    let {state:s}=createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:i%6});
    for (let step=0;!s.settlement;step++) {
      assert(step<2000);
      const seat=s.turnSubState.actor;
      const forced=isPublicForcedPass(s);
      const active=s.seats.filter(p=>p.finishRank===null);
      if (!forced && (!duels || active.length===2 && active[0].team!==active[1].team) &&
          active.reduce((n,p)=>n+p.hand.length,0)<=42) positions.push(s);
      // The host policy is fixed for all candidates so the comparisons
      // include exactly the same states even if an earlier move differs.
      const action=forced ? {type:'PASS'} : chooseBotAction(s,seat,'expert');
      s=applyAction(s,seat,action).state;
    }
  }
  assert(positions.length>0);
  const input=join(dir,'positions.json'),exe=join(dir,'measure');
  writeFileSync(input,JSON.stringify(positions));
  if(!android) execFileSync('swiftc',['-O','apps/rust-mac/bench/Master.swift','-o',exe]);
  const file=join(dir,'timing.jsonl');
  const raw=android ? await measureAndroid(input,engines) : execFileSync(exe,[input,...engines],{maxBuffer:128e6});
  writeFileSync(file,raw);
  const rows=readFileSync(file,'utf8').trim().split('\n').map(row=>JSON.parse(row));
  assert.equal(rows.length,positions.length*engines.length);
  const matrix=engines.map((_,id)=>rows.filter(row=>row.engine===id));
  const stats=matrix.map((runs,id)=>{
    assert.equal(runs.length,positions.length);
    runs.forEach((r,i)=>assert(r.index===i && r.ns>0));
    const changed=runs.filter((r,i)=>moveCode(r.action)!==moveCode(matrix[0][i].action)).length;
    if (values.identical || (values.intermediate && id===1)) assert.equal(changed,0);
    const times=runs.map(r=>r.ns/1e6).sort((a,b)=>a-b);
    const quantile=q=>times[Math.ceil(times.length*q)-1];
    return {id,changed,mean:times.reduce((a,b)=>a+b)/times.length,p50:quantile(.5),p95:quantile(.95),p99:quantile(.99),max:times.at(-1)};
  });
  console.log(writeTimingReview(dir,positions,stats,matrix,level,duels,runtime));
  save({status:'PASS',baseline,sha256,intermediate:values.intermediate,positions:positions.length,unit:'ms',stats});
  console.log(positions.length);console.table(stats);
} catch(error) {
  save({status:'FAIL',error:String(error)});
  throw error;
}
