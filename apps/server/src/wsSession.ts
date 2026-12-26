import type { S2CMessage } from '@gouji/shared';

export interface SocketIdentity {
  playerId: string;
  nickname: string;
  avatar: number;
}

export interface SessionSocket {
  readyState: number;
  OPEN: number;
  send(data: string): void;
  close(code?: number, data?: string): void;
}

export const SESSION_REPLACED_CODE = 4001;

export function replacePlayerSocket<T extends SessionSocket>(
  playerSockets: Map<string, T>,
  socketToPlayer: Map<T, SocketIdentity>,
  ws: T,
  identity: SocketIdentity,
  sendWs: (socket: T, msg: S2CMessage) => void
): boolean {
  const prevWs = playerSockets.get(identity.playerId);
  let replaced = false;
  if (prevWs && prevWs !== ws) {
    replaced = true;
    // Unbind before closing so prevWs's close handler never triggers handleDisconnect.
    socketToPlayer.delete(prevWs);
    sendWs(prevWs, {
      type: 'error',
      code: 'SESSION_REPLACED',
      message: '账号已在其他窗口打开，本页连接已停用',
    });
    prevWs.close(SESSION_REPLACED_CODE, 'SESSION_REPLACED');
  }
  playerSockets.set(identity.playerId, ws);
  socketToPlayer.set(ws, identity);
  return replaced;
}
