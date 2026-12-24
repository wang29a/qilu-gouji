import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RULE_PRESETS, type PlayerTableView } from '@gouji/shared';
import { createDb } from '../src/db/schema.js';
import { RoomManager } from '../src/room/RoomManager.js';

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(0); });
afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); });

function setup(two = false) {
  const db = createDb(':memory:');
  const views: PlayerTableView[] = [];
  const manager = new RoomManager(db, (id, msg) => {
    if (id === 'h' && msg.type === 'game:view_sync') views.push(msg.view);
  });
  const room = manager.createRoom('h', '房主', '牌桌', RULE_PRESETS[0].id);
  if (two) manager.joinRoom('g', '牌友', room.roomId);
  room.fillBots();
  if (two) room.setReady('g', true);
  room.setReady('h', true);
  return { manager, room, db, views };
}

it('keeps hands private until all humans have left an unfinished game', () => {
  const { manager, room, db, views } = setup(true);
  const id = views[0].matchId;
  room.toggleTrustee('h', true);
  vi.advanceTimersToNextTimer();
  expect(db.getReplay('h', id)).toBeUndefined();
  manager.leaveRoom('h');
  expect(db.listReplays('h')).toEqual([]);
  manager.leaveRoom('g');
  expect(db.getReplay('h', id)?.viewer).toBe(0);
  expect(db.getReplay('g', id)?.viewer).toBe(1);
  expect(db.getReplay('g', id)?.settlement).toBeNull();
  expect(db.getReplay('g', id)?.players[0].nickname).toBe('房主');
  expect(db.getReplay('other', id)).toBeUndefined();
  expect(db.listReplays('other')).toEqual([]);
});

it('reconstructs the real hands at every step, including the next round after tribute', () => {
  const { room, db, views } = setup();
  for (let round = 1; round <= 2; round++) {
    if (round === 2) { views.length = 0; room.startNextRound(); }
    room.toggleTrustee('h', true);
    vi.runAllTimers();
    const end = views.at(-1)!;
    const game = db.getReplay('h', end.matchId)!;
    expect(game.settlement).toEqual(end.settlement);
    expect(game.tributes).toEqual(end.tributeRecords);
    expect(game.players[0].hand).toEqual(views.find(v => v.phase === 'PLAYING')!.myHand);
    const hands = game.players.map(p => new Set(p.hand.map(c => c.id)));
    for (const step of game.steps) {
      for (const card of step.cards) expect(hands[step.seat].delete(card.id)).toBe(true);
    }
    expect(hands.map(h => h.size)).toEqual(end.seats.map(s => s.handCount));
    expect(JSON.stringify(game)).not.toContain('playerId');
    expect(db.listReplays('h')).toHaveLength(round);
  }
});
