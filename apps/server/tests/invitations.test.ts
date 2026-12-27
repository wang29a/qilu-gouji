import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RULE_PRESETS } from '@gouji/shared';
import { createDb } from '../src/db/schema.js';
import { RoomManager, RECONNECT_GRACE_MS } from '../src/room/RoomManager.js';
import { SWAP_TIMEOUT_MS } from '../src/room/GameRoom.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

function setup() {
  const db = createDb(':memory:');
  const manager = new RoomManager(db, () => {});
  const room = manager.createRoom('a','房主','周末',RULE_PRESETS[0]!.id,undefined,0,'master',5,'best3',false,true);
  const id = room.roomId;
  manager.joinRoom('b','牌友',id,1);
  return {manager,db,room,id};
}

it('私人桌不进大厅和战报，预览只含玩法和座位，不允许顶替别人', () => {
  const {manager,db,room,id}=setup();
  const pub=manager.createRoom('c','游客','公开',RULE_PRESETS[0]!.id);
  expect(manager.listRooms().map(r=>r.roomId)).toEqual([pub.roomId]);
  expect(id).toMatch(/^p_[0-9a-f]{16}$/);
  expect(manager.preview(id)).toEqual({roomId:id,privateRoom:true,name:'周末',rules:room.rules,
    botLevel:'master',botTurnSeconds:5,seriesMode:'best3',available:[2,3,4,5],hostSeat:0,botSeats:[]});
  expect(()=>manager.joinRoom('c','游客',id,3)).toThrow(/先退出/);
  expect(()=>manager.joinRoom('d','游客',id,1)).toThrow(/占用/);
  expect(manager.getPlayerRoom('d')).toBeNull();
  for (const roomId of [id,pub.roomId]) db.insertMatch({roomId,id:roomId,roundNumber:1,presetId:'x',
    winningTeam:1,settlementJson:'{}',createdAt:1});
  expect(db.getRecentMatches().map(m=>m.roomId)).toEqual([pub.roomId]);
});

it('真人双方同意换座并重新准备，拒绝、撤回和旧申请都不能偷换', () => {
  const {manager,room,id}=setup();
  manager.joinRoom('c','旁观',id,2);
  room.setReady('b',true);
  room.swapSeat('a',1);
  const first=room.getSnapshot().swap!.id;
  expect(()=>room.answerSwap('c',first,true)).toThrow();
  expect(()=>room.answerSwap('a',first,true)).toThrow();
  expect(()=>room.setReady('a',true)).toThrow();
  room.answerSwap('b',first,false);
  expect(room.findPlayerSeat('a')).toBe(0);
  room.swapSeat('a',1);
  const second=room.getSnapshot().swap!.id;
  expect(()=>room.answerSwap('b',first,true)).toThrow();
  room.answerSwap('a',second,false);
  room.swapSeat('a',1);
  room.answerSwap('b',room.getSnapshot().swap!.id,true);
  expect(room.seats[0]).toMatchObject({team:0,playerId:'b',ready:false});
  expect(room.seats[1]).toMatchObject({team:1,playerId:'a',ready:false});
});

it('掉线撤销换座，超时才释放，重连后可开局且拒绝外人', () => {
  const {manager,room,id}=setup();
  room.swapSeat('a',1);
  manager.handleDisconnect('b');
  const snapshot = room.getSnapshot();
  expect(snapshot.seats[1].reservedUntilMs).toBe(snapshot.serverTimeMs! + RECONNECT_GRACE_MS);
  expect(room.getSnapshot().swap).toBeUndefined();
  expect(()=>room.swapSeat('a',1)).toThrow(/掉线/);
  vi.advanceTimersByTime(RECONNECT_GRACE_MS-1);
  expect(manager.preview(id)?.available).not.toContain(1);
  manager.joinRoom('b','牌友',id);
  expect(room.getSnapshot().seats[1].reservedUntilMs).toBeUndefined();
  vi.advanceTimersByTime(2);
  expect(room.findPlayerSeat('b')).toBe(1);
  manager.joinRoom('c','临时',id,2);
  manager.handleDisconnect('c');
  vi.advanceTimersByTime(RECONNECT_GRACE_MS);
  expect(manager.preview(id)?.available).toContain(2);
  room.fillBots();
  room.setReady('a',true);
  room.setReady('b',true);
  expect(manager.preview(id)).toBeNull();
  expect(()=>manager.joinRoom('c','临时',id)).toThrow(/开始/);
  manager.handleDisconnect('b');
  manager.joinRoom('b','牌友',id);
  expect(room.seats[1]).toMatchObject({playerId:'b',connected:true});
});

it('超时、撤回和掉线都结束换座，旧计时器不能清掉下一次申请', () => {
  const { room, manager, id } = setup();
  room.swapSeat('a', 1);
  const first = room.getSnapshot().swap!;
  expect(first.expiresAtMs).toBe(Date.now() + SWAP_TIMEOUT_MS);
  expect(() => room.swapSeat('b', 4)).toThrow(/处理换座/);
  vi.advanceTimersByTime(5_000);
  room.answerSwap('a', first.id, false);
  room.swapSeat('b', 0);
  const second = room.getSnapshot().swap!;
  vi.advanceTimersByTime(SWAP_TIMEOUT_MS - 1);
  expect(room.getSnapshot().swap).toEqual(second);
  vi.advanceTimersByTime(1);
  expect(room.getSnapshot().swap).toBeUndefined();
  expect(() => room.answerSwap('a', second.id, true)).toThrow(/失效/);
  expect(room.findPlayerSeat('a')).toBe(0);
  room.swapSeat('a', 2);
  expect(manager.preview(id)?.hostSeat).toBe(2);
  room.swapSeat('a', 1);
  manager.handleDisconnect('a');
  expect(room.getSnapshot().swap).toBeUndefined();
});

it('只有房主在候场能腾出指定 AI，迟到的操作不挤掉真人，不重置其他人的准备', () => {
  const { room, manager, id } = setup();
  room.fillBots();
  room.setReady('b', true);
  const botId = room.seats[2].playerId!;
  expect(manager.preview(id)?.botSeats).toEqual([2,3,4,5]);
  expect(() => room.releaseBot('b', 2, botId)).toThrow(/房主/);
  expect(() => room.releaseBot('a', 1, 'b')).toThrow(/变动/);
  expect(() => room.releaseBot('a', 2, 'stale')).toThrow(/变动/);
  room.releaseBot('a', 2, botId);
  expect(manager.preview(id)?.available).toEqual([2]);
  expect(room.seats[2]).toMatchObject({ playerId: null, isBot: false, connected: false, ready: false });
  expect(room.seats[1].ready).toBe(true);
  manager.joinRoom('c', '牌友丙', id, 2);
  expect(() => room.releaseBot('a', 2, botId)).toThrow(/变动/);
  expect(() => manager.joinRoom('d', '牌友丁', id, 2)).toThrow(/占用/);
  expect(room.seats[2]).toMatchObject({ playerId: 'c', team: 0, ready: false });
  room.setReady('a', true);
  expect(room.status).toBe('WAITING');
  room.setReady('c', true);
  expect(room.status).toBe('PLAYING');
  expect(() => room.releaseBot('a', 3, room.seats[3].playerId!)).toThrow(/已开始/);
});

it('私人单人开局与读档都保持不可见', () => {
  const db = createDb(':memory:');
  const manager = new RoomManager(db, () => {});
  const room = manager.createRoom('a','房主','单人',RULE_PRESETS[0]!.id,undefined,0,'regular',5,'best3',true,true);
  expect(manager.listRooms()).toEqual([]);
  expect(manager.preview(room.roomId)).toBeNull();
  manager.handleDisconnect('a');
  vi.advanceTimersByTime(RECONNECT_GRACE_MS);
  expect(manager.getPlayerRoom('a')).toBeNull();
  manager.resume('a','房主',0,room.roomId);
  expect(manager.getPlayerRoom('a')?.privateRoom).toBe(true);
  expect(manager.listRooms()).toEqual([]);
});
