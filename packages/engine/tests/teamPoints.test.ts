import { expect, it } from 'vitest';
import { PRESET_SHANDONG_BIESAN as rules, type Card, type Rank, type SeatIndex } from '@gouji/shared';
import { applyAction, chooseBotAction, chooseWithSkills, createDeckForMode, createMatchState, type CreateMatchParams } from '../src/index.js';
import { BOT_SKILLS } from '../src/bot/skills.js';

function position() {
  const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
    seat, playerId: String(seat), nickname: String(seat), isBot: true,
  })) as CreateMatchParams['seats'];
  const { state } = createMatchState({ matchId: 'points', seed: 36, seats, rules, firstLeadSeat: 0 });
  const deck = createDeckForMode(rules);
  const hand = (...ranks: Rank[]) => ranks.map(rank => deck.splice(deck.findIndex(c => c.rank === rank), 1)[0]!);
  return { state, hand };
}
function trial(state: ReturnType<typeof position>['state'], seat: SeatIndex, level: 'expert' | 'master') {
  return chooseWithSkills(state, seat, { ...BOT_SKILLS[level], teamPoints: true });
}
const play = (...cards: Card[]) => ({ type: 'PLAY_CARDS' as const, cardIds: cards.map(c => c.id) });
const pass = { type: 'PASS' as const };

it.each(['expert', 'master'] as const)('%s 落后时先用纯够级争点，平手时可以先走低组', level => {
  const { state, hand } = position();
  const pair = hand('8', '8'), kings = hand('K', 'K');
  const lead = hand('5', '5');
  state.seats[0].hand = [...lead, ...hand('6', '7', '8', '9', '10', 'J', 'Q', '4', '3')];
  state.seats[1].hand = [...pair, ...kings, ...hand('9', 'J', '2', '4', '3')];
  const s = applyAction(state, 0, play(...lead)).state;
  expect(trial(s, 1, level)).toEqual(play(...pair));
  s.seats[2].openedPoint = true;
  expect(trial(s, 1, level)).toEqual(play(...kings));
  expect(chooseBotAction(s, 1, level)).toEqual(play(...pair));
  expect(chooseBotAction(s, 1, 'regular')).toEqual(play(...pair));
  s.seats[3].openedPoint = true;
  expect(trial(s, 1, level)).toEqual(play(...pair));
});

it.each(['expert', 'master'] as const)('%s 拦点可用有后手的贴牌，不能拆掉自己的唯一开点组', level => {
  const { state, hand } = position();
  const queens = hand('Q', 'Q', 'Q'), kings = hand('K', 'K'), two = hand('2');
  const aces = hand('A', 'A');
  state.seats[0].hand = [...queens, ...hand('5','6','8','9','4','3')];
  state.seats[3].hand = [...kings, ...two, ...hand('5','6','7','BJ','4','3')];
  const s = applyAction(state, 0, play(...queens)).state;
  s.seats[2].openedPoint = s.seats[4].openedPoint = true;
  expect(trial(s, 3, level)).toEqual(pass);
  s.seats[3].hand.push(...aces);
  const block = trial(s, 3, level);
  expect(block).toEqual(play(...kings, ...two));
  const back = applyAction(s, 3, block).state;
  expect(back.seats[0].openedPoint).toBe(false);
  expect(back.seats[3].hand).toEqual(expect.arrayContaining(aces));
});

it.each(['expert', 'master'] as const)('%s 己方落后拿到先手先开点，已开点才送联邦', level => {
  const { state, hand } = position();
  const kings = hand('K', 'K'), pair = hand('6','6'), single = hand('5');
  state.seats[0].hand = [...single, ...pair, ...kings, ...hand('7','7','7','7','8','8','9','9','10','J','Q','2','BJ','4','3')];
  state.seats[1].openedPoint = state.seats[3].openedPoint = true;
  expect(trial(state, 0, level)).toEqual(play(...kings));
  state.seats[0].openedPoint = true;
  state.seats[0].hand = state.seats[0].hand.filter(c => c.rank !== '4');
  expect(trial(state, 0, level)).toEqual(play(...pair));
  state.seats[1].openedPoint = false;
  state.seats[5].openedPoint = true;
  expect(trial(state, 0, level)).toEqual(play(...single));
});

it.each(['expert', 'master'] as const)('%s 无人开点落后两家，看对头两轮同宽的表现再争点', level => {
  const { state, hand } = position();
  const low = hand('8','8'), kings = hand('K','K'), lead = hand('5','5');
  state.seats[0].hand = [...lead, ...hand('6','7','8','9','10','J','Q','4','3')];
  state.seats[1].hand = [...low, ...kings, ...hand('9','J','2','4','3')];
  const s = applyAction(state, 0, play(...lead)).state;
  s.seats[0].openedPoint = s.seats[2].openedPoint = true;
  s.recentTricks.unshift({ count: 2, played: [0], passedLow: [4] });
  expect(chooseBotAction(s, 1, level)).toEqual(play(...low));
  s.recentTricks.unshift({ count: 2, played: [2], passedLow: [4] });
  expect(chooseBotAction(s, 1, level)).toEqual(play(...kings));
  expect(chooseBotAction(s, 1, 'regular')).toEqual(play(...low));
  s.recentTricks[1]!.played.push(4);
  expect(chooseBotAction(s, 1, level)).toEqual(play(...low));
  s.seats[1].hand = s.seats[1].hand.filter(c => c.rank !== '2');
  s.seats[1].hand.push(...hand('Q','Q','Q'));
  expect(chooseBotAction(s, 1, level)).toEqual(play(...kings));
});

it.each(['expert','master'] as const)('%s 自己没有纯够级，能用单 A 贴一张 2 经济地拦住对 K', level => {
  const { state, hand } = position();
  const kings = hand('K','K'), reply = hand('A','2');
  state.seats[0].hand = [...kings, ...hand('5','6','7','8','9','4','3')];
  state.seats[3].hand = [...reply, ...hand('BJ','J','9','9','8','8','7','7','4','3')];
  state.seats[4].openedPoint = true;
  const s = applyAction(state, 0, play(...kings)).state;
  const action = chooseBotAction(s, 3, level);
  expect(action).toEqual(play(...reply));
  expect(applyAction(s, 3, action).state.seats[0].openedPoint).toBe(false);
});

it.each(['expert','master'] as const)('%s 没有纯够级时不为第二点耗掉三张控制牌，拦第三点也要留王', level => {
  const { state, hand } = position();
  const aces = hand('A','A','A'), small = hand('SJ'), twos = hand('2','2');
  state.seats[0].hand = [...aces, ...hand('5','6','7','8','9','4','3')];
  state.seats[3].hand = [...small, ...twos, ...hand('J','9','9','9','8','8','7','7','4','3')];
  state.seats[4].openedPoint = true;
  const s = applyAction(state, 0, play(...aces)).state;
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
  s.seats[3].hand.push(...hand('SJ'));
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
  s.seats[2].openedPoint = true;
  s.seats[1].openedPoint = true;
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
  s.seats[1].openedPoint = false;
  const block = chooseBotAction(s, 3, level);
  expect(block.type).toBe('PLAY_CARDS');
  const outcome = applyAction(s, 3, block).state;
  expect(outcome.seats[3].hand.filter(c => c.weight >= 15).map(c => c.rank)).toEqual(['SJ']);
  expect(outcome.seats[0].openedPoint).toBe(false);
  s.seats[3].hand.pop();
  expect(chooseBotAction(s, 3, level)).toEqual(pass);
});

it.each(['expert', 'master'] as const)('%s 缺少王和 2，落后两点，有多组纯牌才趁领牌先争点', level => {
  const { state, hand } = position();
  const tens = hand('10','10','10','10','10','10','10');
  const five = hand('5','5');
  state.seats[0].hand = [...tens, ...five, ...hand('9','9','9','8','7','6','J','J','J','4','3')];
  state.playedRanks = { A: 2 };
  state.seats[1].openedPoint = state.seats[3].openedPoint = true;
  expect(chooseBotAction(state, 0, level)).toEqual(play(...five));
  state.seats[0].hand.push(...hand('Q','Q','Q'));
  expect(chooseBotAction(state, 0, level)).toEqual(play(...tens));
});
