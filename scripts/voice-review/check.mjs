import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const folder=mkdtempSync(join(tmpdir(),'qilu-audition-'));
const port=41784, url='http://127.0.0.1:'+port;
const args=[fileURLToPath(new URL('./serve.mjs',import.meta.url)),folder+'/test.json'];
const server=spawn(process.execPath,args,{env:{...process.env,PORT:port},stdio:['ignore','pipe','inherit']});
let browser;
try{
  await once(server.stdout,'data');
  browser=await chromium.launch(existsSync(chromium.executablePath())?{}:{channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,160)));
  page.setDefaultTimeout(12000);
  const click=id=>page.click('#'+id);
  const wait=expr=>page.waitForFunction(expr);
  await page.goto(url);
  await wait(()=>connected&&bars.length===124);
  assert.equal(await page.locator('.row').count(),5);
  assert.equal(await page.locator('#accept').count(),0);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:folder+'/page.png'});
  await click('compare');await wait(()=>version===1&&playing&&source&&ctx.state==="running");
  await wait(()=>version===0&&playing&&source&&compare);
  await click('demo');await wait(()=>version===2&&playing&&source);
  assert(await page.isDisabled('#reject'));
  await click('demo');
  assert.equal(await page.locator('.row').count(),5);
  await click('continuous');await wait(()=>selected.id==='C087'&&source&&continuous);
  await click('continuous');
  await page.click('#reasons button:first-child');
  await page.fill('#note','起音，重听 <b>句尾</b>');
  await wait(()=>!dirty.size);
  assert.equal(JSON.parse(readFileSync(folder+'/test.json','utf8')).items[0].key,'n6 Q');
  await page.reload();await wait(()=>connected&&document.getElementById('total').textContent==='1');
  await click('sheet');
  assert.match(await page.innerText('#tickets'),/<b>句尾<\/b>/);
  const dl=page.waitForEvent('download');
  await click('download');
  const out=await dl;await out.saveAs(folder+'/export.json');
  const saved=JSON.parse(readFileSync(folder+'/export.json','utf8')).items[0];
  assert.equal(saved.id,'C087');assert.deepEqual(saved.issues,['声调']);
  await page.click('.ticket');
  await click('clear');
  await wait(()=>!dirty.size);
  assert.equal(JSON.parse(readFileSync(folder+'/test.json','utf8')).items.length,0);
  await page.click('#tabs button:nth-child(4)');
  assert.equal(await page.locator('.row').count(),72);
  await page.selectOption('#people','2');
  assert.equal(await page.locator('.row').count(),12);
  await page.fill('#search','头科');
  await page.click('.row');
  await wait(()=>playing&&source&&selected.id==='V034');
  await click('reject');await wait(()=>!dirty.size);
  await page.selectOption('#filter','redo');
  assert.equal(await page.locator('.row').count(),1);
  await click('reject');await wait(()=>!dirty.size);
  assert.equal(await page.locator('.row').count(),0);
  await page.selectOption('#filter','all');
  assert.equal(await page.locator('.row').count(),304);
  await page.fill('#search','');
  await page.click('#tabs button:last-child');
  await page.selectOption('#people','');
  assert.equal(await page.locator('.row').count(),14);
  await page.click('.row');
  await wait(()=>playing&&source&&selected.kind==='pass');
  await page.keyboard.press('ArrowRight');await click('loop');
  await wait(()=>playing&&loop&&source);
  await click('loop');
  const checked=await page.evaluate(async()=>{
    stop();
    let n=0;const changed=[];const samples=new Map();
    for(const v of [0,1]){
      for(const kind of Object.keys(data.audio)){
        selected=data.rows.find(r=>r.kind===kind);version=v;
        const b=await buffer(), pcm=b.getChannelData(0);
        for(const r of data.rows.filter(x=>x.kind===kind)){
          const [at,d]=r.times[v];
          if(at<0||at+d>b.duration)throw Error(r.id+' outside buffer');
          let peak=0;
          for(let i=Math.round(at*b.sampleRate);i<(at+d)*b.sampleRate;i++)peak=Math.max(peak,Math.abs(pcm[i]));
          if(peak<.01||peak>=1)throw Error(r.id+' bad peak '+peak);
          const fragment=pcm.slice(Math.round(at*b.sampleRate),Math.round((at+d)*b.sampleRate));
          if(v===0)samples.set(r.id,fragment);
          else {
            const now=samples.get(r.id);
            if(now.length!==fragment.length||now.some((value,index)=>value!==fragment[index]))changed.push(r.id);
          }
          n++;
        }
      }
    }
    return {n,changed};
  });
  assert.equal(checked.n,608);
  assert.deepEqual(checked.changed.sort(),['C087','C163','C210','P002','P009']);
  await page.goto(pathToFileURL(fileURLToPath(new URL('../../apps/rust-mac/dist/配音审听.html',import.meta.url))).href);
  await wait(()=>bars.length===124&&offline);
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:folder+'/mobile.png'});
  for(const width of [320,390,844,1024,1280]){
    await page.setViewportSize({width,height:768});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  }
  await click('play');await wait(()=>source&&playing);
  await click('reject');
  await page.reload();await wait(()=>document.getElementById('total').textContent==='1');
  assert.deepEqual(errors,[]);
  console.log('OK playback, A/B, reference, queue, filters, notes, restore, export, 608 decoded cues, standalone, five sizes',folder);
}finally{server.kill();await browser?.close()}
