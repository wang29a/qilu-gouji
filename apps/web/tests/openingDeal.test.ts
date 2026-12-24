import { createMatchState, projectStateForSeat } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN, type S2CMessage } from '@gouji/shared';
import { afterEach, expect, it, vi } from 'vitest';

let receive: (msg: S2CMessage) => void;
vi.mock('../src/network/wsClient.js', () => ({
  WsClient: class {
    constructor(handler: typeof receive) { receive = handler; }
    connect() {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

it('loads the full hand with each new deal and skips reconnects and resumed turns', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('document', { hidden: true });
  const { useGameStore } = await import('../src/store/useGameStore.js');
  const { soundEngine } = await import('../src/audio/soundEngine.js');
  const deal = vi.spyOn(soundEngine, 'playDeal');
  const { getState } = useGameStore;
  getState().initConnection();
  const { state } = createMatchState({
    matchId: 'first', seed: 42, rules: PRESET_SHANDONG_BIESAN,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: String(seat), playerId: String(seat), isBot: false,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const view = projectStateForSeat(state, 0);
  const sync = { type: 'game:view_sync', seq: 0, view } as const;
  const start = (roundNumber: number) => receive({
    type: 'game:events', seq: 0, events: [{ type: 'ROUND_STARTED', roundNumber }],
  });

  receive(sync);
  expect(getState().dealMatchId).toBeNull();
  expect(deal).not.toHaveBeenCalled();
  start(2);
  const next = { ...sync, view: { ...view, matchId: 'next', roundNumber: 2 } };
  receive(next);
  expect(getState().dealMatchId).toBe('next');
  expect(getState().tableView?.myHand).toBe(view.myHand);
  receive(next);
  expect(getState().dealMatchId).toBe('next');
  receive({ ...next, view: { ...next.view, soloPause: { paused: true, remainingMs: 5000 } } });
  receive(next);
  expect(getState().dealMatchId).toBeNull();

  expect(deal).toHaveBeenCalledOnce();
  start(3);
  const third = { ...sync, view: { ...view, matchId: 'third', roundNumber: 3 } };
  receive(third);
  expect(getState().dealMatchId).toBe('third');
  expect(deal).toHaveBeenCalledTimes(2);
  deal.mockRestore();
  receive({ ...third, seq: 1 });
  expect(getState().dealMatchId).toBeNull();
});
