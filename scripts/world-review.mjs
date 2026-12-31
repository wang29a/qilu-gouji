import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRESET_SHANDONG_BIESAN as rules, RANK_DISPLAY, RANK_LABELS } from '../packages/shared/src/index.ts';
import { createDeckForMode } from '../packages/engine/src/deck.ts';
import { describe } from './alternate-deals.mjs';
import { reviewStyle, switchPaper } from './review-theme.mjs';

const style=reviewStyle+`
:root{--shadow:#6546130d;--wash:#c8a26414}
:root.night{--shadow:#0002;--wash:#c2e6d307}
body{min-height:100vh;background:radial-gradient(ellipse at 88% 0,var(--wash),transparent 60%),var(--bg)}
select,button{min-height:40px;touch-action:manipulation;font:inherit}
select{color:var(--ink);background:var(--card);padding:4px 10px;border:1px solid var(--border);border-radius:4px;min-width:0;flex:1;cursor:pointer}
button:disabled{cursor:default;opacity:.45}
button:enabled:hover,button[aria-pressed=true]{background:var(--self);border-color:var(--jade)}
:focus-visible{outline:2px solid var(--jade);outline-offset:3px}
nav,.row,.hands,.modes,.head{display:flex;gap:10px;align-items:center}
.head{justify-content:space-between;flex-wrap:wrap;gap:4px}
nav{margin:18px 0 12px}nav button,.pager button{padding:2px 14px;font:22px/1 system-ui}
section,article{border:1px solid var(--border);box-shadow:0 4px 14px var(--shadow);border-radius:5px;background:var(--card);padding:clamp(12px,2vw,20px)}
section{border-top:3px double var(--border)}
h2{margin:0;font-size:22px}.jade{color:var(--jade)}.red{color:var(--red)}
.hands{margin:10px 0;gap:14px}.hands b{flex:0 0 4em;font-size:15px}
.cards{display:flex;flex-wrap:wrap;gap:3px}i{font:700 17px/35px Georgia,serif;min-width:26px;padding:0 3px;border:1px solid var(--border);background:var(--bg);text-align:center;border-radius:4px;box-shadow:0 2px var(--shadow)}
i.joker{font-size:14px}
details{border-top:1px solid var(--border);padding-top:8px}
summary{cursor:pointer;width:fit-content;color:var(--fade);font-size:15px;line-height:30px}
.modes{margin:18px 0 10px;gap:6px}.modes button{flex:1;padding:4px}
#filters{display:flex;flex-wrap:wrap;gap:5px}
#filters button{padding:4px 9px;flex:auto;font-size:15px}
#filters button b{margin-left:6px;font-variant-numeric:tabular-nums}
#note{margin:6px 0 12px;font-size:14px}
.pager{margin:12px auto;justify-content:center}.pager span{min-width:6.2em;text-align:center;font-variant-numeric:tabular-nums}
.board{display:grid;grid-template-columns:1fr 1fr;gap:14px}
article{min-width:0}article strong{font-size:clamp(20px,2.5vw,27px)}article p{margin:0 0 9px}
article .head b{font-size:18px}
.line{display:grid;grid-template-columns:4.3em 1fr;gap:4px;font-size:15px;border-top:1px solid var(--wash);padding:5px 0}
.line.first,.line.actor{color:var(--jade);font-weight:700}.line.first{border-top:1px solid var(--border);margin-top:8px}
.diff{color:var(--red);font-size:14px;background:var(--wash);padding:5px 8px}.line.changes{background:var(--self);padding-left:4px}
#sides[hidden],.modes[hidden],.row[hidden],#filters[hidden]{display:none}
#empty{text-align:center;min-height:110px;padding:32px 0;color:var(--fade);border:1px dashed var(--border)}
footer{font-size:14px;margin-top:18px;color:var(--fade)}
@media(max-width:600px){
nav,.board{gap:7px}.hands{gap:4px}.hands b{flex-basis:3.6em}
nav button,.pager button{padding:0 10px}select{font-size:15px;padding:4px}
article{padding:10px}article .head{display:block}article .head b{display:block;font-size:16px}
.line{display:block;font-size:14px}.line span{display:block}.line span:first-child{color:var(--fade);font-size:13px}
article p{font-size:14px}#filters button{padding:4px 6px;font-size:14px}
#filters button:first-child{flex-basis:100%}#filters button:not(:first-child){flex-basis:44%}
}
`;

function interactive({positions,rank,finish,labels}) {
  const $=id=>document.getElementById(id);
  const node=(tag,text,cls='')=>{
    const el=document.createElement(tag);
    el.className=cls;
    el.textContent=text;
    return el;
  };
  const button=(label,selected,act)=>{
    const el=node('button',label);
    el.setAttribute('aria-pressed',String(selected));
    el.onclick=act;
    return el;
  };
  const modes={actual:'原局',random:'随机分',grouped:'整组分',exact:'穷举'};
  const filters=[['','全部'],['01','仅旧版胜'],['10','仅新版胜'],['11','都赢'],['00','都输']];
  const reasons={screen:'烧牌条件不符',lostBurn:'少了烧牌机会',newBurn:'多了烧牌机会',burnSeat:'烧牌人变化',order:'次序变化',event:'事件变化'};
  const verdict=t=>t.lines.map(l=>Number(l.winner===row.team)).join('');
  const predict=!!positions[0].trials[0].forecast;
  let row,mode,filter,index,visible;
  function hand(label,cards,cls='') {
    const el=node('div','','hands'),stack=node('div','','cards');
    el.append(node('b',label,cls),stack);
    for(const r of cards) stack.append(node('i',rank[r],r==='BJ'?'joker red':r==='SJ'?'joker':''));
    return el;
  }
  function showLine(line,j) {
    const article=node('article',''),head=node('div','','head');
    const win=line.winner===row.team;
    const crew=[0,2,4].map(d=>(row.seat+d)%6);
    const score=crew.reduce((s,i)=>s+line.ranks[i],0);
    article.append(node('small',j?'旧版':'新版'),head);
    head.append(node('strong',row.plays[j]),node('b',(win?'联邦胜':'联邦负')+' · '+score,win?'jade':'red'));
    const standing=node('p','');
    for(const s of crew){
      const who=node('span',row.names[s]+' '+finish[line.ranks[s]]+(line.traps[s]!=null?'（闷）':''));
      standing.append(who,document.createTextNode('　'));
    }
    article.append(standing);
    if(line.diff)article.append(node('div',line.diff,'diff'));
    line.moves.forEach(([s,text,changes],i)=>{
      const el=node('div','','line'+(!i?' first':s===row.seat?' actor':''));
      if(changes)el.classList.add('changes');
      el.append(node('span',row.names[s]),node('span',labels[text]));
      article.append(el);
    });
    return article;
  }
  function showTrial(offset=0){
    index+=offset;
    const trial=visible[index];
    $('empty').hidden=!!trial;
    $('sides').hidden=!trial;
    $('pager').hidden=!trial || mode==='actual';
    $('hidden').hidden=!trial;
    $('prev').disabled=index<=0;
    $('next').disabled=index+1>=visible.length;
    $('sample').textContent=trial?(index+1)+' / '+visible.length:'';
    $('others').replaceChildren();
    $('sides').replaceChildren();
    $('choice').hidden=!trial?.forecast;
    if(!trial)return;
    for(const [s,cards] of trial.hands.entries()) {
      if(s===row.seat || !cards.length)continue;
      $('others').append(hand(row.names[s],cards,s%2===row.team?'jade':'red'));
    }
    function display(quick){
      const lines=quick?trial.forecast:trial.lines;
      $('played').setAttribute('aria-pressed',String(!quick));
      $('quick').setAttribute('aria-pressed',String(quick));
      $('sides').replaceChildren(showLine(lines[1],1),showLine(lines[0],0));
    }
    $('quick').disabled=!!trial.forecast?.includes(null);
    $('quick').textContent=$('quick').disabled?'推演未完':'快速推演';
    $('quick').onclick=()=>display(true);
    $('played').onclick=()=>display(false);
    display(false);
  }
  function chooseMode(name,code='') {
    mode=name;
    filter=code;
    index=0;
    const group=row.groups.find(g=>g.mode===mode);
    const tests=row.trials.filter(t=>t.mode===mode);
    visible=filter?tests.filter(t=>verdict(t)===filter):tests;
    const options=['actual',...row.groups.map(g=>g.mode)];
    $('modes').replaceChildren(...options.map(m=>button(modes[m],mode===m,()=>chooseMode(m))));
    $('filters').hidden=!group;
    $('filters').replaceChildren();
    $('note').textContent=predict?'朱字标出首次分歧，箭头从快速推演指向大师续打。':'只换第一手，之后六家统一用新版续打。';
    if(group){
      for(const [k,label] of filters) {
        const count=k?group.tally[k]:group.kept;
        const b=button(label,k===filter,()=>chooseMode(mode,k));
        b.append(node('b',count));
        b.disabled=!count;
        $('filters').append(b);
      }
      const parts=['保留 '+group.kept+' / '+group.attempts+' 组','余牌组合 '+group.distinctRanks+' 种'];
      for(const [key,val] of Object.entries(group.reasons))parts.push(reasons[key]+' '+val.count);
      $('note').textContent=parts.join('　');
    }
    showTrial();
  }
  function open(i) {
    row=positions[i]??positions[0];
    $('position').value=String(row.seed);
    $('back').disabled=row===positions[0];
    $('forward').disabled=row===positions.at(-1);
    $('title').textContent=row.names[row.seat]+(row.response?' 应牌':' 领牌');
    $('info').textContent='第 '+row.step+' 手　'+row.active+' 家在场　'+(row.swing?'胜负未定':'胜负已定');
    $('own').replaceChildren(hand('手牌',row.actorHand));
    if(row.response)$('own').append(hand(row.names[row.owner],row.last,row.owner%2===row.team?'jade':'red'));
    $('hidden').open=false;
    chooseMode('actual');
  }
  function locate(){
    const i=positions.findIndex(r=>String(r.seed)===location.hash.slice(1));
    open(Math.max(0,i));
  }
  const select=$('position');
  const groups=['原局仅旧版胜','原局仅新版胜','两种走法各有胜局','仅一方有独胜样本','两路胜负一致','胜负已定','无可用样本'];
  function category(r) {
    if(r.actual==='01')return 0;
    if(r.actual==='10')return 1;
    if(!r.groups.some(g=>g.kept))return 6;
    if(!r.swing)return 5;
    const gain=r.groups.some(g=>g.tally['10']),loss=r.groups.some(g=>g.tally['01']);
    return gain && loss?2:gain || loss?3:4;
  }
  const misses=r=>r.trials[0].forecast?.some((line,j)=>line && line.winner!==r.trials[0].lines[j].winner);
  if(predict)groups.unshift('原局胜负与推演不同');
  const section=r=>predict?(misses(r)?0:category(r)+1):category(r);
  positions.sort((a,b)=>section(a)-section(b));
  for(const [i,label] of groups.entries()){
    const matches=positions.filter(r=>section(r)===i);
    if(!matches.length)continue;
    const group=node('optgroup','');
    group.label=label+' · '+matches.length;
    select.append(group);
    for(const r of matches)group.append(new Option((select.length+1)+' / '+positions.length+'　'+r.names[r.seat]+' · '+r.seed,r.seed));
  }
  select.onchange=()=>{location.hash=select.value;};
  window.onhashchange=locate;
  function change(dir){
    const to=positions[select.selectedIndex+dir];
    if(to)location.hash=String(to.seed);
  }
  $('back').onclick=()=>change(-1);
  $('forward').onclick=()=>change(1);
  $('prev').onclick=()=>showTrial(-1);
  $('next').onclick=()=>showTrial(1);
  document.onkeydown=e=>{
    if(e.altKey || e.metaKey || e.ctrlKey || e.target===select)return;
    const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
    if(!d)return;
    e.preventDefault();
    if(mode==='actual')change(d);
    else if(index+d>=0 && index+d<visible.length)showTrial(d);
  };
  locate();
}

export function writeWorldReview(dir,rows,config,forecasts) {
  const deck=new Map(createDeckForMode(rules).map(c=>[c.id,c]));
  const words=new Map();
  function label(action){
    const name=describe(action,action.cardIds?.map(id=>deck.get(id))??[]);
    if(!words.has(name))words.set(name,words.size);
    return words.get(name);
  }
  const positions=rows.map(row=>{
    const {trials}=JSON.parse(readFileSync(join(dir,'deal-'+row.i+'.json'),'utf8'));
    return {...row,response:!!row.last?.length,
      trials:trials.map(({mode,hands,lines},i)=>{
        const quick=forecasts?.get(row.i)[i];
        function compact(line,other,isForecast=false){
          if(!line)return null;
          const moves=line.moves.map(([s,a])=>[s,label(a)]);
          const j=other?moves.findIndex(([s,n],k)=>{
            const ref=other.moves[k];
            return !ref || s!==ref[0] || n!==label(ref[1]);
          }):-1;
          let diff;
          if(j>=0){
            const ref=other.moves[j];
            if(ref)label(ref[1]);
            const names=[...words.keys()];
            const steps=[names[moves[j][1]],ref?names[label(ref[1])]:'已结算'];
            diff='第 '+(row.step+j)+' 手 · '+row.names[moves[j][0]]+' '+(isForecast?steps:steps.reverse()).join(' → ');
          }
          return {...line,diff,moves:moves.flatMap(([s,n],k)=>
            k && line.moves[k][1].type==='PASS' && k!==j?[]:[[s,n,k===j]])};
        }
        return {mode,hands:hands.map(h=>h.map(id=>deck.get(id).rank)),
          lines:lines.map((l,j)=>compact(l,quick?.[j])),forecast:quick?.map((l,j)=>compact(l,lines[j],true))};
      })};
  });
  const payload=JSON.stringify({positions,rank:RANK_DISPLAY,finish:RANK_LABELS,labels:[...words.keys()]}).replaceAll('<','\\u003c');
  const title=forecasts?'推演对照':'换暗牌';
  const page=join(dir,title+'.html');
  writeFileSync(page,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>齐鲁够级 · ${title}</title><style>${style}</style>
<header><h1>${title}</h1><button id="theme"></button></header>
<nav><button id="back" aria-label="上一手">‹</button><select id="position" aria-label="选牌局"></select><button id="forward" aria-label="下一手">›</button></nav>
<section><div class="head"><h2 id="title"></h2><small id="info"></small></div>
<div id="own"></div>
<details id="hidden"><summary>看其余手牌</summary><div id="others"></div></details></section>
<div id="modes" class="modes"></div><div id="filters"></div><p id="note"></p>
<div class="row pager" id="pager"><button id="prev" aria-label="上一组">‹</button><span id="sample" aria-live="polite"></span><button id="next" aria-label="下一组">›</button></div>
<div class="modes" id="choice" hidden><button id="played">大师续打</button><button id="quick">快速推演</button></div>
<div id="sides" class="board"></div><div id="empty" hidden>无可用样本</div>
<footer>${config.level==='master'?'大师':'高手'} · 旧版与新版只换第一手，${forecasts?'青底标出首次分歧。筛选按大师续打结算。':'后续省略过牌。'}联邦三家名次和不超过 10 获胜。整组分优先保留同点数的牌。样本只用于比较走法，不能估算实战胜率。</footer>
<script>${switchPaper}\n;(${interactive.toString()})(${payload});</script></html>`);
  return page;
}
