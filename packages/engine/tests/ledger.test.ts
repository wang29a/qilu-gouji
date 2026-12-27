import { isSafe } from '../src/bot/memory.js';
import { describe, expect, it } from 'vitest';
import {
  PRESET_QINGDAO_CLASSIC,
  PRESET_SHANDONG_BIESAN,
  mergeRuleConfig,
  type SeatIndex,
  type TributeRequirement,
} from '@gouji/shared';
import {
  applyAction,
  chooseBotAction,
  computeRemainingRanks,
  createDeckForMode,
  createMatchState,
  initTributePhase,
  isGuaranteedTopPlay,
  isPublicForcedPass,
  projectStateForSeat,
  summarizeTableSituation,
} from '../src/index.js';

const seats = ([0, 1, 2, 3, 4, 5] as const).map((seat) => ({
  seat,
  playerId: String(seat),
  nickname: `玩家${seat}`,
  isBot: true,
})) as Parameters<typeof createMatchState>[0]['seats'];

describe('公开牌记、铁牌判定与暗还贡隐私遮罩', () => {
  it.each([4, 6] as const)('%i 副牌外余牌数严格满足 total = mine + played + outside', (deckCount) => {
    const rules = mergeRuleConfig(PRESET_SHANDONG_BIESAN, { deckCount });
    let { state } = createMatchState({ matchId: `ledger-${deckCount}`, rules, seats, seed: 42 });
    // Play 6 moves so playedRanks is populated
    for (let i = 0; i < 6 && state.phase === 'PLAYING'; i++) {
      const actor = state.turnSubState.actor!;
      state = applyAction(state, actor, chooseBotAction(state, actor, 'regular')).state;
    }

    const view = projectStateForSeat(state, 0);
    expect(view.playedRanks).toBeDefined();
    const { byRank } = computeRemainingRanks(view);
    const totalOutside = Object.values(byRank).reduce((acc, r) => acc + r.outside, 0);
    const otherHandsCount = state.seats.slice(1).reduce((acc, s) => acc + s.hand.length, 0);
    expect(totalOutside).toBe(otherHandsCount);

    for (const entry of Object.values(byRank)) {
      expect(entry.mine + entry.played + entry.outside).toBe(entry.total);
    }
  });

  it('铁牌判定：仅对当前合法可出的牌生效，上家出三张时单选大王绝不判作铁牌', () => {
    const { state } = createMatchState({ matchId: 'iron', rules: PRESET_SHANDONG_BIESAN, seats, seed: 7 });
    const deck = createDeckForMode(PRESET_SHANDONG_BIESAN);
    const bjs = deck.filter((c) => c.rank === 'BJ');
    const fives = deck.filter((c) => c.rank === '5').slice(0, 2);
    const three = deck.find((c) => c.rank === '3')!;
    state.seats[0].hand = [...bjs, ...fives, three];
    state.phase = 'PLAYING';
    state.turnSubState = { kind: 'LEAD', actor: 0, mustHangJoker: false };
    const leadView = projectStateForSeat(state, 0);
    expect(isGuaranteedTopPlay(leadView, [bjs[0]!])).toBe(true);
    expect(isGuaranteedTopPlay(leadView, [fives[0]!])).toBe(false);

    // Non-PLAYING phase cannot claim iron play
    state.phase = 'TRIBUTING';
    expect(isGuaranteedTopPlay(projectStateForSeat(state, 0), [bjs[0]!])).toBe(false);
    state.phase = 'PLAYING';

    // Non-turn seat cannot claim iron play
    state.turnSubState = { kind: 'LEAD', actor: 1, mustHangJoker: false };
    expect(isGuaranteedTopPlay(projectStateForSeat(state, 0), [bjs[0]!])).toBe(false);

    // Responding to a triple 5 with a single BJ is illegal ("还差 2 张") -> must return false
    const triple5 = deck.filter((c) => c.rank === '5').slice(0, 3);
    state.currentTrickLastPlay = {
      seat: 5,
      cards: triple5,
      baseRank: '5',
      totalCount: 3,
      isGouji: false,
      isBurn: false,
    };
    state.turnSubState = {
      kind: 'NORMAL_CLOCKWISE',
      actor: 0,
      queue: [1, 2, 3, 4],
      lastPlay: state.currentTrickLastPlay,
    };
    const followView = projectStateForSeat(state, 0);
    expect(isGuaranteedTopPlay(followView, [bjs[0]!])).toBe(false);
  });

  it('乱缠中只剩两位联邦时，队友仍能跟牌，不能把普通牌判为铁牌', () => {
    const rules = PRESET_SHANDONG_BIESAN;
    const { state } = createMatchState({ matchId: 'ally', rules, seats, seed: 1 });
    const deck = createDeckForMode(rules);
    const seven = deck.find(c => c.rank === '7')!;
    const eight = deck.find(c => c.rank === '8')!;
    const threes = deck.filter(c => c.rank === '3');
    state.luanChanActive = true;
    state.turnSubState = { kind: 'LEAD', actor: 3, mustHangJoker: false };
    state.seats[3].hand = [seven, threes[0]!];
    state.seats[5].hand = [eight, threes[1]!];
    for (const [seat, rank] of [[1, 1], [4, 2], [2, 3], [0, 4]] as const) {
      state.finishOrder.push(seat);
      state.seats[seat].finishRank = rank;
      state.seats[seat].hand = [];
    }

    const next = applyAction(state, 3, { type: 'PLAY_CARDS', cardIds: [seven.id] }).state;
    expect(next.turnSubState.actor).toBe(5);
    expect(() => applyAction(next, 5, { type: 'PLAY_CARDS', cardIds: [eight.id] })).not.toThrow();
    expect(isGuaranteedTopPlay(projectStateForSeat(state, 3), [seven])).toBe(false);
  });

  it('同一手够级牌走科触发乱缠，原本不能烧牌的旁家也能正常接牌', () => {
    const rules = PRESET_QINGDAO_CLASSIC;
    const { state } = createMatchState({ matchId: 'threshold', rules, seats, seed: 2, firstLeadSeat: 0 });
    const deck = createDeckForMode(rules);
    const kings = deck.filter(c => c.rank === 'K').slice(0, 2);
    const aces = deck.filter(c => c.rank === 'A').slice(0, 2);
    const sixes = deck.filter(c => c.rank === '6');
    state.seats[0].hand = [...kings, sixes[0]!];
    state.seats[1].hand = aces;
    state.seats[2].hand = deck.filter(c => c.rank === 'A').slice(2, 4);
    state.seats[2].openedPoint = true;
    state.seats[3].hand = [sixes[1]!];
    state.seats[5].hand = [sixes[3]!];
    state.seats[4].hand = [];
    state.seats[4].finishRank = 1;
    state.finishOrder = [4];
    // With five still playing, only the one-card opposite seat can answer.
    const fiveLeft = projectStateForSeat(state, 0);
    expect(isGuaranteedTopPlay(fiveLeft, kings)).toBe(true);
    const allyBurn = mergeRuleConfig(rules, { shaoPai: { canBurnTeammate: true } });
    expect(isGuaranteedTopPlay({ ...fiveLeft, rules: allyBurn }, kings)).toBe(false);

    state.seats[0].hand = kings;
    const next = applyAction(state, 0, { type: 'PLAY_CARDS', cardIds: kings.map(c => c.id) }).state;
    expect(next.luanChanActive).toBe(true);
    expect(next.turnSubState.actor).toBe(1);
    expect(() => applyAction(next, 1, { type: 'PLAY_CARDS', cardIds: aces.map(c => c.id) })).not.toThrow();
    expect(isGuaranteedTopPlay(projectStateForSeat(state, 0), kings)).toBe(false);
    expect(isSafe(state, 0, kings)).toBe(false);
  });

  it('暗还贡防窥：对局中仅进贡方与受贡方可见还贡牌面，第三方仅见暗还张数', () => {
    const { state } = createMatchState({ matchId: 'mask-trib', rules: PRESET_SHANDONG_BIESAN, seats, seed: 107 });
    const deck = createDeckForMode(PRESET_SHANDONG_BIESAN);
    state.seats[0].hand = (['BJ', '2', 'A', 'K', '4', '3'] as const).map(
      (rank) => deck.splice(deck.findIndex((c) => c.rank === rank), 1)[0]!
    );
    const debts: TributeRequirement[] = [{ fromSeat: 0, toSeat: 3, count: 1, reason: 'DIAN' }];
    let s = initTributePhase(state, debts).state;
    s = applyAction(s, 0, chooseBotAction(s, 0)).state;
    s = applyAction(s, 3, chooseBotAction(s, 3)).state;
    expect(s.phase).toBe('PLAYING');

    const giverView = projectStateForSeat(s, 0);
    const receiverView = projectStateForSeat(s, 3);
    const bystanderView = projectStateForSeat(s, 2 as SeatIndex);

    expect(giverView.tributeRecords[0]!.returnCards).toHaveLength(1);
    expect(receiverView.tributeRecords[0]!.returnCards).toHaveLength(1);
    expect(bystanderView.tributeRecords[0]!.tributeCards).toHaveLength(1);
    expect(bystanderView.tributeRecords[0]!.returnCards).toEqual([]);
    expect(bystanderView.tributeRecords[0]!.returnCount).toBe(1);

    const summary = summarizeTableSituation(bystanderView);
    expect(summary.myTeamActive).toBe(3);
    expect(summary.enemyTeamActive).toBe(3);
  });
});

describe('公开信息自动过牌', () => {
  function follow(ranks: string[], double = false, yieldAllowed = false) {
    const rules = mergeRuleConfig(PRESET_SHANDONG_BIESAN, {
      wildcard: { doubleBeatsSingleBigJoker: double }, endgame: { allowYield: yieldAllowed },
    });
    const { state } = createMatchState({ matchId: 'public-pass', rules, seats, seed: 0 });
    const deck = createDeckForMode(rules);
    const cards = ranks.map(rank => deck.splice(deck.findIndex(c => c.rank === rank), 1)[0]!);
    state.seats[0].hand = [...cards, ...deck.filter(c => c.rank === '3').slice(0, 1)];
    return applyAction(state, 0, { type: 'PLAY_CARDS', cardIds: cards.map(c => c.id) }).state;
  }

  it('按封顶、双大压单大和已经打出的王判断，不按实际分牌判断', () => {
    expect(isPublicForcedPass(follow(['K', 'BJ']))).toBe(true);
    expect(isPublicForcedPass(follow(['BJ'], true))).toBe(true);
    const state = follow(['K', 'BJ'], true);
    expect(isPublicForcedPass(state)).toBe(false);
    state.playedRanks.BJ = 3;
    expect(isPublicForcedPass(state)).toBe(true);
    const small = follow(['SJ']);
    small.seats[3].hand = small.seats[3].hand.filter(c => c.rank !== 'BJ');
    expect(isPublicForcedPass(small)).toBe(false);
    small.playedRanks.BJ = 4;
    expect(isPublicForcedPass(small)).toBe(true);
  });

  it('剩余张数须扣除憋三，免憋者仍能跟，领牌不可自动过', () => {
    const state = follow(['6', '6']);
    state.seats[1].hand = state.seats[1].hand.slice(0, 2);
    expect(isPublicForcedPass(state)).toBe(true);
    state.seats[1].exemptBieSan = true;
    expect(isPublicForcedPass(state)).toBe(false);
    state.turnSubState = { kind: 'LEAD', actor: 1, mustHangJoker: false };
    expect(isPublicForcedPass(state)).toBe(false);
  });

  it('短手对头仍能主动让牌，问烧不跳过，无人烧再回对头可以自动过', () => {
    const state = follow(['K', 'K'], false, true);
    state.seats[3].hand = state.seats[3].hand.slice(0, 1);
    expect(isPublicForcedPass(state)).toBe(true);
    state.seats[1].openedPoint = true;
    const deck = createDeckForMode(state.rules);
    state.seats[1].hand = ['A','A','3'].map(rank => deck.splice(deck.findIndex(c => c.rank === rank), 1)[0]!);
    expect(isPublicForcedPass(state)).toBe(false);
    const burn = applyAction(state, 3, { type: 'YIELD_TO_TEAM' }).state;
    expect(burn.turnSubState.kind).toBe('BURN_WINDOW');
    expect(isPublicForcedPass(burn)).toBe(false);
    const back = applyAction(burn, 1, { type: 'PASS' }).state;
    expect(back.turnSubState.kind).toBe('GOUJI_OPPONENT');
    expect(isPublicForcedPass(back)).toBe(true);
    expect(applyAction(back, 3, { type: 'PASS' }).state.turnSubState.actor).toBe(0);
  });
});
