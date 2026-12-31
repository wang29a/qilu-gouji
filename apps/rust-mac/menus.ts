import { channels, shortcuts, frameRates, animationRates, windowSizes, keyLabel } from '@gouji/table/preferences';
import { themes } from '@gouji/table/puzzles';
import { arenaBout, RULE_PRESETS } from '@gouji/shared';
import { lanMenu } from './src/lanMenu.js';
import { IntroController } from './src/intro.js';
import { practiceBack } from './src/keyHands.js';
import { Table } from './src/index.js';
import { playPaces } from './src/match.js';
import type { Board, Model } from './src/paint.js';
import { sceneTitles as scenes, sceneIds, isNightScene, paperModes, paperNames } from '@gouji/table/scenes';

// The engine still owns navigation, hit testing, saves and all setting changes.
// These sheets only emit the same portable drawing ops and action keys.
export function paintMenu(b: Board, m: Model) {
  const { ledger, ink, accent: warm, muted, rim: line, border, field, inset, selected, selectedInk, off, gold } = b.panelTheme;
  if (m.lan && (m.sheet === 'lan' || m.sheet === 'paused')) {
    lanMenu(b,m);
    return true;
  }
  if (m.sheet === 'presets') {
    const notes: Record<string, string> = {
      shandong_biesan: '单 3 单 4，憋三买三，发 4 开点',
      qingdao_classic: '保留全牌，不憋三、不买三，烧漏判大落',
      jinan_tie2: '可用 2 贴牌，三户乱缠，闷贡加重',
      fast_168: '去 3 去 4，不憋三、不闷牌',
      shandong_no4: '去 4，6 减半，禁贴 2，四户乱缠',
    };
    const x = b.w / 2, y = (b.h - 520) / 2;
    b.photo(ledger, x - 307, y, 614, 520);
    b.text('选择玩法', x, y + 48, 28, ink, 350, true);
    RULE_PRESETS.forEach((rule, i) => {
      const top = y + 84 + i * 72, active = i === m.settings.preset;
      b.rect(x-252, top, 504, 66, active ? selected : line, 8);
      if (!active) b.rect(x-251, top+1, 502, 64, inset, 7);
      b.text(rule.name, x, top+20, 18, active ? selectedInk : ink, 394, true);
      b.text(notes[rule.id] ?? rule.description, x, top+46, 15, active ? selectedInk : muted, 448);
      if (active) b.text('✓', x-220, top+32, 23, selectedInk, 36);
      b.area('preset-'+i, x-252, top, 504, 66);
    });
    b.button('back','返回',x,y+475,215,43,'light',17);
    return true;
  }
  if (m.sheet === 'quit' || m.sheet === 'restore') {
    const x = b.w / 2, y = b.h / 2;
    const reset = m.sheet === 'restore';
    const height = reset ? 246 : 208;
    b.photo(ledger, x - 240, y - height/2, 480, height);
    b.text(reset?'恢复默认设置？':'退出游戏？', x, y - (reset ? 65 : 42), 27, ink, 396, true);
    if (reset) b.text('保留头像、规则和存档', x, y - 18, 17, warm, 396);
    const cy = y + height/2 - 62;
    b.button('back', '取消', x - 99, cy, 174, 48, 'light', 18);
    b.button(reset?'applyReset':'confirmQuit',reset?'确认恢复':'退出游戏', x + 94, cy, 184, 48, 'seal', 18);
    return true;
  }
  const lobby = ['preferences','graphics','audio','controls'].includes(m.sheet);
  if (!lobby && m.sheet !== 'paused' && m.sheet !== 'options') return false;
  const pause = m.sheet === 'paused';
  const x = b.w / 2, y = (b.h - 508) / 2, left = x - 254;
  b.photo(ledger, x - 307, y, 614, 508);
  const heading = lobby ? '游戏设置' : pause ? '牌局暂停' : '开局准备';
  b.text(heading, x, y + 49, 29, ink, 235, true);
  if (pause) {
    const match = m.match!;
    if (m.challenge) b.text(themes[m.challenge.goal][1],x,y+82,16,warm,520);
    else if (match.arena) b.text(arenaBout(match.state.roundNumber)+'    剩余 '+match.arena.lights+' 盏灯'+(match.arena.shield?' · 护灯符':''),x,y+82,16,warm,510);
    else b.text('第 ' + match.state.roundNumber + ' 局   ·   ' + match.state.rules.name.split('·')[0] +
      '   ·   ' + match.settings.decks + ' 副牌', x, y + 82, 15, warm, 490);
  }
  for (const dir of [-1, 1]) {
    b.photo('gold-ray.png', x + dir * 142 - 46, y + 47, 92, 4);
    b.rect(x + dir * 87 - 2, y + 47, 4, 4, gold, 2);
  }
  for (const dy of lobby ? [406] : [pause ? 103 : 85, 406]) b.rect(left, y + dy, 508, 1, line);
  const divider = (dy: number) => b.rect(left, y + dy, 508, 1, 'A0'+line);
  const label = (s: string, cy: number) => b.text(s, left + 45, y + cy, 17, ink, 91, true);
  function item(key:string, title:string, icon:string, cx:number, cy:number, width=244) {
    const l=cx-width/2, t=y+cy-22;
    b.rect(l,t,width,44,border,8);
    b.rect(l+1,t+1,width-2,42,inset,7);
    b.icon('',icon,l+26,t+22,20);
    b.text(title,cx+3,y+cy,17,ink,width-80,true);
    b.text('›',l+width-19,y+cy-1,24,warm,20);
    b.area(key,l,t,width,44);
  }
  function drawSwitch(on: boolean, u: number, v: number) {
    b.rect(u-24,v-13,48,26,on?selected:off,13);
    b.rect(u+(on?1:-21),v-10,20,20,on?selectedInk:'FFF9E7',10);
  }
  function toggle(key:string, title:string, on:boolean, cx:number, cy:number) {
    b.text(title,cx-55,y+cy,17,ink,136,true);
    drawSwitch(on,cx+80,y+cy);
    b.area(key,cx-121,y+cy-23,242,46);
  }
  function choices(keys:string[], labels:string[], active:number, l:number, cy:number, width:number) {
    const unit=width/keys.length, t=y+cy-20;
    b.rect(l,t,width,40,line,8);
    b.rect(l+1,t+1,width-2,38,field,7);
    keys.forEach((key,i)=>{
      const u=l+i*unit;
      if(i===active)b.rect(u+2,t+2,unit-4,36,selected,6);
      else if(i && i-1!==active)b.rect(u,t+9,1,22,line);
      b.text(labels[i],u+unit/2,t+20,16,i===active?selectedInk:ink,unit-10,true);
      if(i!==active)b.area(key,u,t,unit,40);
    });
  }
  function zoomControl(cy: number) {
    label('界面缩放',cy);
    for (const [key, text, cx, width] of [
      ['zoomOut','−',x-91,96], ['zoomReset',m.zoom+'%',x+51,174], ['zoomIn','+',x+200,108],
    ] as const) {
      const disabled = (key==='zoomOut' && m.zoom===75) || (key==='zoomIn' && m.zoom===150);
      b.button(disabled?'':key,text,cx,y+cy,width,37,'light',key==='zoomReset'?16:21);
      if(disabled)b.rect(cx-width/2,y+cy-18.5,width,37,'85'+field,5);
    }
  }
  if (lobby) {
    const pref = m.preferences;
    const tabs = ['preferences','graphics','audio','controls'];
    choices(tabs,['游戏','画面','声音','操作'],tabs.indexOf(m.sheet),left,100,508);
    function row(name:string, prefix:string, labels:string[], value:number, cy:number) {
      label(name,cy);
      choices(labels.map((_,i)=>prefix+'-'+i),labels,value,left+105,cy,403);
    }
    if (m.sheet === 'preferences') {
      toggle('smartFollow','智能跟牌',pref.smartFollow,x-132,151);
      toggle('confirmPlay','出牌二次确认',pref.confirmPlay,x+132,151);
      toggle('motion','牌桌动画',m.motion,x-132,198);
      toggle('openingDeal','开局发牌动画',pref.openingDeal,x+132,198);
      divider(222);
      row('动画速度','rate',animationRates.map(r=>r+'×'),animationRates.indexOf(pref.animationRate),256);
      row('出牌节奏','speed',playPaces.map(p=>p.label),playPaces.findIndex(p=>p.speed===m.speed),311);
      item('rules','玩法说明','BookOpen',x-132,369,244);
      item('credits','制作名单','Users',x+132,369,244);
    } else if (m.sheet === 'graphics') {
      if (b.mobile) {
        row('帧率上限','fps',frameRates.map(n=>n?String(n):'自动'),frameRates.indexOf(pref.fps),173);
        divider(223);
        b.text('牌桌场景',x,y+254,20,ink,320,true);
      } else {
        toggle('fullscreen','全屏模式',pref.fullscreen,x-132,146);
        toggle('vsync','垂直同步',pref.vsync,x+132,146);
        if (pref.fullscreen) {
          label('分辨率',191);
          b.text('跟随显示器',x+51,y+191,16,muted,400);
        } else row('窗口分辨率','resolution',windowSizes.map(([w,h])=>w+'×'+h),pref.resolution,191);
        row('帧率上限','fps',frameRates.map(n=>n?String(n):'不限'),frameRates.indexOf(pref.fps),238);
        zoomControl(284);
      }
      choices(scenes.map((_,i)=>'scene-'+i),scenes,m.scene,left,b.mobile?300:331,508);
      choices(['lacquer','lacquer'],['临水','漆案'],+m.lacquer,left,b.mobile?360:378,244);
      choices(paperModes.map(p=>'paper-'+p),paperModes.map(p=>paperNames[p]),paperModes.indexOf(m.paperUI),x+10,b.mobile?360:378,244);
    } else if (m.sheet === 'audio') {
      channels.forEach(([id,title],i)=>{
        const v=pref.volume[id], cy=145+i*35, top=y+cy, start=left+111, width=315;
        label(title+'音量',cy);
        b.rect(start,top-3,width,6,line,3);
        if(v) b.rect(start,top-3,width*v/100,6,selected,3);
        const knob=start+width*v/100;
        b.rect(knob-9,top-9,18,18,selected,9);
        b.rect(knob-5,top-5,10,10,selectedInk,5);
        b.text(v+'%',x+222,top,16,ink,60,true);
        b.area('volume-'+id,start-10,top-16,width+20,32);
      });
      divider(235);
      for(const [i,k] of (['mute','music','calls','passes','voices','effects'] as const).entries()){
        toggle(k==='mute'?'sound':'audio-'+k,['全部声音','背景音乐','出牌报读','过牌报读','牌友台词','桌面音效'][i],
          k==='mute'?!m.muted:m.audio[k],x+(i%2?132:-132),258+Math.floor(i/2)*41);
      }
      choices(['audio-hat','audio-hat'],['读作尖','读作帽'],+m.audio.hat,left,380,244);
      choices(['audio-table','audio-table'],['泉边夜局','双流'],+m.audio.table,x+10,380,244);
    } else {
      b.text('出牌快捷键',left+56,y+154,17,ink,118,true);
      drawSwitch(pref.enterPlay,x+222,y+154);
      b.area('enterPlay',left,y+131,508,46);
      if (m.binding) b.text('Esc 取消',x,y+154,16,muted,160);
      divider(181);
      shortcuts.forEach(([id,title],i)=>{
        const cx=x+(i%2?132:-132), cy=221+Math.floor(i/2)*71;
        b.text(title,cx-65,y+cy,17,ink,104,true);
        b.button('bind-'+id,m.binding===id?'按下新键':keyLabel(pref.keys[id]),cx+52,y+cy,122,41,m.binding===id?'green':'light',17);
      });
    }
    b.button('restore','恢复默认',x-147,y+449,204,52,'light',18);
    b.button('back','完成',x+108,y+449,290,54,'green',21);
  }else if(pause){
    b.button('back','继续对局',x,y+156,410,60,'green',23);
    item('preferences','设置','SlidersHorizontal',x,232,404);
    item('history','牌局记录','History',x-105,296,194);
    item('rules','玩法说明','BookOpen',x+105,296,194);
    const canReplay = !m.match!.state.seats[0].finishRank;
    if(m.challenge) item('retryPuzzle','重新挑战','RotateCcw',x-105,360,194);
    else if(canReplay) item('redeal','重播发牌','RotateCcw',x-105,360,194);
    if(canReplay) item('speed','节奏  '+playPaces.find(p=>p.speed===m.speed)!.label,'Layers',x+105,360,194);
    else item('watchSpeed','观战速度   '+m.watchSpeed+'×','Layers',x,360,404);
    b.button('home',m.challenge?'返回选关':m.practice?practiceBack(m):'存档返回',x,y+449,404,50,'light',18);
  }else{
    const a=m.settings;
    item('presets',RULE_PRESETS[a.preset].name,'BookOpen',x,137,508);
    label('副数',209);
    choices(['deck0','deck1'],['四副牌','六副牌'],+(a.decks===6),left+109,209,399);
    label('难度',276);
    choices(['level0','level1','level2','level3'],['新手','熟手','高手','大师'],['beginner','regular','expert','master'].indexOf(a.level),left+109,276,399);
    label('赛制',343);
    choices(['series0','series1','series2','series3'],['连局','三局两胜','五局三胜','六局积分'],['free','best3','best5','points6'].indexOf(a.series),left+109,343,399);
    b.button('back','返回',x-147,y+449,204,52,'light',18);
    b.button('launch','开始比赛',x+108,y+449,290,54,'green',21);
  }
  return true;
}

const table = new Table(paintMenu);
const intro = new IntroController();
// Use the same hit regions for the keyboard and the pointer. A selection is
// scoped to its sheet, so an Enter on a new confirmation defaults to Cancel.
function menu() {
  const m = table.model;
  // Like the replay cursor, the paired route owns its arrow keys.
  if (!m.sheet && m.rematch?.frame !== undefined) return '';
  return m.sheet || (!m.playing ? 'lobby' : (m.lan ? m.lan.board?.view.settlement : m.match?.state.settlement) && !m.cursor ? 'result' : '');
}
function targets(page: string) {
  const list = table.board.targets;
  return page === 'lobby' ? list.filter(t => !['avatar','sound','scene'].includes(t.key)) : list;
}
function defaultKey(page: string) {
  if (page === 'lobby') return targets(page)[0]?.key;
  if (page === 'lan') {
    const lan = table.model.lan!;
    if (lan.phase === 'join') return lan.field === 'address' ? 'code' : 'connect';
    if (lan.phase === 'offline') return 'rejoin';
    if (lan.phase === 'menu') return 'lanHost';
    return lan.host && lan.phase === 'waiting' ? 'dealLan' : '';
  }
  if (page === 'result' && table.model.rematch) return table.model.rematch.change ? 'pathOpen' : 'again';
  if (page === 'result' && table.model.lan) {
    const lan = table.model.lan;
    if (lan.host) return 'dealLan';
    return lan.board?.guests?.some(g=>g.seat===0 && !g.ready) ? 'readyLan' : '';
  }
  if (page === 'result') return targets(page).find(t => t.key === 'next' || t.key === 'prizes' || t.key === 'runCoach' || t.key === 'route' || t.key === 'start')?.key ?? targets(page)[0]?.key;
  if (page === 'confirmPlay') return 'playNow';
  if (page === 'arena') return 'enterArena';
  if (page === 'journey') return targets(page).some(t => t.key === 'enterStage') ? 'enterStage' : 'back';
  if (page === 'archive') return 'round-0';
  if (page === 'challenges') return 'playPuzzle';
  if (page === 'challengeEnd') return targets(page).at(-1)?.key;
  if (page === 'options') return 'launch';
  if (page === 'presets') return 'preset-' + table.model.settings.preset;
  return 'back';
}
let focus = '', since = 0, keyboard = false;
export function dispatch(input: string) {
  const [type,width,height,x,y,raw,edges,time,density,mobile,history,draft] = JSON.parse(input);
  const prep = intro.prepare(type, time, table.model);
  const before = menu();
  const phase = table.model.lan?.phase, field = table.model.lan?.field;
  let action = prep.action;
  // The replay navigator owns keyboard selection across page boundaries.
  // Keep ordinary pointer hover and pressed feedback for its rows.
  if (prep.suppressFocus) {
    focus = '';
    keyboard = false;
  } else if (before==='marks' && type.startsWith('key:')) {
    focus = '';
  } else if (before && !table.model.binding) {
    const list = targets(before);
    if (type === 'hover' || type === 'down' || type === 'drag') {
      const key = table.board.hit(x,y);
      if (key !== focus) since = time;
      focus = key;
      keyboard = false;
    } else if (type === 'key:prev' || type === 'key:next') {
      const i = Math.max(0,list.findIndex(t => t.key === (focus || defaultKey(before))));
      const step = type === 'key:prev' ? -1 : 1;
      focus = list[(i + step + list.length) % list.length]?.key || '';
      keyboard = true;
      since = time;
      action = 'frame';
    } else if (type === 'key:enter') {
      const key = keyboard && list.some(t => t.key === focus) ? focus : defaultKey(before);
      action = key ? 'key:menu-' + key : 'frame';
    }
  } else if (!table.peeking && !table.model.cursor && table.model.rematch?.frame === undefined &&
    (type === 'key:prev' || type === 'key:next')) action = 'frame';
  let f;
  try {
    f = table.event(action,width,height,x,y,raw,edges,time,density,mobile,history,draft);
    if (mobile && f.unchangedDrag && f.repaintOnly) return '{"unchangedDrag":true}';
  } catch (error) {
    // A malformed host update must not escape into the native renderer.
    if (!table.model.lan || table.model.lan.host) throw error;
    table.model.lan.fail('牌桌数据异常，已断开');
    f = table.event('resize',width,height,0,0,'',edges,time,density,mobile);
  }
  const introFrame = intro.apply(f, table.board, table.model, time);
  if (introFrame) {
    focus = '';
    keyboard = false;
    return JSON.stringify(introFrame);
  }
  const page = menu();
  if (page !== before || type === 'load' || phase !== table.model.lan?.phase || field !== table.model.lan?.field) {
    keyboard = type.startsWith('key:');
    focus = keyboard && page!=='marks' ? defaultKey(page) || '' : '';
    since = time;
  }
  if (mobile && (type === 'up' || type === 'cancel')) focus = '';
  if (!page || !focus) return JSON.stringify(f);
  const hit = table.board.targets.find(t => t.key === focus);
  if (!hit) return JSON.stringify(f);
  const {x:l,y:t,w,h} = hit;
  const styled = page === 'lobby' && table.board.lobbyButtons.some(btn => btn.key === focus);
  if (styled && !keyboard) return JSON.stringify(f);
  const progress = table.model.motion ? Math.min(1,Math.max(0,(time-since)/135)) : 1;
  const slide = (1-progress)**3;
  const ops = f.ops.slice();
  if (styled) {
    const cy = t + h / 2, u = Math.max(0.7, Math.min(1.1, h / 64));
    const primary = focus === 'start' || focus === 'resume';
    const color = isNightScene(sceneIds[table.model.scene]) ? 'FFDB80' : 'A84226';
    const { x: bx, w: bw } = table.board.bounds;
    const minX = bx + 2, maxX = bx + bw - 2;
    const barW = 3 * u, barH = (primary ? 22 : 16) * u;
    const gap = (3.5 + 3 * slide) * u;
    const lx = Math.max(minX, l - gap - barW);
    const rx = Math.min(maxX - barW, l + w + gap);
    ops.push([0, lx, cy - barH / 2, barW, barH, color, barW / 2]);
    ops.push([0, rx, cy - barH / 2, barW, barH, color, barW / 2]);
  } else if (page === 'lobby' && targets(page).includes(hit)) {
    const cy = t+h/2, u = h/52, primary = focus === 'start' || focus === 'resume';
    const inset = primary ? 42 : 20;
    const color = primary || isNightScene(sceneIds[table.model.scene]) ? 'FFDB80' : 'A84226';
    const dx = (inset - 9*slide) * u;
    for (const [px,dir] of [[l+dx,1],[l+w-dx,-1]]) {
      ops.push([0,px-3*u,cy-3*u,6*u,6*u,color,3*u]);
      ops.push([0,px+(dir>0?7:-24)*u,cy-u,17*u,2*u,color,u]);
    }
    if (!primary) {
      for (let i=0; i<ops.length; i++) {
        const op=ops[i];
        if(op[0]===2 && Math.abs(op[2]-cy)<1 && op[1]>l && op[1]<l+w) {
          ops[i]=[2,op[1]+5*u*(1-slide),cy,op[3],op[4]*(1+.08*(1-slide)),op[5],color,1];
        }
      }
    }
  } else {
    ops.push([0,l,t,w,h,type==='down'?'38155C50':'19155C50',7]);
    ops.push([0,l+6,t+h-4,w-12,3,'CB9B46',1.5]);
  }
  return JSON.stringify({...f,ops,redraw:progress<1?16:f.redraw});
}
