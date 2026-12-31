import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewStyle, switchPaper } from './review-theme.mjs';

// Each plot uses the same time scale. Keep it independent of the sample count
// so that the tallest bar on a quiet run still reads as one 60 Hz frame.
export function writeMotionReview(dir, runs, summary) {
  const max = Math.max(50, ...runs.map(run => run.max));
  const page = join(dir, 'motion.html');
  const names = summary.map(s=>s.title);
  const groups = summary.map(s=>runs.filter(r=>r.name===s.name));
  const markup = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>动画采样 · 齐鲁够级</title>
<style>${reviewStyle}
body{max-width:850px;font-variant-numeric:tabular-nums}
button{min-height:36px}
nav{display:flex;gap:6px;margin:20px 0 12px}
nav button{flex:1;padding:4px}
button[aria-pressed=true]{background:var(--ink);color:var(--card);border-color:var(--ink)}
.legend,.stats,.selection{display:flex;justify-content:space-between;align-items:center;gap:4px;flex-wrap:wrap}
.legend,.stats,footer{color:var(--fade);font-size:14px}
article{background:var(--card);border:1px solid var(--border);border-radius:6px;margin:10px 0;padding:12px 18px}
strong{color:var(--ink);font-size:17px}
figure{margin:8px 0 14px;position:relative;display:flex;align-items:end;height:64px;border-bottom:1px solid var(--border)}
figure i{position:relative;flex:1;min-width:0;background:var(--jade);opacity:.7;box-shadow:inset -1px 0 var(--card)}
figure i.slow{background:var(--red);opacity:1;box-shadow:0 0 0 .5px var(--red)}
figure i.act::after,.key::before{content:"";display:inline-block;background:var(--fade);width:5px;height:5px;transform:rotate(45deg)}
figure i.act::after{position:absolute;bottom:-9px;left:calc(50% - 2.5px)}
.key::before{margin:0 6px 3px 0}
figure::before{content:"";position:absolute;inset:auto 0 ${2500/max}%;border-top:1px dashed var(--fade);z-index:1}
figure i.current{outline:2px solid var(--ink);opacity:1;z-index:2}
input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:crosshair;margin:0;z-index:3;appearance:none}
input::-webkit-slider-thumb{appearance:none;width:1px;height:100%}
input::-moz-range-thumb{width:1px}
figure:focus-within{outline:2px solid var(--border);outline-offset:3px}
output{font-size:15px;display:flex;gap:0 18px;flex-wrap:wrap}
.selection button{font-size:14px;padding:0 10px}
.selection button:disabled{opacity:.55;cursor:default}
.selection{min-height:36px}
.slow{color:var(--red)}
footer{margin-top:16px}
@media(max-width:520px){
  article{padding:10px}
  .stats{display:grid;grid-template-columns:1fr auto}
  .selection{align-items:flex-start}
  output{display:grid;line-height:1.4;font-size:14px;min-height:2.8em;align-content:center}
  figure{height:48px}
  figure i:not(.slow){box-shadow:none;opacity:.55}
}
</style>
<header><h1>动画采样</h1><button id="theme"></button></header>
<nav aria-label="牌例">${names.map(name=>'<button>'+name+'</button>').join('')}</nav>
<div class="legend"><span>帧间隔 · 毫秒</span><span class="key">操作</span><span class="slow">长帧 &gt; 25 ms</span></div>
<main></main>
<footer>经典牌桌 · 390 × 844 · 浏览器 CPU 四倍降速<br>回调耗时从操作触发算到下一次动画回调，包含浏览器调度时间。</footer>
<template>
  <article>
    <div class="stats"></div>
    <figure><input type="range" min="1" value="1"></figure>
    <div class="selection"><output></output><button>下个长帧</button></div>
  </article>
</template>
<script>
${switchPaper}
const groups=${JSON.stringify(groups).replaceAll('<','\\u003c')};
const tabs=[...document.querySelectorAll('nav button')];
function show(index){
  tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',String(i===index)));
  const main=document.querySelector('main');
  main.replaceChildren();
  groups[index].forEach((run,i)=>{
    const article=document.querySelector('template').content.firstElementChild.cloneNode(true);
    const {frames,actions,p95,slow}=run;
    const plot=article.querySelector('figure'), slider=plot.querySelector('input');
    const next=article.querySelector('button'), info=article.querySelector('output');
    const title='第 '+(i+1)+' 轮';
    article.querySelector('.stats').innerHTML='<strong>'+title+'</strong><span>首次间隔 '+frames[0]+'</span><span>P95 '+p95+'</span><span>长帧 '+slow+' / '+frames.length+'</span>';
    slider.max=frames.length;
    slider.setAttribute('aria-label',title+'帧间隔');
    const bars=frames.map((ms,n)=>{
      const bar=document.createElement('i');
      bar.style.height=ms*100/${max}+'%';
      if(ms>25)bar.className='slow';
      if(actions.some(a=>a.interval===n+1))bar.classList.add('act');
      plot.append(bar);
      return bar;
    });
    function inspect(interval) {
      slider.value=interval;
      next.disabled=slow===1 && frames[interval-1]>25;
      const action=actions.findIndex(a=>a.interval===interval);
      const detail=action<0?'':'操作 '+(action+1)+' · 回调 '+actions[action].callbackMs+' ms';
      info.innerHTML='<span>第 '+interval+' 帧 · '+frames[interval-1]+' ms</span> <span>'+detail+'</span>';
      slider.setAttribute('aria-valuetext',info.textContent);
      bars.forEach((bar,n)=>bar.classList.toggle('current',n===interval-1));
    }
    slider.oninput=()=>inspect(+slider.value);
    next.hidden=!slow;
    next.onclick=()=>{
      const later=frames.findIndex((ms,n)=>ms>25 && n>=+slider.value);
      inspect(1+(later<0?frames.findIndex(ms=>ms>25):later));
    };
    inspect(1);
    main.append(article);
  });
}
tabs.forEach((tab,i)=>tab.onclick=()=>show(i));
show(0);
</script></html>`;
  writeFileSync(page, markup);
  return page;
}
