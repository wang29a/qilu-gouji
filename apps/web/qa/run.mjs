import { spawn, spawnSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { arenaRun, journeyCoach, layouts, multiplayer, publicLobby, review } from './flows.mjs';
import { panels, returnOrder } from './panels.mjs';
import { motion } from './motion.mjs';
import { menus } from './menus.mjs';
import { soloHold } from './soloHold.mjs';
import { experimental } from './experimental.mjs';

const web = fileURLToPath(new URL('../', import.meta.url));
const root = resolve(web, '../..');
const host = '127.0.0.1';
const temp = mkdtempSync(join(tmpdir(), 'gouji-qa-'));
const dir = join(root, 'artifacts/acceptance', new Date().toISOString().replaceAll(':', '-'));
mkdirSync(dir, { recursive: true });
console.log('验收目录', dir);
const results = [];
const errors = [];
const save = (name, data) => writeFileSync(join(dir, name + '.json'), JSON.stringify(data, null, 2));
const screenshot = (page, name) => page.screenshot({ path: join(dir, name + '.png'), timeout: 5000 });
const children = [];
let browser;
const executablePath = process.env.QA_CHROME;
const launchOptions = executablePath ? {executablePath} :
  {channel: existsSync(chromium.executablePath()) ? undefined : 'chrome'};

function report() {
  const status = results.some(r => r.error) ? 'FAIL' : finished ? 'PASS' : 'RUNNING';
  save('result', { status, browser: browser?.version(), results, errors });
  writeFileSync(join(dir, 'report.md'), [
    '# 齐鲁够级自动验收 · ' + status, '',
    ...results.map(r => '## ' + r.name + ' · ' + (r.error ? 'FAIL' : 'PASS') + '\n\n' + (r.error || r.detail) + '\n'),
    '浏览器检查使用本机 Chrome 或 Chromium。布局与帧间隔来自固定牌例，单人对局在临时副本中固定种子 1 并加速 AI。双人流程使用原版服务。实体手机、主观听感和玩家理解程度仍需人工确认。'
  ].join('\n'));
}
let finished = false;
async function check(name, fn) {
  console.log('检查', name);
  try {
    const detail = await fn();
    results.push({ name, detail });
    console.log('PASS', name, detail);
    return true;
  } catch (e) {
    results.push({ name, error: e.stack ?? String(e) });
    console.error('FAIL', name, e.message);
    process.exitCode = 1;
    return false;
  } finally { report(); }
}

function command(log, cmd, ...args) {
  const fd = openSync(join(dir, log + '.log'), 'w');
  try {
    const r = spawnSync(cmd, args, { cwd: root, stdio: ['ignore', fd, fd], timeout: 240000 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw Error('请查看 ' + log + '.log');
    return log + '.log';
  } finally { closeSync(fd); }
}

async function freePort() {
  const socket = createServer();
  await new Promise((ok, fail) => socket.once('error', fail).listen(0, host, ok));
  const { port } = socket.address();
  await new Promise(ok => socket.close(ok));
  return port;
}

// Keep the live server, its SQLite files and the normal dist directory out of the browser fixtures.
async function serve(solo, tag = solo ? 'solo' : 'multi') {
  const cwd = join(temp, tag);
  mkdirSync(join(cwd, 'data'), { recursive: true });
  let source = join(root, 'apps/server');
  if (solo) {
    cpSync(join(source, 'src'), join(cwd, 'src'), { recursive: true });
    cpSync(join(source, 'package.json'), join(cwd, 'package.json'));
    symlinkSync(join(source, 'node_modules'), join(cwd, 'node_modules'), 'dir');
    source = cwd;
    const room = join(cwd, 'src/room/GameRoom.ts');
    // Two fixed days for reproducible daily losses and a fifth-bout prize.
    // Only the temporary server sees these dates.
    if (tag === 'arenaRun') {
      const manager=join(cwd,'src/room/RoomManager.ts');
      writeFileSync(manager,readFileSync(manager,'utf8').replace('const day=arenaDay();',
        "const day=mode==='daily'?'2026-12-04':'2026-12-01';"));
      const entry=join(cwd,'src/index.ts');
      writeFileSync(entry,readFileSync(entry,'utf8').replace('const day = arenaDay();',"const day = '2026-12-04';"));
    }
    const code = readFileSync(room, 'utf8');
    const timer = /this\.botTimer = setTimeout\([\s\S]*?\}, delay\);/g;
    if (code.match(timer)?.length !== 1) throw Error('AI 计时器已变化，请核对临时副本的加速范围');
    // Seed 1 has a non-trustee decision in the key trick for the default quick game.
    const seed = 'const seed = Math.floor(Math.random() * 1_000_000_000);';
    if (!code.includes(seed)) throw Error('请核对单人牌例的发牌种子');
    // The hand alone no longer determines the replay. Keep the original
    // roster in this isolated fixture so the decision under test is stable.
    const lineup = 'Math.random, empty[0]?.seat';
    if (!code.includes(lineup)) throw Error('请核对单人牌例的牌友顺序');
    writeFileSync(room, code.replace(seed, 'const seed = 1;')
      .replace(lineup, '() => 0, empty[0]?.seat')
      .replace('FORCED_PASS_HOLD_MS / this.speed',tag==='arenaRun'?'6 / this.speed':'FORCED_PASS_HOLD_MS / this.speed')
      .replace(timer, s => s.replace('}, delay);', tag==='arenaRun'? '}, 6);':'}, 25);')));
  }
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), join(source, 'src/index.ts')], {
    cwd, env: { ...process.env, HOST: host, PORT: String(port) }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  children.push(child);
  child.stderr.on('data', chunk => process.stderr.write(chunk));
  const api = 'http://' + host + ':' + port;
  for (let i = 0; ; i++) {
    if (child.exitCode !== null || i >= 100) throw Error('本地验收服务器无法启动');
    if (await fetch(api + '/health').then(r => r.ok, () => false)) break;
    await sleep(100);
  }
  const proxy = { '/api': { target: api }, '/ws': { target: api.replace('http:', 'ws:'), ws: true } };
  const server = await preview({ root: web, build: { outDir: join(temp, 'web') },
    preview: { host, port: await freePort(), strictPort: true, proxy } });
  return { server, child, url: server.resolvedUrls.local[0] };
}

async function session(fn, url) {
  const contexts = [];
  const temporaryBrowsers = [];
  const freezing = new Set();
  const localErrors = [];
  function record(message) {
    localErrors.push(message);
    errors.push({ test: fn.name, message });
  }
  async function context(width, height, options = {}) {
    let ctx;
    if (fn === soloHold) {
      // Playwright's standard contexts force every tab to stay visible.
      // Attach only to our fresh profile, with browser focus left untouched.
      const port = await freePort();
      const child = await chromium.launch({
        ...launchOptions, channel: executablePath ? undefined : launchOptions.channel ?? 'chromium',
        args:['--remote-debugging-port='+port],
      });
      temporaryBrowsers.push(child);
      const client = await chromium.connectOverCDP('http://'+host+':'+port,{noDefaults:true});
      temporaryBrowsers.push(client);
      ctx = client.contexts()[0];
    } else {
      ctx = await browser.newContext({ viewport: { width, height }, ...options });
    }
    contexts.push(ctx);
    ctx.setDefaultTimeout(9000);
    ctx.on('page', p => {
      p.on('pageerror', e => record(e.message));
      p.on('console', m => {
        if (m.type() !== 'error') return;
        // Chrome may evict precisely this socket when deliberately frozen.
        // The scenario requires a fresh authenticated snapshot before continuing.
        if (freezing.has(p) && m.text() === "WebSocket connection to '"+url.replace('http:', 'ws:')+
            "ws' failed: Page entered Back-Forward Cache.") return;
        record(m.text());
      });
    });
    return ctx;
  }
  try {
    const detail = await fn({ context, url, screenshot, save, dir, freezing });
    if (localErrors.length) throw Error(localErrors.join('\n'));
    return detail;
  } catch (e) {
    await Promise.allSettled(contexts.flatMap(c => c.pages()).map((p, i) => screenshot(p, fn.name + '-error-' + i)));
    throw e;
  } finally {
    if (!temporaryBrowsers.length) await Promise.allSettled(contexts.map(c => c.close()));
    for (const instance of temporaryBrowsers.reverse()) await instance.close();
  }
}

async function game(fn) {
  if (fn === motion || fn === layouts || fn === panels || fn === returnOrder) {
    const server = await preview({ root: web, build: { outDir: join(temp, 'web') },
      preview: { host, port: await freePort(), strictPort: true } });
    try { return await session(fn, server.resolvedUrls.local[0]); }
    finally { await server.close(); }
  }
  const { server, child, url } = await serve([arenaRun, journeyCoach, review, experimental, soloHold].includes(fn), fn.name);
  try { return await session(fn, url); }
  finally { child.kill(); await server.close(); }
}

async function main() {
  const focused = [
    ['--motion-only', '动画采样', motion],
    ['--menus-only', '暂停与四页设置明暗', menus],
    ['--hold-only', '单人回看、切后台与恢复选牌', soloHold],
    ['--review-only', '单人战报、重打、复盘及下一局', review],
    ['--panels-only', '窗口明暗与关键一手', panels],
    ['--keys-only', '关键手列表直接重打', args=>panels(args,'keys')],
    ['--ranks-only', '联邦名次、开点和弃点定位', args=>panels(args,'ranks')],
    ['--tributes-only', '两版牌桌手动调换还贡顺序', returnOrder],
    ['--layouts-only', '双主题布局及特殊牌例', layouts],
    ['--arena-only', '守擂和每日同牌', arenaRun],
    ['--journey-only', '江湖与教练', journeyCoach],
  ].filter(([flag]) => process.argv.includes(flag));
  if (!focused.length) {
    await check('类型', () => command('typecheck', 'pnpm', '-r', 'typecheck'));
    await check('单元与组件测试', () => command('tests', 'pnpm', 'test'));
    await check('正式构建', () => command('build', 'pnpm', '--filter', '@gouji/web', 'build'));
    await check('变更格式', () => command('diff', 'git', 'diff', '--check', 'HEAD'));
  }
  process.chdir(web);
  // Only the isolated QA build exposes the store to the browser checks.
  await build({ root: web, logLevel: 'error', plugins: [{
    name: 'qa-preview', enforce: 'pre',
    transform(code, id) {
      if (id.endsWith('/store/useGameStore.ts')) return code + '\nwindow.qaStore = useGameStore;';
    },
  }], build: { outDir: join(temp, 'web'), rollupOptions: { input: ['index.html', 'large.html', 'experimental.html'] } } });
  browser = await chromium.launch(launchOptions);
  if (focused.length) {
    for (const [, title, test] of focused) await check(title, () => game(test));
    return;
  }
  await Promise.all([
    check('守擂和每日同牌', () => game(arenaRun)),
    check('江湖与教练', () => game(journeyCoach)),
    check('三会话公开桌选座、腾座和准备', () => game(publicLobby)),
    check('双会话换座、掉线、重连、超时释放及开局', () => game(multiplayer)),
    check('双主题布局及特殊牌例', () => game(layouts)),
    check('单人战报、重打、复盘及下一局', () => game(review)),
  ]);
  await check('窗口明暗与关键一手', () => game(panels));
  await check('两版牌桌手动调换还贡顺序', () => game(returnOrder));
  await check('暂停与四页设置明暗', () => game(menus));
  await check('单人回看、切后台与恢复选牌', () => game(soloHold));
  await check('动画采样', () => game(motion));
  await check('PixiJS 实验牌桌交互、同场景对照采样及录屏', () => game(experimental));
}

process.on('exit', () => { for (const child of children) child.kill(); });
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => process.exit(130));
try {
  await main().catch(e => check('验收环境', () => { throw e; }));
  finished = true;
  report();
} finally {
  await browser?.close();
  rmSync(temp, { recursive: true, force: true });
}
console.log(join(dir, 'report.md'));
