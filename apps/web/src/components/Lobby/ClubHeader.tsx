import { ThemeSwitch } from '../ThemeSwitch.js';
import { BookOpen, Volume2, VolumeX } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore.js';

export function ClubHeader({ onRead }: { onRead: () => void }) {
  const { connected, muted, toggleMute, playerId } = useGameStore();

  return (
    <header className="club-header">
      <div className="flex items-center gap-4">
        {playerId && <span className="brush text-3xl">齐鲁够级</span>}
        <span className="connection" role="status" data-online={connected}>
          {connected ? <span className="sr-only">已连接</span> : '连接中…'}
        </span>
      </div>
      <div className="flex gap-1.5 sm:gap-3">
        <button className="utility" type="button" onClick={toggleMute} title={muted ? '开启声音' : '静音'}>
          {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
        </button>
        <ThemeSwitch />
        <button className="utility" type="button" onClick={onRead}>
          <BookOpen size={18} /> 玩法规则
        </button>
      </div>
    </header>
  );
}
