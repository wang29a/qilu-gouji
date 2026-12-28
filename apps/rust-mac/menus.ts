import { RULE_PRESETS } from '@gouji/shared';
import { Table } from './src/index.js';
import type { Board, Model } from './src/paint.js';

const ink = '153C38', jade = '146352', warm = '815F32', muted = '526D63', line = 'CDB78E';
const scenes = ['明湖春晓', '泰山夜月', '崂山观海', '秋山红叶', '瑞雪山居'];

// The engine still owns navigation, hit testing, saves and all setting changes.
// These sheets only emit the same portable drawing ops and action keys.
function settings(b: Board, m: Model) {
  if (m.sheet !== 'paused' && m.sheet !== 'audio' && m.sheet !== 'options') return false;
  const pause = m.sheet === 'paused', audio = m.sheet === 'audio';
  const x = b.w / 2, y = (b.h - 508) / 2, left = x - 254;
  b.photo('ledger.png', x - 307, y, 614, 508);
  const heading = pause ? '牌局暂停' : audio ? '声音设置' : '对局设置';
  const note = pause ? '第 ' + m.match!.state.roundNumber + ' 局   ·   ' + m.match!.state.rules.name.split('·')[0] + '   ·   ' + m.match!.settings.decks + ' 副牌'
    : audio ? (m.muted ? '已静音，开启全部声音后生效' : '调整报读、音效与配乐') : '以下规则在新对局生效';
  b.text(heading, x, y + 49, 29, ink, 235, true);
  b.text(note, x, y + 82, 15, warm, 490);
  for (const dir of [-1, 1]) {
    b.photo('gold-ray.png', x + dir * 142 - 46, y + 47, 92, 4);
    b.rect(x + dir * 87 - 2, y + 47, 4, 4, 'B18A4D', 2);
  }
  for (const dy of [103, 406]) b.rect(left, y + dy, 508, 1, line);
  const divider = (dy: number) => b.rect(left, y + dy, 508, 1, '6EB7A17C');
  const label = (s: string, cy: number) => b.text(s, left + 45, y + cy, 17, ink, 91, true);
  function item(key:string, title:string, icon:string, cx:number, cy:number, width=244) {
    const l=cx-width/2, t=y+cy-22;
    b.rect(l,t,width,44,'CEB991',8);
    b.rect(l+1,t+1,width-2,42,'FFFAE9',7);
    b.photo(icon+'.png',l+16,t+12,20,20);
    b.text(title,cx+3,y+cy,17,ink,width-80,true);
    b.text('›',l+width-19,y+cy-1,24,warm,20);
    b.area(key,l,t,width,44);
  }
  function toggle(key:string, title:string, on:boolean, cx:number, cy:number) {
    const u=cx+80, v=y+cy;
    b.text(title,cx-55,v,17,ink,136,true);
    b.text(on?'开':'关',u-42,v,14,on?jade:muted,25,true);
    b.rect(u-24,v-13,48,26,on?jade:'A8A698',13);
    b.rect(u+(on?1:-21),v-10,20,20,'FFF9E7',10);
    b.area(key,cx-121,v-23,242,46);
  }
  function choices(keys:string[], labels:string[], active:number, l:number, cy:number, width:number) {
    const unit=width/keys.length, t=y+cy-20;
    b.rect(l,t,width,40,'E2D7BA',8);
    b.rect(l+1,t+1,width-2,38,'F4ECD7',7);
    keys.forEach((key,i)=>{
      const u=l+i*unit;
      if(i===active)b.rect(u+2,t+2,unit-4,36,jade,6);
      else if(i && i-1!==active)b.rect(u,t+9,1,22,line);
      b.text(labels[i],u+unit/2,t+20,16,i===active?'FFF8DE':ink,unit-10,true);
      if(i!==active)b.area(key,u,t,unit,40);
    });
  }
  if(pause){
    item('scene',scenes[m.scene],'Images',x-132,134);
    item('speed','出牌速度   '+m.speed+'×','Layers',x+132,134);
    choices(['lacquer','lacquer'],['临水','漆案'],+m.lacquer,left,184,244);
    choices(['paperUI','paperUI'],['随景','素笺'],+m.paperUI,x+10,184,244);
    toggle('motion','牌桌动画',m.motion,x-132,229);
    toggle('sound','全部声音',!m.muted,x+132,229);
    label('界面缩放',274);
    for (const [key, text, cx, width] of [
      ['zoomOut','−',x-91,96], ['zoomReset',m.zoom+'%',x+51,174], ['zoomIn','+',x+200,108],
    ] as const) {
      const disabled = (key==='zoomOut' && m.zoom===75) || (key==='zoomIn' && m.zoom===150);
      b.button(disabled?'':key,text,cx,y+274,width,37,'light',key==='zoomReset'?16:21);
      if(disabled)b.rect(cx-width/2,y+255.5,width,37,'85F4ECD7',5);
    }
    item('audio','声音设置','Volume2',x-132,324);
    item('history','牌局记录','History',x+132,324);
    const canReplay = !m.match!.state.seats[0].finishRank;
    item('rules','玩法说明','BookOpen',canReplay?x-132:x,375,canReplay?244:508);
    if(canReplay)item('redeal','重播发牌','RotateCcw',x+132,375);
    b.button('home',m.practice?'退出重打':'存档返回',x-147,y+449,204,52,'light',18);
    b.button('back','继续对局',x+108,y+449,290,54,'green',21);
  }else if(audio){
    for(const [i,k] of (['mute','music','calls','passes','voices','effects'] as const).entries()){
      toggle(k==='mute'?'sound':'audio-'+k,['全部声音','背景音乐','出牌报读','过牌报读','牌友台词','桌面音效'][i],
        k==='mute'?!m.muted:m.audio[k],x+(i%2?132:-132),137+Math.floor(i/2)*54);
    }
    divider(273);
    label('A 的读法',307);
    choices(['audio-hat','audio-hat'],['尖','帽'],+m.audio.hat,left+109,307,399);
    label('曲目',363);
    choices(['audio-table','audio-table'],['泉边夜局','双流'],+m.audio.table,left+109,363,399);
    b.button('back','完成',x,y+449,246,52,'green',20);
  }else{
    const a=m.settings;
    item('preset',RULE_PRESETS[a.preset].name,'BookOpen',x,143,508);
    label('副数',205);
    choices(['deck0','deck1'],['四副牌','六副牌'],+(a.decks===6),left+109,205,399);
    label('难度',257);
    choices(['level0','level1','level2','level3'],['新手','熟手','高手','大师'],['beginner','regular','expert','master'].indexOf(a.level),left+109,257,399);
    label('赛制',309);
    choices(['series0','series1','series2','series3'],['连局','三局两胜','五局三胜','六局积分'],['free','best3','best5','points6'].indexOf(a.series),left+109,309,399);
    item('audio','声音设置','Volume2',x-132,366);
    toggle('motion','牌桌动画',m.motion,x+132,366);
    b.button('back','完成',x,y+449,246,52,'green',20);
  }
  return true;
}

const table = new Table(settings);
export function dispatch(input:string) {
  const [type,width,height,x,y,raw,edges,time,density,mobile] = JSON.parse(input);
  const f=table.event(type,width,height,x,y,raw,edges,time,density,mobile);
  if ((type==='hover'||type==='down') && table.model.sheet) {
    const b=table.board;
    const hit=b.targets.find(r=>x>=r.x*b.scale && x<(r.x+r.w)*b.scale && y>=r.y*b.scale && y<(r.y+r.h)*b.scale);
    if(hit) return JSON.stringify({...f,ops:[...f.ops,[0,hit.x,hit.y,hit.w,hit.h,type==='down'?'31155C50':'16155C50',7]]});
  }
  return JSON.stringify(f);
}
