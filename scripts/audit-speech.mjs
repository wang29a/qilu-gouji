// Replay actual moves and compiled clip lengths on a deterministic sample
// clock. This measures the buffers submitted by the game, not speaker latency.
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createAuditDir } from './freeze-bots.mjs';
import { advance, deal, defaults, delay, viewFor } from '../apps/rust-mac/src/match.ts';

const {positionals,values}=parseArgs({allowPositionals:true,options:{
  against:{type:'string'},assets:{type:'string'},desktop:{type:'boolean'},mac:{type:'boolean'},
}});
const [count='24',base='15389364']=positionals;
if(values.mac)assert(+base===31043751,'Mac 播放检查需要固定牌谱 31043751');
assert(positionals.length<=2 && Number.isSafeInteger(+base) && Number.isSafeInteger(+count) && +count>0);
const root=fileURLToPath(new URL('../',import.meta.url));
const assets=resolve(values.assets??join(root,'apps/rust-mac/build/assets'));
const out=createAuditDir('speech','native');
console.log('验收目录',out);
const result={status:'RUNNING',count:+count,base:+base,assets,mobile:!values.desktop,policies:{},cases:[]};
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
save();
const lengths=new Map();
function length(name) {
  if(!lengths.has(name)) {
    const clip=readFileSync(join(assets,name+'.wav'));
    assert.equal(clip.readUInt16LE(22),1);
    assert.equal(clip.readUInt32LE(24),24000);
    assert.equal(clip.readUInt16LE(34),16);
    assert.equal(clip.readUInt32LE(40),clip.length-44);
    lengths.set(name,(clip.length-44)/2);
  }
  return lengths.get(name);
}
const counts=()=>({call:0,voice:0,pass:0});
function stats() {
  return {scheduled:counts(),interrupted:counts(),unstarted:counts(),overlaps:0,maxCallDelayMs:0,examples:[]};
}
function inspect(tracks,totals,changes,now,meta) {
  if(!changes)return;
  const updates=[];
  for(const [slot,parts] of changes.entries()) {
    if(parts==null)continue;
    for(const clip of tracks[slot]??[]) {
      if(clip.end<=now)continue;
      const key=clip.start>=now?'unstarted':'interrupted';
      totals[key][clip.kind]++;
      if(clip.kind==='call' && totals.examples.length<8)
        totals.examples.push({...meta,key,clip:clip.name,remainingMs:Math.round((clip.end-now)/24)});
    }
    tracks[slot]=[];
    let first=true;
    for(const [name,at,gain,trim] of parts) {
      assert(Number.isInteger(at) && at>=0 && gain>0 && Number.isInteger(trim) && trim>=0 && trim<length(name));
      const kind=name.match(/^(call|pass|voice)\d+$/)?.[1];
      if(!kind)continue;
      if(kind==='call' && first) {
        totals.maxCallDelayMs=Math.max(totals.maxCallDelayMs,at/24);
        first=false;
      }
      totals.scheduled[kind]++;
      updates.push({slot,name,kind,start:now+at,end:now+at+length(name)-trim});
    }
  }
  // Apply all cancellations first: lane order within a single frame is immaterial.
  for(const clip of updates) {
    for(const other of tracks.flat()) if(clip.start<other.end && other.start<clip.end)totals.overlaps++;
    tracks[clip.slot].push(clip);
  }
}
const scenarios=[
  {pace:1,animation:1,response:1200},
  {pace:2,animation:1,response:600},
  {pace:4,animation:2,response:260},
  {pace:4,animation:.75,response:260},
  {pace:1,animation:1,response:300},
];
try {
  const bundle=join(out,'current.mjs');
  await build({entryPoints:[join(root,'apps/rust-mac/src/audio.ts')],bundle:true,platform:'node',format:'esm',outfile:bundle});
  if(values.against) copyFileSync(values.against,join(out,'previous.mjs'));
  const policies=[];
  for(const label of values.against?['previous','current']:['current']) {
    const file=join(out,label+'.mjs');
    const code=await import(pathToFileURL(file).href);
    result.policies[label]=createHash('sha256').update(readFileSync(file)).digest('hex');
    policies.push({label,code});
  }
  const modes=scenarios.map(config=>({...config,...Object.fromEntries(policies.map(({label})=>[label,stats()]))}));
  for(let i=0;i<+count;i++) {
    const seed=+base+i;
    const match=deal({...defaults,decks:i%2?6:4},undefined,seed);
    const clocks=modes.map(mode=>({mode,now:0,tests:policies.map(({label,code})=>({
      director:new code.AudioDirector(),pref:code.preferences(),tracks:[],totals:mode[label],
    }))}));
    const moves=[];
    while(!match.state.settlement) {
      assert(match.seq<1600);
      const before=viewFor(match),events=[];
      for(const clock of clocks)clock.now+=delay(match,false,clock.mode.pace)||clock.mode.response;
      advance(match,undefined,events);
      const view=viewFor(match);
      for(const {mode,now,tests} of clocks) {
        let previous,oldTracks;
        for(const {director,pref,tracks,totals} of tests) {
          const mix=director.plan(view,events,match.seq,now,pref,true,false,false,
            before.turnSubState.kind==='GOUJI_OPPONENT',mode.animation,result.mobile,match.series.result,before);
          // Old builds replaced the complete buffer on any non-empty mix.
          const changes='tracks' in director?director.tracks:mix.length?[mix]:undefined;
          const clips=changes?.flat().filter(Boolean)??[];
          assert.equal(clips.length,mix.length,'送到播放器的片段数量不符');
          for(const part of mix)assert(clips.includes(part),'遗漏音频片段 '+part[0]);
          const calls=mix.filter(([name])=>name.startsWith('call')).map(([name])=>name);
          if(previous) assert.deepEqual(calls,previous,'报牌内容或数量改变');
          previous=calls;
          inspect(tracks,totals,changes,now*24,{seed,seq:match.seq,seat:before.turnSubState.actor,settled:!!view.settlement});
          if(i===0 && mode===modes[1]) {
            if(totals===mode.previous)oldTracks=changes;
            if(totals===mode.current && (changes || oldTracks)) moves.push({now,seq:match.seq,changes,oldTracks});
          }
        }
      }
    }
    if(i===0)writeFileSync(join(out,'timeline.json'),JSON.stringify(moves));
  }
  result.cases=modes;
  for(const mode of modes) {
    assert.equal(mode.current.overlaps,0,'出现人声叠播');
    assert(mode.current.scheduled.call>0 && mode.current.scheduled.pass>0);
    if(mode.previous) {
      const losses=t=>t.interrupted.call+t.unstarted.call;
      assert(losses(mode.current)<=losses(mode.previous),'截断或丢失的报牌增多');
    }
    console.log(mode.pace,mode.animation,mode.response,mode.current.scheduled.call,mode.current.interrupted.call,mode.current.unstarted.call);
  }
  if(values.mac) {
    const mac=join(root,'apps/rust-mac'),probe=join(out,'speech');
    execFileSync('swiftc',['-D','QILU_SPEECH_TEST','Mac.swift','TurnMixer.swift','bench/Speech.swift','-o',probe],{cwd:mac});
    result.playback=execFileSync(probe,[assets,out],{encoding:'utf8'}).trim();
    console.log(result.playback);
  }
  result.status='PASS';
} catch(error) {
  result.status='FAIL';
  result.error=String(error.stack??error);
  throw error;
} finally { save(); }
