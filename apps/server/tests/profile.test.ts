import { AVATAR_COUNT, C2SMessageSchema, RULE_PRESETS } from '@gouji/shared';
import { expect, it } from 'vitest';
import { AuthService } from '../src/auth.js';
import { createDb } from '../src/db/schema.js';
import { RoomManager } from '../src/room/RoomManager.js';

it('persists a renamed guest and the selected portrait across fresh sessions', () => {
  const db = createDb(':memory:');
  const auth = new AuthService(db);
  const { token, playerId } = auth.authenticateGuest('旧名');
  auth.authenticateGuest('新名', token, 10);
  expect(new AuthService(db).authenticateGuest('新名', token)).toEqual({
    token, playerId, nickname: '新名', avatar: 10,
  });
  expect(auth.authenticateGuest('新名', token, 0).avatar).toBe(0);
});

it('checks avatar IDs and accepts a returning guest without an avatar', () => {
  const auth = { type: 'auth:guest', nickname: '牌友' };
  expect(C2SMessageSchema.safeParse(auth).success).toBe(true);
  for (const avatar of [-1, 0.5, AVATAR_COUNT, '5']) {
    expect(C2SMessageSchema.safeParse({ ...auth, avatar }).success).toBe(false);
  }
});

it('keeps avatars on players across seat swaps and bot fills', () => {
  const rooms = new RoomManager(createDb(':memory:'), () => {});
  const room = rooms.createRoom('a', '青岛', '房间', RULE_PRESETS[0]!.id, undefined, 11);
  rooms.joinRoom('b', '泰山', room.roomId, 2, 3);
  room.swapSeat('a', 4);
  room.fillBots();
  const { seats } = room.getSnapshot();
  expect(seats[4]).toMatchObject({ playerId: 'a', avatar: 11 });
  expect(seats[2]).toMatchObject({ playerId: 'b', avatar: 3 });
  expect(new Set(seats.map(s => s.avatar)).size).toBe(6);
  room.dispose();
});
