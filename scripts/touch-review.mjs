import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewStyle, switchPaper } from './review-theme.mjs';

// Only join runs which tested the exact same pair of APKs, in the same order.
const [app,bench]=process.argv.slice(2);
assert(app && bench,'请指定 Android 手势和滑选计时两个验收目录');
const load=dir=>JSON.parse(readFileSync(join(dir,'result.json'),'utf8'));
const touch=load(app),timing=load(bench);
assert(touch.status==='PASS' && timing.status==='PASS');
assert(touch.previousApk && touch.apk && touch.previousApk!==touch.apk);
assert.deepEqual(timing.engines.map(e=>e.apk),[touch.previousApk,touch.apk]);
const [old,current]=timing.total;
assert.equal(old.samples,current.samples);
function photo(key,title) {
  const image=readFileSync(join(app,key+'.png'));
  assert(image.readUInt32BE(16)===840 && image.readUInt32BE(20)===1820);
  const y=Number(readFileSync(join(app,key+'.log'),'utf8').match(/y=(\d+)/)[1]);
  const paths=key.endsWith('history')?[[[118,y],[405,y],[495,y+94],[550,y+188]]]:
    key.endsWith('two')?[[[48,y],[241,y]],[[515,y],[693,y]]]:[];
  const lines=paths.map((points,i)=>{
    const color=i?'#cb4029':'#0c6861';
    return '<g stroke="'+color+'"><polyline fill="none" points="'+points.map(p=>p.join(',')).join(' ')+'" stroke-width="7"/>'+
      points.map(([x,y],n)=>'<circle cx="'+x+'" cy="'+y+'" r="'+(n===0?16:10)+'" fill="#fff9e9" stroke-width="6"/>').join('')+'</g>';
  }).join('');
  return '<figure><figcaption>'+title+'<strong>'+touch[key].ids.length+' 张</strong></figcaption>'+
    '<div class="shot"><div><img alt="'+title+'牌桌" src="data:image/png;base64,'+image.toString('base64')+'">'+
    '<svg aria-hidden="true" viewBox="0 0 840 1820">'+lines+'</svg></div></div></figure>';
}
function pair(key) {
  const before=touch['before-'+key].ids,now=touch[key].ids;
  const extra=before.filter(id=>!now.includes(id)).length,miss=now.filter(id=>!before.includes(id)).length;
  const delta=[extra?'多选 '+extra+' 张':'',miss?'漏选 '+miss+' 张':''].filter(Boolean).join('，');
  return '<section '+(key==='history'?'':'hidden')+'><p>'+
    (key==='two'?'第一根手指抬起后，第二根手指继续向右滑。':'同一次移动包含两个拐点，手指依次经过三行牌。')+
    (delta?'旧版'+delta+'。':'')+'</p><div class="pair">'+photo('before-'+key,'旧版')+photo(key,'新版')+'</div></section>';
}
const rows=[['row','横划'],['reverse','折返'],['cross','跨三行'],['wide','横屏'],['total','全部']].map(([key,label])=>{
  const times=key==='total'?timing.total:timing.summary.filter(s=>s.name===key);
  const [a,b]=times;
  assert(a.engine===undefined || (a.engine===0 && b.engine===1));
  return '<tr><th>'+label+'</th><td>'+a.samples+'</td><td>'+a.mean.toFixed(2)+'</td><td>'+b.mean.toFixed(2)+
    '</td><td>'+a.p95.toFixed(2)+' → '+b.p95.toFixed(2)+'</td></tr>';
}).join('');
const html=`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>六副牌滑选 · 齐鲁够级</title><style>${reviewStyle}
body{max-width:970px;font-variant-numeric:tabular-nums}
nav,aside,.pair,figcaption{display:flex;gap:12px;align-items:center}
nav{margin:20px 0 6px}nav button{flex:1}
button[aria-pressed=true]{color:var(--card);background:var(--ink);border-color:var(--ink)}
figure{margin:0;flex:1;min-width:0;border-radius:6px;overflow:hidden;background:var(--card);border:1px solid var(--border)}
figcaption{justify-content:space-between;padding:6px 14px}strong{color:var(--jade)}
.shot{position:relative;aspect-ratio:840/770;overflow:hidden}
.shot div{position:absolute;bottom:0;width:100%}
img,svg{width:100%;display:block}
svg{position:absolute;inset:0;filter:drop-shadow(0 0 4px white)}
body:not(.line) svg{display:none}
body.full .shot,section:last-child .shot{aspect-ratio:840/1820}
aside{justify-content:end;color:var(--fade);flex-wrap:wrap}
label{cursor:pointer}input{accent-color:var(--jade)}p{margin:8px 0}
table{background:var(--card);width:100%;border-collapse:collapse;text-align:right}
td,th{padding:5px 12px;border-bottom:1px solid var(--border)}
th:first-child{text-align:left}tbody td:nth-child(4){font-weight:bold;color:var(--jade)}
tbody tr:last-child{background:var(--self)}
@media(max-width:640px){nav,.pair{gap:6px}.pair{flex-direction:column;align-items:stretch}nav button{padding:6px 1px}td,th{padding:5px 2px;font-size:14px}body{font-size:15px}}
</style>
<header><h1>六副牌滑选</h1><button id="theme">夜色</button></header>
<nav><button aria-pressed="true">跨行</button><button aria-pressed="false">双指</button><button aria-pressed="false">取消与长按</button></nav>
<aside><label><input type="checkbox" id="line" checked>手指轨迹</label><label><input type="checkbox" id="full">完整牌桌</label></aside>
<main>${pair('history')}${pair('two')}
<section hidden><p>先选四张，再取消第二次滑选或长按看牌。两次松手后都保留原来的四张。</p>
<div class="pair">${photo('cancel','取消滑选')}${photo('hold','长按看牌')}</div></section></main>
<h2>每次移动的处理时间 <small>毫秒</small></h2>
<table><thead><tr><th>手势</th><th>次数</th><th>旧版均值</th><th>新版均值</th><th>旧版 → 新版 P95</th></tr></thead>
<tbody>${rows}</tbody></table>
<p><small>Android 15 模拟器 · ARM64 · 两版使用相同输入。计时覆盖游戏脚本和 Rust 解析，不含系统触摸分发、绘制和屏幕显示。</small></p>
<script>${switchPaper}
const nav=[...document.querySelectorAll('nav button')],sections=[...document.querySelectorAll('section')];
nav.forEach((b,i)=>b.onclick=()=>{
  nav.forEach((n,j)=>n.setAttribute('aria-pressed',i===j));
  sections.forEach((s,j)=>s.hidden=i!==j);
  document.querySelector('aside').style.display=i===2?'none':'';
});
for(const name of ['line','full']){
  const field=document.getElementById(name);
  field.onchange=()=>document.body.classList.toggle(name,field.checked);
  field.onchange();
}
</script></html>`;
const page=join(app,'touch.html');
writeFileSync(page,html);
console.log(page);
