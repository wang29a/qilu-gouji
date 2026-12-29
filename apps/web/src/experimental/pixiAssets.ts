/// <reference types="vite/client" />

import { RANK_DISPLAY, type Rank, type Suit } from '@gouji/shared';
import { Texture } from 'pixi.js';
import { calligraphyGlyphs } from '../components/Table/calligraphy.js';
import { inkWords, type Ink } from '@gouji/table/ink';

import playersUrl from '../assets/players.webp?url';
import playersScenesUrl from '../assets/players-scenes.webp?url';
import deckUrl from '../assets/qilu-deck.webp?url';
import courtTaishanUrl from '../assets/qilu-court-taishan.webp?url';
import courtMudanUrl from '../assets/qilu-court-mudan.webp?url';
import courtUrl from '../assets/qilu-court.webp?url';
import courtZhiyuanUrl from '../assets/qilu-court-zhiyuan.webp?url';
import tideUrl from '../assets/qilu-tide.svg?url';
import sealUrl from '../assets/qilu-seal.png?url';

export type SceneId = 'minghu' | 'taishan' | 'laoshan' | 'autumn' | 'snow';

interface LoadedSheets {
  players: HTMLImageElement;
  playersScenes: HTMLImageElement;
  deck: HTMLImageElement;
  courts: Record<Suit, HTMLImageElement>;
  tide: HTMLImageElement;
  seal: HTMLImageElement;
}

const sceneTextures = new Map<SceneId, Texture>();
const scenePromises = new Map<SceneId, Promise<Texture>>();
const avatarTextures = new Map<number, Texture>();
const cardTextures = new Map<string, Texture>();
let cardBackTexture: Texture | null = null;
let softGlowTexture: Texture | null = null;
let mistRibbonTexture: Texture | null = null;
let waterStreakTexture: Texture | null = null;
let petalMoteTexture: Texture | null = null;
let burnSweepTexture: Texture | null = null;
let edgeVignetteTexture: Texture | null = null;
const inkStampTextures = new Map<string, { tex: Texture; w: number; h: number }>();
let sheetsPromise: Promise<LoadedSheets> | null = null;
let loadedSheets: LoadedSheets | null = null;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        void img.decode().then(() => resolve(img), () => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => reject(new Error(`资源加载失败: ${url}`));
    img.src = url;
  });
}

function chamferedOctagonPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
) {
  const c = Math.max(0, Math.min(cut, w * 0.45, h * 0.45));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

/**
 * Song-dynasty silk & Xuan-paper atmospheric value compression + laid-line grain.
 * Baked once per scene into an offscreen canvas so runtime uses 0 extra shaders or draw calls,
 * compressing blown-out background highlights so foreground #FFF9E9 cards & cinnabar seals pop.
 */
function bakeGradedScene(img: HTMLImageElement, scene: SceneId): Texture {
  const w = img.naturalWidth || img.width || 1920;
  const h = img.naturalHeight || img.height || 1080;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.drawImage(img, 0, 0, w, h);

  const isNight = scene === 'taishan';
  if (isNight) {
    // Unify shadows into deep pine-ink celadon so cards and gold/cinnabar accents lead
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.14, w * 0.5, h * 0.5, w * 0.68);
    grad.addColorStop(0, 'rgba(6, 26, 28, 0.16)');
    grad.addColorStop(0.65, 'rgba(6, 24, 26, 0.20)');
    grad.addColorStop(1, 'rgba(4, 18, 20, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else {
    // 1. Aged-silk multiply glaze compresses #FFFFFF glare into warm silk (~L<=232)
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle =
      scene === 'autumn'
        ? 'rgba(246, 234, 212, 0.94)'
        : scene === 'snow'
          ? 'rgba(238, 244, 246, 0.95)'
          : 'rgba(244, 236, 218, 0.94)';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 2. Soft aerial-perspective center mist veil reduces busy mid-ground contrast behind the arena
    const veilColor = scene === 'snow' ? '236, 244, 246' : '236, 228, 208';
    const veil = ctx.createRadialGradient(w * 0.5, h * 0.52, w * 0.08, w * 0.5, h * 0.52, w * 0.62);
    veil.addColorStop(0, `rgba(${veilColor}, 0.17)`);
    veil.addColorStop(0.6, `rgba(${veilColor}, 0.09)`);
    veil.addColorStop(1, `rgba(${veilColor}, 0.03)`);
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);
  }

  // 3. Subtle Xuan-paper horizontal laid-lines (帘纹) & organic mulberry fiber hairs
  ctx.save();
  ctx.fillStyle = isNight ? 'rgba(224, 238, 232, 0.018)' : 'rgba(104, 82, 48, 0.022)';
  for (let y = 3; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1);
  }
  ctx.strokeStyle = isNight ? 'rgba(238, 224, 186, 0.026)' : 'rgba(130, 102, 62, 0.035)';
  ctx.lineWidth = 1;
  let seed = 146090;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  ctx.beginPath();
  for (let i = 0; i < 160; i++) {
    const fx = rand() * w;
    const fy = rand() * h;
    const len = 10 + rand() * 24;
    const ang = (rand() - 0.5) * 0.42;
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
  }
  ctx.stroke();
  ctx.restore();

  return Texture.from(c);
}

export async function loadSceneTexture(scene: SceneId): Promise<Texture> {
  const existing = sceneTextures.get(scene);
  if (existing) return existing;
  const pending = scenePromises.get(scene);
  if (pending) return pending;
  const task = loadImage(`/${scene}.webp`).then(img => {
    const tex = bakeGradedScene(img, scene);
    sceneTextures.set(scene, tex);
    return tex;
  }).finally(() => scenePromises.delete(scene));
  scenePromises.set(scene, task);
  return task;
}

export async function ensurePixiAssets(initialScene: SceneId): Promise<void> {
  const fontsTask = typeof document !== 'undefined' && document.fonts?.load
    ? Promise.allSettled([
        document.fonts.load('700 24px "Latin Modern Roman"'),
        document.fonts.load('400 28px "Ma Shan Zheng"'),
      ])
    : Promise.resolve();

  if (!sheetsPromise) {
    sheetsPromise = Promise.all([
      loadImage(playersUrl),
      loadImage(playersScenesUrl),
      loadImage(deckUrl),
      loadImage(courtTaishanUrl),
      loadImage(courtMudanUrl),
      loadImage(courtUrl),
      loadImage(courtZhiyuanUrl),
      loadImage(tideUrl),
      loadImage(sealUrl),
    ]).then(([players, playersScenes, deck, S, H, C, D, tide, seal]) => {
      const sheets: LoadedSheets = {
        players,
        playersScenes,
        deck,
        courts: { S, H, C, D },
        tide,
        seal,
      };
      loadedSheets = sheets;

      // Pre-bake 18 original 256x256 Song chamfered-octagon brocade avatars (0 runtime stencil masks).
      const bakeAvatar = (sheet: HTMLImageElement, col: number, row: number): Texture => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const g = c.getContext('2d')!;
        g.save();
        chamferedOctagonPath(g, 2, 2, 252, 252, 26);
        g.clip();
        g.drawImage(sheet, col * 256, row * 256, 256, 256, 0, 0, 256, 256);
        // Gentle inner silk vignette harmonizes portraits into the scroll palette
        const vig = g.createRadialGradient(128, 120, 76, 128, 128, 152);
        vig.addColorStop(0, 'rgba(11, 34, 34, 0)');
        vig.addColorStop(1, 'rgba(11, 34, 34, 0.18)');
        g.fillStyle = vig;
        g.fillRect(0, 0, 256, 256);
        g.restore();

        // Double bronze-gold brocade hairline mount
        chamferedOctagonPath(g, 2, 2, 252, 252, 26);
        g.strokeStyle = 'rgba(213, 162, 83, 0.72)';
        g.lineWidth = 2.5;
        g.stroke();

        chamferedOctagonPath(g, 6, 6, 244, 244, 23);
        g.strokeStyle = 'rgba(255, 244, 214, 0.34)';
        g.lineWidth = 1;
        g.stroke();

        return Texture.from(c);
      };
      for (let i = 0; i < 6; i++) {
        avatarTextures.set(i, bakeAvatar(players, i % 3, Math.floor(i / 3)));
      }
      for (let i = 6; i < 18; i++) {
        const idx = i - 6;
        avatarTextures.set(i, bakeAvatar(playersScenes, idx % 3, Math.floor(idx / 3)));
      }

      return sheets;
    });
  }

  await Promise.all([fontsTask, sheetsPromise, loadSceneTexture(initialScene)]);
  getSoftGlowTexture();
  getMistRibbonTexture();
  getWaterStreakTexture();
  getPetalMoteTexture();
  getBurnSweepTexture();
  getEdgeVignetteTexture();
  // Pre-warm all 54 card face textures + card back once so live plays and counter-burns never stall on canvas rasterization.
  const allRanks: Rank[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
  const allSuits: Suit[] = ['S', 'H', 'C', 'D'];
  for (const r of allRanks) {
    for (const s of allSuits) {
      getCardTexture(r, s);
    }
  }
  getCardTexture('SJ', null);
  getCardTexture('BJ', null);
  getCardBackTexture();
}

/**
 * 256×256 Gaussian radial glow texture tapering smoothly to strict alpha=0 at r=1
 * so lunar halos, lantern blooms, and tabletop spotlights never show circular hard edges.
 */
export function getSoftGlowTexture(): Texture {
  if (softGlowTexture) return softGlowTexture;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  const stops = 10;
  for (let i = 0; i <= stops; i++) {
    const t = i / stops;
    const a = i === stops ? 0 : Math.exp(-t * t * 4.2) * (1 - t * 0.85);
    grad.addColorStop(t, `rgba(255,255,255,${a.toFixed(4)})`);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  softGlowTexture = Texture.from(c);
  return softGlowTexture;
}

/**
 * 512×128 feathered horizontal valley-mist wisp texture with zero perimeter edges.
 */
export function getMistRibbonTexture(): Texture {
  if (mistRibbonTexture) return mistRibbonTexture;
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const puffs = [
    { x: 148, y: 66, rx: 120, ry: 42, a: 0.44 },
    { x: 224, y: 56, rx: 136, ry: 46, a: 0.56 },
    { x: 294, y: 64, rx: 142, ry: 44, a: 0.54 },
    { x: 364, y: 70, rx: 118, ry: 40, a: 0.42 },
    { x: 256, y: 72, rx: 185, ry: 36, a: 0.36 },
  ];
  for (const p of puffs) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1, p.ry / p.rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.rx);
    g.addColorStop(0, `rgba(255,255,255,${p.a})`);
    g.addColorStop(0.42, `rgba(255,255,255,${(p.a * 0.52).toFixed(4)})`);
    g.addColorStop(0.76, `rgba(255,255,255,${(p.a * 0.14).toFixed(4)})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  mistRibbonTexture = Texture.from(c);
  return mistRibbonTexture;
}

/**
 * 256×32 soft-tapered horizontal water caustic streak texture (zero pill borders).
 */
export function getWaterStreakTexture(): Texture {
  if (waterStreakTexture) return waterStreakTexture;
  const w = 256;
  const h = 32;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.52)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  waterStreakTexture = Texture.from(c);
  return waterStreakTexture;
}

/**
 * 64×32 feathered painterly blossom-petal / mineral-gold mote texture.
 * Batches all atmospheric drifting motes onto a single Sprite texture with zero vector circles.
 */
export function getPetalMoteTexture(): Texture {
  if (petalMoteTexture) return petalMoteTexture;
  const w = 64;
  const h = 32;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.48);
  g.addColorStop(0, 'rgba(255,255,255,0.94)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.58)');
  g.addColorStop(0.76, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  petalMoteTexture = Texture.from(c);
  return petalMoteTexture;
}

/**
 * 750×180 high-DPI handcrafted multi-layer dry-brush cinnabar & gold-leaf sweep
 * baked from the repository's original InkSweep calligraphy contours.
 */
export function getBurnSweepTexture(): Texture {
  if (burnSweepTexture) return burnSweepTexture;
  const scale = 1.5;
  const c = document.createElement('canvas');
  c.width = Math.round(500 * scale);
  c.height = Math.round(120 * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);

  // 1. Pine-ink under-shadow
  ctx.fillStyle = '#3d1d17';
  ctx.fill(new Path2D('M23 71Q192 3 465 36Q187 34 48 103Z'));
  ctx.fill(new Path2D('M28 105Q111 62 420 55Q190 65 41 111Z'));

  // 2. Main jagged dry-brush cinnabar belly & organic splatters
  ctx.fillStyle = '#b83324';
  ctx.fill(
    new Path2D(
      'M22 80L52 64L18 76Q123 13 410 25L344 26L477 33Q307 31 196 52Q329 34 476 40L446 43L481 44Q249 56 84 101L88 97L51 111L58 104L35 109L41 102L30 106L34 91L20 99Z'
    )
  );
  ctx.fill(
    new Path2D(
      'M7 72Q107 22 284 19Q139 26 7 72M40 49Q140 13 219 18Q135 20 40 49M92 105Q274 54 465 50Q231 70 92 105M50 117Q133 82 295 72Q142 90 50 117'
    )
  );
  for (const [cx, cy, r] of [
    [14, 91, 3],
    [54, 38, 2],
    [65, 33, 1],
    [465, 59, 2.4],
    [476, 64, 1.6],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Gold-leaf feibai highlights
  ctx.fillStyle = '#ffe2a0';
  ctx.fill(
    new Path2D(
      'M12 97Q86 61 204 45Q110 62 12 97M96 42Q171 17 393 26Q216 25 96 42M323 61L485 45 404 56ZM269 79L460 59 393 70Z'
    )
  );
  ctx.fill(
    new Path2D('M58 57l6 1-9 4ZM78 50l6-5-1 5ZM406 21l12-6-5 6ZM432 72l11-3-9 6Z')
  );

  burnSweepTexture = Texture.from(c);
  return burnSweepTexture;
}

/**
 * 512×512 smooth continuous silk-scroll edge vignette (zero hard rectangle seams).
 */
export function getEdgeVignetteTexture(): Texture {
  if (edgeVignetteTexture) return edgeVignetteTexture;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  const rad = ctx.createRadialGradient(half, half * 1.04, half * 0.48, half, half, half * 1.38);
  rad.addColorStop(0, 'rgba(255,255,255,0)');
  rad.addColorStop(0.62, 'rgba(255,255,255,0.08)');
  rad.addColorStop(0.84, 'rgba(255,255,255,0.38)');
  rad.addColorStop(1, 'rgba(255,255,255,0.78)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  const topWash = ctx.createLinearGradient(0, 0, 0, size * 0.16);
  topWash.addColorStop(0, 'rgba(255,255,255,0.52)');
  topWash.addColorStop(0.55, 'rgba(255,255,255,0.16)');
  topWash.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = topWash;
  ctx.fillRect(0, 0, size, size * 0.16);

  edgeVignetteTexture = Texture.from(c);
  return edgeVignetteTexture;
}

// Turn cues share the seal artwork but do not enter the round's scoring marks.
const stampWords = { ...inkWords, lead: '领牌', yield: '让牌' };

/**
 * 2× DPI carved stone seal impression using the repository's handcrafted brush contours
 * (`calligraphyGlyphs`) for 烧/反/解/成/漏/头/科 + optional secondary colophon seal.
 */
export function getInkStampTexture(main: keyof typeof stampWords, subSeal?: Ink): { tex: Texture; w: number; h: number } {
  const key = `${main}:${subSeal ?? ''}`;
  const cached = inkStampTextures.get(key);
  if (cached) return cached;

  const word = stampWords[main];
  const chars = Array.from(word);
  const subWord = subSeal ? inkWords[subSeal] : '';
  const mainW = Math.max(46, chars.length * 24 + 20);
  const mainH = 38;
  const subW = subWord ? Math.max(24, Array.from(subWord).length * 11 + 10) : 0;
  const subH = 18;
  const totalW = mainW + (subW ? subW + 4 : 0);
  const totalH = mainH + 4;
  const dpr = 2;

  const c = document.createElement('canvas');
  c.width = Math.ceil(totalW * dpr);
  c.height = Math.ceil(totalH * dpr);
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const pigment =
    main === 'head'
      ? '#42260f'
      : main === 'broken' || main === 'wind' || main === 'lead' || main === 'yield'
        ? '#0b524a'
        : main === 'trapped' || main === 'giveUp' || main === 'fail'
          ? '#2d2422'
          : '#b83324';
  const inkFill = main === 'head' ? '#ffe08a' : '#fff8de';
  const rimColor = main === 'head' ? '#f5cf7b' : '#ffe7b8';

  // Carved stone seal body with subtle corner chamfer & double hairline
  chamferedOctagonPath(ctx, 1, 2, mainW - 2, mainH - 2, 2.5);
  ctx.fillStyle = pigment;
  ctx.fill();
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 231, 184, 0.62)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(4, 5, mainW - 8, mainH - 8);

  const allBrush = chars.every(ch => calligraphyGlyphs[ch]);
  if (allBrush) {
    const glyphSz = 22;
    const gap = 2;
    const runW = chars.length * glyphSz + (chars.length - 1) * gap;
    const startX = (mainW - runW) * 0.5;
    const startY = 2 + (mainH - 2 - glyphSz) * 0.5;
    ctx.fillStyle = inkFill;
    chars.forEach((ch, idx) => {
      ctx.save();
      ctx.translate(startX + idx * (glyphSz + gap), startY);
      ctx.scale(glyphSz / 100, glyphSz / 100);
      ctx.fill(new Path2D(calligraphyGlyphs[ch]!), ch === '解' || ch === '漏' ? 'evenodd' : 'nonzero');
      ctx.restore();
    });
  } else {
    ctx.fillStyle = inkFill;
    ctx.font = '800 20px "Songti SC", "STSong", "STKaiti", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(word, mainW * 0.5, 2 + (mainH - 2) * 0.52);
  }

  if (subWord) {
    const sx = mainW + 2;
    const sy = mainH - subH + 1;
    chamferedOctagonPath(ctx, sx, sy, subW, subH, 2);
    ctx.fillStyle = '#b83324';
    ctx.fill();
    ctx.strokeStyle = '#ffe7b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#fff8de';
    ctx.font = '800 10.5px "Songti SC", "STSong", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(subWord, sx + subW * 0.5, sy + subH * 0.54);
  }

  const out = { tex: Texture.from(c), w: totalW, h: totalH };
  inkStampTextures.set(key, out);
  return out;
}

export function getSceneTextureSync(scene: SceneId): Texture | null {
  return sceneTextures.get(scene) ?? null;
}

export function getAvatarTexture(id: number): Texture {
  const safe = ((id % 18) + 18) % 18;
  return avatarTextures.get(safe) ?? Texture.WHITE;
}

function drawSuitMark(ctx: CanvasRenderingContext2D, suit: Suit, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  if (suit === 'S') {
    ctx.fillStyle = '#dc8522';
    ctx.beginPath();
    ctx.arc(73, 16, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fill(new Path2D('M0 90 16 49 23 52 36 12 46 8 62 54 73 39 82 44 100 90 83 87 60 91 35 86Z'));
    ctx.fillStyle = '#ffe19e';
    ctx.fill(new Path2D('m18 77 22-52 13 42-12-13-5 10-3-12Zm41 0 16-28 10 27-11-13Z'));
    ctx.fillStyle = color;
    ctx.fill(new Path2D('M2 96Q24 87 49 94Q73 101 98 94Q87 100 74 100Q64 100 49 98Q25 92 2 96Z'));
  } else if (suit === 'H') {
    ctx.fillStyle = color;
    ctx.fill(new Path2D('M50 0Q65 0 68 13Q82 7 90 19Q97 27 88 39Q100 40 100 54Q100 68 85 69Q91 81 80 89Q69 97 60 87Q59 100 46 100Q31 100 30 86Q18 92 10 80Q5 69 14 62Q0 61 0 47Q0 33 14 32Q8 20 20 12Q30 6 38 15Q39 0 50 0Z'));
    ctx.fillStyle = '#ffdb85';
    ctx.fill(new Path2D('M50 14Q59 21 53 34Q42 29 50 14ZM22 23Q38 22 39 40Q24 39 22 23ZM80 26Q79 41 63 42Q64 28 80 26ZM11 47Q22 39 34 51Q20 58 11 47ZM88 53Q76 62 66 51Q77 42 88 53ZM23 74Q22 59 40 60Q39 72 23 74ZM75 76Q59 75 59 61Q74 60 75 76ZM46 87Q39 73 50 66Q60 79 46 87Z'));
    ctx.beginPath();
    ctx.arc(50, 50, 10, 0, Math.PI * 2);
    ctx.fill();
  } else if (suit === 'C') {
    ctx.fillStyle = color;
    ctx.fill(new Path2D('M46 0H54V9Q80 31 100 19Q95 41 82 41H18Q5 41 0 19Q20 31 46 9Z'));
    ctx.fill(new Path2D('M21 38H79V48Q89 53 100 46Q96 62 84 64H16Q4 62 0 46Q11 53 21 48ZM18 62H31V87H18ZM69 62H82V87H69ZM9 85H91V92H9ZM2 94H98V100H2Z'));
    ctx.fillStyle = '#ffda83';
    ctx.fill(new Path2D('M50 14 66 30H34ZM27 41H73V46H27Z'));
    ctx.fillStyle = '#d78b20';
    ctx.fill(new Path2D('M43 64H57V78L50 84 43 78Z'));
  } else {
    ctx.fillStyle = color;
    ctx.fill(new Path2D('M50 0C61 0 65 11 63 22L100 9 94 37 63 56 84 100 50 77 16 100 37 56 6 37 0 9 37 22C35 11 39 0 50 0Z'));
    ctx.fillStyle = '#ffde8d';
    ctx.fill(new Path2D('M10 21 39 31 29 35 39 48 14 34ZM90 21 61 31 71 35 61 48 86 34ZM50 30 58 43 50 58 42 43ZM50 61 66 81 50 71 34 81Z'));
    ctx.fillStyle = '#fff4c5';
    ctx.beginPath();
    ctx.arc(45, 14, 4, 0, Math.PI * 2);
    ctx.arc(55, 14, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const CARD_W = 210;
const CARD_H = 300;

export function getCardTexture(rank: Rank, suit: Suit | null): Texture {
  const key = `${rank}_${suit ?? 'J'}`;
  const cached = cardTextures.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  const radius = 15;

  // Clip card body
  roundedRectPath(ctx, 1, 1, CARD_W - 2, CARD_H - 2, radius);
  ctx.save();
  ctx.clip();

  // Warm Xuan paper card gradient
  const grad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  grad.addColorStop(0, '#fff9e9');
  grad.addColorStop(0.55, '#fbf1d7');
  grad.addColorStop(1, '#eedab0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const sheets = loadedSheets;
  const isCourt = rank === 'J' || rank === 'Q' || rank === 'K';
  const isJoker = rank === 'SJ' || rank === 'BJ';

  if (sheets) {
    if (isCourt && suit) {
      const col = rank === 'J' ? 0 : rank === 'Q' ? 1 : 2;
      const shiftX = suit === 'S' || suit === 'D' ? 14 : suit === 'H' ? 12 : 0;
      ctx.drawImage(sheets.courts[suit], col * 350, 0, 350, 500, shiftX, 0, CARD_W, CARD_H);
      // Soft top-left paper veil so rank index remains crystal clear
      const maskGrad = ctx.createRadialGradient(26, 48, 18, 26, 48, 92);
      maskGrad.addColorStop(0, 'rgba(255, 249, 233, 0.96)');
      maskGrad.addColorStop(0.55, 'rgba(255, 249, 233, 0.72)');
      maskGrad.addColorStop(1, 'rgba(255, 249, 233, 0)');
      ctx.fillStyle = maskGrad;
      ctx.fillRect(0, 0, 128, 150);
    } else if (isJoker) {
      const sx = rank === 'SJ' ? 341 : 682;
      ctx.drawImage(sheets.deck, sx, 1024, 341, 512, 0, 0, CARD_W, CARD_H);
      const maskGrad = ctx.createRadialGradient(26, 56, 18, 26, 56, 90);
      maskGrad.addColorStop(0, 'rgba(255, 249, 233, 0.96)');
      maskGrad.addColorStop(0.58, 'rgba(255, 249, 233, 0.72)');
      maskGrad.addColorStop(1, 'rgba(255, 249, 233, 0)');
      ctx.fillStyle = maskGrad;
      ctx.fillRect(0, 0, 120, 165);
    } else {
      // Auspicious Qilu tide border along bottom
      ctx.drawImage(sheets.tide, 0, CARD_H * 0.78, CARD_W, CARD_H * 0.22);
    }
  }

  const ink =
    rank === 'BJ' || suit === 'H' || suit === 'D'
      ? '#bf1220'
      : rank === 'SJ'
        ? '#085299'
        : '#052f30';

  // Top-left corner index
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  if (isJoker) {
    const label = RANK_DISPLAY[rank];
    ctx.font = '800 36px "STKaiti", "KaiTi", "Songti SC", serif';
    const chars = Array.from(label);
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, 27, 14 + idx * 38);
    });
  } else {
    const label = RANK_DISPLAY[rank];
    ctx.font = '700 44px "Latin Modern Roman", Georgia, serif';
    ctx.save();
    ctx.translate(27, 12);
    if (rank === '10') ctx.scale(0.82, 1);
    ctx.fillText(label, 0, 0);
    ctx.restore();
    if (suit) {
      drawSuitMark(ctx, suit, 8, 60, 38, ink);
    }
  }

  // Center suit medallion on non-court suited cards
  if (!isCourt && !isJoker && suit) {
    drawSuitMark(ctx, suit, CARD_W / 2 - 42, CARD_H / 2 - 42, 84, ink);
  }

  // Subtle inner gold hairline
  roundedRectPath(ctx, 6, 6, CARD_W - 12, CARD_H - 12, radius - 4);
  ctx.strokeStyle = 'rgba(196, 158, 80, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();

  // Outer card frame
  roundedRectPath(ctx, 1.2, 1.2, CARD_W - 2.4, CARD_H - 2.4, radius);
  ctx.strokeStyle = '#bf9d60';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  const tex = Texture.from(canvas);
  cardTextures.set(key, tex);
  return tex;
}

export function getCardBackTexture(): Texture {
  if (cardBackTexture) return cardBackTexture;
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  const radius = 15;

  roundedRectPath(ctx, 2, 2, CARD_W - 4, CARD_H - 4, radius);
  ctx.save();
  ctx.clip();

  ctx.fillStyle = '#063634';
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Subtle crosshatch lattice
  ctx.strokeStyle = 'rgba(230, 196, 130, 0.14)';
  ctx.lineWidth = 1;
  for (let d = -CARD_H; d < CARD_W + CARD_H; d += 14) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + CARD_H, CARD_H);
    ctx.moveTo(d + CARD_H, 0);
    ctx.lineTo(d, CARD_H);
    ctx.stroke();
  }

  // Inner gold border & tide motifs
  roundedRectPath(ctx, 10, 10, CARD_W - 20, CARD_H - 20, radius - 4);
  ctx.strokeStyle = '#f0c272';
  ctx.lineWidth = 2;
  ctx.stroke();

  const sheets = loadedSheets;
  if (sheets) {
    ctx.drawImage(sheets.tide, 12, CARD_H - 64, CARD_W - 24, 52);
    ctx.save();
    ctx.translate(CARD_W, CARD_H);
    ctx.rotate(Math.PI);
    ctx.drawImage(sheets.tide, 12, CARD_H - 64, CARD_W - 24, 52);
    ctx.restore();
  }

  // Center medallion + seal
  ctx.beginPath();
  ctx.arc(CARD_W / 2, CARD_H / 2, 54, 0, Math.PI * 2);
  ctx.fillStyle = '#ffedbd';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#b77b31';
  ctx.stroke();

  if (sheets) {
    ctx.drawImage(sheets.seal, CARD_W / 2 - 42, CARD_H / 2 - 42, 84, 84);
  }

  ctx.restore();

  roundedRectPath(ctx, 2, 2, CARD_W - 4, CARD_H - 4, radius);
  ctx.strokeStyle = '#ffe7a2';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  cardBackTexture = Texture.from(canvas);
  return cardBackTexture;
}
