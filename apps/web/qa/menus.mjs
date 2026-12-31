import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { writePanelReview } from '../../../scripts/panel-review.mjs';
import { buttonContrast, panelThemes } from './panelSample.mjs';

export async function menus({context,url,save,screenshot,dir}) {
  const rows=[];
  for (const theme of panelThemes) {
    const ctx=await context(1220,740);
    const p=await ctx.newPage();
    await p.addInitScript(({scene,paper})=>{
      if (localStorage.getItem('gouji_paper')!==null) return;
      localStorage.setItem('gouji_edition','renew');
      localStorage.setItem('gouji_scene',scene);
      localStorage.setItem('gouji_paper',paper);
    },theme);
    const click=name=>p.getByRole('button',{name,exact:true}).last().click();
    const capture=async (tag,selector='.preferences-sheet')=>{
      const sheet=p.locator(selector);
      await sheet.waitFor();
      await p.mouse.move(1,1);
      for (const [width,height] of [[320,568],[390,844],[844,390],[1220,740]]) {
        const id=[theme.name,width,height,tag].join('-');
        await p.setViewportSize({width,height});
        const info=await sheet.evaluate(async node=>{
          await Promise.all(node.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity)
            .map(a=>a.finished.catch(()=>{})));
          node.scrollTop=0;
          const body=node.querySelector('.preferences-body');
          if (body) body.scrollTop=0;
          await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
          const box=node.getBoundingClientRect(),style=getComputedStyle(node);
          return {
            ink:style.color, paint:style.backgroundImage,
            fits:box.x>=-1 && box.y>=-1 && box.right<=innerWidth+1 && box.bottom<=innerHeight+1 &&
              node.scrollWidth<=node.clientWidth+1 && node.scrollHeight<=node.clientHeight+1 &&
              (!body || body.scrollWidth<=body.clientWidth+1),
            scroll:body ? body.scrollHeight-body.clientHeight : 0,
            clipped:[...node.querySelectorAll('button')].filter(b=>b.scrollWidth>b.clientWidth+1).map(b=>b.innerText),
          };
        });
        const contrast=await sheet.locator('.exp-continue,.settings-primary,button[aria-pressed=true]:visible').evaluateAll(buttonContrast);
        await screenshot(p,id);
        const pine='rgb(11, 42, 43)',cream='rgb(246, 239, 224)';
        assert.equal(info.ink,theme.dark?cream:pine,id);
        if (tag==='pause') {
          const colors=await sheet.locator('.exp-pause-grid > button:not(.exp-continue)').evaluateAll(buttons=>
            buttons.map(b=>[getComputedStyle(b).color,getComputedStyle(b).backgroundColor]));
          assert(colors.length>1 && colors.every(([fg,bg])=>fg===info.ink && bg===colors[0][1]),id+' '+JSON.stringify(colors));
        }
        assert(info.paint.includes(theme.dark?pine:cream),id+' '+info.paint);
        assert(info.fits && info.scroll<=1 && !info.clipped.length,id+' '+JSON.stringify(info));
        assert(contrast.length && contrast.every(c=>c>=4.5),id+' 按钮对比度 '+contrast);
        rows.push({id,...info,contrast});
      }
    };
    await p.goto(url);
    await p.fill('#nickname','菜单验收');
    await click('进入大厅');
    await click('退出大厅');
    await capture('exit','.exit-lobby');
    await click('取消');
    await click('快速开局');
    await click('暂停');
    await capture('pause','.exp-pause');
    await click('设置');
    for (const [id,label] of [['games','游戏'],['graphics','画面'],['audio','声音'],['controls','操作']]) {
      const tab=p.locator('.settings-tabs').getByRole('button',{name:label,exact:true});
      await tab.click();
      assert.equal(await tab.getAttribute('aria-pressed'),'true');
      await capture(id);
      if (id==='graphics' && theme.dark) {
        await click('场景与动效');
        const chooser=p.getByRole('group',{name:'册页底色'});
        assert.deepEqual(await chooser.locator('button').allTextContents(),['随景','素笺','夜色']);
        for (const [width,height] of [[320,568],[844,390],[1220,740]]) {
          await p.setViewportSize({width,height});
          await chooser.scrollIntoViewIfNeeded();
          const fits=await chooser.evaluate(el=>[...el.querySelectorAll('button')].every(b=>{
            const box=b.getBoundingClientRect();
            return box.x>=0 && box.right<=innerWidth && box.y>=0 && box.bottom<=innerHeight &&
              b.scrollWidth<=b.clientWidth+1 && b.scrollHeight<=b.clientHeight+1;
          }));
          assert(fits,theme.name+' '+width+' 纸色按钮超出窗口');
        }
        await click('素笺');
        await p.waitForFunction(()=>getComputedStyle(document.querySelector('.preferences-sheet')).color==='rgb(11, 42, 43)');
        await click('夜色');
        await p.waitForFunction(()=>getComputedStyle(document.querySelector('.preferences-sheet')).color==='rgb(246, 239, 224)');
        assert.deepEqual(await p.evaluate(()=>[localStorage.getItem('gouji_paper'),document.documentElement.dataset.scene]),['ink',theme.scene]);
        await click('随景');
        await p.waitForFunction(t=>document.documentElement.dataset.paperTone===t,theme.scene==='minghu'?'xuan':'ink');
        if(theme.paper==='ink') await click('夜色');
        await p.keyboard.press('Escape');
        await p.locator('.scene-menu:popover-open').waitFor({state:'hidden'});
      }
      if (id==='audio') {
        const toggle=p.locator('.settings-mix [role=switch]').first();
        const active=await toggle.getAttribute('aria-checked');
        await toggle.click();
        assert.notEqual(await toggle.getAttribute('aria-checked'),active);
        await toggle.click();
      }
    }
    const keys=p.locator('.settings-bindings button');
    await keys.first().click();
    await p.keyboard.press(await keys.nth(1).locator('kbd').innerText());
    await p.locator('.settings-tip[role=alert]').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('.settings-tip[role=alert]').waitFor({state:'hidden'});
    await click('恢复默认');
    await capture('reset','.exit-lobby');
    await click('取消');
    await click('完成');
    await p.locator('.exp-pause').waitFor();
    assert(await p.evaluate(()=>window.qaStore.getState().tableView.soloPause.paused));
    await click('继续对局');
    await p.waitForFunction(()=>!window.qaStore.getState().tableView.soloPause.paused);
    if(theme.paper==='ink') {
      await p.reload();
      await p.waitForFunction(()=>window.qaStore && document.documentElement.dataset.paperTone==='ink');
      assert.deepEqual(await p.evaluate(()=>{
        const {scene,theme,paper}=document.documentElement.dataset;
        return [scene,theme,paper];
      }),['minghu','day','ink']);
    }
    await ctx.close();
  }
  save('menus',rows);
  const gallery=writePanelReview(dir,{menus:dir});
  const preview=await (await context(1220,740)).newPage();
  await preview.goto(pathToFileURL(gallery).href);
  assert.equal(await preview.locator('#stage button').count(),7);
  assert.equal(await preview.locator('#platform button').count(),4);
  const images=await preview.evaluate(async ()=>{
    const files=new Set();
    const buttons=id=>[...document.querySelectorAll('#'+id+' button')];
    for(let i=0;i<buttons('platform').length;i++) {
      buttons('platform')[i].click();
      for(let j=0;j<buttons('stage').length;j++) {
        buttons('stage')[j].click();
        for(let k=0;k<2;k++) {
          document.getElementById('fixed').click();
          for(const img of document.images) {
            await img.decode();
            if(!img.naturalWidth || img.parentNode.href!==img.currentSrc) throw Error(img.src);
            files.add(img.currentSrc);
          }
        }
      }
    }
    return files.size;
  });
  assert.equal(images,rows.length);
  const min=Math.min(...rows.flatMap(r=>r.contrast));
  return 'menus.html 共 '+images+' 张，主按钮及当前选项最低对比度 '+min.toFixed(2)+'∶1';
}
