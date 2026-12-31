// Play the same hand in the built Pixi page and the actual packaged Metal binary.
// Only the Metal replay runs offscreen. No server, real saves or web test store needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { fixtureSave } from '../../rust-mac/tests/fixture.ts';

process.chdir(fileURLToPath(new URL('../../rust-mac/', import.meta.url)));
const app = process.argv.includes('--preview')
  ? 'dist/齐鲁够级 · 棋逢对手.app/Contents'
  : 'dist/齐鲁够级 Metal.app/Contents';
const snapshots = process.argv.includes('--snapshots');
const js = readFileSync(app + '/Resources/assets/game.js', 'utf8');
const server = await preview({
  root: '../web', configFile: false, preview: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.QA_CHROME,
    channel: existsSync(chromium.executablePath()) ? undefined : 'chrome',
  });
  for (const six of [false, true]) {
    const dir = mkdtempSync('build/parity-');
    const save = JSON.stringify({ ...JSON.parse(fixtureSave(six)), muted: true });
    const start = JSON.parse(save).match.state.seats[0].hand;
    const count = six ? 48 : 32;
    const page = await browser.newPage({ viewport: { width: 1100, height: 650 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(server.resolvedUrls.local[0] + 'experimental.html?table&nodeal=1&decks=' + (six ? 6 : 4));
    await page.waitForFunction(n => window.__expTable?.ready && window.__expTable.handCount === n, count);
    const points = await page.evaluate(() => window.__expTable.visibleCardPoints());
    assert.equal(await page.locator('.exp-tools button').count(), 2);
    if (snapshots) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: dir + '/web-table.png' });
    }
    const ids = cards => cards.map(c => c.id).sort((a,b) => a-b);
    assert.deepEqual(ids(points), ids(start));
    const p = six ? points.find(c => c.rank !== '4' && c.rank !== '3') : points.find(c => c.rank === 'Q');
    await page.mouse.click(p.x,p.y);
    if (snapshots) {
      await page.waitForTimeout(280);
      await page.screenshot({ path: dir + '/web-picked.png' });
    }
    await page.getByRole('button', { name:'出牌', exact:true }).last().click();
    await page.waitForFunction(n => window.__expTable.handCount < n, count);
    if (snapshots) {
      await page.waitForTimeout(450);
      await page.screenshot({ path: dir + '/web-played.png' });
    }
    const remaining = await page.evaluate(() => window.__expTable.visibleCardPoints());
    assert.deepEqual(errors, []);
    assert.equal(count-remaining.length, six ? 1 : 3);
    await page.close();

    // Look up the lobby button from the bundled display list. On the table, use
    // the browser's exact click coordinates, without finding a new hit target.
    const game = runInNewContext(js+';Qilu');
    const lobby = JSON.parse(game.dispatch(JSON.stringify(['load',1100,650,0,0,save,[0,0,0,0],1000,1,false])));
    const op = lobby.ops.find(o => o[5] === 'resume.png');
    const [x,y] = [(op[1]+op[3]/2)*lobby.scale,(op[2]+op[4]/2)*lobby.scale];
    const events = [
      ['load',0,0,1000],['down',x,y,1500],['up',x,y,1510],['frame',0,0,3100],
      ['down',p.x,p.y,3200],['up',p.x,p.y,3220],['frame',0,0,3500],['key:enter',0,0,3700],
      ['frame',0,0,3790],['frame',0,0,4150],
    ].map(e => {
      const capture = {3100:'table',3500:'picked',3790:'flight',4150:'played'}[e[3]];
      return JSON.stringify([...e,'parity', snapshots && capture ? capture : null]);
    });
    writeFileSync(dir+'/events.jsonl', events.join('\n')+'\n');
    writeFileSync(dir+'/rust.json',save);
    execFileSync(app+'/MacOS/qilu-metal',['--bench',dir],{timeout:20000});
    const result = JSON.parse(readFileSync(dir+'/rust.json','utf8')).match.state;
    assert.deepEqual(ids(result.seats[0].hand),ids(remaining));
    if (snapshots) console.log('Screenshots', dir);
    console.log('PASS', count, '→', remaining.length,'played IDs',ids(start).filter(id=>!ids(remaining).includes(id)));
  }
} finally {
  await browser?.close();
  await server.close();
}
