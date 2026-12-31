import type { Board, Model, Op } from './paint.js';

export const TOOLS_DURATION_MS = 1440;
export const LOGO_DURATION_MS = 1680;
export const INTRO_DURATION_MS = TOOLS_DURATION_MS + LOGO_DURATION_MS;

const IVORY = 'FFF4D8';
const DAY_INK = '143C37';
const DAY_ACCENT = '794C23';
const DAY_GOLD = 'B17A28';
const NIGHT_ACCENT = 'F2CA7E';
const NIGHT_GOLD = 'D4A753';
const SEAL = 'A13C2E';
const SEAL_RIM = 'F7CC97';
const DAY_VEIL = 'F6EFE0';
const NIGHT_VEIL = '0A1C21';

declare const __QILU_PREVIEW_ICONS__: boolean;
const TOOLS = [
  {
    label: 'OpenAI',
    dayTex: 'tool-openai-day.png',
    nightTex: 'tool-openai-night.png',
    size: 176,
  },
  {
    label: 'Gemini',
    dayTex: 'tool-gemini.png',
    nightTex: 'tool-gemini.png',
    size: 96,
  },
  {
    label: 'Antigravity',
    dayTex: 'tool-antigravity.png',
    nightTex: 'tool-antigravity.png',
    size: 108,
  },
] as const;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - (1 - clamp(t)) ** 3;
const easeInCubic = (t: number) => clamp(t) ** 3;
const easeInOutCubic = (t: number) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;

function mulHexAlpha(raw: string, alpha: number): string {
  const a = clamp(alpha);
  const base = raw.length === 8 ? parseInt(raw.slice(0, 2), 16) / 255 : 1;
  const rgb = raw.length === 8 ? raw.slice(2) : raw;
  const hex = Math.round(255 * clamp(base * a))
    .toString(16)
    .padStart(2, '0');
  return hex + rgb;
}

function withAlpha(op: Op, alpha: number): Op | undefined {
  const a = clamp(alpha);
  if (a <= 0.004) return undefined;
  if (a >= 0.996) return op;
  if (op[0] === 1) return [1, op[1], op[2], op[3], op[4], op[5], clamp(op[6] * a), op[7] ?? 0];
  if (op[0] === 0) return [0, op[1], op[2], op[3], op[4], mulHexAlpha(op[5], a), op[6]];
  return [2, op[1], op[2], op[3], op[4], op[5], mulHexAlpha(op[6], a), op[7]];
}

function pushStamp(ops: Op[], x: number, y: number, label: string, size: number, alpha: number) {
  const a = clamp(alpha);
  if (a <= 0.004 || size <= 0) return;
  const h = size * 1.58;
  const sealCol = mulHexAlpha(SEAL, a);
  const rimCol = mulHexAlpha(SEAL_RIM, a);
  const inkCol = mulHexAlpha(IVORY, a);
  ops.push([0, x - size / 2, y - h / 2, size, h, sealCol, 2]);
  ops.push([0, x - size / 2 + 2, y - h / 2 + 2, size - 4, h - 4, rimCol, 1]);
  ops.push([0, x - size / 2 + 3, y - h / 2 + 3, size - 6, h - 6, sealCol, 1]);
  ops.push([2, x, y - size * 0.31, size - 4, size * 0.61, label[0], inkCol, 0]);
  ops.push([2, x, y + size * 0.31, size - 4, size * 0.61, label[1], inkCol, 0]);
}

function canPlayIntro(m: Model): boolean {
  return !m.playing && !m.sheet && !m.lan && !m.notice && m.motion;
}

export interface IntroPrep {
  action: string;
  suppressFocus: boolean;
}

export class IntroController {
  private active = false;
  private played = false;
  private start = 0;
  private pausedAt?: number;
  private swallowPointer = false;
  private swallowPeekUp = false;

  reset() {
    this.active = false;
    this.played = false;
    this.start = 0;
    this.pausedAt = undefined;
    this.swallowPointer = false;
    this.swallowPeekUp = false;
  }

  prepare(type: string, time: number, m: Model): IntroPrep {
    if (type === 'load') {
      this.reset();
      return { action: type, suppressFocus: false };
    }
    if (type === 'intro') {
      if (!this.played && canPlayIntro(m)) {
        this.played = true;
        this.active = true;
        this.start = time;
        this.pausedAt = undefined;
        this.swallowPointer = false;
        this.swallowPeekUp = false;
        return { action: 'frame', suppressFocus: true };
      }
      this.played = true;
      return { action: 'frame', suppressFocus: false };
    }

    if (!this.active) {
      if (this.swallowPointer) {
        if (type === 'drag') return { action: 'frame', suppressFocus: true };
        if (type === 'up' || type === 'cancel') {
          this.swallowPointer = false;
          return { action: 'frame', suppressFocus: true };
        }
        if (type === 'down') {
          this.swallowPointer = false;
        }
      }
      if (this.swallowPeekUp) {
        if (type === 'peekUp') {
          this.swallowPeekUp = false;
          return { action: 'frame', suppressFocus: true };
        }
        if (type === 'peekDown') {
          this.swallowPeekUp = false;
        }
      }
      return { action: type, suppressFocus: false };
    }

    if (type === 'down') {
      this.active = false;
      this.pausedAt = undefined;
      this.swallowPointer = true;
      return { action: 'frame', suppressFocus: true };
    }
    if (type === 'up' || type === 'cancel') {
      this.active = false;
      this.pausedAt = undefined;
      this.swallowPointer = false;
      return { action: 'frame', suppressFocus: true };
    }
    if (type === 'peekDown') {
      this.active = false;
      this.pausedAt = undefined;
      this.swallowPeekUp = true;
      return { action: 'frame', suppressFocus: true };
    }
    if (type.startsWith('key:')) {
      this.active = false;
      this.pausedAt = undefined;
      return { action: 'frame', suppressFocus: true };
    }
    if (type === 'hover' || type === 'drag' || type === 'peekUp') {
      return { action: 'frame', suppressFocus: true };
    }
    if (type === 'suspend') {
      if (this.pausedAt === undefined) this.pausedAt = time;
      return { action: 'suspend', suppressFocus: true };
    }
    if (type === 'wake') {
      if (this.pausedAt !== undefined) {
        this.start += Math.max(0, time - this.pausedAt);
        this.pausedAt = undefined;
      }
      return { action: 'wake', suppressFocus: true };
    }
    return { action: type, suppressFocus: true };
  }

  apply<T extends { ops: Op[]; redraw: number; damaged?: boolean }>(
    frame: T,
    board: Board,
    m: Model,
    time: number
  ): T | undefined {
    if (!this.active) return undefined;
    if (!canPlayIntro(m) || frame.damaged) {
      this.active = false;
      this.pausedAt = undefined;
      return undefined;
    }

    const clockTime = this.pausedAt !== undefined ? this.pausedAt : time;
    const elapsed = Math.max(0, clockTime - this.start);
    if (elapsed >= INTRO_DURATION_MS) {
      this.active = false;
      this.pausedAt = undefined;
      return undefined;
    }

    const ops = composeIntroOps(frame.ops, board, elapsed);
    return {
      ...frame,
      ops,
      redraw: this.pausedAt !== undefined ? frame.redraw : 16,
    };
  }
}

function pushToolsPhase(ops: Op[], board: Board, u: number, elapsed: number) {
  const { w, h, night } = board;
  const cx = w * 0.5;
  const cy = h * 0.5;

  let headerAlpha = 0;
  let headerDy = 0;
  if (elapsed < 320) {
    const p = easeOutCubic(elapsed / 320);
    headerAlpha = lerp(0.25, 1, p);
    headerDy = lerp(7 * u, 0, p);
  } else if (elapsed <= 1080) {
    headerAlpha = 1;
  } else if (elapsed < 1380) {
    const p = easeInCubic((elapsed - 1080) / 300);
    headerAlpha = 1 - p;
    headerDy = -5 * u * p;
  }

  let groupAlpha = 0;
  let groupDy = 0;
  if (elapsed >= 80 && elapsed < 400) {
    const p = easeOutCubic((elapsed - 80) / 320);
    groupAlpha = p;
    groupDy = lerp(6 * u, 0, p);
  } else if (elapsed >= 400 && elapsed <= 1080) {
    groupAlpha = 1;
  } else if (elapsed > 1080 && elapsed < 1380) {
    const p = easeInCubic((elapsed - 1080) / 300);
    groupAlpha = 1 - p;
    groupDy = -5 * u * p;
  }

  const showIcons = typeof __QILU_PREVIEW_ICONS__ !== 'undefined' && __QILU_PREVIEW_ICONS__;
  const accentHex = night ? NIGHT_ACCENT : DAY_ACCENT;
  const inkHex = night ? IVORY : DAY_INK;
  const goldHex = night ? NIGHT_GOLD : DAY_GOLD;

  if (headerAlpha > 0.004) {
    const hy = cy - (showIcons ? 125 : 36) * u + headerDy;
    ops.push([2, cx, hy, 140 * u, 18 * u, '制作工具', mulHexAlpha(accentHex, headerAlpha), 1]);
    const dotSize = 4 * u;
    const dotCol = mulHexAlpha(goldHex, headerAlpha);
    const rayW = Math.min(92 * u, w * 0.14);
    const rayH = 3.5 * u;
    for (const dir of [-1, 1]) {
      ops.push([0, cx + dir * 60 * u - dotSize / 2, hy - dotSize / 2, dotSize, dotSize, dotCol, dotSize / 2]);
      const rayX = dir < 0 ? cx - 72 * u - rayW : cx + 72 * u;
      ops.push([1, rayX, hy - rayH / 2, rayW, rayH, 'gold-ray.png', clamp(0.85 * headerAlpha), 0]);
    }
  }

  if (groupAlpha > 0.004) {
    const colGap = Math.min(224 * u, w * 0.3);
    const maxByGap = (colGap * 0.88) / (136 * u);
    const maxByEdge = Math.max(0.25, (cx - colGap - 8 * u) / (88 * u));
    const iconScale = clamp(Math.min(1, maxByGap, maxByEdge), 0.25, 1);
    const iconY = cy - 4 * u + groupDy;
    const labelY = cy + (showIcons ? 98 : 24) * u + groupDy;
    const labelSize = (showIcons ? 20 * iconScale : 26) * u;
    const labelW = Math.max(32, Math.min(colGap * 0.86, (cx - colGap - 6 * u) * 2));
    const inkCol = mulHexAlpha(inkHex, groupAlpha);
    const alpha = clamp(groupAlpha);

    for (let i = 0; i < TOOLS.length; i++) {
      const tool = TOOLS[i];
      const colX = cx + (i - 1) * colGap;
      if (showIcons) {
        const side = tool.size * u * iconScale;
        const tex = night ? tool.nightTex : tool.dayTex;
        ops.push([1, colX - side / 2, iconY - side / 2, side, side, tex, alpha, 0]);
      }
      ops.push([2, colX, labelY, labelW, labelSize, tool.label, inkCol, 0]);
    }
  }
}

function composeIntroOps(baseOps: Op[], board: Board, elapsed: number): Op[] {
  const { w, h, bounds: full, night } = board;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const u = clamp(Math.min(w / 1180, h / 700), 0.52, 1.25);
  const logoElapsed = elapsed - TOOLS_DURATION_MS;

  const titleName = night ? 'night.png' : 'day.png';
  const titleIdx = baseOps.findIndex((op) => op[0] === 1 && op[5] === titleName);
  const titleTarget = titleIdx >= 0 ? baseOps[titleIdx] : undefined;

  const out: Op[] = [];
  if (baseOps.length > 0) {
    out.push(baseOps[0]);
  }

  // Soft atmospheric parchment / ink-teal veil continuous across both intro phases,
  // gently boosted during the tools phase for icon legibility and eased back before phase 2.
  const washIn = elapsed < 220 ? lerp(0.76, 1, easeOutCubic(elapsed / 220)) : 1;
  const washOut = logoElapsed > 1120 ? 1 - easeInOutCubic((logoElapsed - 1120) / 520) : 1;
  const washFactor = clamp(washIn * washOut);
  const toolsWashBoost =
    elapsed < 1080 ? 1 : elapsed < 1380 ? 1 - easeInOutCubic((elapsed - 1080) / 300) : 0;
  if (washFactor > 0.004) {
    const veilAlpha = ((night ? 0.38 : 0.34) + (night ? 0.14 : 0.12) * toolsWashBoost) * washFactor;
    out.push([0, full.x, full.y, full.w, full.h, mulHexAlpha(night ? NIGHT_VEIL : DAY_VEIL, veilAlpha), 0]);
    const washW = Math.min(full.w * 0.94, 960 * u);
    const washH = Math.min(full.h * 0.9, 620 * u);
    const washAlpha = clamp(((night ? 0.84 : 0.82) + (night ? 0.12 : 0.14) * toolsWashBoost) * washFactor);
    out.push([
      1,
      cx - washW / 2,
      cy - 6 * u - washH / 2,
      washW,
      washH,
      (night ? 'ink' : 'paper') + '-wash.png',
      washAlpha,
      0,
    ]);
  }

  if (logoElapsed < 0) {
    pushToolsPhase(out, board, u, elapsed);
    return out;
  }

  // Fade in the lobby UI only after the calligraphy title has already settled at its target y.
  const menuAlpha = logoElapsed > 1440 ? easeOutCubic((logoElapsed - 1440) / 240) : 0;
  if (menuAlpha > 0.004) {
    for (let i = 1; i < baseOps.length; i++) {
      if (i === titleIdx) continue;
      const faded = withAlpha(baseOps[i], menuAlpha);
      if (faded) out.push(faded);
    }
  }

  // Emblem (logo.png): fades in, settles, and exits cleanly before the title glides upward.
  let logoAlpha = 0;
  let logoDy = 0;
  let logoScale = 1;
  if (logoElapsed < 380) {
    const p = easeOutCubic(logoElapsed / 380);
    logoAlpha = p;
    logoDy = lerp(11 * u, -3.5 * u, p);
    logoScale = lerp(0.95, 1, p);
  } else if (logoElapsed < 760) {
    const p = easeInOutSine((logoElapsed - 380) / 380);
    logoAlpha = 1;
    logoDy = lerp(-3.5 * u, 0, p);
  } else if (logoElapsed <= 980) {
    logoAlpha = 1;
  } else if (logoElapsed < 1180) {
    const p = easeInCubic((logoElapsed - 980) / 200);
    logoAlpha = 1 - p;
    logoDy = -10 * u * p;
    logoScale = lerp(1, 0.96, p);
  }
  if (logoAlpha > 0.004) {
    const size = 166 * u * logoScale;
    const ly = cy - 64 * u + logoDy;
    out.push([1, cx - size / 2, ly - size / 2, size, size, 'logo.png', clamp(logoAlpha), 0]);
  }

  // Calligraphy title (day.png / night.png): emerges, holds, then glides to its lobby target by 1430ms.
  const heroW = 368 * u;
  const heroH = 105 * u;
  const heroX = cx - heroW / 2;
  const heroY = cy + 36 * u;

  let titleAlpha = 0;
  let tx = heroX;
  let ty = heroY;
  let tw = heroW;
  let th = heroH;

  if (logoElapsed >= 200 && logoElapsed < 600) {
    const p = easeOutCubic((logoElapsed - 200) / 400);
    const s = lerp(0.97, 1, p);
    titleAlpha = p;
    tw = heroW * s;
    th = heroH * s;
    tx = cx - tw / 2;
    ty = heroY + (heroH - th) / 2 + lerp(10 * u, 0, p);
  } else if (logoElapsed >= 600 && logoElapsed <= 1140) {
    titleAlpha = 1;
  } else if (logoElapsed > 1140) {
    const p = easeInOutCubic((logoElapsed - 1140) / 290);
    if (titleTarget && titleTarget[0] === 1) {
      titleAlpha = 1;
      tx = lerp(heroX, titleTarget[1], p);
      ty = lerp(heroY, titleTarget[2], p);
      tw = lerp(heroW, titleTarget[3], p);
      th = lerp(heroH, titleTarget[4], p);
    } else {
      titleAlpha = 1 - p;
    }
  }
  if (titleAlpha > 0.004) {
    out.push([1, tx, ty, tw, th, titleName, clamp(titleAlpha), 0]);
  }

  // Small vermilion seal "齐鲁" to the right of the calligraphy title; exits before 1280ms.
  let stampAlpha = 0;
  let stampDy = 0;
  let stampScale = 1;
  if (logoElapsed >= 500 && logoElapsed < 740) {
    const p = easeOutCubic((logoElapsed - 500) / 240);
    stampAlpha = p;
    stampDy = lerp(-7 * u, 0, p);
    stampScale = lerp(1.08, 1, p);
  } else if (logoElapsed >= 740 && logoElapsed <= 980) {
    stampAlpha = 1;
  } else if (logoElapsed > 980 && logoElapsed < 1180) {
    const p = easeInCubic((logoElapsed - 980) / 200);
    stampAlpha = 1 - p;
    stampDy = -4 * u * p;
  }
  if (stampAlpha > 0.004) {
    const stampSize = 25 * u * stampScale;
    const stampX = heroX + heroW + 20 * u;
    const stampY = heroY + heroH * 0.56 + stampDy;
    pushStamp(out, stampX, stampY, '齐鲁', stampSize, stampAlpha);
  }

  return out;
}
