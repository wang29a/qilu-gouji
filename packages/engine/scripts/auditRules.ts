// pnpm exec tsx packages/engine/scripts/auditRules.ts [rounds per configuration] [seed]
import { strict as assert } from 'node:assert';
import { BOT_LEVELS, deckSpec, mergeRuleConfig, RULE_PRESETS, type TributeRequirement } from '@gouji/shared';
import { applyAction, chooseBotAction, createMatchState, getAllowedActionsForSeat, isPureGouji } from '../src/index.js';

const count = Number(process.argv[2] ?? 4);
const start = Number(process.argv[3] ?? 83177);
assert(Number.isSafeInteger(count) && count > 0 && Number.isSafeInteger(start) && start >= 0);
const seats = ([0,1,2,3,4,5] as const).map(seat =>
  ({seat, playerId:String(seat), nickname:String(seat), isBot:true})
) as Parameters<typeof createMatchState>[0]['seats'];
const totals = { rounds:0, moves:0, burns:0, counters:0, breaks:0, traps:0, transfers:0, waived:0 };
for (const preset of RULE_PRESETS) for (const deckCount of [4,6] as const) for (let mask=0; mask<16; mask++) {
  const rules = mergeRuleConfig(preset, {
    deckCount, endgame:{ allowYield:true },
    shaoPai:{ burnFirst:!!(mask&1), canBurnTeammate:!!(mask&2), firstHandJieShao:!!(mask&4), allowCounterBurn:!!(mask&8) },
  });
  const spec = deckSpec(rules);
  let previousTributes: TributeRequirement[] = [];
  for (let i=0; i<count; i++) {
    const seed = start + i * 839 + mask * 89 + deckCount;
    const result = createMatchState({ matchId:String(seed), seed, seats, rules, previousTributes });
    let s = result.state;
    for (const record of s.buyThreeRecords) {
      if (record.paidCard) assert.equal(record.paidCard.rank, '2');
    }
    const due = result.events.some(e=>e.type==='ANTI_TRIBUTE_TRIGGERED') ? [] : previousTributes;
    const wallet = s.seats.map(p=>p.hand.filter(c=>c.weight>=15).map(c=>c.weight).sort((a,b)=>b-a));
    const paid = due.map(({count,...t})=>({ ...t, weights:wallet[t.fromSeat]!.splice(0,count) })).filter(t=>t.weights.length);
    totals.waived += due.reduce((n,t)=>n+t.count,0)-paid.reduce((n,t)=>n+t.weights.length,0);
    const played = new Set<number>();
    let checked = false;
    let steps = 0;
    try {
      while (s.phase !== 'ROUND_END') {
        assert(++steps < 1800);
        if (s.phase === 'PLAYING' && !checked) {
          checked = true;
          assert.equal(new Set(s.seats.flatMap(p=>p.hand.map(c=>c.id))).size, spec.total);
          for (const p of s.seats) {
            assert.equal(p.hand.length, spec.perSeat);
            if (spec.threes === 6) assert.equal(p.hand.filter(c=>c.rank==='3').length, 1);
            if (spec.fours === 6) assert.equal(p.hand.filter(c=>c.rank==='4').length, 1);
          }
          assert.deepEqual(s.tributeRecords.map(({fromSeat,toSeat,reason,tributeCards,returnCards})=>{
            assert.equal(tributeCards.length, returnCards.length);
            return {fromSeat,toSeat,reason,weights:tributeCards.map(c=>c.weight)};
          }),paid);
          totals.transfers += paid.length;
        }
        const actor = s.phase === 'PLAYING' ? s.turnSubState.actor
          : s.seats.find(p=>getAllowedActionsForSeat(s,p.seat).length)!.seat;
        assert.equal(s.seats[actor].finishRank,null);
        const level = BOT_LEVELS[(actor + i + mask) % BOT_LEVELS.length]!;
        const action = chooseBotAction(s,actor,level);
        const next = applyAction(s,actor,action);
        if (action.type === 'PLAY_CARDS') {
          for (const id of action.cardIds) {
            assert(!played.has(id));
            played.add(id);
          }
        }
        const activeBurns = next.state.seats.filter(p=>p.burningActive);
        assert(activeBurns.length <= 1);
        if (next.state.phase === 'ROUND_END') assert.equal(activeBurns.length,0);
        for (const event of next.events) {
          if (event.type === 'BURN_STARTED') {
            assert(!s.luanChanActive && s.seats[actor].openedPoint);
            assert.equal(!!event.counter, s.seats[event.target].burningActive);
            if (event.counter) { assert(rules.shaoPai.allowCounterBurn); totals.counters++; }
            totals.burns++;
          }
          if (event.type === 'BURN_BROKEN') {
            assert(s.currentTrickLastPlay?.isBurn);
            assert.equal(event.bySeat,(event.burner+3)%6);
            totals.breaks++;
          }
          if (event.type === 'MEN_EXECUTED') {
            assert.notEqual(event.victim % 2, event.bySeat % 2);
            totals.traps++;
          }
          if (event.type === 'POINT_OPENED') {
            assert(!s.seats[event.seat].forfeitedPoint);
            assert((s.turnSubState.kind==='LEAD' && s.turnSubState.mustPlayFour) ||
              (s.currentTrickLastPlay && isPureGouji(s.currentTrickLastPlay)));
          }
        }
        s = next.state;
        totals.moves++;
      }
      assert(checked);
      assert.equal(played.size + s.seats.reduce((sum,p)=>sum+p.hand.length,0),spec.total);
      assert.deepEqual(s.settlement!.rankings.map(p=>p.finishRank),[1,2,3,4,5,6]);
      previousTributes = s.settlement!.nextTributes;
      let prior = -1;
      for (const t of previousTributes) {
        const priority = ['DIAN','SHAO','MEN','LUO'].indexOf(t.reason);
        assert(priority >= prior);
        prior = priority;
        assert.notEqual(t.fromSeat,t.toSeat);
      }
      totals.rounds++;
    } catch (error) {
      console.error({preset:preset.id,deckCount,mask,seed,steps,phase:s.phase,turn:s.turnSubState.kind,actor:s.turnSubState.actor});
      throw error;
    }
  }
}
console.log(totals);
