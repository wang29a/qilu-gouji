// pnpm exec tsx packages/engine/scripts/strategyReport.ts [expert 200 721932]
// Repeat the same independent deals after each change. No tributes carry over.
import { PRESET_SHANDONG_BIESAN as rules, type Card, type SeatIndex } from '@gouji/shared';
import {
  applyAction, canOpenPoint, chooseBotAction, createMatchState, groupHandByRank, isPureGouji, parsePlay, type SeatInput,
} from '../src/index.js';

const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
  seat, playerId: String(seat), nickname: String(seat), isBot: true,
})) as [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];

const [, , level = 'regular', count = '100', start = '357'] = process.argv;
const rounds = Number(count), firstSeed = Number(start);
if ((level !== 'beginner' && level !== 'regular' && level !== 'expert' && level !== 'master') ||
    !Number.isSafeInteger(rounds) || rounds < 1 || !Number.isSafeInteger(firstSeed)) {
  throw new Error('请输入 AI 等级、正整数局数和起始种子');
}
const totals = {
  level, rounds, firstSeed, responses: 0, pressed: 0, usedTwoOrJoker: 0, splitNatural: 0,
  firstLeadsWithLow: 0, firstLedLow: 0, singleTwoReplies: 0, gainedLead: 0,
  opened: 0, burns: 0, successfulBurns: 0, failedBurns: 0, trapped: 0, trappedOnFour: 0,
  unopened: { noPureGroup: 0, neverHadLeadWithGroup: 0, deferredOnce: 0, deferredRepeatedly: 0, attempted: 0 },
  repeatedDeferralExamples: [] as { seed: number; seat: SeatIndex; steps: number[] }[],
  tributes: { DIAN: 0, SHAO: 0, MEN: 0, LUO: 0 },
};

function hasPureGroup(hand: Card[]) {
  return [...groupHandByRank(hand).values()].some(group => isPureGouji(parsePlay(group, rules)!));
}

for (let i = 0; i < totals.rounds; i++) {
  const seed = firstSeed + i * 173;
  let { state } = createMatchState({ matchId: String(seed), seed, seats, rules });
  let steps = 0;
  const led = new Set<SeatIndex>();
  // Retain observations only for the report. Bot decisions never read the trace.
  const pointTrace = state.seats.map(p => ({
    dealtPure: hasPureGroup(p.hand), attempted: false, deferred: [] as number[],
  }));
  let waitingForLead: SeatIndex | undefined;
  while (state.phase === 'PLAYING' && ++steps <= 2000) {
    const sub = state.turnSubState;
    const seat = sub.actor;
    const player = state.seats[seat];
    const action = chooseBotAction(state, seat, level);
    const play = action.type === 'PLAY_CARDS'
      ? parsePlay(player.hand.filter(c => action.cardIds.includes(c.id)), rules) : null;
    if (play && canOpenPoint(state, seat)) {
      const trace = pointTrace[seat]!;
      if (isPureGouji(play)) trace.attempted = true;
      else if (sub.kind === 'LEAD' && !sub.mustPlayFour && !sub.mustHangJoker && hasPureGroup(player.hand)) {
        trace.deferred.push(steps);
      }
    }
    if (sub.kind === 'LEAD') {
      if (waitingForLead === seat) totals.gainedLead++;
      waitingForLead = undefined;
      if (!sub.mustPlayFour && !sub.mustHangJoker && !led.has(seat)) {
        led.add(seat);
        const low = player.hand.filter(c => c.weight >= 5 && c.weight <= 9);
        if (player.hand.length >= 18 && low.length) {
          totals.firstLeadsWithLow++;
          if (action.type === 'PLAY_CARDS' && action.cardIds.every(id => low.some(c => c.id === id))) {
            totals.firstLedLow++;
          }
        }
      }
    }
    const result = applyAction(state, seat, action);
    if (sub.kind !== 'LEAD' && sub.kind !== 'BURN_WINDOW') {
      const target = state.seats[sub.lastPlay.seat];
      if (player.hand.length > 6 && target.hand.length > 4 && action.type === 'PLAY_CARDS' &&
          action.cardIds.length === 1 && player.hand.some(c => c.id === action.cardIds[0] && c.rank === '2')) {
        totals.singleTwoReplies++;
        waitingForLead = seat;
      }
      if (target.team !== player.team && player.hand.length > 12 && target.hand.length > 5) {
        totals.responses++;
        if (play) {
          totals.pressed++;
          if (play.hasJoker || play.twoCount) totals.usedTwoOrJoker++;
          else if (!play.isGouji) {
            const full = player.hand.filter(c => c.rank === play.baseRank);
            if (isPureGouji(parsePlay(full, rules)!)) totals.splitNatural++;
          }
        }
      }
    }
    for (const e of result.events) {
      if (e.type === 'POINT_OPENED') totals.opened++;
      if (e.type === 'BURN_STARTED') totals.burns++;
      if (e.type === 'BURN_SUCCEEDED') totals.successfulBurns++;
      if (e.type === 'BURN_FAILED') totals.failedBurns++;
      if (e.type === 'MEN_EXECUTED') {
        totals.trapped++;
        if (state.currentTrickLastPlay?.baseRank === '4') totals.trappedOnFour++;
      }
    }
    state = result.state;
  }
  if (!state.settlement) throw new Error('未结算的牌局 ' + seed);
  for (const { seat, openedPoint } of state.settlement.rankings) {
    if (openedPoint) continue;
    const trace = pointTrace[seat]!;
    if (trace.attempted) totals.unopened.attempted++;
    else if (!trace.dealtPure) totals.unopened.noPureGroup++;
    else if (!trace.deferred.length) totals.unopened.neverHadLeadWithGroup++;
    else if (trace.deferred.length === 1) totals.unopened.deferredOnce++;
    else {
      totals.unopened.deferredRepeatedly++;
      if (totals.repeatedDeferralExamples.length < 3) {
        totals.repeatedDeferralExamples.push({ seed, seat, steps: trace.deferred });
      }
    }
  }
  for (const item of state.settlement.nextTributes) totals.tributes[item.reason] += item.count;
}

const missed = Object.values(totals.unopened).reduce((sum, count) => sum + count, 0);
if (missed + totals.opened !== rounds * seats.length) throw new Error('开点统计与总座次不符');
console.log(JSON.stringify(totals, null, 2));
