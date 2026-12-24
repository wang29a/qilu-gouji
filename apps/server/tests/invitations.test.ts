import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RULE_PRESETS } from '@gouji/shared';
import { createDb } from '../src/db/schema.js';
import { RoomManager, RECONNECT_GRACE_MS } from '../src/room/RoomManager.js';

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
    botLevel:'master',botTurnSeconds:5,seriesMode:'best3',available:[2,3,4,5]});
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
  expect(room.getSnapshot().swap).toBeUndefined();
  expect(()=>room.swapSeat('a',1)).toThrow(/掉线/);
  vi.advanceTimersByTime(RECONNECT_GRACE_MS-1);
  expect(manager.preview(id)?.available).not.toContain(1);
  manager.joinRoom('b','牌友',id);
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
