import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RANK_LABELS, RANK_DISPLAY } from '../packages/shared/src/index.ts';
import { reviewStyle, switchPaper } from './review-theme.mjs';

const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const bad=(a,b)=>a.won&&!b.won || !a.trapped&&b.trapped || a.rank===1&&b.rank!==1;
function branch(label,{label:move,result:r,lead}) {
  return `<section><small>${label}</small><strong>${escape(move)}</strong>
    ${lead?`<small>下轮领牌</small><span class="${lead.ours?'good':'loss'}">${escape(lead.name)}</span>`:''}
    <span>${RANK_LABELS[r.rank]}${r.trapped?' · <em class="loss">被闷</em>':''}</span>
    <b class="${r.won?'good':'loss'}">联邦${r.won?'胜':'负'}</b>
    <small>名次 ${r.ranks.join('、')}<span>被闷 ${r.teamTraps} 人</span></small></section>`;
}
function decision(row) {
  const a=row.previous.result,b=row.candidate.result;
  const change=a.won!==b.won ? b.won?'转胜':'转负' : a.trapped!==b.trapped ? b.trapped?'被闷':'脱险' :
    (a.rank===1)!==(b.rank===1) ? b.rank===1?'抢回头科':'丢头科' : '同胜负';
  const tone=a.won!==b.won ? b.won?'good':'loss' : a.trapped!==b.trapped ? b.trapped?'loss':'good' :
    (a.rank===1)!==(b.rank===1) ? b.rank===1?'good':'loss' : '';
  const hand=row.hand.map(r=>`<i>${escape(RANK_DISPLAY[r])}</i>`).join('');
  return `<details data-risk="${Number(bad(a,b))}" data-turn="${Number(a.won!==b.won)}">
    <summary><b class="${tone}">${change}</b>　${escape(row.name)}　<small>${row.kind==='LEAD'?'领牌':'桌上 '+escape(row.table)}</small></summary>
    ${row.wind?`<small>若都过牌，由${escape(row.wind.name)}接风</small>`:''}
    <div class="hand">${hand}</div>
    <div class="sides">${branch('原出法',row.previous)}${branch('新出法',row.candidate)}</div>
    <small>牌局 ${row.seed} · 第 ${row.step+1} 步 · ${row.seat+1} 号位</small><br>
    <small>各家余牌　${row.remaining.map((n,i)=>i===row.seat?'<b>〔'+n+'〕</b>':n||'—').join('　')}</small></details>`;
}

export function writeFinishReview(dir,meta,counts,rows) {
  const title=meta.suite==='wind'?'接风复盘':'护三复盘';
  const priority=({previous:{result:a},candidate:{result:b}})=>
    Number(a.won&&!b.won)*4+Number(bad(a,b))*2+Number(a.won!==b.won);
  const ordered=[...rows].sort((a,b)=>priority(b)-priority(a));
  writeFileSync(join(dir,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · 齐鲁够级</title>
  <style>${reviewStyle}
  body{max-width:820px}nav,.hand{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}
  nav button{font-size:15px;padding:.35em .75em}button[aria-pressed=true]{background:var(--ink);color:var(--card)}
  details{background:var(--card);border:1px solid var(--border);margin:10px 0;padding:0 14px}
  details[open]{padding-bottom:12px}summary{cursor:pointer;padding:12px 0}
  i{font-style:normal;min-width:30px;padding:4px;text-align:center;border:1px solid var(--border);border-radius:4px;background:var(--bg)}
  .sides{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}
  section{display:flex;flex-direction:column;background:var(--bg);padding:10px}strong{font-size:20px}
  em{font-style:normal}section small span{white-space:nowrap}section small span::before{content:' · '}
  @media(max-width:480px){section small span{display:block}section small span::before{content:none}}
  .good{color:var(--jade)}.loss{color:var(--red)}button:focus-visible,summary:focus-visible{outline:2px solid var(--jade)}
  </style><header><h1>${title}</h1><button id="theme"></button></header>
  <p>${meta.level==='master'?'大师':'高手'}自战 ${meta.n} 局，${counts.dealsChanged} 局有 ${rows.length} 处不同。每次只改一手，之后六家沿用原打法。</p>
  <b class="good">脱险 ${counts.saved}　转胜 ${counts.gained}</b>　<b class="loss">新增被闷 ${counts.added}　转负 ${counts.lost}</b>
  ${counts.ourLeads?`<p>下一轮由联邦领牌　${counts.ourLeads.join(' → ')} 次</p>`:''}
  <nav><button data-filter="all">全部</button><button data-filter="risk">不利变化</button><button data-filter="turn">胜负逆转</button></nav>
  <main>${ordered.map(decision).join('')}</main><p id="empty">没有符合的牌例</p>
  <script>${switchPaper}
  const buttons=document.querySelectorAll('nav button');
  const rows=[...document.querySelectorAll('details')];
  function filter(key){
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===key)));
    for(const row of rows) row.hidden=key!=='all'&&row.dataset[key]!=='1';
    const first=rows.find(r=>!r.hidden);
    document.getElementById('empty').hidden=!!first;
    if(first)first.open=true;
  }
  buttons.forEach(b=>b.onclick=()=>filter(b.dataset.filter));
  filter('all');
  </script></html>`);
}
