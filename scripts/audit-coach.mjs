// One deal, two tape formats. Native includes tribute, ReplayRecorder starts
// at the first lead. A lesson must still show the same physical cards.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { actor, advance, deal, defaults } from '../apps/rust-mac/src/match.ts';
import { manualDecisions } from '../apps/rust-mac/src/coach.ts';
import { ReplayRecorder } from '../apps/server/src/room/ReplayRecorder.ts';
import { applyAction, chooseBotAction, isPublicForcedPass } from '../packages/engine/src/index.ts';
import { RULE_PRESETS } from '../packages/shared/src/index.ts';
import { coachRound, lessonCards, lessonPath, webDecisions } from '../packages/table/src/coach.ts';
import { unpackAction } from '../packages/table/src/savedTrial.ts';
import { trickCardLabel } from '../packages/table/src/tableLabels.ts';
import { createAuditDir } from './freeze-bots.mjs';

const [count='2',base='648112']=process.argv.slice(2);
const batches=Number(count), first=Number(base);
const rounds=batches*4*RULE_PRESETS.length;
assert(Number.isSafeInteger(batches) && batches>0 && Number.isSafeInteger(first) && first>=0 && first+rounds<=2**32);
const dir=createAuditDir('coach','replay');
const rows=[];
console.log('验收目录',dir);
const totals={rounds:0,exchanges:0,lessons:0,branches:0,actions:0,passes:0,finishes:0,
  opened:0,forfeited:0,viaFour:0,byOther:0};
function save(status,extra={}) {
  writeFileSync(join(dir,'result.json'),JSON.stringify({status,batches,first,...totals,...extra},null,2));
  writeFileSync(join(dir,'rounds.json'),JSON.stringify(rows,null,2));
}
function record(match) {
  let game, state=match.tape.start;
  const seats=state.seats.map((s,i)=>({...s,avatar:match.avatars[i]}));
  const recorder=new ReplayRecorder({saveReplay(g){game={...g,viewer:0};}},'验收',match.settings.level,seats,match.settings.series);
  for(const action of match.tape.actions) {
    const seat=actor(state);
    const next=applyAction(state,seat,action);
    recorder.record(state,seat,action,next.events,isPublicForcedPass(state));
    state=next.state;
  }
  recorder.close(state);
  assert.deepEqual(game.settlement,match.state.settlement);
  return game;
}

const ids=cards=>cards.map(c=>c.id).sort((a,b)=>a-b);
function validate(initial,line,frames,side,index) {
  // Expand the folded pass avatars and compare them to the actual actors.
  // A later pass can settle a rank on the preceding visible play.
  let state=initial, i=0;
  for(const pair of frames) {
    const cell=pair[side];
    if(typeof cell==='string') continue;
    assert.equal(cell.index,index+i);
    assert.equal(cell.lead,state.turnSubState.kind==='LEAD');
    const finishes=[];
    let point;
    for(const [j,seat] of [cell.seat,...cell.passed].entries()){
      const action=unpackAction(line.moves[i++]);
      assert.equal(actor(state),seat);
      if(j) assert.equal(action.type,'PASS');
      else assert.deepEqual(ids(cell.cards),[...(action.cardIds??[])].sort((a,b)=>a-b));
      const next=applyAction(state,seat,action);
      for(const event of next.events) {
        if(event.type!=='POINT_OPENED' && event.type!=='POINT_FORFEITED') continue;
        assert(!point,'同一栏同一步出现两个开点事件');
        const opened=event.type==='POINT_OPENED';
        const previous=state.turnSubState.mustPlayFour && state.previousTrick?.at(-1);
        if(previous) {
          assert.equal(previous.seat,event.seat);
          totals.viaFour++;
        }
        point={seat:event.seat,kind:opened?'开点':'弃点',choice:undefined,
          via:previous?trickCardLabel(previous.cards):undefined};
        totals[opened?'opened':'forfeited']++;
        if(event.seat!==cell.seat) totals.byOther++;
      }
      for(const e of next.events) if(e.type==='PLAYER_FINISHED_RANK') finishes.push([e.seat,e.rank]);
      if(action.type==='PASS') totals.passes++;
      state=next.state;
    }
    assert.deepEqual(cell.finishes.map(e=>[e.seat,e.rank]),finishes);
    assert.deepEqual(cell.point,point);
    totals.finishes+=finishes.length;
  }
  assert(state.settlement);
  assert.equal(i,line.moves.length);
  totals.actions+=i;
  totals.branches++;
}

function check(match) {
  const game=record(match);
  const before=JSON.stringify(match.tape);
  const native=[...manualDecisions(match.tape)], web=[...webDecisions(game)];
  const offset=match.tape.actions.length-game.steps.length;
  assert.deepEqual(native.map(d=>d.index-offset),web.map(d=>d.index));
  const task=coachRound(native);
  let step=task.next();
  while(!step.done) step=task.next();
  const lessons=JSON.parse(JSON.stringify(step.value));
  assert(lessons.length<=3 && new Set(lessons.map(l=>l.index)).size===lessons.length);
  for(const lesson of lessons) {
    const pos=native.findIndex(d=>d.index===lesson.index);
    const start=native[pos].state, other=web[pos];
    const original=lessonPath(start,lesson);
    const onWeb=lessonPath(other.state,{...lesson,index:other.index});
    for(const frame of onWeb.path.frames) for(const cell of frame)
      if(typeof cell!=='string') cell.index+=offset;
    assert.deepEqual(onWeb,original);
    for(const [side,line] of [lesson.a,lesson.b].entries()) {
      const cards=original.path.frames[0][side].cards;
      assert.deepEqual(ids(lessonCards(line,game.players[0].hand)),ids(cards));
      assert.deepEqual(ids(lessonCards(line,match.tape.start.seats.flatMap(p=>p.hand))),ids(cards));
      validate(start,line,original.path.frames,side,lesson.index);
    }
  }
  assert.equal(JSON.stringify(match.tape),before);
  const {rules,seed,roundNumber}=match.state;
  rows.push({seed,roundNumber,rules:rules.id,decks:rules.deckCount,offset,exchanges:game.tributes.length,
    lessons:lessons.map(l=>({topic:l.topic,step:l.index+1,actions:[l.a.moves.length,l.b.moves.length]}))});
  totals.exchanges+=game.tributes.length;
  totals.rounds++;
  totals.lessons+=lessons.length;
}

let seed=first;
save('RUNNING');
try {
  for(let n=0;n<batches;n++) for(const decks of [4,6]) for(const preset of RULE_PRESETS.keys()) {
    let prior;
    for(let round=0;round<2;round++) {
      const match=deal({...defaults,preset,decks},prior,seed);
      while(!match.state.settlement) {
        assert(match.tape.actions.length<4096);
        const manual=actor(match.state)===0 && match.state.phase==='PLAYING' && !isPublicForcedPass(match.state);
        advance(match,manual?chooseBotAction(match.state,0,'regular'):undefined);
      }
      check(match);
      prior=match;
      seed++;
    }
    save('RUNNING');
  }
  assert.equal(totals.rounds,rounds);
  assert(totals.lessons>0 && totals.branches===2*totals.lessons);
  save('PASS');
  console.log('PASS',totals);
} catch(error) {
  save('FAIL',{seed,error:String(error)});
  throw error;
}
