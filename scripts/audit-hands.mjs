// Offline calibration only. Replay the first table of each pair once.
// An allocation receives the public counts, never the archived hands.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BOT_PROFILES, PRESET_SHANDONG_BIESAN as rules, sortCardsDesc } from '../packages/shared/src/index.ts';
import { applyAction, createMatchState, mulberry32, parsePlay } from '../packages/engine/src/index.ts';
import { burnDeals, hiddenDeals } from '../packages/engine/src/bot/endgame.ts';
import { burnFilter } from '../packages/engine/src/burnHistory.ts';
import { unseenCards } from '../packages/engine/src/bot/memory.ts';
import { createAuditDir } from './freeze-bots.mjs';

assert(process.argv[2], 'pnpm qa:hands <换边验收目录>');
const source=resolve(process.argv[2]);
const meta=JSON.parse(readFileSync(join(source,'result.json'),'utf8'));
assert.equal(meta.status,'PASS');
const dir=createAuditDir('hands',meta.level);
console.log('验收目录',dir);
const buckets=['1–3','4–7','8–12','13+'].map(range=>({
  range,hands:0,actual:0,random:0,grouped:0,mix:0,randomBrier:0,groupedBrier:0,mixBrier:0,
}));
const seen=new Set();
const burns={checked:0,informed:0,exact:0,combinations:0,kept:0,unique:0};
let observations=0,exact=0;
function save(status,error) {
  writeFileSync(join(dir,'result.json'),JSON.stringify({
    status,source,error,deals:seen.size,observations,exact,buckets,burns,
  },null,2));
}

function sample(state,actor,first) {
  const masked={...state,seed:0,seats:state.seats.map(p=>p.seat===actor?p:
    {...p,hand:Array(p.hand.length).fill(null)})};
  const pool=sortCardsDesc(unseenCards(masked,actor));
  // Every decision is eligible for a consistency check, even if this
  // observer has already contributed to the short-hand calibration.
  burns.checked++;
  const accept=burnFilter(masked,actor);
  if(accept) {
    burns.informed++;
    assert(accept(state),'原局被误判为不符合公开烧牌记录 '+state.seed);
    const remaining=burnDeals(masked,actor,pool);
    if(remaining){
      const key=s=>s.seats.map(p=>sortCardsDesc(p.hand).map(c=>c.rank).join(',')).join('/');
      const all=hiddenDeals(masked,actor,pool,96,0,true);
      assert(all && all.length<=96 && remaining.length<=12);
      assert.deepEqual(remaining.map(key),all.filter(accept).map(key));
      const distinct=new Set(remaining.map(key));
      assert(distinct.has(key(state)),'未覆盖原局余牌 '+state.seed);
      burns.exact++;
      burns.combinations+=all.length;
      burns.kept+=remaining.length;
      if(distinct.size===1)burns.unique++;
    }
  }
  if(!first)return;
  // Use identical budgets throughout. The live planner can afford more
  // trials near a trap. Grouped worlds there are only a tie breaker.
  const grouped=hiddenDeals(masked,actor,pool,5,3);
  assert(grouped,'公开账本与余牌数不一致');
  if(!grouped.length){exact++;return;}
  const random=hiddenDeals(masked,actor,pool,5);
  assert.equal(random?.length,5);
  observations++;
  for(const p of state.seats) {
    if(p.seat===actor || p.finishRank!==null || p.exemptBieSan || p.hand.length<=1)continue;
    const count=p.hand.length-1;
    const bucket=buckets[count<=3?0:count<=7?1:count<=12?2:3];
    const intact=world=>{
      const cards=world.seats[p.seat].hand.filter(c=>c.rank!=='3');
      assert.equal(cards.length,count);
      return Number(!!parsePlay(cards,rules));
    };
    const predicted=worlds=>worlds.reduce((sum,w)=>sum+intact(w),0)/worlds.length;
    const estimates={random:predicted(random),grouped:predicted(grouped)};
    // A diagnostic midpoint, not the weights used in a real decision.
    estimates.mix=(estimates.random+estimates.grouped)/2;
    const actual=intact(state);
    bucket.hands++;
    bucket.actual+=actual;
    for(const [kind,value] of Object.entries(estimates)) {
      bucket[kind]+=value;
      bucket[kind+'Brier']+=(value-actual)**2;
    }
  }
}

function audit({i,seed,profiles,lead,games}) {
  assert(Number.isInteger(i)&&i>=0&&i<meta.n&&!seen.has(i));
  assert.equal(seed,Math.floor(mulberry32(meta.seedBase+i)()*1e9));
  assert.equal(lead,i%6);
  const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
  let {state}=createMatchState({seed,seats,matchId:String(seed),firstLeadSeat:lead,rules});
  state.burnHistory={};
  const visited=new Set();
  for(const action of games[0].actions) {
    const {actor}=state.turnSubState;
    const active=state.seats.filter(p=>p.finishRank===null);
    const key=active.length+'-'+actor;
    if(state.luanChanActive && (active.length===3||active.length===4) &&
       active.reduce((sum,p)=>sum+p.hand.length,0)<=42) {
      sample(state,actor,!visited.has(key));
      visited.add(key);
    }
    state=applyAction(state,actor,action).state;
  }
  assert.equal(state.settlement.winningTeam,games[0].winner);
  assert.deepEqual(state.seats.map(p=>p.finishRank),games[0].ranks);
  seen.add(i);
}

save('RUNNING');
try {
  for(const file of readdirSync(source).filter(f=>/^pairs-\d+\.jsonl$/.test(f)).sort()) {
    for(const line of readFileSync(join(source,file),'utf8').trim().split('\n'))audit(JSON.parse(line));
  }
  assert.equal(seen.size,meta.n);
  for(const bucket of buckets) {
    for(const key of ['actual','random','grouped','mix','randomBrier','groupedBrier','mixBrier'])
      bucket[key]=bucket.hands?bucket[key]/bucket.hands:null;
  }
  save('PASS');
  console.table(buckets.map(b=>Object.fromEntries(Object.entries(b).map(([k,v])=>
    [k,typeof v==='number'&&!Number.isInteger(v)?+v.toFixed(4):v]))));
} catch(error) {
  save('FAIL',String(error));
  throw error;
}
