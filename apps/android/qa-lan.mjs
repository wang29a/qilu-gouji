// Drive the installed APK through adb on the private test device. The desktop
// player is a separate Rust process. No software input goes to a physical phone.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import vm from 'node:vm';
import { replyBatch } from '../../scripts/peek-replies.mjs';

// Screen coordinates are relative to the centre of the 660-unit portrait
// board. Require both team ribbons, the guest avatar and its state-specific
// backing. The six-seat reveal obscures all three until it finishes.
export function reportVisible(pixels,w,h,bottom,night,ready) {
  const k=w/660, cx=w/2, cy=(h-bottom)/2;
  function patch(x,y,dx,dy,colour) {
    let hits=0,n=0,light=0,dark=255;
    const [r,g,b]=colour;
    for(let j=Math.round(cy+(y-dy)*k);j<cy+(y+dy)*k;j+=2)
      for(let i=Math.round(cx+(x-dx)*k);i<cx+(x+dx)*k;i+=2){
        const p=4*(j*w+i);
        light=Math.max(light,pixels[p+1]);dark=Math.min(dark,pixels[p+1]);
        hits+=Number(Math.abs(pixels[p]-r)+Math.abs(pixels[p+1]-g)+Math.abs(pixels[p+2]-b)<12);
        n++;
      }
    return {fill:hits/n,range:light-dark};
  }
  const field=night?[18,56,57]:[239,228,205], selected=night?[30,75,66]:[213,229,209];
  return patch(-142,-147,120,13,[20,99,82]).fill>.55 &&
    patch(142,-147,120,13,[137,59,48]).fill>.55 &&
    patch(-26,117,14,14,field).range>64 &&
    patch(-60,117,10,19,ready?selected:field).fill>.85;
}

export async function phoneTable({theme, dir, out, profile, apk, adb, run, shell, stage, start, capture, read, until}) {
  const temp=join(dir,'room-'+theme);
  mkdirSync(temp);
  const assets=resolve('apps/rust-mac/dist/齐鲁够级 · 棋逢对手.app/Contents/Resources/assets');
  const js=execFileSync('unzip',['-p',apk,'assets/game.js'],{maxBuffer:16e6,encoding:'utf8'});
  assert.equal(js===readFileSync(join(assets,'game.js'),'utf8'),true,'两端安装包内的游戏逻辑不同');
  const original=JSON.stringify({...profile,muted:true});
  stage(original);
  await start();

  // Derive tap coordinates from the exact bundled layout. Success requires
  // the Mac process to see the phone's actual joins, actions and readiness.
  const layout=vm.runInNewContext(js+';Qilu');
  const insets=shell("dumpsys window displays | grep -i mandatorySystemGestures");
  const bottomSource=insets.match(/frame=\[0,(\d+)\]\[840,1820\]/i);
  assert(bottomSource,'未能读取手势区尺寸');
  const bottom=1820-Number(bottomSource[1]);
  console.log('底部手势区',bottom);
  let time=0;
  const send=(type,x=0,y=0,raw='')=>JSON.parse(layout.dispatch(JSON.stringify([type,840,1820-bottom,x,y,raw,[0,0,0,bottom],time+=700,350/160,true])));
  send('load',0,0,original);
  function tap(label) {
    const frame=send('frame');
    const op=frame.ops.findLast(o=>o[0]===2&&o[5]===label);
    assert(op,'没有找到 '+label);
    const x=Math.round(op[1]*frame.scale),y=Math.round(op[2]*frame.scale);
    shell('input tap '+x+' '+y);
    send('down',x,y);
    send('up',x,y);
  }
  tap('好友联机');tap('加入牌桌');
  for(const digit of '127.0.0.1')tap(digit);
  tap('输入房码');

  const builds=execFileSync('cargo',['test','--release','--locked','--no-run','--message-format=json'],{
    cwd:'apps/rust-mac',encoding:'utf8',maxBuffer:16e6,stdio:['ignore','pipe','pipe'],
  });
  const exe=builds.trim().split('\n').map(line=>JSON.parse(line)).find(b=>b.executable && b.profile.test && b.target.name==='qilu-metal')?.executable;
  assert(exe,'未找到 Mac 桌面测试进程');
  const clients=new Set();
  let attempt=0,board,steps=0,liveReplies=0,extraPasses=0,phase='候场',error;
  const proxy=createServer(phone=>{
    const connection=++attempt;
    const host=connect(37655,'127.0.0.1');
    for(const socket of [phone,host]) {
      clients.add(socket);
      socket.on('error',()=>socket.destroy());
      socket.on('close',()=>clients.delete(socket));
    }
    phone.pipe(host);host.pipe(phone);
    let buffer='';
    host.setEncoding('utf8');
    host.on('data',chunk=>{
      buffer+=chunk;
      let pos;
      while((pos=buffer.indexOf('\n'))>=0) {
        const data=JSON.parse(buffer.slice(0,pos));
        buffer=buffer.slice(pos+1);
        if (data.ping) continue;
        if(data.error)error=data.error;
        if(!steps)send('network',0,0,JSON.stringify({kind:'packet',id:0,data}));
        if(data.board){
          const prior=board;
          board=data.board;
          if(board.view.spectatorHands)error='联机中出现旁观手牌';
          // The guest receives a rotated seating order. A pass or yield
          // on an open trick must refer to the very same seat in both the
          // public event and the reply strip, including after reconnect.
          const current=board.view.currentTrick;
          const reply=board.events.find(e=>e.type==='PLAYER_PASSED'||e.type==='OPPONENT_YIELDED');
          if(reply && current.history.length) {
            const n=prior && prior.seq+1===board.seq && replyBatch(prior.view.currentTrick,current,reply);
            if(!n) error='回桌后本轮回应与牌桌事件不一致，第 '+board.seq+' 步';
            else { liveReplies++;extraPasses+=n-1; }
          }
          if(connection===2) steps++;
        }
      }
    });
  });
  await new Promise((ok,fail)=>proxy.once('error',fail).listen(0,'127.0.0.1',ok));
  const log=openSync(join(out,theme+'-host.log'),'w');
  const child=spawn(exe,['lan_test::lan_phone','--exact','--ignored','--nocapture'],{
    cwd:'apps/rust-mac',env:{...process.env,QILU_PHONE:temp,QILU_TEST_ASSETS:assets},stdio:['ignore',log,log],
  });
  closeSync(log);
  const closed=new Promise(ok=>child.once('close',ok));
  const expectState=(name,test)=>until(()=>{
    assert.equal(error,undefined);
    assert.equal(child.exitCode,null,'房主进程提前退出');
    return test();
  },theme+' 未到达'+name,12000);
  const mark=name=>writeFileSync(join(temp,name),'ok');
  const waitReport=ready=>until(()=>{
    const raw=run('exec-out','screencap');
    const w=raw.readUInt32LE(0),h=raw.readUInt32LE(4),offset=raw.length-w*h*4;
    assert(w===840 && h===1820 && [12,16].includes(offset));
    return reportVisible(raw.subarray(offset),w,h,bottom,theme==='night',ready);
  },theme+' 未显示联机战报'+(ready?'已准备':'等待准备'),20000);
  try {
    adb('reverse','tcp:37655','tcp:'+proxy.address().port);
    const codeFile=join(temp,'room');
    await expectState('房主候场',()=>existsSync(codeFile)&&readFileSync(codeFile).length===6);
    for(const digit of readFileSync(codeFile,'utf8'))tap(digit);
    tap('加入牌桌');
    await expectState('首局发牌',()=>board?.view.matchId==='lan-1');
    const first=board;
    phase='断线';
    await wait(650);
    for(const socket of clients)socket.destroy();
    send('network',0,0,JSON.stringify({kind:'left',id:0}));
    await wait(1050);
    capture(theme+'-offline');
    tap('回到牌桌');
    phase='回桌';
    await expectState('回桌',()=>attempt===2&&steps>0);
    assert.deepEqual(board.avatars,first.avatars);
    assert.deepEqual(board.view.myHand,first.view.myHand);
    assert.equal(board.view.seats[0].trustee,false);
    await wait(780);
    capture(theme+'-rejoined');
    tap('托管');
    await expectState('托管',()=>board.view.seats[0].trustee);
    mark('auto');
    phase='战报';
    await expectState('战报',()=>board.view.settlement);
    assert(liveReplies>0,'未收到本轮过牌或让牌');
    await waitReport(false);
    capture(theme+'-guest');
    shell('input keyevent KEYCODE_ENTER');
    const ready=()=>board.guests?.some(g=>g.seat===0 && g.ready);
    await expectState('准备',ready);
    await waitReport(true);
    capture(theme+'-ready');
    mark('deal');
    phase='续局';
    await expectState('续局',()=>board.view.matchId==='lan-2');
    assert.deepEqual(board.avatars,first.avatars);
    assert.deepEqual(board.view.seats.map(s=>s.nickname),first.view.seats.map(s=>s.nickname));
    assert.equal(board.view.roundNumber,2);
    await wait(1100);
    capture(theme+'-next');
    assert.equal(read(),original,'联机改写了单机进度');
    mark('seen');
    assert.equal(await closed,0);
    console.log('PASS',theme,'Mac 房主与 Android 客人中断、原座回桌、准备和续局');
    return {theme,steps,connections:attempt,bottom,liveReplies,extraPasses};
  } catch(e) {
    console.error(theme,phase,attempt,steps);
    throw e;
  } finally {
    for(const socket of clients)socket.destroy();
    proxy.close();
    try{adb('reverse','--remove','tcp:37655');}catch{}
    if(child.exitCode===null) {mark('auto');mark('deal');mark('seen');child.kill();}
    await closed;
  }
}
