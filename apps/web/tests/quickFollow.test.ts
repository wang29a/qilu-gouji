import { createDeckForMode, createMatchState, projectStateForSeat } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN, type Rank } from '@gouji/shared';
import { expect, it } from 'vitest';
import { quickFollows } from '../src/components/Hand/quickFollow.js';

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
  view.allowedActions = [];
  expect(quickFollows(view, columns).size).toBe(0);
  view.allowedActions = ['PLAY_CARDS'];
  view.currentTrick.lastPlay = null;
  expect(quickFollows(view, columns).size).toBe(0);
});
