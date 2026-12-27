import { applyAction, chooseBotAction, createDeckForMode, createMatchState, projectStateForSeat } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN, RULE_PRESETS, type Rank } from '@gouji/shared';
import { expect, it } from 'vitest';
import { quickFollows, quickGouji } from '../src/components/Hand/quickFollow.js';
import { groupCards } from '../src/components/Hand/HandRows.js';
import { hintCards, selectionIssue } from '../src/components/ActionBar/decision.js';

it('selects just enough natural cards when following three jacks', () => {
  const { state } = createMatchState({
    matchId: 'quick-follow', seed: 719, rules: PRESET_SHANDONG_BIESAN,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: String(seat), playerId: String(seat), isBot: false,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const view = projectStateForSeat(state, 0);
  const deck = createDeckForMode('full_216');
  const column = (rank: Rank, count: number) => ({
    rank, cards: deck.filter(c => c.rank === rank).slice(0, count),
  });
  const columns = [column('3', 1), column('9', 5), column('Q', 5), column('K', 2), column('SJ', 1)];
  view.myHand = columns.flatMap(c => c.cards);
  view.currentTrick.lastPlay = {
    seat: 5, cards: column('J', 3).cards, baseRank: 'J', totalCount: 3, isGouji: false, isBurn: false,
  };
  view.allowedActions = ['PLAY_CARDS', 'PASS'];
  const responses = quickFollows(view, columns);
  expect([...responses.keys()]).toEqual(['Q']);
  expect(responses.get('Q')).toHaveLength(3);
  expect(responses.get('Q')!.every(c => c.rank === 'Q')).toBe(true);
  view.turnSubState = { ...view.turnSubState, actor: 0, kind: 'FOLLOW' };
  const stronger = [column('BJ', 3), column('2', 3), column('A', 4), ...columns];
  view.myHand = stronger.flatMap(c => c.cards);
  expect(quickGouji(view, stronger)).toEqual(responses.get('Q'));
  expect(quickGouji(view, stronger.slice().reverse())).toEqual(responses.get('Q'));
  view.allowedActions = [];
  expect(quickFollows(view, columns).size).toBe(0);
  expect(quickGouji(view, stronger)).toBeUndefined();
  view.allowedActions = ['PLAY_CARDS'];
  view.currentTrick.lastPlay = null;
  expect(quickFollows(view, columns).size).toBe(0);
});

it.each(RULE_PRESETS)('整局 $id 的提示、选够级和点列跟牌均能通过引擎校验', rules => {
  const seats = [0, 1, 2, 3, 4, 5].map(seat => ({
    seat, nickname: String(seat), playerId: String(seat), isBot: false,
  })) as Parameters<typeof createMatchState>[0]['seats'];
  let { state } = createMatchState({ matchId: 'quick-' + rules.id, rules, seed: 42, seats });
  let checked = 0;
  for (let step = 0; step < 1200 && state.phase === 'PLAYING'; step++) {
    const actor = state.turnSubState.actor;
    const view = projectStateForSeat(state, actor);
    const groups = groupCards(view.myHand);
    const follow = quickFollows(view, groups);
    for (const cards of [hintCards(view, []), quickGouji(view, groups, follow), ...follow.values()]) {
      if (!cards?.length) continue;
      expect(selectionIssue(view, cards)).toBeUndefined();
      expect(() => applyAction(state, actor, {
        type: 'PLAY_CARDS', asBurn: view.allowedActions.includes('BURN_PLAY'), cardIds: cards.map(c => c.id),
      })).not.toThrow();
      checked++;
    }
    state = applyAction(state, actor, chooseBotAction(state, actor)).state;
  }
  expect(state.phase).toBe('ROUND_END');
  expect(checked).toBeGreaterThan(0);
});
