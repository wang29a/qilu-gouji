import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fixtureSave } from '../rust-mac/tests/fixture.ts';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { privateEmulator, until } from './qa-emulator.mjs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { coverRound } from '../rust-mac/tests/cover.ts';
import { paymentCheckpoint, returnCheckpoint } from '../rust-mac/tests/tributeCases.ts';
import { burnCheckpoint, liveExchange, longExchange } from '../rust-mac/tests/interruption.ts';
import { botChecks } from '../rust-mac/tests/botChecks.ts';
import { replayChoices } from '../rust-mac/tests/highPair.ts';
import { writePanelReview } from '../../scripts/panel-review.mjs';

process.chdir(fileURLToPath(new URL('../../',import.meta.url)));
const pkg='com.qilugouji.offline.preview', legacy='com.qilugouji.offline';
const files=id=>'/data/user/0/'+id+'/files';
const preview='apps/android/dist/QiluGouji-1.2.0-preview-arm64.apk';
const original='apps/android/dist/QiluGouji-1.1.0-arm64.apk';
assert(existsSync(preview),'缺少 '+preview);
// Fail fast on an invalid recorded history before starting the emulator.
const checks=botChecks();
const {match:record}=coverRound();
const lanOnly=process.argv.includes('--lan-only');
const botsOnly=process.argv.includes('--bots-only');
const tributeOnly=process.argv.includes('--tribute-only');
const peekOnly=process.argv.includes('--peek-only');
const marksOnly=process.argv.includes('--marks-only');
const ranksOnly=process.argv.includes('--ranks-only');
const paperOnly=process.argv.includes('--paper-only');
const speechOnly=process.argv.includes('--speech-only');
const touchOnly=process.argv.includes('--touch-only');
const coldOnly=process.argv.includes('--cold-only');
const recoveryOnly=process.argv.includes('--recovery-only');
const papers=[['day',0,false],['night',1,false],['xuan',1,true],['ink',0,'ink']];
const darkPaper=theme=>theme==='night' || theme==='ink';
const groups=[[lanOnly,'phone'],[botsOnly,'android-bots'],[speechOnly,'android-speech'],
  [touchOnly,'android-touch'],[paperOnly,'android-paper'],[coldOnly,'android-cold'],[recoveryOnly,'android-recovery'],
  [tributeOnly,'android'],[peekOnly,'android'],[marksOnly,'android'],[ranksOnly,'android-ranks']].filter(([enabled])=>enabled);
assert(groups.length<=1,'请只指定一组单测');
const out=resolve('artifacts/acceptance/'+(groups[0]?.[1]??'android')+'-'+new Date().toISOString().replaceAll(':','-'));
mkdirSync(out,{recursive:true});
console.log('验收目录',out);

const {dir,name,run,adb,shell,boot,close}=await privateEmulator(out);
// Pin the tested bits for the reinstall even if a local build finishes
// while the emulator is running. Its temporary directory owns the copy.
const apk=join(dir,'preview.apk');
copyFileSync(preview,apk);
const key=async k=>{shell('input keyevent KEYCODE_'+k);await wait(500);};
const read=(filename='solo.json',id=pkg)=>run('exec-out','cat',files(id)+'/'+filename).toString();
const saved=()=>JSON.parse(read());
async function start(id=pkg) {
  const launch=adb('shell','am','start','-W','-n',id+'/com.qilugouji.offline.Main');
  assert.match(launch,/Status: ok/);
  // The first tap skips the intro. Existing cases need an interactive lobby.
  await wait(id===pkg ? 4200 : 1750);
  assert(shell('dumpsys window | grep mCurrentFocus').includes(id+'/'),'游戏不在前台');
}
function capture(id,wide=false) {
  const png=run('exec-out','screencap','-p');
  assert.equal(png.readUInt32BE(16),wide?1820:840);
  assert.equal(png.readUInt32BE(20),wide?840:1820);
  writeFileSync(join(out,id+'.png'),png);
}
// This fixture has a green/red result, then two green columns. The first
// choice is a reply and the fourth pair has two jade lead seals. Check the
// rendered pixels before advancing, since Enter could also restart practice.
async function comparison(theme,stage,file=stage) {
  await until(()=>{
    const pixels=run('exec-out','screencap');
    const w=pixels.readUInt32LE(0), h=pixels.readUInt32LE(4), offset=pixels.length-w*h*4;
    assert(w===840 && h===1820 && [12,16].includes(offset),'模拟器截图格式不符');
    const area=(left,top,right,bottom,r,g,b)=>{
      let count=0;
      for(let y=top;y<bottom;y+=2) for(let x=left;x<right;x+=2) {
        const i=offset+4*(y*w+x);
        if(Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<14) count++;
      }
      return count;
    };
    const result=stage==='rematch'||stage==='revise';
    if(area(70,630,410,745,...(stage==='revise'?[137,59,48]:[20,99,82]))<2200 ||
      area(430,630,770,745,...(result?[137,59,48]:[20,99,82]))<2200) return false;
    if(stage==='finish'){
      // The first finish is frame 50 / 107 in practice, 7 / 32 in the lesson.
      const jade=darkPaper(theme)?[153,226,200]:[20,99,82];
      const [x,left]=file==='coachFinish'?[251,497]:[322,135];
      if(area(x-13,1050,x+13,1076,...jade)<48 || area(left,910,left+220,948,...jade)<25) return false;
    }
    if(stage==='point'||stage==='forfeit'||stage==='coachPoint') {
      const jade=darkPaper(theme)?[153,226,200]:[20,99,82];
      const x=stage==='coachPoint'?233:stage==='point'?229:342;
      const color=stage==='forfeit'?[68,83,90]:[164,54,36];
      return area(324,724,384,755,...color)>250 && area(x-9,1055,x+9,1071,...jade)>48;
    }
    return result || [355,716].every(x=>
      (area(x-30,724,x+30,755,20,99,82)>250)===(stage==='swing'||stage==='finish'));
  },'未进入 '+theme+' '+stage,['rematch','revise'].includes(stage)?25000:5000);
  if (file) capture(theme+'-'+file);
}
// Only the winning play on the second page has a gold backing. Reading
// both states also catches a MOVE dropped between two adb invocations.
async function peekPage(theme,last) {
  await until(()=>{
    const pixels=run('exec-out','screencap');
    const w=pixels.readUInt32LE(0), h=pixels.readUInt32LE(4), offset=pixels.length-w*h*4;
    assert(w===840 && h===1820 && [12,16].includes(offset));
    const [r,g,b]=darkPaper(theme)?[229,185,112]:[242,204,131];
    const [tr,tg,tb]=darkPaper(theme)?[27,68,66]:[234,221,193];
    let gold=0, tiles=0;
    for(let y=550;y<1330;y+=4) for(let x=60;x<780;x+=4) {
      const i=offset+4*(y*w+x);
      if(Math.abs(pixels[i]-tr)+Math.abs(pixels[i+1]-tg)+Math.abs(pixels[i+2]-tb)<10) tiles++;
      if(x>420 && y>910 && Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<10) gold++;
    }
    return tiles>6000 && (gold>1400)===last;
  },'未看到上一轮'+(last?'收牌':'起手'),5000);
  capture(theme+(last?'-recent':'-earlier'));
}
async function rotate(wide) {
  // Rotate with the game in front. The launcher can force its own orientation.
  shell('wm user-rotation lock '+(wide?1:0));
  await until(()=>run('exec-out','screencap','-p').readUInt32BE(16)===(wide?1820:840),'屏幕没有转到目标方向');
  await wait(800);
}
function stage(data) {
  shell('am force-stop '+pkg);
  const file=join(out,'fixture.json'), dest=files(pkg);
  writeFileSync(file,data);
  adb('push',file,'/data/local/tmp/fixture');
  shell(`cp /data/local/tmp/fixture ${dest}/solo.json && chown $(stat -c %u:%g ${dest}) ${dest}/solo.json && chmod 600 ${dest}/solo.json && restorecon ${dest}/solo.json`);
}
const result={status:'RUNNING',legacy:false,scenes:[]};
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
save();
let ours=false;
try {
  await boot();
  ours=true;
  // A new userdebug emulator may restart adbd just as boot_completed flips.
  // Retry only on this private serial. Recheck ownership on each attempt.
  for (let attempt=1;attempt<=3;attempt++) {
    adb('wait-for-device');
    assert.equal(adb('emu','avd','name').split(/\r?\n/)[0],name);
    if (shell('id -u')==='0') break;
    try { adb('root'); }
    catch(e) {
      if (attempt===3 || !String(e.stderr).includes('closed')) throw e;
    }
    await wait(850);
  }
  adb('wait-for-device');
  assert.equal(shell('id -u'),'0','需要可调试的独立 AVD');
  // The API 35 emulator can put a Bluetooth crash dialog over a resumed
  // game. This throwaway device uses TCP for LAN tests and no BT hardware.
  shell('svc bluetooth disable');
  shell('settings put secure immersive_mode_confirmations confirmed');
  shell('wm dismiss-keyguard');
  shell('wm user-rotation lock 0');
  assert(!shell('pm list packages').includes(legacy),'模拟器已有够级数据');
  adb('install',apk);
  await start();
  result.apk=createHash('sha256').update(readFileSync(apk)).digest('hex');
  if (recoveryOnly) {
    await soloChecks();
  } else if (coldOnly) {
    await coldCheck();
  } else if (touchOnly) {
    await touchCheck();
  } else if (speechOnly) {
    await speechCheck();
  } else if (lanOnly) {
    const {phoneTable}=await import('./qa-lan.mjs');
    for (const [theme,scene,paper] of papers.slice(0,3)) {
      result.scenes.push(await phoneTable({theme,dir,out,profile:burnCheckpoint(scene,paper),apk,adb,run,shell,stage,start,capture,read,until}));
      save();
    }
  } else if (paperOnly) {
    for (const [theme,scene,paper] of papers) {
      await liveChecks(theme,scene,paper);
      await transferChecks(theme,scene,paper);
      const after=saved();
      assert.equal(after.paperUI,paper);
      assert.equal(after.scene,scene);
      result.scenes.push({theme,scene,paper});
      save();
    }
    console.log(writePanelReview(out,{androidPaper:out}));
  } else if (marksOnly || ranksOnly) {
    for (const [theme,scene,paper] of papers) {
      stage(JSON.stringify({version:1,match:record,settings:record.settings,scene,paperUI:paper,muted:true,motion:true,speed:1}));
      await start();
      await key('ENTER');
      if (ranksOnly) {
        const source=await checkProjection(theme);
        await playAlternative(theme);
        const frames=await checkRanks(theme);
        await checkPoints(theme);
        assert.deepEqual(saved().match,source,'名次跳转改动了原局');
        result.scenes.push({theme,frames,points:[13,58],coachPoint:5});
      } else {
        await checkMarks(theme,saved().match);
        result.scenes.push({theme,marks:176,keyboard:169,rewind:167});
      }
      save();
    }
    console.log(writePanelReview(out,ranksOnly?{androidPoints:out}:{android:out,rewind:true,keysOnly:true}));
  } else if (peekOnly) {
    for(const [theme,scene,paper] of papers)
      await liveChecks(theme,scene,paper);
  } else if (tributeOnly) {
    for(const [theme,scene,paper] of papers)
      await transferChecks(theme,scene,paper);
  } else {
    if (!botsOnly) await soloChecks();
    await botResponses();
    if (!botsOnly) console.log(writePanelReview(out,{android:out,study:true,transfers:true,live:true,marks:true,rewind:true}));
  }
  result.status='PASS';save();
} catch(error) {
  result.status='FAIL';result.error=String(error.stack);save();
  if(ours)try{writeFileSync(join(out,'failure.png'),run('exec-out','screencap','-p'));}catch{}
  throw error;
} finally {
  if(ours) {
    try { writeFileSync(join(out,'game.log'),adb('logcat','-d','-s','Qilu','AndroidRuntime:E')); }catch{}
  }
  await close();
}


// On this portrait fixture the last play is bottom-right (four hands),
// or centred below the first two (three hands). A dropped MOVE leaves
// the previous gold winner visible, even if the save looks correct.
async function checkCurrent(theme,first,shown) {
  const [r,g,b]=darkPaper(theme)?[30,75,66]:[213,229,209];
  await until(()=>{
    const pixels=run('exec-out','screencap');
    const w=pixels.readUInt32LE(0),h=pixels.readUInt32LE(4),offset=pixels.length-w*h*4;
    assert(w===840 && h===1820 && [12,16].includes(offset));
    let area=0,cx=0,cy=0;
    for(let y=350;y<1470;y+=4) for(let x=36;x<804;x+=4) {
      const i=offset+4*(y*w+x);
      if(Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)>=6) continue;
      area++;cx+=x;cy+=y;
    }
    if(!shown) return area<400;
    return area>3200 && Math.abs(cx/area-(first?608:420))<42 && Math.abs(cy/area-1035)<54;
  },theme+(shown?' 本轮牌面位置错误':' 未能翻回前页'),5000);
}

async function liveChecks(theme,scene,paperUI) {
  for(const first of [true,false]) {
    const match=liveExchange(first);
    stage(JSON.stringify({version:1,match,settings:match.settings,scene,paperUI,muted:true,motion:true,speed:1}));
    await start();
    await key('ENTER');
    shell('input motionevent DOWN 420 570');
    await wait(800);
    if(!first) {
      shell('input motionevent MOVE 225 570');
      await wait(420);
    }
    const id=first?'opening':'live';
    await checkCurrent(theme,first,true);
    capture(theme+'-'+id);
    const back=first?600:420;
    shell('input motionevent MOVE '+back+' 570');
    await checkCurrent(theme,first,false);
    shell('input motionevent UP '+back+' 570');
    await wait(350);
    const savedMatch=saved().match;
    assert.equal(savedMatch.seq,match.seq,'本轮回看意外出牌');
    assert(!savedMatch.selection?.ids?.length,'本轮回看意外选牌');
    (result.live??=[]).push({theme,id,seq:match.seq});
    save();console.log('PASS',theme,id,match.seq);
  }
}

async function transferChecks(theme,scene,paperUI) {
  for(const giving of [false,true]) {
    const match=giving?paymentCheckpoint(record):returnCheckpoint();
    const expected=giving?[[3,[106]],[4,[48,49]]]:[[3,[172]],[5,[68]]];
    const kind=giving?'SUBMIT_TRIBUTE':'RETURN_TRIBUTE';
    const selected=giving?[106,48,49]:[172,68];
    stage(JSON.stringify({version:1,match,settings:match.settings,scene,paperUI,motion:true,speed:1,muted:true}));
    await start();
    await key('ENTER');
    await wait(900);
    capture(theme+(giving?'-payment':'-repayment'));
    shell('input tap 420 608');
    await wait(650);
    capture(theme+(giving?'-pending':'-returnPlan'));
    assert.equal(saved().match.seq,match.seq,'打开贡单意外提交');
    await key('BACK');
    await key('ENTER');
    await until(()=>saved().match.state.phase==='PLAYING','进还贡未完成',18000);
    const after=saved().match;
    assert.deepEqual(after.tape.actions[match.seq],{type:kind,cardIds:selected});
    const mine=after.state.tributeRecords.filter(t=>giving?t.fromSeat===0:t.toSeat===0);
    const moves=mine.map(t=>[giving?t.toSeat:t.fromSeat,(giving?t.tributeCards:t.returnCards).map(c=>c.id)]);
    assert.deepEqual(moves,expected);
    (result.transfers??=[]).push({theme,kind,moves});
    save();
    console.log('PASS',theme,kind,JSON.stringify(moves));
  }
}

async function checkRecovery(theme,scene,paper) {
  const original=JSON.stringify(burnCheckpoint(scene,paper));
  stage(original);
  await start();
  await key('ENTER');
  await key('H');
  capture(theme+'-pick');
  await key('HOME');
  await until(()=>saved().match?.selection?.ids[0]===160,'选牌未保存');
  const pending=read();
  assert.deepEqual(JSON.parse(pending).match.selection,{seq:46,ids:[160]});
  assert.equal(read('solo.bak'),original);
  await start();
  capture(theme+'-pause');
  await key('ENTER');
  await key('HOME');
  await until(()=>shell('am kill '+pkg+'; pidof '+pkg+' || echo stopped')==='stopped','后台进程未被回收');
  if(theme==='night')adb('install','-r',apk);
  assert.equal(read(),pending);
  await start();
  await key('ENTER');
  await key('ENTER');
  capture(theme+'-confirm');
  await rotate(true);
  capture(theme+'-wide',true);
  await key('BACK');
  assert.equal(read(),pending);
  await key('ENTER');
  shell('input keyevent KEYCODE_ENTER');
  await until(()=>saved().match.seq>=47,'未确认烧牌');
  await key('HOME');
  const accepted=saved().match;
  assert.deepEqual(accepted.tape.actions[46],{type:'PLAY_CARDS',asBurn:true,cardIds:[160]});
  assert.equal(accepted.tape.actions.filter(a=>a.cardIds?.includes(160)).length,1);
  assert(!accepted.selection);
  const previous=read('solo.bak');
  assert(JSON.parse(previous).match.seq>=46);
  stage('{');
  await start();
  await rotate(false);
  capture(theme+'-recovery');
  await key('BACK');
  assert.equal(read(),'{');
  assert.equal(read('solo.bak'),previous);
  shell('am force-stop '+pkg);
  await start();
  shell('input tap 614 959'); // 恢复备份 on the fixed 840px portrait viewport
  await until(()=>read()!=='{','备份恢复超时');
  assert.deepEqual(saved().match,JSON.parse(previous).match);
  assert.equal(read('solo.bak'),previous);
  await key('ENTER');
  capture(theme+'-restored');
  const recovered=saved().match.seq;
  assert.equal(shell('test -e '+files(pkg)+'/solo.hand && echo yes || echo no'),'no');
  console.log('PASS',theme,'后台回收、旋转、确认与备份恢复');
  return {seq:accepted.seq,recovered};
}

async function soloChecks() {
  if (existsSync(original)) {
    adb('install',original);
    await start(legacy);
    await key('ENTER');
    await until(()=>shell('test -s '+files(legacy)+'/solo.json && echo yes || echo no')==='yes','旧版未存档');
    shell('am force-stop '+legacy);
    const bytes=read('solo.json',legacy), old=JSON.parse(bytes).match;
    stage(bytes);
    await start();
    await key('ENTER');
    shell('input tap 704 44'); // mute on the first in-game frame
    await wait(850);
    const migrated=saved();
    assert.equal(migrated.match.state.matchId,old.state.matchId);
    assert(migrated.muted,'旧版续局后未能修改设置');
    assert.deepEqual(migrated.match.tape.actions.slice(0,old.tape.actions.length),old.tape.actions);
    assert.equal(read('solo.json',legacy),bytes);
    capture('legacy');
    result.legacy=true;save();
    console.log('PASS 1.1.0 同机共存与旧存档续局');
  }
  for(const [theme,scene,paper] of papers) {
    if(recoveryOnly) {
      const recovery=await checkRecovery(theme,scene,paper);
      result.scenes.push({theme,...recovery});
      save();
      continue;
    }
    await transferChecks(theme,scene,paper);
    await liveChecks(theme,scene,paper);
    const hand=longExchange();
    stage(JSON.stringify({version:1,match:hand,settings:hand.settings,scene,paperUI:paper,muted:true,motion:true,speed:1}));
    await start();
    await key('ENTER');
    shell('input motionevent DOWN 420 570');
    await wait(800);
    await peekPage(theme,true);
    shell('input motionevent MOVE 610 570');
    await wait(420);
    await peekPage(theme,false);
    shell('input motionevent UP 610 570');
    await wait(400);
    assert.equal(saved().match.seq,hand.seq,'长按翻页意外出牌');
    assert(!saved().match.selection?.ids?.length,'长按翻页意外选牌');
    const recovery=await checkRecovery(theme,scene,paper);
    // Use the same ninth decision as the Metal and browser checks.
    stage(JSON.stringify({version:1,match:record,settings:record.settings,scene,paperUI:paper,muted:true,motion:true,speed:1}));
    await start();
    await key('ENTER');
    const source=await checkProjection(theme);
    shell('input tap 536 948'); // 贡单
    await wait(620);
    capture(theme+'-dues');
    await key('BACK');
    await checkMarks(theme,source);
    await playAlternative(theme);
    await checkPoints(theme);
    shell('input tap 235 930'); // 原局王羲之，点整行定位到头科
    await comparison(theme,'finish','rank');
    await key('BACK');
    await comparison(theme,'rematch','rankReturn');
    await key('ENTER');
    await comparison(theme,'path');
    shell('input keyevent KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT KEYCODE_DPAD_RIGHT');
    await wait(520);
    await comparison(theme,'swing');
    shell('input tap 698 1061');
    await comparison(theme,'finish');
    shell('input tap 601 1007'); // 右栏第 67 步，接吕雉的三张 9
    await wait(480);
    await key('P');
    shell('input tap 501 963');
    await wait(200);
    shell('input tap 403 963');
    await comparison(theme,'revise');
    await key('ENTER');
    await key('BACK');
    await key('BACK');
    await until(()=>saved().savedTrials?.[0]?.start===66,'未留存第 67 步重打');
    assert.equal(saved().savedTrials[0].base.origin,8);
    assert.deepEqual(saved().match,source,'重打写回了原局');
    await key('HOME');
    shell('am force-stop '+pkg);
    await start();
    shell('input tap 420 1193'); // 牌友生涯
    await wait(560);
    shell('input tap 243 1095'); // 最近牌谱
    await wait(650);
    capture(theme+'-saved');
    shell('input tap 638 858'); // 对照
    await comparison(theme,'revise','reopened');
    await key('BACK');
    assert.deepEqual(saved().match,source,'重开对照改变了原局');
    result.scenes.push({theme,...recovery,coach:true,marks:176,keyboard:169,rewind:167,rankFrame:50});
    save();console.log('PASS',theme,'切后台、进程回收、旋转、问烧、坏档恢复');
  }
}

async function checkProjection(theme) {
  shell('input tap 483 1123'); // 私人教练
  await until(()=>saved().match?.tape?.lessons?.[0]?.index===119,'未生成第 120 步推演',15000);
  await wait(500);
  capture(theme+'-coach');
  const source=saved().match;
  shell('input tap 407 1130'); // 看推演
  await comparison(theme,'path','projection');
  shell('input tap 553 1061');
  await comparison(theme,'coachPoint');
  shell('input tap 691 592'); // 领牌变化
  await comparison(theme,'swing','coachLead');
  shell('input tap 698 1061');
  await comparison(theme,'finish','coachFinish');
  await key('BACK');
  await key('BACK');
  assert.deepEqual(saved().match,source,'查看推演写回了原局');
  return source;
}

async function playAlternative(theme) {
  shell('input tap 344 1123');
  await wait(600);
  shell('input keyevent '+Array(8).fill('KEYCODE_DPAD_RIGHT').join(' '));
  await key('ENTER');
  await key('P');
  shell('input tap 501 963'); // 托管
  await wait(200);
  shell('input tap 403 963'); // 直接结算
  await wait(2000);
  await comparison(theme,'rematch');
}

function portrait() {
  const pixels=run('exec-out','screencap');
  const offset=pixels.length-840*1820*4;
  assert(pixels.readUInt32LE(0)===840 && pixels.readUInt32LE(4)===1820 && [12,16].includes(offset));
  return pixels.subarray(offset);
}

async function checkPoints(theme) {
  await key('ENTER');
  await comparison(theme,'path',null);
  for(let n=1;n<=5;n++){
    shell('input tap 553 1061');
    await wait(350);
    if(n===2) await comparison(theme,'point');
    if(n===5) await comparison(theme,'forfeit');
  }
  await key('BACK');
  await comparison(theme,'rematch',null);
}

// The marker and the rank underline must both move. Two seats finish on
// frame 107, so checking only the position of the slider is insufficient.
async function checkRanks(theme) {
  const frames=[92,104,50,107,107,82];
  const centers=[239,159,239,521,681,601];
  const ink=darkPaper(theme)?[242,202,126]:[121,76,35];
  const jade=darkPaper(theme)?[153,226,200]:[20,99,82];
  for(const [n,frame] of frames.entries()) {
    shell('input tap '+(n<3?235:605)+' '+(820+n%3*55));
    await until(()=>{
      const pixels=portrait();
      function hits(x0,y0,w,h,[r,g,b]) {
        let count=0;
        for(let y=y0;y<y0+h;y++) for(let x=x0;x<x0+w;x++) {
          const i=4*(y*840+x);
          if(Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<14) count++;
        }
        return count;
      }
      const slider=Math.round(420-174*1.27+(frame-1)*210*1.27/106);
      return hits(slider-7,1055,15,15,jade)>150 && hits(centers[n]-36,940,72,6,ink)>180;
    },theme+' 名次行 '+n+' 未定位到第 '+frame+' 帧');
    capture(theme+'-rank-'+n);
    await key('BACK');
    await comparison(theme,'rematch',null);
  }
  console.log('PASS',theme,'六个名次与两处同手走科');
  return frames;
}

async function checkMarks(theme,source) {
  shell('input tap 344 1123'); // 逐手复盘
  await wait(630);
  shell('input tap 761 46'); // 关键手
  await wait(480);
  shell('input tap 420 1144'); // 第二页
  await wait(480);
  shell('input tap 420 881'); // 第 176 手
  await wait(480);
  shell('input tap 761 46');
  // The selected row must follow the jump. A second page left open by
  // a missed tap has no selection and cannot pass this check.
  const selectedHand = (step,top) => until(()=>{
    const pixels=portrait();
    const [r,g,b]=darkPaper(theme)?[30,75,66]:[213,229,209];
    let selected=0,stamps=0;
    for(let y=720;y<1010;y+=2) for(let x=80;x<740;x+=2) {
      const i=4*(y*840+x);
      const delta=(a,b,c)=>Math.abs(pixels[i]-a)+Math.abs(pixels[i+1]-b)+Math.abs(pixels[i+2]-c);
      if(y>top && y<top+58 && delta(r,g,b)<12) selected++;
      if(x>484 && x<576 && delta(137,59,48)<12) stamps++;
    }
    return selected>3800 && stamps>1350;
  },'关键手没有定位到第 '+step+' 手',5000);
  // The victim has no hand left at 169. Before 167, six cards span the
  // bottom of the screen. A missed tap can also reopen the original mark.
  const trialHand=()=>until(()=>{
    const pixels=portrait();
    let paper=0;
    for(let y=1360;y<1550;y+=3) for(let x=110;x<735;x+=3) {
      const i=4*(y*840+x);
      if(pixels[i]>235 && pixels[i+1]>213 && pixels[i+2]>155) paper++;
    }
    return paper>6000;
  },'未看到第 167 手出牌前的手牌',5000);
  await selectedHand(176,852);
  capture(theme+'-marks');
  shell('input tap 714 797'); // 第 169 手右侧的重打
  await trialHand();
  shell('input tap 139 46'); // 返回列表
  await selectedHand(176,852);
  // Enter follows the returned focus, while the replay itself remains at 176.
  await key('ENTER');
  shell('input tap 761 46');
  await selectedHand(169,768);
  await key('BACK');
  // The bottom gesture inset moves the controls. Locate the gold action
  // at its rendered height instead of assuming a navigation mode.
  let row;
  await until(()=>{
    const pixels=portrait();
    let hits=0,sum=0;
    for(let y=1560;y<1780;y+=2) for(let x=585;x<677;x+=2) {
      const i=4*(y*840+x);
      if(pixels[i]>198 && pixels[i+1]>140 && pixels[i]-pixels[i+2]>82 && pixels[i+1]-pixels[i+2]>58) {
        hits++; sum+=y;
      }
    }
    if (hits<700) return false;
    row=Math.round(sum/hits);
    return true;
  },'未看到改第167手的按钮',5000);
  capture(theme+'-rewind');
  shell('input tap 631 '+row);
  await trialHand();
  capture(theme+'-trial');
  shell('input tap 139 46'); // 返回复盘
  await wait(480);
  shell('input tap 761 46');
  await selectedHand(169,768);
  await key('BACK');
  await key('BACK');
  assert.deepEqual(saved().match,source,'关键手跳转修改了原局');
}

async function coldCheck() {
  const exists=()=>shell('test -s '+files(pkg)+'/solo.hand && echo yes || echo no')==='yes';
  const stop=()=>{
    shell('am force-stop '+pkg);
    assert.equal(shell('pidof '+pkg+' || echo stopped'),'stopped');
  };
  async function probe(id,old=false) {
    const initial={...burnCheckpoint(id==='ink'?1:0),muted:true};
    const raw=JSON.stringify(initial);
    stage(raw);
    await start();
    await key('ENTER');
    await key('H');
    await key('ENTER');
    capture(id+'-selected');
    // No HOME, onPause, or graceful suspension before killing the app.
    stop();
    assert.equal(read(),raw,'选牌不应改写主档');
    const hand=exists()?read('solo.hand'):'';
    if(!old) {
      const draft=JSON.parse(hand).slots.ordinary;
      assert.deepEqual(draft,{seq:46,ids:[160],matchId:initial.match.state.matchId});
      adb('install','-r',apk);
      assert.equal(read('solo.hand'),hand);
    }
    await start();
    await key('ENTER');
    await key('ENTER');
    capture(id+'-reopened');
    assert.equal(read(),raw,'重新打开不应自动提交');
    await key('ENTER');
    if(!old)await until(()=>saved().match.seq>=47,'确认后没有出牌');
    stop();
    const match=saved().match;
    result[id]={seq:match.seq,bytes:Buffer.byteLength(hand),move:match.tape.actions[46]};
    save();
    if(!old) {
      assert.deepEqual(match.tape.actions[46],{type:'PLAY_CARDS',asBurn:true,cardIds:[160]});
      assert.equal(match.tape.actions.filter(a=>a.cardIds?.includes(160)).length,1);
      assert(!exists(),'出牌后暂存仍在');
      assert.equal(read('solo.bak'),raw,'选牌不应轮换上一手备份');
    }
    console.log(id,result[id]);
  }
  const index=process.argv.indexOf('--against');
  if(index>=0) {
    const old=process.argv[index+1];
    result.previousApk=createHash('sha256').update(readFileSync(old)).digest('hex');
    adb('install','-r',old);
    await probe('before',true);
    adb('install','-r',apk);
  }
  for(const id of ['light','ink'])await probe(id);
}

async function touchCheck() {
  const driver=join(dir,'touch.apk');
  execFileSync('bash',['apps/android/tests/build.sh',driver],{stdio:'inherit'});
  adb('install',driver);
  const cases={
    history:[103,319,98,99,100,155,314,30,31,85,126],
    two:[269,103,319,98],
    cancel:[269,103,319,98],
    hold:[269,103,319,98],
  };
  async function gesture(mode,prefix='') {
    const name=prefix+mode;
    const initial={...JSON.parse(fixtureSave(true)),scene:mode==='two'?1:0,muted:true};
    stage(JSON.stringify(initial));
    const runLog=shell('am instrument -w -e mode '+mode+' com.qilugouji.touchtest/.Touch');
    writeFileSync(join(out,name+'.log'),runLog);
    assert(runLog.includes('gesture='+mode),runLog);
    writeFileSync(join(out,name+'.png'),run('exec-out','cat',files(pkg)+'/touch.png'));
    const match=saved().match;
    result[name]=match.selection;
    save();
    assert.equal(match.seq,initial.match.seq);
    return match;
  }
  const index=process.argv.indexOf('--against');
  if(index>=0) {
    const old=process.argv[index+1];
    result.previousApk=createHash('sha256').update(readFileSync(old)).digest('hex');
    adb('install','-r',old);
    for(const mode of ['history','two'])await gesture(mode,'before-');
    adb('install','-r',apk);
  }
  for(const [mode,ids] of Object.entries(cases)) {
    const match=await gesture(mode);
    assert.deepEqual(match.selection,{seq:match.seq,ids},mode);
    console.log('PASS',mode,ids.length);
  }
}

async function speechCheck() {
  // Seat 5 answers two nines with two tens. The human can reply as
  // soon as the state is saved, while the first call is still playing.
  const checkpoint=replayChoices('expert',31043751,[[65,116],[25,186]]);
  stage(JSON.stringify({...checkpoint,muted:false,motion:true,
    audio:{calls:true,passes:false,effects:true,voices:false,music:false}}));
  await start();
  const pid=shell('pidof '+pkg);
  result.pid=pid;
  const snapshot=name=>{
    const trace=shell('dumpsys audio');
    const lines=trace.split('\n').filter(l=>l.includes('/'+pid+' state:started') &&
      l.includes('type:android.media.AudioTrack') && l.includes('usage=USAGE_GAME'));
    const ids=lines.map(l=>Number(l.match(/piid:(\d+)/)[1])).sort((a,b)=>a-b);
    writeFileSync(join(out,name+'.txt'),trace);
    result[name]=ids;
    return ids;
  };
  await key('ENTER');
  await until(()=>saved().match.seq===3,'未见对十');
  assert.equal(saved().match.state.currentTrickLastPlay.baseRank,'10');
  await wait(65);
  const playing=snapshot('playing');
  shell('input keyevent KEYCODE_H KEYCODE_ENTER');
  await until(()=>saved().match.seq===4,'未见玩家跟牌');
  assert.equal(saved().match.tape.actions[3].type,'PLAY_CARDS');
  await wait(65);
  const reply=snapshot('reply');
  await key('BACK');
  const paused=snapshot('paused');
  assert.equal(playing.length,2,'落牌和报牌没有分别启动');
  assert.equal(reply.length,2);
  assert(!reply.includes(playing[0]),'未替换落牌声');
  assert(reply.includes(playing[1]),'玩家跟牌中断了上一手报牌');
  assert.deepEqual(paused,[],'暂停后仍有音轨在播');
  const log=readFileSync(join(out,'paused.txt'),'utf8');
  for(const id of new Set([...playing,...reply])) {
    assert(log.includes('releasing player piid:'+id+','),'音轨未释放');
  }
  console.log('PASS Android 跟牌保留报牌，暂停后释放播放器');
}

async function botResponses() {
  for(const {id} of checks) result[id]=[];
  for(const {id,level,save:checkpoint,check,frame,label} of checks){
    stage(JSON.stringify({...checkpoint,scene:level==='expert'?0:1}));
    await start();
    await key('ENTER');
    await until(()=>saved().match.seq>checkpoint.match.seq,label+'超时');
    check(saved().match);
    await wait(450);
    capture(level+'-'+frame);
    result[id].push(level);
    save();
    console.log('PASS',level,label);
  }
}
