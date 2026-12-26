/// <reference types="vite/client" />

import playersUrl from './assets/players.webp?url';
import playersScenesUrl from './assets/players-scenes.webp?url';
import deckUrl from './assets/qilu-deck.webp?url';
import courtTaishanUrl from './assets/qilu-court-taishan.webp?url';
import courtMudanUrl from './assets/qilu-court-mudan.webp?url';
import courtUrl from './assets/qilu-court.webp?url';
import courtZhiyuanUrl from './assets/qilu-court-zhiyuan.webp?url';
import tideUrl from './assets/qilu-tide.svg?url';
import sealUrl from './assets/qilu-seal.png?url';

const ALL_SCENES = ['minghu', 'taishan', 'laoshan', 'autumn', 'snow'] as const;

// Keep references to pre-decoded images so browsers do not evict decoded bitmaps before entering the table.
const pinnedImages: HTMLImageElement[] = [];
const loadedUrls = new Set<string>();
let readyPromise: Promise<void> | undefined;

function loadImage(url: string): Promise<void> {
  if (loadedUrls.has(url) || typeof Image === 'undefined') return Promise.resolve();
  loadedUrls.add(url);
  return new Promise(resolve => {
    const img = new Image();
    img.decoding = 'async';
    pinnedImages.push(img);
    const done = () => {
      if (typeof img.decode === 'function') {
        void img.decode().then(resolve, resolve);
      } else {
        resolve();
      }
    };
    img.onload = done;
    img.onerror = () => resolve();
    img.src = url;
    if (img.complete && img.naturalWidth > 0) done();
  });
}

async function loadImagesWithPool(urls: readonly string[], concurrency: number): Promise<void> {
  let cursor = 0;
  const worker = async () => {
    while (cursor < urls.length) {
      const url = urls[cursor++];
      await loadImage(url);
    }
  };
  const count = Math.min(concurrency, urls.length);
  if (count > 0) {
    await Promise.all(Array.from({ length: count }, worker));
  }
}

function loadFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve();
  return Promise.allSettled([
    document.fonts.load('700 18px "Latin Modern Roman"'),
    document.fonts.load('400 24px "Ma Shan Zheng"'),
  ]).then(() => {});
}

function pinCssSprites(urls: readonly string[]) {
  if (typeof document === 'undefined' || !document.body) return;
  let holder = document.getElementById('gouji-sprite-pin');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'gouji-sprite-pin';
    holder.setAttribute('aria-hidden', 'true');
    holder.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;overflow:hidden;';
    document.body.appendChild(holder);
  }
  holder.style.backgroundImage = urls.map(u => `url("${u}")`).join(',');
}

export function preloadGameAssets(warmAudio: () => Promise<void>): Promise<void> {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const currentScene = (typeof document !== 'undefined' && document.documentElement.dataset.scene) || 'minghu';
    const currentSceneUrl = `/${currentScene}.webp`;

    // Stage 1: Core table visuals (current scene, fonts, avatars, card faces, accents).
    const cssSprites = [
      playersUrl,
      playersScenesUrl,
      deckUrl,
      courtTaishanUrl,
      courtMudanUrl,
      courtUrl,
      courtZhiyuanUrl,
      tideUrl,
      sealUrl,
    ];
    const coreImages = [currentSceneUrl, ...cssSprites];
    await Promise.all([
      loadFonts(),
      loadImagesWithPool(coreImages, 4),
    ]);
    pinCssSprites(cssSprites);
    if (typeof requestAnimationFrame === 'function') {
      await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    }

    // Stage 2: In-game audio (fetch raw bytes & decode when AudioContext is unlocked).
    await warmAudio().catch(() => {});

    // Stage 3: Remaining scene backdrops and lazy-loaded replay/practice/career chunks.
    const otherScenes = ALL_SCENES
      .filter(s => s !== currentScene)
      .map(s => `/${s}.webp`);
    await Promise.allSettled([
      loadImagesWithPool(otherScenes, 2),
      import('./components/Replay/ReplayBoard.js'),
      import('./components/Replay/PracticeBoard.js'),
      import('./components/Replay/RecordBook.js'),
    ]);
  })();

  if (typeof window !== 'undefined') {
    (window as Window & { __goujiAssetsReady?: Promise<void> }).__goujiAssetsReady = readyPromise;
  }
  return readyPromise;
}
