import { analyzeMatch, matchesDecision } from '../src/components/Replay/matchAnalysis.js';
import { divergence } from '../src/components/Replay/practice.js';
import { PRESET_SHANDONG_BIESAN, RULE_PRESETS, teamNet, type BotLevel, type PlayerTableView, type ReplayStep, type ReplayView, type SeatIndex } from '@gouji/shared';
import { expect, it } from 'vitest';
import { applyAction, chooseBotAction, createFullFourDecks, createMatchState, projectStateForSeat, restoreDecision } from '@gouji/engine';
import { describeCards, frame, highlight, keyMoment, myKeyDecision, relation, settlementHeadline } from '../src/components/Replay/review.js';

it('rebuilds hands and status on random jumps, including identical cards from separate decks', () => {
  const deck = createFullFourDecks();
  const a = deck[53], b = deck[107];
  const game = {
    players: [{ hand: [a, b] }, { hand: [] }],
    steps: [
      { seat: 0, cards: [b], events: [{ type: 'POINT_OPENED', seat: 0 }] },
      { seat: 1, cards: [], events: [] },
      { seat: 0, cards: [a], events: [{ type: 'PLAYER_FINISHED_RANK', seat: 0, rank: 1 }] },
    ],
  } as ReplayView;
  expect(frame(game, 3).ranks.get(0)).toBe('头科');
  expect(frame(game, 2).lastPlay).toBe(game.steps[0]);
  expect(frame(game, 1).hands[0]).toEqual([a]);
  expect(frame(game, 1).opened.has(0)).toBe(true);
  expect(frame(game, 0).opened.size).toBe(0);
  const forfeit = { type: 'POINT_FORFEITED', seat: 1 } as const;
  game.steps[1].events.push(forfeit);
  expect(highlight(forfeit, ['我','下家'])).toBe('下家 发 4 弃点');
  expect(frame(game, 2).forfeited.has(1)).toBe(true);
  expect(frame(game, 1).forfeited.has(1)).toBe(false);
  expect(describeCards(frame(game, 0).hands[0])).toBe('大王×2');
  expect(relation(1,4)).toBe('对头');
  expect(highlight({type:'MEN_EXECUTED', victim:0, bySeat:1}, ['我','对头'])).toBe('对头 闷住 我');
});

it('复盘区分抢烧、反烧和解烧', () => {
  const names = ['甲','乙','丙','丁'];
  expect(highlight({type:'BURN_STARTED',burner:0,target:1},names)).toBe('甲 抢烧 乙');
  expect(highlight({type:'BURN_STARTED',burner:1,target:0,counter:true},names)).toBe('乙 反烧 甲');
  expect(highlight({type:'BURN_BROKEN',burner:0,bySeat:3},names)).toBe('丁 解烧');
});

it('compares the first different lead even when passes shift the move numbers', () => {
  const move = (seat: SeatIndex, lead = false): ReplayStep => ({seat, kind:lead?'PLAY_CARDS':'PASS', lead, cards:[],events:[]});
  const original = [move(0),move(1),move(2,true),move(3),move(4,true)];
  const changed = [move(0,true),move(2,true),move(3,true)];
  expect(divergence(original,changed)).toEqual({index:0,leads:[4,2]});
  expect(divergence(original,original)).toBeNull();
  expect(divergence(original,changed.slice(0,2))).toEqual({index:0,leads:[4,-1]});
});

it('战报主副标题分开表述本局胜负、个人名次与不同赛制进度', () => {
  const { state } = createMatchState({
    matchId: 'settle', seed: 7, rules: PRESET_SHANDONG_BIESAN,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: '牌友' + seat, playerId: String(seat), isBot: seat !== 0,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const base = projectStateForSeat(state, 0);
  const withSettlement = (overrides: Partial<PlayerTableView>): PlayerTableView => ({
    ...base,
    phase: 'ROUND_END',
    settlement: {
      roundNumber: 2,
      winningTeam: 0,
      rankings: [
        { seat: 2, team: 0, finishRank: 1, scoreDelta: 20, openedPoint: true, shaoCount: 0, wasBurnedCount: 0, wasMened: false },
        { seat: 0, team: 0, finishRank: 2, scoreDelta: 10, openedPoint: true, shaoCount: 0, wasBurnedCount: 0, wasMened: false },
      ],
      nextTributes: [],
    },
    ...overrides,
  });

  expect(settlementHeadline(withSettlement({
    series: { mode: 'best3', wins: [1, 0], points: [30, -30], streak: 1, lastWinner: 0, netA: 0, result: null },
  }))).toEqual({ main: '本局我方胜 · 我是二科', seriesLine: '本场 1 比 0 · 还差一胜' });

  expect(settlementHeadline(withSettlement({
    series: { mode: 'points6', wins: [1, 1], points: [40, 20], streak: 1, lastWinner: 0, netA: 1, result: null },
  }))).toEqual({ main: '本局我方胜 · 我是二科', seriesLine: '六局积分赛第 2/6 局 · 我方 40 分，对方 20 分' });

  expect(settlementHeadline(withSettlement({
    series: { mode: 'points6', wins: [3, 3], points: [60, 60], streak: 1, lastWinner: 0, netA: 0, result: 'draw' },
  }))).toEqual({ main: '本局我方胜 · 我是二科', seriesLine: '六局积分赛平局 · 60 分对 60 分' });

  expect(settlementHeadline(withSettlement({
    series: { mode: 'free', wins: [2, 1], points: [50, -50], streak: 2, lastWinner: 0, netA: 0, result: null },
  }))).toEqual({ main: '本局我方胜 · 我是二科', seriesLine: '无限连局第 2 局 · 我方 2 胜 1 负' });
});

function recordedGame(rules = PRESET_SHANDONG_BIESAN, level: BotLevel = 'master', viewer: SeatIndex = 0) {
  const { state: init } = createMatchState({
    matchId: 'full-replay', seed: 12, rules,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: '牌友' + seat, playerId: String(seat), isBot: seat !== viewer,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const openingHands = init.seats.map(s => [...s.hand]);
  let state = init;
  const steps: ReplayStep[] = [];
  while (state.phase === 'PLAYING') {
    const seat = state.turnSubState.actor!;
    const lead = state.turnSubState.kind === 'LEAD';
    const action = chooseBotAction(state, seat, level);
    const cards = action.type === 'PLAY_CARDS'
      ? state.seats[seat].hand.filter(c => action.cardIds.includes(c.id))
      : [];
    const res = applyAction(state, seat, action);
    steps.push({ seat, kind: action.type === 'PLAY_CARDS' ? 'PLAY_CARDS' : action.type === 'YIELD_TO_TEAM' ? 'YIELD_TO_TEAM' : 'PASS', lead, cards, events: res.events, auto: false });
    state = res.state;
  }
  const game: ReplayView = {
    summary: {
      matchId: 'full-replay', room: '明湖桌', round: 1, rules: rules.name,
      level, createdAt: 0, count: steps.length, winner: state.settlement!.winningTeam, mode: 'free',
    },
    viewer,
    partial: false,
    rules,
    players: state.seats.map((s, i) => ({
      nickname: s.nickname, hand: openingHands[i], exemptBieSan: s.exemptBieSan,
    })),
    buyThree: state.buyThreeRecords,
    tributes: state.tributeRecords,
    steps,
    settlement: state.settlement!,
  };

  return game;
}

it('用真实引擎完整牌谱验证我的一次决定、操作前手牌、帧号转换及异常回退', () => {
  const game = recordedGame();
  const { steps } = game;
  // Pick a real key event whose trick contains a non-auto viewer decision.
  let moment = keyMoment(game);
  let decision = moment && myKeyDecision(game, moment);
  if (!decision) {
    const idx = steps.findIndex(s => s.seat === 0 && !s.auto);
    moment = { index: idx + 1, text: '测试事件', score: 1 };
    decision = myKeyDecision(game, moment);
  }
  expect(moment).toBeDefined();
  expect(decision).toBeDefined();
  expect(decision!.frame).toBe(decision!.stepIndex + 1);
  expect(steps[decision!.stepIndex]!.seat).toBe(0);
  expect(steps[decision!.stepIndex]!.auto).toBe(false);

  // Verify restoreDecision lands on the exact pre-action state and hand.
  const restored = restoreDecision(game, decision!.stepIndex);
  expect(restored.turnSubState.actor).toBe(0);
  expect(restored.seats[0].hand.map(c => c.id)).toEqual(frame(game, decision!.stepIndex).hands[0].map(c => c.id));
  expect(projectStateForSeat(restored, 0).allowedActions.length).toBeGreaterThan(0);

  // When the viewer's steps in that trick were all auto (trustee), hide the decision entry.
  const autoSteps = steps.map(s => s.seat === 0 ? { ...s, auto: true } : s);
  expect(myKeyDecision({ ...game, steps: autoSteps }, moment)).toBeUndefined();

  // Complete replay (partial: false) missing rules (legacy replay) must hide the decision entry.
  const legacyNoRules: ReplayView = { ...game, partial: false, rules: undefined };
  expect(myKeyDecision(legacyNoRules, moment)).toBeUndefined();
});

it('比较走法只看点数和张数，换一张同点数的牌不会误报不同决策', () => {
  const cards = createFullFourDecks();
  const [a,b,c] = cards.filter(card => card.rank === '8');
  const two = cards.find(card => card.rank === '2')!;
  const step: ReplayStep = { seat: 0, lead: true, kind: 'PLAY_CARDS', cards: [a,b], events: [] };
  const match = (...cardIds: number[]) => matchesDecision(step, { type: 'PLAY_CARDS', cardIds }, [a,b,c,two]);
  expect(match(b.id,c.id)).toBe(true);
  expect(match(a.id,two.id)).toBe(false);
  expect(match(a.id)).toBe(false);
  expect(matchesDecision(step, { type: 'PASS' }, [])).toBe(false);
});

it('联邦分析逐手还原，按同一高手策略验证原路线，跳过托管与强制过牌', () => {
  const game = recordedGame();
  const mine = game.steps.filter(s => s.seat === game.viewer);
  mine[0].auto = true;
  mine.find(s => s.kind === 'PASS' && !s.auto)!.forcedPass = true;
  const snapshot = structuredClone(game);
  const progress: number[] = [];
  const { items, manual } = analyzeMatch(game, n => progress.push(n));
  expect(manual).toBe(mine.length - 2);
  expect(progress.at(-1)).toBe(manual);
  expect(items.length).toBeGreaterThan(1);
  expect(items.every(({ index, same, a, b }, pos) => {
    const step = game.steps[index];
    return !step.auto && !step.forcedPass && step.seat === game.viewer && same &&
      a.sequence[0].text !== b.sequence[0].text && a.ranks.length === 3 && b.ranks.length === 3 &&
      (!pos || items[pos-1].priority >= items[pos].priority);
  })).toBe(true);

  const { index, a, b, change } = items[0];
  const step = game.steps[index];
  let state = restoreDecision(game, index);
  state = applyAction(state, game.viewer, step.kind === 'PLAY_CARDS' ? {
    type: step.kind, cardIds: step.cards.map(c => c.id), asBurn: state.turnSubState.kind === 'BURN_WINDOW',
  } : { type: step.kind }).state;
  while (state.phase === 'PLAYING') {
    const actor = state.turnSubState.actor;
    state = applyAction(state, actor, chooseBotAction(state, actor, 'expert')).state;
  }
  expect(a.win).toBe(state.settlement!.winningTeam === game.viewer % 2);
  expect(a.ranks).toEqual(state.settlement!.rankings.filter(r => r.team === game.viewer % 2)
    .map(r => ({ seat: r.seat, rank: r.finishRank, trapped: r.wasMened })));
  expect(a.leads.slice(0,change ?? undefined)).toEqual(b.leads.slice(0,change ?? undefined));
  if (change != null) expect(a.leads[change]).not.toBe(b.leads[change]);
  expect(game).toEqual(snapshot);
  expect(() => analyzeMatch({ ...game, partial: true })).toThrow();
  expect(() => analyzeMatch({ ...game, rules: undefined })).toThrow();
  expect(() => analyzeMatch({ ...game, settlement: null })).toThrow();
  expect(() => analyzeMatch({ ...game, steps: game.steps.slice(0, 3) })).toThrow();
});

it.each(RULE_PRESETS)('按原高手策略续打，所有原路线都能重现整局结算 · $name', rules => {
  const game = recordedGame(rules, 'expert', 3);
  const round = game.settlement!;
  const ours = round.rankings.filter(r => r.team === 1);
  const { items } = analyzeMatch(game);
  expect(items.length).toBeGreaterThan(0);
  for (const { a, b } of items) {
    expect(a.win).toBe(round.winningTeam === 1);
    expect(a.ranks).toEqual(ours.map(r => ({ seat: r.seat, rank: r.finishRank, trapped: r.wasMened })));
    expect(a.net).toBe(teamNet(round, game.viewer));
    expect(a.sequence[0].text).not.toBe(b.sequence[0].text);
    expect(b.win).toBe(b.rankSum <= 10);
  }
});
