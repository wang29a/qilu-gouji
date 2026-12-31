import { existsSync, accessSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const paperStages = ['opening','live','payment','pending','repayment','returnPlan'];
export const pointLabels = {point:'开点变化',forfeit:'弃点对照',coachPoint:'推演开点'};
export const studyLabels = {coach:'私人教练',projection:'两路推演',coachLead:'推演领牌',coachFinish:'推演走科'};

// A local sheet of the actual captures, usable without a server. Never
// interpret nicknames, log messages or text from saves as HTML.
export function writePanelReview(dir, { metal, web, menus, android, androidPaper, androidMarks, androidPoints, room, phone, study = false, studyOnly = false, transfers = false, live = false, marks = false, rewind = false, keysOnly = false, ranksOnly = false, only }) {
  const platforms = [];
  const names = {
    pause:'暂停', games:'游戏', graphics:'画面', audio:'声音', controls:'操作', history:'记录',
    options:'开局', journey:'江湖', arena:'守擂', challenges:'残局', career:'生涯',
    peek:'上一轮',earlier:'长轮起手',recent:'长轮收牌', confirm:'确认烧牌', reveal:'走科', report:'战报', replay:'关键一手', return:'返回战报', rematch:'重打对照',
    path:'牌路对照',swing:'领牌变化',finish:'走科对照',revise:'再次重打',saved:'练习记录',reopened:'重开对照',dues:'下局贡单',payment:'进贡',pending:'待交',exchange:'实交',waiver:'抗贡',
  };
  const lessons = study || studyOnly ? Object.keys(studyLabels) : [];
  const distribution=transfers?['pending','repayment','returnPlan']:[];
  const keys=rewind?['marks','rewind','trial']:marks?['marks']:[];
  const during=live?['opening','live']:[];
  const stages = [...lessons,'peek','earlier','recent',...during,'confirm','reveal','report','replay',...keys,'rematch','path','swing','finish','revise','saved','reopened','dues','payment',...distribution,'waiver','exchange'];
  const labels = {...names,...pointLabels,...studyLabels,rank:'名次定位',marks:'关键手',rewind:'改牌起点',trial:'重打手牌',opening:'首轮回看',live:'本轮回看',repayment:'还贡',returnPlan:'还贡去向',reset:'恢复默认',exit:'退出大厅',pick:'选牌',wide:'横屏确认',recovery:'存档恢复',restored:'恢复后',
    offline:'断线',rejoined:'回桌',guest:'等待准备',ready:'已准备',next:'续局'};
  function platform(label, screens, path) {
    if (keysOnly) screens=screens.filter(id=>keys.includes(id));
    if (studyOnly) screens=screens.filter(id=>lessons.includes(id));
    if (screens.includes('rematch') && existsSync(path('day','rank')))
      screens=screens.flatMap(id=>id==='rematch'?[id,'rank']:[id]);
    if (!studyOnly && screens.includes('path') && existsSync(path('day','point')))
      screens=screens.flatMap(id=>id==='path'?[id,'point','forfeit']:id==='projection'?[id,'coachPoint']:[id]);
    if (ranksOnly) screens=screens.filter(id=>['rematch','rank','revise'].includes(id));
    if (!screens.length) return;
    if (only && !screens.includes(only)) return;
    if (only) screens=[only];
    const frames = screens.map(id=>({
      id, label:labels[id], files:['day','night','xuan',...(existsSync(path('ink',id))?['ink']:[])].map(theme=>{
        const file=path(theme,id);
        if(only) return readFileSync(file).toString('base64');
        accessSync(file);
        return relative(dir,file).split(sep).map(encodeURIComponent).join('/');
      }),
    }));
    platforms.push({label,frames});
  }
  const samples={...Object.fromEntries([...lessons,...Object.keys(pointLabels)].map(id=>[id,'end'])),earlier:'duel',recent:'duel',confirm:'burn',reveal:'end',report:'end',replay:'end',marks:'end',rewind:'end',trial:'end',return:'end',rematch:'end',rank:'end',path:'end',swing:'end',finish:'end',revise:'end',saved:'end',reopened:'end',dues:'end',payment:'pay',pending:'pay',exchange:'paid',waiver:'exempt'};
  if(live) Object.assign(samples,{opening:'opening',live:'live'});
  if(transfers) Object.assign(samples,{repayment:'repay',returnPlan:'repay'});
  if (metal) platform('Mac',[...lessons,...Object.keys(names).flatMap(id=>id==='pending'&&transfers?distribution:id==='recent'?[id,...during]:id==='replay'?[id,...keys]:[id])],(theme,id)=>
    join(metal,theme+'-'+(samples[id] ?? 'table'),'rust-'+id+'.png'));
  const menuStages=['pause','games','graphics','audio','controls','reset','exit'];
  const webStages=[...(menus?menuStages:[]),...(web?stages:[])];
  if (webStages.length) for (const [label,size] of [
    ['网页宽屏','1220-740'],['横屏','844-390'],['竖屏','390-844'],['小屏','320-568'],
  ]) platform(label,webStages,
    (theme,id)=>join(menuStages.includes(id)?menus:web,theme+'-'+size+'-'+id+'.png'));
  if (android) platform('Android',[...lessons,'pick','pause','earlier','recent',...during,'confirm','wide','recovery','restored',...keys,'rematch','path','swing','finish','revise','saved','reopened','dues',...(transfers?['payment',...distribution]:[])],
    (theme,id)=>join(android,theme+'-'+id+'.png'));
  if (androidPoints) platform('Android',Object.keys(pointLabels),(theme,id)=>join(androidPoints,theme+'-'+id+'.png'));
  if (androidMarks) platform('Android',keys,(theme,id)=>join(androidMarks,theme+'-'+id+'.png'));
  if (androidPaper) platform('Android',paperStages,(theme,id)=>join(androidPaper,theme+'-'+id+'.png'));
  if (room) platform('Mac 联机',['offline','guest','ready'],(theme,id)=>join(room,theme,id+'.png'));
  if (phone) platform('Android 联机',['offline','rejoined','guest','ready','next'],(theme,id)=>join(phone,theme+'-'+id+'.png'));

  if (!platforms.length) throw Error('没有对应画面');
  const menuOnly=menus&&!web;
  const title=only?labels[only]:ranksOnly?'联邦名次':keysOnly?'关键手重打':studyOnly?'教练推演':menuOnly?'菜单对照':'画面对照';
  const file=join(dir,only?only+'.html':ranksOnly?'ranks.html':keysOnly?'key-hands.html':studyOnly?'study.html':menuOnly?'menus.html':'panels.html');
  writeFileSync(file,`<!doctype html>
<html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>齐鲁够级 · ${title}</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1800px;padding:clamp(12px,3vw,52px);background:#f6f0e2;color:#143c37;font:16px/1.5 "Songti SC","Noto Serif CJK SC",serif}
header,nav,footer{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header,footer{justify-content:space-between}
h1{margin:0;font-size:clamp(21px,2.1vw,32px);letter-spacing:.1em}h1 small{font-size:.53em;letter-spacing:.09em;color:#80532b}
h1::before{content:"齐鲁";background:#a43624;font-size:.43em;letter-spacing:.02em;color:#fff3d4;padding:5px 3px;writing-mode:vertical-rl;vertical-align:middle;margin-right:12px;border:2px double #fff3d4;outline:1px solid #a43624;transform:rotate(-3deg)}
button{color:inherit;font:inherit;cursor:pointer;border:1px solid transparent;background:none;border-radius:4px;padding:.3em .65em}button:hover{border-color:#af904f}button[aria-pressed=true]{background:#125545;color:#fff2d7}
#stage{border-top:1px solid #c4aa78;border-bottom:1px solid #c4aa78;margin:22px 0 12px;padding:12px 0;gap:4px;font-size:15px}
main{display:grid;grid-template-columns:1fr 1fr;gap:clamp(10px,2vw,32px)}
figure{margin:0;min-width:0}figcaption{display:flex;align-items:center;gap:.7em;padding:8px 0 12px;font-weight:bold}
figcaption::after{content:"";height:1px;flex:1;background:linear-gradient(90deg,#bc9856,transparent)}
img{display:block;max-width:100%;max-height:65vh;margin:auto;border:1px solid #ba9e69;box-shadow:0 5px 12px #3832161c;cursor:zoom-in}
footer{margin-top:18px;font-size:14px;color:#70491e}footer button{border-color:#bc9856}footer label{cursor:pointer}input{accent-color:#125545;vertical-align:middle}
#paperMode{border-color:#bc9856;font-size:14px}
html.night{color-scheme:dark}html.night body{background:#0b2a2b;color:#fff2d7}
html.night h1 small,html.night footer{color:#f2ca7e}
html.night button[aria-pressed=true]{background:#e5b970;color:#0a3231}
html.night #stage{border-color:#806539}html.night input{accent-color:#e5b970}
@media(max-width:700px){main{grid-template-columns:1fr}#stage{margin-top:8px}nav{gap:2px}button{padding:.35em .52em}}
${only?'#stage,footer nav{display:none}header{padding-bottom:10px;border-bottom:1px solid #bc9856}':''}
</style>
<header><h1>齐鲁够级 <small>${title}</small></h1><nav id="platform" aria-label="设备"></nav><button id="paperMode"></button></header>
<nav id="stage" aria-label="画面"></nav>
<main><figure><figcaption id="paper"></figcaption><a target="_blank"><img alt="亮版"></a></figure>
<figure><figcaption id="darkPaper"></figcaption><a target="_blank"><img alt="暗版"></a></figure></main>
<footer><label><input id="fixed" type="checkbox"${['payment','pending','repayment','returnPlan',...during].includes(only)?' checked':''}> 同一夜景</label><nav><button id="prev">‹ 上一幅</button><span id="count"></span><button id="next">下一幅 ›</button></nav></footer>
<script>
const devices=${JSON.stringify(platforms)};
// A single-stage export can travel without its screenshot directories.
if(${!!only}) for(const device of devices) for(const frame of device.frames) {
  frame.files=frame.files.map(data=>{
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
  });
}
const $=id=>document.getElementById(id);
function paperMode(dark){
  document.documentElement.classList.toggle('night',dark);
  $('paperMode').textContent=dark?'切换亮色':'切换暗色';
}
paperMode(matchMedia('(prefers-color-scheme: dark)').matches);
$('paperMode').onclick=()=>paperMode(!document.documentElement.classList.contains('night'));
let device=devices[0], current=device.frames.find(f=>f.id==='recent')||device.frames[0];
function tabs(id,items,active,select) {
  const nav=$(id), focused=nav.contains(document.activeElement);
  nav.replaceChildren(...items.map(it=>{
    const btn=document.createElement('button');
    btn.textContent=it.label;
    btn.setAttribute('aria-pressed',it===active);
    btn.onclick=()=>{select(it);draw()};
    return btn;
  }));
  if(focused) nav.querySelector('[aria-pressed=true]').focus({preventScroll:true});
}
function draw() {
  tabs('platform',devices,device,d=>{device=d;current=d.frames.find(f=>f.id===current.id)||d.frames[0]});
  tabs('stage',device.frames,current,f=>current=f);
  const fixed=$('fixed').checked;
  $('paper').textContent=fixed?'泰山月夜 · 素笺':'明湖春晓 · 亮色';
  const daylight=!fixed && current.files.length===4;
  $('darkPaper').textContent=daylight?'明湖春晓 · 夜色':'泰山月夜 · 暗色';
  const pair=[fixed?2:0,daylight?3:1];
  document.querySelectorAll('main a').forEach((a,i)=>a.href=a.firstElementChild.src=current.files[pair[i]]);
  $('count').textContent=(device.frames.indexOf(current)+1)+' / '+device.frames.length;
}
function move(d){const a=device.frames;current=a[(a.indexOf(current)+a.length+d)%a.length];draw()}
$('fixed').onchange=draw;$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1);
document.onkeydown=e=>{if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1)};
draw();
</script></html>`);
  return file;
}
