import { isDeepStrictEqual } from 'node:util';
import {
  journeyStop, deckLabel, arenaDay, arenaKey, arenaNames, newArena, arenaLevel, type ArenaMode,
  deckSpec,
  getPresetById,
  mergeRuleConfig,
  type BotLevel,
  type BotTurnSeconds,
  type RoomSummary, type RoomPreview,
  type SeriesMode,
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
    private onRoomsChanged: (roomId: string) => void = () => {}
  ) {}

  public listRooms(): RoomSummary[] {
    return [...this.rooms.values()].filter(r => !r.privateRoom).map((r) => ({
      roomId: r.roomId,
      name: r.name,
      seriesMode: r.seriesMode,
      botLevel: r.botLevel,
      botTurnSeconds: r.botTurnSeconds,
      presetName: r.rules.name,
      deckMode: r.rules.deckMode,
      status: r.status,
      humanCount: r.getHumanCount(),
      occupiedCount: r.getOccupiedCount(),
    }));
  }

  preview(roomId: string): RoomPreview | null {
    const room = this.rooms.get(roomId);
    if (!room || room.status !== 'WAITING') return null;
    const { name, seriesMode, rules, botLevel, botTurnSeconds, privateRoom } = room;
    const available = room.seats.filter(s => !s.playerId).map(s => s.seat);
    // Show the host's side and occupied positions without publishing identities.
    const hostSeat = room.findPlayerSeat(room.hostId);
    const botSeats = room.seats.filter(s => s.isBot).map(s => s.seat);
    return { roomId, name, seriesMode, rules, botLevel, botTurnSeconds, available, privateRoom, hostSeat, botSeats };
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
    botTurnSeconds?: BotTurnSeconds,
    seriesMode?: SeriesMode,
    solo = false,
    privateRoom = false,
    stage?: number,
    mode?: ArenaMode
  ): GameRoom {
    const day=arenaDay();
    const arena=mode && newArena(mode,day,this.db.arenaBest(hostId,arenaKey(mode,day)));
    if (arena) {
      if (stage !== undefined) throw Error('守擂与江湖不能同时开启');
      name=arenaNames[arena.mode]+(mode==='daily'?' · '+day:'');
      presetId='shandong_biesan';
      botLevel=arenaLevel(1);
      customOverrides=undefined;
      solo=privateRoom=true;
      seriesMode='free';
    }
    if (stage !== undefined) {
      const stop = journeyStop(stage, this.db.journeyProgress(hostId));
      name = stop.place + ' · ' + stop.name;
      presetId = stop.rules.id;
      botLevel = stop.level;
      seriesMode = stop.series;
      customOverrides = undefined;
      solo = privateRoom = true;
    }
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
    let roomId: string;
    do {
      roomId = privateRoom ? 'p_' + randomUUID().replaceAll('-', '').slice(0, 16) : 'r_' + randomUUID().slice(0, 6);
    } while (this.rooms.has(roomId));
    const room = new GameRoom(roomId, name, hostId, rules, this.db, this.sendToPlayer, botLevel, botTurnSeconds, seriesMode, privateRoom, stage, arena);
    this.rooms.set(roomId, room);

    room.joinPlayer(hostId, hostNickname, 0, avatar);
    this.playerToRoom.set(hostId, roomId);
    if (solo) {
      room.fillBots();
      room.setReady(hostId, true);
    }
    this.onRoomsChanged(roomId);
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
    if (prev && prev.roomId !== roomId) throw Error('请先退出当前房间');

    room.joinPlayer(playerId, nickname, preferredSeat, avatar);
    this.cancelDisconnect(playerId);
    this.playerToRoom.set(playerId, roomId);
    this.onRoomsChanged(roomId);
    return room;
  }

  saveAndLeave(playerId: string, matchId: string) {
    const room = this.getPlayerRoom(playerId);
    if (!room) throw Error('不在房间中');
    room.saveForExit(playerId, matchId);
    this.detachSolo(playerId, room);
  }

  private detachSolo(playerId: string, room: GameRoom) {
    this.cancelDisconnect(playerId);
    this.playerToRoom.delete(playerId);
    this.rooms.delete(room.roomId);
    // Keep the replay private while the round is resumable.
    room.dispose();
    this.onRoomsChanged(room.roomId);
  }

  resume(playerId: string, name: string, avatar: number, roomId: string) {
    if (this.getPlayerRoom(playerId) || this.rooms.has(roomId)) throw Error('已有进行中的牌局');
    const raw = this.db.loadSolo(playerId, roomId);
    if (!raw) throw Error('未找到存档');
    const room = GameRoom.restore(raw, playerId, name, avatar, this.db, this.sendToPlayer);
    this.rooms.set(roomId, room);
    this.playerToRoom.set(playerId, roomId);
    this.onRoomsChanged(roomId);
    return room;
  }

  public leaveRoom(playerId: string): void {
    this.cancelDisconnect(playerId);
    const room = this.getPlayerRoom(playerId);
    if (!room) return;
    this.playerToRoom.delete(playerId);
    if (room.canSave) this.db.deleteSolo(playerId, room.roomId);
    room.leavePlayer(playerId);
    if (room.getHumanCount() === 0) {
      room.dispose();
      this.rooms.delete(room.roomId);
    }
    this.onRoomsChanged(room.roomId);
  }

  private cancelDisconnect(playerId: string): void {
    clearTimeout(this.disconnectTimers.get(playerId));
    this.disconnectTimers.delete(playerId);
  }

  public handleDisconnect(playerId: string): void {
    const room = this.getPlayerRoom(playerId);
    if (!room) return;
    this.cancelDisconnect(playerId);
    const grace = room.paused ? PAUSED_RECONNECT_GRACE_MS : RECONNECT_GRACE_MS;
    room.markDisconnected(playerId, Date.now() + grace);
    this.disconnectTimers.set(playerId, setTimeout(() => {
      this.disconnectTimers.delete(playerId);
      const seat = room.findPlayerSeat(playerId);
      if (this.getPlayerRoom(playerId) === room && seat !== null && !room.seats[seat].connected) {
        if (room.canSave) this.detachSolo(playerId, room);
        else this.leaveRoom(playerId);
      }
    }, grace));
  }
}
