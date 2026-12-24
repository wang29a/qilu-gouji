import { useState } from 'react';
import { Avatar } from '../Avatar.js';
import { Dialog } from '../Dialog.js';
import { ProfileForm } from './ProfileForm.js';
import { ThemeSwitch } from '../ThemeSwitch.js';
import { BookOpen, Pencil, Volume2, VolumeX } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore.js';

export function ClubHeader({ onRead }: { onRead: () => void }) {
  const { connected, muted, toggleMute, playerId, avatar, nickname, roomSnapshot } = useGameStore();
  const [editing, setEditing] = useState(false);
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
            <span><span className="block truncate font-bold text-slate-100">{nickname}</span>
              <span className="mt-1 flex items-center gap-1 text-xs text-amber-300"><Pencil size={13}/>编辑资料</span>
            </span>
          </button>
        ) : playerId && <span className="brush text-3xl">齐鲁够级</span>}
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
