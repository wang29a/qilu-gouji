import { createPortal } from 'react-dom';
import { useState } from 'react';
import { Map, X } from 'lucide-react';
import { BOT_LEVEL_NAMES, BOT_PROFILES, JOURNEY, SERIES_NAMES, journeyLineup, journeyStop, journeyTitle, type BotTurnSeconds } from '@gouji/shared';
import { useGameStore } from '../../store/useGameStore.js';
import { Dialog } from '../Dialog.js';
import { Avatar } from '../Avatar.js';
import './journey.css';

export function Journey({ seconds }: { seconds: BotTurnSeconds }) {
  const { cleared, saves, connected, enteringRoom, createRoom, resume, nickname, avatar } = useGameStore();
  const [index, select] = useState<number>();
  const stage = index === undefined ? undefined : journeyStop(index, JOURNEY.length);
  const saved = saves.find(s => s.stage === index);
  const lineup = stage ? journeyLineup(index!, nickname, avatar).map(i => BOT_PROFILES[i]!) : [];
  const locked = index !== undefined && index > cleared;
  return <>
    <button type="button" aria-label="山东够级江湖" onClick={() => select(saves.find(s => s.stage != null)?.stage ??
      Math.min(cleared, JOURNEY.length - 1))}><Map size={22}/>江湖</button>
    {stage && index !== undefined && createPortal(<Dialog label="山东够级江湖" onClose={() => select(undefined)}>
      <section className="journey-book">
        <header><h2 className="brush">山东够级江湖</h2>
          <span>{journeyTitle(cleared)} · {cleared}/{JOURNEY.length}</span>
          <button type="button" aria-label="收起赛程" onClick={() => select(undefined)}><X size={20}/></button>
        </header>
        <div className="journey-route">
          {JOURNEY.map((s,i) => <button type="button" key={s.place} aria-pressed={index === i}
            onClick={() => select(i)} data-won={i < cleared}>
            <b>{s.place}</b><small>{i < cleared ? s.trophy : i === cleared ? '应战' : '待解锁'}</small>
          </button>)}
        </div>
        <h3>第 {index+1} 站 · {stage.name}</h3>
        <strong>{stage.rules.name} · {BOT_LEVEL_NAMES[stage.level]} · {SERIES_NAMES[stage.series]}</strong>
        <p>{stage.story.replace('{对头}',lineup[2]!.nickname)}</p>
        <div className="journey-seats">
          {[1,3,2].map(i => <div key={i}><Avatar id={lineup[i]!.avatar}/>
            <small>{i === 2 ? '对头' : '联邦'}</small><b>{lineup[i]!.nickname}</b></div>)}
        </div>
        <footer>
          <p>{locked ? '先赢下' + JOURNEY[index-1]!.name : '赢下整场，收集「' + stage.trophy + '」'}</p>
          <button type="button" disabled={locked || !connected || enteringRoom} onClick={() => {
            if (saved) resume(saved.roomId);
            else createRoom(stage.name,stage.rules.id,undefined,stage.level,seconds,stage.series,true,true,index);
            select(undefined);
          }}>{locked ? '尚未解锁' : saved ? '继续第 ' + saved.round + ' 局' : index < cleared ? '重访此站' : '登台应战'}</button>
        </footer>
      </section>
    </Dialog>, document.body)}
  </>;
}
