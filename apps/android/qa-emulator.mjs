// Private Android 15 userdebug AVD. Never select an attached phone or a
// developer's AVD, even when the adb daemon already has devices attached.
import { spawn, execFileSync } from 'node:child_process';
import {existsSync, mkdtempSync, mkdirSync, openSync, closeSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

function free(port) {
  return new Promise((accept,reject)=>{
    const s=createServer().once('error',reject).listen(port,'127.0.0.1',()=>{
      const n=s.address().port;
      s.close(()=>accept(n));
    });
  });
}
export async function until(test,why,ms=8500) {
  const end=Date.now()+ms;
  do { if(test())return; await wait(220); }while(Date.now()<end);
  throw Error(why);
}

export async function privateEmulator(out) {
  const sdk=process.env.ANDROID_EMULATOR_SDK??process.env.ANDROID_HOME??join(process.env.HOME,'Library/Android/sdk');
  const emulator=join(sdk,'emulator/emulator'), bridge=join(sdk,'platform-tools/adb');
  const image='system-images/android-35/default/arm64-v8a/';
  for(const f of [emulator,bridge,join(sdk,image,'system.img')])assert(existsSync(f),'缺少 '+f);
  const server=await free(0);
  let port=5554;
  while(port<=5682) {
    try { await free(port); await free(port+1); break; } catch { port+=2; }
  }
  assert(port<=5682);
  const dir=mkdtempSync(join(tmpdir(),'qilu-qa-'));
  const name='QiluTest'+process.pid, path=join(dir,name+'.avd');
  mkdirSync(path);
  writeFileSync(join(dir,name+'.ini'),'avd.ini.encoding=UTF-8\npath='+path+'\ntarget=android-35\n');
  writeFileSync(join(path,'config.ini'),`abi.type=arm64-v8a
image.sysdir.1=${image}
tag.id=default
tag.display=Default
hw.cpu.arch=arm64
hw.cpu.ncore=3
hw.ramSize=2560
hw.lcd.width=840
hw.lcd.height=1820
hw.lcd.density=350
hw.keyboard=yes
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
disk.dataPartition.size=6442450944
showDeviceFrame=no
PlayStore.enabled=false
avd.ini.displayname=${name}
`);
  const env={...process.env,ANDROID_SDK_ROOT:sdk,ANDROID_HOME:sdk,ANDROID_AVD_HOME:dir,
    ANDROID_EMULATOR_HOME:dir,ANDROID_USER_HOME:dir,ANDROID_ADB_SERVER_PORT:String(server),
    ADB_SERVER_SOCKET:'tcp:'+server,ANDROID_SERIAL:'emulator-'+port};
  const timed=(timeout,...args)=>execFileSync(bridge,args,{env,timeout,maxBuffer:16e6,stdio:['ignore','pipe','pipe']});
  const run=(...args)=>timed(30000,...args);
  const adb=(...args)=>run(...args).toString().trim();
  const shell=cmd=>adb('shell',cmd);
  const log=openSync(join(out,'emulator.log'),'w');
  let device,closed,ours=false;
  async function boot() {
    adb('start-server');
    device=spawn(emulator,['-avd',name,'-port',String(port),'-no-window','-no-audio','-no-snapshot',
      '-no-metrics','-no-boot-anim','-gpu','swiftshader_indirect'],{env,stdio:['ignore',log,log]});
    closed=new Promise(done=>device.once('close',done));
    adb('wait-for-device');
    assert.equal(adb('emu','avd','name').split(/\r?\n/)[0],name);
    assert.equal(shell('getprop ro.kernel.qemu'),'1');
    ours=true;
    await until(()=>shell('getprop sys.boot_completed')==='1','模拟器启动超时',90000);
  }
  async function close() {
    closeSync(log);
    if(ours) {
      try { adb('emu','kill'); }catch{}
    }
    if (device?.exitCode===null) {
      const timer=setTimeout(()=>device.kill('SIGTERM'),5000);
      await closed;
      clearTimeout(timer);
    }
    try {adb('kill-server');}catch{}
    rmSync(dir,{recursive:true,force:true});
  }
  return {dir,name,boot,close,run,timed,adb,shell};
}
