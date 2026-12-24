import { C2SMessageSchema, RULE_PRESETS, type PlayerTableView } from '@gouji/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { createDb } from '../src/db/schema.js';
import { GameRoom } from '../src/room/GameRoom.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('limits AI timing to the four presets and permits an omitted setting', () => {
  const msg = { type: 'lobby:create_room', name: '测试', presetId: RULE_PRESETS[0]!.id };
  expect(C2SMessageSchema.safeParse(msg).success).toBe(true);
  for (const seconds of [2.5, 5, 10, 20]) {
    expect(C2SMessageSchema.parse({ ...msg, botTurnSeconds: seconds })).toMatchObject({ botTurnSeconds: seconds });
  }
  for (const seconds of [0, 1, 1.5, 3, 4.5, 5.5, 15, 21, '5', null]) {
    expect(C2SMessageSchema.safeParse({ ...msg, botTurnSeconds: seconds }).success).toBe(false);
  }
});

it.each([undefined, 2.5, 5, 10, 20] as const)('scales AI turn delays at %s seconds, without speeding up human auto-play', seconds => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const views: PlayerTableView[] = [];
  const room = new GameRoom('timing', 'test', 'me', RULE_PRESETS[0]!, createDb(':memory:'), (_, msg) => {
    if (msg.type === 'game:view_sync') views.push(msg.view);
  }, undefined, seconds);
  room.joinPlayer('me', '测试');
  room.fillBots();
  room.setReady('me', true);
  room.toggleTrustee('me', true);

  expect(room.getSnapshot().botTurnSeconds).toBe(seconds ?? 2.5);
  const intervals = new Set<number>();
  const humanIntervals = new Set<number>();
  for (let i = 0; i < 500; i++) {
    const current = views.at(-1)!;
    if (current.phase === 'ROUND_END') break;
    const before = Date.now();
    const count = views.length;
    vi.advanceTimersToNextTimer();
    expect(views.length).toBe(count + 1);
    const elapsed = Date.now() - before;
    const actor = current.turnSubState.actor!;
    const bot = current.seats[actor]!.isBot;
    (bot ? intervals : humanIntervals).add(elapsed);
    const scale = bot ? (seconds ?? 2.5) / 2.5 : 1;
    const previous = views[count - 2];
    const lastActor = previous?.turnSubState.actor;
    const passed = lastActor != null && current.seats[lastActor]!.lastPlayedCards.length === 0;
    if (current.turnSubState.kind === 'GOUJI_OPPONENT') {
      const counter = previous?.turnSubState.kind === 'GOUJI_OPPONENT';
      expect(elapsed).toBe(Math.round((counter ? 2800 : 3300) * scale));
    } else {
      expect(elapsed).toBe(Math.round((current.turnSubState.kind === 'LEAD' ? 2500 : passed ? 1500 : 2300) * scale));
    }
    if (current.turnSubState.kind === 'LEAD') {
      expect(current.currentTrick.history).toHaveLength(0);
      expect(current.seats.every(s => !s.lastActionLabel && !s.lastPlayedCards.length)).toBe(true);
    } else if (passed) {
      expect(current.currentTrick.history).toEqual(previous!.currentTrick.history);
    }
  }
  expect(views.at(-1)!.phase).toBe('ROUND_END');
  expect(intervals.has((seconds ?? 2.5) * 1000)).toBe(true);
  expect(humanIntervals.size).toBeGreaterThan(0);
  if (seconds === undefined) {
    expect(new Set([...intervals, ...humanIntervals])).toEqual(new Set([1500, 2300, 2500, 2800, 3300]));
  }
  expect(vi.getTimerCount()).toBe(0);
});

it.each(RULE_PRESETS)('honors the human clock in $id even after an invalid play', (rules) => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // Seat 0 leads.
  const views: PlayerTableView[] = [];
  const room = new GameRoom('clock', 'test', 'me', rules, createDb(':memory:'), (_, msg) => {
    if (msg.type === 'game:view_sync') views.push(msg.view);
  }, undefined, 20);
  room.joinPlayer('me', '测试');
  room.fillBots();
  room.setReady('me', true);
  const duration = rules.id === 'fast_168' ? 45000 : 60000;
  expect(views.at(-1)!.deadlineMs).toBe(Date.now() + duration);
  expect(() => room.handleAction('me', views.at(-1)!.matchId, 0, { type: 'PASS' })).toThrow();
  vi.advanceTimersByTime(duration - 1);
  expect(views.at(-1)!.seats[0]!.trustee).toBe(false);
  vi.advanceTimersByTime(1);
  expect(views.at(-1)!.seats[0]!.trustee).toBe(true);
  room.dispose();
});
