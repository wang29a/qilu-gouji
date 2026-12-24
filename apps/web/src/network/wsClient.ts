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
  private closedManually = false;

  constructor(onMessage: MessageHandler, onStatus: StatusHandler) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url = `${proto}//${window.location.host}/ws`;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
  }

  connect() {
    this.closedManually = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => {
      this.onStatus(true);
      this.startPing();
    };

    this.ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as S2CMessage;
        this.onMessage(data);
      } catch {
        // Ignore malformed
      }
    };

    this.ws.onclose = () => {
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

  disconnect() {
    this.closedManually = true;
    this.stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => {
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
