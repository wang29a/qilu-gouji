import { writePanelReview } from '../../../scripts/panel-review.mjs';
import assert from 'node:assert/strict';
import { buttonContrast, panelSample, panelThemes } from './panelSample.mjs';

// Exercise the actual hit targets. A store-only selection can conceal a
// renderer sorting the cards, or an overlay swallowing the second tap.
export async function returnOrder({context,url,screenshot}) {
  const {returning,repayment}=await panelSample();
  for(const edition of ['large','experimental']) for(const theme of panelThemes.slice(1)) {
    const mobile=edition==='experimental';
    const ctx=await context(mobile?390:1220,mobile?844:740,{isMobile:mobile,hasTouch:mobile});
    const p=await ctx.newPage();
    await p.addInitScript(({scene,paper})=>{
      localStorage.setItem('gouji_scene',scene);
      localStorage.setItem('gouji_paper',paper);
    },theme);
    await p.goto(url+edition+'.html?table&nodeal=1');
    if(mobile) await p.waitForFunction(()=>window.__expTable?.ready);
    else await p.waitForSelector('.hand-rack [data-card]');
    await p.evaluate(({view,avatars})=>{
      window.exchangeMoves=[];
      const store=window.qaStore, {roomSnapshot:room,seq}=store.getState();
      store.setState({connected:true,actionState:'ready',selectedCardIds:[],seq:seq+1,tableView:view,
        roomSnapshot:{...room,seats:room.seats.map((s,i)=>({...s,avatar:avatars[i]}))},
        sendGameAction:move=>window.exchangeMoves.push(move)});
    },{view:repayment,avatars:returning.avatars});
    const selection=()=>p.evaluate(()=>window.qaStore.getState().selectedCardIds);
    await p.getByRole('button',{name:'提示',exact:true}).click();
    assert.deepEqual(await selection(),[172,68]);
    for(const ids of [[68],[68,172]]) {
      if(mobile) {
        const card=await p.waitForFunction(()=>window.__expTable.visibleCardPoints().find(c=>c.id===172));
        const {x,y}=await card.jsonValue();
        await p.touchscreen.tap(x,y);
      } else {
        await p.locator('.hand-rack [data-card="172"]').click({position:{x:7,y:8}});
      }
      assert.deepEqual(await selection(),ids,edition+' '+theme.name+' 调换还贡顺序');
    }
    await p.getByRole('button',{name:/给秦琼 6 · 唐赛儿 5/}).click();
    const sheet=p.getByRole('dialog',{name:'本局进还贡'});
    await sheet.waitFor();
    await sheet.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
    assert.deepEqual(await sheet.locator('tbody strong').allTextContents(),['6','5']);
    assert.equal(await sheet.locator('.exchange-sheet').evaluate(el=>getComputedStyle(el).color),
      theme.dark?'rgb(246, 239, 224)':'rgb(11, 42, 43)');
    await screenshot(p,edition+'-'+theme.name+'-reversed');
    await sheet.getByRole('button',{name:'返回牌桌'}).click();
    await p.getByRole('button',{name:'确认还贡 2 张',exact:true}).click();
    assert.deepEqual(await p.evaluate(()=>window.exchangeMoves),[{type:'RETURN_TRIBUTE',cardIds:[68,172]}]);
    await ctx.close();
  }
  return '经典桌鼠标、焕新桌触屏均按点选顺序预览并提交，明湖夜色和夜景两种纸色通过';
}

// This fixture opens at 176 on page two. Changing an earlier play from
// either page should restore the list without changing this replay cursor.
async function tryFromList(p,id,mobile) {
  const dialog=p.getByRole('dialog',{name:'关键手'});
  const select=p.getByLabel('选择重打步骤');
  const back=()=>p.getByRole('button',{name:'返回列表',exact:true}).click();
  const focused=n=>p.waitForFunction(n=>document.activeElement?.value===String(n),n,{timeout:3000});
  const actions=()=>dialog.locator('.key-try').evaluateAll(items=>items.map(el=>el.getAttribute('aria-label')));
  assert.deepEqual(await actions(),['从第167手重打'],id);
  await dialog.locator('.key-jump[value="176"]').press('r');
  assert(await dialog.isVisible(),id+' 只可回看的护三不应开始练习');
  const button=dialog.getByRole('button',{name:'从第167手重打'});
  const bounds=await button.boundingBox();
  assert(bounds.width>=43 && bounds.height>=36,id+' 重打按钮过小');
  if(mobile) await button.tap(); else await button.click();
  assert.equal(await select.inputValue(),'166');
  assert.equal(await p.locator('.practice-target small').innerText(),'原局 · 四张9贴2');
  const cards=p.locator('.practice-rack .qilu-card');
  assert.equal(await cards.count(),6);
  await cards.nth(1).click({position:{x:7,y:8}});
  await p.locator('.practice-actions .primary').click();
  await p.waitForFunction(()=>document.querySelectorAll('.practice-rack .qilu-card').length===5);
  assert.equal(await p.locator('.practice-target small').count(),0,id+' 已改出单 9 仍显示原局选择');
  await back();
  await focused(169);
  assert.equal(await dialog.locator('[aria-current=true]').getAttribute('value'),'176');
  await dialog.getByRole('button',{name:'上一页'}).click();
  assert.deepEqual(await actions(),[1,24,45,122].map(n=>'从第'+n+'手重打'),id);
  await dialog.locator('.key-jump[value="7"]').focus();
  await p.keyboard.press('r');
  assert.equal(await select.inputValue(),'0');
  assert.equal(await p.locator('.practice-target small').innerText(),'原局 · 对 5');
  await back();
  await focused(7);
  assert.equal(await dialog.locator('[aria-current=true]').count(),0);
  await dialog.getByRole('button',{name:'下一页'}).click();
  assert.equal(await dialog.locator('[aria-current=true]').getAttribute('value'),'176');
}

// The two bottom places on the right share the same frame. Check which
// player was actually highlighted, not just where the progress bar stopped.
async function tryRanks(p,id,mobile,screenshot) {
  const report=p.locator('.rematch');
  const rows=report.locator('button.finish-row');
  const route=p.getByRole('region',{name:'牌路对照'});
  await report.waitFor();
  assert.equal(await rows.count(),6,id);
  const sizes=await rows.evaluateAll(nodes=>nodes.map(n=>[n.offsetHeight,n.scrollWidth-n.clientWidth]));
  assert(sizes.every(([h,w])=>h>=(id.includes('-844-390')?36:44) && w<=1),id+' 名次点按区域 '+JSON.stringify(sizes));
  const frames=[92,104,50,107,107,82];
  const names=['我 · 被闷 · 大落','鲁班 · 三科','王羲之 · 头科','我 · 二落','鲁班 · 大落','王羲之 · 二科'];
  for(const [i,frame] of frames.entries()) {
    const row=rows.nth(i);
    if (mobile) await row.tap(); else await row.press('Enter');
    await route.waitFor();
    assert.equal(await route.getByLabel('牌路进度').inputValue(),String(frame));
    const target=route.locator('.route-kind [data-target=true]');
    assert.equal(await target.getAttribute('aria-label'),names[i]);
    assert.equal(await route.locator('.route-side').nth(i<3?0:1).locator('[data-target=true]').count(),1);
    if (i===2) await screenshot(p,id+'-rank');
    if (i===4) await screenshot(p,id+'-rankPair');
    if (i%2) await p.keyboard.press('Escape');
    else await route.getByRole('button',{name:'返回对照'}).click();
    await report.waitFor();
    assert(await row.evaluate(n=>n===document.activeElement),id+' 返回时名次焦点丢失');
  }
  return frames;
}

async function tryPoints(p,id,mobile,screenshot) {
  const path=p.getByRole('region',{name:'牌路对照'});
  const button=path.getByRole('button',{name:'开点变化'});
  const slider=path.getByLabel('牌路进度');
  const expected=[
    [8,1,'吕雉','四张 A → 单 4',9],[13,0,'吕雉','对 A → 单 4',24],
    [26,0,'秦琼','三张 A → 单 4',45],[35,1,'秦琼','三张 A → 单 4',45],
    [58,0,'鲁班','单 4',96],[63,1,'唐赛儿','对 K → 单 4',91],
    [71,0,'我','六张 10 → 单 4',122],[75,0,'唐赛儿','五张 J → 单 4',129],
  ];
  const bounds=await slider.boundingBox();
  assert(bounds.width>=48,id+' 进度条太短 '+bounds.width);
  for(const [frame,side,name,label,choice] of expected) {
    if(mobile) await button.tap(); else await button.press('Enter');
    assert.equal(await slider.inputValue(),String(frame),id);
    const col=path.locator('.route-side').nth(side);
    assert.equal(await col.locator('.route-owner b').innerText(),name);
    assert.equal(await col.locator('[data-point]').innerText(),frame===58?'弃点':'开点');
    const contrast=await path.locator('[data-point],.route-progress button:enabled').evaluateAll(buttonContrast);
    assert(contrast.length && contrast.every(value=>value>=4.5),id+' 争点控件对比度 '+contrast);
    assert.equal(await col.locator('.route-kind').innerText(),label);
    assert.equal(await col.locator('.route-revise button').innerText(),'改第 '+choice+' 步');
    assert(await path.locator('.route-progress,.route-kind,.route-owner').evaluateAll(list=>
      list.every(el=>el.scrollWidth<=el.clientWidth+1)),id+' 争点对照超出边界');
    if(frame===13 || frame===58) await screenshot(p,id+(frame===13?'-point':'-forfeit'));
  }
  assert(await button.isDisabled());
  await path.getByRole('button',{name:'首次分歧'}).click();
  assert.equal(await slider.inputValue(),'1');
  assert.deepEqual(await slider.boundingBox(),bounds);
}

export async function panels({ context, url, screenshot, save, dir }, only='') {
  const { peek, long, duel, first, current, live, opening, before, end, game, avatars, index, prompt, payment, returning, repayment, exemption, receipt } = await panelSample();
  const results = [];
  for (const theme of panelThemes) {
    for (const [width,height] of [[320,568],[390,844],[844,390],[1220,740]]) {
      const id = [theme.name,width,height].join('-');
      const mobile = width < 1000;
      const ctx = await context(width,height,{isMobile:mobile,hasTouch:mobile});
      const p = await ctx.newPage();
      await p.addInitScript(({scene,paper})=>{
        localStorage.setItem('gouji_scene',scene);
        localStorage.setItem('gouji_paper',paper);
      },theme);
      await p.route('**/api/replays?**', async route => {
        const params=new URL(route.request().url()).searchParams;
        if(params.has('records')) return route.fulfill({json:[]});
        const match = params.get('matchId');
        await route.fulfill(match === game.summary.matchId ? {json:game} : {status:404});
      });
      await p.goto(url+'experimental.html?table&nodeal=1');
      await p.waitForFunction(()=>window.__expTable?.ready);
      const show = view => p.evaluate(({view,avatars})=>{
        const store=window.qaStore;
        const {roomSnapshot:room,seq}=store.getState();
        store.setState({
          token:'local-replay', playerId:'panel-player', roomSnapshot:{...room,seats:room.seats.map((s,i)=>({...s,avatar:avatars[i]}))},
          tableView:view,selectedCardIds:[],seq:seq+1,
        });
      },{view,avatars:view===long?duel.avatars:view===repayment?returning.avatars:
          view===first?opening.avatars:view===current?live.avatars:avatars});
      const inspect = async (selector,tag) => {
        const el=p.locator(selector);
        await el.waitFor();
        const info=await el.evaluate(el=>{
          const style=getComputedStyle(el), box=el.getBoundingClientRect();
          const inside=r=>r.left>=box.left-1 && r.right<=box.right+1 && r.top>=box.top-1 && r.bottom<=box.bottom+1;
          return {
            ink:style.color, paint:style.backgroundImage+' '+style.backgroundColor,
            visible:box.x>=-1 && box.y>=-1 && box.right<=innerWidth+1 && box.bottom<=innerHeight+1,
            overflow:[...el.querySelectorAll('article,article .avatar,.pocket-cards,.report-actions button,footer button')].filter(
              n=>!inside(n.getBoundingClientRect())).map(n=>n.className||n.tagName),
            clear:!el.classList.contains('round-reveal') || box.bottom<=document.querySelector('.report-actions button').getBoundingClientRect().top,
          };
        });
        await screenshot(p,id+'-'+tag);
        const pine='rgb(11, 42, 43)', cream='rgb(246, 239, 224)';
        assert.equal(info.ink, theme.dark?cream:pine, id+' '+tag);
        assert(info.paint.includes(theme.dark?pine:cream),id+' '+tag+' '+info.paint);
        assert(info.visible && info.clear && !info.overflow.length, id+' '+tag+' '+JSON.stringify(info));
      };
      if (only) {
        await show(before);
        await p.waitForFunction(id=>window.qaStore.getState().tableView.matchId===id,before.matchId);
        await show(end);
        await p.locator('.round-reveal').click();
        await p.locator('.report-body:not([inert]) .report-moments .report-moment').click();
        await p.getByRole('button',{name:'关键手',exact:true}).click();
        if (only==='ranks') {
          await p.getByRole('button',{name:'从第167手重打'}).click();
          await p.getByLabel('选择重打步骤').selectOption('8');
          await p.getByRole('button',{name:'过',exact:true}).click();
          await p.getByRole('button',{name:'AI 打完',exact:true}).click();
          await p.locator('.rematch').waitFor();
          await inspect('.review-shell','rematch');
          const frames=await tryRanks(p,id,mobile,screenshot);
          // Revise the right-hand timeline, then check that the previous
          // right-hand result is now on the left with its own frame index.
          const action=name=>p.getByRole('button',{name,exact:true}).click();
          await action('看牌路');
          await tryPoints(p,id,mobile,screenshot);
          await action('返回对照');
          await action('原局 · 王羲之 · 头科');
          await action('重打 · 改第 67 步');
          assert.equal(await p.locator('.practice-target small').innerText(),'上次 · 三张 J');
          await action('过');
          await action('AI 打完');
          for (const [label,step,frame] of [['上次 · 王羲之 · 二科',123,33],['本次 · 王羲之 · 头科',90,11]]) {
            await action(label);
            assert.equal(await p.getByLabel('牌路进度').inputValue(),String(frame));
            assert.equal(await p.locator('.route-side:has([data-target=true]) h4 span').innerText(),'第 '+step+' 步');
            await action('返回对照');
          }
          await p.getByRole('button',{name:'返回列表'}).click();
          await p.getByRole('dialog',{name:'关键手'}).waitFor();
          assert.equal(await p.locator('.key-jump[aria-current=true]').getAttribute('value'),'176');
          results.push({id,frames,revised:[33,11]});
          save('rank-actions',results);
          await ctx.close();
          continue;
        }
        await p.locator('.key-hands').evaluate(el=>Promise.all(el.getAnimations({subtree:true})
          .filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
        await inspect('.key-hands','marks');
        await tryFromList(p,id,mobile);
        await p.keyboard.press('Escape');
        assert.equal(await p.getByLabel('复盘进度').inputValue(),'176');
        results.push({id,step:176,practice:[167,1]});
        save('key-actions',results);
        await ctx.close();
        continue;
      }
      for (const [view,stage,expected] of [[exemption,'waiver','吕雉抗贡 · 全桌免交'],[receipt,'exchange','暗还 1 张']]) {
        await show(view);
        await p.getByRole('button',{name:'菜单',exact:true}).click();
        await p.locator('.rules-link').click();
        const entries=p.locator('.rule-drawer .opening-ledger');
        await entries.waitFor({timeout:4000});
        assert((await entries.innerText()).includes(expected),id+' '+stage);
        assert.equal(await p.locator('.rule-drawer .drawer-tabs button',{hasText:'牌记'}).count(),0);
        await entries.evaluate(el=>Promise.all(el.closest('dialog').getAnimations({subtree:true}).map(a=>a.finished)));
        assert(await entries.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().top<innerHeight),id+' '+stage);
        await screenshot(p,id+'-'+stage);
        await p.locator('.rule-drawer [aria-label="关闭规则"]').click();
        await entries.waitFor({state:'detached'});
      }
      await show(payment);
      await p.evaluate(()=>{
        window.exchangeMoves=[];
        window.qaStore.setState({connected:true,actionState:'ready',selectedCardIds:[106,48,49],
          sendGameAction:move=>window.exchangeMoves.push(move)});
      });
      await p.waitForFunction(()=>window.__expTable.inspectLayoutBoxes().trickPlaque);
      // The tribute plaque is Pixi, the controls are DOM. A correct menu
      // alone doesn't tell us if both updated over a moonlit table.
      const checkPayment=async dark=>{
        // The canvas redraws immediately, while the buttons interpolate
        // their colours. Inspect the final frame of the real transition.
        const controlsSelector='.exp-tools .table-preferences, .exp-controls .play-actions .trustee-control';
        const controls=await p.locator(controlsSelector).evaluateAll(async elements=>{
          await Promise.all(elements.flatMap(el=>el.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
          return elements.map(el=>getComputedStyle(el).backgroundColor);
        });
        assert.equal(controls.length,2);
        for(const color of controls) assert.equal(color,dark?'rgb(11, 42, 43)':'rgb(246, 239, 224)',id+' 牌桌操作');
        const box=await p.evaluate(()=>window.__expTable.inspectLayoutBoxes().trickPlaque);
        const png=await p.screenshot({clip:box,scale:'css'});
        const {light,ink}=await p.evaluate(async data=>{
          const img=new Image();
          img.src='data:image/png;base64,'+data;
          await img.decode();
          const ctx=document.createElement('canvas').getContext('2d');
          ctx.canvas.width=img.width;
          ctx.canvas.height=img.height;
          ctx.drawImage(img,0,0);
          const pixels=ctx.getImageData(0,0,img.width,img.height).data;
          let light=0,ink=0;
          for(let i=0;i<pixels.length;i+=4) {
            const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
            if(r>208 && g>195 && b>164 && r>b) light++;
            if(r<45 && g>r+10 && b>r+10 && g<86 && b<86) ink++;
          }
          return {light:light*4/pixels.length,ink:ink*4/pixels.length};
        },png.toString('base64'));
        assert((dark?ink:light)>.55,id+' 进贡牌匾 '+JSON.stringify({light,ink,dark}));
      };
      await checkPayment(theme.dark);
      for (const dark of [!theme.dark, theme.dark]) {
        const frame=await p.evaluate(dark=>{
          document.documentElement.dataset.paperTone=dark?'ink':'xuan';
          return window.__expTable.renderCount;
        },dark);
        await p.waitForFunction(frame=>window.__expTable.renderCount>frame,frame);
        await checkPayment(dark);
      }
      await screenshot(p,id+'-payment');
      const exchange=p.locator('.exchange-open');
      for(const paying of [true,false]) {
        const ids=paying?[106,48,49]:[172,68];
        if(!paying) {
          await show(repayment);
          await p.getByRole('button',{name:'提示',exact:true}).click();
          await checkPayment(theme.dark);
          await screenshot(p,id+'-repayment');
        }
        const text=paying?'给秦琼 小王 · 王羲之 对 2':'给秦琼 5 · 唐赛儿 6';
        assert((await exchange.getAttribute('aria-label')).includes(text));
        await exchange.click();
        const sheet=p.getByRole('dialog',{name:'本局进还贡'});
        await sheet.waitFor({timeout:3000});
        await sheet.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
        assert.deepEqual(await sheet.locator('tbody strong').allTextContents(),paying?['小王','对 2']:['5','6']);
        assert.equal(await sheet.locator('[data-mine=false] strong').count(),0);
        assert(await sheet.locator('.tribute-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await inspect('.exchange-sheet',paying?'pending':'returnPlan');
        if (paying) await sheet.getByRole('button',{name:'返回牌桌'}).click();
        else await p.keyboard.press('Escape');
        await sheet.waitFor({state:'detached'});
        assert.deepEqual(await p.evaluate(()=>window.qaStore.getState().selectedCardIds),ids);
        if(!paying) {
          await p.evaluate(()=>window.qaStore.getState().setSelectedCardIds([68,172]));
          await p.getByRole('button',{name:/给秦琼 6 · 唐赛儿 5/}).waitFor({timeout:3000});
          await p.getByRole('button',{name:'提示',exact:true}).click();
        }
        await p.getByRole('button',{name:paying?'确认进贡 3 张':'确认还贡 2 张',exact:true}).click();
        assert.deepEqual(await p.evaluate(()=>window.exchangeMoves.splice(0)),[
          {type:paying?'SUBMIT_TRIBUTE':'RETURN_TRIBUTE',cardIds:ids},
        ]);
      }
      await show(prompt);
      await p.evaluate(()=>{
        const store=window.qaStore;
        window.testPlays=[];
        store.setState({preferences:{...store.getState().preferences,confirmPlay:true},
          selectedCardIds:[160],connected:true,actionState:'ready',sendGameAction:a=>window.testPlays.push(a)});
      });
      const burn=p.locator('.burn-command:enabled');
      const dialog=p.getByRole('dialog',{name:'确认烧牌',exact:true});
      await burn.click();
      await dialog.waitFor();
      await dialog.evaluate(el=>Promise.all(el.getAnimations({subtree:true})
        .filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished)));
      await inspect('.play-check','confirm');
      assert.equal(await dialog.locator('.qilu-card').getAttribute('data-rank'),'SJ');
      await dialog.getByRole('button',{name:'取消'}).click();
      assert.deepEqual(await p.evaluate(()=>window.testPlays),[]);
      await burn.click();
      await dialog.getByRole('button',{name:'确认烧牌'}).click();
      assert.deepEqual(await p.evaluate(()=>window.testPlays),[{type:'PLAY_CARDS',cardIds:[160],asBurn:true}]);
      await show(peek);
      await p.keyboard.down('Space');
      await inspect('.table-peek section','peek');
      assert.deepEqual(await p.locator('.table-peek article b').allTextContents(),
        peek.previousTrick.map(play=>peek.seats[play.seat].nickname));
      const offset = await p.locator('.table-peek section').evaluate(el=>{
        const r=el.getBoundingClientRect();
        const boxes=Array.from(el.querySelectorAll('article'),card=>card.getBoundingClientRect());
        const last=boxes.at(-1), first=boxes.find(b=>Math.abs(b.top-last.top)<1);
        return (first.left+last.right-r.left-r.right)/2;
      });
      assert(Math.abs(offset)<1,id+' 回看末行偏移 '+offset+'px');
      await p.keyboard.up('Space');
      await p.locator('.table-peek').waitFor({state:'detached'});
      await show(long);
      await p.waitForFunction(()=>window.qaStore.getState().tableView.previousTrick?.length===8);
      const panel=p.locator('.table-peek');
      const labels=()=>panel.locator('article small').allTextContents();
      const boundsOfPage=()=>panel.locator('section').boundingBox();
      const touch=async (type,dx=0)=>{
        const canvas=p.locator('.exp-canvas-host canvas');
        const pos=await canvas.evaluate(el=>{
          const r=el.getBoundingClientRect();
          const style=getComputedStyle(document.querySelector('.table-light').parentElement);
          return {x:r.left+parseFloat(style.getPropertyValue('--pile-x')),y:r.top+parseFloat(style.getPropertyValue('--pile-y'))};
        });
        await canvas.dispatchEvent(type,{pointerId:41,isPrimary:true,pointerType:'touch',button:0,clientX:pos.x+dx,clientY:pos.y});
      };
      if(mobile) await touch('pointerdown');
      else await p.keyboard.down('Space');
      await panel.waitFor({timeout:2000});
      await inspect('.table-peek section','recent');
      const recentBounds=await boundsOfPage();
      assert.deepEqual(await labels(),['单 10','单 K','单 A','单 2']);
      assert.equal(await panel.locator('[data-winner=true] small').innerText(),'单 2');
      assert.deepEqual(await panel.locator('.peek-replies .avatar').evaluateAll(els=>els.map(el=>+el.dataset.avatar)),
        [0,1,2,3,3].map(i=>duel.avatars[i]));
      assert.equal(await panel.locator('article b').first().evaluate(el=>getComputedStyle(el).translate), 'none');
      if(mobile) await touch('pointermove',65);
      else await p.keyboard.press('ArrowLeft');
      await panel.locator('output').filter({hasText:'1 / 2'}).waitFor({timeout:1800});
      await inspect('.table-peek section','earlier');
      assert.deepEqual(await boundsOfPage(),recentBounds,id+' 翻页时回看窗跳动');
      assert.deepEqual(await labels(),['单 5','单 6','单 8','单 9']);
      const drift=await panel.locator('article').evaluateAll(plays=>plays.map(play=>{
        const box=play.getBoundingClientRect();
        const top=play.querySelector('b').getBoundingClientRect().top;
        const bottom=play.querySelector('small').getBoundingClientRect().bottom;
        return Math.abs((top+bottom-box.top-box.bottom)/2);
      }));
      assert.ok(drift.every(n=>n<=2),id+' 无过牌页内容未居中 '+drift);
      assert.equal(await panel.locator('[data-winner=true]').count(),0);
      if(mobile) await touch('pointermove');
      else await p.keyboard.press('ArrowRight');
      await panel.locator('output').filter({hasText:'2 / 2'}).waitFor({timeout:1800});
      if(mobile) await touch('pointerup');
      else await p.keyboard.up('Space');
      await panel.waitFor({state:'detached'});
      assert.deepEqual(await p.evaluate(()=>window.qaStore.getState().selectedCardIds),[]);
      for(const start of [true,false]) {
        const view=start?first:current;
        await show(view);
        await p.waitForFunction(n=>window.qaStore.getState().tableView.currentTrick.history.length===n,
          view.currentTrick.history.length);
        if(mobile) await touch('pointerdown');
        else await p.keyboard.down('Space');
        await panel.waitFor({timeout:2000});
        if(!start) {
          assert.equal(await panel.locator('h3').innerText(),'上一轮');
          await panel.locator('.peek-next').waitFor();
          if(mobile) await touch('pointermove',-70);
          else await p.keyboard.press('ArrowRight');
        }
        await panel.locator('h3').filter({hasText:'本轮'}).waitFor({timeout:1800});
        await inspect('.table-peek section',start?'opening':'live');
        assert.deepEqual(await labels(),start?['单 9','单 10','单 K','单 A']:['三张 7','三张 8','三张 J']);
        assert.equal(await panel.locator('[data-winner=true]').count(),0);
        assert.equal(await panel.locator('[data-current=true] small').innerText(),start?'单 A':'三张 J');
        assert.equal(await panel.locator('footer').innerText(),start?'你跟牌 · 1 张':'你跟牌 · 3 张');
        assert.deepEqual(await panel.locator('.peek-replies .avatar').evaluateAll(els=>els.map(el=>+el.dataset.avatar)),
          (start?[0,1,2,3]:[4,5]).map(i=>(start?opening:live).avatars[i]));
        if(mobile) await touch('pointermove',start?70:0);
        else await p.keyboard.press('ArrowLeft');
        if(start) {
          await panel.locator('output').filter({hasText:'1 / 2'}).waitFor();
          assert.deepEqual(await labels(),['单 5','单 6','单 8']);
          assert.equal(await panel.locator('[data-current=true]').count(),0);
        } else await panel.locator('h3').filter({hasText:'上一轮'}).waitFor();
        if(mobile) await touch('pointerup');
        else await p.keyboard.up('Space');
        await panel.waitFor({state:'detached'});
        assert.deepEqual(await p.evaluate(()=>window.qaStore.getState().selectedCardIds),[]);
      }
      await show(before);
      await p.waitForFunction(id=>window.qaStore.getState().tableView.matchId===id,before.matchId);
      await show(end);
      const intro=p.locator('.round-reveal');
      await intro.waitFor();
      await p.waitForFunction(()=>getComputedStyle(document.querySelector('.round-reveal section')).opacity==='1');
      assert.equal(await intro.locator('section b').innerText(),end.moment.kind);
      assert.equal(await intro.locator('section b').evaluate(el=>getComputedStyle(el).color),'rgb(255, 242, 215)');
      assert.equal(await intro.locator('article').count(),6);
      await inspect('.round-reveal','reveal');
      if(width!==844) await intro.click();
      await p.locator('.report-body:not([inert])').waitFor();
      const jump=p.locator('.report-moments .report-moment');
      await jump.waitFor();
      await p.waitForFunction(()=>getComputedStyle(document.querySelector('.report-body')).opacity==='1');
      await inspect('.round-report','report');
      const visibleRanks=await p.locator('.report-body').evaluate(el=>{
        const box=el.getBoundingClientRect();
        return Array.from(el.querySelectorAll('.result-seat')).filter(row=>{
          const r=row.getBoundingClientRect();
          return r.width>0 && r.height>0 && r.top>=box.top-1 && r.bottom<=box.bottom+1
            && r.left>=box.left-1 && r.right<=box.right+1;
        }).length;
      });
      assert.equal(visibleRanks,6,id+' 首屏应显示六家名次');
      assert.equal(await p.locator('.result-seat[data-me=true] b').innerText(),'我');
      assert((await jump.innerText()).includes(end.moment.kind));
      const dues=p.getByRole('button',{name:'下局贡单'});
      await dues.click();
      const summary=p.locator('.tribute-sheet');
      await summary.waitFor();
      await summary.evaluate(el=>Promise.all(el.closest('dialog').getAnimations({subtree:true})
        .filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished)));
      await p.waitForFunction(()=>['.tribute-sheet','dialog[open]'].every(s=>getComputedStyle(document.querySelector(s)).opacity==='1'));
      await inspect('.tribute-sheet','dues');
      assert.deepEqual(await summary.locator('.tribute-totals b').allTextContents(),['我应交 3 张','我应收 0 张','联邦净贡 -1']);
      assert.equal(await summary.locator('tr[data-mine=true]').count(),2);
      assert.equal(await summary.locator('tbody tr').count(),5);
      const overflow=await summary.evaluate(el=>[el,el.querySelector('.tribute-scroll')].some(n=>n.scrollWidth>n.clientWidth+1));
      assert(!overflow,id+' 贡单溢出');
      if(width===320) await p.keyboard.press('Escape');
      else await summary.getByRole('button',{name:'返回战报'}).click();
      await dues.waitFor();
      await p.waitForFunction(()=>document.activeElement?.classList.contains('tribute-open'));
      await p.locator('.round-report').getByText('私人教练').click();
      await p.locator('.coach-page article').waitFor();
      const sheet=p.locator('.review-shell');
      await sheet.evaluate(e=>Promise.all(e.closest('dialog').getAnimations({subtree:true})
        .filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
      const lesson=p.locator('.coach-page');
      assert.match(await lesson.locator('nav [aria-pressed=true]').innerText(),/120/);
      assert.equal(await lesson.locator('.qilu-card[data-rank="2"]').count(),1);
      assert.equal(await lesson.locator('.coach-lines dd').first().innerText(),'11');
      const study=async stage=>{
        const bounds=await sheet.evaluate(el=>{
          const node=el.firstElementChild;
          const box=el.getBoundingClientRect();
          const controls=Array.from(node.querySelectorAll('button'),btn=>btn.getBoundingClientRect());
          const visible=controls.every(r=>r.top>=box.top-1 && r.bottom<=box.bottom+1);
          return {fit:visible && node.scrollWidth<=node.clientWidth+1 && box.x>=-1 && box.right<=innerWidth+1 &&
            box.y>=-1 && box.bottom<=innerHeight+1,ink:getComputedStyle(el).color};
        });
        assert(bounds.fit,id+' '+stage);
        assert.equal(bounds.ink,theme.dark?'rgb(246, 239, 224)':'rgb(11, 42, 43)');
        await screenshot(p,id+'-'+stage);
      };
      await study('coach');
      await lesson.getByText('看推演').click();
      const projection=p.getByLabel('两路推演');
      await projection.waitFor();
      await study('projection');
      assert.deepEqual(await projection.locator('h4 span').allTextContents(),['第 120 步','第 120 步']);
      await projection.getByText('开点变化').click();
      assert.equal(await projection.getByLabel('牌路进度').inputValue(),'5');
      assert.equal(await projection.locator('[data-point]').innerText(),'开点');
      assert.equal(await projection.locator('.route-kind').first().innerText(),'六张 10 → 单 4');
      await study('coachPoint');
      await projection.getByText('领牌变化').click();
      assert.deepEqual(await projection.locator('.route-owner b').allTextContents(),['我','秦琼']);
      assert.deepEqual(await projection.locator('.route-kind b').allTextContents(),['六张 10','对 9']);
      await study('coachLead');
      await projection.getByText('跳到走科').click();
      assert.equal(await projection.locator('.route-place').innerText(),'二科');
      await study('coachFinish');
      await p.keyboard.press('Escape');
      await lesson.getByText('返回',{exact:true}).click();
      await jump.click();
      assert.equal(Number(await p.getByLabel('复盘进度').inputValue()),index+1,id+' 错误回合');
      assert((await p.locator('.review-now strong').innerText()).startsWith(game.players[end.moment.seat].nickname));
      await screenshot(p,id+'-replay');
      const click = name => p.getByRole('button',{name,exact:true}).click();
      await click('关键手');
      const marks=p.getByRole('dialog',{name:'关键手'});
      const go = n => marks.locator('.key-rows button[value="'+n+'"]').click();
      await marks.waitFor();
      await marks.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
      const selected=marks.locator('[aria-current=true]');
      assert.equal(await selected.getAttribute('value'),'176');
      assert.deepEqual(await selected.locator('b,strong,em').allTextContents(),['吕雉','单 K','护三','秦琼']);
      const clipped=await marks.locator('.key-rows').evaluate(el=>
        [el,...el.querySelectorAll('b,strong,small')].filter(n=>n.scrollWidth>n.clientWidth+1 || n.scrollHeight>n.clientHeight+1)
          .map(n=>[n.className||n.innerText,n.scrollWidth,n.clientWidth,n.scrollHeight,n.clientHeight]));
      assert(!clipped.length,id+' 关键手排版 '+JSON.stringify(clipped));
      await inspect('.key-hands','marks');
      await tryFromList(p,id,mobile);
      await click('上一页');
      await p.keyboard.press('Escape');
      await marks.waitFor({state:'hidden'});
      await p.waitForFunction(()=>document.activeElement?.textContent==='关键手');
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'176');
      await p.keyboard.press('m');
      await marks.waitFor();
      await p.keyboard.press('ArrowUp');
      await p.keyboard.press('Enter');
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'169');
      assert.match(await p.locator('.review-now').innerText(),/秦琼 闷住 我/);
      const select = p.getByLabel('选择重打步骤');
      const change=p.getByRole('button',{name:'改第167手',exact:true});
      assert(await change.isVisible());
      assert(await change.evaluate(b=>b.scrollWidth<=b.clientWidth+1 && b.getBoundingClientRect().right<=innerWidth));
      if(width<=390) {
        const clipped=await p.locator('.review-meta > strong, .review-meta > span, .review-actions button')
          .evaluateAll(items=>items.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.innerText));
        assert.deepEqual(clipped,[],id+' 复盘标题或操作被截断');
      }
      await screenshot(p,id+'-rewind');
      await change.click();
      assert.equal(await select.inputValue(),'166');
      await screenshot(p,id+'-trial');
      await click('返回复盘');
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'169');
      await click('关键手');
      await go(180);
      assert.match(await p.locator('.review-now').innerText(),/鲁班 闷住 吕雉/);
      assert.equal(await p.locator('.review-actions .primary').count(),0);
      await click('关键手');
      await click('上一页');
      await go(124);
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'124');
      await click('改第122手');
      assert.equal(await select.inputValue(),'121');
      await click('返回复盘');
      await click('关键手');
      await click('下一页');
      await go(176);
      assert.match(await p.locator('.review-now').innerText(),/吕雉 为 秦琼 护三/);
      assert.equal(await p.locator('.review-actions .primary').count(),0);
      await click('关键手');
      await go(169);
      await change.click();
      await select.selectOption('8');
      await click('过');
      await click('AI 打完');
      const report=p.locator('.rematch');
      await report.waitFor();
      assert.match(await report.locator('h3').innerText(),/第 9 步/);
      assert.deepEqual(await report.locator('.comparison strong').allTextContents(),['单 A','过牌']);
      assert.deepEqual(await report.locator('[data-self=true] span:not(.avatar)').allTextContents(),['我','我']);
      await inspect('.review-shell','rematch');
      const bounds=await report.evaluate(n=>{
        const r=n.getBoundingClientRect(), outer=n.closest('.practice').getBoundingClientRect();
        return {top:r.top-outer.top, bottom:outer.bottom-r.bottom, overflow:n.scrollWidth-n.clientWidth};
      });
      assert(bounds.top>=-1&&bounds.bottom>=-1&&bounds.overflow<=1,id+' 对照首屏 '+JSON.stringify(bounds));
      await tryRanks(p,id,mobile,screenshot);
      await click('看牌路');
      const path=p.getByRole('region',{name:'牌路对照'});
      const slider=p.getByLabel('牌路进度');
      const progressY=async()=>slider.evaluate(n=>n.getBoundingClientRect().top);
      const anchor=await progressY();
      const checkPath=async tag=>{
        const contrast=await path.locator('.route-nav button,.route-revise button').evaluateAll(buttonContrast);
        assert(contrast.length===4 && contrast.every(c=>c>=4.5),id+' '+tag+' 按钮对比度 '+contrast);
        await inspect('.review-shell',tag);
        assert(await p.locator('.practice-log').isHidden());
        assert(Math.abs(await progressY()-anchor)<1,id+' 翻步时进度条跳动');
        const fits=await path.evaluate(n=>{
          const outer=n.closest('.practice').getBoundingClientRect(),box=n.getBoundingClientRect();
          return box.top>=outer.top-1 && box.bottom<=outer.bottom+1 &&
            [...n.querySelectorAll('.route-side,.route-cards,.route-passes,.route-nav,.practice-actions')]
              .every(el=>el.scrollWidth<=el.clientWidth+1);
        });
        assert(fits,id+' '+tag+' 牌路溢出');
      };
      assert.equal(await slider.inputValue(),'1');
      assert.deepEqual(await path.locator('h4 span').allTextContents(),['第 9 步','第 9 步']);
      assert.equal(await path.locator('[data-rank=A][data-suit=S]').count(),1);
      assert.equal(await path.locator('.route-cards strong').innerText(),'过牌');
      await checkPath('path');
      await tryPoints(p,id,mobile,screenshot);
      await p.keyboard.press('ArrowRight');
      assert.equal(await slider.inputValue(),'2');
      await click('上一步');
      assert.equal(await slider.inputValue(),'1');
      await click('领牌变化');
      assert.deepEqual(await path.locator('h4 span').allTextContents(),['第 13 步','第 15 步']);
      assert.deepEqual(await path.locator('.route-kind').allTextContents(),['单 6','四张 5']);
      assert.equal(await path.locator('.route-owner em').count(),2);
      assert.equal(await path.locator('[data-rank="5"]').count(),4);
      await checkPath('swing');
      await click('跳到走科');
      assert.equal(await slider.inputValue(),'50');
      assert.deepEqual(await path.locator('h4 span').allTextContents(),['第 84 步','第 73 步']);
      assert.equal(await path.locator('.route-kind > span').getAttribute('aria-label'),'王羲之 · 头科');
      assert.deepEqual(await path.locator('.route-revise button').allTextContents(),['改第 73 步','改第 67 步']);
      const revise=path.locator('.route-revise button').last();
      await path.locator('.route-revise button').first().press('Tab');
      assert(await revise.evaluate(b=>b.matches(':focus-visible')&&getComputedStyle(b).outlineStyle!=='none'),id+' 键盘焦点');
      if(!mobile)await revise.hover();
      await checkPath('finish');
      for(let i=0;i<4;i++) await click('跳到走科');
      assert.equal(await path.locator('[data-trapped=true]').getAttribute('aria-label'),'我 · 被闷 · 大落');
      await slider.press('End');
      assert(await path.getByRole('button',{name:'下一步'}).isDisabled());
      assert(await path.getByRole('button',{name:'跳到走科'}).isDisabled());
      assert.equal(await path.locator('.route-kind > span').count(),2);
      assert(await path.locator('.route-kind').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      assert(Math.abs(await progressY()-anchor)<1,id+' 结束时进度条跳动');
      await click('首次分歧');
      assert.equal(await slider.inputValue(),'1');
      if(width===320) await p.keyboard.press('Escape');
      else await click('返回对照');
      await report.waitFor();
      assert.equal(await p.evaluate(()=>document.activeElement?.textContent),'看牌路');
      assert.equal(await select.inputValue(),'8');
      await click('再试一次');
      assert.equal(await select.inputValue(),'8');
      await click('过');
      await click('AI 打完');
      await click('回看原手');
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'9');
      assert.match(await p.locator('.review-now strong').innerText(),/A/);
      await click('换一手');
      await select.selectOption('8');
      await click('过');
      await click('AI 打完');
      await click('看牌路');
      await click('跳到走科');
      await click('重打 · 改第 67 步');
      assert.equal(await select.inputValue(),'66');
      assert.equal(await p.locator('.practice-rack .qilu-card').count(),16);
      assert.match(await p.locator('.practice-target strong').innerText(),/吕雉.*三张 9/);
      await click('过');
      await click('AI 打完');
      await report.waitFor();
      assert.match(await report.locator('h3').innerText(),/第 67 步/);
      assert.deepEqual(await report.locator('.comparison strong').allTextContents(),['三张 J','过牌']);
      assert.deepEqual(await report.locator('.comparison h4').allTextContents(),['上次联邦负','本次联邦负']);
      await inspect('.review-shell','revise');
      await click('再试一次');
      assert.equal(await select.inputValue(),'66');
      assert.match(await p.locator('.practice-target strong').innerText(),/吕雉.*三张 9/);
      await click('过');
      await click('AI 打完');
      await click('回到原局');
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'9');
      assert.match(await p.locator('.review-now strong').innerText(),/A/);
      await p.getByLabel('关闭复盘').click();
      await jump.waitFor();
      assert.equal(await intro.count(),0,'从复盘返回不应重播结算');
      // Reload the client and enter from the actual career tab, with no branch in memory.
      const records=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('gouji_practice_panel-player') ?? '[]'));
      const history=await records();
      assert.equal(history[0]?.saved?.start,66);
      assert.equal(history[0]?.saved?.base?.origin,8);
      await p.reload();
      await p.waitForFunction(()=>window.__expTable?.ready);
      await p.evaluate(()=>window.qaStore.setState({token:'local-replay',playerId:'panel-player',
        roomSnapshot:undefined,tableView:undefined}));
      await click('生涯统计');
      await click('本机练习');
      const entries=p.locator('.record-book .record-row');
      await entries.first().waitFor();
      assert.equal(history.length,5);
      assert.equal(await entries.count(),2);
      assert.match(await entries.first().innerText(),/三张 J → 过牌[\s\S]*第 67 步[\s\S]*2 次[\s\S]*看对照/);
      assert.match(await entries.last().innerText(),/单 A → 过牌[\s\S]*3 次/);
      await p.locator('.career-tabs').evaluate(el=>Promise.all(el.getAnimations({subtree:true})
        .filter(a=>a.effect.getComputedTiming().iterations!==Infinity).map(a=>a.finished)));
      assert(await entries.evaluateAll(rows=>rows.every(row=>row.scrollWidth<=row.clientWidth+1)),id+' 练习记录溢出');
      await p.waitForFunction(()=>getComputedStyle(document.querySelector('dialog[open]')).opacity==='1');
      await inspect('.review-shell','saved');
      await entries.first().click();
      await report.waitFor();
      await inspect('.review-shell','reopened');
      assert.deepEqual(await report.locator('.comparison strong').allTextContents(),['三张 J','过牌']);
      assert.deepEqual(await records(),history,'重开对照不新增练习记录');
      await click('看牌路');
      assert.deepEqual(await path.locator('h4 span').allTextContents(),['第 67 步','第 67 步']);
      await click('返回对照');
      await click('再试一次');
      assert.equal(await p.locator('.practice-rack .qilu-card').count(),16);
      assert.match(await p.locator('.practice-target strong').innerText(),/吕雉.*三张 9/);
      await click('返回生涯');
      await entries.last().click();
      await report.waitFor();
      assert.deepEqual(await report.locator('.comparison strong').allTextContents(),['单 A','过牌']);
      await click('回看原手');
      assert.equal(await p.getByLabel('复盘进度').inputValue(),'9');
      results.push({id,kind:end.moment.kind,seat:end.moment.seat,step:index+1,coach:true,transfers:true,live:true,marks:true,rewind:167});
      save('panels',results);
      await ctx.close();
    }
  }
  if (only==='keys') return results.length+' 组关键手跳转、直接重打与列表返回通过';
  if (only==='ranks') return results.length+' 组两栏名次、开点弃点、走科定位和焦点返回通过';
  console.log(writePanelReview(dir,{web:dir,study:true,transfers:true,live:true,marks:true,rewind:true}));
  return results.length+' 组明暗、回看、战报与复盘定位通过';
}
