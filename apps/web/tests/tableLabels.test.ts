import { createDeckForMode, createMatchState, projectStateForSeat } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN as rules, type Rank } from '@gouji/shared';
import { expect, it } from 'vitest';
import { burnActionLabel, goujiLabel, handPrompt, idleSelectionPrompt, selectionLabel, showPointLabels, tableName } from '../src/components/Table/tableLabels.js';

function table() {
  const { state } = createMatchState({
    matchId: 'labels', seed: 12, rules,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: '牌友(AI)', playerId: String(seat), isBot: seat !== 0,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  return projectStateForSeat(state, 0);
}
const deck = createDeckForMode(rules);
const take = (rank: Rank, n = 1) => deck.filter(c => c.rank === rank).slice(0, n);
const mixed = [...take('Q', 2), ...take('2')];

it('keeps the public seal about the play, never the opening rule', () => {
  expect(goujiLabel(mixed, rules)).toBe('贴 2 够级');
  expect(goujiLabel([...take('7'), ...take('SJ')], rules)).toBe('挂王够级');
  expect(goujiLabel(take('BJ'), rules)).toBe('纯王够级');
  expect(goujiLabel(take('2'), rules)).toBe('纯 2 够级');
  expect(goujiLabel(take('Q', 3), rules)).toBe('Q × 3 够级');
  expect(goujiLabel(take('7'), rules)).toBeNull();
});

it('only reminds a player who can still open when choosing their own play', () => {
  const v = table();
  expect(selectionLabel(mixed, v)).toBe('够级 · 不开点');
  expect(selectionLabel(take('Q', 3), v)).toBe('够级');
  expect(selectionLabel(mixed, { ...v, allowedActions: [] })).toBe('够级');
  expect(selectionLabel(mixed, { ...v, luanChanActive: true })).toBe('够级');
  expect(selectionLabel(mixed, { ...v, rules: { ...rules, kaiDian: { ...rules.kaiDian, enabled: false } } })).toBe('够级');
  v.seats[1].finishRank = 1;
  v.seats[2].finishRank = 2;
  expect(selectionLabel(mixed, v)).toBe('够级');
});

it('hides all six badges after everyone opens and respects human nicknames', () => {
  const v = table();
  expect(tableName(v.seats[0])).toBe('牌友(AI)');
  expect(tableName(v.seats[1])).toBe('牌友');
  v.seats[0].openedPoint = true;
  expect(showPointLabels(v)).toBe(true);
  expect(selectionLabel(mixed, v)).toBe('够级');
  v.seats.forEach(s => { s.openedPoint = true; });
  expect(showPointLabels(v)).toBe(false);
  expect(selectionLabel(take('BJ'), v)).toBe('够级');
});

it('领出 4 前提示点贡，正常开点、乱缠和关闭进贡时不会误报', () => {
  const v = table();
  const four = v.myHand.filter(c => c.rank === '4');
  expect(selectionLabel(four, v)).toBe('点贡×1');
  expect(selectionLabel(four, { ...v, turnSubState: { ...v.turnSubState, mustPlayFour: true } })).toBeNull();
  expect(selectionLabel(four, { ...v, luanChanActive: true })).toBeNull();
  expect(selectionLabel(four, { ...v, rules: { ...rules, tribute: { ...rules.tribute, enabled: false } } })).toBeNull();
  v.seats[0].forfeitedPoint = true;
  expect(selectionLabel(mixed, v)).toBe('够级');
});

it('区分本方烧牌、抢烧、反烧、对头解烧和继续领出', () => {
  const v = table();
  v.currentTrick.lastPlay = {seat:0,cards:take('Q',3),baseRank:'Q',totalCount:3,isGouji:true,isBurn:false};
  v.turnSubState.kind = 'BURN_WINDOW';
  v.turnSubState.actor = 2;
  expect(burnActionLabel(v)).toBe('联邦烧牌');
  v.turnSubState.actor = 1;
  expect(burnActionLabel(v)).toBe('烧牌');
  v.seats[0].burningActive = true;
  expect(burnActionLabel(v)).toBe('反烧');
  v.turnSubState.kind = 'GOUJI_OPPONENT';
  v.turnSubState.actor = 3;
  expect(burnActionLabel(v)).toBe('解烧');
  v.turnSubState.kind = 'LEAD';
  v.currentTrick.lastPlay = null;
  expect(burnActionLabel(v)).toBeUndefined();
});

it('未选牌时区分普通跟牌、允许过牌与强制特殊状态', () => {
  const v = table();
  v.currentTrick.lastPlay = { seat: 1, cards: take('J', 3), baseRank: 'J', totalCount: 3, isGouji: true, isBurn: false };
  v.turnSubState = { ...v.turnSubState, actor: 0, kind: 'FOLLOW', mustPlayFour: false, mustHangJoker: false };
  expect(idleSelectionPrompt({ ...v, allowedActions: ['PLAY_CARDS', 'PASS'] })).toBe('跟 3 张，或过');
  expect(idleSelectionPrompt({ ...v, allowedActions: ['PLAY_CARDS'] })).toBe('跟 3 张');
  expect(idleSelectionPrompt({ ...v, turnSubState: { ...v.turnSubState, mustPlayFour: true }, allowedActions: ['PLAY_CARDS'] })).toBe('请发 4 开点');
  expect(idleSelectionPrompt({ ...v, turnSubState: { ...v.turnSubState, kind: 'LEAD', mustHangJoker: true }, allowedActions: ['PLAY_CARDS'] })).toBe('领牌需挂王');
  expect(idleSelectionPrompt({ ...v, turnSubState: { ...v.turnSubState, kind: 'BURN_WINDOW' }, allowedActions: ['BURN_PLAY', 'PASS'] })).toBe('可烧牌 · 选 3 张');
  expect(idleSelectionPrompt({ ...v, phase: 'TRIBUTING', allowedActions: ['SUBMIT_TRIBUTE'] })).toBe('请选进贡牌');
  expect(idleSelectionPrompt({ ...v, phase: 'RETURNING_TRIB', allowedActions: ['RETURN_TRIBUTE'] })).toBe('请选还贡牌');
  expect(idleSelectionPrompt({ ...v, allowedActions: [] })).toBeNull();
});

it('牌桌操作区只显示当前一手的牌型、领牌义务或自己的待付贡牌数', () => {
  const v = table();
  v.turnSubState = { ...v.turnSubState, kind: 'LEAD', actor: 0, mustPlayFour: false, mustHangJoker: false };
  v.allowedActions = ['PLAY_CARDS'];
  expect(handPrompt(v, [])).toBe('你领牌');
  expect(handPrompt(v, take('Q', 3))).toBe('Q×3 · 够级');
  v.pendingTributes = [
    { fromSeat: 1, toSeat: 0, count: 2, submittedCount: 2, returnedCount: 1, reason: 'LUO' },
    { fromSeat: 0, toSeat: 2, count: 3, submittedCount: 1, returnedCount: 0, reason: 'DIAN' },
  ];
  expect(handPrompt({ ...v, phase: 'TRIBUTING', allowedActions: ['SUBMIT_TRIBUTE'] }, take('2', 1))).toBe('进贡 1/2 张');
  expect(handPrompt({ ...v, phase: 'RETURNING_TRIB', allowedActions: ['RETURN_TRIBUTE'] }, [])).toBe('还贡 0/1 张');
});
