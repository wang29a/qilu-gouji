import { useEffect, useState } from 'react';
import { Avatar } from '../Avatar.js';
import { Dialog } from '../Dialog.js';
import { HONOR_CHANGE_EVENT, readHonorTitle } from '../Replay/career.js';
import { ProfileForm } from './ProfileForm.js';
import { ThemeSwitch, useEdition } from '../ThemeSwitch.js';
import { BookOpen, Pencil, Volume2, VolumeX } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore.js';

export function ClubHeader({ onRead }: { onRead: () => void }) {
  const { connected, latencyMs, muted, toggleMute, playerId, avatar, nickname, roomSnapshot } = useGameStore();
  const { edition, setEdition } = useEdition();
  const [editing, setEditing] = useState(false);
  const [honorTitle, setHonorTitle] = useState<string | null>(() => readHonorTitle(playerId));
  useEffect(() => {
    setHonorTitle(readHonorTitle(playerId));
    const sync = () => setHonorTitle(readHonorTitle(playerId));
    window.addEventListener(HONOR_CHANGE_EVENT, sync);
    return () => window.removeEventListener(HONOR_CHANGE_EVENT, sync);
  }, [playerId]);
  const inLobby = playerId && !roomSnapshot;

  return (
    <header className="club-header">
      {inLobby && editing && (
        <Dialog label="编辑资料" onClose={() => setEditing(false)}>
          <ProfileForm onClose={() => setEditing(false)} />
        </Dialog>
      )}
      <div className="lobby-profile flex items-center gap-4 min-w-0">
        {inLobby ? (
          <button type="button" className="profile-link" onClick={() => setEditing(true)} aria-label="修改昵称和头像">
            <Avatar id={avatar} />
            <span><span className="flex items-center gap-1.5 min-w-0"><span className="truncate font-bold text-slate-100">{nickname}</span>{honorTitle && <em className="honor-seal">{honorTitle}</em>}</span>
              <span className="mt-1 flex items-center gap-1 text-xs text-amber-300"><Pencil size={13}/>编辑资料</span>
            </span>
          </button>
        ) : playerId && <span className="brush text-3xl">齐鲁够级</span>}
        {(playerId || !connected) && (
          <span
            className="connection"
            role="status"
            data-online={connected}
            data-tier={!connected || latencyMs === null ? undefined : latencyMs < 100 ? 'good' : latencyMs < 220 ? 'fair' : 'slow'}
            title={connected && latencyMs !== null ? `服务器往返延迟 ${latencyMs} ms` : undefined}
          >
            {connected ? (
              <>
                <span className="sr-only">已连接</span>
                {latencyMs !== null && <span className="latency-ms">{latencyMs}ms</span>}
              </>
            ) : (
              '连接中…'
            )}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2.5">
        <div className="edition-switch" role="group" aria-label="界面版本">
          <button type="button" aria-pressed={edition === 'classic'} onClick={() => setEdition('classic')}>
            经典
          </button>
          <button type="button" aria-pressed={edition === 'renew'} onClick={() => setEdition('renew')}>
            焕新
          </button>
        </div>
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
