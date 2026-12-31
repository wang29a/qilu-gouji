import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RANK_DISPLAY } from '../packages/shared/src/index.ts';
import { trickCardLabel, tableName } from '../packages/table/src/tableLabels.ts';
import { moveCode } from '../packages/engine/scripts/probe.ts';
import { reviewStyle, switchPaper } from './review-theme.mjs';

function describe(s,a) {
  if (a.type==='PASS') return '过牌';
  if (a.type==='YIELD_TO_TEAM') return '让牌';
  const hand=s.seats[s.turnSubState.actor].hand;
  return (a.asBurn?'烧 ':'')+trickCardLabel(hand.filter(c=>a.cardIds.includes(c.id)));
}

export function writeTimingReview(dir,positions,stats,matrix,level,duels,runtime='Mac · JavaScriptCore') {
  const paths=stats.length===3?['原版','仅加速','新版']:['原版','新版'];
  const changes=[];
  const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  for (const [i,s] of positions.entries()) {
    const prev=matrix[0][i].action,next=matrix.at(-1)[i].action;
    if (moveCode(prev)===moveCode(next)) continue;
    const me=s.seats[s.turnSubState.actor],last=s.currentTrickLastPlay;
    const table=last?tableName(s.seats[last.seat])+' · '+trickCardLabel(last.cards):'领牌';
    const cards=me.hand.map(c=>'<i>'+escape(RANK_DISPLAY[c.rank])+'</i>').join('');
    changes.push(`<details><summary>${escape(tableName(me))}　${escape(describe(s,prev))} → ${escape(describe(s,next))}</summary>
      <small>牌局 ${s.seed} · ${me.seat+1} 号位　桌上 ${escape(table)}</small><div class="hand">${cards}</div></details>`);
  }
  const metrics={mean:'平均',p50:'中位数',p95:'P95',p99:'P99',max:'最慢'};
  const page=join(dir,'index.html');
  writeFileSync(page,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>残局决策 · 齐鲁够级</title>
  <style>${reviewStyle}
  body{max-width:820px;font-variant-numeric:tabular-nums}
  nav,.hand{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}
  nav button{font-size:15px;padding:.3em .6em}button[aria-pressed=true]{background:var(--ink);color:var(--card)}
  .bar{display:grid;grid-template-columns:3em 1fr 5.5em;align-items:center;gap:10px;margin:12px 0}
  .bar strong{text-align:right}main,details{background:var(--card);border:1px solid var(--border);padding:8px 14px;margin:8px 0}
  .track{background:var(--bg);height:14px}.track b{background:var(--fade);display:block;height:100%}
  .bar:last-of-type .track b{background:var(--jade)}
  i{font-style:normal;min-width:30px;padding:4px;text-align:center;border:1px solid var(--border);border-radius:4px;background:var(--bg)}
  summary{cursor:pointer;padding:4px 0}button:focus-visible,summary:focus-visible{outline:2px solid var(--jade)}
  </style><header><h1>残局决策</h1><button id="theme"></button></header>
  <p>${escape(runtime)} · ${positions.length} 手${level==='expert'?'高手':'大师'}决策${duels?' · 最后两家':''}</p>
  <nav>${Object.entries(metrics).map(([k,name])=>'<button data-key="'+k+'">'+name+'</button>').join('')}</nav>
  <main>${paths.map(name=>`<div class="bar"><span>${name}</span><div class="track"><b></b></div><strong></strong></div>`).join('')}
  <small>单位为毫秒，不含动画和出牌等待。</small></main>
  <h2>出法变化 <small>${changes.length} 手</small></h2>${changes.join('')}
  <script>${switchPaper}
  const stats=${JSON.stringify(stats)},buttons=document.querySelectorAll('nav button');
  function draw(key){
    const max=Math.max(...stats.map(s=>s[key]));
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.key===key)));
    document.querySelectorAll('.bar').forEach((el,i)=>{
      const ms=stats[i][key];
      el.querySelector('b').style.width=ms/max*100+'%';
      el.querySelector('strong').textContent=ms.toFixed(2);
    });
  }
  buttons.forEach(b=>b.onclick=()=>draw(b.dataset.key));
  draw('mean');
  const first=document.querySelector('details');if(first)first.open=true;
  </script></html>`);
  return page;
}
