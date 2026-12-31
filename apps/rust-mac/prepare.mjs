import { previewIcons } from './previewArt.mjs';
// Rasterize the *existing* Pixi textures once at build time. No browser, HTML,
// server, or asset downloads are part of the installed Mac application.
import { glyphs, ornaments } from './ornaments.mjs';
import { HOME_MOTIF_RECTS, HOME_PRIMARY_RECTS, homeButtons } from './homeButtons.mjs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const out = process.argv[2] + '/';
if (!process.argv[2]) throw new Error('Run bash package.sh to prepare the Metal assets');
mkdirSync(out, { recursive: true });
await assets();

async function assets() {
  const web = '../web/';
  copyFileSync('../../LICENSE', out + 'LICENSE.txt');
  copyFileSync(web + 'node_modules/lucide-react/LICENSE', out + 'lucide-LICENSE.txt');
  for (const file of ['GUST-FONT-LICENSE.txt', 'MaShanZheng-OFL.txt']) {
    copyFileSync(web + 'public/' + file, out + file);
  }
  for (const file of previewIcons) {
    copyFileSync('art/tools/' + file, out + file);
  }
  const bytes = (path) => readFileSync(path).toString('base64');
  const scenes = ['minghu', 'taishan', 'laoshan', 'autumn', 'snow'];
  const { outputFiles } = await build({
    stdin: {
      contents: "export * from '../web/src/experimental/pixiAssets.ts'; export * from '@gouji/table/seatStyle';",
      resolveDir: process.cwd(),
    },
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
    // Supply local data on an isolated page, including the original five Pixi landscapes.
    await page.route('**/*', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<body></body>' });
      if (scenes.some((key) => path === '/' + key + '.webp')) return route.fulfill({ path: web + 'public' + path });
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
        // Separate clipped portraits from faction frames so an active seat does
        // not require a new bitmap for every combination of player and status.
        const seat = document.createElement('canvas');
        const pen = seat.getContext('2d');
        function octagon(x, y, w, h, cut) {
          pen.beginPath();
          for (const [u, v] of [[cut, 0], [w-cut, 0], [w, cut], [w, h-cut], [w-cut, h],
            [cut, h], [0, h-cut], [0, cut]]) pen.lineTo(x + u, y + v);
          pen.closePath();
        }
        // The table rotates this pointer toward the owner of the live pile.
        seat.width = seat.height = 64;
        pen.fillStyle = '#ffda8d';
        pen.beginPath();
        for (const [x,y] of [[6,8],[60,32],[6,56],[18,32]]) pen.lineTo(x,y);
        pen.closePath();
        pen.fill();
        put('owner-arrow.png', seat);
        seat.width = seat.height = 256;
        for (let n = 0; n < 18; n++) {
          const avatar = sprites.getAvatarTexture(n).source.resource;
          put('avatar' + n + '.png', avatar);
          pen.clearRect(0, 0, 256, 256);
          pen.save();
          octagon(0, 0, 256, 280, 24);
          pen.clip();
          pen.drawImage(avatar, 0, 0, 256, 256);
          pen.restore();
          put('avatar-seat-' + n + '.png', seat);
        }
        const hex = n => '#' + n.toString(16).padStart(6, '0');
        seat.width = 276;
        seat.height = 336;
        pen.scale(3, 3);
        for (const day of [true, false]) for (const role of [1, 2, 3]) {
          for (const state of ['active', 'attack', 'played', 'idle']) {
            const active = state === 'active', attack = state === 'attack';
            const style = sprites.seatStyle(day, role, active, attack || state === 'played', attack);
            pen.clearRect(0, 0, 92, 112);
            octagon(2, 2, 88, 108, 9);
            pen.fillStyle = hex(style.bgFill);
            pen.fill();
            pen.strokeStyle = hex(style.borderColor);
            pen.lineWidth = style.borderW;
            pen.stroke();
            octagon(3.5, 3.5, 85, 105, 7.5);
            pen.save();
            pen.clip();
            pen.fillStyle = hex(style.roleFill);
            pen.fillRect(3, 90, 86, 19);
            pen.fillStyle = '#d5a253aa';
            pen.fillRect(4, 89.5, 84, 1);
            pen.restore();
            pen.strokeStyle = active ? '#fff8de' : '#d5a25377';
            pen.lineWidth = 0.7;
            pen.stroke();
            put('seat-' + (day ? 'day' : 'night') + '-' + role + '-' + state + '.png', seat);
          }
        }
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
          'lead',
          'yield',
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
        tint('ember', sprites.getSoftGlowTexture(), '#ee5421');
        tint('pool', sprites.getSoftGlowTexture(), '#031818');
        tint('light-pool', sprites.getSoftGlowTexture(), '#f9f1da');
        tint('blue-mist', sprites.getMistRibbonTexture(), '#174052');
        tint('snowflake', sprites.getSoftGlowTexture(), '#ffffff');
        tint('gold-ray', sprites.getWaterStreakTexture(), '#ffcd5a');
        tint('breeze', sprites.getWaterStreakTexture(), '#68ffdc');
        tint('leaf', sprites.getPetalMoteTexture(), '#ce3812');
        tint('petal', sprites.getPetalMoteTexture(), '#ff728e');
        const canvas = document.createElement('canvas'),
          ctx = canvas.getContext('2d');
        // Bake the browser renderer's silk grading and grain once, with no
        // extra full-screen blending pass on the native device.
        for (const key of scenes) {
          const img = (await sprites.loadSceneTexture(key)).source.resource;
          put(key + '.jpg', img, true);
          // Same boat mask and waterline as the Pixi landscape (425×239 design coordinates).
          if (key === 'taishan') {
            canvas.width = 246;
            canvas.height = 96;
            ctx.save();
            ctx.scale(6, 6);
            ctx.translate(-54, -170);
            ctx.beginPath();
            for (const [x, y] of [
              [55, 178],
              [61, 178],
              [65, 171],
              [85, 171],
              [88, 176],
              [94, 176],
              [90, 186],
              [61, 186],
            ])
              ctx.lineTo(x, y);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(img, 0, 0, 425, 239);
            ctx.restore();
            put('boat.png', canvas);
          }
        }
        for (const [key, data] of Object.entries({ logo, stroke })) {
          const img = new Image();
          img.src = 'data:image/' + (key === 'stroke' ? 'svg+xml' : 'webp') + ';base64,' + data;
          await img.decode();
          canvas.width = key === 'logo' ? 1024 : 960;
          canvas.height = key === 'logo' ? 1024 : 206;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          put(key + '.png', canvas);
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
        scenes,
        logo: bytes('../../docs/images/logo.webp'),
        stroke: bytes(web + 'src/components/Lobby/opening-stroke.svg'),
      }
    );
    Object.assign(
      images,
      await page.evaluate(ornaments, {
        icons: glyphs(),
        brush: bytes(web + 'public/ma-shan-zheng.woff2'),
        // Ma Shan Zheng (OFL), Google Fonts subset for 三四户乱缠. The logo font only covers its own characters.
        stageBrush: bytes('art/ma-shan-zheng-luanchan.ttf'),
      }),
      await page.evaluate(homeButtons, {
        atlasData: bytes('art/home-motifs.png'),
        rects: HOME_MOTIF_RECTS,
        primaryAtlasData: bytes('art/home-primary.png'),
        primaryRects: HOME_PRIMARY_RECTS,
      })
    );
    for (const [name, data] of Object.entries(images)) writeFileSync(out + name, Buffer.from(data, 'base64'));
    const audio = web + 'src/assets/audio/';
    for (const key of ['lake', 'table']) copyFileSync(audio + key + '.mp3', out + key + '.mp3');
    // TurnMixer reads mono PCM clips at the same sample rate.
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
    for (const name of ['deal', 'single', 'group', 'stack', 'burn', 'duel', 'win', 'parry', 'imprint', 'finish'])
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
