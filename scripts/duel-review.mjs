import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RANK_DISPLAY, RANK_WEIGHT, RANK_LABELS } from '../packages/shared/src/index.ts';
import { trickCardLabel } from '../packages/table/src/tableLabels.ts';
import { reviewStyle, switchPaper } from './review-theme.mjs';

const label=move=>move==='过'?'过牌':trickCardLabel(move.split(',').map(rank=>({rank})));
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

const verdict=score=>({2:'能闷',1:'先走','-1':'后走','-2':'被闷'})[score];

function hand([,cards,name]) {
  const ranks=cards.split(',').sort((a,b)=>RANK_WEIGHT[b]-RANK_WEIGHT[a]);
  return `<div class="hand"><b>${escape(name)}</b><div>${ranks.map(r=>
      `<i class="${r==='BJ'?'joker red':r==='SJ'?'joker':''}">${RANK_DISPLAY[r]}</i>`).join('')}</div></div>`;
}

function position(row) {
  const ways=row.winning;
  const columns=row.scores?[['old','旧大师'],['master','新大师']]:[['old','旧高手'],['expert','高手'],['master','大师']];
  const plays=columns.map(([key,title])=>{
    const play=row.plays[key],wins=ways.includes(play);
    const result=row.scores?verdict(row.scores[play]):wins?'能赢':ways.length?'漏招':'无胜招';
    return `<section><small>${title}</small><strong>${label(play)}</strong>
      <b class="${wins?'jade':ways.length?'red':''}">${result}</b></section>`;
  });
  function group(title,moves,tone='jade') {
    if (!moves.length) return '';
    return `<div class="ways ${tone}"><b>${title}</b><div>${moves.map(move=>`<span>${label(move)}</span>`).join('')}</div></div>`;
  }
  const outcomes=row.scores?[2,1,-1,-2].map(score=>group(verdict(score),
    Object.keys(row.scores).filter(key=>row.scores[key]===score),score===-2?'red':score===row.scores[ways[0]]?'jade':'')).join(''):group('胜招',ways);
  const title=escape(row.hands.find(h=>h[0]===row.seat)[2]);
  return `<article data-seed="${row.seed}">
    <div class="bar"><h2>${title}${row.last?' · 桌上'+label(row.last):' 领牌'}</h2><small>第 ${row.step+1} 手</small></div>
    ${row.hands.slice().sort(([a],[b])=>Number(b===row.seat)-Number(a===row.seat)).map(hand).join('')}
    <div class="plays">${plays.join('')}</div>
    ${outcomes}
    <small class="seed">牌序 ${row.seed}</small></article>`;
}

export function writeDuelReview(dir,rows,summary) {
  const traps=!!rows[0]?.scores;
  const heading=traps?'闷牌复核':'残局复核';
  const input=rows.map(row=>({
    force:traps && row.scores[row.winning[0]]===2 && Object.keys(row.scores).length>row.winning.length,
    avoid:traps && row.scores[row.winning[0]]===-1 && Object.keys(row.scores).length>row.winning.length,
    old:row.winning.length>0 && !row.winning.includes(row.plays.old),
    missed:row.winning.length>0 && ['expert','master'].some(k=>row.plays[k]&&!row.winning.includes(row.plays[k])),
    html:position(row),
  }));
  const filterLabels=traps?{force:'能闷',avoid:'可避闷'}:{old:'旧版漏招',missed:'新版漏招'};
  const intro=`${summary.deals} 局 · ${rows.length} 手 · ${summary.winnable} 手${traps?'能先走':'可赢'}`;
  const note=traps?'双方先争名次，再看能否闷牌。':'胜招按对手最强应对计算。';
  return writeReview(dir,{heading,intro,note,input,filterLabels,columns:traps?2:3});
}

// Actual continuations from two games, as distinct from optimal replies
// in the small-hand oracle. Show the same player in both columns.
export function writeTeamReview(dir,rows,meta,totals,single=false) {
  if(!single && meta.isolated) writeTeamReview(dir,rows,meta,totals,true);
  const heading=single?'只换一手':'换边复盘';
  const input=rows.map(({i,seat,active,step,seed,last,names,owner,sides:paired,isolated})=>{
    const sides=single?isolated:paired;
    const [next,old]=sides;
    const playName=escape(active.find(([id])=>id===seat)[2]);
    const rival=active.length===2?active.find(([id])=>id!==seat)[0]:null;
    const avoid=rival!==null && old.traps[seat]===rival && next.traps[seat]===null;
    const force=rival!==null && old.traps[rival]===null && next.traps[rival]===seat;
    const header=`<div class="bar"><h2>${last?escape(names[owner])+' · '+label(last.join(',')):playName+'领牌'}</h2><small>第 ${step} 手</small></div>`;
    const [mine,...rest]=[...active].sort(([a],[b])=>Number(b===seat)-Number(a===seat)).map(([id,cards,name])=>hand([id,cards.join(','),name]));
    const hands=mine+(active.length>2?`<details class="others"><summary>其余手牌</summary>${rest.join('')}</details>`:rest.join(''));
    const columns=[old,next].map((s,i)=>{
      const trapped=s.traps[seat]!=null;
      const trap=s.traps.some((by,id)=>by===seat && active.some(([p])=>p===id));
      const escaped=!trapped && sides[i].traps[seat]!==null;
      const result=trapped?'被闷':trap?'闷牌':escaped?'避闷':'';
      const team=[seat,(seat+2)%6,(seat+4)%6];
      const sum=team.reduce((n,id)=>n+s.ranks[id],0);
      const places=team.map(id=>{
        const change=s.ranks[id]-sides[i].ranks[id];
        return `<div data-seat="${id}" class="place ${change?(change<0?'jade':'red'):''}"><span>${escape(names[id])}</span><b>${RANK_LABELS[s.ranks[id]]}</b></div>`;
      }).join('');
      return `<section><small>${i?'新版':'旧版'}</small><strong>${escape(s.line[0].play)}</strong>
        <small class="${s.winner===seat%2?'jade':'red'}">${s.winner===seat%2?'联邦胜':'联邦负'} · ${sum}${result?' · '+result:''}</small>
        <div class="roster">${places}</div></section>`;
    }).join('');
    const lines=[old,next].map(s=>`<div>${s.line.map(move=>
      `<div class="turn ${move.seat===seat?'jade':''}"><small>${escape(move.name)}</small><b>${escape(move.play)}</b></div>`).join('')}
      </div>`).join('');
    const html=`<article data-seed="${seed}">${header}${hands}<div class="plays">${columns}</div>
      <details class="continuation"><summary>后续出牌</summary><div class="lines">${lines}</div></details><small class="seed">牌序 ${seed}</small></article>`;
    const turn=next.winner!==old.winner;
    return {i,avoid,force,gain:turn&&next.winner===seat%2,loss:turn&&old.winner===seat%2,html};
  });
  const record=totals.wins[0]===totals.wins[1]?`两版各胜 ${totals.wins[0]} 局`:`新版 ${totals.wins[0]} 胜 · 旧版 ${totals.wins[1]} 胜`;
  const intro=single?`${rows.length} 副 · 分歧后六家均用新版`:record;
  const note=(single?'':`${meta.n} 副中有 ${rows.length} 副出法不同。`)+'联邦三人名次相加，合计小的一方胜。';
  const filterLabels={loss:'转负',gain:'转胜',avoid:'避闷',force:'闷牌'};
  const link=meta.isolated && (single?'index.html':'single.html');
  return writeReview(dir,{heading,intro,note,input,filterLabels,columns:2,single,link});
}

function writeReview(dir,{heading,intro,note,input,filterLabels,columns,single,link}) {
  const filters=Object.entries(filterLabels).map(([key,name])=>
    `<button data-filter="${key}">${name} ${input.filter(r=>r[key]).length}</button>`).join('');
  const path=join(dir,single?'single.html':'index.html');
  writeFileSync(path,`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading} · 齐鲁够级</title>
<style>${reviewStyle}
body{max-width:840px}.bar,nav,.pages,.filters{display:flex;align-items:center;gap:8px}
button{font:inherit;cursor:pointer;padding:5px 14px;min-height:40px}button[aria-pressed=true]{background:var(--ink);color:var(--card);border-color:var(--ink)}
button:disabled{opacity:.55;cursor:default}.bar,nav{justify-content:space-between;flex-wrap:wrap}
p{font-size:15px}nav{margin:20px 0 12px}.pages{margin-left:auto}output{min-width:78px;text-align:center;font-variant-numeric:tabular-nums}
article{padding:clamp(14px,3vw,28px);background:var(--card);border:1px solid var(--border);outline:1px solid var(--border);outline-offset:-5px;border-radius:10px}
h2{margin:0}.bar{padding-bottom:12px;border-bottom:1px solid var(--border)}
.hand,.ways{display:grid;grid-template-columns:5em 1fr;align-items:center;margin-top:15px}
.hand div,.ways div{display:flex;flex-wrap:wrap;gap:4px}
i{font:bold 21px/1.1 Georgia,serif;min-width:1.56em;height:2.1em;display:grid;place-content:center;border:1px solid var(--border);border-radius:5px;background:var(--bg)}
i.joker{font:700 16px/1.12 'Songti SC',serif;writing-mode:vertical-rl;height:44px;width:33px;letter-spacing:1px}.jade{color:var(--jade)}.red{color:var(--red)}
.plays{display:grid;grid-template-columns:repeat(${columns},1fr);background:var(--bg);padding:12px 0;margin-top:20px}
section{display:grid;grid-template-rows:auto 1fr auto;text-align:center;padding:0 4px;overflow-wrap:anywhere}
section+section{border-left:1px solid var(--border)}strong{align-self:center;font-size:clamp(17px,3vw,23px)}
.ways span{margin-right:.7em}.seed{display:block;text-align:right;font-size:13px;margin-top:10px}
details{margin-top:16px}summary{cursor:pointer;min-height:40px;line-height:40px;color:var(--jade)}
.lines{display:grid;grid-template-columns:1fr 1fr;gap:16px;text-align:center}
.turn{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;padding:6px 0;border-bottom:1px solid var(--border)}
.turn b{overflow-wrap:anywhere}
.roster{padding:6px clamp(1px,2vw,28px) 0}
.others{margin:6px 0 -14px}
.place{display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:3px}
.place span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.place b{flex:none}
#alternate{color:var(--jade);white-space:nowrap;text-underline-offset:4px}
@media(max-width:520px){
i{font-size:18px;min-width:28px;height:40px}.hand div{gap:3px}i.joker{font-size:15px;width:28px;height:40px}
button{padding:4px 10px}.hand,.ways{grid-template-columns:1fr;gap:4px}.filters,.pages{justify-content:space-between;width:100%}.filters{gap:4px;flex-wrap:wrap}.filters button{flex:auto;padding:5px 2px;font-size:15px}}
</style>
<header><h1>${heading}</h1><button id="theme"></button></header>
<div class="bar"><p>${intro}</p>${link?`<a id="alternate" href="${link}">${single?'换边复盘':'只换一手'} →</a>`:''}</div>
<nav><div class="filters">${filters}
<button data-filter="all">全部</button></div>
<div class="pages"><button id="back">上一手</button><output></output><button id="next">下一手</button></div></nav>
<main></main><p>${note}</p>
<script>${switchPaper}
const rows=${JSON.stringify(input).replaceAll('<','\\u003c')};
const filters=[...document.querySelectorAll('[data-filter]')],back=document.querySelector('#back'),next=document.querySelector('#next');
let current=[],index=0;
const alternate=document.querySelector('#alternate');
const [paper,deal]=location.hash.slice(1).split('-');
function sync() {
  if(alternate)alternate.hash=(document.documentElement.classList.contains('night')?'night':'day')+(current.length?'-'+current[index].i:'');
}
if(alternate){
  if(paper==='night'||paper==='day')mode(paper==='night');
  toggle.addEventListener('click',sync);
  sync();
}
function show(i) {
  if(!current.length) {
    back.disabled=next.disabled=true;
    document.querySelector('output').textContent='0 / 0';
    document.querySelector('main').textContent='两版出牌相同';
    return;
  }
  index=(i+current.length)%current.length;
  sync();
  document.querySelector('main').innerHTML=current[index].html;
  document.querySelector('output').textContent=(index+1)+' / '+current.length;
  back.disabled=next.disabled=current.length<2;
}
for (const button of filters) {
  const key=button.dataset.filter;
  button.disabled=key!=='all'&&!rows.some(r=>r[key]);
  button.onclick=()=>{
    for (const item of filters) item.setAttribute('aria-pressed',String(item===button));
    current=key==='all'?rows:rows.filter(r=>r[key]);
    show(0);
  };
}
back.onclick=()=>show(index-1);
next.onclick=()=>show(index+1);
document.onkeydown=e=>{
  if(e.key==='ArrowLeft')back.click();
  if(e.key==='ArrowRight')next.click();
};
(filters[1].dataset.filter==='missed'&&!filters[1].disabled?filters[1]:filters.find(b=>!b.disabled)).click();
const resume=alternate?rows.findIndex(r=>r.i===Number(deal)):-1;
if(resume>=0){filters.at(-1).click();show(resume);}
</script></html>`);
  return path;
}
