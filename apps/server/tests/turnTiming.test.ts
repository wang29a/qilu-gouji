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
    const actor = current.turnSubState.actor;
    if (actor === null) {
      expect(current.currentTrick.lastPlay).toBeTruthy();
      expect(current.allowedActions).toEqual([]);
      expect(current.deadlineMs).toBeNull();
      expect(elapsed).toBe(1700);
      continue;
    }
    const bot = current.seats[actor]!.isBot;
    (bot ? intervals : humanIntervals).add(elapsed);
    const scale = bot ? (seconds ?? 2.5) / 2.5 : 1;
    const previous = views[count - 2];
    const lastActor = previous?.turnSubState.actor;
    const passed = !!previous && (lastActor == null || current.seats[lastActor]!.lastPlayedCards.length === 0);
    const last = current.currentTrick.lastPlay;
    const prev = previous?.currentTrick.lastPlay;
    const extra = !passed && last && (last.isBurn || current.seats[last.seat]!.finishRank === 1 ||
      (prev && current.seats[prev.seat]!.lastActionLabel === '被闷')) ? 450 : 0;
    if (current.turnSubState.kind === 'GOUJI_OPPONENT') {
      const counter = previous?.turnSubState.kind === 'GOUJI_OPPONENT';
      expect(elapsed).toBe(Math.round(((counter ? 2800 : 3300) + extra) * scale));
    } else {
      const repeated = previous?.turnSubState.kind === 'NORMAL_CLOCKWISE' &&
        views[count - 3]?.currentTrick.lastPlay?.cards[0]?.id === last?.cards[0]?.id;
      const afterPass = current.turnSubState.kind === 'NORMAL_CLOCKWISE' ? (repeated ? 980 : 1200) : 1500;
      expect(elapsed).toBe(Math.round((current.turnSubState.kind === 'LEAD' ? 2500 : passed ? afterPass : 2300 + extra) * scale));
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
    expect(new Set([...intervals, ...humanIntervals])).toEqual(new Set([980, 1200, 1500, 2300, 2500, 2750, 2800, 3300]));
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

it('封顶只留一次展示时间，暂停和读档保留余时，自动过牌不触发托管', () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const db = createDb(':memory:');
  const views: PlayerTableView[] = [];
  const room = new GameRoom('cap', 'test', 'me', RULE_PRESETS[0]!, db, (_, msg) => {
    if (msg.type === 'game:view_sync') views.push(msg.view);
  }, undefined, 20);
  room.joinPlayer('me', '测试');
  room.fillBots();
  room.setReady('me', true);
  const first = views.at(-1)!;
  const joker = first.myHand.find(c => c.rank === 'BJ')!;
  room.handleAction('me', first.matchId, 0, { type: 'PLAY_CARDS', cardIds: [joker.id] });
  expect(views.at(-1)).toMatchObject({
    allowedActions: [], deadlineMs: null, turnSubState: { actor: null },
    currentTrick: { lastPlay: { cards: [joker] } },
  });
  vi.advanceTimersByTime(350);
  room.setPaused('me', first.matchId, true);
  room.saveForExit('me', first.matchId);
  const saved = db.loadSolo('me', room.roomId)!;
  const resumed = GameRoom.restore(saved, 'me', '测试', 0, db, (_, msg) => {
    if (msg.type === 'game:view_sync') views.push(msg.view);
  });
  vi.advanceTimersByTime(60000);
  expect(views.at(-1)!.soloPause).toEqual({ paused: true, remainingMs: 1350 });
  resumed.setPaused('me', first.matchId, false);
  vi.advanceTimersByTime(1349);
  expect(views.at(-1)!.turnSubState.actor).toBeNull();
  vi.advanceTimersByTime(1);
  expect(views.at(-1)).toMatchObject({
    turnSubState: { kind: 'LEAD', actor: 0 }, deadlineMs: Date.now() + 60000,
    currentTrick: { history: [] }, allowedActions: ['PLAY_CARDS'],
  });
  expect(views.at(-1)!.seats[0].trustee).toBe(false);
  expect(JSON.parse(db.loadSolo('me', room.roomId)!).replay.steps).toMatchObject([
    { seat: 0, kind: 'PLAY_CARDS' }, { seat: 3, kind: 'PASS', forcedPass: true, auto: false },
  ]);
  resumed.dispose();
});

it('五家张数都不够时只停一次，整组自动过牌保留在牌谱，不逐座播报', () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const db = createDb(':memory:');
  const initial = new GameRoom('short', 'test', 'me', RULE_PRESETS[0]!, db, () => {});
  initial.joinPlayer('me', '测试');
  initial.fillBots();
  initial.setReady('me', true);
  const saved = JSON.parse(db.loadSolo('me', initial.roomId)!);
  initial.dispose();
  // Each responder has four cards including the reserved 3. The leader has four 5s.
  for (const seat of saved.state.seats.slice(1)) seat.hand = seat.hand.slice(-4);
  const views: PlayerTableView[] = [];
  const passes: number[] = [];
  const room = GameRoom.restore(JSON.stringify(saved), 'me', '测试', 0, db, (_, msg) => {
    if (msg.type === 'game:view_sync') views.push(msg.view);
    if (msg.type === 'game:events') {
      for (const e of msg.events) if (e.type === 'PLAYER_PASSED') passes.push(e.seat);
    }
  });
  const first = views.at(-1)!;
  const ids = first.myHand.filter(c => c.rank === '5').map(c => c.id);
  expect(ids).toHaveLength(4);
  room.handleAction('me', first.matchId, 0, { type: 'PLAY_CARDS', cardIds: ids });
  const before = views.length;
  expect(views.at(-1)!.turnSubState.actor).toBeNull();
  vi.advanceTimersByTime(1700);
  expect(views.length).toBe(before + 1);
  expect(views.at(-1)!.turnSubState).toMatchObject({ kind: 'LEAD', actor: 0 });
  expect(passes).toEqual([]);
  const checkpoint = JSON.parse(db.loadSolo('me', room.roomId)!);
  expect(checkpoint.seq).toBe(2);
  expect(checkpoint.replay.steps.slice(1)).toMatchObject(
    [1, 2, 3, 4, 5].map(seat => ({ seat, kind: 'PASS', forcedPass: true })));
  room.dispose();
});
