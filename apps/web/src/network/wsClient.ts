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

    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => {
      this.awaitingPong = false;
      this.onStatus(true);
      this.startPing();
    };

    this.ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as S2CMessage;
        this.awaitingPong = false;
        this.onMessage(data);
      } catch {
        // Ignore malformed
      }
    };

    this.ws.onclose = (ev) => {
      if (ev.code === 4001) this.closedManually = true;
      this.awaitingPong = false;
      this.onStatus(false);
      this.stopPing();
      if (!this.closedManually) {
        this.reconnectTimer = setTimeout(() => this.connect(), 1500);
      }
    };
  }

  send(msg: C2SMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  pingNow() {
    this.send({ type: 'ping', ts: Date.now() });
  }

  disconnect() {
    this.closedManually = true;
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
