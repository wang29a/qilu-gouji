import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { writeMotionReview } from '../../../scripts/motion-review.mjs';

// Runs are sequential to avoid measuring contention from other browser scenarios.
export async function motion({ context, url, save, dir, screenshot }) {
  const ctx = await context(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const samples = [];
  async function load(mode) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await p.goto(url + 'large.html?' + mode);
    await p.waitForSelector('.hand-rack');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(550);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  async function phase(name) {
    const before = await metrics();
    const { frames, actions } = await p.evaluate(async kind => {
      const wait = ms => new Promise(ok => setTimeout(ok, ms));
      const raf = () => new Promise(ok => requestAnimationFrame(ok));
      const store = window.qaStore;
      const gaps = [], callbacks = [], starts = [];
      // rAF's timestamp can precede callback execution by a full frame.
      const mark = () => starts.push({ index: gaps.length, at: performance.now() });
      let last = await raf(), running = true;
      async function collect() {
        while (running) {
          const now = await raf();
          callbacks.push(performance.now());
          gaps.push(+(now - last).toFixed(2));
          last = now;
        }
      }
      const recording = collect();
      try {
        if (kind === 'deal') {
          mark();
          store.setState({ dealMatchId: store.getState().tableView.matchId });
          await wait(180);
          if (!document.querySelector('.hand-rack.dealing') || document.querySelectorAll('.hand-rack [data-card]').length !== 48)
            throw Error('未触发六副发牌');
          await wait(1620);
        } else if (kind === 'pick') {
          for (let i = 0; i < 20; i++) {
            const state = store.getState();
            const id = state.tableView.myHand[i % 10].id;
            mark();
            state.toggleCardSelection(id);
            if (state.selectedCardIds.includes(id) === store.getState().selectedCardIds.includes(id)) throw Error('选牌未生效');
            await wait(85);
          }
        } else {
          // The six-frame counter example has five transitions, not eight.
          for (let step = 2; step <= 6; step++) {
            const next = document.querySelector('[aria-label="下一步"]');
            mark();
            next.click();
            await wait(620);
            if (location.hash !== '#' + step) throw Error('未到达反烧第 ' + step + ' 帧');
          }
        }
      } finally { running = false; await recording; }
      return {
        frames: gaps,
        actions: starts.map(({ index, at }) => ({
          interval: index + 1, callbackMs: +(callbacks[index] - at).toFixed(2),
        })),
      };
    }, name);
    const after = await metrics();
    assert.ok(frames.length >= 10, '有效帧不足');
    const sorted = [...frames].sort((a, b) => a - b);
    samples.push({ name, frames, actions, p95: sorted[Math.ceil(sorted.length * .95) - 1], max: sorted.at(-1),
      slow: frames.filter(n => n > 25).length, layouts: after.LayoutCount - before.LayoutCount,
      styleMs: +((after.RecalcStyleDuration - before.RecalcStyleDuration) * 1000).toFixed(2),
      layoutMs: +((after.LayoutDuration - before.LayoutDuration) * 1000).toFixed(2) });
    save('frames', samples);
  }
  for (let run = 0; run < 3; run++) {
    await load('table&decks=6');
    await phase('deal');
    await phase('pick');
    await load('story=counter');
    await phase('counter');
  }
  const summary=summarizeMotion(samples);
  save('motion-summary',summary);
  await ctx.close();
  const report = writeMotionReview(dir, samples, summary);
  await checkMotionReview({ context, screenshot, report, samples, summary });
  return summary.map(s=>
    s.title+'的全帧 P95 中位数为 '+s.p95Median+' ms，布局次数中位数为 '+s.layoutMedian+
    '。三轮首次帧间隔分别为 '+s.first.join('、')+' ms，首次操作到下一次动画回调分别为 '+
    s.firstCallback.join('、')+' ms。后续 '+s.remaining+
    ' 帧中有 '+s.laterSlow+' 帧超过 25 ms，最长 '+s.laterMax+' ms。'
  ).join('\n\n')+'\n\n本机浏览器以四倍 CPU 降速采样，帧间隔包含页面调度时间。[逐帧查看](motion.html)';
}

async function checkMotionReview({ context, screenshot, report, samples, summary }) {
  const page = await (await context(840, 820, { colorScheme: 'light' })).newPage();
  await page.goto(pathToFileURL(report).href);
  const theme = page.locator('#theme');
  const paper = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await paper();
  for (const dark of [false, true]) {
    if (dark) {
      await page.setViewportSize({ width: 320, height: 820 });
      await theme.click();
      assert.notEqual(await paper(), light);
    }
    for (const scene of summary) {
      await page.getByRole('button', { name:scene.title, exact:true }).click();
      const runs = samples.filter(s=>s.name===scene.name);
      assert.equal(await page.locator('article').count(), runs.length);
      for (const [i, run] of runs.entries()) {
        const row = page.locator('article').nth(i);
        const range = row.getByRole('slider');
        assert.equal(await row.locator('i.slow').count(), run.slow);
        assert.equal(await row.locator('i.act').count(), new Set(run.actions.map(a=>a.interval)).size);
        assert.ok((await row.locator('output').innerText()).includes('回调 '+run.actions[0].callbackMs+' ms'));
        await range.press('ArrowRight');
        assert.equal(await range.inputValue(),'2');
        await range.press('Home');
        const later = run.frames.findIndex((ms,n)=>n>0 && ms>25);
        if (later>=0) {
          await row.getByRole('button').click();
          assert.equal(await range.inputValue(),String(later+1));
        }
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.evaluate(()=>{ document.activeElement.blur(); window.scrollTo(0,0); });
    await screenshot(page, dark?'motion-night':'motion-day');
  }
}

// Keep first intervals in the original percentiles. Report each one
// separately so a single long stall cannot disappear into a median of maxima.
export function summarizeMotion(samples) {
  const median=values=>[...values].sort((a,b)=>a-b)[1];
  return Object.entries({deal:'六副发牌',pick:'选牌',counter:'反烧'}).map(([name,title])=>{
    const runs=samples.filter(s=>s.name===name);
    assert.equal(runs.length,3,title+'采样轮次不足');
    for (const run of runs) {
      assert.equal(run.actions.length, {deal:1,pick:20,counter:5}[name], title+'操作次数不符');
      assert.equal(run.actions[0].interval,1,title+'首次操作未落在首个间隔');
      assert.ok(run.actions.every(a=>a.interval>=1 && a.interval<=run.frames.length &&
        Number.isFinite(a.callbackMs) && a.callbackMs>=0),title+'操作缺少后续动画回调');
    }
    const firstCallback=runs.map(s=>s.actions[0].callbackMs);
    const later=runs.flatMap(s=>s.frames.slice(1));
    const first=runs.map(s=>s.frames[0]);
    const stalls=runs.flatMap((s,run)=>s.frames.flatMap((ms,i)=>ms>25?[{run:run+1,interval:i+1,ms}]:[]));
    assert.equal(stalls.length,runs.reduce((sum,s)=>sum+s.slow,0),title+'慢帧总数不符');
    return {name,title,p95Median:median(runs.map(s=>s.p95)),layoutMedian:median(runs.map(s=>s.layouts)),
      first,firstCallback,remaining:later.length,laterMax:Math.max(...later),laterSlow:stalls.filter(x=>x.interval>1).length,stalls};
  });
}
