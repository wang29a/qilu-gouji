import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream,readFileSync,writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOT_PROFILES,botLineup,PRESET_SHANDONG_BIESAN as rules } from '../packages/shared/src/index.ts';
import { applyAction,canOpenPoint,chooseBotAction,createMatchState,findBeatingPlays,hasOpeningGroup,
  isFourLocked,isLegalViewerPlay,isPublicForcedPass,isPureGouji,mulberry32,parsePlay,projectStateForSeat } from '../packages/engine/src/index.ts';
import { aggressive,moveCode,pressLead } from '../packages/engine/scripts/probe.ts';
import { tableName,trickCardLabel } from '../packages/table/src/tableLabels.ts';
import { reviewPage } from './pressure-page.mjs';
import { pressureEngine } from './pressure-engine.mjs';

const modes=['usual','lead','reply','both'];
const comparisons={lead:['usual','lead'],reply:['usual','reply'],both:['usual','both'],extraLead:['reply','both'],extraReply:['lead','both']};
const sum=(list,key)=>list.reduce((total,item)=>total+Number(item[key]),0);
const outcome=s=>({rank:s.seats[0].finishRank,won:s.settlement.winningTeam===0,
  opened:s.seats[0].openedPoint,trapped:s.seats[0].wasMenedBy!==null});
const summary=({rank,won,opened,trapped})=>({rank,won,opened,trapped,first:rank===1});
const label=(s,a)=>a.type==='PLAY_CARDS' ? (a.asBurn?'烧 ':'')+
  trickCardLabel(s.seats[s.turnSubState.actor].hand.filter(c=>a.cardIds.includes(c.id))) :
  a.type==='YIELD_TO_TEAM'?'让牌':'过';
const name=(s,seat)=>seat===0?'玩家':tableName(s.seats[seat]);
const ranks=seat=>seat.hand.slice().sort((a,b)=>b.weight-a.weight).map(c=>c.rank);

function policy(s,level,mode) {
  const {actor,kind}=s.turnSubState;
  if(actor===0 && kind==='NORMAL_CLOCKWISE' && (mode==='reply'||mode==='both'))
    return aggressive(s,chooseBotAction,level);
  const base=isPublicForcedPass(s)?{type:'PASS'}:chooseBotAction(s,actor,level);
  return actor===0 && kind==='LEAD' && (mode==='lead'||mode==='both') ?
    pressLead(projectStateForSeat(s,0),base) : base;
}

// Prefer counters that preserve the option to open, then minimise the
// number of control cards, large jokers, small jokers, and base rank.
function alternative(s) {
  const {actor,lastPlay}=s.turnSubState;
  const view=projectStateForSeat(s,actor);
  const hand=view.myHand;
  const reserve=canOpenPoint(view,actor) && hasOpeningGroup(hand,rules);
  const options=findBeatingPlays(hand,parsePlay(lastPlay.cards,rules),rules,{maxResults:Infinity,
    fourLocked:isFourLocked(s,actor),exemptBieSan:view.seats[actor].exemptBieSan});
  return options.filter(cards=>isLegalViewerPlay(view,cards)).map(cards=>{
    const p=parsePlay(cards,rules);
    const breaks=reserve && !isPureGouji(p) && !hasOpeningGroup(hand.filter(c=>!cards.includes(c)),rules);
    return {move:{type:'PLAY_CARDS',cardIds:cards.map(c=>c.id)},breaks,
      controls:cards.filter(c=>c.weight>=15).length,big:p.bigJokerCount,small:p.smallJokerCount,weight:p.baseWeight};
  }).sort((a,b)=>a.breaks-b.breaks||a.controls-b.controls||a.big-b.big||a.small-b.small||a.weight-b.weight)[0];
}

function forceCounter(s,choice,level,mode) {
  const {move,controls,breaks}=choice;
  const action=label(s,move);
  const hand=ranks(s.seats[3]);
  const used=s.seats[3].hand.filter(c=>move.cardIds.includes(c.id)).map(c=>c.rank);
  const actions=[move];
  s=applyAction(s,3,move).state;
  while(!s.settlement) {
    assert(actions.length<2000);
    const a=policy(s,level,mode);
    actions.push(a);
    s=applyAction(s,s.turnSubState.actor,a).state;
  }
  return {action,controls,breaks,hand,used,actions,after:summary(outcome(s)),opponentOpened:s.seats[3].openedPoint};
}

// Follow the exact opening attempt, including a yield, a burn window,
// and a possible mandatory four. A later point cannot rescue this attempt.
function follow(s,actions,start,level,mode) {
  const path=[];
  let answer,forced;
  for(let j=start+1;j<actions.length;j++) {
    const {actor,kind,mustPlayFour}=s.turnSubState;
    const move=actions[j];
    path.push(name(s,actor)+' '+label(s,move));
    if(kind==='GOUJI_OPPONENT') {
      assert.equal(actor,3);
      answer={s,choice:alternative(s),step:j+1};
    }
    const {state,events}=applyAction(s,actor,move);
    if(events.some(e=>e.type==='POINT_OPENED' && e.seat===0)) {
      if(answer?.choice) forced={step:answer.step,...forceCounter(answer.s,answer.choice,level,mode)};
      return {path,openedNow:true,duel:!!answer,canStop:!!answer?.choice,forced};
    }
    if(move.type==='PLAY_CARDS') {
      assert(!mustPlayFour);
      if(kind==='GOUJI_OPPONENT') assert(answer.choice,'对头实际接牌时必须至少有一组合法应手');
      return {path,openedNow:false,duel:!!answer,canStop:!!answer?.choice,
        stoppedBy:name(s,actor),burn:!!move.asBurn};
    }
    s=state;
  }
  throw Error('争点时牌谱提前结束');
}

function replay(row,i,meta,outputs,examples,branches) {
  const {level,seedBase}=meta;
  const seed=Math.floor(mulberry32(seedBase+i)()*1e9);
  const profiles=botLineup([],mulberry32(seed ^ 0x51494c55)).slice(0,6);
  const lead=i%6;
  const {games}=row;
  assert.deepEqual([row.i,row.seed,row.lead,row.profiles],[i,seed,lead,profiles]);
  const seats=profiles.map((id,seat)=>({seat,playerId:'local'+seat,nickname:BOT_PROFILES[id].nickname,isBot:seat!==0}));
  const initial=createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:lead}).state;
  const split={},openings={};
  assert.deepEqual(Object.keys(games).sort(),[...modes].sort());
  for(const [key,[left,right]] of Object.entries(comparisons)) {
    const a=games[left].actions,b=games[right].actions;
    split[key]=b.findIndex((v,j)=>!a[j]||moveCode(v)!==moveCode(a[j]));
    if(split[key]<0) assert.equal(a.length,b.length);
  }
  const first=Math.min(...[split.lead,split.reply].map(j=>j<0?Infinity:j));
  assert.equal(split.both,isFinite(first)?first:-1);
  for(const mode of modes) {
    const game=games[mode];
    let s=initial;
    const opened=[];
    assert(game.actions.length<2000);
    for(const [j,action] of game.actions.entries()) {
      assert.equal(s.phase,'PLAYING');
      const {actor,kind}=s.turnSubState;
      const expected=policy(s,level,mode);
      assert.deepEqual(action,expected,'策略与牌谱不一致 '+[i,mode,j].join('/'));
      const {state,events}=applyAction(s,actor,action);
      for(const event of events) if(event.type==='POINT_OPENED') opened.push(event.seat);
      for(const [key,[left,right]] of Object.entries(comparisons)) {
        if(mode!==right || split[key]!==j) continue;
        assert.equal(actor,0);
        const isLead=kind==='LEAD';
        assert(key==='both' ? isLead||kind==='NORMAL_CLOCKWISE' :
          kind===(key==='lead'||key==='extraLead'?'LEAD':'NORMAL_CLOCKWISE'));
        const before=games[left].actions[j];
        const pointCount=team=>s.seats.filter(p=>p.team===team&&p.openedPoint).length;
        const detail={i,key,seed,step:j+1,first:name(initial,lead),opponent:name(s,3),isLead,
          points:[pointCount(0),pointCount(1)],hand:ranks(s.seats[0]),
          old:label(s,before),next:label(s,action),before:summary(games[left]),after:summary(game)};
        if(isLead && key!=='both') {
          assert(isPureGouji(state.currentTrickLastPlay));
          const {forced,...details}=follow(state,game.actions,j,level,mode);
          Object.assign(detail,details);
          if(forced) {
            const {actions,...decision}=forced;
            detail.forced=decision;
            branches.push({i,key,step:decision.step,actions});
          }
        } else if(!isLead) detail.table=name(s,s.turnSubState.lastPlay.seat)+' '+trickCardLabel(s.turnSubState.lastPlay.cards);
        examples[key].push(detail);
      }
      s=state;
    }
    assert(s.settlement);
    const {actions,...recorded}=game;
    assert.deepEqual(outcome(s),recorded);
    assert.deepEqual([...opened].sort(),s.seats.filter(p=>p.openedPoint).map(p=>p.seat));
    const swept=opened.length>=3 && opened.slice(0,3).every(seat=>seat%2===0);
    const against=opened.length>=3 && opened.slice(0,3).every(seat=>seat%2===1);
    openings[mode]={order:opened.map(seat=>name(initial,seat)),swept,against};
    outputs[mode].push({...summary(game),swept,against});
    for(const [key,[left,right]] of Object.entries(comparisons)) {
      if(mode!==right || split[key]<0) continue;
      const c=examples[key].at(-1);
      c.opponentOpened=s.seats[3].openedPoint;
      Object.assign(c.before,openings[left]);
      Object.assign(c.after,openings[right]);
    }
  }
}

function paired(list,field) {
  const gain=list.filter(c=>c.after[field]&&!c.before[field]).length;
  const loss=list.filter(c=>!c.after[field]&&c.before[field]).length;
  return {gain,loss,net:gain-loss};
}
function compare(key,cases) {
  const stats={changed:cases.length};
  for(const f of ['won','opened','first','trapped','swept','against']) stats[f]=paired(cases,f);
  if(key!=='lead' && key!=='extraLead') return stats;
  const passed=cases.filter(c=>c.forced);
  // Evaluate the alternate block from the defender's point of view.
  stats.defense={duels:sum(cases,'duel'),possible:sum(cases,'canStop'),openedNow:sum(cases,'openedNow'),
    unchallenged:cases.filter(c=>c.openedNow&&c.duel&&!c.canStop).length,
    noDuel:cases.filter(c=>c.openedNow&&!c.duel).length,passed:passed.length,
    spends:passed.filter(c=>c.forced.controls>0).length,
    wins:paired(passed.map(c=>({before:{won:!c.after.won},after:{won:!c.forced.after.won}})),'won'),
    points:paired(passed.map(c=>({before:c,after:c.forced})),'opponentOpened'),
    stillOpens:passed.filter(c=>c.forced.after.opened).length};
  assert.equal(stats.defense.openedNow,stats.defense.unchallenged+stats.defense.noDuel+passed.length);
  return stats;
}

export async function verifyPressure(dir) {
  const file=join(dir,'result.json');
  const {status,level,n,seedBase,sha256,completed}=JSON.parse(readFileSync(file,'utf8'));
  assert(['RECORDED','PASS','REVIEWING','REVIEW_FAILED'].includes(status)&&['expert','master'].includes(level));
  assert(Number.isSafeInteger(n)&&n>0&&n===completed&&Number.isSafeInteger(seedBase)&&seedBase>=0&&seedBase+n<=2**32);
  const meta={level,n,seedBase,sha256,completed};
  const save=fields=>writeFileSync(file,JSON.stringify({...meta,...fields},null,2));
  save({status:'REVIEWING'});
  try {
    const source=readFileSync(join(dir,'engine.mjs'));
    assert.equal(createHash('sha256').update(source).digest('hex'),sha256,'存档引擎已变动');
    assert(source.equals(await pressureEngine()),'当前引擎或探针和牌谱版本不同');
    const outputs=Object.fromEntries(modes.map(k=>[k,[]]));
    const examples=Object.fromEntries(Object.keys(comparisons).map(k=>[k,[]]));
    const branches=[];
    let i=0;
    for await(const line of createInterface({input:createReadStream(join(dir,'deals.jsonl'))})) {
      assert(i<n);
      replay(JSON.parse(line),i++,meta,outputs,examples,branches);
      if(i%120===0) console.log('复核',i+'/'+n);
    }
    assert.equal(i,n);
    const scores={},pairs={};
    for(const k of modes) scores[k]=Object.fromEntries(['opened','first','won','trapped','swept','against'].map(f=>[f,sum(outputs[k],f)]));
    for(const [key,[a,b]] of Object.entries(comparisons)) {
      const result=pairs[key]=compare(key,examples[key]);
      for(const f of ['opened','first','won','trapped','swept','against']) assert.equal(result[f].net,scores[b][f]-scores[a][f]);
    }
    writeFileSync(join(dir,'cases.json'),JSON.stringify(examples));
    writeFileSync(join(dir,'blocks.jsonl'),branches.map(b=>JSON.stringify(b)+'\n').join(''));
    const checks=await reviewPage(dir,{level,n,scores,comparisons:pairs,examples});
    save({scores,pairs,checks,status:'PASS'});
    console.log(join(dir,'index.html'));
    console.log('对照完成',n,'副',branches.length,'次改拦');
  } catch(error) {
    save({status:'REVIEW_FAILED',error:String(error.stack)});
    throw error;
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  assert(process.argv.length===3,'pnpm qa:pressure:review <验收目录>');
  await verifyPressure(resolve(process.argv[2]));
}
