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

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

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

it('桌面音和报牌只跟匹配的可见回合同步，倍速、断档和恢复快照不补播，直接结算只响一次', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const page = { hidden: false };
  vi.stubGlobal('document', page);
  const { useGameStore } = await import('../src/store/useGameStore.js');
  const { soundEngine } = await import('../src/audio/soundEngine.js');
  const effects = vi.spyOn(soundEngine, 'playEvents').mockImplementation(() => {});
  const voice = vi.spyOn(soundEngine, 'speakTurn').mockImplementation(() => {});
  const cancel = vi.spyOn(soundEngine, 'stopTurn');
  useGameStore.getState().initConnection();
  const { state } = createMatchState({
    matchId: 'audio', seed: 42, rules: PRESET_SHANDONG_BIESAN,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: String(seat), playerId: String(seat), isBot: false,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const view = projectStateForSeat(state, 0);
  const sync = (seq: number, change: Partial<typeof view> = {}) =>
    receive({ type: 'game:view_sync', seq, view: { ...view, phase: 'PLAYING', ...change } });
  const play = { type: 'CARDS_PLAYED', seat: 1, count: 2, isGouji: false, isBurn: false } as const;
  const cards = (seq: number) => receive({ type: 'game:events', seq, events: [play] });
  sync(0);
  cards(1);
  expect(effects).not.toHaveBeenCalled();
  sync(1);
  expect(effects).toHaveBeenCalledOnce();
  expect(voice).toHaveBeenCalledOnce();
  expect(effects.mock.calls[0][2]).toBe(voice.mock.calls[0][0]);
  cancel.mockClear();
  cards(1);
  sync(1);
  expect(cancel).not.toHaveBeenCalled();
  sync(1, { watchSpeed: 2 });
  expect(cancel).toHaveBeenCalledOnce();
  cards(2);
  sync(2, { watchSpeed: 2 });
  sync(2, { watchSpeed: 1 });
  cards(3);
  sync(3, { soloPause: { paused: true, remainingMs: 1200 } });
  sync(3);
  cards(4);
  sync(5);
  page.hidden = true;
  cards(6);
  page.hidden = false;
  sync(6);
  cards(7);
  sync(7, { matchId: 'other' });
  expect(effects).toHaveBeenCalledOnce();
  expect(voice).toHaveBeenCalledOnce();
  sync(8);
  cards(9);
  sync(9);
  expect(voice).toHaveBeenCalledTimes(2);
  sync(9, { watchSpeed: 'finish' });
  receive({ type: 'game:events', seq: 30, events: [play, { type: 'ROUND_ENDED', winningTeam: 0 }] });
  sync(30, { phase: 'ROUND_END', watchSpeed: 'finish' });
  sync(30, { phase: 'ROUND_END' });
  expect(voice).toHaveBeenCalledTimes(2);
  expect(effects).toHaveBeenCalledTimes(3);
  expect(effects.mock.calls[2][0].at(-1)?.type).toBe('ROUND_ENDED');
});
