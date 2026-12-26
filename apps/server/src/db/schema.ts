import { PERSONAL_RECORD_VERSION, personalRecord, type PersonalRecord } from '@gouji/shared';
import type { SoloSummary, ReplayEntry, ReplayGame, ReplayView, SeatIndex } from '@gouji/shared';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface UserRow {
  id: string;
  nickname: string;
  avatar: number;
  token: string;
  createdAt: number;
}

export interface MatchRow {
  id: string;
  roomId: string;
  roundNumber: number;
  presetId: string;
  winningTeam: number;
  settlementJson: string;
  createdAt: number;
}

export interface MatchEventRow {
  matchId: string;
  seq: number;
  seat: number;
  actionJson: string;
  eventsJson: string;
  createdAt: number;
}

export class AppDb {
  private db: DatabaseSync;

  constructor(dbPath = './data/gouji.db') {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        nickname TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS solo_saves (
        player_id TEXT NOT NULL, room_id TEXT NOT NULL, updated INTEGER NOT NULL,
        summary TEXT NOT NULL, checkpoint TEXT NOT NULL, PRIMARY KEY (player_id, room_id)
      );
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        round_number INTEGER NOT NULL,
        preset_id TEXT NOT NULL,
        winning_team INTEGER NOT NULL,
        settlement_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS replays (
        match_id TEXT PRIMARY KEY, summary TEXT NOT NULL, game TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS replay_players (
        player_id TEXT NOT NULL, match_id TEXT NOT NULL, seat INTEGER NOT NULL,
        created_at INTEGER NOT NULL, PRIMARY KEY (player_id, match_id)
      );
      CREATE INDEX IF NOT EXISTS replay_recent ON replay_players(player_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS match_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        seat INTEGER NOT NULL,
        action_json TEXT NOT NULL,
        events_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    if (!this.db.prepare("PRAGMA table_info(replay_players)").all().some(c => c.name === 'record')) {
      this.db.exec('ALTER TABLE replay_players ADD COLUMN record TEXT');
    }
    if (!this.db.prepare("PRAGMA table_info(users)").all().some(column => column.name === 'avatar')) {
      this.db.exec('ALTER TABLE users ADD COLUMN avatar INTEGER NOT NULL DEFAULT 0');
    }
  }

  findUserByToken(token: string): UserRow | undefined {
    const row = this.db
      .prepare('SELECT id, nickname, avatar, token, created_at as createdAt FROM users WHERE token = ?')
      .get(token) as UserRow | undefined;
    return row;
  }

  insertUser(user: UserRow): void {
    this.db
      .prepare('INSERT INTO users (id, nickname, avatar, token, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(user.id, user.nickname, user.avatar, user.token, user.createdAt);
  }

  updateProfile(id: string, nickname: string, avatar: number): void {
    this.db.prepare('UPDATE users SET nickname = ?, avatar = ? WHERE id = ?').run(nickname, avatar, id);
  }

  insertMatch(m: MatchRow): void {
    this.db
      .prepare(
        'INSERT INTO matches (id, room_id, round_number, preset_id, winning_team, settlement_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(m.id, m.roomId, m.roundNumber, m.presetId, m.winningTeam, m.settlementJson, m.createdAt);
  }

  insertMatchEvent(ev: MatchEventRow): void {
    this.db
      .prepare(
        'INSERT INTO match_events (match_id, seq, seat, action_json, events_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(ev.matchId, ev.seq, ev.seat, ev.actionJson, ev.eventsJson, ev.createdAt);
  }

  saveSolo(playerId: string, summary: SoloSummary, checkpoint: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO solo_saves VALUES (?, ?, ?, ?, ?)')
      .run(playerId, summary.roomId, summary.savedAt, JSON.stringify(summary), JSON.stringify(checkpoint));
  }

  listSolo(playerId: string): SoloSummary[] {
    return this.db.prepare('SELECT summary FROM solo_saves WHERE player_id = ? ORDER BY updated DESC')
      .all(playerId).map(row => JSON.parse(String(row.summary)));
  }

  loadSolo(playerId: string, roomId: string): string | undefined {
    const row = this.db.prepare('SELECT checkpoint FROM solo_saves WHERE player_id = ? AND room_id = ?')
      .get(playerId, roomId);
    return row && String(row.checkpoint);
  }

  deleteSolo(playerId: string, roomId: string) {
    this.db.prepare('DELETE FROM solo_saves WHERE player_id = ? AND room_id = ?').run(playerId, roomId);
  }

  saveReplay(game: ReplayGame, owners: { id: string; seat: SeatIndex }[]): void {
    const { matchId, createdAt } = game.summary;
    this.db.exec('BEGIN');
    try {
      this.db.prepare('INSERT INTO replays VALUES (?, ?, ?)')
        .run(matchId, JSON.stringify(game.summary), JSON.stringify(game));
      const insert = this.db.prepare('INSERT INTO replay_players (player_id, match_id, seat, created_at, record) VALUES (?, ?, ?, ?, ?)');
      for (const p of owners) insert.run(p.id, matchId, p.seat, createdAt, JSON.stringify(personalRecord(game, p.seat)));
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  listRecords(playerId: string): PersonalRecord[] {
    // Older rows lack a summary. Derive it once, without returning the hands.
    const rows = this.db.prepare('SELECT match_id, record FROM replay_players WHERE player_id = ? ORDER BY created_at DESC, rowid DESC').all(playerId);
    const cache = this.db.prepare('UPDATE replay_players SET record = ? WHERE player_id = ? AND match_id = ?');
    return rows.flatMap(row => {
      let record: PersonalRecord | null = row.record == null ? null : JSON.parse(String(row.record));
      // JSON null is a cached unfinished replay. Only rebuild missing or outdated summaries.
      if (row.record == null || (record && record.v !== PERSONAL_RECORD_VERSION)) {
        const game = this.getReplay(playerId, String(row.match_id));
        record = game ? personalRecord(game, game.viewer) : null;
        cache.run(JSON.stringify(record), playerId, String(row.match_id));
      }
      return record ? [record] : [];
    });
  }

  listReplays(playerId: string, limit = 50, offset = 0): ReplayEntry[] {
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const safeOffset = Math.max(0, Math.floor(offset));
    return this.db.prepare(`SELECT summary, seat FROM replay_players JOIN replays USING(match_id)
      WHERE player_id = ? ORDER BY created_at DESC, replay_players.rowid DESC LIMIT ? OFFSET ?`)
      .all(playerId, safeLimit, safeOffset)
      .map(row => ({ ...JSON.parse(String(row.summary)), viewer: row.seat }));
  }

  getReplay(playerId: string, matchId: string): ReplayView | undefined {
    const row = this.db.prepare(`SELECT game, seat FROM replay_players JOIN replays USING(match_id)
      WHERE player_id = ? AND match_id = ?`).get(playerId, matchId);
    return row && { ...JSON.parse(String(row.game)), viewer: row.seat };
  }

  getRecentMatches(limit = 20): MatchRow[] {
    return this.db
      .prepare(
        `SELECT id, room_id as roomId, round_number as roundNumber, preset_id as presetId, winning_team as winningTeam, settlement_json as settlementJson, created_at as createdAt FROM matches WHERE room_id NOT GLOB 'p_*' ORDER BY created_at DESC LIMIT ?`
      )
      .all(limit) as unknown as MatchRow[];
  }
}

export function createDb(dbPath = './data/gouji.db'): AppDb {
  return new AppDb(dbPath);
}
