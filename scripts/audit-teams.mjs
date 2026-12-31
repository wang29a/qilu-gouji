// Keep the actual accepted actions on each side of a swap. Replay them
// through the current rules independently of the simulation's counters.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules } from '../packages/shared/src/index.ts';
import { tableName, trickCardLabel } from '../packages/table/src/tableLabels.ts';
import { writeTeamReview } from './duel-review.mjs';
import { moveCode } from '../packages/engine/scripts/probe.ts';
import { createAuditDir, freezeBots } from './freeze-bots.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'},isolate:{type:'boolean'},'burn-history':{type:'boolean'}}});
const [level='master',count='60',base='92537631']=positionals;
const n=Number(count);
assert(['expert','master'].includes(level));
assert(Number.isSafeInteger(n) && n>0 && Number.isSafeInteger(+base));
const dir=createAuditDir('teams',level);
console.log('验收目录',dir);
const meta={level,n,seedBase:+base,order:['new','old'],burnHistory:!!values['burn-history']};
const store=data=>writeFileSync(join(dir,'result.json'),JSON.stringify({...meta,...data},null,2));
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const counters=()=>({wins:[0,0],first:[0,0],trapped:[0,0],opened:[0,0],shutOut:[0,0],sweeps:[0,0]});

function describe(state,action) {
  const seat=state.turnSubState.actor, p=state.seats[seat];
  const play=action.type==='PLAY_CARDS'?(action.asBurn?'烧 ':'')+
    trickCardLabel(p.hand.filter(c=>action.cardIds.includes(c.id))):action.type==='PASS'?'过牌':'让牌';
  return {seat,name:tableName(p),play};
}

// Force just the first different move. Both continuations then use the
// same frozen candidate at all six seats, regardless of the swap.
function isolate(engine,state,action) {
  const actor=state.turnSubState.actor;
  const line=[];
  while (!state.settlement) {
    assert(line.length<2000);
    const seat=state.turnSubState.actor;
    if(line.length) action=engine.isPublicForcedPass(state)?{type:'PASS'}:engine.chooseBotAction(state,seat,level);
    line.push(describe(state,action));
    state=engine.applyAction(state,seat,action).state;
  }
  const ranks=state.seats.map(p=>p.finishRank),winner=state.settlement.winningTeam;
  assert.deepEqual([...ranks].sort(),[1,2,3,4,5,6]);
  assert.equal(winner,ranks[0]+ranks[2]+ranks[4]<=10?0:1);
  return {line,rank:ranks[actor],ranks,winner,traps:state.seats.map(p=>p.wasMenedBy)};
}

function verify(engine,row,totals) {
  const {i,seed,profiles,lead,games}=row;
  assert.equal(seed,Math.floor(engine.mulberry32(+base+i)()*1e9));
  assert.equal(lead,i%6);
  assert.deepEqual(profiles,botLineup([],engine.mulberry32(seed ^ 0x51494c55)));
  const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
  const initial=engine.createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:lead}).state;
  assert.deepEqual(games.map(g=>g.team),[0,1]);
  const split=games[0].actions.findIndex((a,j)=>!games[1].actions[j] || moveCode(a)!==moveCode(games[1].actions[j]));
  let change;
  for(const {team,actions,winner,ranks,traps} of games) {
    let s=initial;
    const line=[];
    const opened=[0,0];
    for(const [j,action] of actions.entries()) {
      const seat=s.turnSubState.actor;
      if(j===split) {
        const me=s.seats[seat];
        change??={i,seed,lead,step:j+1,seat,active:s.seats.filter(p=>!p.finishRank).map(p=>[p.seat,p.hand.map(c=>c.rank),tableName(p)]),
          last:s.currentTrickLastPlay?.cards.map(c=>c.rank),owner:s.currentTrickLastPlay?.seat,
          names:s.seats.map(p=>tableName(p)),sides:[],isolated:values.isolate?[]:undefined};
        assert.equal(change.seat,seat);
        const play=action.type==='PLAY_CARDS'?me.hand.filter(c=>action.cardIds.includes(c.id)).map(c=>c.rank):action.type;
        const side=Number(me.team!==team);
        change.sides[side]={play,rank:ranks[seat],ranks,winner,traps,line};
        if(change.isolated) change.isolated[side]=isolate(engine,s,action);
      }
      if(split!==-1 && j>=split) line.push(describe(s,action));
      const next=engine.applyAction(s,seat,action);
      for(const e of next.events) if(e.type==='POINT_OPENED') {
        const side=s.seats[e.seat].team;
        if(++opened[side]===3 && opened[1-side]===0) totals.shutOut[Number(1-side!==team)]++;
      }
      s=next.state;
    }
    assert.equal(s.settlement.winningTeam,winner);
    assert.deepEqual(s.seats.map(p=>p.finishRank),ranks);
    assert.deepEqual(s.seats.map(p=>p.wasMenedBy),traps);
    assert.deepEqual([...ranks].sort(),[1,2,3,4,5,6]);
    assert.equal(winner,ranks[0]+ranks[2]+ranks[4]<=10?0:1);
    totals.wins[Number(winner!==team)]++;
    for(const p of s.seats) {
      const side=Number(p.team!==team);
      totals.first[side]+=Number(p.finishRank===1);
      totals.opened[side]+=Number(p.openedPoint);
      totals.trapped[side]+=Number(p.wasMenedBy!==null);
    }

  }
  const [a,b]=games;
  if(!change) {
    assert.equal(a.actions.length,b.actions.length);
    assert.deepEqual(a.ranks,b.ranks);
    assert.deepEqual(a.traps,b.traps);
    return;
  }
  if(a.winner!==b.winner)totals.sweeps[a.winner]++;
  return change;
}

store({status:'RUNNING'});
try {
  const {current,baseline,frozen}=await freezeBots(dir,values.against,{burnHistory:meta.burnHistory});
  Object.assign(meta,{baseline,previousSHA256:digest(frozen),candidateSHA256:digest(current)});
  const engine=await import(pathToFileURL(current));
  async function run(start,length,control=false) {
    const path=join(dir,control?'control.jsonl':'pairs-'+start+'.jsonl');
    const args=['--import','tsx','packages/engine/scripts/paired.ts',control?current:frozen,
      level,String(length),base,String(start),'team',path,current];
    const {stdout}=await promisify(execFile)(process.execPath,args);
    const result=JSON.parse(stdout);
    const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows.length,length);
    const totals=counters(),cases=[];
    for(const [j,row] of rows.entries()) {
      assert.equal(row.i,start+j);
      const change=verify(engine,row,totals);
      if(control)assert.deepEqual(row.games[0].actions,row.games[1].actions);
      if(change)cases.push(change);
    }
    for(const [key,value] of Object.entries(totals))assert.deepEqual(value,result[key],key);
    return {totals,cases};
  }
  await run(0,Math.min(n,4),true);
  const jobs=[],size=Math.ceil(n/4);
  for(let i=0;i<n;i+=size) jobs.push(run(i,Math.min(size,n-i)));
  const blocks=await Promise.all(jobs);
  const totals=counters();
  for(const key of Object.keys(totals)) {
    totals[key]=[0,1].map(side=>blocks.reduce((v,b)=>v+b.totals[key][side],0));
  }
  const cases=blocks.flatMap(b=>b.cases);
  if(values.isolate) {
    meta.isolated=[0,0];
    for(const {isolated:[next,old],seat} of cases) {
      if(next.winner!==old.winner) meta.isolated[Number(next.winner!==seat%2)]++;
    }
  }
  writeFileSync(join(dir,'changes.json'),JSON.stringify(cases,null,2));
  assert.equal(totals.wins[0],n+totals.sweeps[0]-totals.sweeps[1]);
  console.log(writeTeamReview(dir,cases,meta,totals));
  store({status:'PASS',...totals,changed:cases.length});
  console.log(totals);
} catch (error) {
  store({status:'FAIL',error:String(error)});
  throw error;
}
