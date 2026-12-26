import { useGameStore } from '../../store/useGameStore.js';

export function latencyTier(connected: boolean, latencyMs: number | null): 'good' | 'fair' | 'slow' {
  if (!connected || latencyMs === null) return 'slow';
  if (latencyMs < 100) return 'good';
  if (latencyMs < 220) return 'fair';
  return 'slow';
}

export function LatencyBadge() {
  const connected = useGameStore(s => s.connected);
  const latencyMs = useGameStore(s => s.latencyMs);

  if (connected && latencyMs === null) return null;

  const tier = latencyTier(connected, latencyMs);
  const text = connected && latencyMs !== null ? `${latencyMs}ms` : '断线';
  const title = connected && latencyMs !== null
    ? `与服务器往返延迟 ${latencyMs} ms（复用 15 秒心跳）`
    : '与服务器连接已断开，正在重连';

  return (
    <span
      className="table-latency exp-latency"
      role="status"
      data-tier={tier}
      aria-label={connected && latencyMs !== null ? `服务器延迟 ${latencyMs} 毫秒` : '服务器已断线'}
      title={title}
    >
      <i aria-hidden="true" />
      <b>{text}</b>
    </span>
  );
}
