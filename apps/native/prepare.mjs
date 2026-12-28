// Rasterize the *existing* Pixi textures once at build time. No browser, HTML,
// server, or asset downloads are part of the four installed applications.
import { glyphs, ornaments } from './ornaments.mjs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const out = 'build/assets/';
mkdirSync(out, { recursive: true });
if (!process.argv.includes('--engine')) await assets();
if (!process.argv.includes('--art')) {
  await build({
    entryPoints: ['src/index.ts'],
    bundle: true,
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2019',
    format: 'iife',
    globalName: 'Qilu',
    minify: true,
    outfile: out + 'game.js',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
}

async function assets() {
  const web = '../web/';
  copyFileSync('../../LICENSE', out + 'LICENSE.txt');
  copyFileSync(web + 'node_modules/lucide-react/LICENSE', out + 'lucide-LICENSE.txt');
  for (const file of ['GUST-FONT-LICENSE.txt', 'MaShanZheng-OFL.txt']) {
    copyFileSync(web + 'public/' + file, out + file);
  }
  const bytes = (path) => readFileSync(path).toString('base64');
  const scenes = ['minghu', 'taishan', 'laoshan', 'autumn', 'snow'];
  const { outputFiles } = await build({
    entryPoints: [web + 'src/experimental/pixiAssets.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'sprites',
    loader: { '.webp': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl' },
  });
  const executablePath = process.env.QA_CHROME;
  const browser = await chromium.launch(
    executablePath ? { executablePath } : existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' }
  );
  try {
    const page = await browser.newPage();
    // Supply local data on an isolated page, including the sole scene requested by Pixi.
    await page.route('**/*', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<body></body>' });
      if (path === '/minghu.webp') return route.fulfill({ path: web + 'public/minghu.webp' });
      return route.abort();
    });
    await page.goto('http://assets.invalid/');
    await page.addScriptTag({ content: outputFiles[0].text });
    const images = await page.evaluate(
      async ({ latin, brush, scenes, logo, stroke }) => {
        for (const [family, data, weight] of [
          ['Latin Modern Roman', latin, '700'],
          ['Ma Shan Zheng', brush, '400'],
        ]) {
          document.fonts.add(
            await new FontFace(family, 'url(data:font/otf;base64,' + data + ')', { weight }).load()
          );
        }
        await sprites.ensurePixiAssets('minghu');
        const images = {};
        function put(key, canvas, jpeg = false) {
          images[key] = canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.96).split(',')[1];
        }
        for (const rank of ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2', 'SJ', 'BJ']) {
          for (const suit of rank.endsWith('J') && rank.length === 2 ? [null] : ['S', 'H', 'C', 'D']) {
            put('card' + rank + (suit || '') + '.png', sprites.getCardTexture(rank, suit).source.resource);
          }
        }
        for (let n = 0; n < 18; n++) put('avatar' + n + '.png', sprites.getAvatarTexture(n).source.resource);
        put('back.png', sprites.getCardBackTexture().source.resource);
        put('brush.png', sprites.getBurnSweepTexture().source.resource);
        put('mist.png', sprites.getMistRibbonTexture().source.resource);
        put('ripple.png', sprites.getWaterStreakTexture().source.resource);
        for (const mark of [
          'head',
          'burn',
          'broken',
          'fail',
          'start',
          'counter',
          'trap',
          'trapped',
          'point',
          'giveUp',
          'wind',
        ])
          put('stamp-' + mark + '.png', sprites.getInkStampTexture(mark).tex.source.resource);
        function tint(name, tex, color) {
          const src = tex.source.resource,
            art = document.createElement('canvas');
          art.width = src.width;
          art.height = src.height;
          const g = art.getContext('2d');
          g.drawImage(src, 0, 0);
          g.globalCompositeOperation = 'source-in';
          g.fillStyle = color;
          g.fillRect(0, 0, art.width, art.height);
          put(name + '.png', art);
        }
        tint('glow', sprites.getSoftGlowTexture(), '#ffdd7a');
        tint('snowflake', sprites.getSoftGlowTexture(), '#ffffff');
        tint('gold-ray', sprites.getWaterStreakTexture(), '#ffcd5a');
        tint('breeze', sprites.getWaterStreakTexture(), '#68ffdc');
        tint('leaf', sprites.getPetalMoteTexture(), '#ce3812');
        tint('petal', sprites.getPetalMoteTexture(), '#ff728e');
        const canvas = document.createElement('canvas'),
          ctx = canvas.getContext('2d');
        for (const [key, data] of Object.entries({ ...scenes, logo, stroke })) {
          const img = new Image();
          img.src = 'data:image/' + (key === 'stroke' ? 'svg+xml' : 'webp') + ';base64,' + data;
          await img.decode();
          canvas.width = key === 'logo' ? 1024 : key === 'stroke' ? 960 : img.width;
          canvas.height = key === 'logo' ? 1024 : key === 'stroke' ? 206 : img.height;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          if (key in scenes) put(key + '.jpg', canvas, true);
          else put(key + '.png', canvas);
          if (key === 'logo') {
            for (const size of [256, 180, 120]) {
              canvas.width = canvas.height = size;
              ctx.drawImage(img, 0, 0, size, size);
              put('icon' + size + '.png', canvas);
            }
          }
        }
        for (const [key, color] of [
          ['day', '#103934'],
          ['night', '#fff0cb'],
        ]) {
          canvas.width = 1120;
          canvas.height = 320;
          ctx.font = '264px "Ma Shan Zheng",serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = color;
          ctx.fillText('齐鲁够级', 560, 165);
          put(key + '.png', canvas);
        }
        return images;
      },
      {
        latin: bytes(web + 'src/assets/lmroman10-bold.otf'),
        brush: bytes(web + 'public/ma-shan-zheng.woff2'),
        scenes: Object.fromEntries(scenes.map((key) => [key, bytes(web + 'public/' + key + '.webp')])),
        logo: bytes('../../docs/images/logo.webp'),
        stroke: bytes(web + 'src/components/Lobby/opening-stroke.svg'),
      }
    );
    Object.assign(
      images,
      await page.evaluate(ornaments, { icons: glyphs(), brush: bytes(web + 'public/ma-shan-zheng.woff2') })
    );
    for (const [name, data] of Object.entries(images)) writeFileSync(out + name, Buffer.from(data, 'base64'));
    const ico = Buffer.from('00000100010000000000010020000000000016000000', 'hex');
    const logo = readFileSync(out + 'icon256.png');
    ico.writeUInt32LE(logo.length, 14);
    writeFileSync('build/Qilu.ico', Buffer.concat([ico, logo]));
    const audio = web + 'src/assets/audio/';
    for (const key of ['lake', 'table']) copyFileSync(audio + key + '.mp3', out + key + '.mp3');
    // Each exact recorded phrase is playable by all four native sound APIs.
    const rate = 24000;
    const decode = async (name) =>
      Buffer.from(
        await page.evaluate(
          async ({ mp3, rate }) => {
            const ctx = new OfflineAudioContext(1, 1, rate);
            const track = await ctx.decodeAudioData(Uint8Array.from(atob(mp3), (c) => c.charCodeAt(0)).buffer);
            const pcm = Int16Array.from(track.getChannelData(0), (x) =>
              Math.max(-32768, Math.min(32767, Math.round(x * 32767)))
            );
            const bytes = new Uint8Array(pcm.buffer);
            const blocks = [];
            for (let i = 0; i < bytes.length; i += 16384)
              blocks.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
            return btoa(blocks.join(''));
          },
          { mp3: bytes(audio + name), rate }
        ),
        'base64'
      );
    // A single PCM format lets every host schedule syllables and card contact
    // in one buffer. No new voice, playback-rate changes or MP3 encoder tails.
    function putWav(key, data) {
      if (!data.length) throw Error('empty audio cue: ' + key);
      const header = Buffer.from(
        '524946460000000057415645666d742010000000010001000000000000000000020010006461746100000000',
        'hex'
      );
      header.writeUInt32LE(36 + data.length, 4);
      header.writeUInt32LE(rate, 24);
      header.writeUInt32LE(2 * rate, 28);
      header.writeUInt32LE(data.length, 40);
      writeFileSync(out + key + '.wav', Buffer.concat([header, data]));
    }
    for (const name of ['deal', 'single', 'group', 'stack', 'burn', 'duel', 'win'])
      putWav(name, await decode(name + '.wav'));
    for (const [name, prefix] of [
      ['calls', 'call'],
      ['voices', 'voice'],
      ['pass', 'pass'],
    ]) {
      const samples = await decode(name + '.mp3');
      const times = JSON.parse(readFileSync(audio + name + '.json', 'utf8'));
      const entries = name === 'pass' ? Object.values(times).flat() : Object.values(times);
      entries.forEach(([at, duration], i) =>
        putWav(
          prefix + i,
          samples.subarray(2 * Math.round(at * rate), 2 * (Math.round(at * rate) + Math.round(duration * rate)))
        )
      );
      console.log(name, entries.length);
    }
    console.log('导出原版牌面、头像、场景和语音', Object.keys(images).length);
  } finally {
    await browser.close();
  }
}
