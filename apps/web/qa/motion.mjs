import assert from 'node:assert/strict';

// Runs are sequential to avoid measuring contention from other browser scenarios.
export async function motion({ context, url, save }) {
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
    const frames = await p.evaluate(async kind => {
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
          store.setState({ dealMatchId: store.getState().tableView.matchId });
          await wait(180);
          if (!document.querySelector('.hand-rack.dealing') || document.querySelectorAll('.hand-rack [data-card]').length !== 48)
            throw Error('未触发六副发牌');
          await wait(1620);
        } else if (kind === 'pick') {
          for (let i = 0; i < 20; i++) {
            const state = store.getState();
            const id = state.tableView.myHand[i % 10].id;
            state.toggleCardSelection(id);
            if (state.selectedCardIds.includes(id) === store.getState().selectedCardIds.includes(id)) throw Error('选牌未生效');
            await wait(85);
          }
        } else {
          // The six-frame counter example has five transitions, not eight.
          for (let step = 2; step <= 6; step++) {
            document.querySelector('[aria-label="下一步"]').click();
            await wait(620);
            if (location.hash !== '#' + step) throw Error('未到达反烧第 ' + step + ' 帧');
          }
        }
      } finally { running = false; await recording; }
      return gaps;
    }, name);
    const after = await metrics();
    assert.ok(frames.length >= 10, '有效帧不足');
    const sorted = [...frames].sort((a, b) => a - b);
    samples.push({ name, frames, p95: sorted[Math.ceil(sorted.length * .95) - 1], max: sorted.at(-1),
      slow: frames.filter(n => n > 25).length, layouts: after.LayoutCount - before.LayoutCount });
    save('frames', samples);
  }
  for (let run = 0; run < 3; run++) {
    await load('table&decks=6');
    await phase('deal');
    await phase('pick');
    await load('story=counter');
    await phase('counter');
  }
  const median = (name, key) => samples.filter(s => s.name === name).map(s => s[key]).sort((a,b) => a-b)[1];
  return ['deal','pick','counter'].map(name =>
    name + ' 三轮中位数 P95 ' + median(name, 'p95') + ' ms，最长 ' + median(name, 'max') +
    ' ms，超过 25 ms 的帧数 ' + median(name, 'slow') + '，布局 ' + median(name, 'layouts') + ' 次'
  ).join('\n\n') + '\n\n采样完成，流畅度需要比较同机数据。';
}
