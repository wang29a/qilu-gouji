import cors from '@fastify/cors';
import {
  arenaDay, C2SMessageSchema,
  RULE_PRESETS,
  type RuleConfigOverrides,
  type S2CMessage,
} from '@gouji/shared';
import Fastify from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';
import { AuthService } from './auth.js';
import { createDb } from './db/schema.js';
import { RoomManager } from './room/RoomManager.js';
import { replacePlayerSocket, type SocketIdentity } from './wsSession.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

const db = createDb('./data/gouji.db');
const auth = new AuthService(db);

const playerSockets = new Map<string, WebSocket>();
const socketToPlayer = new Map<WebSocket, SocketIdentity>();

function sendWs(ws: WebSocket, msg: S2CMessage) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendToPlayer(playerId: string, msg: S2CMessage) {
  const ws = playerSockets.get(playerId);
  if (ws) sendWs(ws, msg);
}

function sendSaves(playerId: string) {
  const day = arenaDay();
  const records = { endless:db.arenaBest(playerId,'endless'), [day]:db.arenaBest(playerId,day) };
  sendToPlayer(playerId, { type: 'lobby:saves', day, records, lastArenas:db.lastArenas(playerId), saves: db.listSolo(playerId), cleared: db.journeyProgress(playerId) });
}

// Keep seat changes on the socket that explicitly opened this preview.
// Private room ids and positions never enter the public list.
const previewing = new WeakMap<WebSocket, string>();
function sendPreview(socket: WebSocket, roomId: string) {
  const preview = roomManager.preview(roomId);
  if (preview) previewing.set(socket, roomId);
  else previewing.delete(socket);
  sendWs(socket, { type: 'lobby:preview', roomId, preview });
}

function broadcastLobby(roomId: string, seatsOnly = false) {
  const rooms = seatsOnly ? null : roomManager.listRooms();
  for (const [playerId, socket] of playerSockets) {
    if (roomManager.getPlayerRoom(playerId)) {
      previewing.delete(socket);
      continue;
    }
    if (rooms) sendWs(socket, { type: 'lobby:rooms', rooms });
    if (previewing.get(socket) === roomId) sendPreview(socket, roomId);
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

app.get<{ Querystring: { matchId?: string; records?: string; offset?: string } }>('/api/replays', async (request, reply) => {
  reply.header('Cache-Control', 'private, no-store');
  const header = request.headers.authorization;
  const player = header?.startsWith('Bearer ') && db.findUserByToken(header.slice(7));
  if (!player) return reply.code(401).send({ error: '请重新登录' });
  const { matchId } = request.query;
  if (request.query.records === '1') return db.listRecords(player.id);
  if (matchId === undefined) {
    const offset = Math.max(0, Math.floor(Number(request.query.offset) || 0));
    return db.listReplays(player.id, 50, offset);
  }
  const replay = typeof matchId === 'string' && db.getReplay(player.id, matchId);
  if (!replay) return reply.code(404).send({ error: '未找到本局复盘' });
  return replay;
});

const wss = new WebSocketServer({ server: app.server, path: '/ws', maxPayload: 64 * 1024 });
const aliveSockets = new WeakSet<WebSocket>();

const heartbeatTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (!aliveSockets.has(client)) {
      client.terminate();
      continue;
    }
    aliveSockets.delete(client);
    if (client.readyState === client.OPEN) client.ping();
  }
}, 30_000);
heartbeatTimer.unref();

wss.on('connection', (ws) => {
  aliveSockets.add(ws);
  ws.on('pong', () => aliveSockets.add(ws));
  ws.on('message', (raw) => {
    aliveSockets.add(ws);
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
        replacePlayerSocket(
          playerSockets,
          socketToPlayer,
          ws,
          { playerId: session.playerId, nickname: session.nickname, avatar: session.avatar },
          sendWs
        );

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
          sendSaves(session.playerId);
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
        case 'lobby:resume':
          roomManager.resume(identity.playerId, identity.nickname, identity.avatar, msg.roomId);
          break;
        case 'lobby:delete_save':
          if (roomManager.getPlayerRoom(identity.playerId)) throw Error('请先返回大厅');
          db.deleteSolo(identity.playerId, msg.roomId);
          sendSaves(identity.playerId);
          break;
        case 'lobby:list_rooms':
          sendSaves(identity.playerId);
          sendWs(ws, { type: 'lobby:rooms', rooms: roomManager.listRooms() });
          break;

        case 'lobby:create_room': {
          if (roomManager.getPlayerRoom(identity.playerId)) throw Error('请先退出当前房间');
          const room = roomManager.createRoom(
            identity.playerId,
            identity.nickname,
            msg.name,
            msg.presetId,
            msg.customOverrides as RuleConfigOverrides | undefined,
            identity.avatar,
            msg.botLevel,
            msg.botTurnSeconds,
            msg.seriesMode,
            msg.solo, msg.privateRoom, msg.stage, msg.arena
          );
          sendWs(ws, { type: 'room:snapshot', room: room.getSnapshot() });
          break;
        }

        case 'lobby:preview':
          if (msg.roomId === null) previewing.delete(ws);
          else sendPreview(ws, msg.roomId);
          break;
        case 'room:answer_swap': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw Error('不在房间中');
          room.answerSwap(identity.playerId, msg.id, msg.accept);
          if (msg.accept) broadcastLobby(room.roomId, true);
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

        case 'room:save_exit':
        case 'room:leave': {
          if (msg.type === 'room:save_exit') roomManager.saveAndLeave(identity.playerId, msg.matchId);
          else roomManager.leaveRoom(identity.playerId);
          sendSaves(identity.playerId);
          sendWs(ws, { type: 'room:left' });
          break;
        }

        case 'room:swap_seat': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.swapSeat(identity.playerId, msg.targetSeat);
          broadcastLobby(room.roomId, true);
          break;
        }

        case 'room:release_bot': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw Error('不在房间中');
          room.releaseBot(identity.playerId, msg.targetSeat, msg.botId);
          broadcastLobby(room.roomId);
          break;
        }
        case 'room:fill_bots': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          if (room.hostId !== identity.playerId) throw Error('只有房主可以补位');
          room.fillBots();
          broadcastLobby(room.roomId);
          break;
        }

        case 'room:ready': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.setReady(identity.playerId, msg.ready);
          broadcastLobby(room.roomId);
          break;
        }

        case 'room:start_next_round': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.startNextRound(identity.playerId, msg.prize);
          break;
        }

        case 'game:action': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.handleAction(identity.playerId, msg.matchId, msg.expectedSeq, msg.action);
          break;
        }

        case 'game:watch': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw Error('不在房间中');
          room.setWatchSpeed(identity.playerId, msg.matchId, msg.speed);
          break;
        }

        case 'game:set_paused': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.setPaused(identity.playerId, msg.matchId, msg.paused, msg.peek);
          break;
        }

        case 'game:toggle_trustee': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.toggleTrustee(identity.playerId, msg.enabled);
          break;
        }

        case 'room:signal': {
          const room = roomManager.getPlayerRoom(identity.playerId);
          if (!room) throw new Error('不在房间中');
          room.handleSignal(identity.playerId, msg.signalId);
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
