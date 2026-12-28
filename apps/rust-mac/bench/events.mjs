// Resolve hits using the actual game at the benchmark window size. Replay identical
// timestamps and input coordinates with both hosts, including warm-up and drag.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const dir=process.argv[2];
const state=JSON.stringify({...JSON.parse(fs.readFileSync("build/six.json")),muted:true});
for(const name of ["rust","swift","rust-live","swift-live"]) fs.writeFileSync(path.join(dir,name+".json"),state);
const game=vm.runInNewContext(fs.readFileSync(process.argv[3] ?? "build/assets/game.js","utf8")+";Qilu");
let frame,now=1000,lines=[];
function send(kind,x=0,y=0,phase='warm',snapshot=null){
  frame=JSON.parse(game.dispatch(JSON.stringify([kind,1100,650,x,y,kind==='load'?state:'',[0,0,0,0],now,1,false])));
  lines.push(JSON.stringify([kind,x,y,now,phase,snapshot]));
}
function click(name){
  const op=frame.ops.findLast(o=>o[5]===name);
  if(!op) throw new Error(name);
  const x=(op[1]+op[3]*(op[0]===1?.5:0))*frame.scale, y=(op[2]+op[4]*(op[0]===1?.5:0))*frame.scale;
  send('down',x,y);send('up',x,y);
}
send("load",0,0,"warm","lobby");
now+=500;click("resume.png");
now+=1500;send("frame",0,0,"warm","table");
for(let round=0;round<3;round++){
  if(!frame.ops.some(o=>o[5]==="RotateCcw.png"))click("Pause.png");
  click("RotateCcw.png");
  for(let i=1;i<=60;i++){
    now+=1000/60;
    send("frame",0,0,round?'deal':'warm',!round&&i===24?'deal':null);
  }
  now+=450;send("frame");
}
const cards=frame.ops.filter(o=>o[0]===1&&/^card.*png$/.test(o[5])&&o[2]*frame.scale>370);
if(cards.length!==48)throw Error('expected 48 hand cards, got '+cards.length);
const hit=c=>[(c[1]+4)*frame.scale,(c[2]+9)*frame.scale];
for(let i=0;i<24;i++){
  const pt=hit(cards[i%8]);
  now+=85;send("down",...pt,"pick");now+=15;send("up",...pt,"pick");
  now+=50;send("frame",0,0,"pick",i===2?"picked":null);
}
for(let i=0;i<4;i++){
  now+=300;send("down",...hit(cards[0]),"drag");
  for(let j=1;j<=12;j++){now+=16;send("drag",...hit(cards[j]),"drag");}
  now+=16;send("up",...hit(cards[12]),"drag");
}
now+=500;click("Pause.png");
const snap=name=>{now+=500;send('frame',0,0,'menu',name);};
snap('pause');
click('设置');click('声音');snap('audio');
click('完成');snap('back');
click('存档返回');snap('home');
click('设置');snap('settings');
click('画面');snap('graphics');
click('操作');snap('controls');
click('恢复默认');snap('reset');click('取消');
click('完成');click('退出');snap('quit');
click('取消');click('另开新局');snap('options');
click('山东竞技·单3单4');snap('presets');
click('返回');click('返回');click('resume.png');snap('resume');
fs.writeFileSync(path.join(dir,"events.jsonl"),lines.join("\n")+"\n");
