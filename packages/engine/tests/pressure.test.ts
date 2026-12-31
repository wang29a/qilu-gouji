import { expect, it } from 'vitest';
import { PRESET_SHANDONG_BIESAN as rules, type Card, type Rank } from '@gouji/shared';
import { applyAction, createDeckForMode, createMatchState, projectStateForSeat, type CreateMatchParams } from '../src/index.js';
import { aggressive, pressLead } from '../scripts/probe.js';

function position() {
  const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
    seat, playerId: String(seat), nickname: String(seat), isBot: seat !== 0,
  })) as CreateMatchParams['seats'];
  const { state } = createMatchState({ matchId: 'pressure', seed: 28, seats, rules, firstLeadSeat: 0 });
  const deck = createDeckForMode(rules);
  const hand = (...ranks: Rank[]) => ranks.map(rank => deck.splice(deck.findIndex(c => c.rank === rank), 1)[0]!);
  const small = hand('5', '5'), kings = hand('K', 'K'), aces = hand('A', 'A', 'A');
  const four = hand('4');
  state.seats[0].hand = [...small, ...kings, ...aces, ...hand('2', 'SJ', '3'), ...four];
  return { state, small, kings, aces, four };
}

const play = (cards: Card[]) => ({ type: 'PLAY_CARDS' as const, cardIds: cards.map(c => c.id) });

it('领牌探针只改变零号位主动争点的时机，不改变跟牌探针或原有的开点选择', () => {
  const { state, small, kings, aces } = position();
  const base = play(small);
  const view = projectStateForSeat(state, 0);
  expect(aggressive(state, () => base, 'expert')).toBe(base);
  const changed = pressLead(view, base);
  expect(changed).toEqual(play(aces));
  expect(applyAction(state, 0, changed).state.turnSubState).toMatchObject({ kind: 'GOUJI_OPPONENT', actor: 3 });
  const pure = play(kings);
  expect(pressLead(view, pure)).toBe(pure);
  state.seats[3].hand = [];
  expect(pressLead(projectStateForSeat(state, 0), base)).toEqual(changed);
});

it('开点、弃点、乱缠或仅剩贴牌时都保留原打法', () => {
  const { state, small, kings, aces } = position();
  const base = play(small);
  const check = () => expect(pressLead(projectStateForSeat(state, 0), base)).toBe(base);
  state.seats[0].openedPoint = true;
  check();
  state.seats[0].openedPoint = false;
  state.seats[0].forfeitedPoint = true;
  check();
  state.seats[0].forfeitedPoint = false;
  state.luanChanActive = true;
  check();
  state.luanChanActive = false;
  state.seats[0].hand = state.seats[0].hand.filter(c => !aces.includes(c) && c !== kings[0]);
  check();
});

it('领牌探针不得替换挂王、开点出四或其他座位的动作', () => {
  const { state, small, four } = position();
  state.turnSubState = { kind: 'LEAD', actor: 0, mustPlayFour: true, mustHangJoker: false };
  const open = play(four);
  expect(pressLead(projectStateForSeat(state, 0), open)).toBe(open);
  state.turnSubState = { kind: 'LEAD', actor: 0, mustHangJoker: true };
  const burn = play([state.seats[0].hand.find(c => c.rank === 'SJ')!]);
  expect(pressLead(projectStateForSeat(state, 0), burn)).toBe(burn);
  state.turnSubState = { kind: 'LEAD', actor: 1, mustHangJoker: false };
  const base = play(small);
  expect(pressLead(projectStateForSeat(state, 0), base)).toBe(base);
});
