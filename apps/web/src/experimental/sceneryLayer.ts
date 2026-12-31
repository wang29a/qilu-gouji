import { combatEase, combatOpacity } from '@gouji/table/motion';
import { Landscape } from './landscape.js';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import {
  getEdgeVignetteTexture,
  getMistRibbonTexture,
  getPetalMoteTexture,
  getSceneTextureSync,
  getSoftGlowTexture,
  getWaterStreakTexture,
  loadSceneTexture,
  type SceneId,
} from './pixiAssets.js';

interface ShimmerBar {
  sp: Sprite;
  baseX: number;
  baseY: number;
  baseScaleX: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  ampX: number;
}

interface FloatingMote {
  sp: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  baseAlpha: number;
}

interface GlowOrb {
  sp: Sprite;
  baseAlpha: number;
  speed: number;
  phase: number;
  flicker?: boolean;
}

function sceneFocus(scene: SceneId, portrait: boolean): { fx: number; fy: number } {
  if (!portrait) return { fx: 0.5, fy: 0.5 };
  if (scene === 'taishan') return { fx: 0.20, fy: 0.48 };
  if (scene === 'autumn') return { fx: 0.14, fy: 0.50 };
  if (scene === 'snow') return { fx: 0.08, fy: 0.48 };
  if (scene === 'laoshan') return { fx: 0.78, fy: 0.50 };
  return { fx: 0.80, fy: 0.48 };
}

/**
 * Round 4 Living Qilu Landscape GPU Layer:
 * - Dedicated portrait focal framing (CSS cover + focal point):
 *   - 明湖春晓 portrait (fx=0.80): frames stone arch bridge, waterfront pavilion, willow, and open jade lake.
 *   - 泰山月夜 portrait (fx=0.20): frames upper-left full moon, pine bough,青绿 layered peaks, and moonlit lantern skiff.
 *   - 崂山/秋色/初雪 portrait: frames each scene's signature landmark & enforces seasonal motion accuracy.
 * - Image-space coordinate projection `imgToScreen(u, v)` keeps moon halos, lantern blooms,
 *   water reflections, and mist aligned with the painted artwork across every aspect ratio.
 */
export class PixiSceneryLayer {
  readonly root = new Container();

  private readonly bgA = new Sprite(Texture.EMPTY);
  private readonly bgB = new Sprite(Texture.EMPTY);
  private readonly skyLightLayer = new Container();
  private readonly reflectionLayer = new Container();
  private readonly waterLayer = new Container();
  private readonly mistLayer = new Container();
  private readonly moteLayer = new Container();
  private readonly handStageWash = new Sprite(Texture.EMPTY);
  private readonly edgeVignette = new Sprite(Texture.EMPTY);
  private readonly combatVeil = new Graphics();

  private shimmers: ShimmerBar[] = [];
  private motes: FloatingMote[] = [];
  private mistBands: { sp: Sprite; baseX: number; amp: number; speed: number; phase: number; baseAlpha: number }[] = [];
  private reflectionWashes: { sp: Sprite; baseX: number; baseScaleX: number; phase: number; speed: number }[] = [];
  private glowOrbs: GlowOrb[] = [];

  private scene: SceneId = 'minghu';
  private width = 1280;
  private height = 720;
  private imgLeft = 0;
  private imgTop = 0;
  private imgW = 1280;
  private imgH = 720;
  private bgBaseX = 640;
  private bgBaseY = 360;
  private time = 0;
  private crossfade = 1;
  private combatDim = 0;
  private targetCombatDim = 0;
  private calmFactor = 1;
  private targetCalmFactor = 1;
  private pointerX = 0;
  private pointerY = 0;
  private smoothPx = 0;
  private smoothPy = 0;
  private motion = true;

  private readonly landscape = new Landscape();
  private intro = 0;
  private endgame = false;

  constructor(private readonly lite = false) {
    this.bgA.anchor.set(0.5);
    this.bgB.anchor.set(0.5);
    this.bgB.alpha = 0;
    this.handStageWash.anchor.set(0.5, 1);
    this.root.addChild(
      this.bgA,
      this.bgB,
      this.reflectionLayer,
      this.waterLayer,
      this.mistLayer,
      this.skyLightLayer,
      this.landscape.root,
      this.moteLayer,
      this.handStageWash,
      this.edgeVignette,
      this.combatVeil
    );
  }

  get isTransitioning(): boolean {
    return (
      this.crossfade < 0.999 ||
      Math.abs(this.combatDim - this.targetCombatDim) > 0.004 ||
      Math.abs(this.calmFactor - this.targetCalmFactor) > 0.01
    );
  }

  private requestedScene?: SceneId;

  setScene(next: SceneId, requestRender: () => void) {
    if (this.requestedScene === next) return;
    this.requestedScene = next;
    // Keep the previous landscape intact while the image decodes. A later
    // switch (including A → B → A) may have already installed this texture.
    const install = (tex: Texture) => {
      if (this.root.destroyed || this.requestedScene !== next || this.bgA.texture === tex) return;
      const changed = next !== this.scene;
      this.scene = next;
      this.applyTexture(tex, changed);
      this.rebuildAtmosphere();
      this.drawVignette();
      requestRender();
    };
    const cached = getSceneTextureSync(next);
    if (cached) install(cached);
    else void loadSceneTexture(next).then(install, error => {
      if (!this.root.destroyed && this.requestedScene === next) {
        console.warn('山水背景未能加载，保留当前场景', error);
      }
    });
  }

  setMotion(enabled: boolean) {
    this.motion = enabled;
    this.landscape.root.visible = enabled && !this.lite;
    if (!enabled) {
      this.crossfade = 1;
      this.bgB.alpha = 0;
      this.intro = 0;
      this.root.scale.set(1);
      this.root.position.set(0);
    }
  }

  startDeal() {
    if (!this.lite && this.motion) this.intro = 0.84;
  }

  setCombatFocus(active: boolean, endgame = false, tension = 0) {
    this.endgame = endgame;
    this.targetCombatDim = Math.max(combatOpacity(active, endgame), tension*.18);
  }

  setTurnCalm(isMyTurn: boolean) {
    this.targetCalmFactor = this.endgame ? 0.34 : isMyTurn ? 0.56 : 1;
  }

  setPointerNormalized(nx: number, ny: number) {
    this.pointerX = Math.max(-1, Math.min(1, nx));
    this.pointerY = Math.max(-1, Math.min(1, ny));
  }

  resize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.fitSprite(this.bgA, true);
    this.fitSprite(this.bgB, false);
    this.rebuildAtmosphere();
    this.drawVignette();
  }

  private applyTexture(tex: Texture, animate: boolean) {
    if (!animate || this.bgA.texture === Texture.EMPTY || !this.motion) {
      this.bgA.texture = tex;
      this.landscape.set(this.scene, tex, this.lite);
      this.bgB.alpha = 0;
      this.crossfade = 1;
      this.fitSprite(this.bgA, true);
      return;
    }
    this.bgB.texture = this.bgA.texture;
    this.bgB.alpha = 1;
    this.bgA.texture = tex;
    this.landscape.set(this.scene, tex, this.lite);
    this.crossfade = 0;
    this.fitSprite(this.bgA, true);
    this.fitSprite(this.bgB, false);
  }

  private fitSprite(sprite: Sprite, updateBounds: boolean) {
    const tex = sprite.texture;
    const tw = tex && tex !== Texture.EMPTY && tex.width ? tex.width : 1920;
    const th = tex && tex !== Texture.EMPTY && tex.height ? tex.height : 1080;
    const scale = Math.max(this.width / tw, this.height / th) * 1.022;
    const sw = tw * scale;
    const sh = th * scale;
    const portrait = this.height > this.width;
    const { fx, fy } = sceneFocus(this.scene, portrait);
    const left = (this.width - sw) * fx;
    const top = (this.height - sh) * fy;
    const cx = left + sw * 0.5;
    const cy = top + sh * 0.5;

    if (tex && tex !== Texture.EMPTY && tex.width && tex.height) {
      sprite.scale.set(scale);
      sprite.x = cx;
      sprite.y = cy;
    }
    if (updateBounds) {
      this.imgLeft = left;
      this.imgTop = top;
      this.imgW = sw;
      this.imgH = sh;
      this.bgBaseX = cx;
      this.bgBaseY = cy;
    }
  }

  private imgToScreen(u: number, v: number): { x: number; y: number } {
    return {
      x: this.imgLeft + this.imgW * u,
      y: this.imgTop + this.imgH * v,
    };
  }

  private drawVignette() {
    const w = this.width;
    const h = this.height;
    const dark = this.scene === 'taishan';
    const edgeColor = dark ? 0x031416 : 0x102927;

    // Smooth continuous silk-mount edge vignette (zero hard rectangle seam bands)
    this.edgeVignette.texture = getEdgeVignetteTexture();
    this.edgeVignette.position.set(0, 0);
    this.edgeVignette.width = w;
    this.edgeVignette.height = h;
    this.edgeVignette.tint = edgeColor;
    this.edgeVignette.alpha = dark ? 0.56 : 0.22;

    // Soft bottom hand-stage scroll aura so hand cards rest on a calm desk field
    const glowTex = getSoftGlowTexture();
    this.handStageWash.texture = glowTex;
    this.handStageWash.position.set(w * 0.5, h + h * 0.08);
    this.handStageWash.width = w * 1.48;
    this.handStageWash.height = h * 0.52;
    this.handStageWash.tint = dark ? 0x041719 : this.scene === 'snow' ? 0xeaf2f2 : 0xefe5cf;
    this.handStageWash.alpha = dark ? 0.56 : 0.34;

    this.combatVeil.clear();
    if (this.combatDim > 0.002) {
      this.combatVeil.rect(0, 0, w, h).fill({ color: edgeColor, alpha: this.combatDim });
    }
  }

  private rebuildAtmosphere() {
    this.skyLightLayer.removeChildren().forEach(c => c.destroy());
    this.reflectionLayer.removeChildren().forEach(c => c.destroy());
    this.waterLayer.removeChildren().forEach(c => c.destroy());
    this.mistLayer.removeChildren().forEach(c => c.destroy());
    this.moteLayer.removeChildren().forEach(c => c.destroy());
    this.shimmers = [];
    this.motes = [];
    this.mistBands = [];
    this.reflectionWashes = [];
    this.glowOrbs = [];

    const w = this.width;
    const h = this.height;
    const portrait = h > w;
    const isNight = this.scene === 'taishan';
    const glowTex = getSoftGlowTexture();
    const mistTex = getMistRibbonTexture();
    const streakTex = getWaterStreakTexture();
    const petalTex = getPetalMoteTexture();

    // 1. Unified Sky Light Source anchored in image-space (zero circular borders!)
    if (isNight) {
      const moonPt = this.imgToScreen(0.215, 0.265);
      const moonUnit = Math.min(this.imgW * 0.42, this.imgH * 0.68);

      const outerMoon = new Sprite(glowTex);
      outerMoon.anchor.set(0.5);
      outerMoon.position.set(moonPt.x, moonPt.y);
      outerMoon.width = moonUnit * 1.12;
      outerMoon.height = moonUnit * 1.12;
      outerMoon.tint = 0xc9f2e6;
      outerMoon.alpha = 0.20;
      this.skyLightLayer.addChild(outerMoon);
      this.glowOrbs.push({ sp: outerMoon, baseAlpha: 0.20, speed: 0.55, phase: 0 });

      const innerMoon = new Sprite(glowTex);
      innerMoon.anchor.set(0.5);
      innerMoon.position.set(moonPt.x, moonPt.y);
      innerMoon.width = moonUnit * 0.56;
      innerMoon.height = moonUnit * 0.56;
      innerMoon.tint = 0xfff5d4;
      innerMoon.alpha = 0.24;
      this.skyLightLayer.addChild(innerMoon);
      this.glowOrbs.push({ sp: innerMoon, baseAlpha: 0.24, speed: 0.72, phase: 0.6 });

      // Oblique moonbeam shafts slanting down-right from the moon toward the gorge & water
      const shaft1Pt = this.imgToScreen(0.32, 0.42);
      const shaft2Pt = this.imgToScreen(0.40, 0.52);
      for (let i = 0; i < 2; i++) {
        const pt = i === 0 ? shaft1Pt : shaft2Pt;
        const beam = new Sprite(streakTex);
        beam.anchor.set(0.5);
        beam.position.set(pt.x, pt.y);
        beam.width = moonUnit * (i === 0 ? 1.15 : 0.96);
        beam.height = moonUnit * (i === 0 ? 0.24 : 0.17);
        beam.rotation = i === 0 ? 0.48 : 0.44;
        beam.tint = 0xdaf7ef;
        const alpha = i === 0 ? 0.062 : 0.044;
        beam.alpha = alpha;
        this.skyLightLayer.addChild(beam);
        this.glowOrbs.push({ sp: beam, baseAlpha: alpha, speed: 0.42, phase: 1.2 + i * 1.4 });
      }

      // Warm cliff-pavilion lantern bloom (right shore) & lantern-skiff warm glow (left lake)
      const lanternPt = this.imgToScreen(0.87, 0.51);
      if (lanternPt.x > -moonUnit * 0.4 && lanternPt.x < w + moonUnit * 0.4) {
        const lantern = new Sprite(glowTex);
        lantern.anchor.set(0.5);
        lantern.position.set(lanternPt.x, lanternPt.y);
        lantern.width = moonUnit * 0.62;
        lantern.height = moonUnit * 0.54;
        lantern.tint = 0xffb347;
        lantern.alpha = 0.24;
        this.skyLightLayer.addChild(lantern);
        this.glowOrbs.push({ sp: lantern, baseAlpha: 0.24, speed: 1.9, phase: 0.3, flicker: true });
      }

      const skiffPt = this.imgToScreen(0.205, 0.755);
      const skiffGlow = new Sprite(glowTex);
      skiffGlow.anchor.set(0.5);
      skiffGlow.position.set(skiffPt.x, skiffPt.y);
      skiffGlow.width = moonUnit * 0.22;
      skiffGlow.height = moonUnit * 0.18;
      skiffGlow.tint = 0xffbe55;
      skiffGlow.alpha = 0.22;
      this.skyLightLayer.addChild(skiffGlow);
      this.glowOrbs.push({ sp: skiffGlow, baseAlpha: 0.22, speed: 2.3, phase: 1.1, flicker: true });
    } else {
      // Daytime scenes: soft sunlit sky wash anchored to upper-right sky
      const sunPt = this.imgToScreen(0.80, 0.14);
      const sunWash = new Sprite(glowTex);
      sunWash.anchor.set(0.5);
      sunWash.position.set(sunPt.x, sunPt.y);
      sunWash.width = Math.max(w * 0.72, this.imgW * 0.48);
      sunWash.height = Math.max(h * 0.44, this.imgH * 0.44);
      sunWash.tint = this.scene === 'autumn' ? 0xffe4b8 : this.scene === 'snow' ? 0xf2f8ff : 0xfff8e2;
      sunWash.alpha = this.scene === 'snow' ? 0.16 : 0.20;
      this.skyLightLayer.addChild(sunWash);
      this.glowOrbs.push({ sp: sunWash, baseAlpha: sunWash.alpha, speed: 0.45, phase: 0 });

      // Soft shoreline blossom & pavilion water reflections (skip on winter snow)
      if (this.scene !== 'snow') {
        const washes = [
          { u: 0.78, v: 0.63, rw: this.imgW * 0.22, rh: this.imgH * 0.12, color: this.scene === 'minghu' ? 0xf6c6cd : 0xe9d8b4, alpha: 0.18 },
          { u: 0.86, v: 0.70, rw: this.imgW * 0.18, rh: this.imgH * 0.10, color: 0x3b8e88, alpha: 0.15 },
          { u: 0.30, v: 0.66, rw: this.imgW * 0.24, rh: this.imgH * 0.11, color: 0x9de0cc, alpha: 0.13 },
        ];
        washes.forEach((ws, i) => {
          const pt = this.imgToScreen(ws.u, ws.v);
          const sp = new Sprite(glowTex);
          sp.anchor.set(0.5);
          sp.position.set(pt.x, pt.y);
          sp.width = ws.rw;
          sp.height = ws.rh;
          sp.tint = ws.color;
          sp.alpha = ws.alpha;
          this.reflectionLayer.addChild(sp);
          this.reflectionWashes.push({ sp, baseX: pt.x, baseScaleX: sp.scale.x, phase: i * 1.9, speed: 0.72 + i * 0.2 });
        });
      }
    }

    // 2. Perspective-graded feathered water caustics anchored to image water bands
    const shimmerCount = isNight ? 18 : 18;
    for (let i = 0; i < shimmerCount; i++) {
      const depth = (i * 0.618) % 1;
      const isRightLanternWater = isNight && !portrait && i >= 13;
      const sp = new Sprite(streakTex);
      sp.anchor.set(0.5);
      const bw = (isNight ? 32 : 34) + depth * 78 + ((i * 19) % 24);
      const bh = 3.0 + depth * 3.2;
      sp.width = bw;
      sp.height = bh;
      sp.tint = isRightLanternWater
        ? 0xffbd59
        : isNight
          ? 0xf7e7b4
          : this.scene === 'autumn'
            ? 0xffe6b6
            : this.scene === 'snow'
              ? 0xe8f6ff
              : 0xfffef5;
      const baseAlpha = isRightLanternWater ? 0.24 + depth * 0.16 : 0.24 + depth * 0.22;
      sp.alpha = baseAlpha;

      let baseX: number;
      let baseY: number;
      if (isNight) {
        const u = isRightLanternWater
          ? 0.78 + ((i * 43) % 100) / 100 * 0.16
          : 0.12 + ((i * 137.5) % 100) / 100 * 0.20;
        const v = 0.64 + depth * 0.25;
        const pt = this.imgToScreen(u, v);
        baseX = pt.x;
        baseY = pt.y;
      } else {
        baseX = w * 0.08 + ((i * 137.5) % 100) / 100 * w * 0.84;
        baseY = (0.52 + depth * 0.34) * h;
      }
      sp.position.set(baseX, baseY);
      this.waterLayer.addChild(sp);
      this.shimmers.push({
        sp,
        baseX,
        baseY,
        baseScaleX: sp.scale.x,
        baseAlpha,
        phase: i * 1.17,
        speed: 0.82 + (1 - depth) * 0.62,
        ampX: 4 + depth * 6.5,
      });
    }

    // 3. Feathered parallax valley cloud-sea (Taishan) or far aerial horizon mist (Day)
    const mistSpecs = isNight
      ? [
          { x: w * 0.36, y: h * 0.34, mw: w * 0.84, mh: h * 0.15, tint: 0xd4f2ea, alpha: 0.12, amp: w * 0.06, speed: 0.08 },
          { x: w * 0.60, y: h * 0.47, mw: w * 0.88, mh: h * 0.16, tint: 0x82d6c4, alpha: 0.11, amp: w * 0.09, speed: 0.12 },
          { x: w * 0.48, y: h * 0.61, mw: w * 0.90, mh: h * 0.14, tint: 0xbcece0, alpha: 0.085, amp: w * 0.11, speed: 0.16 },
        ]
      : [
          { x: w * 0.38, y: h * 0.37, mw: w * 0.80, mh: h * 0.13, tint: 0xfffef6, alpha: 0.15, amp: w * 0.06, speed: 0.09 },
          { x: w * 0.66, y: h * 0.44, mw: w * 0.72, mh: h * 0.11, tint: 0xf4fbf8, alpha: 0.12, amp: w * 0.08, speed: 0.13 },
        ];
    mistSpecs.forEach((ms, i) => {
      const sp = new Sprite(mistTex);
      sp.anchor.set(0.5);
      sp.position.set(ms.x, ms.y);
      sp.width = ms.mw;
      sp.height = ms.mh;
      sp.tint = ms.tint;
      sp.alpha = ms.alpha;
      this.mistLayer.addChild(sp);
      this.mistBands.push({
        sp,
        baseX: ms.x,
        amp: ms.amp,
        speed: ms.speed,
        phase: i * 2.1,
        baseAlpha: ms.alpha,
      });
    });

    // 4. Painterly batched seasonal motes (soft blossom petals / lantern gold dust / snow / autumn leaves)
    const moteCount = this.lite ? 5 : this.scene === 'snow' ? 26 : 10;
    for (let i = 0; i < moteCount; i++) {
      const sp = new Sprite(petalTex);
      sp.anchor.set(0.5);
      const size = 5.5 + (i % 4) * 2.4;
      if (isNight) {
        sp.width = size * 1.15;
        sp.height = size * 1.15;
        sp.tint = i % 2 ? 0xffd27a : 0xffeab8;
      } else if (this.scene === 'snow') {
        sp.width = size * 1.1;
        sp.height = size * 1.1;
        sp.tint = 0xf6fbff;
      } else if (this.scene === 'autumn') {
        sp.width = size * 1.65;
        sp.height = size * 0.9;
        sp.tint = i % 2 ? 0xd86e34 : 0xe9a34a;
      } else {
        sp.width = size * 1.5;
        sp.height = size * 0.85;
        sp.tint = i % 3 ? 0xf4c7cf : 0xfff6e0;
      }
      const x = ((i * 97.3) % 100) / 100 * w;
      const y = ((i * 53.7) % 100) / 100 * h;
      const baseAlpha = isNight ? 0.62 : this.scene === 'snow' ? 0.68 : 0.54;
      sp.position.set(x, y);
      sp.alpha = baseAlpha;
      this.moteLayer.addChild(sp);
      this.motes.push({
        sp,
        x,
        y,
        vx: isNight ? (i % 2 ? 5 : -4) : this.scene === 'snow' ? 6 + (i % 4) * 2 : 9 + (i % 5) * 3.2,
        vy: this.scene === 'snow' ? (i % 4 + 1) * 7.5 : isNight ? -(7 + (i % 4) * 3.2) : 8 + (i % 4) * 3.2,
        phase: i * 1.7,
        baseAlpha,
      });
    }
  }

  update(dtSeconds: number) {
    const dt = Math.min(dtSeconds, 0.06);

    if (this.crossfade < 1) {
      this.crossfade = Math.min(1, this.crossfade + dt * 3.6);
      this.bgB.alpha = 1 - this.crossfade;
    }

    const prevDim = this.combatDim;
    const dimLerp = this.motion ? combatEase(dt) : 1;
    this.combatDim += (this.targetCombatDim - this.combatDim) * dimLerp;
    if (Math.abs(this.combatDim - prevDim) > 0.002) {
      this.drawVignette();
    }

    this.calmFactor += (this.targetCalmFactor - this.calmFactor) * dimLerp;

    if (!this.motion) {
      return;
    }

    this.time += dt * (0.72 + 0.28 * this.calmFactor);
    const t = this.time;
    const amp = this.calmFactor;
    if (this.intro > 0) {
      this.intro = Math.max(0, this.intro - dt);
      const zoom = 0.035 * (this.intro / 0.84) ** 3;
      this.root.scale.set(1+zoom);
      this.root.position.set(-zoom*this.width/2, -zoom*this.height/2);
    }
    const gust = (0.5 + 0.5*Math.sin(t*0.41)) ** 4;
    const haze = 0.5 + 0.5*Math.sin(t*0.056);
    this.skyLightLayer.alpha = 0.76 + haze*0.24;
    this.mistLayer.alpha = 0.64 + (1-haze)*0.36;

    // Gentle pointer + breathing parallax anchored around portrait/landscape focal base
    const pLerp = 1 - Math.exp(-4.5 * dt);
    this.smoothPx += (this.pointerX - this.smoothPx) * pLerp;
    this.smoothPy += (this.pointerY - this.smoothPy) * pLerp;
    this.bgA.x = this.bgBaseX - this.smoothPx * 3.8 + Math.sin(t * 0.22) * 1.3 * amp;
    this.bgA.y = this.bgBaseY - this.smoothPy * 2.4 + Math.cos(t * 0.18) * 0.9 * amp;

    if (!this.lite) this.landscape.update(this.bgA,t,gust,this.crossfade*(0.46+0.54*amp));
    for (const orb of this.glowOrbs) {
      const wave = orb.flicker
        ? Math.sin(t * orb.speed + orb.phase) * 0.16 + Math.sin(t * (orb.speed * 2.4) + orb.phase) * 0.07
        : Math.sin(t * orb.speed + orb.phase) * 0.14;
      orb.sp.alpha = orb.baseAlpha * (0.90 + wave * amp);
    }

    for (const rw of this.reflectionWashes) {
      rw.sp.x = rw.baseX + Math.sin(t * rw.speed + rw.phase) * 6 * amp;
      rw.sp.scale.x = rw.baseScaleX * (0.94 + Math.sin(t * rw.speed * 1.3 + rw.phase) * 0.08 * amp);
    }

    for (const bar of this.shimmers) {
      const wave = Math.sin(t * bar.speed + bar.phase);
      bar.sp.alpha = bar.baseAlpha * (0.48 + (wave * 0.5 + 0.5) * 0.62) * (0.72 + 0.28 * amp);
      bar.sp.scale.x = bar.baseScaleX * (0.82 + (wave * 0.5 + 0.5) * 0.30);
      bar.sp.x = bar.baseX + Math.sin(t * 0.55 + bar.phase) * bar.ampX * amp;
      bar.sp.y = bar.baseY + Math.cos(t * 0.8 + bar.phase) * 1.4 * amp;
    }

    for (const band of this.mistBands) {
      band.sp.x = band.baseX + Math.sin(t * band.speed + band.phase) * band.amp;
      band.sp.alpha = band.baseAlpha * (0.88 + Math.sin(t * 0.35 + band.phase) * 0.14);
    }

    const w = this.width;
    const h = this.height;
    for (const m of this.motes) {
      m.x += (m.vx * (1 + 1.45*gust) + Math.sin(t * 1.1 + m.phase) * 6) * dt * amp;
      m.y += m.vy * dt * (0.5+0.5*amp);
      if (m.x > w + 14) m.x = -14;
      if (m.x < -14) m.x = w + 14;
      if (m.y > h + 14) m.y = -14;
      if (m.y < -14) m.y = h + 14;
      m.sp.position.set(m.x, m.y);
      m.sp.rotation = Math.sin(t * 1.6 + m.phase) * 0.6;
      m.sp.alpha = m.baseAlpha * (0.45 + (Math.sin(t * 2.0 + m.phase) * 0.5 + 0.5) * 0.55) * (0.65 + 0.35 * amp);
    }
  }
}
