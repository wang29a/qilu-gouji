// Same game, two independent replay formats. No real profiles or databases.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { freezeBots } from './freeze-bots.mjs';
import { join } from 'node:path';
import { ALL_RANKS_ASC, BOT_LEVELS, RULE_PRESETS, mergeRuleConfig, sortCardsDesc } from '../packages/shared/src/index.ts';
import { beginRollout } from '../packages/engine/src/phases/playing.ts';
import { applyAction, chooseBotAction, createDeckForMode, findBeatingPlays, isLegalViewerPlay, isPublicForcedPass, parsePlay, projectStateForSeat, replayDecisions, shuffleCards } from '../packages/engine/src/index.ts';
import { reopenTrial, saveTrial } from '../packages/table/src/savedTrial.ts';
import { advance as practiceStep } from '../packages/table/src/puzzles.ts';
import { tributeLedger, tributePlan, tributePrompt } from '../packages/table/src/tributes.ts';
import { suggestedPlays } from '../packages/table/src/decision.ts';
import { trickCardLabel } from '../packages/table/src/tableLabels.ts';
import { canRevise, choiceAt, compareRoutes, nextFinish, nextPoint, replayRoute, trialChoice, trialReplay } from '../packages/table/src/rematch.ts';
import { replyBatch } from './peek-replies.mjs';
import { peekPage, previousPage } from '../packages/table/src/tableFeel.ts';
import { momentIndex, replayKeyReview } from '../packages/table/src/roundMoment.ts';
import { actor, advance, deal, defaults } from '../apps/rust-mac/src/match.ts';
import { Review } from '../apps/rust-mac/src/review.ts';
import { ReplayRecorder } from '../apps/server/src/room/ReplayRecorder.ts';
import { frame } from '../apps/web/src/components/Replay/review.ts';

const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'}}});
const base = Number(positionals[0] ?? 208157);
assert(Number.isSafeInteger(base) && base >= 0 && base < 1e9,'请提供 0 到 999999999 的起始种子');
const dir = fileURLToPath(new URL('../artifacts/acceptance/rounds-'+new Date().toISOString().replaceAll(':','-')+'/',import.meta.url));
mkdirSync(dir,{recursive:true});
console.log('验收目录',dir);
const snapshot=values.against ? await freezeBots(dir,values.against) : undefined;
const baseline=snapshot && await import(pathToFileURL(snapshot.frozen));
let compared=0;
const search={hands:0,checks:0,candidates:0};
const save=(name,data)=>writeFileSync(join(dir,name+'.json'), JSON.stringify(data,null,2));
const ids=cards=>cards.map(c=>c.id).sort((a,b)=>a-b);
const rows=[];
const failures=[];
function report(status) {
  const totals=Object.fromEntries(['plays','steps','transfers','targets','splitPayments','splitReturns','retries','swaps','marks','keyHands','rewinds','verifiedAlternatives','otherRewinds','covers','winds','traps','settledTraps','latePoints','burns','branches','branchSteps','restored','restoredAlternates','revisions','passEdits','altEdits','frames','swings','finishStops','pointStops','pointFours','pointPasses','forfeits','pointCutoffs','rankLinks','unlinkedRanks','sharedRanks','ranks','caught','simultaneous','owed','paid','waived','short','masked','tricks','paged','replies','recipients','live','first','livePaged','liveReplies','replyBatches','extraPasses'].map(key=>
    [key, rows.reduce((n,row)=>n+row[key],0)]));
  save('result',{status,base,against:values.against,compared,search,totals,rounds:rows.length,failures,rows});
  return totals;
}

// Whole games mostly exercise the cheapest reply. Check deeper candidates
// and their order too, including the one-answer fast path used for passes.
function auditReplies(preset,deckCount,seed,i) {
  const rules=mergeRuleConfig(preset,{deckCount,wildcard:{
    twoAsWildcard:!!(i&1),allowMixedJokers:!!(i&2),doubleBeatsSingleBigJoker:!!(i&4),
  }});
  const deck=shuffleCards(createDeckForMode(rules),seed);
  const hand=deck.splice(0,1+(i*17)%Math.floor(deck.length/6));
  const big=deck.find(c=>c.rank==='BJ');
  ++search.hands;
  for(const rank of ALL_RANKS_ASC) {
    const available=deck.filter(c=>c.rank===rank);
    for(let n=1;n<=Math.min(6,available.length);n++) {
      const stack=available.slice(0,n);
      if(n>1 && big && rank!=='BJ' && (i+n)%3===0) stack[n-1]=big;
      const prev=baseline.parsePlay(stack,rules);
      assert.deepEqual(parsePlay(stack,rules),prev);
      if(!prev) continue;
      for(const maxResults of [1,3,200]) {
        const options={maxResults,mustHangJoker:i%5===0,exemptBieSan:i%3!==0,
          fourLocked:i%7===1,reserveOneJokerForNextHand:i%11===0};
        const expected=baseline.findBeatingPlays(hand,prev,rules,options);
        assert.deepEqual(findBeatingPlays(hand,prev,rules,options),expected,
          '跟牌不符 '+stack.map(c=>c.rank).join(' ')+' '+JSON.stringify(options));
        search.checks++;
        search.candidates+=expected.length;
      }
    }
  }
}

// Change other players' unexposed ranks without touching a reserved 3, 4,
// bought or traded card. Only compare states identical to the acting player.
function checkHidden(state,seat,level,action,known) {
  if (!state.seats[seat].isBot || isPublicForcedPass(state)) return false;
  const hidden=state.seats.filter(p=>p.seat!==seat && !p.finishRank);
  const free=c=>c.weight>4 && c.weight<15 && !known.has(c.id);
  const a=hidden.find(p=>p.hand.some(free));
  if (!a) return false;
  const x=a.hand.find(free);
  const other=c=>free(c) && c.rank!==x.rank;
  const b=hidden.find(p=>p!==a && p.hand.some(other));
  if (!b) return false;
  const y=b.hand.find(other);
  const seats=state.seats.slice();
  for (const [s,from,to] of [[a,x,y],[b,y,x]]) {
    seats[s.seat]={...s,hand:sortCardsDesc(s.hand.map(c=>c===from?to:c))};
  }
  const alt={...state,seats,seed:state.seed+11};
  assert.deepEqual(projectStateForSeat(alt,seat),projectStateForSeat(state,seat));
  assert.deepEqual(chooseBotAction(alt,seat,level),action,'只改变暗牌后 AI 决策改变');
  return true;
}

// Both clients share canRevise. Require the authoritative reducer to accept
// an actually different move from each offered restart, including burn windows.
function verifyAlternative(state,step) {
  const view=projectStateForSeat(state,step.seat);
  for (const type of ['PASS','YIELD_TO_TEAM']) {
    if (step.kind!==type && view.allowedActions.includes(type))
      return applyAction(state,step.seat,{type});
  }
  const ranks=cards=>cards.map(c=>c.rank).sort().join('/');
  const original=ranks(step.cards);
  const options=suggestedPlays(view);
  if (state.turnSubState.kind==='LEAD')
    options.push(...view.myHand.map(c=>[c]),view.myHand.filter(c=>c.rank==='4'));
  const next=options.find(cards=>cards.length && ranks(cards)!==original && isLegalViewerPlay(view,cards));
  assert.ok(next,'关键手标为可重打，却没有其他可出的牌');
  return applyAction(state,step.seat,{
    type:'PLAY_CARDS',cardIds:ids(next),asBurn:state.turnSubState.kind==='BURN_WINDOW',
  });
}

// Repeat a decision on both hosts. Use the actual recorded level for all seats,
// even though the original live game's player may have used ordinary trustee.
function auditPractice(review,game,decision,row) {
  const {state,index,action}=decision;
  const start=index+row.transfers;
  const native=review.retry(start);
  let web={state,moves:[]};
  const first=action.type==='PLAY_CARDS' && projectStateForSeat(state,0).allowedActions.includes('PASS')
    ? {type:'PASS'} : undefined;
  while(!native.state.settlement && web.moves.length<1600) {
    advance(native,web.moves.length?undefined:first);
    while(web.moves.length<native.tape.actions.length) {
      const i=web.moves.length;
      row.at=start+i;
      const expected=native.tape.actions[i];
      web=practiceStep(game,web,i?undefined:first);
      const actual=web.moves[i];
      assert.equal(actual.kind,expected.type,'重打动作不一致');
      assert.deepEqual(ids(actual.cards),[...expected.cardIds??[]].sort((a,b)=>a-b),'重打出牌不一致');
      row.branchSteps++;
    }
    assert.equal(actor(native.state),actor(web.state),'重打出牌人不一致');
  }
  assert.ok(web.state.settlement);
  assert.deepEqual(native.state.settlement,web.state.settlement,'重打结算不一致');
  const trial=trialReplay(game,index,web.moves,web.state.settlement);
  const expected=compareRoutes(0,start,replayRoute(game,index),replayRoute(trial,index));
  assert.deepEqual(review.comparison(),expected,'两端重打战报不一致');
  const disk=value=>JSON.parse(JSON.stringify(value));
  review.remember();
  const fresh=new Review(review.original);
  const opened=fresh.reopen(disk(review.pending));
  assert.deepEqual(opened.rematch,expected,'重启后两栏牌路改变');
  assert.deepEqual(opened.match.state.settlement,native.state.settlement);
  assert.deepEqual(opened.match.series,native.series);
  const restored=reopenTrial(game,disk(saveTrial(game,index,web)));
  assert.deepEqual(restored.branch,web,'网页重新打开练习后出牌或事件改变');
  row.restored=1;
  row.restoredAlternates=0;
  // A second edit on the right must keep the first trial's actual prefix,
  // even across a restart, and still revisit the original root decision.
  const replies=[...replayDecisions(trial)].filter(d=>d.index>index && d.action.type==='PLAY_CARDS'
    && projectStateForSeat(d.state,0).allowedActions.includes('PASS') && canRevise(d.state,d.action));
  const reply=replies[Math.floor(replies.length/2)];
  if(reply) {
    const target=reply.index+row.transfers;
    const revised=fresh.revise(1,target);
    let branch={state:reply.state,moves:[]};
    while(!revised.state.settlement && branch.moves.length<1600) {
      advance(revised,branch.moves.length?undefined:{type:'PASS'});
      while(branch.moves.length<revised.tape.actions.length)
        branch=practiceStep(trial,branch,branch.moves.length?undefined:{type:'PASS'});
    }
    assert.ok(branch.state.settlement);
    const after=trialReplay(trial,reply.index,branch.moves,branch.state.settlement);
    const alt=compareRoutes(0,target,replayRoute(trial,reply.index),replayRoute(after,reply.index),start);
    assert.deepEqual(fresh.comparison(),alt);
    fresh.remember();
    const loaded=new Review(review.original).reopen(disk(fresh.pending));
    assert.deepEqual(loaded.rematch,alt);
    assert.deepEqual(loaded.match.state.settlement,branch.state.settlement);
    assert.deepEqual(loaded.match.series,revised.series);
    const second=reopenTrial(game,disk(saveTrial(game,reply.index,branch,{game:trial,origin:index})));
    assert.deepEqual(second.reference,{game:trial,origin:index});
    assert.deepEqual(second.branch,branch);
    row.restoredAlternates++;
  }
  // The two clients share the pairing code. Independently expand the display
  // back into the actual actions, including passes folded under each play.
  const {path:{frames,swing},change,sides}=expected;
  assert.equal(frames.length>0,!!change);
  assert.equal(swing!==undefined,expected.changedLeader);
  row.frames=frames.length;
  row.swings=Number(swing!==undefined);
  const stops=new Set(), pointStops=new Set();
  row.pointFours=row.pointPasses=row.forfeits=row.pointCutoffs=0;
  row.ranks=row.caught=row.simultaneous=0;
  row.rankLinks=row.unlinkedRanks=row.sharedRanks=0;
  row.revisions=row.passEdits=row.altEdits=0;
  for (const [side,moves] of [game.steps.slice(index),web.moves].entries()) {
    const end=side?web.state.settlement:game.settlement;
    // Reconstruct the actual viewer decisions from the web tape, including
    // the passes hidden under a play. Verify each distinct link by opening
    // that precise position in an independent native review.
    const editable = [...replayDecisions(side?trial:game)].filter(d=>
      d.index>=index && !moves[d.index-index].forcedPass && canRevise(d.state,d.action));
    let checked;
    function checkChoice(frame, count) {
      const decision=editable.findLast(d=>d.index<index+count);
      const target=choiceAt(frames,frame,side);
      assert.equal(target,decision && decision.index+row.transfers,'改牌位置错误');
      if (!decision || checked===target) return;
      checked=target;
      row.at=target;
      const verifier=new Review(review.original);
      const copy=verifier.retry(start);
      copy.tape.actions.push(...native.tape.actions);
      const actual=verifier.revise(side,target);
      assert.equal(actor(actual.state),game.viewer);
      assert.equal(actual.seq,target);
      assert(!isPublicForcedPass(actual.state));
      assert.deepEqual(actual.state.seats.map(s=>ids(s.hand)),decision.state.seats.map(s=>ids(s.hand)));
      assert.deepEqual(actual.state.turnSubState,decision.state.turnSubState);
      assert.deepEqual(actual.state.finishOrder,decision.state.finishOrder);
      assert.deepEqual(verifier.again().state,actual.state);
      row.revisions++;
      row.altEdits+=side;
      row.passEdits+=Number(decision.action.type==='PASS');
    }
    const awards=new Map();
    let at=change ? change.index-start : moves.length;
    for (const [frame,pair] of frames.entries()) {
      const cell=pair[side];
      if (typeof cell==='string') {
        assert.equal(cell,at===moves.length?'本局结束':'本轮结束');
        if (at<moves.length) assert(moves[at].lead,'收轮后还有跟牌');
        checkChoice(frame,at);
        continue;
      }
      const move=moves[at];
      assert.equal(cell.index,start+at++);
      assert.equal(cell.lead,move.lead);
      assert.equal(cell.seat,move.seat);
      assert.deepEqual(ids(cell.cards),ids(move.cards));
      if(cell.lead && typeof pair[1-side]!=='string') assert(pair[1-side].lead,'领牌与应牌串轮');
      for (const seat of cell.passed) {
        assert.equal(moves[at].kind,'PASS');
        assert.equal(moves[at++].seat,seat);
      }
      // A point awarded on a pass includes that response. A later
      // response to the mandatory four must not move its restart.
      const group=moves.slice(cell.index-start,at);
      const events=group.flatMap(m=>m.events);
      const point=events.find(e=>e.type==='POINT_OPENED'||e.type==='POINT_FORFEITED');
      assert.equal(!!cell.point,!!point);
      if(point) {
        pointStops.add(frame);
        const pos=cell.index-start+group.findIndex(m=>m.events.includes(point));
        assert.equal(cell.point.seat,point.seat);
        const opened=point.type==='POINT_OPENED';
        assert.equal(cell.point.kind,opened?'开点':'弃点');
        assert.equal(end.rankings.find(p=>p.seat===point.seat).openedPoint,opened);
        const trigger=moves[pos];
        if(!opened) row.forfeits++;
        if(trigger.kind==='PASS') row.pointPasses++;
        if(opened && trigger.lead && trigger.cards.length && trigger.cards.every(c=>c.rank==='4')) {
          const previous=(side?trial:game).steps.slice(0,index+pos).findLast(s=>s.cards.length);
          assert.equal(previous.seat,point.seat);
          assert.equal(cell.point.via,trickCardLabel(previous.cards));
          row.pointFours++;
        } else assert.equal(cell.point.via,undefined);
        if(editable.some(d=>d.index>index+pos && d.index<index+at)) row.pointCutoffs++;
        checkChoice(frame,pos+1);
      } else checkChoice(frame,at);
      const ranks=events.filter(e=>e.type==='PLAYER_FINISHED_RANK');
      assert.deepEqual(cell.finishes.map(f=>[f.seat,f.rank]),ranks.map(e=>[e.seat,e.rank]));
      if(ranks.length)stops.add(frame);
      for (const e of ranks) {
        assert(!awards.has(e.seat),'走科重复');
        awards.set(e.seat,{side,seat:e.seat,frame});
      }
      row.ranks+=ranks.length;
      row.simultaneous+=Number(ranks.length>1);
      for(const f of cell.finishes){
        const result=end.rankings.find(r=>r.seat===f.seat);
        assert.equal(f.rank,result.finishRank);
        assert.equal(f.trapped,events.some(e=>e.type==='MEN_EXECUTED'&&e.victim===f.seat));
        if(f.trapped){assert(result.wasMened);row.caught++;}
      }
    }
    assert.equal(at,moves.length,'牌路丢步');
    // Derive the actual destination from the uncompressed source events,
    // including passes, then compare the links shown on the result screen.
    for (const {seat,stop} of sides[side].ranks) {
      const target=awards.get(seat);
      assert.deepEqual(stop,target,'名次跳转未落到本栏该玩家定名次的画面');
      if (!target) {row.unlinkedRanks++; continue;}
      row.rankLinks++;
      if (frames[target.frame][side].finishes.length>1) row.sharedRanks++;
    }
    if(swing!==undefined) {
      const cell=frames[swing][side];
      assert.deepEqual(typeof cell==='string'?undefined:{index:cell.index,seat:cell.seat},sides[side].lead);
    }
  }
  const jumps=[...stops].sort((a,b)=>a-b);
  row.finishStops=jumps.length;
  const points=[...pointStops].sort((a,b)=>a-b);
  row.pointStops=points.length;
  for(let i=-1;i<frames.length;i++) assert.equal(nextPoint(frames,i),points.find(j=>j>i));
  for(let i=-1;i<frames.length;i++) assert.equal(nextFinish(frames,i),jumps.find(j=>j>i));
  row.branches++;
}

// Compute what can actually change hands from each payer's opening hand.
// Never spend a card received from another seat in the same exchange.
function budget(previous,start,row) {
  if(!previous) return [];
  const raw=previous.settlement.nextTributes;
  for(const {seat} of previous.seats) {
    const due=tributeLedger(projectStateForSeat(previous,seat),'dues');
    assert.equal(due.pay,raw.reduce((n,t)=>n+(t.fromSeat===seat?t.count:0),0));
    assert.equal(due.receive,raw.reduce((n,t)=>n+(t.toSeat===seat?t.count:0),0));
    assert.equal(due.net,raw.reduce((n,t)=>n+((t.toSeat%2===seat%2)-(t.fromSeat%2===seat%2))*t.count,0));
    row.owed+=due.pay;
  }
  const rule=start.rules.tribute.antiTributeRule;
  const payers=[...new Set(raw.map(t=>t.fromSeat))];
  const exempt=payers.filter(seat=>{
    const hand=start.seats[seat].hand;
    const kings=hand.filter(c=>c.rank==='BJ').length;
    const jokers=kings+hand.filter(c=>c.rank==='SJ').length;
    switch(rule) {
      case 'four_jokers': return jokers>=4;
      case 'two_big_jokers_plus': return kings>=2 || jokers>=3;
      case 'none': return false;
      default: throw Error('未校验的抗贡规则 '+rule);
    }
  });
  assert.deepEqual([...(start.antiTribute ?? [])].sort(),exempt.sort(),'抗贡人不符');
  if(exempt.length){
    row.waived=row.owed;
    return [];
  }
  const funds=start.seats.map(p=>p.hand.filter(c=>['BJ','SJ','2'].includes(c.rank)).length);
  const list=[];
  for(const reason of ['DIAN','SHAO','MEN','LUO']) for(const t of raw) {
    if(t.reason!==reason) continue;
    const count=Math.min(funds[t.fromSeat],t.count);
    funds[t.fromSeat]-=count;
    row.short+=t.count-count;
    if(count) list.push({...t,count});
  }
  return list;
}

function receipts(state,expected,row) {
  assert.equal(state.tributeShortfall ?? 0,row.short);
  assert.equal(!!state.antiTribute?.length,row.waived>0);
  const booked=state.tributeRecords.map(t=>({
    fromSeat:t.fromSeat,toSeat:t.toSeat,count:t.tributeCards.length,reason:t.reason,
  }));
  assert.deepEqual(booked,expected,'实交贡单与优先顺序、抗贡或开局预算不符');
  row.paid=booked.reduce((n,t)=>n+t.count,0);
  assert.equal(row.owed,row.paid+row.short+row.waived);
  for(const {seat} of state.seats) {
    const v=projectStateForSeat(state,seat);
    assert.deepEqual(v.antiTribute,state.antiTribute);
    assert.equal(v.tributeShortfall,state.tributeShortfall);
    const {lines}=tributeLedger(v,'exchange');
    assert.equal(lines.length,expected.length);
    for(const [i,t] of v.tributeRecords.entries()){
      const active=t.fromSeat===seat||t.toSeat===seat;
      const actual=state.tributeRecords[i];
      assert.equal(actual.returnCards.length,expected[i].count);
      assert.deepEqual(t.returnCards,active?actual.returnCards:[],'旁观座位不可提前知道暗还牌');
      if(!active) {
        assert.equal(t.returnCount,expected[i].count);
        row.masked++;
      }
    }
    for(const line of lines) if(!line.mine) assert.equal(line.returned,'暗还 '+line.count+' 张');
  }
}

// Reassemble the visible pages and compare with the tape, not with the
// engine's copy of the same history. The last unfinished trick isn't a recap.
function auditTrick(state,events,moves,row) {
  const view=projectStateForSeat(state,0);
  const last=previousPage(view);
  assert(last.last);
  const actual=[];
  for (let index=0;index<last.count;index++) {
    const page=previousPage(view,index);
    assert(page.plays.length>0 && page.plays.length<=6);
    for(const play of page.plays) {
      actual.push({seat:play.seat,kind:'PLAY_CARDS',ids:ids(play.cards),burn:play.isBurn});
      actual.push(...play.replies??[]);
      row.replies+=play.replies?.length??0;
    }
  }
  assert.deepEqual(actual,moves,'回看有漏手、顺序错误或多余操作');
  const recipient=events.find(e=>e.type==='JIE_FENG')?.seat??null;
  assert.equal(last.recipient,recipient,'接风人不一致');
  row.recipients+=Number(recipient!==null);
  row.tricks++;
  row.paged+=Number(last.count>1);
}

// Verify every prefix against actual actions. A pass must update the reply
// strip without changing the play signal used for cards and speech.
function auditLive(before,after,moves,row,viewer) {
  const v=projectStateForSeat(after,viewer);
  const opening=!v.previousTrick?.length;
  const start=peekPage(v);
  assert.equal(start.live,opening);
  assert(start.last);
  const latest=peekPage(v,Number.MAX_SAFE_INTEGER);
  const actual=[];
  for(let index=0;index<latest.count;index++) {
    const page=peekPage(v,latest.cursor-latest.count+1+index);
    assert(page.live && page.cue && page.recipient===null);
    assert.equal(page.index,index);
    assert(page.plays.length>0 && page.plays.length<=6);
    for(const play of page.plays) {
      actual.push({seat:play.seat,kind:'PLAY_CARDS',ids:ids(play.cards),burn:play.isBurn});
      actual.push(...play.replies??[]);
    }
  }
  assert.deepEqual(actual,moves,'本轮回看与已发生动作不一致');
  if(moves.at(-1).kind!=='PLAY_CARDS') {
    const prior=projectStateForSeat(before,viewer).currentTrick;
    assert.deepEqual(v.currentTrick.history,prior.history,'回应改变了出牌信号');
    assert.deepEqual(v.currentTrick.lastPlay,prior.lastPlay,'回应改变了桌心牌');
    row.liveReplies++;
  }
  row.live++;
  row.first+=Number(opening);
  row.livePaged+=Number(latest.count>1);
}

function freezePosition(value) {
  if (value && typeof value==='object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const field of Object.values(value)) freezePosition(field);
  }
  return value;
}

function audit(match, row, previous) {
  row.replyBatches=0;
  row.extraPasses=0;
  while(!match.state.settlement && match.seq<1600) {
    const before=match.state, start=match.tape.actions.length, events=[];
    advance(match,undefined,events);
    const reply=events.find(e=>e.type==='PLAYER_PASSED'||e.type==='OPPONENT_YIELDED');
    if(!reply || !match.state.currentTrickHistory.length) continue;
    const a=projectStateForSeat(before,0).currentTrick;
    const b=projectStateForSeat(match.state,0).currentTrick;
    const added=replyBatch(a,b,reply);
    assert.equal(added,match.tape.actions.length-start,'公开回应与本次实际动作数不一致');
    assert.equal(reply.seat,actor(before));
    assert.equal(replyBatch(a,b,{...reply,seat:(reply.seat+1)%6}),0,'错误的回应人未被识别');
    row.replyBatches++;
    row.extraPasses+=added-1;
  }
  assert.ok(match.state.settlement,'未能正常结算');
  const {tape,settings,state:end}=match;
  let game;
  const seats=tape.start.seats.map((p,i)=>({...p,avatar:match.avatars[i]}));
  const recorder=new ReplayRecorder({ saveReplay(data){game={...data,viewer:0};} },'验收',settings.level,seats,settings.series);
  let state=tape.start, known, rollout;
  const expected=budget(previous,state,row);
  const trick=[];
  Object.assign(row,{tricks:0,paged:0,replies:0,recipients:0,targets:0,splitPayments:0,splitReturns:0,
    live:0,first:0,livePaged:0,liveReplies:0});
  for (const [i,move] of tape.actions.entries()) {
    row.at=i;
    const seat=actor(state);
    assert.notEqual(seat,null);
    const playing=state.phase==='PLAYING';
    const forced=playing && isPublicForcedPass(state);
    if (baseline) {
      const before=playing && baseline.isPublicForcedPass(state);
      assert.equal(forced,before,'自动过牌判断发生变化');
      const expected=before ? {type:'PASS'} : baseline.chooseBotAction(state,seat,seat===0?'regular':settings.level);
      assert.deepEqual(move,expected,'与基线的出牌、让过或进还贡不同');
      compared++;
    }
    let plan;
    if (!playing) {
      const view=projectStateForSeat(state,seat);
      const prompt=tributePrompt(view);
      assert.equal(prompt.count,move.cardIds.length,'提示的进还贡张数与出牌数不符');
      plan=tributePlan(view,move.cardIds);
      assert(plan?.complete,'合法进还贡没有完整预览');
      row.transfers++;
    } else if(!known) receipts(state,expected,row);
    if (playing) {
      known ??= new Set([
        ...state.buyThreeRecords.flatMap(r=>[r.paidCard?.id,r.receivedThree?.id]),
        ...state.tributeRecords.flatMap(r=>[...r.tributeCards,...r.returnCards].map(c=>c.id)),
      ]);
      const v=projectStateForSeat(state,seat);
      assert(!v.moment && !v.settlement,'结算前不可公开关键牌');
      if (i%7===0 && checkHidden(state,seat,settings.level,move,known)) row.swaps++;
    }
    const step=applyAction(state,seat,move);
    if (plan) {
      const giving=state.phase==='TRIBUTING';
      const actual=new Map();
      const after=step.state;
      for(const t of after.pendingTributes.length?after.pendingTributes:after.tributeRecords) {
        if((giving?t.fromSeat:t.toSeat)!==seat) continue;
        const receiver=giving?t.toSeat:t.fromSeat;
        const cards=giving?(t.submittedCards??t.tributeCards):(t.returnedCards??t.returnCards);
        actual.set(receiver,[...(actual.get(receiver)??[]),...cards]);
      }
      assert.deepEqual(plan.recipients,actual,'贡单预览与实际收牌不同');
      row.targets+=actual.size;
      if(actual.size>1) row[giving?'splitPayments':'splitReturns']++;
    }
    if (playing) {
      trick.push(move.type==='PLAY_CARDS' ? {seat,kind:move.type,ids:[...move.cardIds].sort((a,b)=>a-b),burn:!!move.asBurn}
        : {seat,kind:move.type});
      if (!step.state.currentTrickHistory.length) {
        auditTrick(step.state,step.events,trick,row);
        trick.length=0;
      } else if (step.state.phase==='PLAYING') auditLive(state,step.state,trick,row,seat);
      // Check both lifetimes: a branch held from the first lead and a
      // fresh branch from the middle of a trick. Freeze even nested arrays
      // so a write through a shared reference cannot silently pass.
      const fresh=beginRollout(freezePosition(state));
      assert.deepEqual(fresh.step(move),step.events,'中途推演事件与正式牌局不符');
      assert.deepEqual(fresh.state,step.state,'中途推演状态与正式牌局不符');
      rollout ??= beginRollout(state);
      const events=rollout.step(move);
      assert.deepEqual(events,step.events,'推演事件与正式牌局不符');
      assert.deepEqual(rollout.state,step.state,'推演状态与正式牌局不符');
    }
    recorder.record(state,seat,move,step.events,forced);
    state=step.state;
  }
  assert.deepEqual(state.settlement,end.settlement);
  recorder.close(state);
  assert.deepEqual(game.settlement,end.settlement);
  assert.deepEqual(game.antiTribute,end.antiTribute);
  assert.equal(game.tributeShortfall,end.tributeShortfall);
  assert.equal(game.steps.length+row.transfers,tape.actions.length);
  const retry=replayDecisions(game);
  let next=retry.next();
  const review=new Review(match);
  const {marks,rewinds}=replayKeyReview(game);
  assert.deepEqual(review.marks,marks.map(m=>({...m,index:m.index+row.transfers})),'进还贡前后关键手定位不一致');
  const absolute=i=>i+row.transfers;
  assert.deepEqual(review.rewinds,new Map([...rewinds].map(([i,start])=>[absolute(i),absolute(start)])),'进还贡后改牌位置不一致');
  const editable=[];
  row.rewinds=rewinds.size;
  row.verifiedAlternatives=0;
  row.otherRewinds=marks.filter(m=>m.seat!==game.viewer && rewinds.has(m.index)).length;
  Object.assign(row,{keyHands:marks.length,covers:0,winds:0,traps:0,settledTraps:0,latePoints:0,burns:0});
  const keyed=new Map(marks.map(m=>[m.index,m]));
  let previousIndex=-1;
  for(const mark of marks) {
    assert(mark.index>previousIndex,'关键手未去重或顺序有误');
    previousIndex=mark.index;
    const step=game.steps[mark.index];
    assert.equal(step.kind,'PLAY_CARDS','不应定位到过牌或让牌');
    assert.equal(step.seat,mark.seat);
    assert.deepEqual(ids(step.cards),[...tape.actions[mark.index+row.transfers].cardIds].sort((a,b)=>a-b));
    if(mark.kind==='护三') {
      const before=review.seek(mark.index+row.transfers).match.state;
      assert.equal(before.currentTrickLastPlay.seat,mark.other);
      assert.equal(mark.other%2,mark.seat%2);
      assert.deepEqual(before.seats[mark.other].hand.map(c=>c.rank),['3']);
      row.covers++;
    } else if (mark.kind==='接风') {
      assert(step.lead && game.steps[mark.index-1].events.some(e=>e.type==='JIE_FENG' && e.seat===mark.seat));
      row.winds++;
    } else if(mark.kind==='闷牌') {
      assert(step.events.some(e=>e.type==='MEN_EXECUTED' && e.bySeat===mark.seat && e.victim===mark.other));
      row.traps++;
    } else if(mark.kind.includes('烧')) {
      assert(step.events.some(e=>e.type.startsWith('BURN_')));
      row.burns++;
    }
  }
  let lastPlay=-1;
  for (const [i,step] of game.steps.entries()) {
    if(step.cards.length) lastPlay=i;
    for(const event of step.events) {
      if(event.type==='POINT_OPENED') {
        assert.equal(keyed.get(lastPlay)?.seat,event.seat,'开点没有定位到本人出牌');
        if(i>lastPlay) row.latePoints++;
      }
      if(event.type==='JIE_FENG' && game.steps[i+1]?.lead)
        assert.equal(keyed.get(i+1)?.seat,event.seat,'没有定位到接风后第一手');
      if(event.type==='MEN_EXECUTED') {
        if (end.rules.menPai.condition==='last_three') {
          assert.equal(keyed.get(i)?.other,event.victim);
          assert.equal(keyed.get(i)?.kind,'闷牌');
        } else {
          assert.equal(i,game.steps.length-1);
          assert.notEqual(keyed.get(i)?.kind,'闷牌','结算闷牌不能算作最后一手的动作');
          row.settledTraps++;
        }
      }
    }
  }
  const choices=game.steps.flatMap((s,i)=>s.seat===game.viewer && !s.forcedPass?[i]:[]);
  const trial=choices[Math.floor(choices.length/3)];
  for(const [index,step] of game.steps.entries()){
    const i=index+row.transfers;
    row.at=i;
    const {cursor,match:original}=review.seek(i);
    const view=cursor.frame;
    const web=frame(game,index+1);
    assert.equal(actor(original.state),step.seat);
    if (step.kind==='PLAY_CARDS') row.plays++;
    assert.equal(view.currentTrick.lastPlay?.seat,web.lastPlay?.seat,'桌心出牌人不一致');
    assert.deepEqual(ids(view.currentTrick.lastPlay?.cards??[]),ids(web.lastPlay?.cards??[]),'桌心牌不一致');
    assert.deepEqual(ids(view.myHand),ids(web.hands[0]),'本人余牌不一致');
    assert.deepEqual(view.seats.map(p=>p.handCount),web.hands.map(cards=>cards.length),'六家余牌数不一致');
    if (step.seat===game.viewer) {
      assert.equal(next.value?.index,index);
      assert.deepEqual(next.value.state.antiTribute,original.state.antiTribute);
      assert.equal(next.value.state.tributeShortfall,original.state.tributeShortfall);
      assert.deepEqual(ids(next.value.state.seats[0].hand),ids(original.state.seats[0].hand),'重打起点手牌不一致');
      assert.equal(cursor.retry,!step.forcedPass);
      if (!step.forcedPass && canRevise(next.value.state,next.value.action)) editable.push(index);
      if (cursor.retry) row.retries++;
      if (index===trial) auditPractice(review,game,next.value,row);
      next=retry.next();
    }
    row.steps++;
  }
  assert(next.done);
  // Independent backward check: bound each search by the lead and the
  // actual award, including points confirmed after several replies.
  for (const {index,kind} of marks) {
    let first=index, last=index;
    const step=game.steps[index];
    if (kind==='开点') {
      last=game.steps.findIndex((s,i)=>i>=index && s.events.some(e=>e.type==='POINT_OPENED' && e.seat===step.seat));
      assert(last>=index);
    }
    if (kind==='接风' || (kind==='开点' && review.seek(absolute(index)).match.state.turnSubState.mustPlayFour)) first--;
    while(first>0 && !game.steps[first].lead) first--;
    const expected=editable.findLast(i=>i>=first && i<=last);
    assert.equal(rewinds.get(index),expected,kind+' 改牌应落在本次结算前最后一次可变选择');
    assert.equal(review.seek(absolute(index)).cursor.practiceAt,expected==null ? undefined : absolute(expected));
    if (expected!=null) {
      const trial=review.retry(absolute(expected));
      assert.equal(actor(trial.state),game.viewer);
      assert.equal(trial.trialChoice,trialChoice(game.steps[expected],false),'原局选择与牌谱不符');
      verifyAlternative(trial.state,game.steps[expected]);
      row.verifiedAlternatives++;
      assert.deepEqual(ids(trial.state.seats[game.viewer].hand),ids(frame(game,expected).hands[game.viewer]),'改牌未还原本人出牌前手牌');
    }
  }
  assert.equal(row.verifiedAlternatives,row.rewinds);
  assert.equal(row.branches,1);
  if (end.moment) {
    const web=momentIndex(game.steps,end.moment);
    assert.notEqual(web,undefined);
    assert.equal(review.highlight?.index,web+row.transfers);
    assert.equal(keyed.get(web)?.kind,end.moment.kind,'战报与关键手不一致');
    assert.equal(actor(review.seek(web+row.transfers).match.state),end.moment.seat);
    row.marks++;
  }
  delete row.at;
}
report('RUNNING');
for (const [preset,rule] of RULE_PRESETS.entries()) {
  if (baseline) for (const decks of [4,6]) for (let i=0;i<100;i++) {
    const seed=base+preset*1009+decks*137+i;
    try {
      auditReplies(rule,decks,seed,i);
    } catch(e) {
      const failure={rule:rule.id,decks,seed,i,error:String(e.stack??e)};
      failures.push(failure);
      save('search-'+rule.id+'-'+decks,failure);
      console.error('跟牌搜索',rule.id,decks,seed,e.message.slice(0,160));
      break;
    }
  }
  for (const decks of [4,6]) for (const level of BOT_LEVELS) {
    // Identical starting deals across difficulty levels. Each table keeps its own tribute.
    const settings={...defaults,preset,decks,level};
    let match;
    for (const round of [1,2]) {
      const seed=(base+preset*1009+decks*37+round*3011)%1e9;
      const row={rule:rule.id,decks,level,round,seed,steps:0,plays:0,transfers:0,retries:0,swaps:0,marks:0,branches:0,branchSteps:0,owed:0,paid:0,waived:0,short:0,masked:0};
      try {
        const previous=match?.state;
        match=deal(settings,match,seed);
        audit(match,row,previous);
        rows.push(row);
      } catch (e) {
        const name='failure-'+[rule.id,decks,level,round].join('-');
        const failure={...row,error:String(e.stack??e),file:name+'.json'};
        failures.push(failure);
        save(name,{failure,settings,match});
        console.error(name,row.at,e.message.slice(0,160));
        break;
      }
    }
  }
  report('RUNNING');
  console.log(rule.id,rows.length,'局通过',failures.length,'组失败');
}
const totals=report(failures.length?'FAIL':'PASS');
if (baseline) console.log({compared,search});
console.log(totals);
if(failures.length) process.exitCode=1;
