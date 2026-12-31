import { describe, expect, it } from 'vitest';
import { PRESET_SHANDONG_BIESAN as rules, type Card, type Rank, type SeatIndex } from '@gouji/shared';
import { chooseBotAction, createDeckForMode, createMatchState, type CreateMatchParams } from '../src/index.js';

function makeState(hands: Partial<Record<SeatIndex, Rank[]>>, leadSeat: SeatIndex = 0, luanChan = true) {
  const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
    seat, playerId: `p${seat}`, nickname: `P${seat}`, isBot: true,
  })) as CreateMatchParams['seats'];
  const { state } = createMatchState({ matchId: 'dodge', seed: 1, seats, rules, firstLeadSeat: leadSeat });
  const deck = createDeckForMode(rules);
  const take = (ranks: Rank[]): Card[] =>
    ranks.map(rank => {
      const idx = deck.findIndex(c => c.rank === rank);
      if (idx < 0) throw new Error(`missing ${rank}`);
      return deck.splice(idx, 1)[0]!;
    });

  state.neutralBots = true;
  state.luanChanActive = luanChan;
  state.turnSubState = { kind: 'LEAD', actor: leadSeat, mustHangJoker: false };
  for (const s of [0, 1, 2, 3, 4, 5] as const) {
    const spec = hands[s];
    if (spec === undefined) {
      state.seats[s].hand = [];
      state.seats[s].finishRank = state.finishOrder.length + 1 as 1 | 2 | 3 | 4 | 5 | 6;
      state.finishOrder.push(s);
    } else {
      state.seats[s].hand = take(spec);
      state.seats[s].openedPoint = true;
      state.seats[s].hasPlayedNonThree = true;
    }
  }
  return state;
}

const playedRanks = (state: ReturnType<typeof makeState>, seat: SeatIndex, level: 'regular' | 'expert' | 'master') => {
  const action = chooseBotAction(state, seat, level);
  if (action.type !== 'PLAY_CARDS') return [];
  return state.seats[seat].hand.filter(c => action.cardIds.includes(c.id)).map(c => c.rank);
};

describe('supportLead short-enemy dodge', () => {
  it('短手残局面对 cap=1 敌家时，用更宽的非够级普通牌组锁死对方而非送出单张', () => {
    const state = makeState({
      0: ['2', 'Q', 'Q', '4', '3'],
      1: ['A', '3'],
      2: ['K', 'K', '8', '7', '6', '5', '3'],
      3: ['J', 'J', '10', '10', '9', '9', '3'],
    }, 0, true);

    expect(playedRanks(state, 0, 'expert')).toEqual(['Q', 'Q']);
    expect(playedRanks(state, 0, 'master')).toEqual(['Q', 'Q']);
    // 熟手无团队协作技能，仍按最小牌领出 4
    expect(playedRanks(state, 0, 'regular')).toEqual(['4']);
  });

  it('无低牌备选时，面对 cap=3 敌家可用更宽的非够级牌组或便宜的非够级中牌避开', () => {
    const wider = makeState({
      0: ['2', 'K', '10', '10', '10', '10', '8', '8', '8', '3'],
      1: ['A', 'A', 'A', '3'],
      2: ['Q', 'Q', '9', '9', '7', '7', '6', '3'],
      3: ['J', 'J', 'J', '9', '8', '7', '6', '5', '3'],
    }, 0, false);
    expect(playedRanks(wider, 0, 'expert')).toEqual(['10', '10', '10', '10']);

    const cheapMid = makeState({
      0: ['BJ', '2', '2', 'Q', 'Q', 'J', 'J', '7', '7', '7', '3'],
      1: ['K', 'K', 'K', '3'],
      2: ['A', 'A', '10', '10', '9', '8', '6', '3'],
      3: ['Q', 'J', '10', '9', '8', '6', '5', '3'],
    }, 0, false);
    expect(playedRanks(cheapMid, 0, 'expert')).toEqual(['J', 'J']);
  });

  it('反例：不为了避开短手敌家而提前丢掉高牌 K 或够级牌组（如对 K、对 A）', () => {
    const keepK = makeState({
      0: ['2', '2', 'K', '7', '7', '7', '5', '5', '5', '3'],
      1: ['Q', 'Q', 'Q', '3'],
      2: ['A', 'J', '10', '9', '8', '6', '5', '3'],
      3: ['A', 'K', 'J', '10', '9', '8', '6', '3'],
    }, 0, true);
    expect(playedRanks(keepK, 0, 'expert')).toEqual(['5', '5', '5']);

    const keepAA = makeState({
      0: ['BJ', 'SJ', 'A', 'A', '9', '8', '3'],
      1: ['BJ', '3'],
      2: ['K', 'Q', '10', '7', '6', '5', '3'],
      3: ['K', 'Q', '10', '7', '6', '5', '3'],
    }, 0, true);
    expect(playedRanks(keepAA, 0, 'expert')).toEqual(['8']);
  });

  it('反例：队友短手顺位在同容量敌家之前时，仍优先送低牌给短手队友', () => {
    const state = makeState({
      0: ['2', 'Q', 'Q', 'J', 'J', 'J', '6', '6', '5', '3'],
      1: ['K', 'K', 'K', '10', '10', '8', '7', '3'],
      2: ['A', '3'], // 队友在敌家 3 之前，cap=1
      3: ['K', '3'], // 敌家在队友 2 之后，cap=1
      4: ['Q', 'J', '10', '9', '8', '7', '3'],
      5: ['A', '9', '9', '8', '7', '6', '3'],
    }, 0, false);
    expect(playedRanks(state, 0, 'expert')).toEqual(['5']);
  });

  it('只依赖公开张数，交换敌家暗牌不改变领牌决策', () => {
    const a = makeState({
      0: ['2', '9', '9', '8', '3'],
      1: ['A', '3'],
      2: ['K', 'Q', 'J', '10', '7', '3'],
      3: ['K', 'K', 'Q', '10', '7', '6', '3'],
    }, 0, false);
    const b = makeState({
      0: ['2', '9', '9', '8', '3'],
      1: ['6', '3'],
      2: ['K', 'Q', 'J', '10', '7', '3'],
      3: ['A', 'K', 'K', 'Q', '10', '7', '3'],
    }, 0, false);
    expect(playedRanks(a, 0, 'expert')).toEqual(['9', '9']);
    expect(playedRanks(b, 0, 'expert')).toEqual(['9', '9']);
  });

  it('反例：不为了避开 cap=3/cap=2 敌家而从多张牌组缩窄到单张 J 送出单张入口', () => {
    const tripleVsCap3And2 = makeState({
      0: ['BJ', 'SJ', 'J', '10', '10', '10', '8', '8', '8', '6', '6', '6', '3'],
      1: ['K', 'K', 'K', '3'], // cap=3
      5: ['A', 'A', '3'],      // cap=2
    }, 0, true);
    expect(playedRanks(tripleVsCap3And2, 0, 'expert')).toEqual(['6', '6', '6']);

    const pairVsCap2 = makeState({
      0: ['BJ', '2', 'J', '8', '8', '6', '6', '3'],
      1: ['K', 'K', '3'], // cap=2
      5: ['A', 'Q', '10', '9', '5', '3'],
    }, 0, true);
    expect(playedRanks(pairVsCap2, 0, 'expert')).toEqual(['6', '6']);
  });
});
