// Exercise two independent native games, optionally including the installed
// Android preview in a new private AVD. Never auto-select earlier screenshots.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright-core';
import {writePanelReview} from './panel-review.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {values}=parseArgs({options:{android:{type:'boolean'},phone:{type:'string'}}});
assert(!(values.android && values.phone),'请选择重新验收或指定已有的 Android 验收目录');
const app=resolve('apps/rust-mac/dist/齐鲁够级 · 棋逢对手.app');
const assets=join(app,'Contents/Resources/assets');
const apk=resolve('apps/android/dist/QiluGouji-1.2.0-preview-arm64.apk');
const room=resolve('artifacts/acceptance/lan-'+new Date().toISOString().replaceAll(':','-'));
const themes=['day','night','xuan'];
mkdirSync(room,{recursive:true});
console.log('验收目录',room);
const result={status:'RUNNING',themes,images:0,samples:[]};
function save(status) {
  result.status=status;
  writeFileSync(join(room,'result.json'),JSON.stringify(result,null,2));
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

async function review(phone) {
  const file=writePanelReview(room,{room,phone});
  const browser=await chromium.launch({channel:existsSync(chromium.executablePath())?undefined:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:830},colorScheme:'light'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(file).href);
    const platforms=page.locator('#platform button');
    const counts=phone?[3,5]:[3];
    assert.equal(await platforms.count(),counts.length);
    const seen=new Set();
    for(const [device,n] of counts.entries()){
      await platforms.nth(device).click();
      const steps=page.locator('#stage button');
      assert.equal(await steps.count(),n);
      for(let i=0;i<n;i++){
        await steps.nth(i).click();
        const label=await steps.nth(i).innerText();
        for(const fixed of [false,true]){
          await page.locator('#fixed').setChecked(fixed);
          const images=await page.locator('main img').evaluateAll(els=>Promise.all(els.map(async el=>{
            await el.decode();
            if(!el.naturalWidth || el.parentNode.href!==el.currentSrc)throw Error('截图无法打开');
            return el.currentSrc;
          })));
          assert.equal(images.length,2);
          for (const [side,url] of images.entries()){
            if(seen.has(url))continue;
            seen.add(url);
            if(!['断线','等待准备','已准备'].includes(label))continue;
            const theme=side?'night':fixed?'xuan':'day';
            const data=readFileSync(fileURLToPath(url)).toString('base64');
            const sample=await page.evaluate(async ({data,theme,offline,phone,bottom})=>{
              const im=new Image();
              im.src='data:image/png;base64,'+data;
              await im.decode();
              const w=im.width,h=im.height;
              const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
              ctx.canvas.width=w;ctx.canvas.height=h;
              ctx.drawImage(im,0,0);
              const scale=phone?w/660:2;
              const cx=w/2,cy=(h-bottom)/2;
              const patch=(x,y,r)=>{
                const bytes=ctx.getImageData(cx+(x-r)*scale,cy+(y-r)*scale,2*r*scale,2*r*scale).data;
                let paper=0,light=255,dark=0;
                for(let j=0;j<bytes.length;j+=4){
                  const [r,g,b]=[bytes[j],bytes[j+1],bytes[j+2]];
                  if(theme==='night'?g>r+10&&b>r+10&&g<86&&b<86:r>208&&g>195&&b>164&&r>b)paper++;
                  light=Math.min(light,g);dark=Math.max(dark,g);
                }
                return {ratio:paper*4/bytes.length,range:dark-light};
              };
              return {w,h,paper:patch(-143,offline?-36:116,20).ratio,
                portrait:offline?patch(0,-37,25).range:patch(-26,117,14).range};
            },{data,theme,offline:label==='断线',phone:device===1,bottom:device?result.scenes[themes.indexOf(theme)].bottom:0});
            assert.deepEqual([sample.w,sample.h],device?[840,1820]:[2200,1300]);
            assert(sample.paper>.8 && sample.portrait>64,'纸色或头像异常 '+url+' '+JSON.stringify(sample));
            result.samples.push({theme,label,device,...sample});
          }
          if(!fixed && i===0)await page.screenshot({path:join(room,device?'phone.png':'mac.png'),fullPage:true});
        }
      }
      await page.locator('#paperMode').click();
    }
    await page.setViewportSize({width:320,height:568});
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    result.images=seen.size;
    assert.equal(result.images,phone?24:9);
    assert.equal(result.samples.length,phone?18:9);
    console.log(file);
  }finally{await browser.close();}
}

save('RUNNING');
try {
  execFileSync('codesign',['--verify','--deep','--strict',app]);
  result.game=sha(readFileSync(join(assets,'game.js')));
  for(const theme of themes) {
    const output=join(room,theme);
    mkdirSync(output);
    const raw=execFileSync('cargo',['test','--release','--locked','lan_round','--','--ignored','--nocapture'],{
      cwd:'apps/rust-mac',encoding:'utf8',timeout:100000,
      env:{...process.env,QILU_TEST_ASSETS:assets,QILU_LAN_QA:output,QILU_LAN_THEME:theme},
    });
    writeFileSync(join(output,'test.log'),raw);
    assert.equal(raw.match(/test result: ok\. 1 passed/g)?.length,2,theme+' 双进程测试没有完整执行');
    console.log('PASS',theme,'Mac 双进程');
  }
  let phone=values.phone&&resolve(values.phone);
  if(values.android){
    const raw=execFileSync(process.execPath,['--import','tsx','apps/android/qa-resume.mjs','--lan-only'],{encoding:'utf8'});
    writeFileSync(join(room,'android.log'),raw);
    phone=raw.match(/验收目录 (.+)/)?.[1];
    assert(phone,'缺少 Android 验收目录');
  }
  if(phone){
    const report=JSON.parse(readFileSync(join(phone,'result.json'),'utf8'));
    assert.equal(report.status,'PASS');
    assert.deepEqual(report.scenes.map(r=>r.theme),themes);
    assert(report.scenes.every(r=>r.connections===2 && r.steps>0));
    assert.equal(sha(execFileSync('unzip',['-p',apk,'assets/game.js'],{maxBuffer:16e6})),result.game);
    assert.equal(report.apk,sha(readFileSync(apk)));
    Object.assign(result,{phone,apk:report.apk,scenes:report.scenes});
  }
  await review(phone);
  save('PASS');
}catch(error){
  result.error=String(error.stack);
  save('FAIL');
  throw error;
}
