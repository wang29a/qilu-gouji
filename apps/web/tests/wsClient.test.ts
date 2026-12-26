import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
