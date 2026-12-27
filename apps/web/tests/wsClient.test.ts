import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMatchState, projectStateForSeat } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN } from '@gouji/shared';
import { WsClient } from '../src/network/wsClient.js';

class MockWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code?: number }) => void) | null = null;

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  receive(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000) {
    if (this.readyState === MockWebSocket.CLOSED) return;
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  MockWebSocket.instances = [];
  vi.stubGlobal('WebSocket', MockWebSocket);
  vi.stubGlobal('window', {
    location: { protocol: 'http:', host: 'localhost:3001' },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('半开死连接连续一个心跳周期未收到 pong 时主动断开并重连，收到 pong 则保持在线', () => {
  const statuses: boolean[] = [];
  const client = new WsClient(() => {}, (ok) => statuses.push(ok));
  client.connect();

  const ws1 = MockWebSocket.instances[0]!;
  ws1.open();
  expect(statuses).toEqual([true]);

  // 第 15s 发出第一次 ping，收到 pong 后继续保持连接
  vi.advanceTimersByTime(15_000);
  expect(ws1.sent).toHaveLength(1);
  ws1.receive({ type: 'pong', ts: Date.now() });
  vi.advanceTimersByTime(15_000);
  expect(ws1.readyState).toBe(MockWebSocket.OPEN);
  expect(ws1.sent).toHaveLength(2);

  // 本轮不回 pong：再过 15s 判定为半开死连接并自动断开，1.5s 后发起新连接
  vi.advanceTimersByTime(15_000);
  expect(ws1.readyState).toBe(MockWebSocket.CLOSED);
  expect(statuses.at(-1)).toBe(false);

  vi.advanceTimersByTime(1_500);
  expect(MockWebSocket.instances).toHaveLength(2);
  client.disconnect();
});

it('收到 4001 顶号关闭码后停止自动重连', () => {
  const client = new WsClient(() => {}, () => {});
  client.connect();
  const ws1 = MockWebSocket.instances[0]!;
  ws1.open();
  ws1.close(4001);
  vi.advanceTimersByTime(10_000);
  expect(MockWebSocket.instances).toHaveLength(1);
});

it('手牌确认超时重取快照，旧连接迟到的消息不能覆盖新局面，过牌不重发', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('document', { hidden: false });
  const { useGameStore } = await import('../src/store/useGameStore.js');
  const read = useGameStore.getState;
  read().initConnection();
  const old = MockWebSocket.instances[0]!;
  old.open();
  const { state } = createMatchState({
    matchId: 'turn', seed: 42, rules: PRESET_SHANDONG_BIESAN,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: String(seat), playerId: String(seat), isBot: false,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const serverTimeMs = Date.now() - 3 * 60_000;
  const view = projectStateForSeat(state, 0, serverTimeMs + 18_000);
  view.turnSubState.actor = 0;
  view.turnSubState.mustPlayFour = false;
  view.allowedActions = ['PLAY_CARDS', 'PASS'];
  const snapshot = { type: 'game:view_sync', seq: 4, serverTimeMs, view };
  old.receive({ type: 'pong', ts: Date.now() - 80 });
  old.receive(snapshot);
  expect(read().tableView?.deadlineMs).toBe(Date.now() + 17_960);
  const ids = [view.myHand[0]!.id];
  read().setSelectedCardIds(ids);
  const pass = () => read().sendGameAction({ type: 'PASS' });
  const moves = (s: MockWebSocket) => s.sent.map(m => JSON.parse(m)).filter(m => m.type === 'game:action');
  pass();
  old.receive(snapshot); // a seat update is not a confirmation
  pass();
  read().clearSelection();
  expect(read().actionState).toBe('sending');
  expect(read().selectedCardIds).toEqual(ids);
  expect(moves(old)).toHaveLength(1);
  old.receive({ type: 'error', code: 'ACTION_ERROR', message: '请重新选牌' });
  expect(read().actionState).toBe('ready');
  expect(read().selectedCardIds).toEqual(ids);
  pass();
  vi.advanceTimersByTime(2500);
  old.receive({ ...snapshot, seq: 3 });
  old.receive({ type: 'pong', ts: Date.now() - 30 });
  expect(read().seq).toBe(4);
  vi.advanceTimersByTime(2500);
  expect(MockWebSocket.instances).toHaveLength(2);
  const fresh = MockWebSocket.instances[1]!;
  fresh.open();
  old.receive({ ...snapshot, seq: 6 });
  expect(read().seq).toBe(4);
  expect(read().actionState).toBe('syncing');
  pass();
  fresh.receive({ ...snapshot, seq: 5 });
  expect(read().selectedCardIds).toEqual([]);
  expect(read().actionState).toBe('ready');
  expect(moves(fresh)).toHaveLength(0);
  pass();
  fresh.receive({ ...snapshot, seq: 6 });
  vi.advanceTimersByTime(5100);
  expect(moves(fresh)).toHaveLength(1);
  expect(MockWebSocket.instances).toHaveLength(2);
});

it('pingNow 在连接打开时立即发出单次 ping 探测且关闭后忽略', () => {
  const client = new WsClient(() => {}, () => {});
  client.connect();
  const ws1 = MockWebSocket.instances[0]!;
  client.pingNow();
  expect(ws1.sent).toHaveLength(0);

  ws1.open();
  client.pingNow();
  expect(ws1.sent).toHaveLength(1);
  expect(JSON.parse(ws1.sent[0]!).type).toBe('ping');

  client.disconnect();
  client.pingNow();
  expect(ws1.sent).toHaveLength(1);
});

it('入座只提交一次，冲突后能重选，候场倒计时按服务器时钟和往返延迟换算', async () => {
  vi.resetModules();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('location', { hash: '' });
  const { useGameStore } = await import('../src/store/useGameStore.js');
  const read = useGameStore.getState;
  read().initConnection();
  const socket = MockWebSocket.instances[0]!;
  socket.open();
  const roomId = 'r_abcdef';
  read().inspectRoom(roomId);
  read().joinRoom(roomId, 2);
  read().joinRoom(roomId, 3);
  read().createRoom('新桌', PRESET_SHANDONG_BIESAN.id);
  expect(read().enteringRoom).toBe(true);
  socket.receive({ type: 'error', code: 'ACTION_ERROR', message: '该座位已被占用，请重新选座' });
  expect(read().enteringRoom).toBe(false);
  read().joinRoom(roomId, 4);
  expect(read().errorMsg).toBeNull();
  expect(socket.sent.map(m => JSON.parse(m)).filter(m => m.type.startsWith('lobby:'))).toEqual([
    { type: 'lobby:preview', roomId },
    { type: 'lobby:join_room', roomId, preferredSeat: 2 },
    { type: 'lobby:join_room', roomId, preferredSeat: 4 },
  ]);
  socket.receive({ type: 'pong', ts: Date.now() - 80 });
  const serverTimeMs = Date.now() + 600_000;
  socket.receive({ type: 'room:snapshot', room: {
    roomId, serverTimeMs, status: 'WAITING', seats: [{ seat: 0, reservedUntilMs: serverTimeMs + 26_000 }],
    swap: { from: 2, to: 4, id: 'pending', expiresAtMs: serverTimeMs + 12_000 },
  } });
  expect(read().enteringRoom).toBe(false);
  expect(read().roomSnapshot?.seats[0].reservedUntilMs).toBe(Date.now() + 25_960);
  expect(read().roomSnapshot?.swap?.expiresAtMs).toBe(Date.now() + 11_960);
  socket.receive({ type: 'lobby:preview', roomId, preview: null });
  expect(read().preview).toBeUndefined();
});
