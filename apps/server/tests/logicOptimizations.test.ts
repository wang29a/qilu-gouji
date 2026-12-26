import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  C2SMessageSchema,
  PERSONAL_RECORD_VERSION,
  RULE_PRESETS,
  type PlayerTableView,
  type ReplayGame,
  type RoomSnapshot,
  type S2CMessage,
  type SeatIndex,
} from '@gouji/shared';
import { AuthService } from '../src/auth.js';
import { createDb } from '../src/db/schema.js';
import { RoomManager } from '../src/room/RoomManager.js';
import { replacePlayerSocket, SESSION_REPLACED_CODE, type SessionSocket, type SocketIdentity } from '../src/wsSession.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('多人局结算后需所有在线真人确认才开下一局，掉线或退房自动解除阻塞', () => {
  const db = createDb(':memory:');
  const views: Record<string, PlayerTableView[]> = { h: [], g: [] };
  const snapshots: RoomSnapshot[] = [];
  const manager = new RoomManager(db, (id, msg) => {
    if (msg.type === 'game:view_sync' && views[id]) views[id].push(msg.view);
    if (id === 'h' && msg.type === 'room:snapshot') snapshots.push(msg.room);
  });

  const room = manager.createRoom('h', '甲', '联机桌', RULE_PRESETS[0]!.id, undefined, 0, 'regular', 2.5, 'best3');
  manager.joinRoom('g', '乙', room.roomId);
  room.fillBots();
  room.setReady('h', true);
  room.setReady('g', true);

  room.toggleTrustee('h', true);
  room.toggleTrustee('g', true);
  vi.runAllTimers();

  const endH = views.h.at(-1)!;
  expect(endH.phase).toBe('ROUND_END');
  expect(room.seats[0].ready).toBe(false);
  expect(room.seats[1].ready).toBe(false);

  // 仅一人点下一局：标记准备，但不会抢先发牌
  room.startNextRound('h');
  expect(room.seats[0].ready).toBe(true);
  expect(room.seats[1].ready).toBe(false);
  expect(views.h.at(-1)!.phase).toBe('ROUND_END');
  expect(snapshots.at(-1)!.seats[0].ready).toBe(true);

  // 第二人确认后正式开第 2 局
  room.startNextRound('g');
  expect(views.h.at(-1)!.roundNumber).toBe(2);
  expect(views.h.at(-1)!.phase).not.toBe('ROUND_END');

  // 第 2 局结束后，一人点准备、另一人掉线应自动开下一局而不卡死
  room.toggleTrustee('h', true);
  room.toggleTrustee('g', true);
  vi.runAllTimers();
  expect(views.h.at(-1)!.phase).toBe('ROUND_END');

  room.startNextRound('h');
  expect(views.h.at(-1)!.phase).toBe('ROUND_END');
  room.markDisconnected('g');
  expect(views.h.at(-1)!.phase).not.toBe('ROUND_END');
});

it('单人局传入 playerId 调用 startNextRound 仍立即开下一局', () => {
  const db = createDb(':memory:');
  const views: PlayerTableView[] = [];
  const manager = new RoomManager(db, (id, msg) => {
    if (id === 'me' && msg.type === 'game:view_sync') views.push(msg.view);
  });
  const room = manager.createRoom('me', '单人', '练牌桌', RULE_PRESETS[0]!.id, undefined, 0, 'regular', 2.5, 'free', true);
  room.toggleTrustee('me', true);
  vi.runAllTimers();
  expect(views.at(-1)!.phase).toBe('ROUND_END');

  room.startNextRound('me');
  expect(views.at(-1)!.roundNumber).toBe(2);
  expect(views.at(-1)!.phase).not.toBe('ROUND_END');
});

it('多标签页同 token 登录时主动解绑并关闭旧连接，不触发断线留座', () => {
  const sent: S2CMessage[] = [];
  const closed: { code?: number; reason?: string }[] = [];
  const makeSocket = (): SessionSocket => ({
    readyState: 1,
    OPEN: 1,
    send(data: string) {
      sent.push(JSON.parse(data) as S2CMessage);
    },
    close(code?: number, reason?: string) {
      closed.push({ code, reason });
    },
  });

  const playerSockets = new Map<string, SessionSocket>();
  const socketToPlayer = new Map<SessionSocket, SocketIdentity>();
  const ws1 = makeSocket();
  const ws2 = makeSocket();

  const firstReplaced = replacePlayerSocket(
    playerSockets,
    socketToPlayer,
    ws1,
    { playerId: 'p1', nickname: '牌友', avatar: 1 },
    (s, msg) => s.send(JSON.stringify(msg))
  );
  expect(firstReplaced).toBe(false);

  const secondReplaced = replacePlayerSocket(
    playerSockets,
    socketToPlayer,
    ws2,
    { playerId: 'p1', nickname: '牌友', avatar: 1 },
    (s, msg) => s.send(JSON.stringify(msg))
  );
  expect(secondReplaced).toBe(true);
  expect(socketToPlayer.has(ws1)).toBe(false);
  expect(socketToPlayer.get(ws2)?.playerId).toBe('p1');
  expect(playerSockets.get('p1')).toBe(ws2);
  expect(sent).toEqual([
    { type: 'error', code: 'SESSION_REPLACED', message: '账号已在其他窗口打开，本页连接已停用' },
  ]);
  expect(closed).toEqual([{ code: SESSION_REPLACED_CODE, reason: 'SESSION_REPLACED' }]);
});

it('复盘列表支持 offset 分页，生涯缓存按版本号自动回填升级', () => {
  const db = createDb(':memory:');
  const makeReplay = (i: number): ReplayGame => ({
    summary: {
      matchId: `m_${i}`,
      room: '牌桌',
      round: 1,
      rules: RULE_PRESETS[0]!.name,
      level: 'regular',
      mode: 'free',
      humans: 1,
      createdAt: 1000 + i,
      count: 1,
      winner: 0,
    },
    rules: RULE_PRESETS[0]!,
    players: [0, 1, 2, 3, 4, 5].map((s) => ({ nickname: `P${s}`, avatar: s, hand: [] })),
    steps: [],
    buyThree: [],
    tributes: [],
    settlement: {
      roundNumber: 1,
      winningTeam: 0,
      nextTributes: [],
      rankings: [0, 1, 2, 3, 4, 5].map((s) => ({
        seat: s as SeatIndex,
        team: (s % 2) as 0 | 1,
        nickname: `P${s}`,
        finishRank: (s + 1) as 1 | 2 | 3 | 4 | 5 | 6,
        scoreDelta: s === 0 ? 10 : 0,
        openedPoint: true,
        shaoCount: 0,
        wasBurnedCount: 0,
        wasMened: false,
      })),
    },
  });

  for (let i = 0; i < 55; i++) {
    db.saveReplay(makeReplay(i), [{ id: 'h', seat: 0 }]);
  }

  const page1 = db.listReplays('h');
  const page2 = db.listReplays('h', 50, 50);
  expect(page1).toHaveLength(50);
  expect(page2).toHaveLength(5);
  expect(new Set([...page1, ...page2].map((g) => g.matchId)).size).toBe(55);
  expect(page1[0]!.matchId).toBe('m_54');
  expect(page2.at(-1)!.matchId).toBe('m_0');

  // 将一条缓存改写为无版本号的旧缓存，验证 listRecords 会自动重算并写入当前版本号
  const rawDb = (db as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void; get: (...args: unknown[]) => { record: string } } } }).db;
  rawDb.prepare(`UPDATE replay_players SET record = ? WHERE player_id = 'h' AND match_id = 'm_54'`).run(
    JSON.stringify({ matchId: 'm_54', dues: [], score: -999 })
  );
  const records = db.listRecords('h');
  const upgraded = records.find((r) => r.matchId === 'm_54');
  expect(upgraded?.v).toBe(PERSONAL_RECORD_VERSION);
  expect(upgraded?.score).toBe(10);
  const persisted = JSON.parse(
    rawDb.prepare(`SELECT record FROM replay_players WHERE player_id = 'h' AND match_id = 'm_54'`).get().record
  );
  expect(persisted.v).toBe(PERSONAL_RECORD_VERSION);
});

it('对局过程不再逐手写死表 match_events，并节流 AI 连续出牌期间的 solo_saves 写盘次数', () => {
  const db = createDb(':memory:');
  const saveSpy = vi.spyOn(db, 'saveSolo');
  const eventSpy = vi.spyOn(db, 'insertMatchEvent');
  const views: PlayerTableView[] = [];
  const manager = new RoomManager(db, (id, msg) => {
    if (id === 'me' && msg.type === 'game:view_sync') views.push(msg.view);
  });
  const room = manager.createRoom('me', '单人', '练牌桌', RULE_PRESETS[0]!.id, undefined, 0, 'regular', 2.5, 'free', true);
  room.toggleTrustee('me', true);
  vi.runAllTimers();

  const end = views.at(-1)!;
  expect(end.phase).toBe('ROUND_END');
  const replay = db.getReplay('me', end.matchId)!;
  expect(replay.steps.length).toBeGreaterThan(30);
  expect(eventSpy).not.toHaveBeenCalled();
  // 全托管跑完一整局只需在开局、切换托管、终局等边界存档，而非每一步都写盘
  expect(saveSpy.mock.calls.length).toBeLessThan(10);
});

it('建房协议仅接受白名单玩法开关，拦截伪造 timers 与 goujiThreshold', () => {
  expect(
    C2SMessageSchema.safeParse({
      type: 'lobby:create_room',
      name: '合法房',
      presetId: RULE_PRESETS[0]!.id,
      customOverrides: { deckCount: 6, shaoPai: { burnFirst: true } },
    }).success
  ).toBe(true);

  expect(
    C2SMessageSchema.safeParse({
      type: 'lobby:create_room',
      name: '陷阱房',
      presetId: RULE_PRESETS[0]!.id,
      customOverrides: { timers: { turnSeconds: 5 } },
    }).success
  ).toBe(false);

  expect(
    C2SMessageSchema.safeParse({
      type: 'lobby:create_room',
      name: '改门槛房',
      presetId: RULE_PRESETS[0]!.id,
      customOverrides: { goujiThreshold: { pureTwosMinCount: 1 } },
    }).success
  ).toBe(false);
});

it('AuthService 会话缓存受 LRU 上限控制，淘汰后仍可从 SQLite 无感恢复身份', () => {
  const db = createDb(':memory:');
  const auth = new AuthService(db, 2);
  const s1 = auth.authenticateGuest('甲', undefined, 3);
  const s2 = auth.authenticateGuest('乙', undefined, 5);
  const s3 = auth.authenticateGuest('丙', undefined, 7);

  const cache = (auth as unknown as { tokenToSession: Map<string, unknown> }).tokenToSession;
  expect(cache.size).toBe(2);
  expect(cache.has(s1.token)).toBe(false);
  expect(cache.has(s2.token)).toBe(true);
  expect(cache.has(s3.token)).toBe(true);

  const restored = auth.authenticateGuest('甲', s1.token);
  expect(restored.playerId).toBe(s1.playerId);
  expect(restored.avatar).toBe(3);
  expect(cache.size).toBe(2);
});

it('局内快捷语录向房内在线真人广播，且同一席位 2 秒内限流防刷屏', () => {
  const db = createDb(':memory:');
  const signals: Array<{ to: string; seat: SeatIndex; signalId: string }> = [];
  const manager = new RoomManager(db, (id, msg) => {
    if (msg.type === 'room:signal') signals.push({ to: id, seat: msg.seat, signalId: msg.signalId });
  });

  const room = manager.createRoom('h', '甲', '语录房', RULE_PRESETS[0]!.id);
  manager.joinRoom('g', '乙', room.roomId);

  room.handleSignal('h', 'good');
  expect(signals).toEqual([
    { to: 'h', seat: 0, signalId: 'good' },
    { to: 'g', seat: 0, signalId: 'good' },
  ]);

  // Within 2000ms cooldown: ignored
  vi.advanceTimersByTime(1000);
  room.handleSignal('h', 'wind');
  expect(signals).toHaveLength(2);

  // After 2000ms cooldown: allowed again
  vi.advanceTimersByTime(1100);
  room.handleSignal('h', 'wind');
  expect(signals).toHaveLength(4);
  expect(signals.at(-1)).toEqual({ to: 'g', seat: 0, signalId: 'wind' });
});
