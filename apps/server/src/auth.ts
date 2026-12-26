import { randomUUID } from 'node:crypto';
import type { AppDb } from './db/schema.js';

export interface PlayerSession {
  playerId: string;
  nickname: string;
  avatar: number;
  token: string;
}

export class AuthService {
  private tokenToSession = new Map<string, PlayerSession>();

  constructor(private db: AppDb, private maxCacheSize = 2000) {}

  private cacheSession(token: string, session: PlayerSession): void {
    this.tokenToSession.delete(token);
    this.tokenToSession.set(token, session);
    while (this.tokenToSession.size > this.maxCacheSize) {
      const oldest = this.tokenToSession.keys().next().value;
      if (oldest === undefined) break;
      this.tokenToSession.delete(oldest);
    }
  }

  authenticateGuest(nickname: string, existingToken?: string, avatar?: number): PlayerSession {
    const cleanNick = nickname.trim();
    if (existingToken) {
      let session = this.tokenToSession.get(existingToken);
      if (session) {
        this.cacheSession(existingToken, session);
      } else {
        const row = this.db.findUserByToken(existingToken);
        if (row) {
          session = { playerId: row.id, nickname: row.nickname, avatar: row.avatar, token: row.token };
          this.cacheSession(existingToken, session);
        }
      }
      if (session) {
        const nextName = cleanNick || session.nickname;
        const nextAvatar = avatar ?? session.avatar;
        if (nextName !== session.nickname || nextAvatar !== session.avatar) {
          this.db.updateProfile(session.playerId, nextName, nextAvatar);
          session.nickname = nextName;
          session.avatar = nextAvatar;
        }
        return session;
      }
    }

    const playerId = `u_${randomUUID().slice(0, 12)}`;
    const session = {
      playerId,
      nickname: cleanNick || `牌友${playerId.slice(-4)}`,
      avatar: avatar ?? 0,
      token: randomUUID(),
    };
    this.db.insertUser({
      id: playerId, nickname: session.nickname, avatar: session.avatar,
      token: session.token, createdAt: Date.now(),
    });
    this.cacheSession(session.token, session);
    return session;
  }
}
