'use strict';
const $=s=>document.getElementById(s);
const icons={
  play:'M6 4L20 12 6 20Z',pause:'M6 4H10V20H6ZM14 4H18V20H14Z',
  prev:'M5 5V19M19 5L8 12 19 19Z',next:'M19 5V19M5 5L16 12 5 19Z',
  loop:'M17 2L21 6 17 10M21 6H7Q3 6 3 10V12M7 22L3 18 7 14M3 18H17Q21 18 21 14V12',
  ab:'M3 7H21L17 3M21 17H3L7 21',queue:'M3 5H20M3 11H12M3 17H9M15 11L22 16 15 21Z',
  list:'M9 6H21M9 12H21M9 18H21M3 6L4 7 6 4M3 12L4 13 6 10M3 18L4 19 6 16',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16L21 21',
  flag:'M5 22V4C11 0 13 8 20 4V15C12 19 11 11 5 15',check:'M4 12L10 18 21 6',
  undo:'M3 4V10H9M3 10C5-1 21 2 21 12C21 21 10 24 5 17',
  close:'M5 5L19 19M5 19L19 5',ear:'M3 16V11a9 9 0 0 1 18 0V16M3 12H7V20H5a2 2 0 0 1-2-2ZM21 12H17V20H19a2 2 0 0 0 2-2Z'
};
function icon(name){
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'" '+(/^(play|pause)$/.test(name)?'fill="currentColor"':'')+'/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const groups={...(data.batch.length?{batch:'本次'}:{}),all:'全部',calls:'报牌',voices:'角色',pass:'过牌'};
const reasons=['声调','咬字','断句','音色','音量','杂音'];
const spotlight=data.batch;
const focus = new Set(spotlight);
const byId=new Map(data.rows.map(r=>[r.id,r]));
const library=spotlight.map(id=>byId.get(id)).concat(data.rows.filter(r=>!focus.has(r.id)));
const order=Object.keys(groups);
const statusKey='qilu.voice.'+data.version;
const offline=location.protocol==='file:';
const pendingKey=statusKey+'.pending';
const endpoint='/review/'+data.version;
let selected=library[0], group=order[0], list=[], marks={}, syncing=false, dirty=new Set(), connected=false;
let msgTimer;
function toast(s){
  clearTimeout(msgTimer);
  $('toast').textContent=s;
  $('toast').classList.add('show');
  msgTimer=setTimeout(()=>$('toast').classList.remove('show'),2500);
}
function report(r){
  const m=marks[r.id];
  return {id:r.id,bank:r.kind,key:r.key,speaker:data.names[r.person],text:r.label,category:r.category,...m};
}
function persist(){
  try{
    localStorage.setItem(statusKey,JSON.stringify(marks));
    if(!offline)localStorage.setItem(pendingKey,JSON.stringify([...dirty]));
    $('saving').textContent='已存到本机';
  }catch{$('saving').textContent='未保存，请导出清单'}
}
// Keep a newer click even when an earlier request is still in flight.
async function send(){
  if(offline || syncing || !connected)return;
  syncing=true;
  while(dirty.size){
    const id=dirty.values().next().value;
    const mark=marks[id]??null;
    try {
      const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,mark}),keepalive:true});
      if(!res.ok)throw Error();
      if((marks[id]??null)===mark)dirty.delete(id);
      persist();
      $('saving').textContent='已存到项目';
    } catch {
      dirty.add(id);
      $('saving').textContent='仅存本机，请导出清单';
      break;
    }
  }
  syncing=false;
}
async function restore(){
  try{
    marks=JSON.parse(localStorage.getItem(statusKey)||'{}');
    if(!offline)dirty=new Set(JSON.parse(localStorage.getItem(pendingKey)||'[]'));
  }catch{}
  $('saving').textContent='本机保存';
  if(!offline){
    try{
      const response=await fetch(endpoint,{cache:'no-store'});
      if(!response.ok)throw Error();
      const saved=await response.json();
      if(saved.version!==data.version)throw Error();
      const merged=Object.fromEntries(saved.items.map(({id,status,issues,note})=>[id,{status,issues,note}]));
      for(const id of dirty) {if(marks[id])merged[id]=marks[id];else delete merged[id]}
      marks=merged;
      connected=true;
      persist();$('saving').textContent='自动保存到项目';send();
    } catch { $('saving').textContent='本机保存 · 可导出清单' }
  }
  drawMarks();renderList();
}
function edit(status,issues=[],note=''){
  const id=selected.id;
  if(status)marks[id]={status,issues,note};
  else delete marks[id];
  dirty.add(id);persist();send();drawMarks();renderList();
}
function drawMarks(){
  const m=marks[selected.id];
  document.querySelectorAll('.review button,.review input').forEach(b=>b.disabled=version===2);
  $('note').value=m?.note||'';
  toggle('reject',m?.status==='redo');
  $('reject').lastElementChild.textContent=m?.status==='redo'?'取消返工':'需返工';
  Array.from($('reasons').children).forEach(b=>toggle(b,!!m?.issues.includes(b.textContent)));
  $('clear').disabled=!m||version===2;
  $('total').textContent=Object.values(marks).filter(m=>m.status==='redo').length;
}
function toggle(target,active){
  const el=typeof target==='string'?$(target):target;
  el.classList.toggle('active',active);el.setAttribute('aria-pressed',String(active));
}
function face(r){
  const a=data.avatars[r.person];
  return 'background-position:'+((a-6)%3*50)+'% '+(Math.floor((a-6)/3)*100/3)+'%';
}
function thumbnail(r){
  if(r.person<6)return '<span class="mini face" style="'+face(r)+'"></span>';
  const v=r.cards?.[0]??r.label[0];
  return '<span class="mini">'+(v==='BJ'?'<b>大王</b>':v==='SJ'?'<b>小王</b>':v)+'</span>';
}
function inGroup(r,k){return k==='all'||r.kind===k||k==='batch'&&focus.has(r.id)}
function matches(r){
  if(!inGroup(r,group))return false;
  if($('people').value!==''&&r.person!==Number($('people').value))return false;
  const state=$('filter').value,m=marks[r.id];
  if(!(state==='all'||state===m?.status||state==='reference'&&r.change==='演示原声'))return false;
  const words=$('search').value.trim().toLowerCase().split(/\s+/);
  const text=[r.id,r.label,r.category,r.key,r.change,data.names[r.person],(r.cards||[]).join(''),m?.note,...m?.issues||[]].join(' ').toLowerCase();
  return words.every(q=>text.includes(q));
}
function renderList(){
  list=library.filter(matches);
  const pos=$('items').scrollTop;
  $('summary').textContent=list.length+' 段 · 只标需要返工的';
  $('items').innerHTML=list.map(r=>{
    const m=marks[r.id];
    const label=m?.status==='redo'?'返工':r.change;
    const style=m?m.status:r.change==='演示原声'?'ref':r.change.includes('录')?'fresh':'';
    return '<button type="button" class="row'+(selected===r?' selected':'')+'" data-id="'+r.id+'" aria-current="'+(r===selected)+'">'+thumbnail(r)+
    '<span class="word"><b>'+r.label+'</b><small>'+data.names[r.person]+' · '+r.category+'</small></span>'+
    '<span class="flag '+style+'">'+label+'</span><span class="seconds">'+r.times[0][1].toFixed(2)+'s</span>'+
    '<i class="circle">'+icon(selected===r&&playing?'pause':'play')+'</i></button>';
  }).join('')||'<div class="empty">没有匹配的配音</div>';
  $('items').scrollTop=pos;
  for(const id of ['continuous','next','prev'])$(id).disabled=!list.length;
}
function renderDetail(){
  const r=selected;
  $('code').textContent=version===2?'原版演示 · 8.4 秒':r.id+'  ·  '+(version===1?'上版':r.change);
  $('title').textContent=version===2?'演示原声':version===1&&!data.batch.length&&r.id==='V003'?'还想反烧':r.label;
  $('previous').textContent=version===2?'':r.previousNote?'上次反馈 · '+r.previousNote:'';
  $('old').disabled=$('compare').disabled=!!data.batch.length&&!focus.has(r.id);
  $('subtitle').textContent=version===2?'开点  ·  拦点  ·  头科':data.names[r.person]+'　/　'+r.category;
  const cards=version===2?['4','K','3']:r.cards;
  if(cards?.length){
    const mid=(cards.length-1)/2;
    $('art').innerHTML=cards.map((v,i)=>{
      const suit=v==='K'?['H','S','D'][i%3]:v.length===2&&v.endsWith('J')?'':'H';
      const factor=(i-mid)/Math.max(1,mid);
      return '<img alt="'+v+'" src="data:image/png;base64,'+data.art[v+suit]+'" style="transform:translate('+((i-mid)*Math.min(55,220/cards.length))+'%,'+(Math.abs(factor)*6)+'%) rotate('+(factor*12)+'deg)">';
    }).join('');
  }else if(r.person<6)$('art').innerHTML='<div class="face" style="'+face(r)+'"></div>';
  else $('art').innerHTML='<div class="seal">'+r.label[0]+'</div>';
  for(const [i,id] of ['current','old','demo'].entries())toggle(id,version===i);
  $('duration').textContent=duration().toFixed(2)+'s';
  $('elapsed').textContent=offset.toFixed(2);
  drawMarks();
}
function select(r,scroll=false){
  stop();selected=r;version=0;offset=0;
  renderDetail();renderList();void loadWave();
  const el=$('items').querySelector('.selected');
  if(scroll&&el) {
    const a=el.getBoundingClientRect(),b=$('items').getBoundingClientRect();
    if(a.top<b.top||a.bottom>b.bottom)$('items').scrollTop+=a.top-b.top-(b.height-a.height)/2;
  }
}
let ctx,source,token=0,version=0,offset=0,started=0,playing=false,continuous=false,compare=false,loop=false,raf;
const cache=new Map();
function context(){
  if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();
  return ctx;
}
function duration(){return version===2?8.4:selected.times[version][1]}
function buffer(){
  const key=version===2?'demo':selected.kind+version;
  if(!cache.has(key)){
    const src=version===2?data.demo:data.audio[selected.kind][version];
    const bin=atob(src), bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    cache.set(key,context().decodeAudioData(bytes.buffer).catch(e=>{cache.delete(key);throw e}));
  }
  return cache.get(key);
}
let bars=[];
async function loadWave(){
  const r=selected,v=version;
  bars=[];paint(offset);
  try{
    const b=await buffer();
    if(selected!==r||v!==version)return;
    const start=Math.round((v===2?0:r.times[v][0])*b.sampleRate);
    const width=Math.floor(duration()*b.sampleRate/124);
    const samples=b.getChannelData(0);
    bars=Array.from({length:124},(_,i)=>{
      let peak=0;
      for(let k=start+i*width;k<start+(i+1)*width;k++)peak=Math.max(peak,Math.abs(samples[k]||0));
      return Math.pow(peak,.61);
    });
    paint(playing?context().currentTime-started:offset);
  }catch{toast('音频加载失败，请重新打开页面')}
}
function paint(time){
  const c=$('wave'),w=c.clientWidth,h=c.clientHeight,d=window.devicePixelRatio||1;
  if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){c.width=Math.round(w*d);c.height=Math.round(h*d)}
  const g=c.getContext('2d');
  g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
  const pos=Math.min(duration(),Math.max(0,time));
  const step=w/(bars.length||1);
  bars.forEach((v,i)=>{
    const length=Math.max(3,h*v);
    g.fillStyle=i/bars.length<=pos/duration()?'#f7ce7a':'#c0ded0';
    g.fillRect(i*step,(h-length)/2,step*.59,length);
  });
  $('elapsed').textContent=pos.toFixed(2);
  $('seek').value=pos/duration()*1000;
}
function refresh(){
  $('play').innerHTML=icon(playing?'pause':'play');
  $('play').setAttribute('aria-label',playing?'暂停':'播放');
  const item=$('items').querySelector('.selected .circle');
  if(item)item.innerHTML=icon(playing?'pause':'play');
  toggle('continuous',continuous);toggle('compare',compare);toggle('loop',loop);
  $('continuous').lastElementChild.textContent=continuous?'停止连播':'连续试听';
}
function stop(reset=true){
  token++;cancelAnimationFrame(raf);
  if(source){source.onended=null;source.stop();source=null}
  playing=false;
  if(reset){continuous=false;compare=false}
  refresh();
}
function pause(){
  if(source)offset=Math.max(0,ctx.currentTime-started);
  stop();paint(offset);
}
function neighbour(delta){
  if(!list.length)return;
  const index=list.indexOf(selected);
  if(index>=0)return list[(index+delta+list.length)%list.length];
  const start=library.indexOf(selected);
  return delta>0?list.find(r=>library.indexOf(r)>start)||list[0]:list.findLast(r=>library.indexOf(r)<start)||list.at(-1);
}
async function play(v=version,from=0,mode='single'){
  stop();version=v;offset=from>=duration()-.005?0:from;
  continuous=mode==='continuous';compare=mode==='compare';
  const id=token;playing=true;
  renderDetail();refresh();
  try{
    const ac=context();const resume=ac.resume();
    const b=await buffer();await resume;
    if(id!==token)return;
    void loadWave();
    source=ac.createBufferSource();source.buffer=b;source.connect(ac.destination);
    started=ac.currentTime-offset;
    source.onended=()=>{
      if(id!==token)return;
      cancelAnimationFrame(raf);source=null;playing=false;offset=0;paint(duration());refresh();
      const next=neighbour(1);
      const more=continuous&&next&&library.indexOf(next)>library.indexOf(selected);
      if(!more&&!compare&&!loop){if(v===2)select(selected);else stop();return}
      setTimeout(()=>{
        if(id!==token)return;
        if(compare&&v===1)void play(0,0,'compare');
        else if(more){select(next,true);void play(0,0,'continuous')}
        else if(loop)void play(compare?1:v,0,mode);
        else stop();
      },compare?400:520);
    };
    source.start(0,(v===2?0:selected.times[v][0])+offset,duration()-offset);
    function frame(){if(id===token&&playing){paint(ac.currentTime-started);raf=requestAnimationFrame(frame)}}
    frame();
  }catch{if(token===id){stop();toast('播放失败，请再次点击播放')}}
}
function advance(step){
  const r=neighbour(step);if(!r)return;
  const auto=continuous;select(r,true);void play(0,0,auto?'continuous':'single');
}
function filter(){
  stop();renderList();$('items').scrollTop=0;
  if(list.length)select(list[0]);
}
for(const k of order){
  const el=document.createElement('button');
  el.innerHTML=groups[k]+' <small>'+data.rows.filter(r=>inGroup(r,k)).length+'</small>';
  el.onclick=()=>{
    group=k;
    if(k==='batch'){$('people').value='';$('search').value='';$('filter').value='all'}
    if(k==='calls'||k==='voices'&&$('people').value==='6')$('people').value='';
    $('people').disabled=k==='calls';
    Array.from($('tabs').children).forEach(b=>toggle(b,el===b));filter();
  };
  $('tabs').append(el);toggle(el,k===group);
}
data.names.forEach((name,i)=>$('people').add(new Option(name,i)));
$('people').onchange=$('search').oninput=filter;
$('filter').onchange=()=>{
  if($('filter').value!=='all'){
    $('people').value='';$('search').value='';
    $('tabs').children[order.indexOf('all')].click();
  }else filter();
};
$('items').onclick=e=>{
  const id=e.target.closest('[data-id]')?.dataset.id;if(!id)return;
  if(id===selected.id&&playing){pause();return}
  select(byId.get(id));void play(0);
};
$('play').onclick=()=>playing?pause():play(version,offset);
$('seek').oninput=()=>{const t=Number($('seek').value)/1000*duration();if(playing)void play(version,t);else{offset=t;paint(t)}};
$('prev').onclick=()=>advance(-1);$('next').onclick=()=>advance(1);
$('current').onclick=()=>play(0);$('old').onclick=()=>play(1);
$('demo').onclick=()=>version===2?select(selected):play(2);
$('compare').onclick=()=>{if(compare)select(selected);else void play(1,0,'compare')};
$('loop').onclick=()=>{loop=!loop;if(loop)continuous=false;refresh()};
$('continuous').onclick=()=>{
  if(continuous){pause();return}
  loop=false;
  if(!list.includes(selected))select(list[0],true);
  void play(0,0,'continuous');
};
function hold(){
  if(continuous||compare||loop){loop=false;pause()}
}
$('reject').onclick=()=>{hold();edit(marks[selected.id]?.status==='redo'?null:'redo')};
$('clear').onclick=()=>edit(null);
for(const name of reasons){
  const b=document.createElement('button');b.textContent=name;
  b.onclick=()=>{
    hold();
    const m=marks[selected.id], a=new Set(m?.issues);
    if(a.has(name))a.delete(name);else a.add(name);
    edit(a.size||m?.note?.trim()?'redo':null,[...a],m?.note);
  };
  $('reasons').append(b);
}
$('note').oninput=()=>{
  const val=$('note').value;
  hold();
  const issues=marks[selected.id]?.issues;
  if(val||marks[selected.id])edit(val.trim()||issues?.length?'redo':null,issues,val);
};
function tickets(){return data.rows.filter(r=>marks[r.id]?.status==='redo').map(report)}
function reason(t){return [...t.issues,t.note].filter(Boolean).join(' · ')||'需返工'}
$('sheet').onclick=()=>{
  pause();const a=tickets();$('tickets').replaceChildren();
  $('sheetCount').textContent=a.length+' 段';
  $('download').disabled=$('copy').disabled=!a.length;
  if(!a.length)$('tickets').innerHTML='<div class="empty">还没有标记需要返工的配音</div>';
  for(const t of a){
    const b=document.createElement('button');b.className='ticket';
    const label=document.createElement('b'),desc=document.createElement('small');
    label.textContent=t.id+'　'+t.speaker+' · '+t.text;desc.textContent=reason(t);
    b.append(label,desc);
    b.onclick=()=>{$('dialog').close();select(byId.get(t.id),true);void play(0)};
    $('tickets').append(b);
  }
  $('dialog').showModal();
};
$('close').onclick=()=>$('dialog').close();
$('download').onclick=()=>{
  const obj={version:data.version,items:tickets()};
  const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='齐鲁够级-返工单-'+data.version+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
};
$('copy').onclick=async()=>{
  const str=tickets().map(t=>t.id+' '+t.speaker+'「'+t.text+'」 '+reason(t)).join('\n');
  try{await navigator.clipboard.writeText(str);$('copy').textContent='已复制';setTimeout(()=>$('copy').textContent='复制清单',1700)}
  catch{const box=document.createElement('textarea');box.value=str;$('tickets').prepend(box);box.select()}
};
window.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||$('dialog').open||e.isComposing||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
  const id={Space:'play',ArrowRight:'next',ArrowLeft:'prev',KeyA:'current',KeyB:'old'}[e.code];
  if(id){e.preventDefault();$(id).click()}
});
window.addEventListener('resize',()=>{
  paint(offset);
  $('search').placeholder=innerWidth<601?'搜索配音':'搜台词、角色、牌点或编号';
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
if(innerWidth<601)$('search').placeholder='搜索配音';
select(selected);void restore();
