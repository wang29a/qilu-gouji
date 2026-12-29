import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Trophy, X } from 'lucide-react';
import { arenaDay, arenaKey, arenaNames, arenaBout, type ArenaMode, type BotTurnSeconds } from '@gouji/shared';
import { useGameStore } from '../../store/useGameStore.js';
import { Dialog } from '../Dialog.js';
import { RunCoach } from '../Replay/RunCoach.js';
import { ArenaPanel, Lamps } from '../Settlement/ArenaPanel.js';
import './journey.css';

export function ArenaEntry({seconds}:{seconds:BotTurnSeconds}) {
  const [mode,select]=useState<ArenaMode>();
  const [history,show]=useState<'report'|'coach'>();
  const {lastArenas,arenaRecords,arenaDay:today,saves,createRoom,resume,refreshRooms,connected,enteringRoom}=useGameStore();
  const day=today ?? arenaDay();
  const daily=mode==='daily';
  const saved=saves.find(s=>s.arena?.mode===mode && (!daily || s.arena?.day===day));
  const last=mode && lastArenas[mode];
  const a=saved?.arena;
  if (last && history) {
    const back=()=>show(history==='coach'?'report':undefined);
    return createPortal(<Dialog label={history==='coach'?'全程教练':'上次守擂战报'} onClose={back}>
      {history==='coach' ? <div className="review-shell"><RunCoach ids={last.replays} back={back}/></div> :
        <section className="journey-book arena-book"><h3>上次战报</h3><ArenaPanel a={last}/>
          <footer><button type="button" onClick={back}>返回擂台</button>
            <button type="button" onClick={()=>show('coach')}>全程教练</button></footer>
        </section>}
    </Dialog>,document.body);
  }
  const round=saved?.round ?? 1;
  return <>
    <button type="button" aria-label="齐鲁守擂" title="齐鲁守擂与每日同牌挑战"
      onClick={()=>{refreshRooms();select('endless');}}><Trophy size={22}/>守擂</button>
    {mode && createPortal(<Dialog label="齐鲁守擂" onClose={()=>select(undefined)}>
      <section className="journey-book arena-book">
        <header><h2 className="brush">齐鲁守擂</h2><span>山东竞技 · 单 3 单 4</span>
          <button type="button" aria-label="收起擂台" onClick={()=>select(undefined)}><X size={20}/></button></header>
        <div className="journey-route arena-tabs">
          <button type="button" aria-pressed={!daily} onClick={()=>select('endless')}>无尽守擂</button>
          <button type="button" aria-pressed={daily} onClick={()=>select('daily')}>每日同牌挑战</button>
        </div>
        <div className="arena-heading">
          <div><strong>{daily?day+' · 北京时间':'个人擂台'}</strong>
            <h3>{arenaBout(round)}</h3></div><Lamps n={a?.lights ?? 3}/>
        </div>
        <p>负一局熄一灯，累计每五胜补一灯。三灯尽灭时结算，进还贡逐局继承。</p>
        <p>每五擂由秦琼、李清照、鲁班轮流领擂。第 5 擂升熟手，第 10 擂升高手，第 20 擂升大师。</p>
        <p>{daily?'每天零点换牌。每擂初始牌序、阵容和难度相同，进还贡会影响实战手牌。每过五擂自动领一张护灯符，最多一张。可重试，保留当日最佳。':'每过五擂可选补灯、护灯符或指定下一擂的联邦。护灯符可抵一次熄灯。'}</p>
        {last && <button type="button" className="arena-last" onClick={()=>show('report')}>上次战报 · 第 {last.played} 擂 · {last.wins} 胜 {last.played-last.wins} 负　›</button>}
        <footer><div><b>{daily?'当日':'历史'}最佳 · {arenaRecords[arenaKey(mode,day)] || 0} 擂</b>
          {a && <div>{a.wins} 胜 {a.played-a.wins} 负{a.shield?' · 有护灯符':''}{a.pending?' · 待领奖':''}</div>}</div>
          <button type="button" disabled={!connected||enteringRoom} onClick={()=>{
            if(saved) resume(saved.roomId);
            else createRoom(arenaNames[mode],'shandong_biesan',undefined,undefined,seconds,'free',true,true,undefined,mode);
            select(undefined);
          }}>{saved?'继续守擂':daily?'挑战今日牌局':'登擂迎战'}</button>
        </footer>
      </section>
    </Dialog>,document.body)}
  </>;
}
