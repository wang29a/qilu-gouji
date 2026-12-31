// Blind paired replay of the two observed choices. The same frozen policy
// plays every subsequent seat, including the opposing team.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, Worker, workerData, parentPort } from 'node:worker_threads';
import { BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules } from '../packages/shared/src/index.ts';
import { canSwingRound } from '../packages/engine/src/bot/partnership.ts';
import { moveCode } from '../packages/engine/scripts/probe.ts';
import { createAuditDir } from './freeze-bots.mjs';
import { readPrefix, publicPosition, replayPrefix, sampleDeals, trial, describe } from './alternate-deals.mjs';
import { writeWorldReview } from './world-review.mjs';

const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2));
const splitAt=games=>games[0].actions.findIndex((m,j)=>!games[1].actions[j] || moveCode(m)!==moveCode(games[1].actions[j]));
const resultOf=(lines,team)=>lines.map(l=>Number(l.winner===team)).join('');
const totals=()=>({'00':0,'01':0,'10':0,'11':0});

async function inspect({dir,source,level,n,base,seedBase,limit,screen,candidateSHA256,previousSHA256},rows) {
  const load=async(file,hash)=>{
    const path=join(source,file);
    assert.equal(digest(path),hash,'换边引擎快照已变动');
    return import(pathToFileURL(path));
  };
  const engine=await load('candidate.mjs',candidateSHA256);
  const old=await load('frozen.mjs',previousSHA256);
  const summaries=[];
  for(const {row,change} of rows) {
    const {i,seed,profiles,lead,games}=row;
    assert.equal(seed,Math.floor(engine.mulberry32(seedBase+i)()*1e9));
    const moves=games[0].actions;
    const step=splitAt(games);
    assert.equal(change.step,step+1);
    assert.deepEqual(profiles,botLineup([],engine.mulberry32(seed ^ 0x51494c55)));
    const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
    const initial=engine.createMatchState({seed,matchId:String(seed),rules,firstLeadSeat:lead,seats}).state;
    const prefix=readPrefix(engine,initial,moves.slice(0,step));
    const {state}=prefix;
    const {actor:seat,kind}=state.turnSubState;
    const team=seat%2;
    const active=state.seats.filter(p=>p.finishRank===null);
    assert.equal(seat,change.seat);
    assert.equal(active.length,change.active.length);
    assert(state.luanChanActive && ['LEAD','NORMAL_CLOCKWISE'].includes(kind));
    const actions=[games[team].actions[step],games[1-team].actions[step]];
    const plays=actions.map(m=>describe(m,state.seats[seat].hand));
    assert.deepEqual(plays,change.isolated.map(x=>x.line[0].play));
    const checkChoice=s=>{
      for(const [j,policy] of [engine,old].entries()) {
        const choice=engine.isPublicForcedPass(s)?{type:'PASS'}:policy.chooseBotAction(s,seat,level);
        assert.equal(moveCode(choice),moveCode(actions[j]),'换暗牌改变了出手选择 '+seed+' '+j);
      }
    };
    checkChoice(state);
    const actual=trial(engine,state,actions,level);
    for(const [side,line] of actual.lines.entries()) {
      for(const key of ['winner','ranks','traps']) assert.deepEqual(line[key],change.isolated[side][key]);
      assert.equal(line.moves.length,change.isolated[side].line.length);
    }
    const info=publicPosition(initial,prefix);
    const start={...info.start,seats:initial.seats};
    assert.deepEqual(replayPrefix(engine,info,start).state?.seats,state.seats);
    const summary={i,seed,step:step+1,seat,team,plays,names:change.names,active:active.length,
      counts:info.counts,remaining:active.reduce((a,p)=>a+p.hand.length,0),swing:canSwingRound(state.seats),
      owner:state.currentTrickLastPlay?.seat,last:change.last,actorHand:state.seats[seat].hand.map(c=>c.rank),
      actual:resultOf(actual.lines,team),groups:[]};
    const trials=[{mode:'actual',...actual}];
    const shuffleSeed=(base+Math.imul(i,2654435761))>>>0;
    for(const {states,...group} of sampleDeals(engine,info,n,shuffleSeed,limit,screen)) {
      const frequencies=new Set();
      group.tally=totals();
      for(const s of states) {
        // Check the actor cannot tell when the unseen hands change, before
        // forcing the two observed actions and comparing final settlements.
        checkChoice(s);
        const record=trial(engine,s,actions,level);
        group.tally[resultOf(record.lines,team)]++;
        frequencies.add(JSON.stringify(s.seats.map(p=>p.hand.map(c=>c.rank))));
        trials.push({mode:group.mode,...record});
      }
      group.kept=states.length;
      group.distinctRanks=frequencies.size;
      if(group.mode==='exact') assert(group.kept>0,'穷举遗漏原局');
      summary.groups.push(group);
    }
    writeFileSync(join(dir,'deal-'+i+'.json'),JSON.stringify({summary,shuffleSeed,trials}));
    summaries.push(summary);
  }
  return summaries;
}

function report(rows) {
  const summary={positions:rows.length,swing:rows.filter(c=>c.swing).length,actual:totals(),buckets:{}};
  for(const row of rows) {
    summary.actual[row.actual]++;
    for(const b of row.groups) {
      const bucket=summary.buckets[b.mode]??={positions:0,empty:0,attempts:0,turn:0,events:0,kept:0,
        distinctRanks:0,reasons:{},tally:totals(),leans:totals(),reversals:0};
      bucket.positions++;
      for(const [r,v] of Object.entries(b.reasons)) bucket.reasons[r]=(bucket.reasons[r]??0)+v.count;
      for(const k of ['attempts','turn','events','kept','distinctRanks']) bucket[k]+=b[k];
      for(const key of Object.keys(bucket.tally)) bucket.tally[key]+=b.tally[key];
      if(!b.kept){bucket.empty++;continue;}
      const gain=b.tally['10'],loss=b.tally['01'];
      if(gain && loss) bucket.reversals++;
      bucket.leans[gain>loss?'10':loss>gain?'01':gain?'11':'00']++;
    }
  }
  return summary;
}

async function main(){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    screen:{type:"boolean"},seed:{type:'string',multiple:true},batches:{type:'string',default:'5'},
  }});
  const [path,budget='16',sampleSeed='36291857']=positionals;
  assert(path && positionals.length<=3,'pnpm qa:worlds <带 --isolate 的换边验收目录> [每组次数] [另洗种子] [--seed 牌序]');
  const source=resolve(path),n=Number(budget),base=Number(sampleSeed),limit=Number(values.batches);
  assert(Number.isSafeInteger(n) && n>0 && n<=512);
  assert(Number.isSafeInteger(limit) && limit>0 && limit<=32768 && n*limit<=1048576);
  assert(Number.isSafeInteger(base) && base>=0 && base<2**32);
  const meta=read(join(source,'result.json'));
  assert(meta.status==='PASS' && ['expert','master'].includes(meta.level) && meta.isolated,'请提供已通过的 --isolate 牌谱');
  const {level,candidateSHA256,previousSHA256}=meta;
  const dir=createAuditDir('worlds',level);
  console.log('验收目录',dir);
  const config={source,level,seedBase:meta.seedBase,n,base,limit,screen:!!values.screen,candidateSHA256,previousSHA256,seeds:values.seed?.map(Number)};
  const store=(status,fields={})=>save(join(dir,'result.json'),{status,...config,...fields});
  store('RUNNING');
  try {
    const changes=read(join(source,'changes.json'));
    const byIndex=new Map(changes.map(c=>[c.i,c]));
    assert.equal(byIndex.size,meta.changed);
    const seen=new Set(), selected=[], hashes={'changes.json':digest(join(source,'changes.json'))};
    for(const file of readdirSync(source).filter(f=>/^pairs-\d+\.jsonl$/.test(f)).sort()){
      hashes[file]=digest(join(source,file));
      for(const row of readFileSync(join(source,file),'utf8').trim().split('\n').map(JSON.parse)) {
        assert(Number.isInteger(row.i) && row.i>=0 && row.i<meta.n && !seen.has(row.i));
        seen.add(row.i);
        assert.equal(row.lead,row.i%6);
        assert.deepEqual(row.games.map(g=>g.team),[0,1]);
        const change=byIndex.get(row.i);
        assert.equal(splitAt(row.games)!==-1,!!change);
        if(!change) {
          assert.equal(row.games[0].actions.length,row.games[1].actions.length);
          continue;
        }
        assert.equal(row.seed,change.seed);
        if(![3,4].includes(change.active.length) || (config.seeds && !config.seeds.includes(row.seed)))continue;
        selected.push({row,change});
      }
    }
    assert.equal(seen.size,meta.n);
    if(config.seeds) for(const seed of config.seeds) assert(selected.some(p=>p.row.seed===seed),'找不到该三家或四家分歧 '+seed);
    assert(selected.length,'没有可核对的三家或四家分歧');
    Object.assign(config,{deals:seen.size,changed:changes.length,selected:selected.length,hashes});
    save(join(dir,'input.json'),selected.map(({row,change})=>({i:row.i,seed:row.seed,step:change.step})));
    store('RUNNING');
    const workers=Math.min(4,selected.length);
    const batches=Array.from({length:workers},()=>[]);
    selected.sort((a,b)=>a.row.i-b.row.i).forEach((pair,j)=>batches[j%workers].push(pair));
    const blocks=await Promise.allSettled(batches.map(rows=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL(import.meta.url),{workerData:{config:{...config,dir},rows}});
      let result;
      worker.once('message',data=>{ result=data; });
      worker.once('error',reject);
      worker.once('exit',code=>code || !result ? reject(Error('复核进程退出 '+code)) : resolve(result));
    })));
    for(const item of blocks) if(item.status==='rejected')throw item.reason;
    const rows=blocks.flatMap(item=>item.value).sort((a,b)=>a.i-b.i);
    assert.equal(rows.length,selected.length);
    const summary=report(rows);
    save(join(dir,'cases.json'),rows);
    console.log(writeWorldReview(dir,rows,config));
    store('PASS',summary);
    console.log(summary);
  } catch(error) {
    store('FAIL',{error:String(error.stack??error)});
    throw error;
  }
}

if(isMainThread)await main();
else parentPort.postMessage(await inspect(workerData.config,workerData.rows));
