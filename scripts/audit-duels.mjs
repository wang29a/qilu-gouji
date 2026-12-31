// Sample unchanged games, then judge both policies by playing out ALL legal
// alternatives with the rules engine. No call into the bot's duel solver.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules } from '../packages/shared/src/index.ts';
import { tableName } from '../packages/table/src/tableLabels.ts';
import { writeDuelReview } from './duel-review.mjs';
import { createAuditDir, freezeBots } from './freeze-bots.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'},traps:{type:'boolean',default:false}}});
const [n='360',base='5471326']=positionals;
assert(Number.isSafeInteger(+n) && +n>0 && Number.isSafeInteger(+base));
const {traps}=values;
const dir=createAuditDir('duels',traps?'traps':'expert');
console.log('验收目录',dir);
const meta={traps,n:+n,seedBase:+base,maxCards:14,maxHand:10,host:'baseline expert'};
const store=data=>writeFileSync(join(dir,'result.json'),JSON.stringify({...meta,...data},null,2));
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
store({status:'RUNNING'});

const ranks=cards=>cards.map(c=>c.rank).sort().join(',');
const move=(s,a)=>a.type==='PASS'?'过':ranks(s.seats[s.turnSubState.actor].hand.filter(c=>a.cardIds.includes(c.id)));

// Enumerate physical cards, skipping interchangeable copies at the same
// depth. A separate branch for every count, including splits and jokers.
function* selections(hand,start=0,chosen=[]) {
  const seen=new Set();
  for (let i=start;i<hand.length;i++) {
    const c=hand[i];
    if (seen.has(c.rank)) continue;
    seen.add(c.rank);
    const next=[...chosen,c];
    yield next;
    yield* selections(hand,i+1,next);
  }
}

function oracle(engine,players) {
  const memo=new Map();
  const {applyAction,validateBieSanPlay,parsePlay,canBeat}=engine;
  function* branches(s) {
    const sub=s.turnSubState,p=s.seats[sub.actor];
    assert(sub.kind==='NORMAL_CLOCKWISE' || sub.kind==='LEAD' && !sub.mustPlayFour && !sub.mustHangJoker);
    const prev=sub.kind==='LEAD'?null:parsePlay(sub.lastPlay.cards,s.rules);
    if (prev) yield {type:'PASS'};
    for (const cards of selections(p.hand)) {
      if (prev && cards.length!==prev.totalCount) continue;
      if (!validateBieSanPlay(p.hand,cards,s.rules,p.exemptBieSan)) continue;
      const play=parsePlay(cards,s.rules);
      if (play && (!prev || canBeat(prev,play,s.rules))) yield {type:'PLAY_CARDS',cardIds:cards.map(c=>c.id)};
    }
  }
  // Score only terminal positions reached through applyAction. No
  // assumption about which groups are safe or when a player must pass.
  function outcome(s) {
    if (s.settlement) {
      const [a,b]=players.map(seat=>s.seats[seat]);
      if (!traps) return s.settlement.winningTeam===a.team?1:-1;
      if (a.wasMenedBy===b.seat) return -2;
      if (b.wasMenedBy===a.seat) return 2;
      return a.finishRank<b.finishRank?1:-1;
    }
    const sub=s.turnSubState;
    const key=JSON.stringify([sub.actor,sub.kind,sub.queue,sub.lastPlay?.seat,
      sub.lastPlay && ranks(sub.lastPlay.cards),...players.map(p=>ranks(s.seats[p].hand))]);
    if (memo.has(key)) return memo.get(key);
    const sign=sub.actor===players[0]?1:-1;
    let best=-Infinity;
    for (const action of branches(s)) {
      best=Math.max(best,sign*outcome(applyAction(s,sub.actor,action).state));
      if (best===(traps?2:1)) break;
    }
    assert(Number.isFinite(best));
    memo.set(key,sign*best);
    return sign*best;
  }
  return s=>{
    const seat=s.turnSubState.actor;
    const outcomes=new Map();
    for (const action of branches(s)) {
      const result=outcome(applyAction(s,seat,action).state);
      outcomes.set(move(s,action),seat===players[0]?result:-result);
    }
    return outcomes;
  };
}

// Decide independently from the two possible final rankings.
function eligible(s,active) {
  if (active.length!==2 || active[0].team===active[1].team || !s.luanChanActive ||
      s.seats.some(p=>p.burningActive || (p.finishRank!==null && p.hand.length && p.wasMenedBy===null))) return false;
  if (traps) return true;
  const free=[1,2,3,4,5,6].filter(i=>!s.seats.some(p=>p.finishRank===i));
  const sum=s.seats.reduce((v,p)=>v+(p.team===0?p.finishRank??0:0),0);
  return sum+free[0]<=10 && sum+free[1]>10;
}

try {
  const {current,baseline,frozen}=await freezeBots(dir,values.against);
  Object.assign(meta,{baseline,previousSHA256:digest(frozen),candidateSHA256:digest(current)});
  const engine=await import(pathToFileURL(current));
  const old=(await import(pathToFileURL(frozen))).chooseBotAction;
  const {applyAction,createMatchState,chooseBotAction,isPublicForcedPass,mulberry32}=engine;
  const rows=[];
  const summary={deals:0,lead:0,reply:0,winnable:0,oldMisses:0,expertMisses:0,masterMisses:0};
  if (traps) Object.assign(summary,{force:0,avoid:0});
  for (let i=0;i<+n;i++) {
    const seed=Math.floor(mulberry32(+base+i)()*1e9),lead=i%6;
    const profiles=botLineup([],mulberry32(seed ^ 0x51494c55));
    const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
    let {state:s}=createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:lead});
    let judge;
    for (let step=0;!s.settlement;step++) {
      assert(step<2000 && s.phase==='PLAYING');
      const seat=s.turnSubState.actor,forced=isPublicForcedPass(s);
      const action=forced?{type:'PASS'}:old(s,seat,'expert');
      if (!forced && s.finishOrder.length===4) {
        const active=s.seats.filter(p=>p.finishRank===null);
        if (eligible(s,active) && active.every(p=>p.hand.length<=meta.maxHand) &&
            active[0].hand.length+active[1].hand.length<=meta.maxCards) {
          if (!judge) {
            judge=oracle(engine,active.map(p=>p.seat));
            summary.deals++;
          }
          const before=JSON.stringify(s);
          const master=chooseBotAction(s,seat,'master');
          const choices=traps?{old:old(s,seat,'master'),master}:{old:action,expert:chooseBotAction(s,seat,'expert'),master};
          assert.equal(JSON.stringify(s),before);
          const results=judge(s);
          const best=traps?Math.max(...results.values()):1;
          const winning=[...results].filter(([,score])=>score===best).map(([label])=>label);
          if (traps) {
            if (best===2 && winning.length<results.size) summary.force++;
            if (best===-1 && winning.length<results.size) summary.avoid++;
          }
          const plays={};
          summary[s.turnSubState.kind==='LEAD'?'lead':'reply']++;
          if (best>0 && winning.length) summary.winnable++;
          for (const [id,a] of Object.entries(choices)) {
            applyAction(s,seat,a);
            const label=plays[id]=move(s,a);
            assert(results.has(label));
            if (winning.length && !winning.includes(label)) summary[id+'Misses']++;
          }
          const row={i,seed,lead,step,seat,hands:active.map(p=>[p.seat,ranks(p.hand),tableName(p)]),
            last:s.currentTrickLastPlay && ranks(s.currentTrickLastPlay.cards),plays,winning};
          if (traps) row.scores=Object.fromEntries(results);
          rows.push(row);
          appendFileSync(join(dir,'positions.jsonl'),JSON.stringify(row)+'\n');
        }
      }
      s=applyAction(s,seat,action).state;
    }
  }
  console.log(summary);
  if (traps) assert(summary.force && summary.avoid,'缺少可闷或可避的局面');
  assert(summary.winnable>0 && summary.lead>0 && summary.reply>0,'样本不足');
  Object.assign(meta,summary);
  console.log(writeDuelReview(dir,rows,summary));
  assert.equal(summary.expertMisses+summary.masterMisses,0,'存在漏招，见 positions.jsonl');
  store({status:'PASS',...summary});
} catch (error) {
  store({status:'FAIL',error:String(error)});
  throw error;
}
