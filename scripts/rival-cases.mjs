// Only synthetic deals from audit-rivals. Never read a real player save.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOT_PROFILES, PRESET_SHANDONG_BIESAN as rules, sortCardsDesc } from '../packages/shared/src/index.ts';
import { aggressive, moveCode } from '../packages/engine/scripts/probe.ts';
import { trickCardLabel } from '../packages/table/src/tableLabels.ts';

export async function diagnose(dir, result, pairs) {
  const load = name => import(pathToFileURL(join(dir,name+'.mjs')).href);
  const next=await load('candidate'), old=await load('frozen');
  const {level}=result;
  function decide(state,policy) {
    assert.equal(state.phase,'PLAYING');
    if (next.isPublicForcedPass(state)) return {type:'PASS'};
    const seat=state.turnSubState.actor;
    if (seat===0) return aggressive(state,old.chooseBotAction,level);
    return (state.seats[seat].team===1 ? policy : old).chooseBotAction(state,seat,level);
  }
  function finish(at,action,policy) {
    let state=next.applyAction(at,at.turnSubState.actor,action).state;
    for(let step=0;!state.settlement;step++) {
      assert(step<2000,'推演超出步数');
      state=next.applyAction(state,state.turnSubState.actor,decide(state,policy)).state;
    }
    const s=state.settlement;
    const me=s.rankings.find(p=>p.seat===0);
    const probe={won:s.winningTeam===0,rank:me.finishRank,mened:me.wasMened,opened:me.openedPoint};
    const team=s.rankings.filter(p=>p.team===1);
    const actor=s.rankings.find(p=>p.seat===at.turnSubState.actor);
    return {probe,won:s.winningTeam===1,sum:team.reduce((n,p)=>n+p.finishRank,0),
      points:team.filter(p=>p.openedPoint).length,rank:actor.finishRank,opened:actor.openedPoint};
  }

  // Sensitivity check only. Keep controls, end cards and bought cards in
  // place. We do not know the distribution given everyone's earlier play.
  function variations(state,candidate,baseline) {
    const seat=state.turnSubState.actor;
    const known=new Set(state.buyThreeRecords.flatMap(r=>[r.paidCard?.id,r.receivedThree?.id]));
    const movable=c=>c.weight>4 && c.weight<15 && !known.has(c.id);
    const targets=state.seats.filter(p=>p.seat!==seat && !p.finishRank && p.hand.some(movable));
    if (targets.length<2) return [];
    const pool=targets.flatMap(p=>p.hand.filter(movable)).sort((a,b)=>a.id-b.id);
    const key=seats=>targets.map(p=>seats[p.seat].hand.map(c=>c.rank).sort().join(',')).join('|');
    const seen=new Set([key(state.seats)]), rows=[];
    const view=next.projectStateForSeat(state,seat);
    for(let i=0;i<96 && rows.length<24;i++) {
      const seed=state.seed+7919*(i+1);
      const cards=next.shuffleCards(pool,seed);
      const alt={...state,seats:state.seats.slice(),seed};
      for(const p of targets) {
        alt.seats[p.seat]={...p,hand:sortCardsDesc(p.hand.map(c=>movable(c)?cards.pop():c))};
      }
      assert.equal(cards.length,0);
      const id=key(alt.seats);
      if (seen.has(id)) continue;
      seen.add(id);
      assert.deepEqual(next.projectStateForSeat(alt,seat),view);
      assert.equal(moveCode(decide(alt,next)),moveCode(candidate),'替换暗牌后新版选择改变');
      assert.equal(moveCode(decide(alt,old)),moveCode(baseline),'替换暗牌后旧版选择改变');
      const a=finish(alt,candidate,old), b=finish(alt,baseline,old);
      rows.push({seed,won:[a.won,b.won],sum:[a.sum,b.sum],points:[a.points,b.points]});
    }
    return rows;
  }

  function branch(row) {
    const {profiles,seed,lead,split}=row;
    const seats=profiles.map((id,seat)=>({
      seat,playerId:'local'+seat,nickname:BOT_PROFILES[id].nickname,isBot:seat!==0,
    }));
    let {state}=next.createMatchState({matchId:String(seed),seed,seats,rules,roundNumber:1,firstLeadSeat:lead});
    for(let t=1;t<split.step;t++) {
      const action=decide(state,old);
      if (state.seats[state.turnSubState.actor].team===1)
        assert.equal(moveCode(action),moveCode(decide(state,next)),'第一次分歧提前 '+seed+' '+t);
      state=next.applyAction(state,state.turnSubState.actor,action).state;
    }
    const seat=state.turnSubState.actor;
    assert.equal(seat,split.seat);
    const actor=state.seats[seat];
    assert.equal(actor.team,1);
    const candidate=decide(state,next), baseline=decide(state,old);
    assert.equal(moveCode(candidate),split.next);
    assert.equal(moveCode(baseline),split.old);
    const label=action=>action.type==='PLAY_CARDS'
      ? (action.asBurn?'烧 ':'')+trickCardLabel(actor.hand.filter(c=>action.cardIds.includes(c.id)))
      : ({PASS:'过',YIELD_TO_TEAM:'让',FORFEIT_POINT:'弃点'})[action.type]??action.type;
    const last=state.currentTrickLastPlay;
    const visible = {
      actor:actor.nickname, seat, step:split.step, seed, lead, profiles, level,
      table:last ? seats[last.seat].nickname+' · '+trickCardLabel(last.cards) : '领牌',
      hand:actor.hand.map(c=>c.rank), next:label(candidate), old:label(baseline),
      seats:state.seats.map(p=>({name:p.nickname,remaining:p.hand.length,opened:p.openedPoint,rank:p.finishRank})),
    };
    // Rows hold the continuation fixed. Columns hold the first decision fixed.
    const both=finish(state,candidate,next), none=finish(state,baseline,old);
    assert.deepEqual(both.probe,row.pair[0]);
    assert.deepEqual(none.probe,row.pair[1]);
    const first=finish(state,candidate,old), later=finish(state,baseline,next);
    const delta=(a,b)=>Number(a.won)-Number(b.won);
    const effect=[delta(first,none),delta(both,later)];
    return {...visible,none,first,later,both,effect,variants:variations(state,candidate,baseline)};
  }
  const cases=pairs.filter(row=>row.split).map(branch);
  assert.equal(cases.length,result.changed.moves);
  const count=direction=>cases.filter(c=>c.effect.every(x=>x===direction)).length;
  const summary={level,seedBase:result.seedBase,total:result.n,splits:cases.length,variants:cases.reduce((n,c)=>n+c.variants.length,0),
    won:count(1),lost:count(-1),
    unchanged:count(0),dependent:cases.length-count(1)-count(-1)-count(0)};
  const report={summary,cases};
  writeFileSync(join(dir,'cases.json'),JSON.stringify(report,null,2));
  return report;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  for (const dir of process.argv.slice(2)) {
    const {result}=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'));
    const pairs=readFileSync(join(dir,'pairs.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
    console.log((await diagnose(dir,result,pairs)).summary);
  }
}
