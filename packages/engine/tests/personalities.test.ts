import { expect, it } from 'vitest';
import { BOT_PROFILES, PRESET_SHANDONG_BIESAN as rules, botProfile, type Card, type Rank } from '@gouji/shared';
import { applyAction, chooseBotAction, createDeckForMode, createMatchState, type CreateMatchParams } from '../src/index.js';

function table() {
  const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
    seat, playerId: 'local' + seat, nickname: String(seat), isBot: true,
  })) as CreateMatchParams['seats'];
  const { state } = createMatchState({ seats, rules, firstLeadSeat: 0, matchId: 'styles', seed: 224 });
  const deck = createDeckForMode(rules);
  const hand = (...ranks: Rank[]) => ranks.map(r => deck.splice(deck.findIndex(c => c.rank === r), 1)[0]!);
  return { state, hand };
}
const play = (...cards: Card[]) => ({ type: 'PLAY_CARDS' as const, cardIds: cards.map(c => c.id) });
const pass = { type: 'PASS' as const };

it('风格随牌友走，真人同名或托管不套用角色，换座后的服务器身份优先', () => {
  expect(botProfile({ nickname: '秦琼', playerId: 'bot_1_2', isBot: false })).toBeUndefined();
  expect(botProfile({ nickname: '秦琼', playerId: 'bot_1_4', isBot: true })?.style).toBe('assist');
  expect(botProfile({ nickname: '鲁班', playerId: 'local4', isBot: true })?.style).toBe('pin');
});

it.each(['expert', 'master'] as const)('%s 秦琼用对 K 争点，李清照顺对 8，不能再等时两人都争点', level => {
  const { state, hand } = table();
  const six = hand('6','6'), eight = hand('8','8'), kings = hand('K','K');
  state.seats[0].hand = [...six, ...hand('5','7','8','9','10','Q','A','4','3')];
  state.seats[1].hand = [...eight, ...kings, ...hand('5','7','J','2','SJ','4','3')];
  const s = applyAction(state, 0, play(...six)).state;
  s.seats[1].nickname = '秦琼';
  expect(chooseBotAction(s, 1, level)).toEqual(play(...kings));
  s.seats[1].isBot = false;
  expect(chooseBotAction(s, 1, level)).toEqual(play(...eight));
  s.seats[1].isBot = true;
  s.seats[1].nickname = '李清照';
  expect(chooseBotAction(s, 1, level)).toEqual(play(...eight));
  s.seats[2].openedPoint = s.seats[4].openedPoint = true;
  expect(chooseBotAction(s, 1, level)).toEqual(play(...kings));
});

it('李清照中盘仍愿意先清三张 10，保留三张 Q', () => {
  const { state, hand } = table();
  const low = hand('6','6','6'), tens = hand('10','10','10'), queens = hand('Q','Q','Q');
  state.seats[0].hand = [...low, ...hand('5','7','8','9','4','3')];
  state.seats[1].hand = [...tens, ...queens, ...hand('2','BJ','4','3')];
  state.seats[1].hasPlayedNonThree = true;
  const s = applyAction(state, 0, play(...low)).state;
  expect(chooseBotAction(s, 1, 'expert')).toEqual(play(...queens));
  s.seats[1].nickname = '李清照';
  expect(chooseBotAction(s, 1, 'expert')).toEqual(play(...tens));
});

it('王羲之送联邦刚跟过的对子，鲁班卡敌家连续放过的三张，敌家接上后不再追打', () => {
  const { state, hand } = table();
  const single = hand('5'), pair = hand('6','6'), triple = hand('7','7','7');
  const me = state.seats[0];
  me.hand = [...single,...pair,...triple,...hand('J','Q','3')];
  me.openedPoint = true;
  state.recentTricks = [
    { count: 3, played: [0], passedLow: [1] }, { count: 3, played: [0], passedLow: [1] },
    { count: 2, played: [2], passedLow: [] },
  ];
  me.nickname = '王羲之';
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...pair));
  me.nickname = '鲁班';
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...triple));
  state.recentTricks.push({ count: 3, played: [1], passedLow: [] });
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...single));
  state.seats[1].hand = hand('Q','Q','3');
  me.nickname = '王羲之';
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...single));
});

it('吕雉有大王护尾且只余三组时先走大套', () => {
  const { state, hand } = table();
  const single = hand('5'), triple = hand('8','8','8');
  const me = state.seats[0];
  me.openedPoint = true;
  me.hand = [...single, ...triple, ...hand('7','7','BJ','3')];
  expect(chooseBotAction(state, 0, 'expert')).toEqual(play(...single));
  me.nickname = '吕雉';
  expect(chooseBotAction(state, 0, 'expert')).toEqual(play(...triple));
});

it('唐赛儿大小王齐全时先争开点，不能烧牌的牌桌仍先走小牌', () => {
  const { state, hand } = table();
  const small = hand('5'), kings = hand('K','K');
  const me = state.seats[0];
  me.hand = [...small, ...kings, ...hand('6','7','8','9','10','J','4','3','BJ')];
  me.nickname = '唐赛儿';
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...small));
  me.hand.push(...hand('SJ'));
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...kings));
  state.rules = { ...rules, shaoPai: { ...rules.shaoPai, enabled: false } };
  expect(chooseBotAction(state, 0, 'master')).toEqual(play(...small));
});

it('唐赛儿只在敌家迫近收尾且能挂完时尝试短烧', () => {
  const { state, hand } = table();
  const q = hand('Q','Q','Q');
  state.seats[0].hand = [...q, ...hand('4','5','3')];
  state.seats[1].openedPoint = true;
  state.seats[1].hand = hand('K','K','K','SJ','9','3');
  const s = applyAction(applyAction(state, 0, play(...q)).state, 3, pass).state;
  expect(s.turnSubState).toMatchObject({ kind: 'BURN_WINDOW', actor: 1 });
  expect(chooseBotAction(s, 1, 'expert')).toEqual(pass);
  s.seats[1].nickname = '唐赛儿';
  const burn = chooseBotAction(s, 1, 'expert');
  expect(burn).toMatchObject({ type: 'PLAY_CARDS', asBurn: true });
  expect(applyAction(s, 1, burn).state.seats[1].burningActive).toBe(true);
  s.seats[1].hand.push(...hand('7'));
  expect(chooseBotAction(s, 1, 'expert')).toEqual(pass);
});

it('所有角色都不会拿三张 A 和最后的 2 硬拦远离走科的对头', () => {
  const { state, hand } = table();
  const q = hand('Q','Q','Q','Q');
  state.seats[0].hand = [...q, ...hand('4','5','6','7','8','3')];
  state.seats[3].hand = hand('A','A','A','2','5','6','7','8','9','9','10','3');
  state.seats[3].openedPoint = true;
  const s = applyAction(state, 0, play(...q)).state;
  for (const profile of BOT_PROFILES) {
    s.seats[3].nickname = profile.nickname;
    expect(chooseBotAction(s, 3, 'master'), profile.nickname).toEqual(pass);
  }
});
