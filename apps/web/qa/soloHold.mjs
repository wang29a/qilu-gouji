import assert from 'node:assert/strict';

// Play through a real socket. Only the isolated server's seed, lineup and bot
// delay are fixed. Stop at a human decision with a previous trick to inspect.
async function reachDecision(page) {
  await page.waitForSelector('.play-actions');
  await page.evaluate(async () => {
    const until = Date.now()+20_000;
    while (Date.now()<until) {
      const {tableView:view, actionState} = window.qaStore.getState();
      if (view && actionState==='ready' && view.allowedActions.length) {
        const buttons = [...document.querySelectorAll('.play-actions button:enabled')];
        const play = buttons.find(b=>b.matches('.gold,.burn-command'));
        const hint = buttons.find(b=>b.innerText.trim()==='提示');
        const pass = buttons.find(b=>b.innerText.trim()==='过');
        if (play && view.previousTrick?.length && view.currentTrick.history.length<=6 &&
            view.currentTrick.repliesByPlay?.some(row=>row.length) && !view.turnSubState.mustPlayFour) return;
        (play ?? hint ?? pass)?.click();
      }
      await new Promise(ok=>setTimeout(ok,70));
    }
    throw Error('没有进入可出牌的回看场景');
  });
}

export async function soloHold({context,url,save,screenshot,freezing}) {
  const results=[];
  for (const edition of ['classic','renew']) {
    const ctx=await context(390,844);
    const page=await ctx.newPage();
    await page.setViewportSize({width:390,height:844});
    const cdp=await ctx.newCDPSession(page);
    let connections=0;
    page.on('websocket',()=>connections++);
    const background=async(freeze=false)=>{
      const previous=connections;
      const changes=await page.evaluate(()=>window.qaVisibility.length);
      const other=await ctx.newPage();
      await other.bringToFront();
      await page.waitForFunction(()=>document.hidden && window.qaStore.getState().tableView?.soloPause?.paused,
        null,{polling:50});
      if (freeze) {
        freezing.add(page);
        await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
      }
      await page.waitForTimeout(500);
      if (freeze) await cdp.send('Page.setWebLifecycleState',{state:'active'});
      await page.bringToFront();
      await other.close();
      await page.waitForFunction(()=>{
        const s=window.qaStore.getState();
        return !document.hidden && s.connected && s.actionState==='ready' &&
          s.tableView?.soloPause?.paused && !s.tableView.soloPause.peek;
      });
      freezing.delete(page);
      assert.deepEqual(await page.evaluate(n=>window.qaVisibility.slice(n),changes),['hidden','visible']);
      if (!freeze) assert.equal(connections,previous,'普通切后台断开了连接');
    };
    const button=name=>page.getByRole('button',{name,exact:true}).last();
    const click=name=>button(name).click();
    const selection=()=>page.evaluate(()=>{
      const s=window.qaStore.getState();
      return {match:s.tableView.matchId,seq:s.seq,ids:s.selectedCardIds};
    });
    const pause=()=>page.evaluate(()=>window.qaStore.getState().tableView.soloPause);
    const playing=()=>page.waitForFunction(()=>window.qaStore?.getState().tableView?.soloPause?.paused===false);
    const resume=async()=>{
      await click(edition==='classic'?'继续':'继续对局');
      await playing();
    };
    const progress=[];
    const checkpoint=step=>{ progress.push(step); save('hold-progress',{edition,progress}); };
    await page.addInitScript(edition=>{
      localStorage.setItem('gouji_scene',edition==='classic'?'minghu':'taishan');
      localStorage.setItem('gouji_paper','scene');
      localStorage.setItem('gouji_edition',edition);
      window.qaVisibility=[];
      document.addEventListener('visibilitychange',()=>window.qaVisibility.push(document.visibilityState));
    },edition);
    await page.goto(url);
    await page.fill('#nickname','回看验收');
    await click('进入大厅');
    await click('快速开局');
    await reachDecision(page);
    const hand=await selection();
    assert.ok(hand.ids.length);
    checkpoint('decision');
    const open=async()=>{
      await page.keyboard.down('Space');
      await page.locator('.table-peek').waitFor();
      await page.waitForFunction(()=>window.qaStore.getState().tableView?.soloPause?.peek);
      assert.equal(await page.locator('dialog[open]').count(),0);
    };
    await open();
    const frozen=await pause();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    await screenshot(page,edition+'-hold');
    await page.keyboard.press('ArrowRight');
    await page.locator('.table-peek[data-live=true]').waitFor();
    await screenshot(page,edition+'-live');
    const visible=await page.locator('.table-peek .peek-replies .avatar').count();
    const expected=await page.evaluate(()=>{
      const t=window.qaStore.getState().tableView.currentTrick;
      const take=Math.floor(t.history.length/Math.ceil(t.history.length/6));
      return t.repliesByPlay?.slice(0,take).flat().length??0;
    });
    assert.equal(visible,expected);
    assert(visible>0,'本轮过牌或让牌没有到达回看窗');
    await page.keyboard.press('ArrowLeft');
    await page.locator('.table-peek[data-live=false]').waitFor();
    assert.deepEqual(await selection(),hand);
    assert.deepEqual(await pause(),frozen);
    await page.keyboard.up('Space');
    await playing();
    const remaining=await page.evaluate(()=>window.qaStore.getState().tableView.deadlineMs-Date.now());
    assert.ok(Math.abs(remaining-frozen.remainingMs)<500,edition+' 回看消耗或重置了倒计时');
    checkpoint('released');
    const point=await page.evaluate(edition=>{
      if (edition==='classic') {
        const r=document.querySelector('.trick').getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      }
      const r=document.querySelector('.exp-canvas-host canvas').getBoundingClientRect();
      const style=getComputedStyle(document.querySelector('.table-light').parentElement);
      return {x:r.left+parseFloat(style.getPropertyValue('--pile-x')),y:r.top+parseFloat(style.getPropertyValue('--pile-y'))};
    },edition);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await page.locator('.table-peek').waitFor({timeout:2400});
    await page.waitForFunction(()=>window.qaStore.getState().tableView.soloPause.peek);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,x:point.x-75}]});
    await page.locator('.table-peek[data-live=true]').waitFor();
    assert.deepEqual(await selection(),hand);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point]});
    await page.locator('.table-peek[data-live=false]').waitFor();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await playing();
    assert.deepEqual(await selection(),hand);
    checkpoint('touch');
    await open();
    const held=await pause();
    await background();
    await page.keyboard.up('Space');
    const visibility=await page.evaluate(()=>window.qaVisibility);
    assert.ok(visibility.includes('hidden'),edition+' 未切到后台');
    await page.waitForFunction(()=>{
      const p=window.qaStore.getState().tableView?.soloPause;
      return p?.paused && !p.peek;
    });
    const hidden=await pause();
    assert.ok(Math.abs(hidden.remainingMs-held.remainingMs)<150);
    assert.deepEqual(await selection(),hand);
    await page.locator('.table-peek').waitFor({state:'detached'});
    await screenshot(page,edition+'-background');
    checkpoint('background');
    await page.reload();
    await page.waitForFunction(()=>window.qaStore?.getState().tableView?.soloPause?.paused);
    assert.deepEqual(await selection(),hand);
    assert.deepEqual(await pause(),hidden);
    await resume();
    await page.evaluate(()=>window.qaStore.getState().updatePreferences({confirmPlay:true}));
    await page.locator('.play-actions :is(.gold,.burn-command):enabled').first().click();
    await page.locator('.play-check').waitFor();
    checkpoint('confirmation');
    await background(true);
    await page.waitForFunction(()=>window.qaStore.getState().tableView?.soloPause?.paused);
    assert.equal(await page.locator('.play-check').count(),0);
    assert.deepEqual(await selection(),hand);
    checkpoint('cancelled');
    await click('存档退出');
    await button('继续比赛').waitFor();
    await page.reload();
    await click('继续比赛');
    await page.waitForFunction(()=>window.qaStore?.getState().tableView?.soloPause?.paused);
    await resume();
    assert.deepEqual(await selection(),hand);
    assert.equal(await page.locator('dialog[open]').count(),0);
    await screenshot(page,edition+'-restored');
    await page.locator('.play-actions :is(.gold,.burn-command):enabled').first().click();
    await page.locator('.play-check').waitFor();
    await page.locator('.play-check button').last().click();
    await page.waitForFunction(n=>window.qaStore.getState().seq>n,hand.seq);
    assert.deepEqual((await selection()).ids,[]);
    results.push({edition,seq:hand.seq,selected:hand.ids.length,liveReplies:visible,remainingMs:frozen.remainingMs,remaining,visibility,connections});
    save('solo-hold',results);
    await page.close();
  }
  return '经典桌和焕新桌均完成回看冻结、切后台、刷新、取消确认、存档重开与重新确认出牌';
}
