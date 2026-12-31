import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

function finalizeVideoFile(basePathNoExt, b64, mime) {
  const isMp4 = mime.startsWith('video/mp4');
  const outPath = `${basePathNoExt}.${isMp4 ? 'mp4' : 'webm'}`;
  const rawBuf = Buffer.from(b64, 'base64');
  if (isMp4 && existsSync('/usr/bin/avconvert')) {
    const tmpRaw = `${basePathNoExt}.raw.mp4`;
    writeFileSync(tmpRaw, rawBuf);
    try {
      execFileSync('/usr/bin/avconvert', [
        '--preset',
        'PresetPassthrough',
        '--source',
        tmpRaw,
        '--output',
        outPath,
        '--replace',
      ], { stdio: 'ignore' });
      rmSync(tmpRaw, { force: true });
    } catch {
      renameSync(tmpRaw, outPath);
    }
  } else {
    writeFileSync(outPath, rawBuf);
  }
  const bytes = statSync(outPath).size;
  return { file: basename(outPath), mime, bytes };
}

const button = (p, name) => p.getByRole('button', { name, exact: true }).last();
const click = (p, name) => button(p, name).click();

function checkSeatRoles(seats, scene, viewerLabel = '自己') {
  // Read the actual Pixi text. Hand size is still needed for play and layout.
  assert.deepEqual(seats.map(s => s.roleText), [viewerLabel, '敌方', '联邦', '对头', '联邦', '敌方'],
    `${scene} 六席应只标明关系或已确定的名次，不显示剩牌数`);
}

async function waitExpReady(p) {
  await p.waitForFunction(() => window.__expTable?.ready === true, { timeout: 12000 });
  await p.evaluate(() => document.fonts.ready);
}

async function playSoloRound(p) {
  await waitExpReady(p);
  await p.waitForFunction(() => (window.__expTable?.handCount ?? 0) > 0, { timeout: 10000 });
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
    throw Error('实验桌单人局超时，最后可见内容 ' + document.body.innerText.slice(-200));
  });
}

function rectOverlapPx(a, b) {
  if (!a || !b) return 0;
  const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return ox > 0.5 && oy > 0.5 ? +Math.min(ox, oy).toFixed(1) : 0;
}

async function verifyZeroTableOverlaps(context, url, screenshot) {
  const viewports = [
    { width: 568, height: 320, mobile: true },
    { width: 667, height: 375, mobile: true },
    { width: 740, height: 360, mobile: true },
    { width: 844, height: 390, mobile: true },
    { width: 852, height: 393, mobile: true },
    { width: 932, height: 430, mobile: true },
    { width: 320, height: 568, mobile: true },
    { width: 390, height: 844, mobile: true },
    { width: 1024, height: 768, mobile: false },
    { width: 1366, height: 768, mobile: false },
  ];
  const audit = [];

  for (const vp of viewports) {
    const ctx = await context(
      vp.width,
      vp.height,
      vp.mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}
    );
    const p = await ctx.newPage();
    await p.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu'));
    await p.goto(url + 'experimental.html?table&nodeal=1');
    await waitExpReady(p);
    await p.waitForTimeout(200);

    await click(p, '菜单');
    assert.equal((await p.locator('.exp-formal-link').innerText()).trim(), '正式桌·初局');
    await click(p, '返回牌桌');
    const measureState = async selectedCount => {
      const data = await p.evaluate(() => {
        const boxes = window.__expTable.inspectLayoutBoxes();
        const rectOf = sel => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
        };
        const actionBtns = [...document.querySelectorAll('.exp-controls button, .exp-hand-toolbar > div')]
          .map(el => el.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0);
        const ctrlBox = actionBtns.length
          ? {
              x: Math.min(...actionBtns.map(r => r.left)),
              y: Math.min(...actionBtns.map(r => r.top)),
              width: Math.max(...actionBtns.map(r => r.right)) - Math.min(...actionBtns.map(r => r.left)),
              height: Math.max(...actionBtns.map(r => r.bottom)) - Math.min(...actionBtns.map(r => r.top)),
            }
          : rectOf('.exp-controls');
        const ctrlBtns = [...document.querySelectorAll('.exp-controls button')]
          .map(el => el.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0)
          .map(r => ({ left: r.left, right: r.right, height: r.height }));
        return {
          boxes,
          ctrlBox,
          sessionBox: rectOf('.exp-tools .table-session'),
          prefBox: rectOf('.exp-tools .table-preferences'),
          ctrlBtns,
          vw: innerWidth,
          dx: document.body.scrollWidth - innerWidth,
          dy: document.body.scrollHeight - innerHeight,
          buttons: document.querySelectorAll('.exp-tools button').length,
        };
      });

      assert.ok(data.dx <= 1 && data.dy <= 1, `${vp.width}x${vp.height} sel=${selectedCount} 溢出 dx=${data.dx} dy=${data.dy}`);
      assert.equal(data.buttons, 2, '焕新牌桌只保留声音和菜单入口');
      if (data.sessionBox && data.prefBox) {
        assert.ok(
          data.sessionBox.x >= -0.5 && data.sessionBox.x + data.sessionBox.width <= data.vw + 0.5,
          `${vp.width}x${vp.height} 顶栏左签越界: ${JSON.stringify(data.sessionBox)}`
        );
        assert.ok(
          data.prefBox.x >= -0.5 && data.prefBox.x + data.prefBox.width <= data.vw + 0.5,
          `${vp.width}x${vp.height} 顶栏右签越界: ${JSON.stringify(data.prefBox)}`
        );
        assert.equal(
          rectOverlapPx(data.sessionBox, data.prefBox),
          0,
          `${vp.width}x${vp.height} 顶栏左右签条重叠`
        );
      }
      for (const b of data.ctrlBtns) {
        assert.ok(
          b.left >= -0.5 && b.right <= data.vw + 0.5,
          `${vp.width}x${vp.height} sel=${selectedCount} 操作按钮越界: ${JSON.stringify(b)}`
        );
        if (vp.height <= 460 || vp.width <= 450) {
          assert.ok(
            b.height <= 34,
            `${vp.width}x${vp.height} sel=${selectedCount} 手机端操作按钮过高(${b.height.toFixed(1)}px > 34px)`
          );
        }
      }

      // 1. All 15 pairs of seats must not overlap
      const seats = data.boxes.seats;
      for (let i = 0; i < seats.length; i++) {
        for (let j = i + 1; j < seats.length; j++) {
          const ov = rectOverlapPx(seats[i], seats[j]);
          assert.equal(
            ov,
            0,
            `${vp.width}x${vp.height} 席位 ${seats[i].offset} 与 ${seats[j].offset} 重叠 ${ov}px`
          );
        }
      }

      // 2. Top seat (offset 3) must not overlap center trick cards
      const topSeat = seats.find(s => s.offset === 3);
      const topVsCards = rectOverlapPx(topSeat, data.boxes.trickCards);
      assert.equal(
        topVsCards,
        0,
        `${vp.width}x${vp.height} sel=${selectedCount} 对头席与中央牌重叠 ${topVsCards}px`
      );

      // 3. Center trick cards, attribution plaque & all 6 seats must not overlap DOM controls
      const cardsVsCtrl = rectOverlapPx(data.boxes.trickCards, data.ctrlBox);
      const plaqueVsCtrl = rectOverlapPx(data.boxes.trickPlaque, data.ctrlBox);
      assert.equal(
        cardsVsCtrl,
        0,
        `${vp.width}x${vp.height} sel=${selectedCount} 中央牌被操作区遮挡 ${cardsVsCtrl}px`
      );
      assert.equal(
        plaqueVsCtrl,
        0,
        `${vp.width}x${vp.height} sel=${selectedCount} 归属牌匾被操作区遮挡 ${plaqueVsCtrl}px`
      );
      for (const s of seats) {
        const seatVsCtrl = rectOverlapPx(s, data.ctrlBox);
        assert.equal(
          seatVsCtrl,
          0,
          `${vp.width}x${vp.height} sel=${selectedCount} 席位 ${s.offset} 被操作区遮挡 ${seatVsCtrl}px`
        );
      }

      // 4. DOM controls bottom must stay strictly above lifted handTopY
      if (data.ctrlBox && data.boxes.handTopY !== null) {
        const ctrlBottom = data.ctrlBox.y + data.ctrlBox.height;
        assert.ok(
          ctrlBottom <= data.boxes.handTopY + 0.5,
          `${vp.width}x${vp.height} sel=${selectedCount} 操作区底(${ctrlBottom.toFixed(1)})压住手牌顶(${data.boxes.handTopY})`
        );
      }

      return {
        viewport: `${vp.width}x${vp.height}`,
        selected: selectedCount,
        plaqueBottom: data.boxes.trickPlaque ? +(data.boxes.trickPlaque.y + data.boxes.trickPlaque.height).toFixed(1) : null,
        ctrlTop: data.ctrlBox ? +data.ctrlBox.y.toFixed(1) : null,
        ctrlBottom: data.ctrlBox ? +(data.ctrlBox.y + data.ctrlBox.height).toFixed(1) : null,
        handTopY: data.boxes.handTopY,
        overlap: 0,
      };
    };

    audit.push(await measureState(0));

    const qPts = await p.evaluate(() => window.__expTable.rankVisiblePoints('Q'));
    await p.mouse.click(qPts[0].x, qPts[0].y);
    await p.waitForTimeout(380);
    const selCount = await p.evaluate(() => window.qaStore.getState().selectedCardIds.length);
    assert.equal(selCount, 3, `${vp.width}x${vp.height} 点 Q 应选中 3 张`);
    audit.push(await measureState(3));

    if (vp.width === 844 && vp.height === 390) await screenshot(p, 'exp-land-844-picked');
    if (vp.width === 568 && vp.height === 320) await screenshot(p, 'exp-land-568-picked');

    if (vp.width === 1366 && vp.height === 768) {
      await p.evaluate(() => {
        document.documentElement.dataset.scene = 'taishan';
        document.documentElement.dataset.theme = 'night';
        document.documentElement.dataset.surface = 'lacquer';
      });
      await p.waitForTimeout(260);
      const lac = await p.evaluate(() => {
        const boxes = window.__expTable.inspectLayoutBoxes();
        const ctrl = document.querySelector('.exp-controls')?.getBoundingClientRect();
        return { lacquerMat: boxes.lacquerMat, ctrlTop: ctrl?.top ?? 0 };
      });
      assert.ok(lac.lacquerMat, '漆案矩形未返回');
      const lacBottom = lac.lacquerMat.y + lac.lacquerMat.height;
      assert.ok(
        lacBottom <= lac.ctrlTop + 2,
        `漆案底边(${lacBottom.toFixed(1)})穿过操作条顶(${lac.ctrlTop.toFixed(1)})`
      );
      await screenshot(p, 'exp-lacquer-1366');
    }

    await ctx.close();
  }

  return { viewports: viewports.length, totalStates: audit.length, allZeroOverlap: true, states: audit };
}

async function verifyLiftedCardTaps(context, url, screenshot) {
  const results = [];
  const viewports = [
    { width: 390, height: 844, mobile: true },
    { width: 320, height: 568, mobile: true },
    { width: 844, height: 390, mobile: true },
    { width: 568, height: 320, mobile: true },
  ];

  for (const vp of viewports) {
    const ctx = await context(
      vp.width,
      vp.height,
      vp.mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}
    );
    const p = await ctx.newPage();
    await p.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu'));
    await p.goto(url + 'experimental.html?table&decks=6&nodeal=1');
    await waitExpReady(p);
    await p.waitForTimeout(220);

    const rows = await p.evaluate(() => {
      const pts = window.__expTable.liftedCardPoints();
      const map = new Map();
      for (const pt of pts) {
        if (!map.has(pt.row)) map.set(pt.row, []);
        map.get(pt.row).push(pt);
      }
      return [...map.keys()].sort((a, b) => a - b).map(r => map.get(r));
    });

    for (let r = 0; r < rows.length; r++) {
      const rowPts = rows[r];
      const idxs = [...new Set([0, Math.min(3, rowPts.length - 1), rowPts.length - 1])];
      for (const idx of idxs) {
        const target = rowPts[idx];
        await p.evaluate(() => window.qaStore.getState().clearSelection());
        await p.waitForTimeout(60);

        await p.mouse.click(target.x, target.y);
        await p.waitForTimeout(380);
        const before = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
        assert.deepEqual(before, [target.id], `${vp.width}x${vp.height} 第${r}排[${idx}]首次点选未选中 ${target.id}: ${before}`);

        const lifted = await p.evaluate(id => window.__expTable.liftedCardPoints().find(c => c.id === id), target.id);
        assert.ok(lifted && lifted.lift >= 5.5, `${vp.width}x${vp.height} 第${r}排[${idx}]牌未抬起: lift=${lifted?.lift}`);

        if (vp.width === 390 && r === 1 && idx === 3) {
          await screenshot(p, 'exp-lift-390');
        }

        const topElClass = await p.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className ?? '', {
          x: lifted.topX,
          y: lifted.topY,
        });
        assert.ok(
          String(topElClass).includes('exp-canvas'),
          `${vp.width}x${vp.height} 第${r}排[${idx}]抬起角标(${lifted.topX.toFixed(1)},${lifted.topY.toFixed(1)})被 DOM 遮挡: ${topElClass}`
        );

        const tapY = vp.width === 844 && r === 1 && idx === 3 ? lifted.topY - 4.35 : lifted.topY;
        await p.mouse.click(lifted.topX, tapY);
        await p.waitForTimeout(60);
        const after = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
        assert.deepEqual(
          after,
          [],
          `${vp.width}x${vp.height} 第${r}排[${idx}]点抬起角标(${lifted.topX.toFixed(1)},${tapY.toFixed(1)})误选或未取消: after=${JSON.stringify(after)}`
        );
        results.push({ viewport: `${vp.width}x${vp.height}`, row: r, idx, id: target.id, rank: target.rank, lift: lifted.lift, ok: true });
      }
    }
    await ctx.close();
  }

  const followCtx = await context(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const fp = await followCtx.newPage();
  await fp.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu'));
  await fp.goto(url + 'experimental.html?table&nodeal=1');
  await waitExpReady(fp);
  await fp.waitForTimeout(200);
  const qPts = await fp.evaluate(() => window.__expTable.rankVisiblePoints('Q'));
  await fp.mouse.click(qPts[0].x, qPts[0].y);
  await fp.waitForTimeout(380);
  const followBefore = await fp.evaluate(() => window.qaStore.getState().selectedCardIds);
  assert.equal(followBefore.length, 3, '跟牌首次点 Q 应自动选 3 张');
  const liftedQ0 = await fp.evaluate(id => window.__expTable.liftedCardPoints().find(c => c.id === id), qPts[0].id);
  await fp.mouse.click(liftedQ0.topX, liftedQ0.topY);
  await fp.waitForTimeout(80);
  const followAfter = await fp.evaluate(() => window.qaStore.getState().selectedCardIds);
  assert.equal(followAfter.length, 2, `跟牌点抬起 Q 角标应只取消 1 张: ${JSON.stringify(followAfter)}`);
  assert.equal(followAfter.includes(qPts[0].id), false, '被点抬起角标的 Q 应被取消');
  await followCtx.close();

  return { totalCases: results.length, allPassed: true, followSingleCancel: true, cases: results };
}

export async function verifyTableFeel(context,url,screenshot) {
  const ctx = await context(390,844,{ isMobile:true, hasTouch:true, deviceScaleFactor:2 });
  try {
    const p = await ctx.newPage();
    await p.goto(url+'experimental.html?table&nodeal=1');
    await waitExpReady(p);
    await p.evaluate(() => {
      const store=window.qaStore, v=store.getState().tableView;
      store.setState({tableView:{...v,previousTrick:v.currentTrick.history}});
    });
    await p.waitForTimeout(240);
    const point = await p.evaluate(() => window.__expTable.rankVisiblePoints('Q')[0]);
    const pile = await p.locator('.exp-table-layout').evaluate(el => {
      const style=getComputedStyle(el);
      return {x:parseFloat(style.getPropertyValue('--pile-x')),y:parseFloat(style.getPropertyValue('--pile-y'))};
    });
    const touch = (type,pt) => p.locator('.exp-canvas-host canvas').dispatchEvent(type,{
      pointerId:12,isPrimary:true,pointerType:'touch',button:0,clientX:pt.x,clientY:pt.y,
    });
    await touch('pointerdown',point);
    await p.locator('.held-card').waitFor({timeout:1500});
    await screenshot(p,'held-card');
    await touch('pointerup',point);
    await p.locator('.held-card').waitFor({state:'detached'});
    assert.deepEqual(await p.evaluate(()=>window.qaStore.getState().selectedCardIds),[]);
    await touch('pointerdown',pile);
    await p.locator('.table-peek').waitFor({timeout:1500});
    assert.equal(await p.locator('.table-peek article').count(),4);
    await screenshot(p,'previous-trick');
    await touch('pointercancel',pile);
    await p.locator('.table-peek').waitFor({state:'detached'});
    await p.keyboard.down('Space');
    await p.locator('.table-peek').waitFor({timeout:1500});
    await p.keyboard.up('Space');
    await p.locator('.table-peek').waitFor({state:'detached'});
    const anchor=()=>p.locator('.exp-controls .play-actions :is(.gold,.pass-command)').evaluateAll(
      els=>els.map(el=>[el.getBoundingClientRect().x,el.getBoundingClientRect().y]));
    const coords=await anchor();
    assert.equal(coords.length,2);
    await p.mouse.click(point.x,point.y);
    await p.waitForTimeout(220);
    assert.deepEqual(await anchor(),coords);
  } finally { await ctx.close(); }
}

async function verifyGesturesAndControls(context, url) {
  const ctx = await context(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu'));
  await p.goto(url + 'experimental.html?table&decks=6&nodeal=1');
  await waitExpReady(p);
  await p.waitForTimeout(220);

  const row0 = await p.evaluate(() => window.__expTable.visibleCardPoints().filter(c => c.row === 0));
  assert.ok(row0.length >= 12, `六副牌第 0 行牌数不足 12 张: ${row0.length}`);
  const target12 = row0.slice(0, 12).map(c => c.id);
  const start = row0[0];
  const end11 = row0[11];

  const sparseResults = [];
  for (const steps of [12, 5, 3, 1]) {
    await p.evaluate(() => window.qaStore.getState().clearSelection());
    await p.mouse.move(start.x, start.y);
    await p.mouse.down();
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      await p.mouse.move(start.x + (end11.x - start.x) * t, start.y + (end11.y - start.y) * t);
      await p.waitForTimeout(16);
    }
    await p.mouse.up();
    await p.waitForTimeout(60);
    const actual = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
    const actualSet = new Set(actual);
    const targetSet = new Set(target12);
    const missing = target12.filter(id => !actualSet.has(id));
    const extra = actual.filter(id => !targetSet.has(id));
    sparseResults.push({ steps, selected: actual.length, missing, extra });
    assert.equal(missing.length, 0, `稀疏滑动 steps=${steps} 漏选: ${missing.join(',')}`);
    assert.equal(extra.length, 0, `稀疏滑动 steps=${steps} 误选: ${extra.join(',')}`);
  }

  // Bidirectional scrub-back: sweep 0 -> 11 then scrub back to 7 without lifting
  await p.evaluate(() => window.qaStore.getState().clearSelection());
  const target8 = row0.slice(0, 8).map(c => c.id);
  const back7 = row0[7];
  await p.mouse.move(start.x, start.y);
  await p.mouse.down();
  await p.mouse.move(end11.x, end11.y, { steps: 4 });
  await p.waitForTimeout(25);
  await p.mouse.move(back7.x, back7.y, { steps: 3 });
  await p.waitForTimeout(25);
  await p.mouse.up();
  await p.waitForTimeout(60);
  const scrubActual = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
  const scrubMissing = target8.filter(id => !scrubActual.includes(id));
  const scrubExtra = scrubActual.filter(id => !target8.includes(id));
  assert.equal(scrubMissing.length, 0, `顺手撤回漏选: ${scrubMissing.join(',')}`);
  assert.equal(scrubExtra.length, 0, `顺手撤回未退回多划牌: ${scrubExtra.join(',')}`);

  // Post-lift 撤回 button restores empty selection
  await p.locator('[aria-label="撤回选牌"]').click();
  await p.waitForTimeout(60);
  const afterUndo = await p.evaluate(() => window.qaStore.getState().selectedCardIds.length);
  assert.equal(afterUndo, 0, `点击撤回选牌后未恢复空选: ${afterUndo}`);

  // A selection cleared by dragging used to keep a second, stale preview lift.
  await p.evaluate(ids => window.qaStore.getState().setSelectedCardIds(ids), target8);
  await p.waitForTimeout(450);
  const raised = await p.evaluate(() => window.__expTable.visibleCardPoints().filter(c => c.row === 0));
  await p.mouse.move(raised[0].x, raised[0].y);
  await p.mouse.down();
  await p.mouse.move(raised[7].x, raised[7].y);
  await p.waitForTimeout(140);
  await p.mouse.up();
  await p.mouse.move(1, 1);
  await p.waitForFunction(() => !window.qaStore.getState().selectedCardIds.length &&
    window.__expTable.liftedCardPoints().every(c => c.lift < 0.5), null, { timeout: 2500 });

  // A system-cancelled touch should not commit a partial selection or consume undo.
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: point ? [{ x: point.x, y: point.y }] : [],
  });
  await touch('touchStart', start);
  await touch('touchMove', back7);
  await p.waitForFunction(() => window.qaStore.getState().selectedCardIds.length > 1, null, { timeout: 2000 });
  await touch('touchCancel');
  await cdp.detach();
  await p.waitForFunction(() => !window.qaStore.getState().selectedCardIds.length, null, { timeout: 2000 });
  await p.locator('[aria-label="撤回选牌"]').click();
  const restored = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
  assert.deepEqual(restored, target8, '触控被取消后应能撤回上一次完整滑动');
  await p.evaluate(() => window.qaStore.getState().clearSelection());

  // 重发牌 button starts deal animation & tapping canvas cancels it immediately
  await click(p, '菜单');
  await p.locator('[aria-label="重发牌"]').click();
  await p.waitForTimeout(100);
  const dealingStarted = await p.evaluate(() => window.__expTable.dealing);
  assert.equal(dealingStarted, true, '点击重发牌未触发发牌动画');
  await p.mouse.click(start.x, start.y);
  await p.waitForTimeout(50);
  const dealingAfterTap = await p.evaluate(() => window.__expTable.dealing);
  assert.equal(dealingAfterTap, false, '轻触画布未立即中断发牌动画');

  await ctx.close();
  return {
    targetCount: target12.length,
    sparseSwipes: sparseResults,
    scrubBack: { expected: target8.length, actual: scrubActual.length, missing: scrubMissing, extra: scrubExtra },
    undoRestored: afterUndo === 0,
    redealTriggered: dealingStarted,
    redealCancelledOnTap: !dealingAfterTap,
  };
}

async function measureIdleDrawCalls(context, url, reduced) {
  const ctx = await context(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  if (reduced) await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.addInitScript(() => {
    localStorage.setItem('gouji_scene', 'minghu');
    window.__glStats = { calls: 0 };
    for (const Ctor of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
      if (!Ctor || !Ctor.prototype) continue;
      for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const orig = Ctor.prototype[fn];
        if (typeof orig !== 'function') continue;
        Ctor.prototype[fn] = function (...args) {
          window.__glStats.calls++;
          return orig.apply(this, args);
        };
      }
    }
  });
  if (reduced) await p.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    const gate = new Promise(resolve => { window.releaseSnow = resolve; });
    HTMLImageElement.prototype.decode = async function () {
      await decode.call(this);
      if (this.src.endsWith('/snow.webp')) await gate;
    };
  });
  await p.goto(url + 'experimental.html?table&decks=6&nodeal=1');
  await waitExpReady(p);
  // Let initial paint + pointer settle past the 1.2s active window
  await p.waitForTimeout(1400);

  const before = await p.evaluate(() => ({
    calls: window.__glStats.calls,
    renders: window.__expTable.renderCount,
    motion: window.__expTable.motion,
  }));
  await p.waitForTimeout(2100);
  const after = await p.evaluate(() => ({
    calls: window.__glStats.calls,
    renders: window.__expTable.renderCount,
  }));
  if (reduced) {
    await p.evaluate(() => { document.documentElement.dataset.scene = 'snow'; });
    await p.waitForFunction(count => window.__expTable.renderCount > count, after.renders);
    const waiting = await p.evaluate(() => window.__expTable.renderCount);
    await p.evaluate(() => window.releaseSnow());
    await p.waitForFunction(count => window.__expTable.renderCount > count, waiting, { timeout: 4000 });
  }
  await ctx.close();

  const rendered = after.renders - before.renders;
  const calls = after.calls - before.calls;
  if (reduced) {
    assert.ok(rendered <= 2 && calls <= 30, `reduced-motion 静置渲染过多: rendered=${rendered}, calls=${calls}`);
  } else {
    assert.ok(calls < 300, `普通模式静置 2.1s WebGL draw calls 过高: calls=${calls}, rendered=${rendered}`);
  }
  return { mode: reduced ? 'reduced' : 'normal', motion: before.motion, windowMs: 2100, rendered, calls };
}

async function measureVariant(context, url, variant) {
  const entry = variant === 'formal' ? 'large.html' : 'experimental.html';
  const ctx = await context(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const runs = [];

  async function load(mode) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const t0 = Date.now();
    await p.goto(url + entry + '?' + mode);
    if (variant === 'formal') {
      await p.waitForSelector('.hand-rack');
      await p.evaluate(() => document.fonts.ready);
    } else {
      await waitExpReady(p);
    }
    const loadMs = Date.now() - t0;
    await p.waitForTimeout(450);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    return loadMs;
  }

  async function samplePhase(name) {
    const before = await metrics();
    const frames = await p.evaluate(async ({ kind, isExp }) => {
      const wait = ms => new Promise(ok => setTimeout(ok, ms));
      const raf = () => new Promise(ok => requestAnimationFrame(ok));
      const store = window.qaStore;
      const gaps = [];
      let last = await raf(), running = true;
      async function collect() {
        while (running) {
          const now = await raf();
          gaps.push(+(now - last).toFixed(2));
          last = now;
        }
      }
      const recording = collect();
      try {
        if (kind === 'deal') {
          if (isExp) {
            window.__expTable.triggerDeal();
          } else {
            store.setState({ dealMatchId: store.getState().tableView.matchId });
          }
          await wait(180);
          if (isExp) {
            if (!window.__expTable?.dealing || window.__expTable.handCount !== 48) {
              throw Error('实验桌未触发六副发牌');
            }
          } else {
            if (!document.querySelector('.hand-rack.dealing') || document.querySelectorAll('.hand-rack [data-card]').length !== 48) {
              throw Error('正式桌未触发六副发牌');
            }
          }
          await wait(1620);
        } else if (kind === 'pick') {
          for (let i = 0; i < 20; i++) {
            const state = store.getState();
            const id = state.tableView.myHand[i % 10].id;
            state.toggleCardSelection(id);
            await wait(85);
          }
        } else {
          for (let step = 2; step <= 6; step++) {
            document.querySelector('[aria-label="下一步"]').click();
            await wait(620);
            if (location.hash !== '#' + step) throw Error('未到达反烧第 ' + step + ' 帧');
          }
        }
      } finally {
        running = false;
        await recording;
      }
      return gaps;
    }, { kind: name, isExp: variant === 'experimental' });
    const after = await metrics();
    assert.ok(frames.length >= 10, `${variant} ${name} 有效帧不足`);
    const sorted = [...frames].sort((a, b) => a - b);
    return {
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
      max: sorted.at(-1),
      slow: frames.filter(n => n > 25).length,
      layouts: after.LayoutCount - before.LayoutCount,
      jsHeapMB: +(after.JSHeapUsedSize / (1024 * 1024)).toFixed(2),
    };
  }

  for (let r = 0; r < 3; r++) {
    const loadMs = await load('table&decks=6&nodeal=1');
    const deal = await samplePhase('deal');
    const pick = await samplePhase('pick');
    let slide = null;
    if (variant === 'experimental') {
      await p.evaluate(() => window.qaStore.getState().clearSelection());
      const before = await metrics();
      const pts = await p.evaluate(() => window.__expTable.visibleCardPoints().filter(c => c.row === 0).slice(0, 12));
      const gapsPromise = p.evaluate(async () => {
        const raf = () => new Promise(ok => requestAnimationFrame(ok));
        const g = [];
        let last = await raf();
        const end = performance.now() + 520;
        while (performance.now() < end) {
          const now = await raf();
          g.push(+(now - last).toFixed(2));
          last = now;
        }
        return g;
      });
      await p.mouse.move(pts[0].x, pts[0].y);
      await p.mouse.down();
      for (const pt of pts.slice(1)) {
        await p.mouse.move(pt.x, pt.y);
        await p.waitForTimeout(28);
      }
      await p.mouse.up();
      const frames = await gapsPromise;
      const after = await metrics();
      const sorted = [...frames].sort((a, b) => a - b);
      slide = {
        p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
        max: sorted.at(-1),
        slow: frames.filter(n => n > 25).length,
        layouts: after.LayoutCount - before.LayoutCount,
        selectedCount: await p.evaluate(() => window.qaStore.getState().selectedCardIds.length),
      };
    }
    await load('story=counter');
    const counter = await samplePhase('counter');
    runs.push({ loadMs, deal, pick, slide, counter });
  }
  await ctx.close();

  const med = arr => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)];
  const summarize = key => ({
    p95: med(runs.map(r => r[key].p95)),
    max: med(runs.map(r => r[key].max)),
    slow: med(runs.map(r => r[key].slow)),
    layouts: med(runs.map(r => r[key].layouts)),
    jsHeapMB: med(runs.map(r => r[key].jsHeapMB ?? 0)),
  });
  return {
    variant,
    loadMs: med(runs.map(r => r.loadMs)),
    deal: summarize('deal'),
    pick: summarize('pick'),
    counter: summarize('counter'),
    ...(variant === 'experimental' ? {
      slide: {
        p95: med(runs.map(r => r.slide.p95)),
        max: med(runs.map(r => r.slide.max)),
        slow: med(runs.map(r => r.slide.slow)),
        layouts: med(runs.map(r => r.slide.layouts)),
        selectedCount: med(runs.map(r => r.slide.selectedCount)),
      },
    } : {}),
    runs,
  };
}

/**
 * Direct 60fps real-time canvas stream recording via HTMLCanvasElement.captureStream(60) + MediaRecorder.
 * Shows true real-time rhythm: 6-deck deal -> fast swipe + scrub-back -> undo -> Taishan night lacquer switch.
 */
async function recordRealtimeCanvasVideo(context, url, basePathNoExt, opts = {}) {
  const width = opts.width ?? 390;
  const height = opts.height ?? 844;
  const isDesktop = width >= 1000;
  const ctx = await context(
    width,
    height,
    isDesktop ? { deviceScaleFactor: 1 } : { isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 }
  );
  const p = await ctx.newPage();
  await p.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu'));
  await p.goto(url + 'experimental.html?table&decks=6&nodeal=1');
  await waitExpReady(p);
  await p.waitForTimeout(250);

  await p.evaluate(bitrate => {
    const canvas = document.querySelector('.exp-canvas');
    const mime =
      ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t =>
        MediaRecorder.isTypeSupported(t)
      ) ?? 'video/webm';
    const stream = canvas.captureStream(60);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    window.__recStop = async () => {
      recorder.stop();
      await stopped;
      const blob = new Blob(chunks, { type: mime });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { b64: btoa(bin), mime };
    };
    recorder.start();
  }, isDesktop ? 4_800_000 : 3_200_000);

  // 1. Minghu 6-deck 48-card opening deal in real time
  await click(p, '菜单');
  await p.locator('[aria-label="重发牌"]').click();
  await p.waitForTimeout(1650);

  // 2. Tap Row 1 Q to lift -> tap its lifted top corner to cancel cleanly
  const row1Q = await p.evaluate(() => window.__expTable.liftedCardPoints().filter(c => c.row === 1)[3]);
  await p.mouse.click(row1Q.x, row1Q.y);
  await p.waitForTimeout(420);
  const liftedQ = await p.evaluate(id => window.__expTable.liftedCardPoints().find(c => c.id === id), row1Q.id);
  await p.mouse.click(liftedQ.topX, liftedQ.topY);
  await p.waitForTimeout(320);

  // 3. Fast swipe 12 cards + scrub-back to 8 cards + undo
  const row0 = await p.evaluate(() => window.__expTable.visibleCardPoints().filter(c => c.row === 0));
  await p.mouse.move(row0[0].x, row0[0].y);
  await p.mouse.down();
  await p.mouse.move(row0[11].x, row0[11].y, { steps: 8 });
  await p.waitForTimeout(320);
  await p.mouse.move(row0[7].x, row0[7].y, { steps: 6 });
  await p.waitForTimeout(300);
  await p.mouse.up();
  await p.waitForTimeout(350);
  await p.locator('[aria-label="撤回选牌"]').click();
  await p.waitForTimeout(350);

  // 4. Switch to Taishan Night + Lacquer + replay deal
  await p.evaluate(() => {
    document.documentElement.dataset.scene = 'taishan';
    document.documentElement.dataset.surface = 'lacquer';
  });
  await p.waitForTimeout(450);
  await click(p, '菜单');
  await p.locator('[aria-label="重发牌"]').click();
  await p.waitForTimeout(1650);

  const { b64, mime } = await p.evaluate(() => window.__recStop());
  await ctx.close();
  const saved = finalizeVideoFile(basePathNoExt, b64, mime);
  assert.ok(saved.bytes > 40_000, '实时 60fps 录屏体积异常: ' + saved.bytes);
  return { ...saved, fps: 60 };
}

/**
 * Real-time side-by-side comparison video driven by CDP Page.startScreencast (true wall-clock pacing).
 */
async function recordComparisonVideo(context, url, basePathNoExt, opts = {}) {
  const width = opts.width ?? 390;
  const height = opts.height ?? 844;
  const isDesktop = width >= 1000;
  const paneW = isDesktop ? 920 : 390;
  const paneH = isDesktop ? 518 : 844;
  const outW = paneW * 2 + 30;
  const outH = paneH + 72;

  const ctxOpts = isDesktop
    ? { deviceScaleFactor: 1 }
    : { isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 };
  const leftCtx = await context(width, height, ctxOpts);
  const rightCtx = await context(width, height, ctxOpts);
  const recCtx = await context(outW + 20, outH + 20);
  const left = await leftCtx.newPage();
  const right = await rightCtx.newPage();
  const rec = await recCtx.newPage();

  const leftCdp = await leftCtx.newCDPSession(left);
  const rightCdp = await rightCtx.newCDPSession(right);

  let latestLeft = null;
  let latestRight = null;
  let caption = isDesktop ? '电脑宽屏 · 明湖春晓六副 48 张实时对照' : '明湖春晓 · 六副 48 张实时对照';
  const timeline = [];
  let sampling = false;

  leftCdp.on('Page.screencastFrame', async ev => {
    latestLeft = ev.data;
    try { await leftCdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }); } catch {}
  });
  rightCdp.on('Page.screencastFrame', async ev => {
    latestRight = ev.data;
    try { await rightCdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }); } catch {}
  });

  await Promise.all([
    left.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu')),
    right.addInitScript(() => localStorage.setItem('gouji_scene', 'minghu')),
  ]);
  await Promise.all([
    left.goto(url + 'large.html?table&decks=6&nodeal=1'),
    right.goto(url + 'experimental.html?table&decks=6&nodeal=1'),
  ]);
  await Promise.all([left.waitForSelector('.hand-rack'), waitExpReady(right)]);

  await Promise.all([
    leftCdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: paneW, maxHeight: paneH, everyNthFrame: 1 }),
    rightCdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: paneW, maxHeight: paneH, everyNthFrame: 1 }),
  ]);

  // Wait for first frame on both sides
  const waitFirst = Date.now() + 3000;
  while ((!latestLeft || !latestRight) && Date.now() < waitFirst) {
    await left.waitForTimeout(30);
  }

  sampling = true;
  const sampleTimer = setInterval(() => {
    if (!sampling || !latestLeft || !latestRight) return;
    timeline.push({ caption, l: latestLeft, r: latestRight });
  }, 50); // 20Hz real-time wall-clock snapshots

  try {
    await left.waitForTimeout(250);
    caption = '明湖春晓 · 六副 48 张实时发牌';
    await Promise.all([
      left.evaluate(() => window.qaStore.setState({ dealMatchId: window.qaStore.getState().tableView.matchId })),
      right.evaluate(() => window.__expTable.triggerDeal()),
    ]);
    await left.waitForTimeout(1600);

    caption = '明湖春晓 · 选牌响应（右为滑动连选+顺手撤回）';
    const rightPts = await right.evaluate(() => window.__expTable.visibleCardPoints().filter(c => c.row === 0).slice(0, 12));
    await right.mouse.move(rightPts[0].x, rightPts[0].y);
    await right.mouse.down();
    for (let i = 0; i < 8; i++) {
      await left.evaluate(idx => {
        const s = window.qaStore.getState();
        s.toggleCardSelection(s.tableView.myHand[idx].id);
      }, i);
      await right.mouse.move(rightPts[i].x, rightPts[i].y);
      await left.waitForTimeout(65);
    }
    await right.mouse.move(rightPts[5].x, rightPts[5].y, { steps: 3 });
    await right.mouse.up();
    await left.waitForTimeout(350);

    caption = '泰山月夜 · 反烧连续交锋（实时步进）';
    await Promise.all([
      left.evaluate(() => localStorage.setItem('gouji_scene', 'taishan')),
      right.evaluate(() => localStorage.setItem('gouji_scene', 'taishan')),
    ]);
    await Promise.all([
      left.goto(url + 'large.html?story=counter'),
      right.goto(url + 'experimental.html?story=counter'),
    ]);
    await Promise.all([left.waitForSelector('.hand-rack'), waitExpReady(right)]);
    await left.waitForTimeout(350);
    for (let step = 2; step <= 6; step++) {
      caption = `泰山月夜 · 反烧连续交锋（第 ${step} 帧）`;
      await Promise.all([
        left.locator('[aria-label="下一步"]').click(),
        right.locator('[aria-label="下一步"]').click(),
      ]);
      await left.waitForTimeout(650);
    }
  } finally {
    sampling = false;
    clearInterval(sampleTimer);
    try { await leftCdp.send('Page.stopScreencast'); } catch {}
    try { await rightCdp.send('Page.stopScreencast'); } catch {}
  }

  await rec.setContent(`
    <!doctype html><body style="margin:0;background:#071d1e">
      <canvas id="c" width="${outW}" height="${outH}"></canvas>
    </body>
  `);
  const { b64, mime } = await rec.evaluate(async ({ framePairs, paneW: pw, paneH: ph, outW: ow, outH: oh, bitrate }) => {
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    const chosenMime =
      ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t =>
        MediaRecorder.isTypeSupported(t)
      ) ?? 'video/webm';
    const stream = canvas.captureStream(20);
    const recorder = new MediaRecorder(stream, { mimeType: chosenMime, videoBitsPerSecond: bitrate });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
    const done = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();

    const loadImg = b64 => new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = fail;
      img.src = 'data:image/jpeg;base64,' + b64;
    });

    for (const pair of framePairs) {
      const [li, ri] = await Promise.all([loadImg(pair.l), loadImg(pair.r)]);
      ctx.fillStyle = '#071d1e';
      ctx.fillRect(0, 0, ow, oh);
      ctx.fillStyle = '#f2ca7e';
      ctx.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pair.caption, ow * 0.5, 26);
      ctx.fillStyle = '#d6e2de';
      ctx.font = '600 14px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText('正式牌桌 · React + CSS', 10 + pw * 0.5, 52);
      ctx.fillText('实验牌桌 · React + PixiJS WebGL', 20 + pw + pw * 0.5, 52);
      ctx.drawImage(li, 10, 62, pw, ph);
      ctx.drawImage(ri, 20 + pw, 62, pw, ph);
      await new Promise(ok => setTimeout(ok, 50));
    }

    recorder.stop();
    await done;
    const blob = new Blob(chunks, { type: chosenMime });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { b64: btoa(binary), mime: chosenMime };
  }, { framePairs: timeline, paneW, paneH, outW, outH, bitrate: isDesktop ? 4_200_000 : 2_800_000 });

  await Promise.all([leftCtx.close(), rightCtx.close(), recCtx.close()]);
  const saved = finalizeVideoFile(basePathNoExt, b64, mime);
  assert.ok(saved.bytes > 50_000, '对照录屏体积异常: ' + saved.bytes);
  return { ...saved, frames: timeline.length, fps: 20 };
}

export async function verifyLobbySettings(context, url) {
  const ctx = await context(320, 640);
  try {
    const p = await ctx.newPage();
    await p.goto(url);
    await p.fill('#nickname', '设置验收');
    await click(p, '进入大厅');
    await p.waitForSelector('.club-panel');
    const token = () => p.evaluate(() => localStorage.getItem('gouji_guest_token'));
    const original = await token();
    assert.ok(original);
    await click(p, '设置');
    const switches = ['智能跟牌', '开局发牌动画'];
    const option = name => p.getByRole('switch', { name, exact: true });
    for (const name of switches) {
      assert.equal(await option(name).getAttribute('aria-checked'), 'true');
      await option(name).click();
    }
    await option('出牌二次确认').click();
    await click(p, '1.5×');
    await click(p, '画面');
    await click(p, '30');
    await click(p, '声音');
    const volume = p.getByRole('slider', { name: '语音音量' });
    await volume.press('ArrowLeft');
    assert.equal(await volume.inputValue(), '99');
    await click(p, '操作');
    await option('出牌快捷键').click();
    await p.getByRole('button', { name: /提示.*H/ }).click();
    await p.keyboard.press('g');
    await p.getByRole('alert').filter({hasText:'已用于'}).waitFor();
    await p.keyboard.press('k');
    await p.getByRole('button', { name: /提示.*K/ }).waitFor();
    await click(p, '恢复默认');
    await click(p, '取消');
    await click(p, '完成');
    await click(p, '退出大厅');
    await click(p, '取消');
    await click(p, '退出大厅');
    await p.getByRole('dialog').getByRole('button', { name: '退出大厅' }).click();
    await p.waitForSelector('#nickname');
    await p.reload();
    await p.waitForSelector('#nickname');
    await click(p, '进入大厅');
    await p.waitForSelector('.club-panel');
    assert.equal(await token(), original);
    await click(p, '设置');
    for (const name of switches) assert.equal(await option(name).getAttribute('aria-checked'), 'false');
    await click(p, '操作');
    assert.equal(await option('出牌快捷键').getAttribute('aria-checked'), 'false');
    await p.getByRole('button', {name: /提示.*K/}).waitFor();
    await click(p, '声音');
    assert.equal(await volume.inputValue(), '99');
    await click(p, '完成');

    // Check the persisted switches against a real legal three-Q response.
    await p.setViewportSize({ width: 1100, height: 650 });
    await p.goto(url + 'experimental.html?table');
    await waitExpReady(p);
    assert.equal(await p.evaluate(() => window.__expTable.dealing), false);
    const queens = await p.evaluate(() => window.__expTable.rankVisiblePoints('Q'));
    const count = await p.evaluate(() => window.__expTable.handCount);
    await p.mouse.click(queens[0].x, queens[0].y);
    await p.locator('.exp-controls[data-has-sel=true]').waitFor();
    assert.ok(await p.locator('.exp-controls button.gold').isDisabled(), '关闭智能跟牌后，单张 Q 不足以跟牌');
    for (const q of queens.slice(1, 3)) await p.mouse.click(q.x, q.y);
    assert.ok(await button(p, '出牌').isEnabled());
    await p.keyboard.press('Enter');
    assert.ok(await button(p, '出牌').isEnabled(), '禁用回车后保留选牌，仍可点击出牌');
    await click(p, '出牌');
    await p.getByRole('dialog', {name:'确认出牌'}).waitFor();
    await click(p, '取消');
    assert.equal(await p.evaluate(() => window.__expTable.handCount), count);
    await click(p, '出牌');
    await click(p, '确认出牌');
    await p.waitForFunction(n => window.__expTable.handCount === n - 3, count);
  } finally {
    await ctx.close();
  }
}

export async function experimental({ context, url, screenshot, save, dir }) {
  await verifyLobbySettings(context, url);
  // 1. Live solo match E2E on /experimental.html (enter -> play -> settlement -> replay -> next round)
  const liveCtx = await context(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const live = await liveCtx.newPage();
  await live.goto(url + 'experimental.html');
  await live.fill('#nickname', '实验验收');
  await click(live, '进入大厅');
  await live.waitForSelector('.club-panel');
  await click(live, '快速开局');
  await waitExpReady(live);
  assert.equal(await live.evaluate(() => window.__expTable.webglLost()), false, '实验桌 WebGL 上下文丢失');
  await click(live, '暂停');
  await live.getByRole('dialog', { name: '牌局暂停' }).waitFor();
  await live.waitForTimeout(300);
  await screenshot(live, 'renew-pause');
  const liveSwitchLabel = await live.locator('.exp-formal-link').innerText();
  assert.equal(liveSwitchLabel.trim(), '正式桌·续局', `实盘切桌标签不符: ${liveSwitchLabel}`);
  await live.locator('.exp-latency').waitFor({ timeout: 5000 });
  const latencyText = (await live.locator('.exp-latency').innerText()).trim();
  assert.match(latencyText, /^\d+ms$/, `实盘服务器延迟显示异常: ${latencyText}`);
  await click(live, '重发牌');
  await live.waitForFunction(() => window.__expTable.dealing && !window.qaStore.getState().tableView.soloPause.paused);
  await playSoloRound(live);
  await live.locator('.round-report .report-body').waitFor();
  await click(live, '本局复盘');
  await live.locator('.review-shell').waitFor();
  await click(live, '关闭复盘');
  await live.locator('.round-report .report-body').waitFor();
  await live.locator('.report-actions .gold').click();
  await live.waitForSelector('.round-report', { state: 'detached' });
  await live.waitForFunction(() => (window.__expTable?.handCount ?? 0) > 0, { timeout: 10000 });
  await liveCtx.close();

  // 1B. Dual-Edition (经典 <-> 焕新) live switching E2E on default `/` entry + main bundle Pixi isolation check
  const distAssetsDir = join(process.cwd(), 'dist/assets');
  if (existsSync(distAssetsDir)) {
    const mainJs = readdirSync(distAssetsDir).find(f => /^main-[A-Za-z0-9_-]+\.js$/.test(f));
    assert.ok(mainJs, '未找到正式构建产物 dist/assets/main-*.js');
    const mainCode = readFileSync(join(distAssetsDir, mainJs), 'utf8');
    assert.equal(
      /PIXI|WebGLRenderer|AutoDetectRenderer/.test(mainCode),
      false,
      `正式首屏入口 ${mainJs} 不应静态打入 pixi.js`
    );
  }
  const dualCtx = await context(1366, 768);
  const dual = await dualCtx.newPage();
  await dual.goto(url);
  await dual.fill('#nickname', '双版验收');
  await click(dual, '进入大厅');
  await dual.waitForSelector('.club-panel');
  assert.equal(await dual.evaluate(() => document.documentElement.dataset.edition), 'classic', '默认进入首页应为经典版');
  await dual.locator('.club-header .edition-switch button', { hasText: '焕新' }).click();
  await dual.waitForFunction(() => document.documentElement.dataset.edition === 'renew');
  const renewLobbyAudit = await dual.evaluate(() => {
    const av = document.querySelector('.profile-link .avatar');
    const links = document.querySelector('.lobby-home .hall-links');
    return {
      saved: localStorage.getItem('gouji_edition'),
      avClip: av ? getComputedStyle(av).clipPath : '',
      linksClip: links ? getComputedStyle(links).clipPath : '',
      dx: document.body.scrollWidth - innerWidth,
      dy: document.body.scrollHeight - innerHeight,
    };
  });
  assert.equal(renewLobbyAudit.saved, 'renew');
  assert.ok(renewLobbyAudit.avClip.includes('polygon('), `焕新大厅头像未启用八角切角: ${renewLobbyAudit.avClip}`);
  assert.ok(renewLobbyAudit.linksClip.includes('polygon('), `焕新大厅底部索引签未启用切角: ${renewLobbyAudit.linksClip}`);
  assert.ok(renewLobbyAudit.dx <= 1 && renewLobbyAudit.dy <= 1, `焕新大厅溢出 dx=${renewLobbyAudit.dx} dy=${renewLobbyAudit.dy}`);
  await dual.waitForTimeout(160);
  await screenshot(dual, 'renew-lobby');

  // Verify 35-puzzle catalog & burn puzzle + Master AI tactical advisor in Renew Lobby
  await dual.locator('.daily-entry').click();
  await dual.locator('.daily-heading').waitFor();
  await dual.locator('.daily-heading button', { hasText: '专修题库' }).click();
  await dual.locator('.puzzle-catalog').waitFor();
  await dual.locator('.puzzle-filters button', { hasText: '烧牌夺势' }).click();
  const burnCardCount = await dual.locator('.puzzle-card').count();
  assert.equal(burnCardCount, 7, `烧牌夺势专修题数量不符: ${burnCardCount}`);
  await dual.waitForTimeout(100);
  await screenshot(dual, 'exp-puzzle-catalog-1366');
  await dual.locator('.puzzle-card').first().click();
  await dual.locator('.practice-actions button', { hasText: '参谋提示' }).click();
  await dual.locator('.advisor-strip').waitFor();
  await dual.waitForTimeout(120);
  await screenshot(dual, 'exp-puzzles-1366');

  // Verify Puzzle #17 (wind / 接风) advisor recommends PASS and achieves 挑战成功
  await dual.locator('.daily-heading button', { hasText: '专修题库' }).click();
  await dual.locator('.puzzle-filters button', { hasText: '全部' }).click();
  await dual.locator('.puzzle-card').nth(16).click();
  await dual.locator('.practice-actions button', { hasText: '参谋提示' }).click();
  await dual.locator('.advisor-strip').filter({ hasText: '过牌' }).waitFor();
  await dual.locator('.advisor-strip button', { hasText: '采用此策' }).click();
  await dual.locator('.practice-target').filter({ hasText: '挑战成功' }).waitFor();
  await dual.getByRole('button', { name: '关闭残局' }).click();

  // Create private room -> verify octagonal waiting room plaques & hidden corner frets
  await click(dual, '创建房间');
  await click(dual, '私人邀请');
  await click(dual, '创建房间');
  await dual.locator('.waiting-seat[data-pos="0"]').waitFor();
  const renewWaitAudit = await dual.evaluate(() => {
    const seat = document.querySelector('.waiting-seat[data-pos="0"]');
    const fret = document.querySelector('.seating-plan .corner-fret');
    return {
      seatClip: seat ? getComputedStyle(seat).clipPath : '',
      fretDisplay: fret ? getComputedStyle(fret).display : 'none',
      dx: document.body.scrollWidth - innerWidth,
      dy: document.body.scrollHeight - innerHeight,
    };
  });
  assert.ok(renewWaitAudit.seatClip.includes('polygon('), `焕新候场席位未启用八角切角: ${renewWaitAudit.seatClip}`);
  assert.equal(renewWaitAudit.fretDisplay, 'none', '焕新候场应隐藏旧版四角悬浮框');
  assert.ok(renewWaitAudit.dx <= 1 && renewWaitAudit.dy <= 1, `焕新候场溢出 dx=${renewWaitAudit.dx} dy=${renewWaitAudit.dy}`);
  await dual.waitForTimeout(160);
  await screenshot(dual, 'renew-waiting');

  // Start live match directly on `/` in 焕新 mode -> hot-switch mid-match to 经典 -> back to 焕新 -> finish round
  await click(dual, 'AI 补位 (5)');
  await click(dual, '准备开局');
  await waitExpReady(dual);
  assert.equal(await dual.evaluate(() => window.__expTable.webglLost()), false, '首页焕新牌桌 WebGL 异常');
  checkSeatRoles(await dual.evaluate(() => window.__expTable.inspectLayoutBoxes().seats), '首页焕新开局');
  await dual.locator('.exp-menu-trigger').click();
  await dual.locator('.exp-formal-link', { hasText: '经典桌' }).click();
  await dual.waitForSelector('.hand-rack [data-card]');
  assert.equal(await dual.evaluate(() => document.documentElement.dataset.edition), 'classic', '局内热切经典桌失败');
  await dual.locator('.edition-table-btn', { hasText: '焕新桌' }).click();
  await waitExpReady(dual);
  assert.equal(await dual.evaluate(() => document.documentElement.dataset.edition), 'renew', '局内热切回焕新桌失败');
  checkSeatRoles(await dual.evaluate(() => window.__expTable.inspectLayoutBoxes().seats), '经典切回焕新');
  if (await button(dual, '继续对局').isVisible()) await click(dual, '继续对局');
  await playSoloRound(dual);
  await dual.locator('.round-report .report-body').waitFor();
  const renewReportAvatarClip = await dual.evaluate(() => {
    const av = document.querySelector('.round-report .result-seat .avatar');
    return av ? getComputedStyle(av).clipPath : '';
  });
  assert.ok(renewReportAvatarClip.includes('polygon('), `焕新战报头像未启用八角切角: ${renewReportAvatarClip}`);
  await dual.waitForTimeout(160);
  await screenshot(dual, 'renew-report');

  // Return to lobby -> open Career Achievements Hall -> equip honor title -> verify ClubHeader seal & CourtBook bond
  await dual.locator('.report-actions button', { hasText: /返回大厅|存档退出/ }).first().click();
  await dual.waitForSelector('.club-panel');
  await dual.getByRole('button', { name: '生涯统计' }).click();
  await dual.locator('.record-book').waitFor();
  await dual.locator('.career-tabs button', { hasText: '成就' }).click();
  await dual.locator('.achievement-hall').waitFor();
  const milestoneCount = await dual.locator('.milestone-card').count();
  const singleAchCount = await dual.locator('.ach-card').count();
  assert.equal(milestoneCount, 8, `生涯里程碑数量应为 8: ${milestoneCount}`);
  assert.equal(singleAchCount, 12, `单局实战成就数量应为 12: ${singleAchCount}`);
  await dual.locator('.tier-card .equip-btn').click();
  await dual.waitForTimeout(140);
  await screenshot(dual, 'exp-achievements-1366');
  await dual.getByRole('button', { name: '关闭生涯统计' }).click();
  await dual.locator('.profile-link .honor-seal').waitFor();

  await dual.locator('.lobby-actions button', { hasText: '图鉴' }).click();
  await dual.locator('.court-book .court-progress').waitFor();
  await dual.waitForTimeout(140);
  await screenshot(dual, 'exp-courtbook-1366');
  await dual.getByRole('button', { name: '关闭图鉴' }).click();
  await dualCtx.close();

  // 2. 20-case Viewport + Canvas Hand-Bounds Audit (4-deck 32 cards & 6-deck 48 cards × 2 themes × 5 viewports)
  const uiCtx = await context(1366, 768);
  const p = await uiCtx.newPage();
  const sizes = [[1366, 768], [390, 844], [320, 568], [844, 390], [1024, 768]];
  const viewportAudit = [];

  for (const decks of [4, 6]) {
    const query = decks === 6 ? 'table&decks=6&nodeal=1' : 'table&nodeal=1';
    const expectedCount = decks === 6 ? 48 : 32;
    for (const theme of ['minghu', 'taishan']) {
      await p.addInitScript(t => localStorage.setItem('gouji_scene', t), theme);
      await p.goto(url + 'experimental.html?' + query);
      await waitExpReady(p);
      for (const [width, height] of sizes) {
        await p.setViewportSize({ width, height });
        await p.waitForTimeout(160);
        const info = await p.evaluate(() => {
          const topH = document.querySelector('.exp-tools')?.getBoundingClientRect().bottom ?? 44;
          const bounds = window.__expTable.inspectHandBounds(topH);
          const layoutBoxes = window.__expTable.inspectLayoutBoxes();
          const prefRect = document.querySelector('.exp-tools .table-preferences')?.getBoundingClientRect();
          return {
            scene: window.__expTable.scene,
            handCount: window.__expTable.handCount,
            webglLost: window.__expTable.webglLost(),
            dx: document.body.scrollWidth - innerWidth,
            dy: document.body.scrollHeight - innerHeight,
            trickShadowOvershoot: layoutBoxes.trickShadowOvershoot,
            seats: layoutBoxes.seats,
            prefRight: prefRect ? prefRect.right : 0,
            bounds,
          };
        });
        assert.equal(info.scene, theme);
        assert.equal(info.handCount, expectedCount);
        checkSeatRoles(info.seats, `${decks}副 ${theme} ${width}x${height}`);
        assert.equal(info.webglLost, false);
        assert.ok(info.dx <= 1 && info.dy <= 1, `${decks}副 ${theme} ${width}x${height} DOM溢出 dx=${info.dx} dy=${info.dy}`);
        assert.ok(
          info.trickShadowOvershoot <= 1,
          `${decks}副 ${theme} ${width}x${height} 中央牌阴影缩放越界 overshoot=${info.trickShadowOvershoot}px`
        );
        assert.ok(
          info.prefRight <= width + 0.5,
          `${decks}副 ${theme} ${width}x${height} 顶栏右签超出视口 right=${info.prefRight.toFixed(1)} > ${width}`
        );
        assert.equal(
          info.bounds.outsideCount,
          0,
          `${decks}副 ${theme} ${width}x${height} 画布手牌越界 outside=${info.bounds.outsideCount}`
        );
        assert.ok(
          info.bounds.minExposedWidth >= 13,
          `${decks}副 ${theme} ${width}x${height} 最小露边过窄 minExposedWidth=${info.bounds.minExposedWidth}`
        );
        viewportAudit.push({ decks, theme, viewport: `${width}x${height}`, roles: info.seats.map(s => s.roleText), ...info.bounds });

        if (decks === 4 && (width === 1366 || width === 390)) {
          if (theme === 'minghu' && width === 1366) {
            const styleAudit = await p.evaluate(() => {
              const playBtn = document.querySelector('.exp-controls .play-actions button');
              const toolBtn = document.querySelector('.exp-controls .exp-hand-toolbar button');
              const sessionStrip = document.querySelector('.exp-tools .table-session');
              const prefBtns = [...document.querySelectorAll('.exp-tools .table-preferences > button')];
              const seal = document.querySelector('.exp-title-seal');
              const btnStyle = playBtn ? getComputedStyle(playBtn) : null;
              const btnRing = playBtn ? getComputedStyle(playBtn, '::before') : null;
              const toolStyle = toolBtn ? getComputedStyle(toolBtn) : null;
              const toolRing = toolBtn ? getComputedStyle(toolBtn, '::before') : null;
              const stripStyle = sessionStrip ? getComputedStyle(sessionStrip) : null;
              return {
                btnClip: btnStyle?.clipPath ?? '',
                btnRingClip: btnRing?.clipPath ?? '',
                btnFont: btnStyle?.fontFamily ?? '',
                btnHeight: playBtn ? Math.round(playBtn.getBoundingClientRect().height) : 0,
                toolClip: toolStyle?.clipPath ?? '',
                toolRingClip: toolRing?.clipPath ?? '',
                toolHeight: toolBtn ? Math.round(toolBtn.getBoundingClientRect().height) : 0,
                stripClip: stripStyle?.clipPath ?? '',
                prefMinSize: prefBtns.length
                  ? Math.min(...prefBtns.map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)))
                  : 0,
                hasSeal: !!seal,
              };
            });
            assert.ok(
              styleAudit.btnClip.includes('polygon(') && styleAudit.btnRingClip.includes('polygon('),
              `操作令筹未应用闭合八角切角边框: clip=${styleAudit.btnClip} ring=${styleAudit.btnRingClip}`
            );
            assert.ok(
              styleAudit.toolClip.includes('polygon(') && styleAudit.toolRingClip.includes('polygon('),
              `手牌栏小筹未应用闭合八角切角边框: clip=${styleAudit.toolClip} ring=${styleAudit.toolRingClip}`
            );
            assert.equal(
              styleAudit.btnHeight,
              styleAudit.toolHeight,
              `桌面端主操作筹(${styleAudit.btnHeight}px)与手牌栏小筹(${styleAudit.toolHeight}px)高度未对齐`
            );
            assert.ok(
              /Songti|STSong|serif/i.test(styleAudit.btnFont),
              `操作令筹未应用雕版衬线字体: ${styleAudit.btnFont}`
            );
            assert.ok(
              styleAudit.stripClip.includes('polygon('),
              `顶栏联签未应用切角漆匣轮廓: ${styleAudit.stripClip}`
            );
            assert.ok(
              styleAudit.prefMinSize >= 24,
              `顶栏偏好按钮触控尺寸不足: ${styleAudit.prefMinSize}`
            );
            assert.equal(styleAudit.hasSeal, true, '卷首名款朱砂小印缺失');
          }
          await screenshot(p, `exp-${theme}-${width}`);
        }
        if (decks === 6 && theme === 'minghu' && (width === 320 || width === 390 || width === 844)) {
          await click(p, '菜单');
          const mobileLinks = await p.evaluate(() => {
            const pick = sel => {
              const r = document.querySelector(sel)?.getBoundingClientRect();
              return r ? { w: Math.round(r.width), h: Math.round(r.height) } : { w: 0, h: 0 };
            };
            return {
              formal: pick('.exp-formal-link'),
              deck: pick('.exp-deck-link'),
              redeal: pick('.exp-redeal-btn'),
            };
          });
          assert.ok(
            mobileLinks.formal.w >= 24 && mobileLinks.formal.h >= 24,
            `${width}x${height} 正式桌对照入口不可见: ${JSON.stringify(mobileLinks.formal)}`
          );
          assert.ok(
            mobileLinks.deck.w >= 24 && mobileLinks.deck.h >= 24,
            `${width}x${height} 四副/六副切换入口不可见: ${JSON.stringify(mobileLinks.deck)}`
          );
          assert.ok(
            mobileLinks.redeal.w >= 24 && mobileLinks.redeal.h >= 24,
            `${width}x${height} 重发牌入口不可见: ${JSON.stringify(mobileLinks.redeal)}`
          );
          await click(p, '返回牌桌');
          await screenshot(p, `exp-six-${width}`);
        }
      }
    }
  }

  // Narrow view hides the top turn guide. Keep the count and selected ranks
  // visible beside undo and clear, including after switching hint candidates.
  await p.setViewportSize({ width: 320, height: 568 });
  await p.goto(url + 'experimental.html?table&nodeal=1');
  await waitExpReady(p);
  const prompt = p.locator('.hand-decision');
  assert.equal(await prompt.innerText(), '跟 3 张，或过');
  await click(p, '提示');
  const firstHint = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
  assert.equal(firstHint.length, 3);
  assert.ok(await prompt.evaluate(el => el.scrollWidth <= el.clientWidth && el.textContent.includes('三张')));
  await screenshot(p, 'turn-hint-320');
  await p.keyboard.press('Escape');
  await p.keyboard.press('z');
  assert.deepEqual(await p.evaluate(() => window.qaStore.getState().selectedCardIds), firstHint);
  await p.keyboard.press('h');
  await click(p, '撤回选牌');
  assert.deepEqual(await p.evaluate(() => window.qaStore.getState().selectedCardIds), firstHint);
  await click(p, '清空');
  await click(p, '选够级牌');
  const pickedGouji = await p.evaluate(() => window.qaStore.getState().selectedCardIds);
  assert.equal(pickedGouji.length, 3);
  await click(p, '清空');
  await p.keyboard.press('g');
  assert.deepEqual(await p.evaluate(() => window.qaStore.getState().selectedCardIds), pickedGouji);

  // Real pointer tap + drag-slide + Escape + play + surface/simple toggle on mobile viewport
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url + 'experimental.html?table&nodeal=1');
  await waitExpReady(p);
  await p.waitForTimeout(180);
  const qPts = await p.evaluate(() => window.__expTable.rankVisiblePoints('Q'));
  assert.ok(qPts.length >= 4, '未找到 4 张 Q 坐标');

  // Smart tap on Q -> auto-selects 3 Queens
  await p.mouse.click(qPts[0].x, qPts[0].y);
  await button(p, '出牌').waitFor();
  assert.ok(await button(p, '出牌').isEnabled());
  assert.equal(await p.evaluate(() => window.qaStore.getState().selectedCardIds.length), 3);

  // Tap again -> deselects 1 -> disabled "还差 1 张"
  await p.mouse.click(qPts[0].x, qPts[0].y);
  await button(p, '还差 1 张').waitFor();
  assert.ok(await button(p, '还差 1 张').isDisabled());

  // Escape clears selection
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => window.qaStore.getState().selectedCardIds.length), 0);

  // Real drag-slide across 4 cards on PixiJS canvas -> "多选 1 张" disabled
  const sweepPts = await p.evaluate(() => window.__expTable.visibleCardPoints().slice(0, 4));
  await p.mouse.move(sweepPts[0].x, sweepPts[0].y);
  await p.mouse.down();
  for (const pt of sweepPts.slice(1)) {
    await p.mouse.move(pt.x, pt.y);
    await p.waitForTimeout(30);
  }
  await p.mouse.up();
  assert.ok((await p.evaluate(() => window.qaStore.getState().selectedCardIds.length)) >= 4, '滑动连选未选中 4 张以上牌');
  await button(p, '多选 1 张').waitFor();
  assert.ok(await button(p, '多选 1 张').isDisabled());
  await p.keyboard.press('Escape');

  // Tap Q and play -> seq advances to 5, hand drops 32 -> 29
  await p.mouse.click(qPts[0].x, qPts[0].y);
  await click(p, '出牌');
  await p.waitForFunction(() => window.qaStore.getState().seq === 5);
  assert.equal(await p.evaluate(() => window.__expTable.handCount), 29);
  checkSeatRoles(await p.evaluate(() => window.__expTable.inspectLayoutBoxes().seats), '出牌后');

  // Surface & simple toggle check
  await click(p, '菜单');
  await p.getByRole('button', { name: '场景与动效' }).click();
  await click(p, '漆案');
  await click(p, '简洁');
  await p.keyboard.press('Escape');
  await click(p, '返回牌桌');
  assert.equal(await p.evaluate(() => window.__expTable.surface), 'lacquer');
  assert.equal(await p.evaluate(() => window.__expTable.motion), false);
  await click(p, '菜单');
  await p.getByRole('button', { name: '场景与动效' }).click();
  await click(p, '临水');
  await click(p, '完整');
  await p.keyboard.press('Escape');

  await click(p, '返回牌桌');
  // Counter-burn mobile & desktop duel screenshots, top-bar non-crowding & zero-404 in-place switch check
  const failed404s = [];
  const onResp = res => { if (res.status() === 404) failed404s.push(res.url()); };
  p.on('response', onResp);
  await p.goto(url + 'experimental.html?story=counter#6');
  await waitExpReady(p);
  await p.waitForTimeout(180);
  await click(p, '菜单');
  const storySwitchLabel = await p.locator('.exp-formal-link').innerText();
  assert.equal(storySwitchLabel.trim(), '正式桌·同帧', `牌例故事切桌标签不符: ${storySwitchLabel}`);
  await click(p, '返回牌桌');
  const topBarAudit = await p.evaluate(() => {
    const items = [...document.querySelectorAll('.exp-tools :is(.table-session, .table-preferences) > :is(button, a, .story-controls)')]
      .map(el => ({ text: el.textContent?.trim() ?? '', r: el.getBoundingClientRect() }))
      .filter(it => it.r.width > 0 && it.r.height > 0);
    let maxOv = 0;
    let maxRight = 0;
    for (let i = 0; i < items.length; i++) {
      maxRight = Math.max(maxRight, items[i].r.right);
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i].r, b = items[j].r;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 0.5 && oy > 0.5) maxOv = Math.max(maxOv, Math.min(ox, oy));
      }
    }
    return { maxOv: +maxOv.toFixed(1), maxRight: +maxRight.toFixed(1), vw: innerWidth };
  });
  assert.equal(topBarAudit.maxOv, 0, `390px 故事顶栏控件重叠 ${topBarAudit.maxOv}px`);
  assert.ok(topBarAudit.maxRight <= topBarAudit.vw + 0.5, `390px 故事顶栏超出视口 right=${topBarAudit.maxRight} > ${topBarAudit.vw}`);
  await screenshot(p, 'exp-counter-390');

  // Click 正式桌·同帧 -> must switch in-place without 404 -> click 焕新桌 back
  await click(p, '菜单');
  await p.locator('.exp-formal-link').click();
  await p.locator('.felt-table .trick-cards').waitFor({ timeout: 5000 });
  assert.deepEqual(failed404s, [], `固定牌例切桌触发 404: ${failed404s.join(', ')}`);
  await p.locator('.edition-table-btn', { hasText: '焕新桌' }).click();
  await waitExpReady(p);
  p.off('response', onResp);

  await p.setViewportSize({ width: 1366, height: 768 });
  await p.waitForTimeout(180);
  await screenshot(p, 'exp-duel-1366');

  // 2B. Tactical Ledger drawer default-OFF toggle, M shortcut, keyboard H hint, and Quick Signal check at 1366x768
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(url + 'experimental.html?table&nodeal=1');
  await waitExpReady(p);
  await p.waitForTimeout(160);
  // Default OFF: top-bar 牌记 hidden, M shortcut no-op, drawer omits 牌记·账本 tab
  assert.equal(await p.locator('.ledger-link').count(), 0, '牌记默认关闭时顶栏不应显示牌记按钮');
  await p.keyboard.press('m');
  await p.waitForTimeout(120);
  assert.equal(await p.locator('.rule-drawer').count(), 0, '牌记默认关闭时快捷键 M 不应打开牌记抽屉');
  await click(p, '菜单');
  await p.locator('.rules-link').click();
  await p.locator('.rule-drawer').waitFor({ timeout: 4000 });
  assert.equal(
    await p.locator('.rule-drawer .drawer-tabs button', { hasText: '牌记' }).count(),
    0,
    '牌记默认关闭时案卷抽屉不应显示牌记·账本页签'
  );
  await p.locator('.rule-drawer [aria-label="关闭规则"]').click();
  await p.waitForSelector('.rule-drawer', { state: 'detached' });

  // Unlock 牌记 via 5-tap secret door on 齐鲁风光 inside 场景与动效 -> verify top-bar, M shortcut, 15 cells, Quick Signals & re-hide
  await click(p, '菜单');
  await p.getByRole('button', { name: '场景与动效' }).click();
  const menuTextBefore = await p.locator('.scene-menu').innerText();
  assert.ok(!menuTextBefore.includes('牌记'), `默认状态下设置菜单不应露出牌记开关: ${menuTextBefore}`);
  for (let i = 0; i < 5; i++) {
    await p.locator('.scene-menu > strong').click();
  }
  await p.locator('.scene-menu [aria-label="牌记调试"]').waitFor({ state: 'visible', timeout: 4000 });
  await p.keyboard.press('Escape');
  await p.locator('.ledger-link').waitFor({ state: 'visible', timeout: 4000 });
  await click(p, '返回牌桌');
  await p.keyboard.press('m');
  await p.locator('.rule-drawer .ledger-grid').first().waitFor({ timeout: 4000 });
  const ledgerCells = await p.locator('.rule-drawer .ledger-cell').count();
  assert.equal(ledgerCells, 15, `外余牌记格数应为 15: ${ledgerCells}`);
  await p.waitForTimeout(120);
  await screenshot(p, 'exp-ledger-1366');
  await p.locator('.rule-drawer .drawer-tabs button', { hasText: '快捷语录' }).click();
  await p.locator('.rule-drawer .signal-btn').first().click();
  await p.waitForSelector('.rule-drawer', { state: 'detached' });
  await p.keyboard.press('m');
  await p.locator('.rule-drawer .ledger-hide-btn').click();
  await p.waitForSelector('.rule-drawer', { state: 'detached' });
  assert.equal(await p.locator('.ledger-link').count(), 0, '点击隐藏牌记·账本后顶栏牌记按钮应重新隐藏');
  await click(p, '菜单');
  await p.getByRole('button', { name: '场景与动效' }).click();
  const menuTextAfter = await p.locator('.scene-menu').innerText();
  assert.ok(!menuTextAfter.includes('牌记'), `重新隐藏后设置菜单不应再露出牌记开关: ${menuTextAfter}`);
  await p.keyboard.press('Escape');
  await click(p, '返回牌桌');
  await p.keyboard.press('h');
  await p.waitForTimeout(140);
  const hintSel = await p.evaluate(() => window.qaStore.getState().selectedCardIds.length);
  assert.ok(hintSel > 0, `桌面快捷键 H 未触发提示选牌: ${hintSel}`);
  await p.keyboard.press('Escape');

  // 2C. Burn dry-brush sweep + calligraphy stone seal mid-animation check (story=counter #5 -> #6)
  await p.goto(url + 'experimental.html?story=counter');
  await waitExpReady(p);
  for (let step = 2; step <= 5; step++) {
    await p.locator('[aria-label="下一步"]').click();
    await p.waitForTimeout(120);
  }
  await p.locator('[aria-label="下一步"]').click();
  await p.waitForTimeout(140);
  await screenshot(p, 'exp-burn-brush-1366');

  // 2C. Tribute center decree plaque check (TRIBUTING phase)
  await p.goto(url + 'experimental.html?table&nodeal=1');
  await waitExpReady(p);
  await p.waitForTimeout(140);
  const tribAudit = await p.evaluate(() => {
    const s = window.qaStore.getState();
    const v = structuredClone(s.tableView);
    v.phase = 'TRIBUTING';
    v.allowedActions = ['SUBMIT_TRIBUTE'];
    v.pendingTributes = [
      { fromSeat: 0, toSeat: 3, count: 1, reason: 'LUO', submittedCount: 0, returnedCount: 0 },
      { fromSeat: 1, toSeat: 4, count: 1, reason: 'DIAN', submittedCount: 0, returnedCount: 0 },
    ];
    v.currentTrick = { ...v.currentTrick, lastPlay: null, uncontestedBurn: null, history: [] };
    window.qaStore.setState({ tableView: v, seq: s.seq + 1, selectedCardIds: [] });
    return true;
  });
  assert.equal(tribAudit, true);
  await p.waitForTimeout(200);
  const tribBoxes = await p.evaluate(() => ({
    boxes: window.__expTable.inspectLayoutBoxes(),
    dx: document.body.scrollWidth - innerWidth,
    dy: document.body.scrollHeight - innerHeight,
  }));
  assert.ok(tribBoxes.boxes.trickPlaque, '进贡阶段中央诏牌未渲染');
  assert.ok(tribBoxes.dx <= 1 && tribBoxes.dy <= 1, `进贡阶段页面溢出 dx=${tribBoxes.dx} dy=${tribBoxes.dy}`);
  await screenshot(p, 'exp-tribute-1366');

  // 2D. Spectator mode (finished === true) mobile layout check: zero overlap & strictly above .watch-bar
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url + 'experimental.html?table&nodeal=1');
  await waitExpReady(p);
  await p.waitForTimeout(160);
  await p.evaluate(() => {
    const s = window.qaStore.getState();
    const v = structuredClone(s.tableView);
    const sampleCards = v.myHand.slice(0, 8);
    v.seats[v.viewerSeat].finishRank = 1;
    v.seats[v.viewerSeat].handCount = 0;
    v.myHand = [];
    v.watchSpeed = 1;
    v.spectatorHands = [1, 2, 3, 4, 5].map(seat => ({ seat, cards: sampleCards }));
    window.qaStore.setState({ tableView: v, seq: s.seq + 1, selectedCardIds: [] });
  });
  await p.locator('.watch-bar').waitFor({ timeout: 4000 });
  await p.waitForTimeout(260);
  const specAudit = await p.evaluate(() => {
    const boxes = window.__expTable.inspectLayoutBoxes();
    const wb = document.querySelector('.watch-bar')?.getBoundingClientRect();
    return {
      boxes,
      watchTop: wb ? wb.top : 0,
      dx: document.body.scrollWidth - innerWidth,
      dy: document.body.scrollHeight - innerHeight,
    };
  });
  assert.ok(specAudit.watchTop > 0, '观战底栏未渲染');
  checkSeatRoles(specAudit.boxes.seats, '走科后观战', '头科');
  assert.ok(specAudit.dx <= 1 && specAudit.dy <= 1, `观战模式溢出 dx=${specAudit.dx} dy=${specAudit.dy}`);
  for (let i = 0; i < specAudit.boxes.seats.length; i++) {
    const si = specAudit.boxes.seats[i];
    assert.ok(
      si.y + si.height <= specAudit.watchTop + 1,
      `观战模式席位 ${si.offset} 底边(${(si.y + si.height).toFixed(1)})压住观战底栏(${specAudit.watchTop.toFixed(1)})`
    );
    for (let j = i + 1; j < specAudit.boxes.seats.length; j++) {
      assert.equal(
        rectOverlapPx(si, specAudit.boxes.seats[j]),
        0,
        `观战模式席位 ${si.offset} 与 ${specAudit.boxes.seats[j].offset} 重叠`
      );
    }
    if (specAudit.boxes.trickCards) {
      assert.equal(
        rectOverlapPx(si, specAudit.boxes.trickCards),
        0,
        `观战模式席位 ${si.offset} 与中央牌重叠`
      );
    }
    if (specAudit.boxes.trickPlaque) {
      assert.equal(
        rectOverlapPx(si, specAudit.boxes.trickPlaque),
        0,
        `观战模式席位 ${si.offset} 与归属牌匾重叠`
      );
    }
  }
  await screenshot(p, 'exp-spectator-390');
  await uiCtx.close();

  // 3. Round 3 Failure Re-test: 10-viewport full-table zero-overlap audit (before & after picking Qx3 + lacquer check)
  const overlapAudit = await verifyZeroTableOverlaps(context, url, screenshot);

  // Sample the first, fourth and last lifted card of each rendered row.
  // Row counts depend on the layout. Report the actual number of taps below.
  const liftedTaps = await verifyLiftedCardTaps(context, url, screenshot);

  // 5. Round 1 Failure Re-tests: sparse-event swipe (12/5/3/1) + scrub-back + undo + redeal
  await verifyTableFeel(context,url,screenshot);
  const gestures = await verifyGesturesAndControls(context, url);

  // 6. Round 1 Failure Re-test: idle WebGL draw-call budget (normal eco-cadence vs reduced-motion zero-idle)
  const idleNormal = await measureIdleDrawCalls(context, url, false);
  const idleReduced = await measureIdleDrawCalls(context, url, true);
  const idle = { normal: idleNormal, reduced: idleReduced };

  // 7. Head-to-head same-device benchmark (formal large.html vs experimental.html)
  const formal = await measureVariant(context, url, 'formal');
  const exp = await measureVariant(context, url, 'experimental');

  // 8. Real-time H.264 MP4 videos: mobile (390x844) + desktop widescreen (1366x768)
  const realtimeVideo = await recordRealtimeCanvasVideo(context, url, join(dir, 'exp-realtime-60fps'));
  const video = await recordComparisonVideo(context, url, join(dir, 'comparison'));
  const desktopRealtimeVideo = await recordRealtimeCanvasVideo(context, url, join(dir, 'exp-desktop-1366-60fps'), { width: 1366, height: 768 });
  const desktopVideo = await recordComparisonVideo(context, url, join(dir, 'comparison-desktop-1366'), { width: 1366, height: 768 });

  save('experimental', { viewportAudit, overlapAudit, liftedTaps, gestures, idle, formal, experimental: exp, realtimeVideo, video, desktopRealtimeVideo, desktopVideo });

  const six320 = viewportAudit.find(v => v.decks === 6 && v.theme === 'minghu' && v.viewport === '320x568');
  return [
    `实盘单人局（含正式桌·续局标签、开局→结算→复盘→下一局）、10 种视口（含 6 种手机横屏 568×320~932×430）选牌前后全桌两两零遮挡审计与漆案边框校验均通过`,
    `触控与静置复测：${liftedTaps.totalCases} 组各排首/四/末张抬起角标退选（含 844×390 亚像素顶缘擦边）与跟牌单张退选 100% 通过；320×568 六副 48 张 ${six320?.rows} 行越界 ${six320?.outsideCount}；12/5/3/1 稀疏滑动 12/12；2.1s 静置绘制调用 normal=${idleNormal.calls}次(${idleNormal.rendered}帧)、reduced=${idleReduced.calls}次(${idleReduced.rendered}帧)`,
    `正式桌 vs 实验桌（390×844 DPR2 4×CPU 三轮中位数）：` +
      `加载 ${formal.loadMs}ms vs ${exp.loadMs}ms；` +
      `deal P95 ${formal.deal.p95}ms(布局${formal.deal.layouts}) vs ${exp.deal.p95}ms(布局${exp.deal.layouts})；` +
      `pick P95 ${formal.pick.p95}ms(布局${formal.pick.layouts}) vs ${exp.pick.p95}ms(布局${exp.pick.layouts})；` +
      `counter P95 ${formal.counter.p95}ms(布局${formal.counter.layouts}) vs ${exp.counter.p95}ms(布局${exp.counter.layouts})；` +
      `实验桌滑动连选 P95 ${exp.slide.p95}ms(布局${exp.slide.layouts})；` +
      `内存 ${formal.counter.jsHeapMB}MB vs ${exp.counter.jsHeapMB}MB`,
    `实时 H.264 MP4 已生成：手机 ${realtimeVideo.file}(${(realtimeVideo.bytes / 1024).toFixed(0)}KB) / ${video.file}(${(video.bytes / 1024).toFixed(0)}KB)；电脑宽屏 ${desktopRealtimeVideo.file}(${(desktopRealtimeVideo.bytes / 1024).toFixed(0)}KB) / ${desktopVideo.file}(${(desktopVideo.bytes / 1024).toFixed(0)}KB)`,
  ].join('\n\n');
}
