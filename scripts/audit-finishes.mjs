// Follow the baseline game. At each changed approach to the reserved 3,
// replay just that decision, then switch all six seats back to the baseline.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules } from '../packages/shared/src/index.ts';
import { moveCode } from '../packages/engine/scripts/probe.ts';
import { trickCardLabel, tableName } from '../packages/table/src/tableLabels.ts';
import { createAuditDir, freezeBots } from './freeze-bots.mjs';
import { writeFinishReview } from './finish-review.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'},wind:{type:'boolean'}}});
const [level='expert',n='120',base='914044']=positionals;
assert(['expert','master'].includes(level));
assert(Number.isSafeInteger(+n) && +n>0 && Number.isSafeInteger(+base));
const suite=values.wind?'wind':'finishes';
const dir=createAuditDir(suite,level);
console.log('验收目录',dir);
const meta={suite,level,n:+n,seedBase:+base};
const store=data=>writeFileSync(join(dir,'result.json'),JSON.stringify({...meta,...data},null,2));
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
store({status:'RUNNING'});

function outcome(state,seat) {
  const team=state.seats[seat].team;
  const ours=state.settlement.rankings.filter(p=>p.team===team);
  const me=ours.find(p=>p.seat===seat);
  return {won:state.settlement.winningTeam===team,rank:me.finishRank,trapped:me.wasMened,
    ranks:ours.map(p=>p.finishRank),teamTraps:ours.filter(p=>p.wasMened).length};
}

function describe(hand,action) {
  const label=action.type==='PLAY_CARDS' ? trickCardLabel(hand.filter(c=>action.cardIds.includes(c.id))) :
    action.type==='YIELD_TO_TEAM' ? '让牌' : '过牌';
  return {action,label};
}

try {
  const {current,baseline,frozen}=await freezeBots(dir,values.against);
  Object.assign(meta,{baseline,previousSHA256:digest(frozen),candidateSHA256:digest(current)});
  const engine=await import(pathToFileURL(current));
  const old=(await import(pathToFileURL(frozen))).chooseBotAction;
  const {applyAction,createMatchState,isPublicForcedPass,mulberry32,parsePlay}=engine;
  const pick=s=>isPublicForcedPass(s) ? {type:'PASS'} : old(s,s.turnSubState.actor,level);
  function finish(s,branch,seat) {
    for (let steps=0;!s.settlement;steps++) {
      assert(steps<2000 && s.phase==='PLAYING');
      s=applyAction(s,s.turnSubState.actor,steps===0 ? branch.action : pick(s)).state;
      if (values.wind && !branch.lead && !s.settlement && s.turnSubState.kind==='LEAD') {
        const p=s.seats[s.turnSubState.actor];
        branch.lead={seat:p.seat,name:tableName(p),ours:p.team===s.seats[seat].team};
      }
    }
    branch.result=outcome(s,seat);
  }
  // Sample all opposing wind opportunities, independently of which
  // tactics the candidate uses or whether another teammate can step in.
  function opposingWind(s,sub,me) {
    if (sub.kind!=='NORMAL_CLOCKWISE' || sub.lastPlay.baseRank!=='3' || sub.lastPlay.totalCount!==1) return;
    const played=s.seats[sub.lastPlay.seat];
    if (played.finishRank===null || played.team===me.team) return;
    const recipient=engine.jieFengRecipient(s,played.seat);
    if (recipient===undefined || s.seats[recipient].team===me.team) return;
    return {recipient,name:tableName(s.seats[recipient]),places:s.seats.map(p=>p.finishRank),
      lastAlly:!sub.queue.some(i=>s.seats[i].team===me.team && engine.capacity(s,i)>0)};
  }
  function beforeThree(hand,move) {
    if (move.type!=='PLAY_CARDS') return false;
    const rest=hand.filter(c=>c.rank!=='3' && !move.cardIds.includes(c.id));
    return rest.length>0 && !!parsePlay(rest,rules);
  }

  const rows=[];
  let compared=0,checked=0,baselineTraps=0;
  for (let i=0;i<+n;i++) {
    const seed=Math.floor(mulberry32(+base+i)()*1e9);
    const profiles=botLineup([],mulberry32(seed ^ 0x51494c55));
    const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
    const lead=i%6;
    let {state:s}=createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:lead});
    const pending=[];
    for (let step=0;!s.settlement;step++) {
      assert(step<2000 && s.phase==='PLAYING','未能完成牌局 '+seed);
      const sub=s.turnSubState,seat=sub.actor,me=s.seats[seat],hand=me.hand;
      const prev=pick(s);
      const wind=values.wind && opposingWind(s,sub,me);
      if (!isPublicForcedPass(s) && (values.wind ? wind :
          !me.exemptBieSan && hand.length>=3 && hand.filter(c=>c.rank==='3').length===1)) {
        compared++;
        const next=engine.chooseBotAction(s,seat,level);
        if (moveCode(prev)!==moveCode(next) && (wind || beforeThree(hand,prev) || beforeThree(hand,next))) {
          const last=sub.kind==='LEAD' ? null : sub.lastPlay;
          const row={i,seed,lead,profiles,step,seat,name:tableName(me),hand:hand.map(c=>c.rank),
            remaining:s.seats.map(p=>p.finishRank===null ? p.hand.length : 0),kind:sub.kind,
            table:last ? tableName(s.seats[last.seat])+' · '+trickCardLabel(last.cards) : '领牌',
            previous:describe(hand,prev),candidate:describe(hand,next)};
          if (wind) row.wind=wind;
          finish(s,row.candidate,seat);
          // Catch non-determinism, accidental mutation and incorrect branch origins.
          finish(s,row.previous,seat);
          pending.push(row);
        }
      }
      s=applyAction(s,seat,prev).state;
    }
    baselineTraps+=s.settlement.rankings.filter(p=>p.wasMened).length;
    for (const row of pending) assert.deepEqual(outcome(s,row.seat),row.previous.result);
    if (pending.length) checked++;
    rows.push(...pending);
  }
  const count=test=>rows.filter(r=>test(r.previous.result,r.candidate.result)).length;
  const summary={compared,baselineTraps,dealsChanged:checked,decisions:rows.length,
    saved:count((a,b)=>a.trapped&&!b.trapped),added:count((a,b)=>!a.trapped&&b.trapped),
    gained:count((a,b)=>!a.won&&b.won),lost:count((a,b)=>a.won&&!b.won),
    firstGained:count((a,b)=>a.rank!==1&&b.rank===1),firstLost:count((a,b)=>a.rank===1&&b.rank!==1)};
  if (values.wind) {
    summary.lastAlly=rows.filter(r=>r.wind.lastAlly).length;
    summary.ourLeads=['previous','candidate'].map(k=>rows.filter(r=>r[k].lead?.ours).length);
    summary.teamTraps=['previous','candidate'].map(k=>rows.reduce((n,r)=>n+r[k].result.teamTraps,0));
  }
  writeFileSync(join(dir,'decisions.jsonl'),rows.map(r=>JSON.stringify(r)+'\n').join(''));
  writeFinishReview(dir,meta,summary,rows);
  store({status:'PASS',...summary});
  console.log(summary);
} catch(error) {
  store({status:'FAIL',error:String(error)});
  throw error;
}
