import { PRESET_SHANDONG_BIESAN, type ReplayStep, type ReplayView, type SeatIndex } from '@gouji/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('../src/store/useGameStore.js', () => ({
  useGameStore: (selector?: (s: { playerId: string }) => unknown) =>
    selector ? selector({ playerId: '0' }) : { playerId: '0' },
}));

import { divergence } from '../src/components/Replay/practice.js';
import { ReplayBoard } from '../src/components/Replay/ReplayBoard.js';

it('divergence 能区分同牌点的普通出牌与抢烧/反烧', () => {
  const card = { id: 1, rank: 'K' as const, suit: 'S' as const, deck: 0 };
  const normal: ReplayStep[] = [
    { seat: 0, kind: 'PLAY_CARDS', lead: false, cards: [card], events: [] },
  ];
  const burned: ReplayStep[] = [
    {
      seat: 0,
      kind: 'PLAY_CARDS',
      lead: false,
      cards: [card],
      events: [{ type: 'BURN_STARTED', burner: 0, target: 3 }],
    },
  ];
  expect(divergence(normal, normal)).toBeNull();
  expect(divergence(normal, burned)).toEqual({ index: 0, leads: [-1, -1] });
});

it('盲打进入无本人出牌回合的牌谱时不泄露六家明牌', () => {
  const game: ReplayView = {
    summary: {
      matchId: 'blind-empty',
      room: '明湖',
      round: 1,
      rules: PRESET_SHANDONG_BIESAN.name,
      level: 'regular',
      createdAt: 0,
      count: 1,
      winner: 0,
    },
    rules: PRESET_SHANDONG_BIESAN,
    viewer: 0,
    players: [0, 1, 2, 3, 4, 5].map((seat) => ({
      nickname: `牌友${seat}`,
      avatar: seat,
      hand: [{ id: seat + 1, rank: 'A', suit: 'H', deck: 0 }],
    })),
    buyThree: [],
    tributes: [],
    steps: [{ seat: 1 as SeatIndex, kind: 'PASS', lead: true, cards: [], events: [] }],
    settlement: {
      roundNumber: 1,
      winningTeam: 0,
      nextTributes: [],
      rankings: [],
    },
  };

  const html = renderToStaticMarkup(
    <ReplayBoard game={game} blind={true} practiceBackLabel="返回列表" onExitPractice={vi.fn()} />
  );
  expect(html).toContain('本局没有可盲打的出牌回合');
  expect(html).toContain('>返回列表<');
  expect(html).not.toContain('六家手牌');
});
