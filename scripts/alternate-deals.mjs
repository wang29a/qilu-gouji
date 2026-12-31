// Reconstruct legal continuations after buying threes. Allocation sees only
// the player's hand, public transfers, played IDs, and seat counts.
import assert from 'node:assert/strict';
import { sortCardsDesc } from '../packages/shared/src/index.ts';
import { hiddenDeals } from '../packages/engine/src/bot/endgame.ts';
import { moveCode } from '../packages/engine/scripts/probe.ts';
import { trickCardLabel } from '../packages/table/src/tableLabels.ts';

export function readPrefix(engine,initial,actions) {
  const deck=engine.createDeckForMode(initial.rules);
  const cards=new Map(deck.map(c=>[c.id,c]));
  const played=initial.seats.map(()=>[]);
  const trace=[];
  let state=initial;
  for(const action of actions) {
    const {actor,kind}=state.turnSubState;
    if(action.type==='PLAY_CARDS') played[actor].push(...action.cardIds.map(id=>cards.get(id)));
    // Only the uninterrupted, post-pass burn window is used as evidence.
    // A yield or a pre-emptive window has a different return path.
    const sub=state.turnSubState;
    const offer=kind==='GOUJI_OPPONENT' && action.type==='PASS' && !sub.burnsOffered &&
      !state.luanChanActive && !state.rules.shaoPai.burnFirst && !state.seats[sub.attacker].burningActive ?
      {attacker:sub.attacker,cards:sub.lastPlay.cards,seats:state.seats.map(p=>({
        seat:p.seat,openedPoint:p.openedPoint,finishRank:p.finishRank,exemptBieSan:p.exemptBieSan,
        offset:played[p.seat].length,
      }))}:null;
    const next=engine.applyAction(state,actor,action);
    trace.push({actor,kind,action,offer,events:JSON.stringify(next.events)});
    state=next.state;
  }
  return {state,deck,trace,played};
}

export function publicPosition(initial,{state,deck,trace,played}) {
  const seat=state.turnSubState.actor;
  const {rules}=initial;
  assert(rules.deckMode==='single4' && rules.bieSan.sixThrees && rules.bieSan.enabled);
  assert(initial.phase==='PLAYING' && !initial.tributeRecords.length);
  const own=state.seats[seat].hand;
  const observer={rules,playedFourSeats:state.playedFourSeats,seats:state.seats.map(p=>({
    seat:p.seat,exemptBieSan:p.exemptBieSan,hand:p.seat===seat?own:Array(p.hand.length).fill(null),
  }))};
  const start={...initial,matchId:'alternate',seed:0,seats:initial.seats.map(p=>({...p,hand:[]}))};
  const used=new Set(played.flat().concat(own).map(c=>c.id));
  assert.equal(used.size,played.flat().length+own.length);
  const pool=deck.filter(c=>!used.has(c.id));
  const fixed=played.map(()=>[]);
  // A publicly paid 2 cannot migrate to a different seat. Reserve it
  // before generating the remaining slots, even in a grouped allocation.
  for(const {seller,paidCard} of initial.buyThreeRecords) {
    if (!paidCard || used.has(paidCard.id)) continue;
    const pos=pool.findIndex(c=>c.id===paidCard.id);
    assert(pos>=0 && paidCard.rank==='2' && seller!==seat);
    fixed[seller].push(...pool.splice(pos,1));
    assert(observer.seats[seller].hand.length>0);
    observer.seats[seller].hand.pop();
  }
  return {seat,kind:state.turnSubState.kind,observer,played,trace,start,pool,fixed,counts:state.seats.map(p=>p.hand.length),
    ids:deck.map(c=>c.id).sort((a,b)=>a-b)};
}

function assemble(info,deal) {
  const {start,fixed,played,counts,seat}=info;
  const hands=deal.seats.map((p,s)=>sortCardsDesc(p.hand.concat(fixed[s])));
  // All six reserved threes have the same rank. Restore their public
  // physical IDs without changing any rank or the observer's hand.
  for(const {buyer,receivedThree:card} of start.buyThreeRecords) {
    if(!card || played[buyer].some(c=>c.id===card.id)) continue;
    const at=hands.findIndex(hand=>hand.some(c=>c.id===card.id));
    if(at===buyer) continue;
    assert(at>=0 && at!==seat && buyer!==seat);
    const a=hands[buyer].findIndex(c=>c.rank==='3'),b=hands[at].findIndex(c=>c.id===card.id);
    assert(a>=0);
    [hands[buyer][a],hands[at][b]]=[hands[at][b],hands[buyer][a]];
  }
  const seats=start.seats.map((p,s)=>({...p,hand:sortCardsDesc(hands[s].concat(played[s]))}));
  assert.deepEqual(hands.map(h=>h.length),counts);
  assert.deepEqual(hands[seat],info.observer.seats[seat].hand);
  assert.deepEqual(seats.flatMap(p=>p.hand.map(c=>c.id)).sort((a,b)=>a-b),info.ids);
  for(const p of seats) {
    assert.equal(p.hand.filter(c=>c.rank==='3').length,1);
    assert.equal(p.hand.filter(c=>c.rank==='4').length,1);
  }
  for(const {buyer,seller,receivedThree,paidCard} of start.buyThreeRecords) {
    if(receivedThree) assert(seats[buyer].hand.some(c=>c.id===receivedThree.id));
    if(paidCard) assert(seats[seller].hand.some(c=>c.id===paidCard.id));
  }
  return {...start,seats};
}

// Merely counting unplayed cards is insufficient. An earlier burn window
// can disappear or switch players when an unseen joker is moved.
export function replayPrefix(engine,info,start) {
  let state=start;
  for(const [i,{actor,kind,action,events}] of info.trace.entries()) {
    const turn=state.turnSubState;
    if(state.phase!=='PLAYING' || actor!==turn.actor || kind!==turn.kind) {
      const was=kind==='BURN_WINDOW',now=turn?.kind==='BURN_WINDOW';
      const reason=was && now?'burnSeat':was?'lostBurn':now?'newBurn':'order';
      return {reject:'turn',reason,step:i+1};
    }
    const next=engine.applyAction(state,actor,action);
    if(JSON.stringify(next.events)!==events) return {reject:'events',reason:'event',step:i+1};
    state=next.state;
  }
  if(state.phase!=='PLAYING' || state.turnSubState.actor!==info.seat ||
     state.turnSubState.kind!==info.kind || !state.luanChanActive)
    return {reject:'turn',reason:'order',step:info.trace.length+1};
  return {state};
}

// Fast necessary condition for scarce positions. Once the entire window
// passed, we know exactly who was offered a burn. If someone burned, later
// candidates are not observable, so skip that window altogether.
export function burnScreen(engine,info) {
  const {trace,played,fixed,counts,observer,seat}=info;
  const checks=counts.map(()=>[]);
  const cache=counts.map(()=>new Map());
  for(const [i,{offer,actor}] of trace.entries()) {
    if(!offer)continue;
    const eligible=new Set();
    let j=i+1;
    while(trace[j]?.kind==='BURN_WINDOW' && trace[j].action.type==='PASS')eligible.add(trace[j++].actor);
    if(!trace[j] || trace[j].kind==='BURN_WINDOW')continue;
    for(const p of offer.seats) {
      const s=p.seat;
      if(!counts[s] || s===seat || s===actor || s===offer.attacker || p.finishRank!==null)continue;
      if(observer.rules.kaiDian.enabled && !p.openedPoint)continue;
      if(!observer.rules.shaoPai.canBurnTeammate && s%2===offer.attacker%2)continue;
      const rest=fixed[s].concat(played[s].slice(p.offset));
      checks[s].push({step:i+2,accept:hand=>engine.canPlayerBurn(
        {...p,hand:sortCardsDesc(hand.concat(rest))},offer.attacker,actor,offer.cards,observer.rules)===eligible.has(s)});
    }
  }
  const seats=checks.map((_,i)=>i).filter(s=>checks[s].length);
  return deal=>{
    for(const s of seats) {
      const hand=deal.seats[s].hand;
      const signature=hand.map(c=>c.rank).join(',');
      let fail=cache[s].get(signature);
      if(fail===undefined) {
        fail=checks[s].find(c=>!c.accept(hand))?.step??0;
        if(cache[s].size>=50000)cache[s].clear();
        cache[s].set(signature,fail);
      }
      if(fail)return fail;
    }
    return 0;
  };
}

export function sampleDeals(engine,info,n,shuffleSeed,batches=5,screen=false) {
  const {seat,observer,pool}=info;
  const groups=[];
  const check=screen?burnScreen(engine,info):null;
  const exact=hiddenDeals(observer,seat,pool,n,1)?.length===0;
  for(const mode of exact?['exact']:['random','grouped']) {
    const tally={mode,attempts:0,turn:0,events:0,reasons:{},states:[]};
    // Use a separately shuffled public pool, never the planner's own
    // first five deterministically sampled hands or the actual deal seed.
    for(let batch=0;batch<batches && tally.states.length<n;batch++) {
      const shuffled=engine.shuffleCards(pool,shuffleSeed+104729*batch);
      const deals=hiddenDeals(observer,seat,shuffled,n,mode==='grouped'?n:0);
      assert(deals,'公开余牌分配失败');
      for(const deal of deals) {
        tally.attempts++;
        const step=check?.(deal);
        const result=step?{reject:'turn',reason:'screen',step}:replayPrefix(engine,info,assemble(info,deal));
        if(result.reject) {
          tally[result.reject]++;
          const why=tally.reasons[result.reason]??={count:0,first:result.step};
          why.count++;
        }
        else tally.states.push(result.state);
        if(tally.states.length===n) break;
      }
      if(exact) break;
    }
    assert.equal(tally.attempts,tally.states.length+tally.turn+tally.events);
    groups.push(tally);
  }
  return groups;
}

export function continueFrom(engine,position,action,level) {
  let s=position;
  const moves=[];
  while(!s.settlement) {
    assert(moves.length<2000);
    const seat=s.turnSubState.actor;
    if(moves.length) action=engine.isPublicForcedPass(s)?{type:'PASS'}:engine.chooseBotAction(s,seat,level);
    moves.push([seat,action]);
    s=engine.applyAction(s,seat,action).state;
  }
  const ranks=s.seats.map(p=>p.finishRank);
  assert.deepEqual([...ranks].sort(),[1,2,3,4,5,6]);
  const winner=s.settlement.winningTeam;
  assert.equal(winner,ranks[0]+ranks[2]+ranks[4]<=10?0:1);
  return {winner,ranks,traps:s.seats.map(p=>p.wasMenedBy),moves};
}

export function describe(action,hand) {
  if(action.type!=='PLAY_CARDS') return action.type==='PASS'?'过牌':'让牌';
  const cards=hand.filter(c=>action.cardIds.includes(c.id));
  assert.equal(cards.length,action.cardIds.length);
  return (action.asBurn?'烧 ':'')+trickCardLabel(cards);
}

export function trial(engine,state,actions,level) {
  const hands=state.seats.map(p=>p.hand.map(c=>c.id));
  const lines=actions.map(action=>continueFrom(engine,state,action,level));
  assert.deepEqual(state.seats.map(p=>p.hand.map(c=>c.id)),hands);
  assert.deepEqual(lines.map(l=>moveCode(l.moves[0][1])),actions.map(moveCode));
  return {hands,lines};
}
