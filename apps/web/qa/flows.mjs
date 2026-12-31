import assert from 'node:assert/strict';

const button = (p, name) => p.getByRole('button', { name, exact: true }).last();
const click = (p, name) => button(p, name).click();

async function enter(page, url, nickname) {
  await page.goto(url);
  await page.fill('#nickname', nickname);
  await click(page, '进入大厅');
  await page.waitForSelector('.club-panel');
}

export async function publicLobby({ context, url, screenshot, save }) {
  const host = await (await context(1366, 768)).newPage();
  const visitor = await (await context(390, 844)).newPage();
  const friend = await (await context(320, 568)).newPage();
  await friend.addInitScript(() => {
    localStorage.setItem('gouji_scene', 'taishan');
    localStorage.setItem('gouji_edition', 'renew');
    localStorage.setItem('gouji_paper', 'scene');
  });
  await enter(host, url, '明湖周末赛的房主甲');
  await enter(visitor, url, '牌友乙');
  await enter(friend, url, '牌友丙');
  await click(host, '创建房间');
  await host.fill('#roomName', '明湖周末赛');
  await click(host, '创建房间');
  await button(visitor, '选座').waitFor();
  await screenshot(visitor, 'public-lobby-390');
  await click(visitor, '选座');
  await visitor.getByText('1 号 · 房主').waitFor();
  await visitor.waitForTimeout(250);
  await screenshot(visitor, 'public-seats-390');
  await click(visitor, '关闭邀请');
  await click(visitor, '加入');
  await visitor.locator('[data-pos="0"][aria-label*="2 号座"]').waitFor();
  const id = await host.locator('.wait-invite b').innerText();
  await click(friend, '房号加入');
  const field = friend.getByLabel('房号或邀请链接');
  await field.fill('zzzzzz');
  assert.ok(await button(friend, '查看').isDisabled());
  await field.fill(id.toUpperCase());
  await button(friend, '坐 3 号位').waitFor();
  await host.locator('.waiting-seat[data-pos="2"]').click();
  await friend.getByText('3 号 · 房主').waitFor();
  await host.locator('.waiting-seat[aria-label*="1 号座"]').click();
  await friend.getByText('1 号 · 房主').waitFor();
  await click(host, 'AI 补位 (4)');
  await friend.getByText('座位已满', { exact: false }).waitFor();
  assert.equal(await button(visitor, '给牌友腾座').count(), 0);
  await click(host, '给牌友腾座');
  await host.waitForTimeout(250);
  await screenshot(host, 'release-seat-1366');
  await click(host, '腾出 3 号位');
  await host.getByText('3 号 · 空位').waitFor();
  await click(host, '返回候场');
  await button(friend, '坐 3 号位').waitFor();
  await screenshot(friend, 'reopened-seat-320');
  await click(friend, '坐 3 号位');
  await friend.locator('[data-pos="0"][aria-label*="3 号座 甲联邦"]').waitFor();
  await host.locator('.waiting-seat[data-pos="2"]').click();
  await button(friend, '拒绝').waitFor();
  await friend.locator('.wait-footer .seat-seconds').waitFor();
  assert.ok(await friend.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    document.querySelector('.swap-details b').getBoundingClientRect().right <= innerWidth), '长昵称挤出了换座目标');
  const rejectBounds = await button(friend, '拒绝').boundingBox();
  assert.ok(rejectBounds && rejectBounds.y + rejectBounds.height <= 568, '换座按钮超出小屏');
  await screenshot(friend, 'swap-request-320');
  await click(friend, '拒绝');
  await button(host, '准备开局').waitFor();
  await click(visitor, '准备开局');
  await click(friend, '准备开局');
  await host.getByText('等你准备', { exact: false }).waitFor();
  await screenshot(host, 'ready-1366');
  const layouts = [];
  for (const [width, height] of [[320, 568], [568, 320], [390, 844], [844, 390]]) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(200);
    const dimensions = await host.evaluate(() => ({
      width: innerWidth, height: innerHeight, seats: document.querySelectorAll('.waiting-seat').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
      actionsBottom: Math.ceil(document.querySelector('.wait-actions').getBoundingClientRect().bottom),
    }));
    layouts.push(dimensions);
    await screenshot(host, 'full-waiting-' + width);
    assert.equal(dimensions.seats, 6);
    assert.ok(dimensions.actionsBottom <= height, '候场操作越出首屏 ' + JSON.stringify(dimensions));
    assert.ok(dimensions.overflow <= 1, '候场横向溢出 ' + JSON.stringify(dimensions));
  }
  save('waiting-layouts', layouts);
  await host.locator('.waiting-seat[data-pos="2"]').click();
  await button(friend, '拒绝').waitFor();
  const requested = Date.now();
  assert.ok(await button(friend, '取消准备').isHidden(), '确认换座时不应混入准备操作');
  await screenshot(friend, 'ready-swap-320');
  await button(host, '撤回').waitFor({ state: 'hidden', timeout: 35_000 });
  const elapsed = Date.now() - requested;
  assert.ok(elapsed >= 28_000, '换座过早失效 ' + elapsed);
  await friend.locator('[data-pos="0"][aria-label*="3 号座 甲联邦"][aria-label*="已准备"]').waitFor();
  await button(host, '准备开局').waitFor();
  save('swap-timeout', { elapsed });
  await click(friend, '离开');
  await friend.locator('.room-list .public-room').waitFor();
  await click(friend, '选座');
  await button(friend, '坐 3 号位').waitFor();
  await click(host, '离开');
  await friend.getByText('2 号 · 房主').waitFor();
  await click(visitor, '离开');
  await friend.getByText('房间不存在或已开局').waitFor();
  await click(friend, '关闭邀请');
  await friend.getByText('暂无公开房间').waitFor();
  return '三会话验证公开桌选座、直接加入、满桌腾座、拒绝换座、房主交接和散桌，换座申请 ' + elapsed + ' ms 超时';
}

export async function multiplayer({ context, url, screenshot, save }) {
  const host = await (await context(1366, 768)).newPage();
  const guest = await context(390, 844);
  let p = await guest.newPage();
  const seat = (page, n) => page.locator('[data-pos="0"][aria-label*="' + n + ' 号座"]').waitFor();
  const footer = (text, timeout = 9000) => host.locator('.wait-footer p').filter({ hasText: text }).waitFor({ timeout });
  await enter(host, url, '验收甲');
  await enter(p, url, '验收乙');
  const inscriptionOverlap = await host.evaluate(() => {
    const ins = document.querySelector('.scene-inscription');
    if (!ins) return 0;
    const r = ins.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return 0;
    const targets = [...document.querySelectorAll('.hall-title, .ink-start, .room-tools')];
    let maxOv = 0;
    for (const el of targets) {
      const b = el.getBoundingClientRect();
      const ox = Math.min(r.right, b.right) - Math.max(r.left, b.left);
      const oy = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
      if (ox > 0 && oy > 0) maxOv = Math.max(maxOv, Math.min(ox, oy));
    }
    return Math.round(maxOv);
  });
  assert.equal(inscriptionOverlap, 0, `大厅右侧风景铭文与左侧主标题/按钮重叠 ${inscriptionOverlap}px`);
  await screenshot(host, 'lobby');
  await click(host, '创建房间');
  await click(host, '私人邀请');
  await click(host, '创建房间');
  const invite = url + '#room=p_' + await host.locator('.wait-invite b').innerText();
  assert.equal(await p.locator('.public-room').count(), 0, '私人桌出现在大厅');
  await p.goto(invite);
  await p.locator('.join-seats').waitFor();
  await p.waitForTimeout(250);
  await screenshot(p, 'private-seats-390');
  await click(p, '坐 2 号位');
  await seat(p, 2);
  assert.equal(new URL(p.url()).hash, '');
  await p.waitForTimeout(250);
  await screenshot(p, 'waiting');
  const privateLayouts = [];
  for (const [width, height] of [[390, 844], [320, 568]]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(200);
    const layout = await p.evaluate(() => {
      const bottom = selector => Math.ceil(document.querySelector(selector).getBoundingClientRect().bottom);
      return {
        width: innerWidth, height: innerHeight, footerBottom: bottom('.wait-footer'),
        overflow: document.documentElement.scrollWidth - innerWidth,
        buttonOnSameLine: document.querySelector('.wait-invite button').getBoundingClientRect().top < bottom('.wait-invite b'),
      };
    });
    privateLayouts.push(layout);
    if (width === 320) await screenshot(p, 'private-waiting-320');
    assert.ok(layout.overflow <= 1 && layout.footerBottom <= height && layout.buttonOnSameLine,
      '私人房号挤出了候场操作 ' + JSON.stringify(layout));
  }
  save('private-layouts', privateLayouts);
  await p.setViewportSize({ width: 390, height: 844 });
  for (const [from, to] of [[host, p], [p, host]]) {
    await from.locator('.waiting-seat[data-pos="1"]').click();
    await click(to, '同意换座');
    await seat(from, 2);
    await seat(to, 1);
  }
  await p.close();
  await footer('掉线留座');
  await host.locator('.waiting-seat .seat-seconds').waitFor();
  await screenshot(host, 'reserved-seat-1366');
  await host.waitForTimeout(3000);
  p = await guest.newPage();
  await p.goto(url);
  await seat(p, 2);
  await host.locator('.wait-footer p').filter({ hasText: '掉线留座' }).waitFor({ state: 'hidden' });
  await p.close();
  await footer('掉线留座');
  const start = Date.now();
  await footer('空位 5', 68000);
  const releasedMs = Date.now() - start;
  save('multiplayer', { releasedMs });
  assert.ok(releasedMs >= 58000, '座位过早释放 ' + releasedMs + 'ms');
  p = await guest.newPage();
  await p.goto(invite);
  await click(p, '坐 2 号位');
  await click(host, 'AI 补位 (4)');
  await click(host, '准备开局');
  await click(p, '准备开局');
  for (const page of [host, p]) await page.waitForSelector('.hand-rack [data-card]');
  await p.waitForTimeout(1800);
  await screenshot(p, 'online-table');
  return '两端均收到手牌，第二次断线后 ' + releasedMs + ' ms 释放座位';
}

export async function soundSettings({ context, url, screenshot }) {
  const ctx = await context(1366, 768);
  const p = await ctx.newPage();
  const toggle = name => p.getByRole('switch', { name, exact: true });
  const state = async name => (await toggle(name).getAttribute('aria-checked')) === 'true';
  for (const [entry, width, height] of [['large', 1366, 768], ['experimental', 320, 568], ['experimental', 568, 320]]) {
    await p.setViewportSize({ width, height });
    await p.goto(url + entry + '.html?table&nodeal=1');
    if (entry === 'experimental') await click(p, '菜单');
    await click(p, '声音设置');
    await p.locator('#audio-settings:popover-open').waitFor();
    const defaults = width === 1366;
    assert.equal(await state('过牌报读'), defaults);
    assert.equal(await state('桌面音效'), defaults);
    assert.equal(await state('出牌报读'), true);
    assert.equal(await state('牌友台词'), true);
    if (defaults) {
      await toggle('过牌报读').click();
      assert.equal(await state('桌面音效'), true);
      await toggle('桌面音效').click();
    } else {
      await toggle('桌面音效').click();
      assert.equal(await state('过牌报读'), false);
    }
    await p.waitForTimeout(260);
    await screenshot(p, 'sound-' + width);
    assert.ok(await p.locator('#audio-settings').evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth &&
        el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
    }), '声音面板溢出 ' + width);
    if (!defaults) await toggle('桌面音效').click();
    await p.keyboard.press('Escape');
    await p.locator('#audio-settings:popover-open').waitFor({ state: 'detached' });
  }
  await ctx.close();
}

// Stop the actual deal timeline so a slow browser sees the same cards.
async function checkDeal(page, theme, screenshot) {
  const deal = () => page.evaluate(() => {
    const store = window.qaStore;
    store.setState({ dealMatchId: store.getState().tableView.matchId });
  });
  await deal();
  const result = await page.evaluate(() => {
    const running = document.getAnimations();
    const backs = running.filter(a => a.id === 'deal-back');
    const hand = running.filter(a => a.id === 'deal-hand');
    for (const animation of [...backs, ...hand]) {
      animation.pause();
      animation.currentTime = 750;
    }
    const cards = [...document.querySelectorAll('.hand-rack [data-card]')];
    return {
      backs: backs.length, hand: hand.length,
      order: cards.every((card, i) => hand[i]?.effect.target === card &&
        (!i || hand[i].effect.getTiming().delay > hand[i-1].effect.getTiming().delay)),
      visibility: [cards[0], cards.at(-1)].map(el => getComputedStyle(el).visibility),
    };
  });
  assert.deepEqual(result, {backs:6, hand:48, order:true, visibility:['visible','hidden']}, theme+' 六副发牌');
  await screenshot(page, theme+'-deal');
  await page.keyboard.press('Shift');
  await page.locator('.opening-deal').waitFor({state:'detached'});
  assert.equal(await page.locator('.hand-rack [data-card]:visible').count(),48);
  assert.deepEqual(await page.evaluate(() => window.qaStore.getState().selectedCardIds), []);
  await page.evaluate(() => window.qaStore.setState({dealMatchId:null, actionState:'syncing'}));
  await page.locator('.table-confirmation').waitFor();
  assert.equal(await page.locator('.turn-guide').isVisible(),false,theme+' 同步时重复提示');
  await page.evaluate(() => window.qaStore.setState({actionState:'ready'}));
  await page.locator('.turn-guide').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await deal();
  await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  assert.equal(await page.locator('.opening-deal,.hand-rack.dealing').count(),0,theme+' 减弱动效仍发牌');
  await page.evaluate(() => window.qaStore.setState({dealMatchId:null}));
  await page.emulateMedia({reducedMotion:'no-preference'});
}

export async function layouts({ context, url, screenshot, save }) {
  const sizes = [[1366,768], [390,844], [320,568], [844,390], [1024,768]];
  const cases = [
    ['table', 32], ['table&decks=6', 48], ['story=success#3', 6, '抢烧'],
    ['story=broken#4', 3, '解烧'], ['story=failed#4', 3, '烧漏'], ['story=counter', 6, '应战'],
  ];
  const rows = [];
  for (const theme of ['minghu', 'taishan']) {
    const p = await (await context(1366, 768)).newPage();
    await p.addInitScript(t => localStorage.setItem('gouji_scene', t), theme);
    for (const [mode, expected, next] of cases) {
      await p.goto(url + 'large.html?' + mode);
      await p.waitForSelector('.hand-rack');
      await p.evaluate(() => document.fonts.ready);
      for (const [width, height] of sizes) {
        await p.setViewportSize({ width, height });
        await p.waitForTimeout(180);
        const info = await p.evaluate(() => {
          const cards = document.querySelectorAll('.hand-rack [data-card] button');
          const controls = document.querySelectorAll('.play-actions button,.hand-toolbar button,.trick-cards .qilu-card');
          const outside = [...cards, ...controls].filter(el => {
            const r = el.getBoundingClientRect();
            return r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < -1;
          }).length;
          const clipped = [...document.querySelectorAll('.hand-toolbar .truncate,.play-actions button,.hand-toolbar button')]
            .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.innerText);
          return { scene: document.documentElement.dataset.scene, cards: cards.length, outside, clipped,
            dx: document.body.scrollWidth - innerWidth, dy: document.body.scrollHeight - innerHeight };
        });
        const ok = info.scene === theme && info.cards === expected && !info.outside && !info.clipped.length && info.dx <= 1 && info.dy <= 1;
        const name = theme + '-' + mode.replace(/[^a-z0-9]+/g, '-') + '-' + width;
        rows.push({ name, ok, ...info });
        save('layouts', rows);
        if (!ok || (!next && [1366,320,844].includes(width))) await screenshot(p, name);
      }
      if (mode === 'table&decks=6') await checkDeal(p, theme, screenshot);
      if (mode === 'table') {
        await p.getByText('跟 3 张，或过', { exact: true }).first().waitFor();
        const queens = p.locator('.hand-rack button[data-rank="Q"]');
        const pick = i => queens.nth(i).evaluate(el => el.click());
        await pick(0);
        await button(p, '出牌').waitFor();
        assert.ok(await button(p, '出牌').isEnabled());
        await pick(0);
        await button(p, '还差 1 张').waitFor();
        assert.ok(await button(p, '还差 1 张').isDisabled());
        await pick(0);
        await pick(3);
        await button(p, '多选 1 张').waitFor();
        assert.ok(await button(p, '多选 1 张').isDisabled());
        await screenshot(p, theme + '-follow');
        await click(p, '过');
        await p.waitForFunction(() => window.qaStore.getState().seq === 5);
        assert.equal(await p.locator('.trick-cards [data-rank="J"]').count(), 3);
      }
      if (next) {
        await p.keyboard.press('ArrowRight');
        await p.locator('.turn-guide').filter({ hasText: next }).waitFor();
      }
    }
    // Verify switchable table surface (临水 / 漆案) & scroll paper (素笺 / 随景)
    const switchSize = theme === 'taishan' ? [1366, 768] : [390, 844];
    await p.goto(url + 'large.html?table');
    await p.waitForSelector('.hand-rack');
    await p.setViewportSize({ width: switchSize[0], height: switchSize[1] });
    await p.waitForTimeout(180);
    await p.getByRole('button', { name: '场景与动效' }).click();
    await click(p, '漆案');
    await click(p, '随景');
    const switched = await p.evaluate(() => ({
      surface: document.documentElement.dataset.surface,
      paper: document.documentElement.dataset.paper,
      savedSurface: localStorage.getItem('gouji_surface'),
      savedPaper: localStorage.getItem('gouji_paper'),
      dx: document.body.scrollWidth - innerWidth,
      dy: document.body.scrollHeight - innerHeight,
    }));
    assert.equal(switched.surface, 'lacquer');
    assert.equal(switched.paper, 'scene');
    assert.equal(switched.savedSurface, 'lacquer');
    assert.equal(switched.savedPaper, 'scene');
    assert.ok(switched.dx <= 1 && switched.dy <= 1, '切换漆案后出现溢出');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(120);
    await screenshot(p, theme + '-lacquer-' + switchSize[0]);
    if (theme === 'taishan') {
      await p.getByRole('button', { name: '够级标准' }).click();
      await p.locator('.rule-drawer').waitFor();
      await screenshot(p, 'taishan-drawer-scene');
      await p.getByRole('button', { name: '关闭规则' }).click();
      await p.getByRole('button', { name: '场景与动效' }).click();
      await click(p, '素笺');
      await p.keyboard.press('Escape');
      await p.getByRole('button', { name: '够级标准' }).click();
      await p.locator('.rule-drawer').waitFor();
      await screenshot(p, 'taishan-drawer-xuan');
      await p.getByRole('button', { name: '关闭规则' }).click();
      // Verify dark-scene + Xuan paper contrast on full rules page
      await p.locator('button[data-full-rules]').click();
      await p.locator('.rule-book .book-cover h1').waitFor();
      const ruleHeadingColor = await p.evaluate(() => getComputedStyle(document.querySelector('.rule-book .book-cover h1')).color);
      assert.equal(ruleHeadingColor, 'rgb(11, 42, 43)', '夜间泰山+素笺下规则页标题字色未保持深墨高对比: ' + ruleHeadingColor);
      await click(p, '返回牌桌');
      await p.waitForSelector('.hand-rack');
      // Verify five scenes each apply a distinct translucent multi-tone hand glaze,
      // share identical Song-woodblock radii across all 5 scenes, and keep Day (素宣金石)
      // vs Night (乌漆描金) internally 100% unified with distinct light/dark palettes.
      const glazes = new Set();
      const radiiSignatures = new Set();
      const dayHudSignatures = new Set();
      const nightHudSignatures = new Set();
      const shots = { 崂山听涛: 'laoshan-table-1366', 泰山秋色: 'autumn-table-1366', 泉城初雪: 'snow-table-1366' };
      await p.getByRole('button', { name: '场景与动效' }).click();
      await click(p, '临水');
      for (const label of ['明湖春晓', '崂山听涛', '泰山秋色', '泉城初雪', '泰山月夜']) {
        await click(p, label);
        await p.waitForTimeout(220);
        const info = await p.evaluate(() => {
          const ctrl = getComputedStyle(document.querySelector('.table-controls'));
          const hdr = getComputedStyle(document.querySelector('.table-tools .rules-link'));
          const seat = getComputedStyle(document.querySelector('.player-seat'));
          const passBtn = [...document.querySelectorAll('.play-actions button')].find(b => b.textContent?.trim() === '过');
          const act = getComputedStyle(passBtn);
          return {
            theme: document.documentElement.dataset.theme,
            bg: ctrl.backgroundImage,
            radii: [hdr.borderTopLeftRadius, seat.borderTopLeftRadius, act.borderTopLeftRadius].join('|'),
            hud: [hdr.backgroundColor, hdr.color, seat.backgroundColor, seat.color, act.backgroundColor, act.color].join('|'),
            inks: [hdr.color, seat.color, act.color],
          };
        });
        assert.ok(info.bg.includes('rgba(') && info.bg.includes('radial-gradient'), label + ' 手牌背景非半透多层水晕');
        glazes.add(info.bg);
        radiiSignatures.add(info.radii);
        if (info.theme === 'day') {
          dayHudSignatures.add(info.hud);
          assert.deepEqual(info.inks, ['rgb(11, 42, 43)', 'rgb(11, 42, 43)', 'rgb(11, 42, 43)'], label + ' 日间素宣控件字色未内部统一');
        } else {
          nightHudSignatures.add(info.hud);
          assert.deepEqual(info.inks, ['rgb(246, 239, 224)', 'rgb(246, 239, 224)', 'rgb(246, 239, 224)'], label + ' 夜间乌漆控件字色未内部统一');
        }
        if (shots[label]) {
          await p.keyboard.press('Escape');
          await p.waitForTimeout(120);
          await screenshot(p, shots[label]);
          await p.getByRole('button', { name: '场景与动效' }).click();
        }
      }
      assert.equal(glazes.size, 5, '五种场景的手牌区水晕颜色未区分');
      assert.equal(radiiSignatures.size, 1, '五种场景的木牌形制圆角未统一: ' + [...radiiSignatures].join(' vs '));
      assert.equal(dayHudSignatures.size, 1, '日间四景素宣金石 HUD 未统一: ' + [...dayHudSignatures].join(' vs '));
      assert.equal(nightHudSignatures.size, 1, '夜间乌漆描金 HUD 异常');
      assert.notEqual([...dayHudSignatures][0], [...nightHudSignatures][0], '昼夜两套 UI 色调未区分');
      await p.keyboard.press('Escape');

      // Verify smooth seat transitions, card-flight + hand-reflow FLIP animations,
      // audio toggle translate glide, and simple-mode animation suppression.
      const seatTransition = await p.evaluate(() => getComputedStyle(document.querySelector('.felt-table .player-seat')).transitionProperty);
      for (const prop of ['translate', 'scale', 'border-color', 'box-shadow']) {
        assert.ok(seatTransition.includes(prop), '座位过渡缺少 ' + prop + ': ' + seatTransition);
      }
      assert.ok(!seatTransition.includes('background-color') && !seatTransition.includes(', color'),
        '座位过渡不应包含背景或字色: ' + seatTransition);

      await p.goto(url + 'large.html?table');
      await p.waitForSelector('.hand-rack');
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.waitForTimeout(120);
      await p.locator('.hand-rack button[data-rank="Q"]').first().evaluate(el => el.click());
      await click(p, '出牌');
      const playAnims = await p.evaluate(() => {
        const ids = document.getAnimations().map(a => a.id).filter(Boolean);
        return {
          flight: ids.includes('card-flight'),
          fan: ids.includes('card-fan'),
          reflow: ids.includes('hand-reflow'),
        };
      });
      assert.ok(playAnims.flight, '出牌未触发 card-flight 飞牌动画');
      assert.ok(playAnims.fan, '多张出牌未触发 card-fan 扇形落案动画');
      assert.ok(playAnims.reflow, '出牌后手牌未触发 hand-reflow 顺滑收拢动画');

      await p.getByRole('button', { name: '声音设置' }).click();
      await p.locator('#audio-settings:popover-open').waitFor();
      const knobTransition = await p.evaluate(() => getComputedStyle(document.querySelector('#audio-settings i'), '::after').transitionProperty);
      assert.ok(knobTransition.includes('translate'), '声音拨杆未使用 translate 顺滑过渡: ' + knobTransition);
      await p.keyboard.press('Escape');

      await p.getByRole('button', { name: '场景与动效' }).click();
      await click(p, '简洁');
      await p.keyboard.press('Escape');
      const simpleRunning = await p.evaluate(() =>
        document.getAnimations()
          .filter(a => a.playState === 'running' && a.effect?.target instanceof Element &&
            a.effect.target.closest('.game-shell.playing'))
          .map(a => `${a.id || a.animationName || a.transitionProperty || 'anim'}@${a.effect.target.className}`)
      );
      assert.deepEqual(simpleRunning, [], '简洁模式下牌桌仍有运行中的动画: ' + simpleRunning.join(', '));
      await p.getByRole('button', { name: '场景与动效' }).click();
      await click(p, '完整');
      await p.keyboard.press('Escape');
    } else {
      await p.getByRole('button', { name: '场景与动效' }).click();
      await click(p, '临水');
      await click(p, '素笺');
      await p.keyboard.press('Escape');
    }
  }
  assert.deepEqual(rows.filter(row => !row.ok).map(r => r.name), [], '布局异常，见 layouts.json');
  await soundSettings({ context, url, screenshot });
  return rows.length + ' 组窗口检查，普通跟牌、少选、多选、过牌，四条特殊牌例及临水/漆案、素笺/随景切换、两版声音设置与跨页保留均已核对';
}

// Exercise the UI against an isolated server. No state is injected into a live match.
async function playRound(p) {
  await p.waitForSelector('.hand-rack [data-card]');
  await p.evaluate(async () => {
    const wait = ms => new Promise(ok => setTimeout(ok, ms));
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      if (document.querySelector('.round-report')) return;
      const options = [...document.querySelectorAll('.play-actions button:enabled,.watch-speed button:enabled,.watch-bar button:enabled')]
        .filter(el => el.getBoundingClientRect().width);
      const find = pattern => options.find(el => pattern.test(el.innerText.trim()));
      const action = find(/^(出牌|发 4 开点|直接结算|联邦烧牌|烧牌|解烧|反烧|发 4 弃点|挂王出牌)$/)
        ?? find(/^提示$/) ?? find(/^过$/);
      action?.click();
      await wait(action ? 68 : 28);
    }
    throw Error('单人局超时，最后可见内容 ' + document.body.innerText.slice(-200));
  });
}

// Let the move reach the real local server but lose the first connection's
// replies. Observe the new snapshot without resubmitting the move.
async function lostReply({ context, url, screenshot, save }) {
  const p = await (await context(390, 844)).newPage();
  await p.addInitScript(() => {
    const probe = window.moveProbe = { sockets: 0, sends: 0, from: -1, resumed: -1 };
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args);
        this.index = ++probe.sockets;
        this.addEventListener('message', event => {
          const msg = JSON.parse(event.data);
          if (this.index === 1 && probe.sends > 0) event.stopImmediatePropagation();
          if (this.index > 1 && msg.type === 'game:view_sync') probe.resumed = msg.seq;
        });
      }
      send(data) {
        const msg = JSON.parse(data);
        if (msg.type === 'game:action') {
          probe.sends++;
          probe.from = msg.expectedSeq;
        }
        super.send(data);
      }
    };
  });
  await enter(p, url, '断线验收');
  await click(p, '快速开局');
  await p.waitForSelector('.play-actions[data-deciding=true]');
  const pass = button(p, '过');
  const submit = p.locator('.play-actions :is(.gold,.burn-command)');
  if (await pass.isVisible()) await pass.click();
  else {
    if (!await submit.isEnabled()) await click(p, '提示');
    await submit.click();
  }
  await p.getByText('已发送，等待确认').waitFor();
  assert.ok(!await p.locator('.hand-toolbar').isVisible(), '等待确认时不应继续显示过期的跟牌提示');
  await p.keyboard.press('p');
  await screenshot(p, 'turn-confirmation');
  await p.waitForFunction(() => window.moveProbe.resumed > window.moveProbe.from, null, { timeout: 12000 });
  await p.locator('.table-confirmation').waitFor({ state: 'hidden' });
  await p.waitForSelector('.hand-rack [data-card]');
  await screenshot(p, 'turn-resumed');
  const data = await p.evaluate(() => window.moveProbe);
  save('turn-recovery', data);
  assert.equal(data.sends, 1, '重连时重复提交');
  assert.equal(data.sockets, 2, '恢复一手牌只需重连一次');
  await p.close();
}

export async function review({ context, url, screenshot, save }) {
  const p = await (await context(320, 568)).newPage();
  await enter(p, url, '战报验收');
  const readyAt = await p.evaluate(async () => {
    performance.setResourceTimingBufferSize(3000);
    await window.__goujiAssetsReady;
    return performance.now();
  });
  const lateAssets = [];
  p.on('request', req => {
    const reqUrl = req.url();
    if (/\.(webp|png|svg|otf|woff2|mp3|wav)(\?|$)/i.test(reqUrl) && !/\/favicon\.png(\?|$)/i.test(reqUrl)) {
      lateAssets.push(reqUrl);
    }
  });
  await click(p, '快速开局');
  const decision = p.locator('.report-decision button');
  const body = p.locator('.report-body');
  async function again() {
    await p.locator('.report-actions .gold').click();
    await p.waitForSelector('.round-report', { state: 'detached' });
    await p.waitForSelector('.hand-rack [data-card]');
  }
  const recording = p.waitForResponse(r=>r.ok() && r.url().includes('/api/replays?matchId='),{timeout:75000})
    .then(r=>r.json()).catch(()=>null);
  await playRound(p);
  await body.waitFor();
  await p.getByText(/名次和小者胜/).waitFor();
  await p.locator('.report-body:not([inert])').waitFor();
  await screenshot(p, 'round-outcome');
  await decision.waitFor();
  const step = Number((await p.locator('.report-decision').innerText()).match(/第\s*(\d+)\s*步/)?.[1]);
  assert.ok(step > 0, '战报没有可核对的步数');
  const rows = [];
  let originalComparison;
  for (const exit of ['back', 'close', 'escape', 'replay']) {
    const direct = exit !== 'replay';
    const trigger = direct ? decision : button(p, '本局复盘');
    await body.evaluate(el => { el.scrollTop = 120; });
    await trigger.scrollIntoViewIfNeeded();
    const before = await body.evaluate(el => el.scrollTop);
    if (exit === 'back') await screenshot(p, 'report-before');
    await trigger.click();
    if (!direct) await click(p, '换一手');
    const selected = 1 + Number(await p.locator('.practice-nav select').inputValue());
    const back = p.locator('.practice-nav button').first();
    const label = await back.innerText();
    assert.equal(await p.getByText('无法还原此步', { exact: false }).count(), 0);
    if (exit === 'back' || !direct) await screenshot(p, 'practice-' + exit);
    if (exit === 'back') {
      await click(p,'AI 打完');
      const report=p.getByRole('region',{name:'重打对照'});
      await report.waitFor();
      assert.equal(await report.locator('.comparison .finish-row').count(),6);
      originalComparison=await report.locator('h3,.comparison').allTextContents();
      await screenshot(p,'report-practice');
      const pathButton=report.getByRole('button',{name:'看牌路'});
      const title=await report.locator('h3').innerText();
      if (title==='两条走法一致') {
        assert.equal(await pathButton.count(),0);
      } else {
        const first=title.match(/第\s*\d+\s*步/)[0];
        await pathButton.click();
        const route=p.getByRole('region',{name:'牌路对照'});
        assert.deepEqual(await route.locator('h4 span').allTextContents(),[first,first]);
        await screenshot(p,'report-route');
        await p.keyboard.press('Escape');
        await report.waitFor();
        assert(await pathButton.evaluate(el=>el===document.activeElement));
        assert.equal(await body.count(),0,'退出牌路时不应跨过重打对照直接返回战报');
      }
      await click(p,'再试一次');
      assert.equal(Number(await p.locator('.practice-nav select').inputValue())+1,selected);
      await p.locator('.practice-rack').waitFor();
    }
    if (exit === 'escape') await p.keyboard.press('Escape');
    else if (exit === 'close') await click(p, '关闭复盘');
    else {
      await back.click();
      if (!direct) {
        await p.locator('.replay-board').waitFor();
        await click(p, '关闭复盘');
      }
    }
    await body.waitFor();
    await p.waitForTimeout(220);
    const after = await body.evaluate(el => el.scrollTop);
    const focused = await trigger.evaluate(el => el === document.activeElement);
    if (exit === 'back') await screenshot(p, 'report-return');
    const ok = before > 0 && Math.abs(before - after) <= 1 && focused &&
      (direct ? label === '返回战报' && selected === step : label === '返回复盘');
    rows.push({ exit, step, selected, before, after, focused, label, ok });
    save('review', rows);
  }
  await click(p, '本局复盘');
  const game = await recording;
  assert(game?.settlement && !game.partial, '没有取得完整实战牌谱');
  await click(p,'播放回放');
  await click(p,'关键手');
  const marks = p.getByRole('dialog',{name:'关键手'});
  const row = marks.locator('.key-rows button').first();
  const at = Number(await row.getAttribute('value'));
  const move = game.steps[at-1];
  assert.equal(move.kind,'PLAY_CARDS');
  const name = move.seat===game.viewer ? '我' : game.players[move.seat].nickname;
  assert.equal(await row.locator('.key-owner b').innerText(),name);
  const kind = await row.locator('em').innerText();
  await row.click();
  assert.equal(Number(await p.getByLabel('复盘进度').inputValue()),at);
  assert((await p.locator('.review-now strong').innerText()).startsWith(name));
  assert(await button(p,'播放回放').isVisible(),'跳转后仍在播放');
  await click(p,'关键手');
  assert.equal(await marks.locator('[aria-current=true]').getAttribute('value'),String(at));
  await screenshot(p,'key-hand');
  await p.keyboard.press('Escape');
  await marks.waitFor({state:'hidden'});
  assert.equal(Number(await p.getByLabel('复盘进度').inputValue()),at);
  save('key-hand',{at,kind,seat:move.seat,cards:move.cards.map(c=>c.id)});
  await click(p, '联邦分析');
  const select = p.getByLabel('选择分析回合', { exact:true });
  await select.waitFor({ timeout: 30000 });
  const count = await select.locator('option').count();
  assert.ok(count > 1, '完整对局应有多手可供分析');
  assert.equal(await p.locator('.alliance-place').count(), 6);
  assert.match(await p.locator('.alliance-actual').innerText(), /实战本方[胜负]/);
  const sides = p.locator('.alliance-line');
  const members = i => sides.nth(i).locator('.alliance-place span').allTextContents();
  assert.deepEqual(await members(0), await members(1));
  const fits = () => p.locator('.alliance-scroll').evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  assert.ok(await fits(), '320px 联邦分析溢出');
  await screenshot(p, 'analysis-320');
  await click(p, '下一手');
  assert.equal(await select.inputValue(), '1');
  await click(p, '上一手');
  const turn = Number((await select.locator('option:checked').innerText()).match(/第\s*(\d+)\s*步/)?.[1]);
  assert.ok(turn > 0);
  await p.locator('.alliance-detail summary').click();
  assert.ok(await p.locator('.alliance-move').count() >= 2);
  assert.ok(await fits(), '出牌记录溢出');
  await p.setViewportSize({ width:1280, height:800 });
  await p.locator('.alliance-scroll').evaluate(el => { el.scrollTop = 0; });
  await screenshot(p, 'analysis-wide');
  await p.setViewportSize({ width:320, height:568 });
  await click(p, '从这手重打');
  assert.equal(Number(await p.locator('.practice-nav select').inputValue()), turn - 1);
  await click(p, '返回分析');
  assert.equal(await select.inputValue(), '0');
  await click(p, '回看此步');
  assert.equal(Number(await p.locator('.review-scrub input').inputValue()), turn);
  await screenshot(p, 'analysis-return');
  await click(p, '关闭复盘');
  save('alliance', { count, turn });
  await again();
  // Preserve transfer sizes for both the warm-up and any late requests.
  // A browser request event on its own doesn't establish a second download.
  const timing=await p.evaluate(late=>performance.getEntriesByType('resource')
    .filter(r=>late.includes(r.name)||r.name.includes('/assets/qilu-'))
    .map(({name,startTime,transferSize,encodedBodySize,initiatorType,responseStatus})=>
      ({name,startTime,transferSize,encodedBodySize,initiatorType,responseStatus})),lateAssets);
  save('table-assets',{readyAt,lateAssets,timing});
  assert.deepEqual(lateAssets, [], '进入对局后仍有延迟加载的静态资源: ' + lateAssets.join(', '));
  assert.deepEqual(rows.filter(r => !r.ok), []);
  // No mock replay here. Reload the signed-in client after another deal and
  // fetch the first round from the service through the career screen.
  if (!await button(p,'存档退出').isVisible())
    await p.getByRole('button',{name:/^(暂停|菜单)$/}).first().click();
  await click(p,'存档退出');
  await p.locator('.club-panel').waitFor();
  await p.reload();
  await click(p,'生涯统计');
  await click(p,'本机练习');
  const saved=p.locator('.record-book .trial-row').first();
  await saved.waitFor();
  assert.match(await saved.innerText(),/看对照/);
  await saved.click();
  const reopened=p.locator('.rematch');
  await reopened.waitFor();
  assert.deepEqual(await reopened.locator('h3,.comparison').allTextContents(),originalComparison);
  assert.equal(Number(await p.locator('.practice-nav select').inputValue())+1,step);
  await screenshot(p,'report-reopened');
  await click(p,'再试一次');
  await p.locator('.practice-rack').waitFor();
  await click(p,'返回生涯');
  await saved.waitFor();
  assert.equal(await p.locator('.record-book .trial-row').count(),1);
  await lostReply({ context, url, screenshot, save });
  return '战报第 ' + step + ' 步重打，返回、关闭、Esc 和普通复盘的滚动位置及焦点均正确。联邦分析对照 ' + count + ' 手，第 ' + turn + ' 步重打和回看正确。下一局收到手牌，存档退出并刷新后能从生涯恢复上局对照。进局后零延迟加载静态资源。丢回执后恢复成功，未重复提交';
}

async function checkCoach(p, screenshot, tag) {
  const topics=p.locator('.coach-page nav button');
  const count=await topics.count();
  assert(tag==='coach'?count===3:count>0);
  const cards=selector=>p.locator(selector).evaluateAll(sides=>sides.map(side=>
    [...side.querySelectorAll('.qilu-card')].map(c=>c.dataset.rank+c.dataset.suit).sort()));
  const active=p.locator('.coach-page nav [aria-pressed=true]');
  const path=p.getByLabel('两路推演');
  for(let i=0;i<count;i++) {
    await topics.nth(i).click();
    const id=await active.innerText();
    const start=await cards('.coach-lines > div');
    const before=await p.locator('.coach-page article').innerText();
    await screenshot(p,tag+'-pick-'+i);
    await click(p,'看推演');
    await path.waitFor();
    assert.deepEqual(await cards('.route-side'),start);
    assert.equal(await path.locator('.route-revise').count(),0);
    assert.equal(await path.locator('.route-owner b').allTextContents().then(x=>x.join('')),'我我');
    const seek=path.getByLabel('牌路进度');
    await screenshot(p,tag+'-line-'+i);
    if(+(await seek.getAttribute('max'))>1) {
      await p.keyboard.press('ArrowRight');
      assert.equal(await seek.inputValue(),'2');
      await click(p,'首次分歧');
    }
    if(await button(p,'领牌变化').count()) {
      await click(p,'领牌变化');
      assert(await path.locator('.route-owner em').count());
      await screenshot(p,tag+'-lead-'+i);
      await click(p,'首次分歧');
    }
    if(await button(p,'跳到走科').isEnabled()) {
      await click(p,'跳到走科');
      assert(await path.locator('.route-kind [aria-label]').count());
      await screenshot(p,tag+'-finish-'+i);
    }
    if(i%2===0) await p.keyboard.press('Escape');
    else await click(p,'返回教练');
    await active.waitFor();
    assert.equal(await active.innerText(),id);
    assert.equal(await p.locator('.coach-page article').innerText(),before);
    assert(await button(p,'看推演').evaluate(b=>b===document.activeElement));
  }
}

export async function journeyCoach({ context,url,screenshot }) {
  const p = await (await context(390,844)).newPage();
  await enter(p,url,'江湖验收');
  await click(p,'山东够级江湖');
  await p.locator('.journey-route button').last().click();
  assert.ok(await button(p,'尚未解锁').isDisabled());
  await p.locator('.journey-route button').first().click();
  await screenshot(p,'journey-phone');
  for (const [width,height] of [[320,568],[1220,740]]) {
    await p.setViewportSize({width,height});
    assert.ok(await p.locator('.journey-book').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await screenshot(p,'journey-'+width);
  }
  await click(p,'登台应战');
  await playRound(p);
  await p.locator('.round-report').getByText(/槐树下的首局/).waitFor();
  await p.locator('.round-report').getByText('私人教练').click();
  const drills=p.locator('.coach-page article');
  await drills.first().waitFor();
  await screenshot(p,'coach-1220');
  await p.setViewportSize({width:320,height:568});
  await screenshot(p,'coach-320');
  await checkCoach(p,screenshot,'coach');
  await drills.first().getByText('重练此手').click();
  await p.locator('.practice-nav').waitFor();
  await click(p,'返回教练');
  await click(p,'返回');
  await click(p,'存档退出');
  await click(p,'山东够级江湖');
  await click(p,'继续第 1 局');
  await p.locator('.round-report').waitFor();
  await click(p,'下一局');
  await p.waitForSelector('.hand-rack [data-card]');
  return '锁站、开局、三手讲解、重练返回、续局与下一局';
}

export async function arenaRun({context,url,screenshot}) {
  const p=await (await context(390,844)).newPage();
  await p.addInitScript(()=>{
    localStorage.setItem('gouji_scene','taishan');
    localStorage.setItem('gouji_paper','scene');
  });
  await enter(p,url,'同牌验收');
  await p.waitForTimeout(450);
  await screenshot(p,'arena-lobby');
  await click(p,'齐鲁守擂');
  await p.locator('.arena-book').waitFor();
  await p.waitForTimeout(300);
  await screenshot(p,'arena-endless');
  await click(p,'每日同牌挑战');
  await p.waitForTimeout(250);
  for(const [width,height] of [[320,568],[1220,740]]){
    await p.setViewportSize({width,height});
    assert.ok(await p.locator('.arena-book').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await screenshot(p,'arena-daily-'+width);
  }
  await click(p,'挑战今日牌局');
  await p.locator('.arena-score').waitFor();
  await screenshot(p,'arena-play');
  await playRound(p);
  await p.locator('.arena-panel').getByText(/每日同牌挑战/).waitFor();
  await screenshot(p,'arena-result');
  await click(p,'存档退出');
  await click(p,'齐鲁守擂');
  await click(p,'每日同牌挑战');
  await click(p,'继续守擂');
  await p.locator('.arena-panel').waitFor();
  await click(p,'下一擂');
  await p.locator('.arena-score').filter({hasText:'2擂'}).waitFor();
  const auto=async()=>{
    await p.locator('.round-report').waitFor({state:'detached'});
    await click(p,'托管');
    await p.locator('.arena-panel').waitFor({timeout:30000});
  };
  for(let i=2;i<=20;i++){
    await auto();
    if(await button(p,'全程教练').count()) break;
    assert.ok(i<20,'固定每日牌没有结束');
    await click(p,'下一擂');
  }
  await screenshot(p,'arena-over');
  await click(p,'全程教练');
  await p.locator('.coach-page article').first().waitFor();
  await p.getByText(/正在逐擂比较/).waitFor({state:'hidden'});
  await screenshot(p,'arena-lessons');
  await checkCoach(p,screenshot,'arena-coach');
  await click(p,'重练此手');
  await click(p,'返回全程教练');
  await click(p,'返回战报');
  await click(p,'返回大厅');
  await click(p,'齐鲁守擂');
  await click(p,'每日同牌挑战');
  await p.getByText(/当日最佳 · [1-9]/).waitFor();
  await p.locator('.arena-last').click();
  await p.locator('.arena-panel').getByText(/三灯尽灭/).waitFor();
  await click(p,'全程教练');
  await p.locator('.coach-page article').first().waitFor();
  await click(p,'返回战报');
  await click(p,'返回擂台');
  await click(p,'无尽守擂');
  await click(p,'登擂迎战');
  for(let i=1;i<=5;i++){
    await auto();
    if(i!==5) await click(p,'下一擂');
  }
  await click(p,'选择奖励');
  await screenshot(p,'arena-reward');
  await p.getByText('点将助阵',{exact:true}).click();
  await screenshot(p,'arena-ally');
  await click(p,'鲁班');
  await p.locator('.arena-score').filter({hasText:'6擂'}).waitFor();
  return '每日同牌、存档重载、带贡续擂、全程教练与重练、当日纪录、无尽五擂和点将';
}
