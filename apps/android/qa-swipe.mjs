// Replay identical Android swipe samples through QuickJS on a private AVD.
// Compare every visible frame and the persisted physical card IDs, even
// when only a subset of a long swipe requires a new GPU submission.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createAuditDir } from '../../scripts/freeze-bots.mjs';
import { fixtureSave } from '../rust-mac/tests/fixture.ts';
import { privateEmulator } from './qa-emulator.mjs';

process.chdir(fileURLToPath(new URL('../../',import.meta.url)));
const {values}=parseArgs({options:{against:{type:'string'}}});
const out=createAuditDir('android','swipe');
console.log('验收目录',out);
const apk='apps/android/dist/QiluGouji-1.2.0-preview-arm64.apk';
const paths=values.against?[resolve(values.against),apk]:[apk];
const saved=JSON.parse(fixtureSave(true));
function trace(name,path,ids,wide=false) {
  const [w,h]=wide?[1820,796]:[840,1776];
  const steps=[];
  function send(kind,x=0,y=0) {
    const raw=kind==='load'?JSON.stringify({...saved,scene:wide?1:0,muted:true}):'';
    steps.push([kind,w,h,x,y,raw,[0,0,0,44],1000+steps.length*9,350/160,true]);
  }
  send('load');
  send('key:enter');
  send('down',...path[0]);
  for(let i=1;i<path.length;i++) {
    const [a,b]=path[i-1], [x,y]=path[i];
    for(let j=1;j<=48;j++)send('drag',Math.round(a+(x-a)*j/48),Math.round(b+(y-b)*j/48));
  }
  send('up',...path.at(-1));
  send('suspend');
  return {name,steps,ids};
}
const first=[269,103,319,98,99,100,155,314,315,41,94,311];
const suite=[
  trace('row',[[48,1226],[696,1226]],first),
  trace('reverse',[[48,1226],[696,1226],[340,1226]],first.slice(0,6)),
  trace('cross',[[118,1226],[405,1226],[495,1320],[550,1414]],[103,319,98,99,100,155,314,30,31,85,126]),
  trace('wide',[[350,554],[1340,554]],[319,98,99,100,155,314,315,41,94,311,93,253,254,306,307,34,143,249],true),
];
const result={status:'RUNNING',engines:[],summary:[]};
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
const hash=b=>createHash('sha256').update(b).digest('hex');
const input=join(out,'swipes.json');
writeFileSync(input,JSON.stringify(suite));
save();
let device;
try {
  const modules=paths.map((file,i)=>{
    const js=join(out,'game-'+i+'.js');
    const copy=join(out,'game-'+i+'.apk');
    copyFileSync(file,copy);
    const data=execFileSync('unzip',['-p',copy,'assets/game.js'],{maxBuffer:4e6});
    writeFileSync(js,data);
    result.engines.push({file,apk:hash(readFileSync(copy)),js:hash(data)});
    return js;
  });
  execFileSync('bash',['-ec','source toolchain.sh && cargo build --locked --release --target aarch64-linux-android --example swipe'],
    {cwd:'apps/android',stdio:'inherit'});
  device=await privateEmulator(out);
  await device.boot();
  const exe='apps/android/target/aarch64-linux-android/release/examples/swipe';
  const files=[exe,input,...modules].map((file,i)=>{
    const dest='/data/local/tmp/swipe-'+i;
    device.adb('push',file,dest);
    return dest;
  });
  device.shell('chmod 700 '+files[0]);
  const stream=device.timed(180000,'exec-out',...files).toString();
  writeFileSync(join(out,'trace.jsonl'),stream);
  const lines=stream.trim().split('\n').map(s=>JSON.parse(s));
  function timing(drag) {
    const ms=drag.map(l=>l.ns/1e6).sort((a,b)=>a-b);
    const avg=key=>drag.reduce((s,d)=>s+d[key],0)/drag.length;
    return {samples:ms.length,skipped:drag.filter(l=>l.skip).length,
      mean:avg('ns')/1e6,p50:ms[Math.floor(ms.length*.5)],p95:ms[Math.floor(ms.length*.95)],meanBytes:avg('bytes')};
  }
  for(const item of suite) {
    const cases=lines.filter(l=>l.name===item.name);
    const runs=modules.map((_,i)=>cases.filter(l=>l.engine===i));
    let reference;
    for(const [engine,run] of runs.entries()) {
      assert.equal(run.length,item.steps.length*8);
      assert.equal(run.filter(l=>l.type==='suspend').length,8);
      for(const l of run)if(l.type==='suspend')assert.deepEqual(l.ids,item.ids);
      const visible=run.map(({step,skip,haptic,ops})=>[step,skip,haptic,ops?hash(JSON.stringify(ops)):null]);
      if(reference)assert.deepEqual(visible,reference,item.name+' 绘制或触感变化');
      reference=visible;
      // Exclude the first run that collects complete drawing instructions.
      const drag=run.filter(l=>l.pass>0 && l.type==='drag');
      const summary={name:item.name,engine,...timing(drag)};
      result.summary.push(summary);
      console.log(JSON.stringify(summary));
    }
  }
  result.total=modules.map((_,i)=>timing(lines.filter(l=>l.engine===i && l.pass>0 && l.type==='drag')));
  const quiet=lines.filter(l=>l.engine===modules.length-1 && l.type==='drag' && l.skip);
  assert(quiet.length>0 && quiet.every(l=>l.bytes<=32),'选牌未变时仍在传输完整牌桌');
  console.log('总计',JSON.stringify(result.total));
  result.status='PASS';
} catch(error) {
  result.status='FAIL'; result.error=String(error.stack??error);
  throw error;
} finally {
  save();
  if(device)await device.close();
}
