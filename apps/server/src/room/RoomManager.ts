import { isDeepStrictEqual } from 'node:util';
import {
  deckLabel,
  deckSpec,
  getPresetById,
  mergeRuleConfig,
  type BotLevel,
  type BotTurnSeconds,
  type RoomSummary,
  type RuleConfigOverrides,
  type SeatIndex,
} from '@gouji/shared';
import { randomUUID } from 'node:crypto';
import type { AppDb } from '../db/schema.js';
import { GameRoom, type SendToPlayerFn } from './GameRoom.js';

export const RECONNECT_GRACE_MS = 60_000;
export const PAUSED_RECONNECT_GRACE_MS = 30 * 60_000;

export class RoomManager {
  private disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private rooms = new Map<string, GameRoom>();
  private playerToRoom = new Map<string, string>();

  constructor(
    private db: AppDb,
    private sendToPlayer: SendToPlayerFn,
    private onRoomsChanged: () => void = () => {}
  ) {}

  public listRooms(): RoomSummary[] {
    return [...this.rooms.values()].map((r) => ({
      roomId: r.roomId,
      name: r.name,
      botLevel: r.botLevel,
      botTurnSeconds: r.botTurnSeconds,
      presetName: r.rules.name,
      deckMode: r.rules.deckMode,
      status: r.status,
      humanCount: r.getHumanCount(),
      occupiedCount: r.getOccupiedCount(),
    }));
  }

  public getPlayerRoom(playerId: string): GameRoom | null {
    const roomId = this.playerToRoom.get(playerId);
    if (!roomId) return null;
    return this.rooms.get(roomId) ?? null;
  }

  public createRoom(
    hostId: string,
    hostNickname: string,
    name: string,
    presetId: string,
    customOverrides?: RuleConfigOverrides,
    avatar = 0,
    botLevel?: BotLevel,
    botTurnSeconds?: BotTurnSeconds
  ): GameRoom {
    const existing = this.getPlayerRoom(hostId);
    if (existing) {
      this.leaveRoom(hostId);
    }

    const basePreset = getPresetById(presetId);
    const rules = mergeRuleConfig(basePreset, customOverrides);
    if (!isDeepStrictEqual(rules, basePreset)) {
      const { threes, fours } = deckSpec(rules);
      const three = threes === 6 ? '单3' : threes ? '全3' : '去3';
      const four = fours === 6 ? '单4' : fours ? '全4' : '去4';
      rules.name = `${basePreset.name.split('·')[0]}·${rules.deckCount}副${three}${four}`;
      rules.description = deckLabel(rules);
    }
    const roomId = `r_${randomUUID().slice(0, 6)}`;
    const room = new GameRoom(roomId, name, hostId, rules, this.db, this.sendToPlayer, botLevel, botTurnSeconds);
    this.rooms.set(roomId, room);

    room.joinPlayer(hostId, hostNickname, 0, avatar);
    this.playerToRoom.set(hostId, roomId);
    this.onRoomsChanged();
    return room;
  }

  public joinRoom(
    playerId: string,
    nickname: string,
    roomId: string,
    preferredSeat?: SeatIndex,
    avatar = 0
  ): GameRoom {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('房间不存在');

    const prev = this.getPlayerRoom(playerId);
    if (prev && prev.roomId !== roomId) {
      this.leaveRoom(playerId);
    }

    room.joinPlayer(playerId, nickname, preferredSeat, avatar);
    this.cancelDisconnect(playerId);
    this.playerToRoom.set(playerId, roomId);
    this.onRoomsChanged();
    return room;
  }

  public leaveRoom(playerId: string): void {
    this.cancelDisconnect(playerId);
    const room = this.getPlayerRoom(playerId);
    if (!room) return;
    this.playerToRoom.delete(playerId);
    room.leavePlayer(playerId);
    if (room.getHumanCount() === 0) {
      room.dispose();
      this.rooms.delete(room.roomId);
    }
    this.onRoomsChanged();
  }

  private cancelDisconnect(playerId: string): void {
    clearTimeout(this.disconnectTimers.get(playerId));
    this.disconnectTimers.delete(playerId);
  }

  public handleDisconnect(playerId: string): void {
    const room = this.getPlayerRoom(playerId);
    if (!room) return;
    this.cancelDisconnect(playerId);
    room.markDisconnected(playerId);
    this.disconnectTimers.set(playerId, setTimeout(() => {
      this.disconnectTimers.delete(playerId);
      const seat = room.findPlayerSeat(playerId);
      if (this.getPlayerRoom(playerId) === room && seat !== null && !room.seats[seat].connected) {
        this.leaveRoom(playerId);
      }
    }, room.paused ? PAUSED_RECONNECT_GRACE_MS : RECONNECT_GRACE_MS));
  }
}
