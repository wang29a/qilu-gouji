import { describe, expect, it } from 'vitest';
import { burnFilter, observePlayed } from '../src/burnHistory.js';
import {
  PRESET_FAST_168,
  PRESET_JINAN_TIE2,
  PRESET_QINGDAO_CLASSIC,
  PRESET_SHANDONG_BIESAN,
  PRESET_SHANDONG_NO4,
  RULE_PRESETS,
  mergeRuleConfig, deckSpec, GameActionSchema,
  type SeatIndex, type ReplayView,
} from '@gouji/shared';
import {
  applyAction,
  canBeat, canOpenPoint, canForfeitPoint,
  isPureGouji, finalizeRound, validateBurnPlay, returnableCards, findBeatingPlays,
  chooseBotAction,
  createDeckForMode,
  createMatchState,
  parsePlay,
  projectStateForSeat, restoreDecision,
  validateBieSanPlay,
} from '../src/index.js';

function makeSixBots() {
  return [0, 1, 2, 3, 4, 5].map((s) => ({
    seat: s as SeatIndex,
    playerId: `bot-${s}`,
    nickname: `AI-${s}`,
    isBot: true,
    connected: true,
  })) as [
    { seat: 0; playerId: string; nickname: string; isBot: true; connected: true },
    { seat: 1; playerId: string; nickname: string; isBot: true; connected: true },
    { seat: 2; playerId: string; nickname: string; isBot: true; connected: true },
    { seat: 3; playerId: string; nickname: string; isBot: true; connected: true },
    { seat: 4; playerId: string; nickname: string; isBot: true; connected: true },
    { seat: 5; playerId: string; nickname: string; isBot: true; connected: true },
  ];
}

describe('Gouji Pattern & Rules', () => {
  it('creates exact deck sizes for all 3 deckModes', () => {
    expect(createDeckForMode('full_216')).toHaveLength(216);
    expect(createDeckForMode('no4_192')).toHaveLength(192);
    expect(createDeckForMode('no34_168')).toHaveLength(168);
  });

  it('distinguishes disabled wildcards, normal 2s and automatic Gouji', () => {
    const deck = createDeckForMode('full_216');
    const tens = deck.filter((c) => c.rank === '10').slice(0, 3);
    const twos = deck.filter((c) => c.rank === '2').slice(0, 2);
    const combo = [...tens, ...twos];

    expect(parsePlay(combo, PRESET_QINGDAO_CLASSIC)).toBeNull();
    expect(parsePlay(combo, PRESET_SHANDONG_BIESAN)?.isGouji).toBe(true);
    expect(parsePlay(combo.slice(1), PRESET_SHANDONG_BIESAN)?.isGouji).toBe(false);
    const parsedJinan = parsePlay(combo, PRESET_JINAN_TIE2);
    expect(parsedJinan).not.toBeNull();
    expect(parsedJinan?.baseRank).toBe('10');
    expect(parsedJinan?.isGouji).toBe(true);
  });

  it('enforces exact card count and joker hierarchy in canBeat', () => {
    const deck = createDeckForMode('full_216');
    const fiveTens = deck.filter((c) => c.rank === '10').slice(0, 5);
    const fourJacks = deck.filter((c) => c.rank === 'J').slice(0, 4);
    const fiveJacks = deck.filter((c) => c.rank === 'J').slice(0, 5);
    const fourTensPlusSJ = [
      ...deck.filter((c) => c.rank === '10').slice(0, 4),
      deck.find((c) => c.rank === 'SJ')!,
    ];
    const fourJacksPlusBJ = [
      ...fourJacks,
      deck.find((c) => c.rank === 'BJ')!,
    ];

    const p5Tens = parsePlay(fiveTens, PRESET_SHANDONG_BIESAN)!;
    const p4Jacks = parsePlay(fourJacks, PRESET_SHANDONG_BIESAN)!;
    const p5Jacks = parsePlay(fiveJacks, PRESET_SHANDONG_BIESAN)!;
    const p4TensSJ = parsePlay(fourTensPlusSJ, PRESET_SHANDONG_BIESAN)!;
    const p4JacksBJ = parsePlay(fourJacksPlusBJ, PRESET_SHANDONG_BIESAN)!;

    expect(canBeat(p5Tens, p4Jacks, PRESET_SHANDONG_BIESAN)).toBe(false);
    expect(canBeat(p5Tens, p5Jacks, PRESET_SHANDONG_BIESAN)).toBe(true);
    expect(canBeat(p5Jacks, p4TensSJ, PRESET_SHANDONG_BIESAN)).toBe(false);
    expect(canBeat(p5Tens, p4JacksBJ, PRESET_SHANDONG_BIESAN)).toBe(true);
    expect(canBeat(p4TensSJ, p4JacksBJ, PRESET_SHANDONG_BIESAN)).toBe(true);
  });

  it('prevents playing 3s early or leaving no 3 in BieSan mode', () => {
    const deck = createDeckForMode('no4_192');
    const three = deck.find((c) => c.rank === '3')!;
    const five = deck.find((c) => c.rank === '5')!;
    const hand = [five, three];

    expect(validateBieSanPlay(hand, [three], PRESET_SHANDONG_BIESAN, false)).toBe(false);
    expect(validateBieSanPlay(hand, [five], PRESET_SHANDONG_BIESAN, false)).toBe(true);
    expect(validateBieSanPlay([three], [three], PRESET_SHANDONG_BIESAN, false)).toBe(true);
    expect(validateBieSanPlay(hand, [three], PRESET_QINGDAO_CLASSIC, false)).toBe(true);
  });

  it('masks opponent hands in projectStateForSeat', () => {
    const { state } = createMatchState({
      matchId: 'm1',
      seed: 42,
      rules: PRESET_FAST_168,
      seats: makeSixBots(),
    });
    const view0 = projectStateForSeat(state, 0);
    expect(view0.myHand.length).toBe(state.seats[0].hand.length);
    expect(view0.seats[1].handCount).toBe(state.seats[1].hand.length);
  });
});

describe('AI simulations across all regional presets', () => {
  for (const preset of [...RULE_PRESETS, mergeRuleConfig(PRESET_SHANDONG_BIESAN, { deckCount: 6, name: '六副·单3单4' })]) {
    it(`completes 100 consecutive rounds without deadlock in preset: ${preset.name}`, () => {
      let prevTributes = undefined;
      for (let round = 1; round <= 100; round++) {
        const { state: initState } = createMatchState({
          matchId: `sim-${preset.id}-${round}`,
          roundNumber: round,
          seed: 1000 + round * 17,
          rules: preset,
          seats: makeSixBots(),
          previousTributes: prevTributes,
        });

        let state = initState;
        const initialTotalCards = state.seats.reduce((acc, s) => acc + s.hand.length, 0);
        let steps = 0;

        while (state.phase !== 'ROUND_END' && steps < 2000) {
          let actor: SeatIndex | null = null;
          if (state.phase === 'TRIBUTING') {
            actor =
              state.pendingTributes.find((t) => t.submittedCards.length < t.count)?.fromSeat ?? null;
          } else if (state.phase === 'RETURNING_TRIB') {
            actor =
              state.pendingTributes.find((t) => t.returnedCards.length < t.count)?.toSeat ?? null;
          } else if (state.phase === 'PLAYING') {
            actor = state.turnSubState.actor;
          }

          expect(actor).not.toBeNull();
          const action = chooseBotAction(state, actor!);
          const res = applyAction(state, actor!, action);
          state = res.state;
          steps++;
        }

        expect(state.phase).toBe('ROUND_END');
        expect(state.settlement).not.toBeNull();
        expect(state.settlement!.rankings).toHaveLength(6);

        // Card conservation check
        const remainingCards = state.seats.reduce((acc, s) => acc + s.hand.length, 0);
        expect(remainingCards).toBeLessThanOrEqual(initialTotalCards);

        prevTributes = state.settlement!.nextTributes;
      }
    }, 30000);
  }
});

it('explains Gouji according to the active preset and actual cards', () => {
  const deck = createDeckForMode('full_216');
  const pick = (rank: string, n = 1) => deck.filter(c => c.rank === rank).slice(0, n);
  const rules = PRESET_SHANDONG_BIESAN;
  for (const [rank, n] of Object.entries(rules.goujiThreshold.rankMinCount)) {
    expect(parsePlay(pick(rank, n - 1), rules)?.goujiReason).toBeNull();
    expect(parsePlay(pick(rank, n), rules)?.goujiReason).toBe('rank');
  }
  expect(parsePlay(pick('2'), rules)?.goujiReason).toBe('twos');
  expect(parsePlay(pick('2'), PRESET_QINGDAO_CLASSIC)?.isGouji).toBe(false);
  expect(parsePlay(pick('2', 2), PRESET_QINGDAO_CLASSIC)?.goujiReason).toBe('twos');
  expect(parsePlay(pick('SJ'), PRESET_QINGDAO_CLASSIC)?.goujiReason).toBe('jokers');
  const mixed = [...pick('7'), ...pick('BJ')];
  expect(parsePlay(mixed, rules)?.goujiReason).toBe('withJoker');
  expect(parsePlay(mixed, PRESET_QINGDAO_CLASSIC)?.isGouji).toBe(false);
  expect(parsePlay([...pick('7'), ...pick('2')], PRESET_JINAN_TIE2)?.goujiReason).toBe('withTwo');
});

describe('全牌局开点发 4', () => {
  it('山东默认每人一张 3 和一张 4，去 4 需要另选', () => {
    const rules = RULE_PRESETS[0]!;
    expect(rules).toBe(PRESET_SHANDONG_BIESAN);
    expect(rules.bieSan).toMatchObject({ enabled: true, autoBuyThree: true });
    const { state } = createMatchState({ matchId: 'default', seed: 12, rules, seats: makeSixBots() });

    expect(state.seats.map(s => s.hand.length)).toEqual([32, 32, 32, 32, 32, 32]);
    for (const seat of state.seats) for (const rank of ['3', '4']) expect(seat.hand.filter(c => c.rank === rank)).toHaveLength(1);
    const shortDeck = createDeckForMode(PRESET_SHANDONG_NO4.deckMode);
    expect(shortDeck).toHaveLength(192);
    expect(shortDeck.some(c => c.rank === '4')).toBe(false);
  });

  const deck = createDeckForMode('full_216');
  const group = (rank: string, n = 1) => deck.filter(c => c.rank === rank).slice(0, n);
  const play = (cards: typeof deck) => ({ type: 'PLAY_CARDS' as const, cardIds: cards.map(c => c.id) });
  const pass = { type: 'PASS' as const };
  const queens = group('Q', 3);
  const fours = group('4', 3);
  function start(rules = PRESET_QINGDAO_CLASSIC) {
    const { state } = createMatchState({ matchId: 'point', firstLeadSeat: 0, seed: 12, rules, seats: makeSixBots() });
    state.seats[0].hand = [...queens, ...fours, ...group('7'), ...group('3')];
    state.seats[3].hand = [...group('K', 3), ...group('4', 5).slice(3), ...group('8'), ...group('3', 2).slice(1)];
    return state;
  }

  for (const preset of [PRESET_SHANDONG_BIESAN, PRESET_QINGDAO_CLASSIC, PRESET_JINAN_TIE2]) {
    it(`${preset.id} 纯够级赢权后须一次发完 4 开点，随后按正常牌型轮转`, () => {
      const state = start(preset);
      expect(projectStateForSeat(state, 0).fourLocked).toBe(false);
      expect(canForfeitPoint(state, 0)).toBe(true);
      const challenge = applyAction(state, 0, play(queens)).state;
      const pending = applyAction(challenge, 3, pass).state;
      expect(pending.seats[0].openedPoint).toBe(false);
      expect(projectStateForSeat(pending, 0).turnSubState.mustPlayFour).toBe(true);
      expect(canForfeitPoint(pending, 0)).toBe(false);
      expect(() => applyAction(pending, 0, play(fours.slice(0, 1)))).toThrow('全部');
      expect(() => applyAction(pending, 0, play(group('7')))).toThrow('全部');
      expect(() => applyAction(pending, 0, pass)).toThrow();
      const action = chooseBotAction(pending, 0);
      expect(action).toEqual(play(fours));
      const result = applyAction(pending, 0, action);
      expect(result.events).toContainEqual({ type: 'POINT_OPENED', seat: 0, viaBurn: false });
      expect(result.state.seats[0].openedPoint).toBe(true);
      expect(result.state.currentTrickHistory).toHaveLength(1);
      expect(result.state.turnSubState).toMatchObject({ kind: 'NORMAL_CLOCKWISE', actor: 1 });
    });
  }

  it('自愿领出全部 4 即弃点，后来赢纯够级也不补开，结算只交一次点贡', () => {
    const state = start(PRESET_SHANDONG_BIESAN);
    state.seats[0].hand = [...queens, ...group('4'), ...group('7'), ...group('3')];
    const result = applyAction(state, 0, play(group('4')));
    expect(result.events).toContainEqual({ type: 'POINT_FORFEITED', seat: 0 });
    const view = projectStateForSeat(result.state, 1);
    expect(view.seats[0]).toMatchObject({ openedPoint: false, forfeitedPoint: true });
    expect(canOpenPoint(view, 0)).toBe(false);
    expect(view.fourLocked).toBe(true);
    let s = result.state;
    for (const seat of [1,2,3,4,5] as const) s = applyAction(s, seat, pass).state;
    s = applyAction(applyAction(s, 0, play(queens)).state, 3, pass).state;
    expect(s.turnSubState).toMatchObject({ kind: 'LEAD', actor: 0, mustPlayFour: false });
    expect(s.seats[0].openedPoint).toBe(false);
    finalizeRound(s, []);
    expect(s.settlement!.nextTributes.filter(t => t.fromSeat === 0 && t.reason === 'DIAN'))
      .toEqual([{ fromSeat: 0, toSeat: 3, reason: 'DIAN', count: 1 }]);
  });

  it('全 4 弃点不能拆、贴 2 或挂王，被压后弃点仍然生效', () => {
    const s = start(PRESET_JINAN_TIE2);
    s.seats[0].hand.push(...group('2'), ...group('BJ'));
    expect(() => applyAction(s, 0, play(group('4')))).toThrow('全部');
    for (const extra of ['2','BJ']) {
      expect(() => applyAction(s, 0, play([...fours, ...group(extra)]))).toThrow('单独');
    }
    s.seats[1].hand = [...group('6', 3), ...group('3')];
    const next = applyAction(applyAction(s, 0, play(fours)).state, 1, play(group('6', 3))).state;
    expect(canOpenPoint(next, 0)).toBe(false);
    expect(next.seats[0].forfeitedPoint).toBe(true);
  });

  it('AI 无纯够级可争时可先发 4，仍有机会时保留 4', () => {
    const s = start(PRESET_SHANDONG_BIESAN);
    for (const level of ['beginner','regular','expert','master'] as const) {
      s.seats[0].hand = [...group('Q',2), ...group('2'), ...group('BJ'), ...group('7'), ...group('4'), ...group('3')];
      expect(chooseBotAction(s, 0, level)).toEqual(play(group('4')));
      s.seats[0].hand.push(queens[2]!);
      expect(chooseBotAction(s, 0, level)).toEqual(play(group('7')));
    }
  });

  it('被反压后只允许最终赢家发 4', () => {
    const challenge = applyAction(start(), 0, play(queens)).state;
    const counter = applyAction(challenge, 3, play(group('K', 3))).state;
    expect(counter.seats[3].openedPoint).toBe(false);
    const pending = applyAction(counter, 0, pass).state;
    expect(pending.turnSubState).toMatchObject({ actor: 3, mustPlayFour: true });
    expect(pending.seats[0].openedPoint).toBe(false);
  });

  it('无 4 的赢家直接开点，挂王、贴 2 不能触发', () => {
    const state = start(PRESET_JINAN_TIE2);
    state.seats[0].hand = [...queens, ...group('3'), ...group('8')];
    const won = applyAction(applyAction(state, 0, play(queens)).state, 3, pass).state;
    expect(won.seats[0].openedPoint).toBe(true);
    for (const extra of ['BJ', '2']) {
      const mixed = [...queens.slice(0, 2), ...group(extra)];
      state.seats[0].hand = [...mixed, ...fours, ...group('3')];
      const result = applyAction(applyAction(state, 0, play(mixed)).state, 3, pass).state;
      expect(result.seats[0].openedPoint).toBe(false);
      expect(projectStateForSeat(result, 0).turnSubState.mustPlayFour).toBe(false);
    }
  });

  it('四户之后和仅剩 3、4 时解除锁定，普通出 4 不补开点', () => {
    const state = start(PRESET_JINAN_TIE2);
    state.seats[0].hand = [...fours, ...group('3')];
    expect(applyAction(state, 0, play(fours)).state.seats[0].openedPoint).toBe(false);
    state.seats[0].hand.push(...queens);
    state.seats[1].finishRank = 1;
    state.seats[2].finishRank = 2;
    expect(projectStateForSeat(state, 0).fourLocked).toBe(false);
    expect(canForfeitPoint(state, 0)).toBe(false);
    const won = applyAction(applyAction(state, 0, play(queens)).state, 3, pass).state;
    expect(projectStateForSeat(won, 0).turnSubState.mustPlayFour).toBe(false);
    expect(won.seats[0].openedPoint).toBe(false);
  });
});

describe('建房规则与实战', () => {
  const base = PRESET_SHANDONG_BIESAN;
  const deck = createDeckForMode('full_216');
  const cards = (rank: string, n = 1) => deck.filter(c => c.rank === rank).slice(0, n);
  const play = (group: typeof deck) => ({ type: 'PLAY_CARDS' as const, cardIds: group.map(c => c.id) });
  function start(rules = base, seed = 123) {
    return createMatchState({ matchId: 'variants', firstLeadSeat: 0, seed, rules, seats: makeSixBots() }).state;
  }

  it('各副数和留牌方式均能配平，买三后单3单4不丢牌、不重复', () => {
    expect(deckSpec(RULE_PRESETS[0]!)).toEqual({ total: 192, perSeat: 32, trimRank: '5', trimCount: 4, fours: 6, threes: 6 });
    for (const deckCount of [4,6] as const) for (const deckMode of ['single4','full_216','no4_192'] as const) {
      for (const sixThrees of [true, false]) {
        const rules = mergeRuleConfig(base, { deckMode, deckCount, bieSan: { sixThrees } });
        for (let seed = 1; seed <= 15; seed++) {
          const state = start(rules, seed);
          const all = state.seats.flatMap(s => s.hand);
          expect(new Set(all.map(c => c.id)).size).toBe(deckSpec(rules).total);
          expect(all.filter(c => c.rank === '4')).toHaveLength(deckMode === 'single4' ? 6 : deckMode === 'full_216' ? 4 * deckCount : 0);
          for (const {hand} of state.seats) {
            expect(hand).toHaveLength(deckSpec(rules).perSeat);
            if (sixThrees) expect(hand.filter(c => c.rank === '3')).toHaveLength(1);
            if (deckMode === 'single4') expect(hand.filter(c => c.rank === '4')).toHaveLength(1);
          }
        }
      }
    }
  });

  it('只有五种达标纯牌能开点，连同牌权一起检查', () => {
    for (const [rank, n] of Object.entries(base.goujiThreshold.rankMinCount)) {
      expect(isPureGouji(parsePlay(cards(rank, n), base)!)).toBe(true);
      expect(isPureGouji(parsePlay(cards(rank, n - 1), base)!)).toBe(false);
    }
    const rules = mergeRuleConfig(base, { deckMode: 'no4_192' });
    for (const [group, eligible] of [
      [cards('K', 3), true], [cards('2', 3), false], [cards('BJ', 3), false],
      [[...cards('K', 2), ...cards('2')], false], [[...cards('K', 2), ...cards('SJ')], false],
    ] as const) {
      const state = start(rules);
      state.seats[0].hand = [...cards('Q', 3), ...cards('7'), ...cards('3')];
      state.seats[3].hand = [...group, ...cards('8'), ...cards('3', 2).slice(1)];
      const challenge = applyAction(state, 0, play(cards('Q', 3))).state;
      const reply = applyAction(challenge, 3, play([...group])).state;
      expect(reply.seats[3].openedPoint).toBe(false);
      const won = applyAction(reply, 0, {type: 'PASS'}).state;
      expect(won.seats[3].openedPoint).toBe(eligible);
      expect(won.seats[0].openedPoint).toBe(false);
    }
  });

  for (const deckCount of [4, 6] as const) {
    it(`${deckCount} 副挂王必须同时满足张数、底牌和王的条件`, () => {
      const rules = mergeRuleConfig(base, {deckCount});
      const plain = parsePlay(cards('Q', 3), rules)!;
      const small = parsePlay([...cards('Q', 2), ...cards('SJ')], rules)!;
      const big = parsePlay([...cards('Q', 2), ...cards('BJ')], rules)!;
      const reply = (rank: string, joker = 'BJ') => parsePlay([...cards(rank, 2), ...cards(joker)], rules)!;
      expect(parsePlay([...cards('K'), ...cards('A'), ...cards('BJ')], rules)).toBeNull();
      for (const rank of ['5', 'Q']) {
        expect(canBeat(plain, reply(rank, 'SJ'), rules)).toBe(false);
        expect(canBeat(small, reply(rank), rules)).toBe(false);
        expect(canBeat(small, parsePlay([...cards(rank), ...cards('2'), ...cards('BJ')], rules)!, rules)).toBe(false);
        expect(canBeat(big, parsePlay([...cards(rank), ...cards('BJ', 2)], rules)!, rules)).toBe(false);
      }
      expect(canBeat(plain, reply('K', 'SJ'), rules)).toBe(true);
      expect(canBeat(small, reply('K', 'SJ'), rules)).toBe(false);
      expect(canBeat(small, reply('K'), rules)).toBe(true);
      expect(canBeat(small, parsePlay([...cards('K'), ...cards('2'), ...cards('BJ')], rules)!, rules)).toBe(true);
      const enabled = mergeRuleConfig(rules, { wildcard: { doubleBeatsSingleBigJoker: true } });
      const double = parsePlay([...cards('K'), ...cards('BJ', 2)], rules)!;
      expect(canBeat(big, reply('K'), rules)).toBe(false);
      expect(canBeat(big, double, rules)).toBe(false);
      expect(canBeat(big, reply('K'), enabled)).toBe(false);
      expect(canBeat(big, double, enabled)).toBe(true);
      expect(canBeat(big, parsePlay([...cards('Q'), ...cards('BJ', 2)], rules)!, enabled)).toBe(false);
      expect(canBeat(big, parsePlay([...cards('5'), ...cards('BJ', 2)], rules)!, enabled)).toBe(false);
      expect(canBeat(big, parsePlay(cards('BJ', 3), rules)!, enabled)).toBe(false);
      expect(canBeat(double, parsePlay(cards('BJ', 3), rules)!, enabled)).toBe(false);
      expect(canBeat(parsePlay(cards('BJ'), rules)!, parsePlay(cards('BJ', 2), rules)!, enabled)).toBe(false);
      const hand = [...double.cards, ...cards('3')];
      const opts = { exemptBieSan: false, mustHangJoker: false };
      expect(findBeatingPlays(hand, big, rules, opts)).toHaveLength(0);
      expect(findBeatingPlays(hand, big, enabled, opts)).toHaveLength(1);
    });
  }

  it('对头应战、烧牌、提示和 AI 都不能靠大王带小牌压过大牌', () => {
    const state = start();
    const attack = [...cards('Q', 2), ...cards('SJ')];
    const low = [...cards('5', 2), ...cards('BJ')];
    const high = [...cards('K', 2), ...cards('BJ')];
    state.seats[0].hand = [...attack, ...cards('3')];
    state.seats[3].hand = [...low, ...cards('K', 2), ...cards('3', 2).slice(1)];
    const turn = applyAction(state, 0, play(attack)).state;
    const parsed = parsePlay(attack, base)!;
    const replies = findBeatingPlays(turn.seats[3].hand, parsed, base, {exemptBieSan: false, mustHangJoker: false});
    expect(replies).toEqual([high]);
    expect(chooseBotAction(turn, 3)).toEqual(play(high));
    expect(() => applyAction(turn, 3, play(low))).toThrow('无法压过上家');
    expect(() => applyAction(turn, 3, play(high))).not.toThrow();
    const burner = {...turn.seats[1], openedPoint: true, hand: [...low, ...cards('3')]};
    expect(validateBurnPlay(burner, low, parsed, base)).toBe(false);
    expect(validateBurnPlay({...burner, hand: [...high, ...cards('3')]}, high, parsed, base)).toBe(true);
  });

  it('所有预设默认大王封顶，启用双大王后仍须等张', () => {
    for (const preset of RULE_PRESETS) {
      expect(preset.wildcard.doubleBeatsSingleBigJoker).toBe(false);
      const attack = parsePlay([...cards('Q'), ...cards('BJ')], preset)!;
      expect(canBeat(attack, parsePlay(cards('BJ', 2), preset)!, preset)).toBe(false);
      expect(canBeat(attack, parsePlay(cards('SJ', 2), preset)!, preset)).toBe(false);
    }
    const rules = mergeRuleConfig(base, {deckCount: 6, wildcard: { doubleBeatsSingleBigJoker: true }});
    const prev = parsePlay([...cards('BJ'), ...cards('Q')], rules)!;
    const hand = cards('BJ', 3).slice(1);
    expect(canBeat(prev, parsePlay([...hand.slice(1), ...cards('K')], rules)!, rules)).toBe(false);
    expect(canBeat(prev, parsePlay(hand, rules)!, rules)).toBe(true);
    expect(findBeatingPlays([...hand, ...cards('3')], prev, rules, {exemptBieSan: false, mustHangJoker: false})).toHaveLength(1);
    expect(GameActionSchema.safeParse({type: 'PLAY_CARDS', cardIds: [323]}).success).toBe(true);
  });

  it('单3被敌方压住判末位，闷贡给实际压牌人', () => {
    const state = start();
    state.seats[0].hand = [...cards('7'), ...cards('3')];
    state.seats[1].hand = [...cards('8'), ...cards('9'), ...cards('3', 2).slice(1)];
    const lead = applyAction(state, 0, play(cards('7'))).state;
    const {state: caught, events} = applyAction(lead, 1, play(cards('8')));
    expect(events).toContainEqual({type:'MEN_EXECUTED', victim:0, bySeat:1});
    expect(caught.seats[0].finishRank).toBe(6);
    finalizeRound(caught, []);
    expect(caught.settlement!.nextTributes).toContainEqual({reason:'MEN', fromSeat:0, toSeat:1, count:1});
    const passed = applyAction(lead, 1, {type:'PASS'}).state;
    passed.seats[2].hand = [...cards('8'), ...cards('9'), ...cards('3', 2).slice(1)];
    expect(applyAction(passed, 2, play(cards('8'))).state.seats[0].finishRank).toBeNull();
  });

  it('已开点的旁家可以烧，烧成功后由被烧者向赢家进贡', () => {
    const state = start();
    const burning = state.seats[1];
    burning.openedPoint = true;
    burning.hand = [...cards('K', 3), ...cards('3', 2).slice(1)];
    state.seats[0].hand = [...cards('Q', 3), ...cards('4'), ...cards('3')];
    const attack = applyAction(state, 0, play(cards('Q', 3))).state;
    expect(() => applyAction(attack, 3, {type:'YIELD_TO_TEAM'})).toThrow('不能让牌');
    const window = applyAction(attack, 3, {type:'PASS'}).state;
    expect(window.turnSubState).toMatchObject({kind:'BURN_WINDOW', actor:1});
    const counter = applyAction(window, 1, {...play(cards('K', 3)), asBurn:true}).state;
    const lead = applyAction(counter, 4, {type:'PASS'}).state;
    const result = applyAction(lead, 1, play(cards('3', 2).slice(1))).state;
    finalizeRound(result, []);
    expect(result.settlement!.nextTributes).toContainEqual({reason:'SHAO', fromSeat:0, toSeat:1, count:1});
  });

  describe('够级让牌', () => {
    const yieldAction = { type: 'YIELD_TO_TEAM' } as const;
    const pass = { type: 'PASS' } as const;
    function challenge() {
      const s = start(mergeRuleConfig(base, { endgame: { allowYield: true } }));
      s.seats[0].hand = [...cards('Q', 3), ...cards('4'), ...cards('3')];
      s.seats[1].hand = [...cards('K', 3), ...cards('BJ'), ...cards('8'), ...cards('9'), ...cards('3', 2).slice(1)];
      s.seats[3].hand = [...cards('2', 3), ...cards('7'), ...cards('3', 4).slice(3)];
      s.seats[5].hand = [...cards('A', 3), ...cards('3', 6).slice(5)];
      return applyAction(s, 0, play(cards('Q', 3))).state;
    }

    it('问烧全过后才记录公开机会，能区分主动放过与根本不能烧', () => {
      const s = challenge();
      s.burnHistory = {};
      s.seats[1].openedPoint = s.seats[5].openedPoint = true;
      s.seats[5].hand.push(...cards('6')); // 没有王，出了三张 A 还剩单 6
      const pending = applyAction(s, 3, pass).state;
      expect(pending.turnSubState).toMatchObject({kind:'BURN_WINDOW',actor:1});
      expect(pending.burnHistory).toEqual({});
      const done = applyAction(JSON.parse(JSON.stringify(pending)), 1, pass).state;
      expect(done.burnHistory?.[1]?.windows).toEqual([
        { against:['Q','Q','Q'],offset:0,offered:true,exempt:false },
      ]);
      expect(done.burnHistory?.[5]?.windows[0]?.offered).toBe(false);
      expect(Object.keys(done.burnHistory!)).toEqual(['1','5']);
      expect(projectStateForSeat(done,0)).not.toHaveProperty('burnHistory');
      const accepts = burnFilter(done,0)!;
      expect(accepts(done)).toBe(true);
      const moved = structuredClone(done);
      const a = moved.seats[1].hand, b = moved.seats[5].hand;
      const i = a.findIndex(c=>c.rank==='BJ'), j = b.findIndex(c=>c.rank==='6');
      [a[i],b[j]]=[b[j]!,a[i]!];
      expect(accepts(moved)).toBe(false);
      expect(burnFilter(done,1)!(moved)).toBe(false);
      expect(burnFilter(done,5)!(moved)).toBe(false);
      // Later the small hand can spend its stopper. Burn eligibility
      // must still be tested on its hand as of the earlier window.
      const later = structuredClone(done);
      const spent = later.seats[1].hand.splice(i,1);
      expect(accepts(later)).toBe(false);
      observePlayed(later,1,spent);
      expect(burnFilter(later,0)!(later)).toBe(true);
      expect(done.burnHistory?.[1]?.shown).toEqual([]);
      expect(burnFilter({...later,burnHistory:undefined},0)).toBeUndefined();
    });

    it('有人烧了就不推断排在他后面的座位，没人能烧也能记住', () => {
      const s = challenge();
      s.burnHistory = {};
      s.seats[1].openedPoint = s.seats[5].openedPoint = true;
      const pending = applyAction(s,3,pass).state;
      const burning = applyAction(pending,1,{...play(cards('K',3)),asBurn:true}).state;
      expect(burning.burnHistory).toEqual({});
      s.seats[1].hand = [...cards('6',4), ...cards('3',2).slice(1)];
      s.seats[5].openedPoint = false;
      const closed = applyAction(s,3,pass).state;
      expect(closed.burnHistory?.[1]?.windows[0]?.offered).toBe(false);
      expect(closed.burnHistory?.[5]).toBeUndefined();
    });

    it('未开点或关闭烧牌时，不给联邦普通跟牌的机会', () => {
      const s = challenge();
      expect(projectStateForSeat(s, 3).allowedActions).not.toContain('YIELD_TO_TEAM');
      expect(() => applyAction(s, 3, yieldAction)).toThrow('不能让牌');
      s.seats[1].openedPoint = true;
      s.rules = mergeRuleConfig(s.rules, { shaoPai: { enabled: false } });
      expect(projectStateForSeat(s, 3).allowedActions).not.toContain('YIELD_TO_TEAM');
      expect(() => applyAction(s, 3, yieldAction)).toThrow('不能让牌');
    });

    it('让后只能声明烧牌，起烧须留王，断王罚烧贡', () => {
      const s = challenge();
      s.seats[1].openedPoint = true;
      const window = applyAction(s, 3, yieldAction).state;
      expect(window.turnSubState).toMatchObject({kind:'BURN_WINDOW', actor:1, queue:[]});
      expect(projectStateForSeat(window, 1).allowedActions).toEqual(['BURN_PLAY','PASS']);
      expect(() => applyAction(window, 1, play(cards('K', 3)))).toThrow('必须声明为烧牌');
      expect(() => applyAction(window, 1, {...play([...cards('K', 2), ...cards('BJ')]), asBurn:true})).toThrow('不满足烧牌条件');
      const burn = applyAction(window, 1, {...play(cards('K', 3)), asBurn:true});
      expect(burn.events).toContainEqual({type:'BURN_STARTED', burner:1, target:0});
      const lead = applyAction(burn.state, 4, pass).state;
      expect(lead.turnSubState).toMatchObject({kind:'LEAD', actor:1, mustHangJoker:true});
      expect(lead.previousTrick).toMatchObject([
        {seat:0,replies:[{seat:3,kind:'YIELD_TO_TEAM'}]},
        {seat:1,isBurn:true,replies:[{seat:4,kind:'PASS'}]},
      ]);
      expect(() => applyAction(lead, 1, play(cards('8')))).toThrow('每手必须挂王');
      const hanging = applyAction(lead, 1, play([...cards('8'), ...cards('BJ')])).state;
      const leak = applyAction(hanging, 4, pass);
      expect(leak.events).toContainEqual({type:'BURN_FAILED', burner:1, penalty:'extra_tribute'});
      finalizeRound(leak.state, []);
      expect(leak.state.settlement!.nextTributes).toContainEqual({reason:'SHAO', fromSeat:1, toSeat:0, count:1});
    });

    it('两位联邦都过，原对头只能压或过，不得循环让牌或再次询问烧牌', () => {
      const s = challenge();
      s.burnHistory = {};
      s.seats[1].openedPoint = s.seats[5].openedPoint = true;
      const first = applyAction(s, 3, yieldAction).state;
      expect(first.turnSubState).toMatchObject({kind:'BURN_WINDOW', actor:1, queue:[5]});
      const second = applyAction(first, 1, pass).state;
      const back = applyAction(second, 5, pass).state;
      for(const viewer of [0,1,2,3,4,5] as const) {
        const current=projectStateForSeat(back,viewer).currentTrick;
        expect(current.repliesByPlay).toEqual([[
          {seat:3,kind:'YIELD_TO_TEAM'}, {seat:1,kind:'PASS'}, {seat:5,kind:'PASS'},
        ]]);
        expect(current.history).toEqual(projectStateForSeat(s,viewer).currentTrick.history);
        expect(current.lastPlay?.replies).toBeUndefined();
      }
      const saved=JSON.parse(JSON.stringify(back));
      const finished=applyAction(saved,3,pass).state;
      expect(finished.burnHistory).toEqual({});
      expect(projectStateForSeat(finished,2).previousTrick?.[0]?.replies).toEqual([
        {seat:3,kind:'YIELD_TO_TEAM'}, {seat:1,kind:'PASS'}, {seat:5,kind:'PASS'}, {seat:3,kind:'PASS'},
      ]);
      expect(finished).toEqual(applyAction(back,3,pass).state);
      expect(first.currentTrickHistory[0]?.replies).toHaveLength(1);
      expect(back.currentTrickLastPlay?.replies).toBeUndefined();
      expect(projectStateForSeat(back, 3).allowedActions).toEqual(['PLAY_CARDS','PASS']);
      expect(() => applyAction(back, 3, yieldAction)).toThrow('不能让牌');
      expect(applyAction(back, 3, play(cards('2', 3))).state.currentTrickLastPlay?.seat).toBe(3);
      expect(applyAction(back, 3, pass).state.turnSubState).toMatchObject({kind:'LEAD', actor:0, mustPlayFour:true});
      for (const level of ['beginner','regular','expert','master'] as const) {
        expect(chooseBotAction(back, 3, level).type).not.toBe('YIELD_TO_TEAM');
      }
      const direct = applyAction(s, 3, pass).state;
      expect(applyAction(applyAction(direct, 1, pass).state, 5, pass).state.turnSubState.kind).toBe('LEAD');
    });

    it('让牌按钮不泄露联邦暗牌，没人能烧则立即回到对头', () => {
      const s = challenge();
      s.seats[1].openedPoint = true;
      s.seats[1].hand = [...cards('6', 6), ...cards('3', 2).slice(1)];
      expect(projectStateForSeat(s, 3).allowedActions).toContain('YIELD_TO_TEAM');
      const back = applyAction(s, 3, yieldAction).state;
      expect(back.turnSubState).toMatchObject({kind:'GOUJI_OPPONENT', actor:3, burnsOffered:true});
      expect(projectStateForSeat(back, 3).allowedActions).toEqual(['PLAY_CARDS','PASS']);
    });
  });

  it('青岛烧牌断王时判落并交出牌权', () => {
    const state = start(PRESET_QINGDAO_CLASSIC);
    state.seats[0].burningActive = true;
    state.seats[0].openedPoint = true;
    state.seats[0].hand = [...cards('BJ'), ...cards('8')];
    const attack = applyAction(state, 0, play(cards('BJ'))).state;
    const result = applyAction(attack, 3, {type:'PASS'}).state;
    expect(result.seats[0].finishRank).toBe(6);
    expect(result.turnSubState.actor).not.toBe(0);
  });

  it('单3单4还贡受保护，已开点者烧牌允许自由选同点数花色', () => {
    const state = start();
    const seat = state.seats[1];
    expect(returnableCards(seat.hand, base, false).some(c => ['3','4'].includes(c.rank))).toBe(false);
    seat.hand = [...cards('K', 4), ...cards('BJ'), ...cards('3')];
    const prev = parsePlay(cards('Q', 3), base)!;
    const selected = cards('K', 4).slice(1);
    expect(validateBurnPlay(seat, selected, prev, base)).toBe(false);
    seat.openedPoint = true;
    expect(validateBurnPlay(seat, selected, prev, base)).toBe(true);
  });
});

describe('Solo spectator privacy', () => {
  it.each([true, false])('keeps multiplayer hands private after disconnect or replacement (bot=%s)', replaced => {
    const seats = makeSixBots();
    const { state } = createMatchState({ matchId: 'multi', seed: 12, rules: PRESET_SHANDONG_BIESAN,
      seats: [{ ...seats[0], isBot: false }, { ...seats[1], isBot: false }, seats[2], seats[3], seats[4], seats[5]] });
    Object.assign(state.seats[0], { finishRank: 1, hand: [] });
    Object.assign(state.seats[1], { isBot: replaced, connected: false });
    expect(projectStateForSeat(state, 0)).not.toHaveProperty('spectatorHands');
  });

  it('requires a human to actually play out, not just get ranked after being trapped', () => {
    const seats = makeSixBots();
    const { state } = createMatchState({ matchId: 'solo', seed: 12, rules: PRESET_SHANDONG_BIESAN,
      seats: [seats[0], seats[1], { ...seats[2], isBot: false }, seats[3], seats[4], seats[5]] });
    const me = state.seats[2];
    me.hand = me.hand.filter(c => c.rank === '3');
    me.finishRank = 6;
    expect(projectStateForSeat(state, 2)).not.toHaveProperty('spectatorHands');
    me.hand = [];
    expect(projectStateForSeat(state, 2).spectatorHands).toHaveLength(5);
    expect(projectStateForSeat(state, 1)).not.toHaveProperty('spectatorHands');
  });
});

it('济南末两名未开点都判闷，先被判大落的座位不能被当成头科', () => {
  const s = createMatchState({matchId:'five',seed:42,seats:makeSixBots(),rules:PRESET_JINAN_TIE2}).state;
  s.finishOrder = [5,0,1,2,3];
  for (const seat of s.finishOrder) s.seats[seat].finishRank = ([1,2,3,4,5,6] as const)[seat];
  s.seats[4].hand = [s.seats[4].hand[0]!];
  finalizeRound(s,[]);
  expect(s.settlement!.rankings.filter(p=>p.wasMened).map(p=>p.seat)).toEqual([4,5]);
  expect(s.settlement!.nextTributes.filter(t=>t.reason==='MEN')).toEqual([
    {fromSeat:4,toSeat:1,count:2,reason:'MEN'},
    {fromSeat:5,toSeat:0,count:2,reason:'MEN'},
  ]);
});

it('青岛挂王按底牌张数判够级，一张 2 挂王顺跟，两张 2 挂王才对头应战', () => {
  const rules = PRESET_QINGDAO_CLASSIC;
  const { state } = createMatchState({ matchId: 'twos', seed: 3, firstLeadSeat: 0, rules, seats: makeSixBots() });
  const cards = createDeckForMode(rules);
  const joker = cards.find(c => c.rank === 'SJ')!;
  const twos = cards.filter(c => c.rank === '2').slice(0, 2);
  state.seats[0].hand = [joker, ...twos, cards.find(c => c.rank === '7')!];
  const play = (n: number) => applyAction(state, 0, {
    type: 'PLAY_CARDS', cardIds: [joker, ...twos.slice(0, n)].map(c => c.id),
  }).state.turnSubState;
  expect(play(1)).toMatchObject({kind: 'NORMAL_CLOCKWISE', actor: 1});
  expect(play(2)).toMatchObject({kind: 'GOUJI_OPPONENT', actor: 3});
  expect(parsePlay([joker, twos[0]!], PRESET_JINAN_TIE2)?.isGouji).toBe(true);
});

it('关闭开点时，不因未开点判闷、扣分或产生点贡闷贡', () => {
  const rules = mergeRuleConfig(PRESET_JINAN_TIE2, { kaiDian: { enabled: false } });
  let { state } = createMatchState({ matchId: 'no-point', seed: 66, rules, seats: makeSixBots() });
  for (let n = 0; n < 1000 && state.phase === 'PLAYING'; n++) {
    const seat = state.turnSubState.actor;
    state = applyAction(state, seat, chooseBotAction(state, seat)).state;
  }
  expect(state.settlement?.rankings.map(r => r.scoreDelta + 2 * (r.wasBurnedCount - r.shaoCount)))
    .toEqual([3, 2, 1, -1, -2, -3]);
  expect(state.settlement?.nextTributes.some(t => t.reason === 'DIAN' || t.reason === 'MEN')).toBe(false);
  expect(rules.menPai.enabled).toBe(false);
});

it('青岛旧牌谱的一张 2 挂王按原记录还原对头，重打时继续使用当前门槛', () => {
  const rules = PRESET_QINGDAO_CLASSIC;
  const { state } = createMatchState({ matchId: 'old', seed: 12, rules, seats: makeSixBots() });
  const players = state.seats.map(({ nickname, hand }) => ({ nickname, hand }));
  const cards = ['2','SJ'].map(rank => players.flatMap(p => p.hand).find(c => c.rank === rank)!);
  for (const p of players) p.hand = p.hand.filter(c => !cards.includes(c));
  players[0]!.hand.push(...cards);
  const game: ReplayView = {
    summary: { matchId:'old', room:'青岛', round:1, createdAt:0, count:2, rules:rules.name },
    players, viewer:3, rules, buyThree:[], tributes:[],
    settlement:{ roundNumber:1, winningTeam:0, nextTributes:[], rankings:[] },
    steps:[
      {kind:'PLAY_CARDS', lead:true, seat:0, cards,
        events:[{type:'CARDS_PLAYED',seat:0,count:2,isGouji:true,isBurn:false}]},
      {kind:'PASS', lead:false, seat:3, cards:[], events:[]},
    ],
  };
  const old = restoreDecision(game,1);
  expect(old.turnSubState).toMatchObject({kind:'GOUJI_OPPONENT',actor:3});
  expect(parsePlay(cards,old.rules)?.isGouji).toBe(false);
  expect(rules.goujiThreshold.pureTwosMinCount).toBe(2);
});
