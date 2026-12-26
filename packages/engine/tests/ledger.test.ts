import { describe, expect, it } from 'vitest';
import {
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
