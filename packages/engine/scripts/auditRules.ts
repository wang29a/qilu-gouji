// pnpm exec tsx packages/engine/scripts/auditRules.ts [rounds per configuration] [seed] [custom]
import { strict as assert } from 'node:assert';
import { BOT_LEVELS, deckSpec, mergeRuleConfig, newSeries, RULE_PRESETS, scoreRound,
  type PublicGameEvent, type SeatIndex, type TributeRequirement } from '@gouji/shared';
import { applyAction, chooseBotAction, createMatchState, getAllowedActionsForSeat, isLegalViewerPlay,
  isPureGouji, projectStateForSeat, type GameState } from '../src/index.js';

const count = Number(process.argv[2] ?? 4);
const start = Number(process.argv[3] ?? 83177);
assert(Number.isSafeInteger(count) && count > 0 && Number.isSafeInteger(start) && start >= 0);
const seats = ([0,1,2,3,4,5] as const).map(seat =>
  ({seat, playerId:String(seat), nickname:String(seat), isBot:true})
) as Parameters<typeof createMatchState>[0]['seats'];
const custom = process.argv[4] === 'custom';
const totals = { rounds:0, moves:0, burns:0, counters:0, breaks:0, traps:0, transfers:0, waived:0,
  anti:0, opened:0, forfeited:0, winds:0, scrambles:0, yields:0, successes:0, failures:0 };

// Rebuild the settlement from public events, independently of seat counters.
function checkSettlement(s: GameState, steps: PublicGameEvent[][]) {
  const { rules, finishOrder: order } = s;
  const result = s.settlement!;
  const scores = [3,2,1,-1,-2,-3].map(n => n - Number(rules.kaiDian.enabled));
  const debts: TributeRequirement[] = [];
  function owe(fromSeat: SeatIndex, toSeat: SeatIndex, reason: TributeRequirement['reason'], count: number) {
    if (rules.tribute.enabled && count) debts.push({fromSeat, toSeat, reason, count});
  }
  const finished = new Set<SeatIndex>();
  const opened = new Set<SeatIndex>();
  const adjust = (seat: SeatIndex, delta: number) => {
    const rank = order.indexOf(seat);
    scores[rank] = scores[rank]! + delta;
  };
  const targets = new Map<SeatIndex, SeatIndex>();
  let ends = 0;
  for (const events of steps) for (const e of events) {
    if (e.type === 'BURN_STARTED') targets.set(e.burner, e.target);
    if (e.type === 'ROUND_ENDED') ends++;
    if (e.type === 'PLAYER_FINISHED_RANK') {
      assert(!finished.has(e.seat));
      finished.add(e.seat);
      assert.equal(order[e.rank - 1], e.seat);
    } else if (e.type === 'POINT_OPENED') {
      assert(!opened.has(e.seat) && rules.kaiDian.enabled);
      opened.add(e.seat);
      adjust(e.seat, 2);
    } else if (e.type === 'MEN_EXECUTED') {
      adjust(e.victim, -2);
      owe(e.victim, e.bySeat, 'MEN', rules.menPai.menTributeCount);
    } else if (e.type === 'BURN_SUCCEEDED') {
      adjust(e.burner, 2);
      adjust(e.target, -2);
      owe(e.target, e.burner, 'SHAO', rules.tribute.shaoTribute);
    } else if (e.type === 'BURN_FAILED') {
      adjust(e.burner, -2);
      if (e.penalty === 'extra_tribute') {
        // A direct break pays the player who beat the burn. Running out of
        // jokers without a reply pays the target of this leg of the burn.
        const played = events.find(x => x.type === 'CARDS_PLAYED');
        const creditor = played && played.seat !== e.burner ? played.seat : targets.get(e.burner);
        assert(creditor !== undefined);
        owe(e.burner, creditor, 'SHAO', rules.tribute.shaoTribute);
      }
    }
  }
  assert.equal(finished.size, 6);
  assert.equal(ends, 1);
  for (const seat of order) {
    if (rules.kaiDian.enabled && !opened.has(seat))
      owe(seat, ((seat+3)%6) as SeatIndex, 'DIAN', rules.kaiDian.unopenedPenaltyTribute);
  }
  for (const i of [0,1] as const) {
    const from = order[5-i]!, to = order[i]!;
    if (rules.endgame.playToFive || from%2 !== to%2) owe(from, to, 'LUO', rules.tribute.luoTribute[i]);
  }
  const keys = (list: TributeRequirement[]) => list.map(t=>[t.reason,t.fromSeat,t.toSeat,t.count].join('/')).sort();
  assert.deepEqual(keys(result.nextTributes), keys(debts));
  assert.deepEqual(result.rankings.map(r=>r.scoreDelta), scores);
  const sumA = order.reduce<number>((sum, seat, i) => sum + (seat%2 === 0 ? i+1 : 0), 0);
  assert.equal(result.winningTeam, sumA <= 10 ? 0 : 1);
  assert.deepEqual(result.rankings.map(r=>r.seat), order);
}
for (const preset of RULE_PRESETS) for (const deckCount of [4,6] as const) for (let mask=0; mask<16; mask++) {
  const rules = mergeRuleConfig(preset, {
    deckCount,
    ...(custom ? {
      endgame: {allowYield:true, playToFive:!!(mask&1),
        luanChanTrigger: ([0,3,4] as const)[mask%3], jieFengMode: (['clockwise_next','opponent','next_teammate'] as const)[Math.floor(mask/3)%3]},
      kaiDian: {enabled:!!(mask&2)},
      bieSan: {enabled:true, autoBuyThree:!!(mask&4), noThreeFallback: mask&8 ? 'redealt' as const : 'exempt' as const},
      menPai: {enabled:true, condition: (['last_three','unopened_last','holding_joker_or_2_when_caught','never_played_non3'] as const)[mask%4]},
      wildcard: {doubleBeatsSingleBigJoker:true, allowMixedJokers:!!(mask&8)},
      tribute: {enabled:mask!==0, antiTributeRule:'none' as const},
    } : { endgame: { allowYield:true } }),
    shaoPai:{ burnFirst:!!(mask&1), canBurnTeammate:!!(mask&2), firstHandJieShao:!!(mask&4), allowCounterBurn:!!(mask&8),
      ...(custom && {allowJieShao:mask%3!==0, mustHangJokerEveryHand:mask%5!==0}) },
  });
  const spec = deckSpec(rules);
  let series = newSeries('free');
  let previousTributes: TributeRequirement[] = [];
  for (let i=0; i<count; i++) {
    const seed = start + i * 839 + mask * 89 + deckCount;
    const result = createMatchState({ matchId:String(seed), roundNumber:i+1, seed, seats, rules, previousTributes });
    let s = result.state;
    for (const record of s.buyThreeRecords) {
      if (record.paidCard) assert.equal(record.paidCard.rank, '2');
    }
    const events = [result.events];
    const anti = [...new Set(previousTributes.map(t=>t.fromSeat))].filter(seat => {
      const hand = s.seats[seat].hand;
      const big = hand.filter(c=>c.rank==='BJ').length;
      const both = big + hand.filter(c=>c.rank==='SJ').length;
      return rules.tribute.antiTributeRule === 'four_jokers' ? both >= 4
        : rules.tribute.antiTributeRule === 'two_big_jokers_plus' && (big >= 2 || both >= 3);
    });
    assert.deepEqual(result.events.find(e=>e.type==='ANTI_TRIBUTE_TRIGGERED')?.seats ?? [], anti);
    if (anti.length) { totals.anti++; assert.equal(s.firstLeadSeat,anti[0]); }
    const due = anti.length ? [] : previousTributes;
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
            if (rules.bieSan.enabled && !p.exemptBieSan) assert(p.hand.some(c=>c.rank==='3'));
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
        const view = projectStateForSeat(s,actor);
        assert(view.allowedActions.includes(action.type === 'PLAY_CARDS' && action.asBurn ? 'BURN_PLAY' : action.type));
        if (action.type === 'PLAY_CARDS') {
          const cards = view.myHand.filter(c=>action.cardIds.includes(c.id));
          assert(isLegalViewerPlay(view,cards));
        }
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
        events.push(next.events);
        for (const event of next.events) {
          if (event.type === 'JIE_FENG') {
            const out = s.currentTrickLastPlay?.seat ?? actor;
            const live = next.state.seats.filter(p=>p.finishRank===null).map(p=>p.seat)
              .sort((a,b)=>(a-out+6)%6-(b-out+6)%6);
            const mode = rules.endgame.jieFengMode;
            const preferred = mode === 'opponent' ? live.find(n=>n===(out+3)%6)
              : mode === 'next_teammate' ? live.find(n=>n%2===out%2) : undefined;
            assert.equal(event.seat, preferred ?? live[0]);
            assert.equal(next.state.turnSubState.actor, event.seat);
            totals.winds++;
          }
          if (event.type === 'LUAN_CHAN_STARTED') {
            assert(!s.luanChanActive && event.remainingPlayers <= rules.endgame.luanChanTrigger);
            totals.scrambles++;
          }
          if (event.type === 'OPPONENT_YIELDED') totals.yields++;
          if (event.type === 'BURN_SUCCEEDED') totals.successes++;
          if (event.type === 'BURN_FAILED') totals.failures++;
          if (event.type === 'POINT_FORFEITED') totals.forfeited++;
          if (event.type === 'BURN_STARTED') {
            assert(!s.luanChanActive && (!rules.kaiDian.enabled || s.seats[actor].openedPoint));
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
            totals.opened++;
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
      checkSettlement(s, events);
      series = scoreRound(series, s.settlement!);
      assert.equal(series.wins[0]+series.wins[1], i+1);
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
