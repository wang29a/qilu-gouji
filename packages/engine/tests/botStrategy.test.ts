import { expect, it } from 'vitest';
import { PRESET_SHANDONG_BIESAN as rules, type Card, type Rank, type SeatIndex, type TributeRequirement } from '@gouji/shared';
import {
  applyAction, chooseBotAction, createDeckForMode, createMatchState, isPureGouji, lastAvailableRank, opponentOf,
  type GameState, type SeatInput,
} from '../src/index.js';

const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
  seat, playerId: String(seat), nickname: String(seat), isBot: true,
})) as [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
const start = (seed = 357, previousTributes?: TributeRequirement[]) =>
  createMatchState({ matchId: 'bot', seed, rules, seats, firstLeadSeat: (seed % 6) as SeatIndex, previousTributes });
const deck = createDeckForMode('full_216');
function hand(...ranks: Rank[]) {
  const pool = [...deck];
  return ranks.map(rank => pool.splice(pool.findIndex(c => c.rank === rank), 1)[0]!);
}
function play(cards: Card[]) {
  return { type: 'PLAY_CARDS' as const, cardIds: cards.map(c => c.id) };
}
function attack(cards: Card[], rest: Card[] = hand('4', '5', '6', '7', '8', '3')) {
  const { state } = start(360);
  state.seats[0].hand = [...cards, ...rest];
  return applyAction(state, 0, play(cards)).state;
}
const pass = { type: 'PASS' } as const;

it.each(['beginner', 'regular', 'expert', 'master'] as const)('%s 起手先走普通牌，留六张 J 接对头', level => {
  const { state } = start(360);
  const jacks = hand('J', 'J', 'J', 'J', 'J', 'J');
  state.seats[0].hand = [...jacks, ...hand('A', 'A', '6', '6', '4', '3')];
  expect(chooseBotAction(state, 0, level)).toEqual(play(hand('6', '6')));
  const tens = hand('10', '10', '10', '10', '10', '10');
  state.seats[3].hand = [...tens, ...hand('7', '4', '3')];
  state.turnSubState.actor = 3;
  const duel = applyAction(state, 3, play(tens)).state;
  expect(chooseBotAction(duel, 0, level)).toEqual(play(jacks));
});

it.each(['beginner', 'regular', 'expert', 'master'] as const)('%s 换人领牌也先走小整组，开点窗口缩短时改争点', level => {
  const { state } = start(360);
  state.playedRanks = { '7': 1, '2': 1 };
  state.seats[0].hand = hand('A', 'A', 'Q', 'Q', 'Q', 'J', 'J', '10', '10', '9', '8', '8',
    '7', '7', '6', '5', '5', '5', '2', '4', '3');
  expect(chooseBotAction(state, 0, level)).toEqual(play(hand('5', '5', '5')));
  state.seats[1].hand = hand('8', '9', '3');
  expect(chooseBotAction(state, 0, level)).toEqual(play(hand('Q', 'Q', 'Q')));
});

it.each(['regular', 'expert', 'master'] as const)('%s 单 2 压 A 拿牌权，随后用纯牌争点', level => {
  const s = attack(hand('A'));
  s.seats[1].hand = hand('Q', 'Q', 'Q', '2', 'BJ', '5', '4', '3');
  const a = chooseBotAction(s, 1, level);
  expect(a).toEqual(play(hand('2')));
  const duel = applyAction(s, 1, a).state;
  expect(duel.turnSubState).toMatchObject({ kind: 'GOUJI_OPPONENT', actor: 4 });
  const next = applyAction(duel, 4, pass).state;
  expect(next.turnSubState).toMatchObject({ kind: 'LEAD', actor: 1 });
  expect(next.seats[1].openedPoint).toBe(false);
  expect(chooseBotAction(next, 1, level)).toEqual(play(hand('Q', 'Q', 'Q')));
});

it.each(['expert', 'master'] as const)('%s 不为首手小单抢牌，中途能用富余的 2 换一手四张 7', level => {
  const s = attack(hand('6'), hand('5', '5', '8', '8', '8', '9', '9', '9', '10', '10', 'Q', 'Q', 'K', 'A', '2', '4', '3'));
  s.seats[1].hand = hand('2', '2', '2', 'SJ', 'A', 'A', 'A', 'A', 'K', 'Q', 'Q', 'J', 'J', 'J', 'J',
    '9', '9', '9', '9', '9', '7', '7', '7', '7', '4', '3');
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  s.seats[3].openedPoint = true;
  const a = chooseBotAction(s, 1, level);
  expect(a).toEqual(play(hand('2')));
  const next = applyAction(applyAction(s, 1, a).state, 4, pass).state;
  expect(chooseBotAction(next, 1, level)).toEqual(play(hand('7', '7', '7', '7')));
  s.seats[1].hand.push(...hand('8'));
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('8')));
});

it('已开点仍会拿单 2 换一手小牌，乱缠时不再假设只有对头能接', () => {
  const s = attack(hand('Q'), hand('5', '6', '7', '8', '9', '10', '4', '3'));
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('2', '2', '2', '6', '6', '6', '6', '3');
  expect(chooseBotAction(s, 1, 'expert')).toEqual(play(hand('2')));
  s.luanChanActive = true;
  expect(chooseBotAction(s, 1, 'expert')).toEqual(pass);
});

it('单 2 不抢联邦，不随意耗掉最后一张控制牌，大师能认出场外无王', () => {
  const s = attack(hand('A'), hand('5', '6', '7', '8', '9', '10', '4', '3'));
  s.seats[1].hand = hand('2', 'Q', 'Q', 'Q', '5', '4', '3');
  expect(chooseBotAction(s, 1, 'master')).toEqual(pass);
  s.playedRanks = { A: 1, SJ: 4, BJ: 4 };
  expect(chooseBotAction(s, 1, 'master')).toEqual(play(hand('2')));
  const ally = applyAction(s, 1, pass).state;
  ally.seats[2].hand = hand('2', '2', '2', 'Q', 'Q', 'Q', '5', '4', '3');
  expect(chooseBotAction(ally, 2, 'master')).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 争头科时有大王护尾，用单 2 接小单，但优先顺走散张', level => {
  const s = attack(hand('8'), hand('5', '6', '9', '9', 'Q', 'K', '2', '3'));
  const me = s.seats[1];
  me.openedPoint = true;
  me.hand = hand('5', '5', '5', '7', '7', 'Q', 'Q', '2', '2', 'BJ', '3');
  expect(chooseBotAction(s, 1, 'regular')).toEqual(pass);
  const move = chooseBotAction(s, 1, level);
  expect(move).toEqual(play(hand('2')));
  const duel = applyAction(s, 1, move).state;
  expect(duel.turnSubState).toMatchObject({ kind: 'GOUJI_OPPONENT', actor: 4 });
  me.hand.push(...hand('10'));
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('10')));
  me.hand.pop();
  s.finishOrder.push(5);
  s.seats[5].finishRank = 1;
  s.seats[5].hand = [];
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 对头单 2 抢先手，有双王就用小王拦，只有大王则留后手', level => {
  const s = attack(hand('2'), hand('5', '6', '7', '8', '9', '10', '3'));
  const me = s.seats[3];
  me.hand = hand('5', '5', '7', '7', 'K', 'K', 'SJ', 'BJ', '4', '3');
  expect(chooseBotAction(s, 3, 'regular')).toEqual(pass);
  const move = chooseBotAction(s, 3, level);
  expect(move).toEqual(play(hand('SJ')));
  expect(applyAction(s, 3, move).state.seats[3].hand.some(c => c.rank === 'BJ')).toBe(true);
  me.hand = me.hand.filter(c => c.rank !== 'SJ');
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 开点后有大王护尾，能把整组 K 贴 2 接走，不抢联邦', level => {
  const s = attack(hand('9', '9', '9'));
  const cards = hand('5', '5', '7', '7', 'K', 'K', '2', 'BJ', '3');
  s.seats[1].openedPoint = true;
  s.seats[1].hand = cards;
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('K', 'K', '2')));
  const ally = applyAction(s, 1, pass).state;
  ally.seats[2].openedPoint = true;
  ally.seats[2].hand = cards;
  expect(chooseBotAction(ally, 2, level)).toEqual(pass);
});

it('首轮真人仍可纯够级争点，赢牌权后必须发 4 才开点', () => {
  const jacks = hand('J', 'J', 'J', 'J', 'J', 'J');
  const state = attack(jacks);
  expect(state.seats[0].openedPoint).toBe(false);
  const next = applyAction(state, 3, pass).state;
  expect(next.seats[0].openedPoint).toBe(false);
  expect(next.turnSubState).toMatchObject({ kind: 'LEAD', actor: 0, mustPlayFour: true });
  expect(applyAction(next, 0, play(hand('4'))).state.seats[0].openedPoint).toBe(true);
});

it('开局不为压小对子抢出对 K，进入中盘仍然可以主动争点', () => {
  const s = attack(hand('5', '5'));
  s.seats[1].hand = hand('K', 'K', 'BJ', '9', '7', '4', '3');
  for (const level of ['beginner', 'regular', 'expert', 'master'] as const) {
    expect(chooseBotAction(s, 1, level)).toEqual(pass);
  }
  s.seats[1].hasPlayedNonThree = true;
  expect(chooseBotAction(s, 1, 'master')).toEqual(play(hand('K','K')));
});

it('点：不拆三张 Q 接单张，拿到牌权后先争点', () => {
  const state = attack(hand('8'));
  state.seats[1].hand = hand('Q', 'Q', 'Q', '2', 'BJ', '5', '4', '3');
  expect(chooseBotAction(state, 1)).toEqual(pass);
  state.turnSubState = { kind: 'LEAD', actor: 1, mustHangJoker: false };
  expect(chooseBotAction(state, 1)).toEqual(play(hand('Q', 'Q', 'Q')));
});

it.each(['expert','master'] as const)('%s 已开点且有大王护尾时能拆高对跟单，保留争点、整组和联邦的牌权', level => {
  for (const [lead,rank] of [['J','Q'],['Q','K'],['K','A']] as const) {
    const s = attack(hand(lead));
    const me = s.seats[1];
    me.hand = hand(rank,rank,'8','8','8','6','6','BJ','4','3');
    expect(chooseBotAction(s,1,level)).toEqual(pass);
    me.openedPoint = true;
    me.hand = me.hand.filter(c=>c.rank!=='4');
    const after = applyAction(s,1,chooseBotAction(s,1,level)).state.seats[1];
    expect(after.lastPlayedCards.map(c=>c.rank)).toEqual([rank]);
    expect(after.hand.filter(c=>c.rank===rank)).toHaveLength(1);
    expect(after.hand.some(c=>c.rank==='BJ')).toBe(true);
    expect(chooseBotAction(s,1,'regular')).toEqual(pass);
    const ally = applyAction(s,1,pass).state;
    ally.seats[2].hand = me.hand;
    ally.seats[2].openedPoint = true;
    expect(chooseBotAction(ally,2,level)).toEqual(pass);
    me.hand = me.hand.filter(c=>c.rank!=='BJ');
    expect(chooseBotAction(s,1,level)).toEqual(pass);
    me.hand.push(...hand('SJ'));
    expect(chooseBotAction(s,1,level)).toEqual(pass);
    me.hand = hand(rank,rank,rank,'8','8','8','6','6','BJ','3');
    expect(chooseBotAction(s,1,level)).toEqual(pass);
  }
});

it.each(['expert','master'] as const)('%s 有合适的散张先跟散张，不急着拆对 A', level => {
  const s=attack(hand('J'));
  s.seats[1].openedPoint=true;
  s.seats[1].hand=hand('A','A','K','8','8','8','6','6','BJ','3');
  expect(chooseBotAction(s,1,level)).toEqual(play(hand('K')));
});

it('点：大王留给关键手，有整组纯牌则接住对头', () => {
  const state = attack(hand('Q', 'Q', 'Q'));
  state.seats[3].hand = hand('K', 'K', 'BJ', '7', '6', '4', '3');
  expect(chooseBotAction(state, 3)).toEqual(pass);
  state.seats[3].hand = hand('K', 'K', 'K', 'BJ', '7', '6', '4', '3');
  expect(chooseBotAction(state, 3)).toEqual(play(hand('K', 'K', 'K')));
});

it('烧：不够挂完就放过，最后一组可挂王贴 2 一次走净', () => {
  const state = attack(hand('Q', 'Q', 'Q'));
  state.seats[1].openedPoint = true;
  state.seats[1].hand = hand('K', 'K', 'K', 'BJ', '9', '8', '3');
  const window = applyAction(state, 3, pass).state;
  expect(window.turnSubState.kind).toBe('BURN_WINDOW');
  expect(chooseBotAction(window, 1)).toEqual(pass);
  window.seats[1].hand = hand('K', 'K', 'K', 'BJ', '9', '2', '3');
  const burn = chooseBotAction(window, 1);
  expect(burn).toMatchObject({ type: 'PLAY_CARDS', asBurn: true });
  const counter = applyAction(window, 1, burn).state;
  const lead = applyAction(counter, 4, pass).state;
  const next = chooseBotAction(lead, 1);
  expect(next).toEqual(play(lead.seats[1].hand.filter(c => c.rank !== '3')));
  expect(applyAction(lead, 1, next).state.seats[1].burningActive).toBe(true);
});

it('闷：敌方剩一张时舍得用王，联邦领先时不抢', () => {
  const state = attack(hand('2'), hand('3'));
  state.seats[3].openedPoint = true;
  state.seats[3].hand = hand('BJ', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '3');
  const action = chooseBotAction(state, 3);
  expect(action).toEqual(play(hand('BJ')));
  expect(applyAction(state, 3, action).state.seats[0].finishRank).toBe(6);
  const ally = applyAction(attack(hand('8'), hand('3')), 1, pass).state;
  ally.seats[2].hand = hand('BJ', '9', '3');
  expect(chooseBotAction(ally, 2)).toEqual(pass);
});

function actor(state: GameState) {
  if (state.phase === 'TRIBUTING') return state.pendingTributes.find(t => t.submittedCards.length < t.count)!.fromSeat;
  if (state.phase === 'RETURNING_TRIB') return state.pendingTributes.find(t => t.returnedCards.length < t.count)!.toSeat;
  return state.turnSubState.actor;
}

// Reconstruct tribute debts independently from the plays and final positions.
it('山东单3单4：连续百局逐手核对点、烧、闷、落和次局进还贡', () => {
  const key = (t: TributeRequirement) => [t.reason, t.fromSeat, t.toSeat, t.count].join('-');
  let debts: TributeRequirement[] = [];
  const seen = new Set<string>();
  for (let round = 0; round <= 100; round++) {
    const init = start(357 + round * 173, debts);
    let state = init.state;
    const exempt = init.events.some(e => e.type === 'ANTI_TRIBUTE_TRIGGERED');
    const left = state.seats.map(s => s.hand.filter(c => c.weight >= 15).length);
    const paid = exempt ? [] : debts.map(t => {
      const count = Math.min(t.count, left[t.fromSeat]!);
      left[t.fromSeat] -= count;
      return { ...t, count };
    }).filter(t => t.count > 0);
    while (state.phase !== 'PLAYING') {
      const seat = actor(state);
      state = applyAction(state, seat, chooseBotAction(state, seat)).state;
    }
    expect(state.tributeRecords.map(({ reason, fromSeat, toSeat, tributeCards, returnCards }) => {
      expect(returnCards).toHaveLength(tributeCards.length);
      return { reason, fromSeat, toSeat, count: tributeCards.length };
    }).map(key).sort()).toEqual(paid.map(key).sort());
    if (round === 100) break;
    debts = [];
    const opened = new Set<SeatIndex>();
    let steps = 0;
    while (state.phase === 'PLAYING' && ++steps < 1000) {
      const sub = state.turnSubState;
      const seat = sub.actor;
      const action = chooseBotAction(state, seat);
      const { state: next, events } = applyAction(state, seat, action);
      const prev = state.currentTrickLastPlay;
      if (next.turnSubState.kind === 'LEAD' && next.turnSubState.mustPlayFour) {
        expect(prev?.seat).toBe(next.turnSubState.actor);
        expect(isPureGouji(prev!)).toBe(true);
        expect(state.seats.filter(s => s.finishRank === null).length).toBeGreaterThan(4);
      }
      if (state.seats[seat].burningActive && action.type === 'PLAY_CARDS') {
        const played = next.seats[seat].lastPlayedCards;
        expect(played.every(c => c.rank === '3') || played.some(c => c.rank === 'BJ' || c.rank === 'SJ')).toBe(true);
      }
      for (const e of events) {
        seen.add(e.type);
        if (e.type === 'POINT_OPENED') {
          expect(sub).toMatchObject({ kind: 'LEAD', actor: e.seat, mustPlayFour: true });
          expect(next.seats[e.seat].lastPlayedCards.map(c => c.rank)).toEqual(['4']);
          expect(opened.has(e.seat)).toBe(false);
          opened.add(e.seat);
        } else if (e.type === 'BURN_STARTED') {
          expect(sub.kind).toBe('BURN_WINDOW');
          expect(opened.has(seat)).toBe(true);
          expect(e.target).toBe(prev!.seat);
          expect(prev!.isGouji).toBe(true);
          expect(e.target).not.toBe(opponentOf(seat));
          expect(e.target % 2).not.toBe(seat % 2);
        } else if (e.type === 'BURN_SUCCEEDED') {
          expect(next.seats[e.burner].hand).toHaveLength(0);
          debts.push({ reason: 'SHAO', fromSeat: e.target, toSeat: e.burner, count: 1 });
        } else if (e.type === 'BURN_FAILED') {
          expect(action.type).toBe('PLAY_CARDS'); // no self-inflicted failure from running out of jokers
          debts.push({ reason: 'SHAO', fromSeat: e.burner, toSeat: seat, count: 1 });
        } else if (e.type === 'MEN_EXECUTED') {
          expect(e.victim).toBe(prev!.seat);
          expect(e.bySeat).toBe(seat);
          expect(e.victim % 2).not.toBe(seat % 2);
          expect(state.seats[e.victim].hand.map(c => c.rank)).toEqual(['3']);
          expect(next.seats[e.victim].finishRank).toBe(lastAvailableRank(state));
          debts.push({ reason: 'MEN', fromSeat: e.victim, toSeat: seat, count: 1 });
        }
      }
      state = next;
    }
    expect(state.phase).toBe('ROUND_END');
    const order = state.finishOrder;
    expect(order.map(s => state.seats[s].finishRank)).toEqual([1, 2, 3, 4, 5, 6]);
    debts.push({ reason: 'LUO', fromSeat: order[5]!, toSeat: order[0]!, count: 2 });
    debts.push({ reason: 'LUO', fromSeat: order[4]!, toSeat: order[1]!, count: 1 });
    for (const { seat } of seats) {
      if (!opened.has(seat)) debts.push({ reason: 'DIAN', fromSeat: seat, toSeat: opponentOf(seat), count: 1 });
    }
    expect(state.settlement!.nextTributes.map(key).sort()).toEqual(debts.map(key).sort());
    debts = state.settlement!.nextTributes;
  }
  for (const e of ['POINT_OPENED', 'BURN_SUCCEEDED', 'BURN_FAILED', 'MEN_EXECUTED']) expect(seen.has(e)).toBe(true);
}, 30000);

it('高手给余下两张加 3 的联邦送对子，敌方先有同样的机会时改出单张', () => {
  const { state } = start(360);
  state.seats[0].openedPoint = true;
  state.seats[0].hand = hand('5', '6', '6', '9', '10', 'K', 'BJ', '3');
  state.seats[2].hand = hand('A', 'A', '3');
  expect(chooseBotAction(state, 0, 'expert')).toEqual(play(hand('6', '6')));
  state.seats[1].hand = hand('8', '8', '3');
  expect(chooseBotAction(state, 0, 'expert')).toEqual(play(hand('5')));
});

it('联邦出小对子可顺势争点，联邦正在烧牌时不能抢', () => {
  const state = applyAction(attack(hand('6', '6')), 1, pass).state;
  state.seats[0].hand = hand('7', '7', '7', '8', '8', '8', 'A', 'J', '3');
  state.seats[0].openedPoint = true;
  state.seats[2].hand = hand('K', 'K', 'J', '9', '4', '3');
  expect(chooseBotAction(state, 2, 'regular')).toEqual(pass);
  expect(chooseBotAction(state, 2, 'expert')).toEqual(play(hand('K', 'K')));
  state.seats[0].burningActive = true;
  expect(chooseBotAction(state, 2, 'expert')).toEqual(pass);
});

it('联邦还有长手，后面仍有敌人时顺走小整组，不拆牌、不重开已赢的一轮', () => {
  const s = applyAction(attack(hand('6', '6'), hand('5', '7', '8', '9', '10', 'J', 'Q', 'A', '3')), 1, pass).state;
  const me = s.seats[2];
  me.openedPoint = true;
  me.hand = hand('7', '7', '7', '9', '9', '10', '2', 'BJ', '3');
  expect(chooseBotAction(s, 2, 'regular')).toEqual(pass);
  for (const level of ['expert', 'master'] as const) {
    expect(chooseBotAction(s, 2, level)).toEqual(play(hand('9', '9')));
  }
  me.hand = hand('7', '7', '7', 'K', 'K', '10', '2', 'BJ', '3');
  expect(chooseBotAction(s, 2, 'expert')).toEqual(pass);
  me.hand = hand('7', '7', '9', '9', '10', '2', 'BJ', '3');
  if (s.turnSubState.kind !== 'NORMAL_CLOCKWISE') throw Error('应当顺时针跟牌');
  s.turnSubState.queue = [4];
  expect(chooseBotAction(s, 2, 'expert')).toEqual(pass);
});

it('联邦送对子，大王挂 K 能封口走 3 才接，联邦自己也快走完时让行', () => {
  const s = applyAction(attack(hand('8', '8')), 1, pass).state;
  s.seats[2].openedPoint = true;
  s.seats[2].hand = hand('BJ', 'K', '3');
  const move = chooseBotAction(s, 2, 'expert');
  expect(move).toEqual(play(hand('K', 'BJ')));
  let next = applyAction(s, 2, move).state;
  for (let i = 0; i < 6 && next.turnSubState.kind !== 'LEAD'; i++) {
    next = applyAction(next, next.turnSubState.actor, pass).state;
  }
  expect(next.turnSubState).toMatchObject({ kind: 'LEAD', actor: 2 });
  expect(applyAction(next, 2, chooseBotAction(next, 2, 'expert')).state.seats[2].finishRank).toBe(1);
  s.rules = { ...rules, wildcard: { ...rules.wildcard, doubleBeatsSingleBigJoker: true } };
  expect(chooseBotAction(s, 2, 'expert')).toEqual(pass);
  s.rules = rules;
  s.seats[0].hand = hand('2', '3');
  expect(chooseBotAction(s, 2, 'expert')).toEqual(pass);
});

it('还有 2 争牌权才留末王护牌，敌方裸剩 3 时仍然优先闷牌', () => {
  const s = attack(hand('2'), hand('5', '6', '7', '8', '9', '10', '3'));
  const me = s.seats[3];
  me.openedPoint = true;
  me.hand = hand('SJ', '2', 'K', 'K', '3');
  expect(chooseBotAction(s, 3, 'expert')).toEqual(pass);
  me.hand = hand('SJ', 'K', 'K', '3');
  expect(chooseBotAction(s, 3, 'expert')).toEqual(play(hand('SJ')));
  me.hand = hand('SJ', 'SJ', '2', 'K', 'K', '3');
  expect(chooseBotAction(s, 3, 'expert')).toEqual(play(hand('SJ')));
  me.hand = hand('SJ', '2', 'K', 'K', '3');
  s.seats[0].hand = hand('3');
  expect(chooseBotAction(s, 3, 'expert')).toEqual(play(hand('SJ')));
});

it('中盘新手按点数出牌，熟手主动争点，强制发 4 各档一致', () => {
  const { state } = start(360);
  state.playedRanks = { '6': 2, '9': 2 };
  state.seats[0].hand = hand('5', 'K', 'K', 'BJ', '4', '3');
  expect(chooseBotAction(state, 0, 'beginner')).toEqual(play(hand('5')));
  expect(chooseBotAction(state, 0, 'regular')).toEqual(play(hand('K', 'K')));
  state.turnSubState = {kind: 'LEAD', actor: 0, mustPlayFour: true, mustHangJoker: false};
  for (const level of ['beginner', 'regular', 'expert', 'master'] as const) {
    expect(chooseBotAction(state, 0, level)).toEqual(play(hand('4')));
  }
});

it('大师只看公开信息，调换暗牌和洗牌种子不影响选择，推演不修改牌局', () => {
  let { state } = start();
  let checked = 0;
  for (let step = 0; step < 500 && state.phase === 'PLAYING'; step++) {
    const seat = state.turnSubState.actor;
    const before = structuredClone(state);
    const action = chooseBotAction(state, seat, 'master');
    if (state.seats.reduce((n, p) => n + p.hand.length, 0) <= 42) {
      expect(state).toEqual(before);
      const hidden = before.seats.filter(p => p.seat !== seat && p.hand.length > 1);
      if (hidden.length >= 2) {
        const [a, b] = hidden;
        [a!.hand[0], b!.hand[0]] = [b!.hand[0]!, a!.hand[0]!];
        before.seed += 100;
        expect(chooseBotAction(before, seat, 'master')).toEqual(action);
        checked++;
      }
    }
    const next = applyAction(state, seat, action).state;
    expect(Object.values(next.playedRanks).reduce((a,b) => a + b, 0) +
      next.seats.reduce((n,p) => n + p.hand.length, 0)).toBe(192);
    state = next;
  }
  expect(checked).toBeGreaterThan(0);
  expect(state.phase).toBe('ROUND_END');
}, 30000);

it('高手只有在后面还可能被闷且能接风给原联邦时才用大王护牌', () => {
  const state = applyAction(attack(hand('7'), hand('3')), 1, pass).state;
  state.seats[2].hand = hand('BJ', '3');
  expect(chooseBotAction(state, 2, 'expert')).toEqual(pass);
  state.seats[4].finishRank = 1;
  state.seats[4].hand = [];
  expect(chooseBotAction(state, 2, 'expert')).toEqual(play(hand('BJ')));
  if (state.turnSubState.kind !== 'NORMAL_CLOCKWISE') throw new Error('应处于顺时针接牌');
  state.turnSubState.queue = [];
  expect(chooseBotAction(state, 2, 'expert')).toEqual(pass);
});

it.each(['beginner', 'regular', 'expert', 'master'] as const)('%s 同级轮转整桌后逐手决策不随绝对座位改变', level => {
  const shift = (s: SeatIndex) => ((s + 1) % 6) as SeatIndex;
  for (const seed of [318, 791]) {
    let { state } = start(seed);
    let other = structuredClone(state);
    other.firstLeadSeat = shift(state.firstLeadSeat);
    other.turnSubState.actor = other.firstLeadSeat;
    for (const p of state.seats) {
      const seat = shift(p.seat);
      other.seats[seat] = { ...structuredClone(p), seat, team: p.team === 0 ? 1 : 0 };
    }
    for (let step = 0; state.phase === 'PLAYING' && step < 1000; step++) {
      const s = state.turnSubState.actor;
      const move = chooseBotAction(state, s, level);
      expect(other.turnSubState.actor).toBe(shift(s));
      expect(chooseBotAction(other, shift(s), level)).toEqual(move);
      state = applyAction(state, s, move).state;
      other = applyAction(other, shift(s), move).state;
    }
    expect(state.phase).toBe('ROUND_END');
    expect(other.finishOrder).toEqual(state.finishOrder.map(shift));
    expect(other.settlement!.winningTeam).toBe(1 - state.settlement!.winningTeam);
  }
}, 30000);

it.each(['beginner', 'regular', 'expert', 'master'] as const)('%s 不为普通小牌拆开点组、贴 2 或挂王，不截联邦烧牌', level => {
  const state = attack(hand('6', '6'));
  state.seats[1].hand = hand('Q', 'Q', 'Q', '7', '2', '2', 'BJ', '4', '3');
  expect(chooseBotAction(state, 1, level)).toEqual(pass);
  state.seats[1].hand = hand('8', '8', 'Q', 'Q', 'Q', '7', '2', '2', 'BJ', '4', '3');
  expect(chooseBotAction(state, 1, level)).toEqual(play(hand('8', '8')));
  const partner = applyAction(state, 1, pass).state;
  partner.seats[0].burningActive = true;
  partner.seats[2].hand = hand('K', 'K');
  partner.seats[2].exemptBieSan = true;
  expect(chooseBotAction(partner, 2, level)).toEqual(pass);
});

it.each(['beginner', 'regular', 'expert', 'master'] as const)('%s 不为普通跟牌裸留 3，能直接闷对手时例外', level => {
  const s = attack(hand('5', '5'));
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('6', '6', '3');
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  s.seats[0].hand = hand('3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('6', '6')));
});

it('熟手能把两张大王分开护两组，普通跟牌时也不提前交掉最后的大王', () => {
  const { state } = start(360);
  state.seats[0].openedPoint = true;
  state.seats[0].hand = hand('5', '5', '8', '8', 'BJ', 'BJ', '3');
  expect(chooseBotAction(state, 0, 'beginner')).toEqual(play(hand('5', '5')));
  expect(chooseBotAction(state, 0, 'regular')).toEqual(play(hand('5', '5', 'BJ')));
  const s = attack(hand('A'));
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('BJ', '5', '6', '7', '3');
  expect(chooseBotAction(s, 1, 'regular')).toEqual(pass);
});

it('高手可以接联邦的小对子，留大王护尾，联邦已稳拿牌权时不抢', () => {
  const s = applyAction(attack(hand('5', '5'), hand('6', '7', '8', '9', '10', 'J', 'Q', 'A', '3')), 1, pass).state;
  s.seats[2].openedPoint = true;
  s.seats[2].hand = hand('7', '7', '8', 'BJ', '3');
  expect(chooseBotAction(s, 2, 'regular')).toEqual(pass);
  expect(chooseBotAction(s, 2, 'expert')).toEqual(play(hand('7', '7')));
  s.rules = { ...rules, wildcard: { ...rules.wildcard, doubleBeatsSingleBigJoker: true } };
  expect(chooseBotAction(s, 2, 'expert')).toEqual(pass);
  s.rules = rules;
  if (s.turnSubState.kind !== 'NORMAL_CLOCKWISE') throw Error('应当顺时针跟牌');
  s.turnSubState.queue = [4];
  expect(chooseBotAction(s, 2, 'expert')).toEqual(pass);
});

it('对头凑不够三张且旁家不能烧，大师敢出三 Q，让牌也须能烧，能烧或乱缠时仍防闷', () => {
  const s = attack(hand('J', 'J', 'J'));
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('Q', 'Q', 'Q', '3');
  s.seats[4].hand = hand('A', 'A', '3');
  expect(chooseBotAction(s, 1, 'expert')).toEqual(pass);
  const q = chooseBotAction(s, 1, 'master');
  expect(q).toEqual(play(hand('Q', 'Q', 'Q')));
  const duel = applyAction(s, 1, q).state;
  expect(applyAction(duel, 4, pass).state.turnSubState).toMatchObject({kind: 'LEAD', actor: 1});
  s.seats[2].openedPoint = true;
  expect(chooseBotAction(s, 1, 'master')).toEqual(pass);
  s.seats[2].openedPoint = false;
  s.rules = { ...rules, endgame: { ...rules.endgame, allowYield: true } };
  expect(chooseBotAction(s, 1, 'master')).toEqual(q);
  s.seats[2].openedPoint = true;
  expect(chooseBotAction(s, 1, 'master')).toEqual(pass);
  s.seats[2].openedPoint = false;
  s.rules = rules;
  s.luanChanActive = true;
  expect(chooseBotAction(s, 1, 'master')).toEqual(pass);
});

it.each(['beginner', 'regular', 'expert', 'master'] as const)('%s 对头四 A 争点不花四张 2 硬拦', level => {
  const s = attack(hand('A','A','A','A'));
  s.seats[3].hand = hand('3','4','5','5','7','7','7','8','8','8','8','9','10','10','10','J','J','A','A','2','2','2','2','2','2','SJ');
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 能用单 2 拿回牌权，手里剩余的五张 7 挂大王能直接护住 3', level => {
  const s = attack(hand('8'), hand('6','7','8','9','10','J','Q','K','A','3'));
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('7','7','7','7','7','2','BJ','3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('2')));
  s.seats[1].hand = hand('6','7','7','7','7','2','BJ','3');
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
});

// Seat 1 keeps leading the same width. Partners 2 and 4 have both
// declined twice before seat 0 gets the last chance to take control.
function repeatedLead(width: number, alternative: number) {
  const group = (rank: Rank, n = width) => hand(...Array<Rank>(n).fill(rank));
  let { state } = start(361);
  state.seats[0].openedPoint = true;
  state.seats[0].hand = [...group('5'), ...group('6', alternative), ...group('Q'), ...hand('J','K','A','2','BJ','3')];
  state.seats[1].hand = [...group('7'), ...group('8'), ...hand('5','6','9','10','J','K','A','2','BJ','3')];
  state = applyAction(state, 1, play(group('7'))).state;
  for (const seat of [2,3,4,5,0] as const) state = applyAction(state, seat, pass).state;
  state = applyAction(state, 1, play(group('8'))).state;
  for (const seat of [2,3,4,5] as const) state = applyAction(state, seat, pass).state;
  return { state, group };
}

it.each([[1,3],[2,1],[3,4],[4,2],[5,6],[6,3]])('联邦两轮没顺上 %i 张，拿权后改发 %i 张整组', (width, alternative) => {
  const {state,group} = repeatedLead(width, alternative);
  expect(state.recentTricks.map(t=>t.passedLow)).toEqual([[2,3,4,5,0],[2,3,4,5]]);
  let s = applyAction(state, 0, play(group('Q'))).state;
  while (s.turnSubState.kind !== 'LEAD') s = applyAction(s, s.turnSubState.actor, pass).state;
  expect(s.turnSubState.actor).toBe(0);
  for (const level of ['expert','master'] as const) {
    expect(chooseBotAction(s,0,level)).toEqual(play(group('6', alternative)));
    expect(chooseBotAction({...s,recentTricks:s.recentTricks.slice(-1)},0,level)).toEqual(play(group('5')));
  }
  expect(chooseBotAction(s,0,'regular')).toEqual(play(group('5')));
});

it('改胡会争敌方的牌权，联邦能顺走三张，不为改胡硬交王和钱', () => {
  const {state,group} = repeatedLead(2,3);
  state.seats[0].hand.push(...group('9',2));
  const reply = chooseBotAction(state,0,'expert');
  expect(reply).toEqual(play(group('Q')));
  const noPlan = chooseBotAction({...state,recentTricks:[]},0,'expert');
  expect(noPlan).toEqual(play(group('9',2)));
  let s = applyAction(state,0,reply).state;
  for (const seat of [1,2,3,4,5] as const) s = applyAction(s,seat,pass).state;
  s.seats[2].openedPoint = true;
  s.seats[2].hand = hand('7','7','7','8','9','K','2','BJ','3');
  const lead = chooseBotAction(s,0,'expert');
  expect(lead).toEqual(play(group('6',3)));
  const received = applyAction(applyAction(s,0,lead).state,1,pass).state;
  expect(chooseBotAction(received,2,'expert')).toEqual(play(group('7',3)));
  state.seats[0].hand = hand('5','5','6','6','6','2','2','BJ','SJ','3');
  expect(chooseBotAction(state,0,'expert')).toEqual(pass);
});

it('不把两个人各过一次当成连续没接，已顺过、过高牌和敌方临走也不盲送', () => {
  const {state,group} = repeatedLead(3,2);
  let s = applyAction(state,0,play(group('Q'))).state;
  while (s.turnSubState.kind !== 'LEAD') s = applyAction(s,s.turnSubState.actor,pass).state;
  expect(chooseBotAction(s,0,'expert')).toEqual(play(group('6',2)));
  const split = structuredClone(s);
  split.recentTricks[0]!.passedLow = [2];
  split.recentTricks[1]!.passedLow = [4];
  expect(chooseBotAction(split,0,'expert')).toEqual(play(group('5')));
  const cleared = structuredClone(s);
  cleared.recentTricks.push({count:3,played:[2,4],passedLow:[]});
  expect(chooseBotAction(cleared,0,'expert')).toEqual(play(group('5')));
  s.seats[1].hand = hand('A','A','3');
  expect(chooseBotAction(s,0,'expert')).toEqual(play(group('5')));
  const high = applyAction(attack(hand('Q','Q')),1,pass).state;
  expect(high.recentTricks.at(-1)?.passedLow).toEqual([]);
});

it.each(['expert', 'master'] as const)('%s 自己接风时不拆小对盖联邦收尾的 3，有散 J 仍可跟', level => {
  const { state } = start(360);
  state.seats[0].openedPoint = true;
  state.seats[0].hand = hand('3');
  const s = applyAction(applyAction(state, 0, play(hand('3'))).state, 1, pass).state;
  s.seats[2].openedPoint = true;
  s.seats[2].hand = hand('6','6','7','7','8','8','9','9','3');
  expect(chooseBotAction(s, 2, level)).toEqual(pass);
  s.seats[2].hand.unshift(...hand('J'));
  expect(chooseBotAction(s, 2, level)).toEqual(play(hand('J')));
});

it.each(['expert', 'master'] as const)('%s 不为拦点耗尽三张 A 和唯一的 2，尚有余力或对头即将走科时仍拦', level => {
  const s = attack(hand('Q','Q','Q','Q'));
  const me = s.seats[3];
  me.openedPoint = true;
  me.hand = hand('2','A','A','A','10','10','9','9','8','8','8','8','8','8','7','7','7','7','6','6','5','5','3');
  const counter = play(hand('A','A','A','2'));
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
  me.hand.splice(1, 0, hand('2','2')[1]!);
  expect(chooseBotAction(s, 3, level)).toEqual(counter);
  me.hand.splice(1, 1);
  s.seats[0].hand = hand('4','3');
  expect(chooseBotAction(s, 3, level)).toEqual(counter);
});

it.each(['expert', 'master'] as const)('%s 乱缠拿大王护尾时用单 2 争牌权，只有小王且大王未出尽时留 2', level => {
  const s = attack(hand('6'), hand('5','5','8','8','8','9','9','9','10','Q','K','A','2','4','3'));
  s.luanChanActive = true;
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('BJ','2','2','Q','Q','8','8','8','7','7','7','3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('2')));
  s.seats[1].hand.shift();
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  s.seats[1].hand.unshift(...hand('SJ'));
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  s.playedRanks.BJ = 4;
  expect(chooseBotAction(s, 1, level)).toEqual(level === 'master' ? play(hand('2')) : pass);
});

it.each(['expert', 'master'] as const)('%s 联邦落后时能贴 2 拦点，但不能贴掉自己最后一手纯够级', level => {
  const s = attack(hand('Q','Q','Q'), hand('5','5','6','7','8','9','4','3'));
  s.seats[2].openedPoint = s.seats[4].openedPoint = true;
  const me = s.seats[3];
  me.hand = hand('K','K','2','5','6','7','BJ','4','3');
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
  me.hand.push(...hand('A','A'));
  const move = chooseBotAction(s, 3, level);
  expect(move).toEqual(play(hand('K','K','2')));
  const next = applyAction(s, 3, move).state;
  expect(next.seats[3].hand.filter(c => c.rank === 'A')).toHaveLength(2);
  expect(next.seats[0].openedPoint).toBe(false);
  s.seats[2].openedPoint = s.seats[4].openedPoint = false;
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 有大王封口才考虑带小王走整组，能顺低组时优先省王', level => {
  const s = attack(hand('6','6','6'));
  const me = s.seats[1];
  me.openedPoint = true;
  me.hand = hand('9','9','5','5','7','J','SJ','BJ','3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('9','9','SJ')));
  me.hand = me.hand.filter(c => c.rank !== 'BJ');
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  me.hand.push(...hand('BJ','8','8','8'));
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('8','8','8')));
});

it.each(['expert', 'master'] as const)('%s 小王护尾还需第二次夺权机会，不能抢联邦的单张', level => {
  const s = attack(hand('9'), hand('5','6','8','8','10','Q','A','3'));
  const me = s.seats[1];
  me.openedPoint = true;
  me.hand = hand('5','5','6','6','8','8','2','2','SJ','3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('2')));
  me.hand.splice(6, 1);
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  const ally = applyAction(s, 1, pass).state;
  ally.seats[2].openedPoint = true;
  ally.seats[2].hand = hand('5','5','6','6','8','8','2','2','SJ','3');
  expect(chooseBotAction(ally, 2, level)).toEqual(pass);
});

it.each(['expert','master'] as const)('%s 还一张贡先还低散牌，保留整组小牌和开点牌', level => {
  const { state } = start();
  state.phase = 'RETURNING_TRIB';
  state.pendingTributes = [{ fromSeat: 1, toSeat: 0, reason: 'LUO', count: 1, submittedCards: hand('2'), returnedCards: [] }];
  state.seats[0].hand = hand('3','4','5','5','5','8','K','K','2');
  expect(chooseBotAction(state, 0, level)).toEqual({ type: 'RETURN_TRIBUTE', cardIds: [hand('8')[0]!.id] });
});

it.each(['expert','master'] as const)('%s 全桌在场等敌家领最后一张单，见到裸 3 就抓', level => {
  const s = attack(hand('6'), hand('7','3'));
  s.seats[1].openedPoint = true;
  s.seats[1].hand = hand('9','10','J','A','2','3');
  expect(chooseBotAction(s,1,level)).toEqual(pass);
  const t = attack(hand('7'), hand('3'));
  t.seats[1].openedPoint = true;
  t.seats[1].hand = s.seats[1].hand;
  expect(chooseBotAction(t,1,level).type).toBe('PLAY_CARDS');
});

it('秦琼手牌还长时不为抢点跳过便宜的整对', () => {
  const s = attack(hand('6','6'));
  s.seats[1].nickname = '秦琼';
  s.seats[1].hand = hand('3','4','5','5','5','7','7','7','8','8','9','9','9','10','J','Q','K','K','2','BJ');
  expect(chooseBotAction(s,1,'expert')).toEqual(play(hand('8','8')));
});

it.each(['expert', 'master'] as const)('%s 队友只剩底三，有后手才用完整普通牌护住，敌家也过完就不接', level => {
  const s = applyAction(attack(hand('7'), hand('3')), 1, pass).state;
  const me = s.seats[2];
  me.hand = hand('8','8','9','Q','Q','3');
  const cover = chooseBotAction(s, 2, level);
  expect(cover).toEqual(play(hand('9')));
  const next = applyAction(s, 2, cover).state;
  next.seats[3].hand = hand('J','6','3');
  expect(applyAction(next, 3, play(hand('J'))).state.seats[0].wasMenedBy).toBeNull();
  me.hand = hand('9','3');
  expect(chooseBotAction(s, 2, level)).toEqual(pass);
  me.hand = hand('9','Q','3');
  if (s.turnSubState.kind !== 'NORMAL_CLOCKWISE') throw Error('应为普通牌');
  s.turnSubState.queue = [];
  expect(chooseBotAction(s, 2, level)).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 敌方三家都在，留 2 护单 Q，但不放过直接闷人的机会', level => {
  const s = attack(hand('A'));
  const me = s.seats[1];
  me.openedPoint = true;
  me.hand = hand('2', 'Q', '3');
  expect(chooseBotAction(s, 1, level)).toEqual(pass);
  s.seats[0].hand = hand('3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('2')));
});

it.each(['expert', 'master'] as const)('%s 敌方都只剩三张，及时抢回牌权', level => {
  const s = attack(hand('A'), hand('6', '7', '3'));
  const me = s.seats[1];
  me.openedPoint = true;
  me.hand = hand('2', 'Q', '3');
  s.seats[2].hand = hand('A', 'K', '3');
  s.seats[4].hand = hand('J', 'J', '3');
  expect(chooseBotAction(s, 1, level)).toEqual(play(hand('2')));
});

it.each(['expert', 'master'] as const)('%s 先出单 K，留四张 8 护三，敌方仍能接四张时不抢先拆掉高牌', level => {
  const { state } = start(360);
  const me = state.seats[0];
  me.hand = hand('8', '8', '8', '8', 'K', '3');
  me.openedPoint = true;
  for (const p of state.seats) {
    if (p.team !== me.team) p.hand = hand('2', '9', '3');
  }
  expect(chooseBotAction(state, 0, level)).toEqual(play(hand('K')));
  state.seats[1].hand = hand('9', '9', '9', '9', '3');
  expect(chooseBotAction(state, 0, level)).toEqual(play(hand('8', '8', '8', '8')));
});

it.each(['expert', 'master'] as const)('%s 三张 8 单出不稳，预留一张 2 凑四张护三', level => {
  const { state } = start(360);
  state.seats[0].openedPoint = true;
  state.seats[0].hand = hand('8', '8', '8', 'K', '2', '3');
  for (const p of state.seats) {
    if (p.team !== state.seats[0].team) p.hand = hand('9', '9', '9', '3');
  }
  expect(chooseBotAction(state, 0, level)).toEqual(play(hand('K')));
});
