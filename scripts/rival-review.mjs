import { reviewStyle, switchPaper } from './review-theme.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A static review of generated fixtures, kept out of all game builds.
export function writeRivalReview(dir,reports) {
  const escape = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  function card(rank) {
    const joker=rank==='BJ'||rank==='SJ';
    return '<i class="'+(joker?'joker':'')+'">'+(joker?(rank==='BJ'?'大王':'小王'):escape(rank))+'</i>';
  }
  function show(c) {
    const effect=c.effect[0]!==c.effect[1]?'看后手':c.effect[0]>0?'负转胜':c.effect[0]<0?'胜转负':'胜负不变';
    const row=(title,a,b)=>'<tr><th>'+title+'</th>'+[a,b].map(x=>'<td>'+(x.won?'胜':'负')+
      ' · '+x.sum+' 名次分 · '+x.points+' 人开点</td>').join('')+'</tr>';
    const win=c.variants.filter(v=>v.won[0]&&!v.won[1]).length;
    const loss=c.variants.filter(v=>!v.won[0]&&v.won[1]).length;
    const total=c.variants.length;
    const bar=total?'<div class="bar"><span style="width:'+100*win/total+'%"></span><span style="width:'+100*loss/total+'%"></span></div><div>换 '+total+' 组暗牌　负转胜 '+win+'　胜转负 '+loss+'　不变 '+(total-win-loss)+'</div>':'没有可交换的暗牌';
    const names=c.seats.map((p,i)=>'<div class="'+(i===c.seat?'active':'')+'"><b>'+escape(p.name)+'</b><br>'+
      (p.rank?'第 '+p.rank+' 名':p.remaining+' 张')+(p.opened?' · 已开':'')+'</div>').join('');
    return '<details data-change="'+Number(c.effect.some(Boolean))+'"><summary><b>'+escape(c.actor)+' · 第 '+c.step+' 手</b><span>'+
      escape(c.table)+'</span><span>'+escape(c.old)+' → '+escape(c.next)+'</span><strong data-state="'+effect+'">'+effect+'</strong></summary>'+
      '<article><div class="seats">'+names+'</div><div class="cards">'+c.hand.map(card).join('')+'</div>'+
      '<table><thead><tr><th>后续对手</th><th>原走法 · '+escape(c.old)+'</th><th>新走法 · '+escape(c.next)+'</th></tr></thead><tbody>'+
      row('原版',c.none,c.first)+row('试玩',c.later,c.both)+'</tbody></table>'+bar+
      '<small>牌局种子 '+c.seed+' · 首发 '+escape(c.seats[c.lead].name)+'</small></article></details>';
  }
  function section({summary:s,cases}) {
    const label=s.level==='master'?'大师':'高手';
    return '<section><h2>'+label+'　<small>'+Number(s.total)+' 副中有 '+Number(s.splits)+' 副分歧 · 起始种子 '+Number(s.seedBase)+'</small></h2>'+
      [...cases].sort((a,b)=>Number(b.effect.some(Boolean))-Number(a.effect.some(Boolean))).map(show).join('')+'</section>';
  }
  const file=join(dir,'rivals.html');
  writeFileSync(file,`<!doctype html><html lang="zh-Hans"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>齐鲁够级 · 一手之差</title>
<style>
${reviewStyle}
details{border-top:1px solid var(--border)}details[open]{background:var(--card);box-shadow:0 5px 16px #091a1510}section{border-bottom:1px solid var(--border)}
summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:1.1fr 1.2fr 1.2fr 6em;gap:8px;padding:13px 14px;align-items:center}
summary::-webkit-details-marker{display:none}summary:hover{background:var(--self)}summary b:before{content:"›";margin-right:.6em;color:var(--fade);display:inline-block}
details[open] summary b:before{transform:rotate(90deg)}strong{text-align:right;color:var(--fade)}
[data-state="负转胜"]{color:var(--jade)}[data-state="胜转负"]{color:var(--red)}
article{padding:0 16px 16px}.seats{display:grid;grid-template-columns:repeat(6,1fr);font-size:14px;text-align:center;border:1px solid var(--border)}
.seats div{padding:6px}.seats .active{background:var(--self)}.cards{display:flex;flex-wrap:wrap;gap:2px;margin:14px 0}
i{display:grid;place-content:center;min-width:29px;height:41px;font-size:18px;font-weight:bold;font-style:normal;border-radius:4px;border:1px solid #ba985d;background:#fff4de;color:#143c37}i.joker{writing-mode:vertical-rl;font-size:13px;color:#a43624}
table{width:100%;border-collapse:collapse;text-align:center;margin:12px 0;font-size:15px}
th,td{border:1px solid var(--border);padding:5px}thead{background:var(--self)}.bar{display:flex;justify-content:space-between;background:var(--border);height:7px;margin:14px 0 8px}
.bar span:first-child{background:var(--jade)}.bar span+span{background:var(--red)}
@media(max-width:740px){summary{grid-template-columns:1fr 1fr;font-size:14px;gap:4px;padding:10px 5px}.seats{grid-template-columns:repeat(3,1fr)}article{padding:0 6px 12px}p,article{font-size:14px}table{font-size:13px}summary b:before{margin-right:.25em}summary span:nth-child(2){text-align:right}i{min-width:23px;height:34px;font-size:15px}}
</style>
<header><h1>一手之差</h1><button id="theme">夜色</button></header>
<p>胜负和名次分都看出牌人的联邦，三人名次总和越低越好。固定激进玩家和他的两名队友，分别由原版、试玩版对手接打。每行只换分歧处的第一手。</p>
<label><input id="changed" type="checkbox"> 只看改变胜负的牌局</label>
<p hidden id="empty">这批牌局里没有一手改变胜负。</p>
${reports.map(section).join('')}
<p>暗牌试验固定出牌人的视野、各家 3、4、2、王和买牌记录，重新分配其余未出的牌，由原版接打。每组分别试两手，只检验结论会不会随暗牌变化。过牌习惯等信息没有用来估算概率。</p>
<script>
${switchPaper}
document.querySelector('details')?.setAttribute('open','');
document.getElementById('changed').onchange=e=>{
  for(const d of document.querySelectorAll('details[data-change="0"]'))d.hidden=e.target.checked;
  for(const s of document.querySelectorAll('section'))s.hidden=e.target.checked&&!s.querySelector('details[data-change="1"]');
  document.getElementById('empty').hidden=!!document.querySelector('section:not([hidden])');
};
</script></html>`);
  return file;
}
