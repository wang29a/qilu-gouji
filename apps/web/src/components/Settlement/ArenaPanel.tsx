import { useState } from 'react';
import { arenaBout, arenaSummary, arenaNames, BOT_PROFILES, type Arena, type ArenaPrize } from '@gouji/shared';
import { Avatar } from '../Avatar.js';
import './arena.css';

export function Lamps({n}:{n:number}) {
  return <span className="arena-lamps" aria-label={'剩余 '+n+' 盏灯'}>
    {[0,1,2].map(i=><i key={i} data-lit={i<n}/>)}
  </span>;
}
export function ArenaPanel({a}:{a:Arena}) {
  return <section className="arena-panel" aria-label="守擂战报">
    <div className="arena-heading">
      <b>{arenaNames[a.mode]} · 第 {a.played} 擂{a.lights===0?'落败':''}</b>
      <Lamps n={a.lights}/>
    </div>
    {a.mode==='daily'&&<small>{a.day} · 北京时间</small>}
    <p>{a.message}{a.shield&&!a.message.includes('护灯符')?' · 持有护灯符':''}</p>
    {a.lights===0?arenaSummary(a).map(line=><p key={line}>{line}</p>):
      <small>{arenaBout(a.played+1)} · {a.pending?'可领奖':'再胜 '+(5-a.wins%5)+' 局补灯'}</small>}
  </section>;
}

export function Prizes({a,take,back}:{a:Arena;take:(item:ArenaPrize)=>void;back:()=>void}) {
  const [pick,setPick]=useState(false);
  return <section className="journey-book arena-prizes">
    <header><h2 className="brush">{pick?'点将助阵':'守擂有赏'}</h2><Lamps n={a.lights}/></header>
    {pick ? <>
      <p>选一位牌友坐在你的隔座，仅下一擂生效。</p>
      <div className="arena-heroes">{BOT_PROFILES.map((p,i)=><button type="button" key={i} aria-label={p.nickname}
        onClick={()=>take({kind:'partner',profile:i})}><Avatar id={p.avatar}/>{p.nickname}</button>)}</div>
    </> : <>
      <p>守过第 {a.played} 擂，选一项奖励并进入下一擂。</p>
      <button type="button" disabled={a.lights===3} onClick={()=>take({kind:'lamp'})}><b>再点一灯</b>{a.lights===3?'三灯已满':'恢复一盏红灯'}</button>
      <button type="button" disabled={a.shield} onClick={()=>take({kind:'shield'})}><b>护灯符</b>{a.shield?'已持有':'抵消下一次熄灯'}</button>
      <button type="button" onClick={()=>setPick(true)}><b>点将助阵</b>指定下一擂的联邦</button>
    </>}
    <footer><button type="button" onClick={()=>pick?setPick(false):back()}>{pick?'重新选奖':'返回战报'}</button></footer>
  </section>;
}
