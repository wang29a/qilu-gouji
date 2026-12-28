// Pixi render invocations observed at rAF boundaries, not GPU completion.
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
process.chdir(fileURLToPath(new URL('../../rust-mac/', import.meta.url)));
const server = await preview({ root: '../web', configFile: false, preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.QA_CHROME,
    channel: existsSync(chromium.executablePath()) ? undefined : 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1100, height: 650 }, deviceScaleFactor: 2 });
  await page.goto(server.resolvedUrls.local[0] + 'experimental.html?table&nodeal=1&decks=6');
  await page.waitForFunction(() => window.__expTable?.ready && window.__expTable.handCount === 48);
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector('.exp-canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const runs = [];
    for (let i = 0; i <= 10; i++) {
      const table = window.__expTable;
      const start = performance.now();
      const n = table.renderCount;
      table.triggerDeal();
      if (!table.dealing) throw Error('deal not active');
      const stamps = [];
      let previous = n;
      for (;;) {
        await new Promise(requestAnimationFrame);
        const dt = performance.now() - start;
        if (dt >= 1000) break;
        if (table.renderCount !== previous) stamps.push(dt);
        previous = table.renderCount;
      }
      if (i) runs.push({ renders: previous - n, stamps });
      await new Promise(resolve => setTimeout(resolve, 520));
    }
    return { renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
      pixels: [canvas.width, canvas.height], runs };
  });
  result.browser = browser.version();
  const file = process.argv[2] ?? 'build/web-live.json';
  writeFileSync(file, JSON.stringify(result, null, 2));
  console.log(file, result.renderer, result.pixels, result.runs.map(r => r.renders));
} finally {
  await browser?.close();
  await server.close();
}
