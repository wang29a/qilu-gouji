import { ArrowRight, Check, Dices, X } from 'lucide-react';
import { useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar, avatarNames } from '../Avatar.js';
import { CardFan } from './CardFan.js';

const nicknames = ['齐鲁牌友', '青岛海风', '泉城老张', '泰山闲客', '烟台听雨', '临沂小将', '潍坊纸鸢', '威海渔翁'];

export function ProfileForm({ onClose, practice = false }: { onClose?: () => void; practice?: boolean }) {
  const { connected, nickname, avatar, loginGuest } = useGameStore();
  const [name, setName] = useState(nickname || '齐鲁牌友');
  const [choice, setChoice] = useState(avatar);

  function rollNickname() {
    const options = nicknames.filter(value => value !== name);
    setName(options[Math.floor(Math.random() * options.length)]!);
  }

  return (
    <form className={onClose ? 'invitation edit-profile' : 'invitation'} onSubmit={e => {
      e.preventDefault();
      if (!connected || !name.trim()) return;
      loginGuest(name.trim(), choice);
      onClose?.();
    }}>
      {onClose ? (
        <div className="flex items-center justify-between mb-5">
          <h2 className="brush text-3xl">编辑资料</h2>
          <button type="button" aria-label="取消" onClick={onClose} className="p-2 text-amber-200"><X size={20}/></button>
        </div>
      ) : (
        <div className="entry-title">
          <CardFan />
          <h1 className="brush">齐鲁够级</h1>
        </div>
      )}
      <div className="profile-fields">
        <div className="profile-identity flex items-center gap-4">
          <Avatar id={choice} />
          <div className="min-w-0 flex-1">
            <label htmlFor="nickname">昵称</label>
            <div className="name-field">
              <input id="nickname" autoComplete="nickname" value={name} onChange={e => setName(e.target.value)}
                maxLength={20} placeholder="输入你的昵称" />
              <button type="button" title="随机昵称" onClick={rollNickname}><Dices size={21} /></button>
            </div>
          </div>
        </div>
        <fieldset className="avatar-picker">
          <legend>头像 <span>{avatarNames[choice]}</span></legend>
          <div>
            {avatarNames.map((label, id) => (
              <button type="button" key={id} aria-pressed={choice === id} title={label} onClick={() => setChoice(id)}>
                <Avatar id={id} />
                {choice === id && <Check aria-hidden="true" size={16} strokeWidth={3} />}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="gold enter" disabled={!connected || !name.trim()}>
          {!connected ? '正在连接服务器…' : onClose ? '保存修改' :
            <>{practice ? '进入试玩' : '进入大厅'} <ArrowRight size={21} /></>}
        </button>
      </div>
    </form>
  );
}
