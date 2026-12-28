import type { PlayerTableView } from '@gouji/shared';
import { Eye, EyeOff } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { tableName } from '@gouji/table/tableLabels';
import { SpectatorHand } from '../Hand/HandRows.js';

export function SpectatorBar({ view }: { view: PlayerTableView }) {
  const speed = view.watchSpeed;
  const setSpeed = useGameStore(s => s.setWatchSpeed);
  const connected = useGameStore(s => s.connected);
  const leaveRoom = useGameStore(s => s.leaveRoom);
  const members = useGameStore(s => s.roomSnapshot?.seats);
  const [expanded, setExpanded] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  const hands = view.spectatorHands;
  const actor = view.turnSubState.actor;
  useLayoutEffect(() => {
    const row = panel.current?.querySelector('[data-turn=true]');
    row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [actor, expanded]);

  return (
    <footer className="watch-bar">
      {hands?.length ? (
        <button type="button" className="watch-toggle" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? <EyeOff size={16} /> : <Eye size={16} />}
          {expanded ? '收起手牌' : '看 AI 手牌'}
        </button>
      ) : <span><Eye size={16} />观战中</span>}
      {speed ? <>
        <div className="watch-speed" role="group" aria-label="观战倍速">
          {([1, 2, 4] as const).map(n => <button type="button" key={n} disabled={!connected || speed === 'finish'}
            aria-pressed={speed === n} onClick={() => setSpeed(n)}>{n}×</button>)}
        </div>
        <button type="button" className="secondary" disabled={!connected || speed === 'finish'} onClick={() => setSpeed('finish')}>
          {speed === 'finish' ? '结算中…' : '直接结算'}
        </button>
      </> : <>
        <span className="truncate" role="status">
          {view.soloPause?.paused ? '已暂停' : view.phase === 'ROUND_END' ? '已结束' : null}
        </span>
        <button type="button" className="secondary" onClick={leaveRoom}>返回大厅</button>
      </>}
      {expanded && !!hands?.length && (
        <div className="watch-hands" ref={panel} role="group" aria-label="AI 手牌">
          {hands.map(({ seat, cards }) => {
            const player = view.seats[seat];
            const name = tableName(player);
            return (
              <div className="watch-player" key={seat} data-turn={seat === actor}
                role="group" aria-label={name + '的手牌'}>
                <div className="watch-name">
                  <Avatar id={members?.[seat]?.avatar ?? seat} />
                  <strong className="truncate">{name}</strong>
                </div>
                <SpectatorHand cards={cards} />
              </div>
            );
          })}
        </div>
      )}
    </footer>
  );
}
