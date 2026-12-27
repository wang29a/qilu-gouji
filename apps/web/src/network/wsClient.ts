import type { C2SMessage, S2CMessage } from '@gouji/shared';

type MessageHandler = (msg: S2CMessage) => void;
type StatusHandler = (connected: boolean) => void;

export class WsClient {
  private ws: WebSocket | null = null;
  private url: string;
  private onMessage: MessageHandler;
  private onStatus: StatusHandler;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private actionTimer: ReturnType<typeof setTimeout> | null = null;
  private awaitingAction?: { matchId: string; seq: number };
  private awaitingPong = false;
  private closedManually = false;
  private handleOnline = () => {
    if (this.closedManually) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.connect();
    }
  };

  constructor(onMessage: MessageHandler, onStatus: StatusHandler) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url = `${proto}//${window.location.host}/ws`;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
  }

  connect() {
    this.closedManually = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.addEventListener('online', this.handleOnline);
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const socket = this.ws = new WebSocket(this.url);
    socket.onopen = () => {
      if (socket !== this.ws || this.closedManually) return;
      this.awaitingPong = false;
      this.onStatus(true);
      this.startPing();
    };

    socket.onmessage = (ev) => {
      if (socket !== this.ws || this.closedManually) return;
      try {
        const data = JSON.parse(ev.data as string) as S2CMessage;
        this.awaitingPong = false;
        const pending = this.awaitingAction;
        if (pending && (data.type === 'error' || data.type === 'room:left' ||
            (data.type === 'game:view_sync' && (pending.matchId !== data.view.matchId || pending.seq < data.seq)))) {
          this.clearActionTimer();
        }
        this.onMessage(data);
      } catch {
        // Ignore malformed
      }
    };

    socket.onclose = (ev) => {
      if (socket !== this.ws) return;
      if (ev.code === 4001) this.closedManually = true;
      this.clearActionTimer();
      this.awaitingPong = false;
      this.onStatus(false);
      this.stopPing();
      if (!this.closedManually) {
        this.reconnectTimer = setTimeout(() => this.connect(), 1500);
      }
    };
  }

  send(msg: C2SMessage) {
    const socket = this.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN || this.closedManually) return false;
    socket.send(JSON.stringify(msg));
    if (msg.type === 'game:action') {
      // Don't wait a full heartbeat for a lost move. Re-auth retrieves the
      // authoritative hand whether the move was accepted or never arrived.
      // Never retry a play, pass, or tribute automatically.
      this.clearActionTimer();
      this.awaitingAction = { matchId: msg.matchId, seq: msg.expectedSeq };
      this.actionTimer = setTimeout(() => {
        if (this.ws !== socket || this.closedManually) return;
        this.clearActionTimer();
        this.ws = null;
        this.stopPing();
        this.onStatus(false);
        socket.close();
        this.connect();
      }, 5000);
    }
    return true;
  }

  private clearActionTimer() {
    if (this.actionTimer !== null) clearTimeout(this.actionTimer);
    this.actionTimer = null;
    this.awaitingAction = undefined;
  }

  pingNow() {
    this.send({ type: 'ping', ts: Date.now() });
  }

  disconnect() {
    this.closedManually = true;
    this.clearActionTimer();
    this.awaitingPong = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
    }
    this.stopPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.awaitingPong) {
        this.ws?.close();
        return;
      }
      this.awaitingPong = true;
      this.send({ type: 'ping', ts: Date.now() });
    }, 15000);
  }

  private stopPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
