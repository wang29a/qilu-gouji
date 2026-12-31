import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewStyle, switchPaper } from './review-theme.mjs';

// Keep the observer on the same side in every row, even when only
// the opponents change. Counts of wins always refer to seat zero.
export function writeRoleReview(dir,{level,n,seedBase,tables}) {
  const labels={baseline:'原策略',rivals:'只换对手',allies:'只换队友',probe:'五家全换'};
  const row=(id,t)=>{
    const rate=count=>(count*100/n).toFixed(1)+'%';
    const change=t.wins-tables.baseline.wins;
    const delta=t.changed ? (change>0?'+':'')+change : '—';
    return `<tr><th scope="row">${labels[id]}</th><td>${rate(t.wins)}</td><td>${t.wins}</td><td>${delta}</td>
      <td>${t.first}</td><td>${t.opened}</td><td>${t.trapped}</td><td>${t.swept}</td></tr>`;
  };
  const roles=['rivals','allies','probe'];
  const max=Math.max(1,...roles.flatMap(id=>tables[id].changed.wins));
  const bars=roles.map(id=>{
    const {changed:{wins:[gain,loss],moves}}=tables[id];
    return `<div class="row"><b>${labels[id]}</b><div class="loss">${loss}<i style="width:${loss/max*72}%"></i></div>
      <div class="gain"><i style="width:${gain/max*72}%"></i>${gain}</div><a href="${id}.jsonl">${moves} 副</a></div>`;
  }).join('');
  const file=join(dir,'roles.html');
  writeFileSync(file,`<!doctype html><html lang="zh-Hans"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>齐鲁够级 · 同牌对照</title>
<style>${reviewStyle}
main{font-variant-numeric:tabular-nums}table{width:100%;border-collapse:collapse;text-align:right;white-space:nowrap}
th,td{padding:.62em .5em;border-bottom:1px solid var(--border)}
th:first-child{text-align:left}thead{background:var(--self)}tbody{background:var(--card)}
section{padding:1em 0;border-block:1px solid var(--border);background:var(--card)}
.row{display:grid;grid-template-columns:6em 1fr 1fr 6em;align-items:center;padding:.5em 1em}
.row div{display:flex;align-items:center;gap:.5em;font-weight:bold}
.loss{color:var(--red);justify-content:end;border-right:1px solid var(--border)}
.gain{color:var(--jade)}i{display:block;height:1em;background:currentColor}
.row:first-child .loss{padding-right:.55em}.row:first-child .gain{padding-left:.55em}
.row>:last-child{text-align:right}a{color:var(--jade);text-underline-offset:4px}
footer{display:flex;justify-content:space-between;gap:.4em;flex-wrap:wrap;font-size:14px;color:var(--fade)}
@media(max-width:640px){
  main{font-size:14px}thead{display:none}tbody{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;background:none}
  tr{padding:6px 10px;border:1px solid var(--border);background:var(--card)}td{padding:2px;border:none;display:flex;justify-content:space-between}
  td::before{content:attr(data-label);color:var(--fade)}th{display:block;text-align:left;padding:4px}
  .row{grid-template-columns:4.6em 1fr 1fr 4.6em;padding:.45em .2em}.row div{gap:.25em}i{max-width:52%}
}
</style>
<header><h1>同牌对照</h1><button id="theme">夜色</button></header>
<main><p>${level==='master'?'大师':'高手'} · ${n} 副　固定发牌、角色和首发，始终从激进打法的模拟玩家看胜负。</p>
<table><thead><tr><th>策略</th><th>联邦胜率</th><th>胜局</th><th>净增</th><th>头科</th><th>开点</th><th>被闷</th><th>先失三点</th></tr></thead>
<tbody>${Object.keys(labels).map(id=>row(id,tables[id])).join('')}</tbody></table>
<p>头科、开点、被闷按玩家个人计。先失三点指己方尚未开点，对面三人均已开点。</p>
<h2>同一副牌，谁改写了胜负</h2>
<section><div class="row"><b>策略</b><div class="loss">胜转负</div><div class="gain">负转胜</div><b>走法不同</b></div>${bars}</section>
<p>右侧数字可打开逐副记录。走法有变化的牌局里，只有部分改变了胜负。</p></main>
<footer><span>起始种子 ${seedBase}</span><a href="result.json">查看完整统计</a></footer>
<script>
${switchPaper}
for(const tr of document.querySelectorAll('tbody tr'))for(const td of tr.querySelectorAll('td'))
  td.dataset.label=document.querySelector('thead tr').cells[td.cellIndex].textContent;
</script></html>`);
  return file;
}
