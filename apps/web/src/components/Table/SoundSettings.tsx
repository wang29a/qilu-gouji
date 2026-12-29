import { AudioLines, Layers, MessageCircle, Mic2, Music2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { soundEngine, type MusicTrack } from '../../audio/soundEngine.js';
import type { SpeechOptions } from '@gouji/table/speech';

export function savedTrack(): MusicTrack {
  return localStorage.getItem('gouji_music_track') === 'table' ? 'table' : 'lake';
}

export function savedSpeech(): SpeechOptions {
  const calls = localStorage.getItem('gouji_calls_off') !== '1';
  const voices = localStorage.getItem('gouji_voices_off') !== '1';
  const passesOff = localStorage.getItem('gouji_passes_off');
  return {
    calls, voices,
    passes: passesOff === null ? calls || voices : passesOff !== '1',
    effects: localStorage.getItem('gouji_effects_off') !== '1',
    ace: localStorage.getItem('gouji_ace') === '帽' ? '帽' : '尖',
  };
}

export function SoundSettings({ musicOff, onMusic, inline }: { inline?: boolean; musicOff: boolean; onMusic: (off: boolean) => void }) {
  const [track, setTrack] = useState(savedTrack);
  function selectTrack(next: MusicTrack) {
    localStorage.setItem('gouji_music_track', next);
    setTrack(next);
    soundEngine.setMusicTrack(next);
  }

  const [speech, setSpeech] = useState(savedSpeech);
  function update(change: Partial<SpeechOptions>) {
    const next = { ...speech, ...change };
    localStorage.setItem('gouji_calls_off', next.calls ? '0' : '1');
    localStorage.setItem('gouji_passes_off', next.passes ? '0' : '1');
    localStorage.setItem('gouji_voices_off', next.voices ? '0' : '1');
    localStorage.setItem('gouji_effects_off', next.effects ? '0' : '1');
    localStorage.setItem('gouji_ace', next.ace);
    setSpeech(next);
    soundEngine.setSpeech(next);
  }

  const options = [
    { label: '出牌报读', Icon: Mic2, active: speech.calls, toggle: () => update({ calls: !speech.calls }) },
    { label: '过牌报读', Icon: MessageCircle, active: speech.passes, toggle: () => update({ passes: !speech.passes }) },
    { label: '牌友台词', Icon: UsersRound, active: speech.voices, toggle: () => update({ voices: !speech.voices }) },
    { label: '桌面音效', Icon: Layers, active: speech.effects, toggle: () => update({ effects: !speech.effects }) },
    { label: '背景音乐', Icon: Music2, active: !musicOff, toggle: () => {
      localStorage.setItem('gouji_music_off', musicOff ? '0' : '1');
      onMusic(!musicOff);
    } },
  ];

  return <>
    {!inline && <button type="button" className="theme-icon" aria-label="声音设置" title="声音设置" popoverTarget="audio-settings">
      <AudioLines size={16} />
    </button>}
    <div className={inline ? "settings-mix" : undefined} id={inline ? undefined : "audio-settings"} popover={inline ? undefined : "auto"} aria-label="声音设置" role="group">
      {options.map(({ label, Icon, active, toggle }) => (
        <button key={label} type="button" role="switch" aria-checked={active} onClick={toggle}>
          <Icon size={16} />{label}<i aria-hidden />
        </button>
      ))}
      <div role="group" aria-label="背景曲目">
        曲目
        {(['lake', 'table'] as const).map(id => (
          <button key={id} type="button" aria-pressed={track === id} onClick={() => selectTrack(id)}>
            {id === 'lake' ? '泉边夜局' : '双流'}
          </button>
        ))}
      </div>
      <div role="group" aria-label="A 的读法">
        A 读作
        {(['尖', '帽'] as const).map(ace => (
          <button key={ace} type="button" aria-pressed={speech.ace === ace} onClick={() => update({ ace })}>{ace}</button>
        ))}
      </div>
    </div>
  </>;
}
