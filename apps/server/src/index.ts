import cors from '@fastify/cors';
import {
  C2SMessageSchema,
  RULE_PRESETS,
  type RuleConfigOverrides,
  type S2CMessage,
} from '@gouji/shared';
import Fastify from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';
import { AuthService } from './auth.js';
import { createDb } from './db/schema.js';
import { RoomManager } from './room/RoomManager.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

const db = createDb('./data/gouji.db');
const auth = new AuthService(db);

const playerSockets = new Map<string, WebSocket>();
const socketToPlayer = new Map<WebSocket, { playerId: string; nickname: string; avatar: number }>();

function sendWs(ws: WebSocket, msg: S2CMessage) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendToPlayer(playerId: string, msg: S2CMessage) {
  const ws = playerSockets.get(playerId);
  if (ws) sendWs(ws, msg);
}

function broadcastLobby() {
  const rooms = roomManager.listRooms();
  for (const [playerId, socket] of playerSockets) {
    if (!roomManager.getPlayerRoom(playerId)) sendWs(socket, { type: 'lobby:rooms', rooms });
  }
}

const roomManager = new RoomManager(db, sendToPlayer, broadcastLobby);

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

app.get('/health', async () => ({ ok: true, rooms: roomManager.listRooms().length }));
app.get('/api/presets', async () => ({ presets: RULE_PRESETS }));
app.get('/api/matches', async () => {
  const recent = db.getRecentMatches(20);
  return { matches: recent };
});

app.get<{ Querystring: { matchId?: string } }>('/api/replays', async (request, reply) => {
  reply.header('Cache-Control', 'private, no-store');
  const header = request.headers.authorization;
  const player = header?.startsWith('Bearer ') && db.findUserByToken(header.slice(7));
  if (!player) return reply.code(401).send({ error: '请重新登录' });
  const { matchId } = request.query;
  if (matchId === undefined) return db.listReplays(player.id);
  const replay = typeof matchId === 'string' && db.getReplay(player.id, matchId);
  if (!replay) return reply.code(404).send({ error: '未找到本局复盘' });
  return replay;
});

const wss = new WebSocketServer({ server: app.server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.toString());
    } catch {
      sendWs(ws, { type: 'error', code: 'BAD_JSON', message: '无效 JSON' });
      return;
    }

    const res = C2SMessageSchema.safeParse(parsedJson);
    if (!res.success) {
      sendWs(ws, { type: 'error', code: 'INVALID_MSG', message: res.error.message });
      return;
    }

    const msg = res.data;

    try {
      if (msg.type === 'ping') {
        sendWs(ws, { type: 'pong', ts: msg.ts });
        return;
      }

      if (msg.type === 'auth:guest') {
        const session = auth.authenticateGuest(msg.nickname, msg.token, msg.avatar);
        const editing = socketToPlayer.get(ws)?.playerId === session.playerId;
        playerSockets.set(session.playerId, ws);
        socketToPlayer.set(ws, { playerId: session.playerId, nickname: session.nickname, avatar: session.avatar });

        const activeRoom = roomManager.getPlayerRoom(session.playerId);
        sendWs(ws, {
          type: 'auth:ok',
          playerId: session.playerId,
          nickname: session.nickname,
          avatar: session.avatar,
          token: session.token,
          activeRoomId: activeRoom?.roomId ?? null,
        });

        if (activeRoom && !editing) {
          roomManager.joinRoom(session.playerId, session.nickname, activeRoom.roomId, undefined, session.avatar);
        } else {
          sendWs(ws, { type: 'lobby:rooms', rooms: roomManager.listRooms() });
        }
        return;
      }

      const identity = socketToPlayer.get(ws);
      if (!identity || playerSockets.get(identity.playerId) !== ws) {
        sendWs(ws, { type: 'error', code: 'UNAUTHENTICATED', message: '请先登录' });
        return;
      }

      switch (msg.type) {
        case 'lobby:list_rooms':
          sendWs(ws, { type: 'lobby:rooms', rooms: roomManager.listRooms() });
          break;

        case 'lobby:create_room': {
          const room = roomManager.createRoom(
            identity.playerId,
            identity.nickname,
            msg.name,
            msg.presetId,
            msg.customOverrides as RuleConfigOverrides | undefined,
            identity.avatar,
            msg.botLevel,
            msg.botTurnSeconds
          );
          sendWs(ws, { type: 'room:snapshot', room: room.getSnapshot() });
          break;
        }

        case 'lobby:join_room': {
          const room = roomManager.joinRoom(
            identity.playerId,
            identity.nickname,
            msg.roomId,
            msg.preferredSeat,
            identity.avatar
          );
          sendWs(ws, { type: 'room:snapshot', room: room.getSnapshot() });
          break;
        }

        case 'room:leave': {
          roomManager.leaveRoom(identity.playerId);
          sendWs(ws, { type: 'room:left' });
          break;
        }

        case 'room:swap_seat': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.swapSeat(identity.playerId, msg.targetSeat);
          break;
        }

        case 'room:fill_bots': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.fillBots();
          broadcastLobby();
          break;
        }

        case 'room:ready': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.setReady(identity.playerId, msg.ready);
          broadcastLobby();
          break;
        }

        case 'room:start_next_round': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.startNextRound();
          break;
        }

        case 'game:action': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.handleAction(identity.playerId, msg.matchId, msg.expectedSeq, msg.action);
          break;
        }

        case 'game:set_paused': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.setPaused(identity.playerId, msg.matchId, msg.paused);
          break;
        }

        case 'game:toggle_trustee': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.toggleTrustee(identity.playerId, msg.enabled);
          break;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '操作失败';
      sendWs(ws, { type: 'error', code: 'ACTION_ERROR', message });
    }
  });

  ws.on('close', () => {
    const identity = socketToPlayer.get(ws);
    if (identity) {
      socketToPlayer.delete(ws);
      if (playerSockets.get(identity.playerId) === ws) {
        playerSockets.delete(identity.playerId);
        roomManager.handleDisconnect(identity.playerId);
      }
    }
  });
});

await app.listen({ port: PORT, host: HOST });
console.log(`Gouji authoritative server listening on http://${HOST}:${PORT}`);
