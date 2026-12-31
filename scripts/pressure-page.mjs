import assert from 'node:assert/strict';
import { existsSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { RANK_LABELS } from '../packages/shared/src/index.ts';
import { reviewStyle,switchPaper } from './review-theme.mjs';

const names={usual:'原打法',lead:'领牌争点',reply:'跟牌施压',both:'两者并用'};
const pairs={lead:['usual','lead'],reply:['usual','reply'],both:['usual','both'],extraLead:['reply','both'],extraReply:['lead','both']};
const fields=['opened','first','won','trapped','swept','against'];
const pct=(count,n)=>(count*100/n).toFixed(1)+'%';

function html({level,n,scores,comparisons,examples}) {
  const data=JSON.stringify({names,pairs,comparisons,examples,RANK_LABELS}).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>争点复盘 · 齐鲁够级</title><style>${reviewStyle}
body{font-variant-numeric:tabular-nums;padding-top:22px;max-width:990px}
header{border-bottom:3px double var(--border);padding:0 0 12px;gap:8px}
h1{margin-right:auto}header small{white-space:nowrap}
table{border-collapse:collapse;width:100%;margin:12px 0 20px;text-align:center}
th,td{padding:6px 3px;border-bottom:1px solid color-mix(in srgb,var(--border) 55%, transparent)}
thead{font-size:14px;color:var(--fade)}th:first-child{text-align:left}td small{font-size:13px;margin-left:5px}
tr.active{background:var(--self);color:var(--jade)}
select{border:1px solid var(--border);border-radius:4px;padding:.35em .6em;background:var(--card);color:var(--ink);font:inherit;max-width:100%}
.line,nav,.hand,.moves,.path{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.line{gap:10px 20px}.line strong{font-size:19px}#balance{margin-left:auto}
.good{color:var(--jade)}.bad{color:var(--red)}
#defense{font-size:15px;margin:10px 0 14px}#defense:empty{display:none}
nav{margin:14px 0 10px}nav select{margin-right:auto}button:disabled{opacity:.45;cursor:default}
button:hover:enabled,select:hover{border-color:var(--jade)}nav button{padding:.25em .7em}
article{background:var(--card);border:1px solid var(--border);border-radius:6px;padding:clamp(10px,2vw,20px)}
.moves{margin:14px 0;gap:8px;display:grid;grid-template-columns:1fr 1fr}
.moves>div{border-left:3px solid var(--border);padding:0 10px}
.moves>div+div{border-color:var(--jade)}.moves strong{font-size:21px;margin-left:12px}
.hand{gap:3px;margin-top:10px}.hand span{border:1px solid var(--border);padding:4px 2px;background:var(--bg);border-radius:3px;font:bold 16px/1.4 Georgia,serif;text-align:center;min-width:22px}
.hand .used{background:var(--self);border-color:var(--jade);transform:translateY(-4px)}.order{font-size:14px}.order:has(+.path){margin-bottom:10px}.path{border-top:1px solid var(--border);padding-top:10px}.path:empty{display:none}
.path b{color:var(--jade)}.branch{padding:8px 12px;background:var(--bg);margin:10px 0 0;color:var(--ink)}
.branch:empty{display:none}footer{margin:10px 0 4px;color:var(--fade);font-size:13px}
@media(max-width:750px){td small{display:block;margin:0}td,th{padding:4px 2px}#balance{margin-left:0}}
@media(max-width:575px){body{font-size:14px;padding:14px 10px}header small, small{font-size:12px}header button{padding:4px 8px}
h1{font-size:21px}h1::before{margin-right:7px;font-size:11px}thead{font-size:12px}
thead{font-size:11px}th:first-child{font-size:12px}td small{font-size:11px}td,th{padding-left:0;padding-right:0}table{margin-bottom:12px}
.line{gap:6px 10px}.line strong{font-size:15px}#balance{width:100%}#defense{font-size:13px}
nav{gap:5px}nav button{padding:4px 7px}select{padding:4px}nav select{max-width:41%}.moves>div{padding:0 5px}
.moves strong{font-size:17px;display:block;margin:0}.moves{gap:3px}.hand span{min-width:18px;font-size:13px}
.hand{gap:2px}.path{gap:5px}}
</style><header><h1>争点复盘</h1><small>${level==='master'?'大师':'高手'} · ${n} 副</small><button id="theme"></button></header>
<table aria-label="玩家及联邦表现"><thead><tr><th>打法</th><th>开点</th><th>头科</th><th>联邦胜</th><th>被闷</th><th>先开齐</th><th>被开齐</th></tr></thead>
<tbody>${Object.entries(names).map(([k,v])=>'<tr id="'+k+'"><th>'+v+'</th>'+fields.map(f=>'<td>'+scores[k][f]+'<small>'+pct(scores[k][f],n)+'</small></td>').join('')+'</tr>').join('')}</tbody></table>
<div class="line"><select id="pair" aria-label="打法对照">${Object.entries(pairs).map(([k,[a,b]])=>'<option value="'+k+'">'+names[a]+' → '+names[b]+'</option>').join('')}</select>
<strong id="change"></strong><span id="balance"></span></div><p id="defense"></p>
<nav aria-label="逐副对照"><select id="filter" aria-label="筛选牌局"></select>
<button id="prev">上副</button><small id="count" aria-live="polite"></small><button id="next">下副</button></nav>
<article aria-live="polite"></article>
<footer>同牌同首家，只换玩家打法。<span>先开齐指己方三人开点时对方尚无人开点。</span></footer>
<script>${switchPaper}
const {names,pairs,comparisons,examples,RANK_LABELS}=${data};
const $=id=>document.getElementById(id);
const pair=$('pair'),filter=$('filter'),card=document.querySelector('article');
const filters={'全部':()=>true,'负转胜':c=>!c.before.won&&c.after.won,'胜转负':c=>c.before.won&&!c.after.won,
 '抢到头科':c=>!c.before.first&&c.after.first,'新增先开齐':c=>c.after.swept&&!c.before.swept,
 '避免被开齐':c=>!c.after.against&&c.before.against,'当场开点':c=>c.openedNow,'有牌放行':c=>c.forced,
 '拦后翻盘':c=>c.forced&&c.after.won&&!c.forced.after.won,'拦后输牌':c=>c.forced&&!c.after.won&&c.forced.after.won};
let rows=[],index=0;
function add(parent,tag,text,cls=''){
 const node=document.createElement(tag);node.textContent=text;node.className=cls;parent.append(node);return node;
}
function cards(parent,ranks,used=[]){
 const hand=add(parent,'div','','hand'),left=[...used];
 for(const r of ranks){
  const i=left.indexOf(r);
  const tile=add(hand,'span',r==='SJ'?'小王':r==='BJ'?'大王':r,r==='BJ'||r==='SJ'?'bad':'');
  if(i>=0){tile.classList.add('used');left.splice(i,1)}
 }
}
function show(){
 const c=rows[index];card.replaceChildren();
 $('prev').disabled=index===0;$('next').disabled=index+1>=rows.length;
 $('count').textContent=(c?index+1:0)+' / '+rows.length;
 if(!c){card.textContent='没有符合条件的牌局';return}
 const [from,to]=pairs[pair.value];
 add(card,'small','牌局 '+c.seed+' · '+c.first+' 首发 · 第 '+c.step+' 手 · 开点 '+c.points.join(' 比 '));
 cards(card,c.hand);
 if(c.table) add(card,'small','跟 '+c.table);
 const moves=add(card,'div','','moves');
 for(const [mode,play,result] of [[from,c.old,c.before],[to,c.next,c.after]]){
  const col=add(moves,'div','');add(col,'small',names[mode]);add(col,'strong',play);
  add(col,'div',RANK_LABELS[result.rank]+' · '+(result.opened?'开点':'未开')+' · 联邦'+(result.won?'胜':'负')+(result.trapped?' · 被闷':''),result.won?'good':'bad');
 }
 if([c.before,c.after].some(r=>r.swept||r.against)){
  for(const [mode,r] of [[from,c.before],[to,c.after]]) {
   const order=add(card,'div','', 'order');
   add(order,'small',names[mode]+'　');
   add(order,'span',r.order.slice(0,3).join(' → ')||'无人开点');
   if(r.swept||r.against) add(order,'b',r.swept?'　先开齐':'　被开齐',r.swept?'good':'bad');
  }
 }
 if(!c.path)return;
 const path=add(card,'div','','path');
 add(path,'b',c.next);c.path.forEach(x=>add(path,'span','→ '+x));
 add(path,'b',c.openedNow?'开点':'被拦');
 if(!c.forced){
  if(c.openedNow&&c.duel) add(card,'small','对头 '+c.opponent+' 无牌可接');
  return;
 }
 const f=c.forced;
 const alt=add(card,'div','','branch');
 add(alt,'strong','若 '+c.opponent+' 改接 '+f.action+'　');
 add(alt,'span','对头'+(f.opponentOpened===c.opponentOpened?(f.opponentOpened?'仍开点':'仍未开点'):(f.opponentOpened?'改为开点':'失去开点'))+' · 玩家'+(f.after.opened?'仍开点':'未开点')+' · 对方联邦'+(f.after.won===c.after.won?(f.after.won?'仍负':'仍胜'):(f.after.won?'胜转负':'负转胜')));
 cards(alt,f.hand,f.used);
}
function select(){index=0;rows=examples[pair.value].filter(filters[filter.value]);show()}
function change(){
 const key=pair.value,s=comparisons[key],d=s.defense;
 document.querySelectorAll('tbody tr').forEach(row=>row.classList.toggle('active',row.id===pairs[key][1]));
 $('change').textContent=s.changed+' 副改打';
 $('balance').replaceChildren();
 add($('balance'),'span','联邦负转胜 '+s.won.gain+'　','good');
 add($('balance'),'span','胜转负 '+s.won.loss,'bad');
 $('defense').textContent=d?'当场开点 '+d.openedNow+' 副，含对头无牌可接 '+d.unchallenged+' 副、有牌放行 '+d.passed+' 副。'+
 (d.passed?'改拦后，对方联邦负转胜 '+d.wins.gain+' 副、胜转负 '+d.wins.loss+' 副。':''):'';
 filter.replaceChildren();
 Object.keys(filters).slice(0,d?10:6).forEach(t=>add(filter,'option',t));
 select();
}
pair.onchange=change;filter.onchange=select;
$('prev').onclick=()=>{index--;show()};$('next').onclick=()=>{index++;show()};change();
</script></html>`;
}

export async function reviewPage(dir,report) {
  const file=join(dir,'index.html');
  writeFileSync(file,html(report));
  const browser=await chromium.launch({channel:existsSync(chromium.executablePath())?undefined:'chrome'});
  const errors=[];
  const checks={sizes:0,themes:0,filters:0,empty:0};
  try {
    const p=await browser.newPage({colorScheme:'light'});
    p.setDefaultTimeout(4000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(!r.url().startsWith('file:')) errors.push(r.url())});
    const dimensions=async()=>{
      assert(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth),'复盘超出屏宽');
    };
    for(const [width,height,night] of [[1200,820,false],[360,740,true],[320,580,false]]) {
      await p.setViewportSize({width,height});
      await p.emulateMedia({colorScheme:night?'dark':'light'});
      await p.goto(pathToFileURL(file).href);
      checks.sizes++;
      for(const theme of [night,!night,night]){
        assert.equal(await p.locator('html').evaluate(el=>el.classList.contains('night')),theme);
        assert.equal(await p.locator('#theme').textContent(),theme?'素笺':'夜色');
        await dimensions();
        checks.themes++;
        if(checks.themes%3) await p.click('#theme');
      }
      for(const [k,mode] of Object.entries(report.scores)) {
        assert.deepEqual(await p.locator('#'+k+' td').allTextContents(),fields.map(f=>mode[f]+pct(mode[f],report.n)));
      }
      for(const k of Object.keys(pairs)){
        const rows=report.examples[k];
        await p.selectOption('#pair',k);
        assert.equal(await p.locator('tr.active').getAttribute('id'),pairs[k][1]);
        const groups=[rows,rows.filter(c=>!c.before.won&&c.after.won),rows.filter(c=>c.before.won&&!c.after.won),
          rows.filter(c=>!c.before.first&&c.after.first),rows.filter(c=>!c.before.swept&&c.after.swept),
          rows.filter(c=>c.before.against&&!c.after.against)];
        if(k==='lead'||k==='extraLead') groups.push(rows.filter(c=>c.openedNow),rows.filter(c=>c.forced),
          rows.filter(c=>c.forced&&c.after.won&&!c.forced.after.won),rows.filter(c=>c.forced&&!c.after.won&&c.forced.after.won));
        assert.equal(await p.locator('#filter option').count(),groups.length);
        for(const [j,group] of groups.entries()) {
          await p.selectOption('#filter',{index:j});
          checks.filters++;
          assert.equal(await p.locator('#count').textContent(),(group.length?1:0)+' / '+group.length);
          assert(await p.isDisabled('#prev'));
          assert.equal(await p.isDisabled('#next'),group.length<2);
          if(group.length){
            const c=group[0];
            const details=await p.locator('article').textContent();
            assert(details.includes(String(c.seed)));
            assert.deepEqual(await p.locator('.moves strong').allTextContents(),[c.old,c.next]);
            assert.deepEqual(await p.locator('.path span').allTextContents(),(c.path??[]).map(x=>'→ '+x));
            assert.equal(await p.locator('.branch').count(),c.forced?1:0);
            const showOrder=[c.before,c.after].some(r=>r.swept||r.against);
            assert.deepEqual(await p.locator('.order span').allTextContents(),showOrder?[c.before,c.after].map(r=>r.order.slice(0,3).join(' → ')||'无人开点'):[]);
            if(c.forced) {
              assert(details.includes(c.forced.action));
              assert.equal(await p.locator('.branch .used').count(),c.forced.used.length);
            }
            if(group.length>1 && j===0){
              await p.click('#next');
              assert((await p.locator('article').textContent()).includes(String(group[1].seed)));
              await p.click('#prev');
              assert.equal(await p.locator('article').textContent(),details);
            }
          }else{
            checks.empty++;
            assert.equal(await p.locator('article').textContent(),'没有符合条件的牌局');
          }
          await dimensions();
        }
      }
      if(width!==320){
        await p.selectOption('#pair','lead');
        if(report.comparisons.lead.defense.passed) await p.selectOption('#filter','有牌放行');
        await p.evaluate(()=>window.scrollTo(0,0));
        for(const dark of [night,!night]) {
          await p.screenshot({path:join(dir,'pressure-'+(width<600?'mobile-':'')+(dark?'night':'day')+'.png'),fullPage:true});
          await p.click('#theme');
        }
      }
    }
    assert.deepEqual(errors,[]);
    return checks;
  } finally {await browser.close()}
}
