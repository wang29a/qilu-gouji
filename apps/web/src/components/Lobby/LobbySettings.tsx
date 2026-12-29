import { useEffect, useState } from 'react';
import {
  tableOptions, tablePreferences, animationRates, channels, frameRates, shortcuts, keyLabel, validKey, type Binding,
} from '@gouji/table/preferences';
import { BookOpen, LogOut, X } from 'lucide-react';
import { soundEngine } from '../../audio/soundEngine.js';
import { useGameStore } from '../../store/useGameStore.js';
import { Dialog } from '../Dialog.js';
import { savedSpeech, SoundSettings } from '../Table/SoundSettings.js';
import { ThemeSwitch, useAppearance } from '../ThemeSwitch.js';
import './settings.css';

export interface LobbyTools {
  onRead: () => void;
  musicOff: boolean;
  onMusic: (off: boolean) => void;
}

const tabs = ['游戏', '画面', '声音', '操作'] as const;
export function LobbySettings({ onClose, onRead, musicOff, onMusic }: LobbyTools & { onClose: () => void }) {
  const { preferences: prefs, updatePreferences: update, muted, toggleMute } = useGameStore();
  const theme = useAppearance();
  const [tab, select] = useState<typeof tabs[number]>('游戏');
  const [reset, setReset] = useState(false);
  const [binding, capture] = useState<Binding>();
  const [warning, warn] = useState('');
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => {
    if (!binding) return;
    function record(e: KeyboardEvent) {
      if (!binding || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.key === 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const value = e.key.toLowerCase();
      if (value === 'escape') { capture(undefined); warn(''); return; }
      if (!validKey(value)) { warn('请按字母、数字或回车键'); return; }
      const clash = shortcuts.find(([id]) => id !== binding && prefs.keys[id] === value);
      if (clash) { warn(keyLabel(value) + ' 已用于「' + clash[1] + '」'); return; }
      update({ keys: { ...prefs.keys, [binding]: value } });
      capture(undefined);
      warn('');
    }
    window.addEventListener('keydown', record, true);
    return () => window.removeEventListener('keydown', record, true);
  }, [binding, prefs.keys, update]);

  function changeFullscreen() {
    const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    request.catch(() => warn('当前浏览器未允许全屏'));
  }
  function restore() {
    update(tablePreferences());
    theme.choose('minghu');
    theme.setSurface('water');
    theme.setPaper('xuan');
    theme.simplify(false);
    if (document.fullscreenElement) changeFullscreen();
    if (muted) toggleMute();
    for (const key of ['calls_off','passes_off','voices_off','effects_off','music_off','ace','music_track']) {
      localStorage.removeItem('gouji_' + key);
    }
    onMusic(false);
    soundEngine.setSpeech(savedSpeech());
    soundEngine.setMusicTrack('lake');
    setReset(false);
  }
  function toggle(label: string, checked: boolean, action: () => void, hint?: string) {
    return <button type="button" key={label} role="switch" aria-label={label} title={hint} aria-checked={checked} onClick={action}>
      <span>{label}</span><i aria-hidden="true" />
    </button>;
  }
  const options = tableOptions.filter(({ key }) => (key === 'enterPlay') === (tab === '操作')).map(
    ({ key, label, hint }) => toggle(label, prefs[key], () => update({ [key]: !prefs[key] }), hint)
  );
  function choice(label: string, values: number[], selected: number, apply: (n:number)=>void, suffix: string) {
    return <div className="settings-choice" role="group" aria-label={label}>
      <span>{label}</span>
      {values.map(n => <button type="button" key={n} aria-pressed={selected === n} onClick={() => apply(n)}>
        {n ? n + suffix : '不限'}</button>)}
    </div>;
  }
  if (reset) return (
    <Dialog label="恢复默认设置" onClose={() => setReset(false)}>
      <section className="lobby-settings exit-lobby">
        <h2>恢复默认设置？</h2>
        <p>保留个人资料、战绩和存档</p>
        <footer>
          <button type="button" onClick={() => setReset(false)}>取消</button>
          <button type="button" className="settings-primary" onClick={restore}>确认恢复</button>
        </footer>
      </section>
    </Dialog>
  );
  return (
    <Dialog label="游戏设置" onClose={onClose}>
      <section className="lobby-settings preferences-sheet">
        <button type="button" className="settings-close" aria-label="关闭设置" onClick={onClose}><X size={18} /></button>
        <h2>游戏设置</h2>
        <nav className="settings-tabs" aria-label="设置分类">
          {tabs.map(t => <button type="button" key={t} aria-pressed={tab === t}
            onClick={() => { select(t); capture(undefined); warn(''); }}>{t}</button>)}
        </nav>
        <div className="preferences-body">
          {tab === '游戏' && <>
            <div className="settings-rows">{options}</div>
            {choice('动画速度', animationRates, prefs.animationRate, animationRate => update({ animationRate }), '×')}
            <button className="settings-rules" type="button" onClick={() => { onClose(); onRead(); }}>
              <BookOpen size={16} />玩法规则
            </button>
          </>}
          {tab === '画面' && <>
            <div className="settings-rows">
              {document.fullscreenEnabled && toggle('全屏模式', full, changeFullscreen)}
              {toggle('牌桌动画', !theme.simple, () => theme.simplify(!theme.simple), '关闭后使用简洁模式')}
            </div>
            {choice('帧率上限', frameRates, prefs.fps, fps => update({ fps }), '')}
            <p className="settings-tip">限帧仅适用于焕新牌桌</p>
            <div className="settings-links"><ThemeSwitch compact /></div>
          </>}
          {tab === '声音' && <>
            <div className="settings-rows">{toggle('全部声音', !muted, toggleMute)}</div>
            {channels.map(([id,label]) => <label className="settings-volume" key={id}>
              {label}音量<input type="range" aria-label={label+'音量'} min="0" max="100" value={prefs.volume[id]}
                onChange={e => update({volume:{ ...prefs.volume, [id]:e.target.valueAsNumber }})} />
              <output>{prefs.volume[id]}%</output>
            </label>)}
            <SoundSettings inline musicOff={musicOff} onMusic={onMusic} />
          </>}
          {tab === '操作' && <>
            <div className="settings-rows">{options}</div>
            <div className="settings-bindings">
              {shortcuts.map(([id,title]) => <button type="button" key={id} aria-pressed={binding === id}
                title={id === 'undo' ? '仅焕新牌桌' : id === 'history' ? '需开启牌记' : undefined}
                onClick={() => { capture(binding === id ? undefined : id); warn(''); }}>
                {id === 'history' ? '牌记' : title}<kbd>{binding === id ? '按新键' : keyLabel(prefs.keys[id])}</kbd>
              </button>)}
            </div>
            {binding && !warning && <p className="settings-tip">Esc 取消</p>}
          </>}
          {warning && <p className="settings-tip" role="alert">{warning}</p>}
        </div>
        <footer>
          <button type="button" onClick={() => { capture(undefined); warn(''); setReset(true); }}>恢复默认</button>
          <button type="button" className="settings-primary" onClick={onClose}>完成</button>
        </footer>
      </section>
    </Dialog>
  );
}

export function ExitLobby({ onClose }: { onClose: () => void }) {
  const { exitLobby, enteringRoom } = useGameStore();
  return (
    <Dialog label="退出大厅" onClose={onClose}>
      <section className="lobby-settings exit-lobby">
        <h2>退出大厅？</h2>
        <p>保留游客身份、存档和战绩</p>
        <footer>
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" disabled={enteringRoom} className="settings-primary"
            onClick={() => { exitLobby(); onClose(); }}><LogOut size={17} />退出大厅</button>
        </footer>
      </section>
    </Dialog>
  );
}
