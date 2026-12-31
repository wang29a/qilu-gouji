import { isNightScene, sceneIds } from '@gouji/table/scenes';
import { portraitAt, portraitGesture, windSeconds, type Gesture } from '@gouji/table/portrait';
import { RANK_LABELS, type PlayerTableView, type PublicGameEvent } from '@gouji/shared';
import { combatEase, DEAL_SECONDS, PACKET_INTERVAL, dealDelay, packetAt, dealAt, launch, landingAura, auraAt, LANDING_CONTACT, flightAt, flightDelay, landing, springLift } from '@gouji/table/motion';
import { parryAt, parrySeconds, stampPose } from '@gouji/table/impact';
import { tableCues } from '@gouji/table/tableCues';
import { marksFor, seatInk } from '@gouji/table/ink';
import type { Board, Op } from './paint.js';
import { luanChanMode } from './luanChan.js';

type Point = { x: number; y: number };
type Layer = (ops: Op[], p: number) => void;
type Effect = { start: number; duration: number; draw: Layer; under?: boolean };
type Shift = {
  at: number;
  dx: number;
  dy: number;
  lift: number;
  velocity: number;
  delay?: number;
  duration?: number;
};
type Box = Board['handBoxes'][number];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (p: number) => 1 - (1 - clamp(p)) ** 3;
const fade = (p: number) => clamp(p * 10) * clamp((1 - p) * 4);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const center = (o: Op) => ({ x: o[1] + o[3] / 2, y: o[2] + o[4] / 2 });
const π = Math.PI;
const PRIMARY_SHIMMER_MS = 600;
const INK_BLOOM_MS = 380;
const TURN_MS = 300;
const TURN_OUT_MS = 135;
const TURN_IN_MS = 150;
const LUAN_CHAN_MS = 1050;
const LUAN_CHAN_LEAD_MS = 70;
const LUAN_CHAN_LAND_MS = 160;
const LUAN_CHAN_MOUNTAIN_MS = 600;
function sprite(out: Op[], file: string, x: number, y: number, w: number, h: number, opacity = 1, angle = 0) {
  if (opacity > 0.005 && w > 0 && h > 0) out.push([1, x - w / 2, y - h / 2, w, h, file, clamp(opacity), angle]);
}
function withAlpha(op: Op, alpha: number): Op {
  const a = clamp(alpha);
  if (op[0] === 1) return [1, op[1], op[2], op[3], op[4], op[5], clamp(op[6] * a), op[7] ?? 0];
  if (op[0] === 0) {
    const raw = op[5];
    const base = raw.length === 8 ? parseInt(raw.slice(0, 2), 16) / 255 : 1;
    const rgb = raw.length === 8 ? raw.slice(2) : raw;
    const hex = Math.round(255 * clamp(base * a))
      .toString(16)
      .padStart(2, '0');
    return [0, op[1], op[2], op[3], op[4], hex + rgb, op[6]];
  }
  return [...op];
}
function transformOp(op: Op, cx: number, cy: number, scale: number, dx: number, dy: number): Op {
  if (scale === 1 && dx === 0 && dy === 0) return op;
  if (op[0] === 2) {
    return [2, cx + (op[1] - cx) * scale + dx, cy + (op[2] - cy) * scale + dy, op[3] * scale, op[4] * scale, op[5], op[6], op[7]];
  }
  const x = cx + (op[1] - cx) * scale + dx;
  const y = cy + (op[2] - cy) * scale + dy;
  const w = op[3] * scale;
  const h = op[4] * scale;
  return op[0] === 0 ? [0, x, y, w, h, op[5], op[6] * scale] : [1, x, y, w, h, op[5], op[6], op[7] ?? 0];
}
function restyleFrame(geom: Op, source: Op, alpha: number): Op | undefined {
  if (geom[0] === 1 && source[0] === 1) {
    return withAlpha([1, geom[1], geom[2], geom[3], geom[4], source[5], source[6], geom[7] ?? 0], alpha);
  }
  if (geom[0] === 0 && source[0] === 0) {
    return withAlpha([0, geom[1], geom[2], geom[3], geom[4], source[5], geom[6]], alpha);
  }
  return undefined;
}
function perimeterPoint(w: number, h: number, horizontal: boolean | undefined, u: number) {
  const hw = horizontal ? w / 2 + 1 : w / 2;
  const hh = horizontal ? h / 2 + 1 : h / 2;
  const bx = horizontal ? Math.min(5, hh * 0.25) : w * (9 / 88);
  const by = horizontal ? Math.min(5, hh * 0.25) : h * (9 / 108);
  const pts: readonly [number, number][] = [
    [0, -hh],
    [hw - bx, -hh],
    [hw, -hh + by],
    [hw, hh - by],
    [hw - bx, hh],
    [0, hh],
  ];
  const lens: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    lens.push(l);
    total += l;
  }
  let target = clamp(u) * total;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const f = lens[i] > 0 ? clamp(target / lens[i]) : 0;
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      return { x: lerp(x0, x1, f), y: lerp(y0, y1, f), angle: Math.atan2(y1 - y0, x1 - x0) };
    }
    target -= lens[i];
  }
  return { x: 0, y: hh, angle: π };
}

// Anchor light and mist to the actual cover crop, including cutouts.
function landscape(ops: Op[], b: Board, scene: number, t: number) {
  const [, left, top, w, h] = b.ops[0];
  const x = (u: number) => left + w * u,
    y = (v: number) => top + h * v;
  // Keep fewer ambient flecks under an active hand than in the open lobby.
  const weather = b.metrics ? (b.portrait ? 8 : 12) : b.portrait ? 12 : 18;
  const night = isNightScene(sceneIds[scene]);
  const size = Math.min(b.w, b.h);
  // Use the Pixi landscape's 425 × 239 art grid. Omit landmarks outside the cover crop.
  const onScene = (file: string, u: number, v: number, sw: number, sh: number, alpha: number, a = 0) => {
    const xx = x(u / 425),
      yy = y(v / 239),
      width = (w * sw) / 425,
      height = (h * sh) / 239;
    const r = (Math.max(width, height) + Math.abs(Math.sin(a)) * Math.min(width, height)) / 2;
    const bounds = b.bounds;
    if (xx + r < bounds.x || xx - r > bounds.x + bounds.w || yy + r < bounds.y || yy - r > bounds.y + bounds.h)
      return;
    sprite(ops, file + '.png', xx, yy, width, height, alpha, a);
  };
  const sea = scene === 2,
    lake = scene === 0;
  const gust = (0.5 + 0.5 * Math.sin(t * 0.57)) ** 4;
  if (night || sea)
    for (let i = 0; i < 3; i++) {
      const px = night ? 94 + 99 * Math.sin(t * 0.12 + i * 0.38) : ((t * 3.5 + i * 215) % 680) - 125;
      onScene(
        night ? 'blue-mist' : 'mist',
        px,
        night ? 51 + i * 7 : 22 + i * 6,
        132 + i * 31,
        15 + i * 5,
        (night ? 0.55 : 0.44) + 0.09 * Math.sin(t * 0.08 + i)
      );
    }
  if (night) {
    const bob = 0.53 * Math.sin(t * 1.7),
      a = 0.023 * Math.sin(t * 1.3);
    onScene('boat', 74.5 + 6 * a, 178 + bob, 41, 16, 1, a);
    onScene('glow', 88, 176 + bob + 13 * a, 10, 11, 0.6 + 0.17 * Math.sin(6.3 * t) + 0.1 * Math.sin(11 * t));
  }
  if (sea || lake)
    for (let i = 0; i < 3; i++) {
      const u = ((t + 3) % 22) / 12;
      if (u > 1) continue;
      const wing = 0.57 + 0.42 * Math.sin(t * (lake ? 10 : 4.5) + i);
      onScene(
        lake ? 'bird' : 'gull',
        u * 510 - 25 - i * 10,
        (sea ? 94 : 121) - 17 * Math.sin(4 * u) + i * 3.4 + 2 * Math.sin(t * 1.6 + i),
        7 + i,
        4 * wing,
        0.88 * Math.sin(u * π),
        -0.1 * Math.cos(4 * u)
      );
    }
  if (lake) {
    for (const [px, py, l] of [
      [81, 13, 65],
      [89, 9, 51],
      [119, 10, 62],
      [148, 2, 35],
      [37, 71, 63],
      [365, 50, 38],
      [374, 52, 32],
    ]) {
      const a = -0.05 + (0.045 + 0.08 * gust) * Math.sin(t * 1.43 + px * 0.11);
      onScene('willow', px - (Math.sin(a) * l) / 2, py + (Math.cos(a) * l) / 2, 14, l, px > 300 ? 0.44 : 0.72, a);
    }
    for (let i = 0; i < 4; i++) {
      const u = (t / 6 + i * 0.25) % 1,
        f = clamp(u / 0.69),
        px = 294 + i * 22 + 13 * Math.sin(f * 6 + i),
        py = 129 + i * 9;
      onScene('petal', px, py - 62 * (1 - f), 6, 3.8, Math.sin(u * π), 5 * f);
      const ring = clamp((u - 0.69) / 0.31);
      onScene('wake', px, py, 26 * ring, 5 * ring, 0.84 * Math.sin(π * ring));
    }
  }
  if (sea || night)
    for (let i = 0; i < 7; i++) {
      const u = (t * 0.32 + i * 0.31) % 1;
      onScene(
        sea ? 'ripple' : 'gold-ray',
        sea ? 40 + i * 12 - u * 10 : 64 + i * 4,
        sea ? 162 + i * 6 + u * 6 : 183 + u * 4,
        (sea ? 19 : 8) * (0.6 + u),
        2.5,
        (sea ? 0.8 : 0.49) * Math.sin(π * u),
        sea ? 0.22 : 0
      );
    }
  if (scene === 4) {
    for (let i = 0; i < 3; i++)
      onScene('glow', 380 + i * 14, 94, 24, 30, 0.46 + 0.08 * Math.sin(3 * t + i) + 0.08 * Math.sin(t * 0.13));
    for (let i = 0; i < 9; i++) {
      const u = (t / 8 + i * 0.021) % 1;
      if (u < 0.37)
        onScene('snowflake', 360 + ((i * 17) % 62) + 7 * u, 73 + u * u * 420, 2.4, 2.8, Math.sin(π * u * 2.7));
    }
  }
  if (scene === 3) onScene('glow', 95, 39, 357, 265, 0.18 + 0.07 * Math.sin(t * 0.16) + gust * 0.12);
  for (let i = 0; i < 2; i++) {
    sprite(
      ops,
      'mist.png',
      b.w * (0.47 + 0.26 * Math.sin(t * 0.102 + i * π)),
      y(0.425 + 0.064 * i),
      b.w * 0.87,
      h * 0.12,
      night ? 0.095 : 0.18
    );
  }
  if (night) {
    sprite(ops, 'glow.png', x(0.219), y(0.252), h * 0.43, h * 0.43, 0.14 + 0.059 * Math.sin(t * 0.87));
    for (const [u, v] of [
      [0.924, 0.485],
      [0.902, 0.542],
    ]) {
      sprite(
        ops,
        'glow.png',
        x(u),
        y(v),
        size * 0.1,
        size * 0.1,
        0.61 + 0.15 * Math.sin(t * 4 + u * 41) + 0.09 * Math.sin(7 * t)
      );
    }
  }
  for (let i = 0; i < weather; i++) {
    const phase = t * (1.2 + (i % 3) * 0.28) + i * 3.8,
      r = (Math.sin(phase) + 1) / 2;
    const u = (i * 0.618 + 0.17) % 1;
    const v = 0.57 + ((i * 17) % 19) * 0.018;
    const sun = night && i % 2 === 0;
    const px = sun ? x(0.205) + Math.cos(i * 12) * size * 0.06 : b.w * u;
    sprite(
      ops,
      sun ? 'gold-ray.png' : 'ripple.png',
      px + size * 0.022 * Math.cos(phase * 0.7),
      y(v),
      size * (0.034 + 0.108 * r),
      size * 0.007,
      (sun ? 0.48 : 0.37) * r
    );
  }
  if (sea) return;
  for (let i = 0; i < weather; i++) {
    const z = 0.43 + (i % 5) * 0.15;
    const f = (i * 0.357 + t * (scene === 3 ? 0.102 : 0.067) * z) % 1;
    const px =
      ((0.18 + i * 0.618) % 1) * b.w +
      Math.sin(i + t * 0.72) * size * 0.044 +
      f * size * (scene === 3 ? 0.29 + gust * 0.2 : 0.09);
    const py = f * b.h * 0.86,
      s = size * (night ? 0.019 : 0.026) * z;
    const file = ['petal.png', 'glow.png', '', 'leaf.png', 'snowflake.png'][scene];
    const angle = Math.sin(i + t * 1.8) * 1.02;
    sprite(
      ops,
      file,
      px,
      night ? b.h * 0.87 - py : py,
      s,
      night || scene === 4 ? s : s * 0.53,
      fade(f) * (night ? 0.56 + 0.31 * angle : 0.91),
      angle
    );
  }
}

function offset(box: Box, shift: Shift | undefined, now: number, hover = 0) {
  if (!shift) return { dx: 0, dy: -hover, velocity: 0, lift: box.lift + hover };
  const age = Math.max(0, now - shift.at);
  const moveAge = Math.max(0, age - (shift.delay ?? 0));
  const p = 1 - ease(moveAge / (shift.duration ?? 205));
  const { lift, velocity } = springLift(shift.lift, shift.velocity, box.lift + hover, age / 1000);
  return { dx: shift.dx * p, dy: shift.dy * p + box.lift - lift, lift, velocity };
}

// The timeline holds paint data only. Times are absolute so a slow GPU skips
// intermediate poses rather than queuing gestures, saves or extra bot turns.
export class Timeline {
  private dimAt = -Infinity;
  private dimFrom = 0;
  private dealAt = -Infinity;
  private effects: Effect[] = [];
  private gesture?: Gesture & { at: number };
  private shifts = new Map<number, Shift>();
  private incoming?: { at: number; duration: number; draw: Layer; id: number };
  private collect?: Effect;
  private origin = 0;
  private active = false;
  private previousScene?: { image: Op; at: number };
  private settleAt = -Infinity;
  sealAt = -Infinity;
  private over?: number;
  private fan = new Map<number, number>();
  private spread = new Map<number, number>();
  private turnAt = -Infinity;
  private spotFrom?: Point;
  private turn?: {
    at: number;
    from: number;
    to: number;
    fromFrame: Op;
    fromZoom: number;
    toPrevFrame: Op;
    toPrevZoom: number;
  };
  private primaryShimmerAt = -Infinity;
  private inkBloom?: { at: number; x: number; y: number };
  private luanChanPlayedMatch = '';
  private luanChan?: { matchId: string; start: number; duration: number };
  startPrimaryShimmer(now: number) {
    if (!this.active) return;
    this.primaryShimmerAt = now;
  }
  clearPrimaryShimmer() {
    this.primaryShimmerAt = -Infinity;
  }
  primaryShimmer(
    out: Op[],
    btn: { x: number; y: number; w: number; h: number; scale: number; night: boolean },
    now: number,
    dy: number
  ) {
    if (!this.active || this.primaryShimmerAt === -Infinity) return false;
    const age = now - this.primaryShimmerAt;
    if (age < 0 || age >= PRIMARY_SHIMMER_MS) {
      if (age >= PRIMARY_SHIMMER_MS) this.primaryShimmerAt = -Infinity;
      return false;
    }
    const p = age / PRIMARY_SHIMMER_MS;
    const u = p * p * (3 - 2 * p);
    const env = Math.sin(π * p) ** 0.75;
    const wave = Math.max(0, (u - 0.58) / 0.42);
    const sx = btn.x + btn.w * lerp(0.15, 0.87, u);
    const sy = btn.y + dy + btn.h * (0.755 + 0.012 * Math.sin(u * π) - 0.095 * wave * wave);
    const tilt = -0.04 - 0.14 * wave * wave;
    const sw = btn.w * 0.24;
    const sh = btn.h * 0.26;
    sprite(out, 'home-primary-shimmer.png', sx, sy, sw, sh, (btn.night ? 0.86 : 0.78) * env, tilt);
    sprite(
      out,
      'gold-ray.png',
      sx - btn.w * 0.035,
      sy + btn.h * 0.015,
      btn.w * 0.15,
      3.2 * btn.scale,
      (btn.night ? 0.44 : 0.36) * env,
      tilt
    );
    for (let i = 0; i < 4; i++) {
      const trail = (i + 1) * 0.026;
      const mx = sx - btn.w * trail;
      const my = sy + Math.sin(u * 9 + i * 2.1) * btn.h * 0.045;
      const sz = (3.8 + (3 - i) * 0.8) * btn.scale;
      sprite(out, 'glow.png', mx, my, sz, sz, (0.50 - i * 0.09) * env);
    }
    return true;
  }
  private setHover(b: Board, now: number, next?: number) {
    if (next === this.over) return;
    const focus = b.handBoxes.find(c => c.id === next);
    const fan = new Map<number, number>();
    const spread = new Map<number, number>();
    for (const box of b.handBoxes) {
      const id = box.id;
      if (focus && box.rank === focus.rank && !box.locked && box.lift <= focus.lift)
        fan.set(id, b.metrics!.lift * (id === next ? .48 : .24));
      if (!fan.has(id) && !this.fan.has(id)) continue;
      if (focus && fan.has(id) && focus.row === box.row)
        spread.set(id, Math.max(-5, Math.min(5, (box.order-focus.order)*2.4)));
      const off = offset(box, this.shifts.get(id), now, this.fan.get(id));
      this.shifts.set(id, {
        at: now,
        dx: off.dx + (this.spread.get(id) ?? 0) - (spread.get(id) ?? 0),
        dy: off.dy + off.lift - box.lift,
        lift: off.lift,
        velocity: off.velocity,
      });
    }
    this.fan = fan;
    this.spread = spread;
    this.over = next;
  }
  hover(b: Board, x: number, y: number, now: number, selected: Set<number>) {
    if (!this.active || b.mobile || !b.metrics || b.dialogStart >= 0 || now - this.dealAt < DEAL_SECONDS * 1000) return;
    const key = b.hit(x, y);
    const id = key.startsWith('card') ? Number(key.slice(4)) : undefined;
    const card = b.handBoxes.find((c) => c.id === id && !c.locked && !selected.has(c.id));
    this.setHover(b, now, card?.id);
  }
  private reset() {
    this.fan.clear();
    this.spread.clear();
    this.over = undefined;
    this.spotFrom = undefined;
    this.turnAt = -Infinity;
    this.turn = undefined;
    this.effects = [];
    this.gesture = undefined;
    this.shifts.clear();
    this.dimAt = -Infinity;
    this.dealAt = -Infinity;
    this.incoming = undefined;
    this.collect = undefined;
    this.previousScene = undefined;
    this.sealAt = -Infinity;
    this.settleAt = -Infinity;
    this.primaryShimmerAt = -Infinity;
    this.inkBloom = undefined;
    this.luanChan = undefined;
  }
  bind(
    b: Board,
    old: Board,
    type: string,
    now: number,
    enabled: boolean,
    deal: boolean,
    before: PlayerTableView | undefined,
    view: PlayerTableView | undefined,
    events: PublicGameEvent[]
  ) {
    if (!this.origin) this.origin = now;
    this.active = enabled;
    if (!enabled || type === 'load' || type === 'resize' || deal || Boolean(b.metrics) !== Boolean(old.metrics))
      this.reset();
    if (!enabled) return;
    if (deal) this.dealAt = now;
    if (!old.metrics && old.dialogStart < 0 && b.metrics && b.dialogStart < 0) {
      const primary = old.lobbyButtons.find((item) => item.primary);
      if (primary) {
        this.inkBloom = { at: now, x: primary.x + primary.w * 0.5, y: primary.y + primary.h * 0.5 };
      }
    }
    if (type === 'down') this.dealAt = -Infinity;
    if (type === 'down' || before || type.startsWith('key:')) this.setHover(old, now);
    if (
      b.focus &&
      old.focus &&
      old.metrics &&
      b.focus.actor !== old.focus.actor &&
      before &&
      !deal &&
      type !== 'resize' &&
      b.dialogStart < 0 &&
      !view?.settlement
    ) {
      const from = old.focus.actor;
      const to = b.focus.actor;
      this.spotFrom = b.metrics?.seatPos[from] ?? old.metrics.seatPos[from];
      this.turnAt = now;
      const oldFrom = old.portraits[from];
      const oldTo = old.portraits[to];
      if (oldFrom && oldTo && old.ops[oldFrom.start] && old.ops[oldTo.start]) {
        this.turn = {
          at: now,
          from,
          to,
          fromFrame: [...old.ops[oldFrom.start]],
          fromZoom: oldFrom.zoom,
          toPrevFrame: [...old.ops[oldTo.start]],
          toPrevZoom: oldTo.zoom,
        };
      } else {
        this.turn = undefined;
      }
    }
    if (type !== 'resize' && old.ops.length && old.ops[0][5] !== b.ops[0][5]) {
      this.reset();
      this.previousScene = { image: old.ops[0], at: now };
    }
    if (!b.metrics || !view || deal || type === 'resize') return;
    if (view.settlement) {
      if (before) {
        this.reset();
        this.settleAt = now;
      }
      return;
    }
    if (
      b.dialogStart >= 0 ||
      !luanChanMode(view) ||
      (this.luanChan && (this.luanChan.matchId !== view.matchId || now >= this.luanChan.start + this.luanChan.duration))
    ) {
      this.luanChan = undefined;
    }
    if (!old.metrics) return;
    if (b.dim !== old.dim) {
      this.dimFrom = lerp(this.dimFrom, old.dim, combatEase((now - this.dimAt) / 1000));
      this.dimAt = now;
    }
    const was = old.confirmation?.hand ?? old.handBoxes;
    if (before) {
      this.play(b, old, now);
      this.rules(b, now, before, view, events);
    }
    const selfPlayed = Boolean(before && events.some((e) => e.type === 'CARDS_PLAYED' && e.seat === view.viewerSeat));
    const remainingIds = selfPlayed ? new Set(b.handBoxes.map((c) => c.id)) : undefined;
    const removed = remainingIds ? was.filter((c) => !remainingIds.has(c.id)) : [];
    const gapDist = new Map<number, number>();
    let minGapDist = Infinity;
    if (removed.length) {
      for (const card of b.handBoxes) {
        const prev = was.find((x) => x.id === card.id);
        if (!prev || (prev.x === card.x && prev.baseY === card.baseY)) continue;
        let best = Infinity;
        for (const r of removed) {
          const d = Math.hypot(prev.x - r.x, (prev.baseY - r.baseY) * 1.6);
          if (d < best) best = d;
        }
        gapDist.set(card.id, best);
        if (best < minGapDist) minGapDist = best;
      }
    }
    for (const card of b.handBoxes) {
      const prev = was.find((x) => x.id === card.id);
      if (!prev || (prev.x === card.x && prev.baseY === card.baseY && prev.lift === card.lift)) continue;
      const pos = offset(prev, this.shifts.get(card.id), now);
      const dist = gapDist.get(card.id);
      const units = dist === undefined ? 0 : Math.max(0, dist - minGapDist) / Math.max(1, prev.width * 0.35);
      const delay = dist === undefined ? undefined : 32 * (1 - Math.exp(-units / 5));
      const duration = delay === undefined ? undefined : 205 - delay * 0.35;
      this.shifts.set(card.id, {
        at: now,
        dx: prev.x + pos.dx - card.x,
        dy: prev.y + pos.dy + pos.lift - card.baseY,
        lift: pos.lift,
        velocity: pos.velocity,
        delay,
        duration,
      });
    }
  }
  private play(b: Board, old: Board, now: number) {
    const prev = old.confirmation?.trick ?? old.trick,
      next = b.trick;
    if (prev?.cards[0].id === next?.cards[0].id) return;
    const m = b.metrics!;
    this.incoming = undefined;
    if (prev) {
      const cards = old.ops.slice(prev.start, prev.start + prev.cards.length);
      const to = next ? m.trickCenter : m.seatPos[prev.seat];
      this.collect = {
        start: now,
        duration: next ? 146 : 280,
        draw: (out, p) => {
          const { ease: u, arc } = flightAt(p, 0),
            k = 1 - 0.66 * u;
          for (const card of cards) {
            const a = center(card);
            sprite(
              out,
              card[5],
              lerp(a.x, to.x, u),
              lerp(a.y, to.y, u) - 14 * arc,
              card[3] * k,
              card[4] * k,
              clamp(1 - p * 1.1),
              0.08 * (1 - u)
            );
          }
        },
      };
    }
    if (!next) return;
    const physics = landing(next.cards, next.burn, b.mobile);
    const targets = b.ops.slice(next.start, next.start + next.cards.length);
    const dealSeat = m.seatPos[next.seat];
    const duration = (physics.duration + physics.spread) * 1000;
    const hand = old.confirmation?.hand ?? old.handBoxes;
    const starts = next.cards.map((c, i) => {
      const src = next.seat === 0 ? hand.find((x) => x.id === c.id) : undefined;
      const pos = src && offset(src, this.shifts.get(c.id), now);
      const x = src && pos ? src.x + src.width / 2 + pos.dx : dealSeat.x;
      const y = src && pos ? src.y + src.height / 2 + pos.dy : dealSeat.y;
      const target = targets[i];
      const { c: column, rowCols } = next.pile.at(i);
      const to = center(target);
      const launchPose = launch(next.seat === 0, next.burn, x - to.x, column, rowCols, target[4], physics.arc);
      // A long cross-table throw needs a taller arc than a short drop from the top seat.
      const lift = b.mobile ? Math.min(60, Math.abs(to.x - x) * physics.arc, Math.max(0, y - target[4] * 0.4)) : launchPose.lift;
      return { x, y, ...launchPose, lift, src };
    });
    if (next.gouji || next.burn) {
      const aura = landingAura(next.burn);
      const { x, y } = m.trickCenter;
      const k = Math.min(1, m.trickCenter.maxW / aura.maxW);
      this.effects.push({
        start: now + physics.duration * LANDING_CONTACT * 1000, duration: aura.duration * 1000, under: true,
        draw: (out, p) => {
          const { scale, alpha } = auraAt(p);
          sprite(out, next.burn ? 'ember.png' : 'glow.png', x, y - 8, aura.maxW * scale * k,
            aura.maxH * scale * k, aura.baseAlpha * alpha);
        },
      });
    }
    this.incoming = {
      id: next.cards[0].id,
      at: now,
      duration,
      draw: (out, progress) => {
        targets.forEach((op, i) => {
          const a = starts[i],
            z = center(op);
          const wait = flightDelay(physics.spread, i, targets.length);
          const p = clamp((duration * 0.001 * progress - wait) / physics.duration);
          const source = b.mobile ? a.src : undefined;
          if (!p && !source) return;
          const { ease: quick, fly, bounce, arc, scale: settled } = flightAt(p, physics.press);
          const u = b.mobile ? fly * fly * (3 - 2 * fly) : quick;
          const x = lerp(a.x, z.x, u), y = lerp(a.y, z.y, u) - arc * a.lift;
          const width = source?.width ?? op[3] * a.fromScale;
          const height = source?.height ?? op[4] * a.fromScale;
          const w = lerp(width, op[3], u) * (b.mobile ? 1 + physics.press * bounce : settled);
          const h = lerp(height, op[4], u) * settled;
          const alpha = source ? 1 : clamp(p * (b.mobile ? 8 : 4.5));
          const shade = Math.round(50 * alpha).toString(16).padStart(2, '0') + '031416';
          out.push([0, x - w * 0.46 + next.shadowDx, y - h * 0.46 + 4.5 + arc * a.lift * 0.4,
            w * 0.92, h * 0.92, shade, w * 0.07]);
          sprite(out, op[5], x, y, w, h, alpha, a.tilt * (source ? arc : 1 - u));
          if (bounce > 0) {
            sprite(out, 'gold-ray.png', z.x, z.y + op[4] * 0.49, op[3] * 1.64, 10, 0.68 * bounce);
            if (i === targets.length - 1)
              sprite(
                out,
                'wake.png',
                m.trickCenter.x,
                z.y + op[4] * 0.38,
                Math.min(m.trickCenter.maxW, op[3] * (targets.length + 1)) * (1 + 0.55 * bounce),
                20 + bounce * 8,
                bounce * (0.23 + 0.29 * physics.weight)
              );
          }
        });
      },
    };
  }
  private rules(b: Board, now: number, before: PlayerTableView, after: PlayerTableView, events: PublicGameEvent[]) {
    const marks = events.flatMap(marksFor);
    const m = b.metrics!,
      k = b.portrait ? 0.72 : 1;
    const drop = b.trick;
    const contact = drop && events.some(e => e.type === 'CARDS_PLAYED')
      ? landing(drop.cards, drop.burn, b.mobile).duration * LANDING_CONTACT * 1000 : 0;
    const queue = (duration: number, draw: Layer, wait = 0, under = false) =>
      this.effects.push({ start: now + wait, duration, draw, under });
    const badge = (seat: number, file: string, label = '', color = 'FFF2D2') => {
      const pos = m.seatPos[seat];
      const { dx, dy, scale } = stampPose(m, seat);
      queue(
        835,
        (out, p) => {
          const size = scale * (1 + 0.36 * (1 - ease(p * 5)) - 0.06 * Math.sin(π * clamp(p * 6)));
          const yy = pos.y + dy - scale * 7 * p;
          sprite(out, file, pos.x + dx, yy, 77 * size, 44 * size, fade(p), label ? 0 : -0.093);
          if (label && p > 0.035 && p < 0.93) out.push([2, pos.x + dx, yy, 65 * size, 19 * size, label, color, 1]);
        },
        Math.max(0, contact - 54)
      );
    };
    for (let seat = 0; seat < 6; seat++) {
      const seal = seatInk(marks, seat);
      if (seal) badge(seat, 'stamp-' + seal.main + '.png');
    }
    const cues = tableCues(before, after, marks);
    const gesture = portraitGesture(after, marks, cues, contact / 1000);
    this.gesture = gesture && { ...gesture, at: now };
    for (const c of cues) {
      if (c.kind === 'parry') {
        if (!drop) continue;
        const { cx, topY, totalH, maxRowW } = drop.pile;
        const room = Math.max(0, (m.trickCenter.maxW - maxRowW) / 2);
        queue(parrySeconds * 1000, (out, p) => {
          const f = parryAt(p, maxRowW, totalH, room);
          const y = topY + totalH / 2;
          for (const side of [-1, 1]) {
            const angle = side === 1 ? f.angle : π + f.angle;
            sprite(out, 'brush.png', cx + side * f.x, y + side * f.y, f.w, f.h, f.alpha, angle);
            sprite(out, 'gold-ray.png', cx + side * f.x, y + side * f.y, f.w * 1.26, f.h * 0.32, f.alpha, angle);
            for (const spark of f.sparks) {
              sprite(out, 'gold-ray.png', cx + side * spark.x, y + spark.y,
                spark.length, spark.length * 0.26, f.alpha, side * spark.angle);
            }
          }
        }, contact, true);
      } else if ('from' in c) {
        const a = m.seatPos[c.from],
          z = m.seatPos[c.to];
        const ang = Math.atan2(z.y - a.y, z.x - a.x);
        const dist = Math.hypot(z.x - a.x, z.y - a.y);
        if (c.kind === 'tribute' || c.kind === 'return') {
          queue(510, (out, p) => {
            const u = p * p * (3 - 2 * p),
              x = lerp(a.x, z.x, u),
              y = lerp(a.y, z.y, u) - Math.min(m.height * 0.14, dist * 0.22) * Math.sin(p * π);
            sprite(out, 'glow.png', x, y, 112 * k, 112 * k, fade(p) * 0.65);
            sprite(out, 'back.png', x, y, 46 * k, 66 * k, fade(p), 0.3 * Math.sin(π * 2 * p));
          });
        } else {
          const wind = c.kind === 'wind';
          queue(
            wind ? windSeconds * 1000 : 458,
            (out, p) => {
              const file = wind ? 'breeze.png' : 'gold-ray.png';
              if (!wind) sprite(out, file, (a.x + z.x) / 2, (a.y + z.y) / 2, dist, 9 * k, fade(p) * 0.7, ang);
              for (let i = 0; i < (wind ? 7 : 1); i++) {
                const u = clamp(p * 1.36 - i * 0.057),
                  arc = wind ? Math.sin(π * u) * k * 62 : 0;
                const x = lerp(a.x, z.x, u) - arc * Math.sin(ang),
                  y = lerp(a.y, z.y, u) + arc * Math.cos(ang);
                sprite(out, file, x, y, k * (wind ? 116 : 205), k * 17, fade(u) * 0.8, ang + arc * 0.004);
                if (wind) sprite(out, 'leaf.png', x, y + 12 * Math.sin(i * 7), k * 16, k * 8, fade(u), u * π + i);
              }
            },
            0,
            true
          );
        }
      } else {
        const seal = seatInk(marks, c.seat);
        const haloPriority =
          marks.some((mk) => mk.seat === c.seat && mk.kind === 'head')
            ? 'head'
            : marks.some((mk) => mk.seat === c.seat && mk.kind === 'trapped')
              ? 'trapped'
              : marks.some((mk) => mk.seat === c.seat && mk.kind === 'point')
                ? 'point'
                : undefined;
        if (c.kind === 'point' && haloPriority === 'point') {
          // 开点: gold line from trick center to opener + water ripple + cinnabar-gold lift.
          const pos = m.seatPos[c.seat];
          const from = m.trickCenter;
          const horizontal = c.seat === 3 && m.topSeatHorizontal;
          const w = horizontal ? m.topSeatW : m.seatW, h = horizontal ? m.topSeatH : m.seatH;
          const ang = Math.atan2(pos.y - from.y, pos.x - from.x);
          const dist = Math.hypot(pos.x - from.x, pos.y - from.y);
          queue(620, (out, p) => {
            const u = ease(p), a = fade(p) * (1 - p * 0.72);
            const q = ease(p * 1.45);
            const mx = lerp(from.x, pos.x, q * 0.5), my = lerp(from.y, pos.y, q * 0.5);
            sprite(out, 'stroke.png', mx, my, dist * q * 0.92, 10 * k, a * 0.28, ang);
            sprite(out, 'gold-ray.png', mx, my, dist * q * 0.94, 7 * k, a * 0.88, ang);
            sprite(out, 'wake.png', pos.x, pos.y + h * 0.14, w * (1.2 + u * 0.85), h * (0.42 + u * 0.22), a * 0.62);
            for (const side of [-1, 1]) {
              const x = pos.x + side * w * (0.46 + u * 0.14);
              sprite(out, 'ember.png', x, pos.y, w * 0.48, h * 1.06, a * 0.72);
              for (let i = 0; i < 3; i++) {
                const y = pos.y + h * (0.42 - 0.25 * i - 0.44 * u);
                sprite(out, 'gold-ray.png', x + side * i * 3.5 * k, y, 22 * k, 4.5 * k, a * 0.92, -π / 2 + side * 0.26);
              }
            }
          }, contact, true);
        } else if (c.kind === 'rank' && c.rank === 1 && (!seal || seal.main === 'head')) {
          // 头科: concentric water ripple + gold-line crest + warm cinnabar-gold crown around winner.
          const pos = m.seatPos[c.seat];
          const horizontal = c.seat === 3 && m.topSeatHorizontal;
          const w = horizontal ? m.topSeatW : m.seatW, h = horizontal ? m.topSeatH : m.seatH;
          queue(720, (out, p) => {
            const u = ease(p), a = fade(p) * (1 - p * 0.65);
            sprite(out, 'wake.png', pos.x, pos.y, w * (1.35 + u * 1.15), h * (0.85 + u * 0.55), a * 0.72);
            sprite(out, 'ripple.png', pos.x, pos.y + h * 0.34, w * (1.55 + u * 0.9), 11 * k, a * 0.65);
            sprite(out, 'glow.png', pos.x, pos.y - h * 0.12, w * 1.45, h * 1.35, a * 0.62);
            sprite(out, 'ember.png', pos.x, pos.y - h * 0.24, w * 0.92, h * 0.66, a * 0.45);
            for (let i = -2; i <= 2; i++) {
              const rayAng = -π / 2 + i * 0.36;
              const r = (h * 0.52 + 18 * k * u);
              const rx = pos.x + Math.cos(rayAng) * r * 0.92;
              const ry = pos.y + Math.sin(rayAng) * r * 0.76;
              sprite(out, 'stroke.png', rx, ry, 28 * k, 6 * k, a * 0.26, rayAng);
              sprite(out, 'gold-ray.png', rx, ry, 30 * k, 4.5 * k, a * 0.95, rayAng);
            }
          }, contact, true);
        } else if (c.kind === 'rank' && !seal) {
          const pos = m.seatPos[c.seat];
          const horizontal = c.seat === 3 && m.topSeatHorizontal;
          const w = horizontal ? m.topSeatW : m.seatW, h = horizontal ? m.topSeatH : m.seatH;
          queue(520, (out, p) => {
            const u = ease(p), a = fade(p) * (1 - p);
            for (const side of [-1, 1]) {
              const x = pos.x + side * w * (0.48 + u * 0.14);
              sprite(out, 'glow.png', x, pos.y, w * 0.46, h * 1.0, a * 0.68);
            }
          }, contact, true);
        }
        if (seal) continue;
        if (c.kind === 'rank') badge(c.seat, 'seal-button.png', RANK_LABELS[c.rank]);
        if (c.kind === 'yield' || c.kind === 'lead') {
          // A turn cue is lighter than an achievement. Keep the impression
          // off the name strip and leave the local player's hand unobstructed.
          const pos = m.seatPos[c.seat];
          const side = pos.x > m.width / 2 ? -1 : 1;
          const seatW = c.seat === 3 ? m.topSeatW : m.seatW;
          const small = m.compact || m.portrait;
          const scale = small ? 0.72 : 0.9;
          const x = pos.x + side * (seatW / 2 + (small ? 37 : 27) * scale);
          const y = c.seat === 0 ? m.handArea.y - 23 * scale : pos.y;
          queue(690, (out, p) => {
            const size = scale * (1 + 0.16 * (1 - ease(p * 6)));
            sprite(out, 'stamp-' + c.kind + '.png', x, y - 5 * ease(p), 68 * size, 42 * size, fade(p), -0.07);
          }, 65);
        }
      }
    }
    for (const e of events) {
      if (e.type === 'BURN_STARTED') {
        const a = m.seatPos[e.burner],
          z = m.trickCenter;
        const angle = Math.atan2(z.y - a.y, z.x - a.x);
        const span = Math.min(285, Math.hypot(z.x - a.x, z.y - a.y) + 90) * k;
        const wait = Math.max(0, contact - (e.counter ? 95 : 110));
        queue(
          e.counter ? 580 : 540,
          (out, p) => {
            const q = ease(p * 1.45);
            const alpha = fade(p);
            const sx = lerp(a.x, z.x, q * 0.88), sy = lerp(a.y, z.y, q * 0.88);
            // Ink sweep + cinnabar trail from burner toward trick center.
            sprite(out, 'brush.png', sx, sy, span * q, k * 62, alpha * 0.86, angle);
            sprite(out, 'ember.png', lerp(a.x, z.x, q), lerp(a.y, z.y, q), span * 0.68 * q, k * 42, alpha * 0.62, angle);
            const ring = ease(clamp((p - 0.14) / 0.86));
            sprite(out, 'wake.png', z.x, z.y + 8 * k, (118 + 92 * ring) * k, (32 + 18 * ring) * k, alpha * 0.56);
            if (e.counter) {
              // 反烧: distinct crossed gold-line + ink cleave at trick center.
              for (const offsetAng of [0.46, -0.46]) {
                const ca = angle + π * offsetAng;
                sprite(out, 'stroke.png', z.x, z.y, span * 1.06 * q, k * 14, alpha * 0.34, ca);
                sprite(out, 'gold-ray.png', z.x, z.y, span * 1.12 * q, k * 12, alpha * 0.94, ca);
              }
            }
            for (let j = 0; j < 6; j++) {
              const u = clamp((p - 0.16 - j * 0.028) * 1.75),
                dir = angle + (j - 2.5) * 0.44;
              const radius = (54 + 58 * ease(u)) * k;
              sprite(
                out,
                j % 2 ? 'gold-ray.png' : 'ember.png',
                z.x + radius * Math.cos(dir),
                z.y + radius * Math.sin(dir) + 16 * u * u,
                16 * k,
                6 * k,
                fade(u) * 0.88,
                dir
              );
            }
          },
          wait,
          true
        );
      } else if (e.type === 'MEN_EXECUTED') {
        // 闷三: directional ink lock from trapper -> victim + ink/water-ripple seal at victim.
        const a = m.seatPos[e.bySeat],
          z = m.seatPos[e.victim];
        const ang = Math.atan2(z.y - a.y, z.x - a.x);
        const dist = Math.hypot(z.x - a.x, z.y - a.y);
        const horizontal = e.victim === 3 && m.topSeatHorizontal;
        const vw = horizontal ? m.topSeatW : m.seatW, vh = horizontal ? m.topSeatH : m.seatH;
        queue(
          640,
          (out, p) => {
            const q = ease(p * 1.55);
            const alpha = fade(p);
            const hx = lerp(a.x, z.x, q * 0.65), hy = lerp(a.y, z.y, q * 0.65);
            sprite(out, 'brush.png', hx, hy, Math.min(dist * 0.86, dist * q), 28 * k, alpha * 0.72, ang);
            const hit = ease(clamp((p - 0.16) / 0.84));
            sprite(out, 'stroke.png', z.x, z.y, vw * (1.28 - 0.16 * hit), vh * (1.12 - 0.12 * hit), alpha * 0.52);
            sprite(out, 'wake.png', z.x, z.y + vh * 0.18, vw * (1.1 + hit * 0.85), vh * (0.4 + hit * 0.25), alpha * 0.58);
            sprite(out, 'ember.png', z.x, z.y, vw * 0.92, vh * 0.92, alpha * 0.44 * (1 - hit * 0.5));
          },
          contact,
          true
        );
      }
    }
    if (
      luanChanMode(after) &&
      before.matchId === after.matchId &&
      !before.luanChanActive &&
      this.luanChanPlayedMatch !== after.matchId &&
      events.some((e) => e.type === 'LUAN_CHAN_STARTED')
    ) {
      this.luanChanPlayedMatch = after.matchId;
      this.luanChan = {
        matchId: after.matchId,
        start: now + Math.max(0, contact + LUAN_CHAN_LEAD_MS),
        duration: LUAN_CHAN_MS,
      };
    }
    // A burst of accelerated AI turns can never accumulate an unbounded queue.
    this.effects = this.effects.slice(-12);
  }
  private opening(out: Op[], b: Board, age: number) {
    const m = b.metrics!,
      a = m.trickCenter;
    for (let i = 0; i < 6; i++) {
      const z = i === 0 ? { x: m.handArea.x + m.handArea.w / 2, y: m.handArea.y + 40 } : m.seatPos[i];
      const pose = packetAt(age / 1000 - i * PACKET_INTERVAL, z.x - a.x);
      const w = m.portrait ? 46 : m.compact ? 44 : 64;
      sprite(out, 'back.png', lerp(a.x, z.x, pose.ease), lerp(a.y, z.y, pose.ease) - pose.lift,
        w, Math.round(w * 1.42), pose.alpha, pose.angle);
    }
  }
  sample(b: Board, now: number, scene: number) {
    if (!this.active || !b.ops.length) return { ops: b.ops, redraw: 0 };
    const ops: Op[] = [b.ops[0]];
    if (this.previousScene) {
      const p = clamp((now - this.previousScene.at) / 315);
      const old = this.previousScene.image;
      if (p === 1) this.previousScene = undefined;
      else if (old[0] === 1) ops.push([1, old[1], old[2], old[3], old[4], old[5], 1 - p]);
    }
    landscape(ops, b, scene, (now - this.origin) * 0.001);
    const changingLight = now - this.dimAt < 550;
    if (changingLight) {
      const alpha = lerp(this.dimFrom, b.dim, combatEase((now - this.dimAt) / 1000));
      ops.push(b.veil(alpha));
    }
    const age = now - this.dealAt;
    const dealing = age < DEAL_SECONDS * 1000 && !!b.metrics;
    if (this.collect && now >= this.collect.start + this.collect.duration) this.collect = undefined;
    if (this.incoming && now >= this.incoming.at + this.incoming.duration) this.incoming = undefined;
    if (this.inkBloom && now >= this.inkBloom.at + INK_BLOOM_MS) this.inkBloom = undefined;
    if (this.luanChan && now >= this.luanChan.start + this.luanChan.duration) this.luanChan = undefined;
    this.effects = this.effects.filter((e) => now < e.start + e.duration);
    for (const [id, shift] of this.shifts)
      if (now - shift.at >= Math.max(230, (shift.delay ?? 0) + (shift.duration ?? 205))) this.shifts.delete(id);
    const turnFade = clamp((now - this.turnAt) / 230);
    if (this.turn && (now - this.turn.at >= TURN_MS || now < this.turn.at || b.focus?.actor !== this.turn.to)) {
      this.turn = undefined;
    }
    const turn = !dealing ? this.turn : undefined;
    const turnAge = turn ? now - turn.at : Infinity;
    const turnP = turn ? clamp(turnAge / TURN_MS) : 1;
    const fromPortrait = turn && turnAge < TURN_OUT_MS ? b.portraits[turn.from] : undefined;
    const toPortrait = turn ? b.portraits[turn.to] : undefined;
    const fromOutP = fromPortrait ? clamp(turnAge / TURN_OUT_MS) : 1;
    const fromScale = fromPortrait ? lerp(turn!.fromZoom / fromPortrait.zoom, 1, ease(fromOutP)) : 1;
    const fromFrameAlpha = fromPortrait ? (1 - ease(fromOutP)) ** 1.15 * 0.88 : 0;
    const toScale = toPortrait
      ? toPortrait.horizontal
        ? 1 + 0.022 * Math.sin(π * turnP)
        : lerp(turn!.toPrevZoom / toPortrait.zoom, 1, ease(turnP)) + 0.008 * Math.sin(π * turnP)
      : 1;
    const toInAlpha = toPortrait ? lerp(0.46, 1, ease(clamp(turnAge / TURN_IN_MS))) : 1;
    const g = this.gesture;
    const elapsed = g ? (now - g.at) / 1000 : 0;
    const pose = g && b.metrics && portraitAt(g, elapsed, b.metrics.seatW);
    const portrait = g && b.portraits[g.offset];
    if (g && elapsed >= g.delay + g.duration) this.gesture = undefined;
    const motion =
      this.gesture ||
      changingLight ||
      turnFade < 1 ||
      Boolean(turn) ||
      dealing ||
      this.previousScene ||
      this.collect ||
      this.incoming ||
      this.inkBloom ||
      this.luanChan ||
      this.effects.length ||
      this.shifts.size;
    const settledFor = now - this.settleAt - 265;
    const settle = clamp(1 + settledFor / 265);
    if (b.dialogStart >= 0 && settle === 1) {
      const sealAge = Math.min(settledFor, now - this.sealAt);
      if (!b.newSeal || sealAge >= 220) return { ops: b.ops, redraw: 0 };
      if (sealAge < 0) return { ops: b.ops, redraw: 16 };
      // A single impression after the report settles. The controls never move.
      const { start, count } = b.newSeal;
      const p = sealAge / 220;
      const k = 1 + 0.28 * (1 - p) ** 2 * Math.cos(π * 1.7 * p);
      const stamped = b.ops.slice();
      for (let i = start; i < start + count; i++) {
        const op: Op = [...b.ops[i]];
        // Rectangles start at their corner. Text already uses its center.
        if (op[0] !== 2) {
          op[1] += op[3] * (1-k) / 2;
          op[2] += op[4] * (1-k) / 2;
        }
        op[3] *= k;
        op[4] *= k;
        stamped[i] = op;
      }
      return { ops: stamped, redraw: 16 };
    }
    const first = b.trick?.start ?? b.cardOps[0]?.start ?? b.ops.length;
    const lc = this.luanChan;
    const lcAge = lc ? now - lc.start : Infinity;
    const ban = b.luanChanBanner;
    // The static board already includes the final veil directly after the landscape.
    for (let i = changingLight && b.dim ? 2 : 1; i < first; i++) {
      if (lc && ban && ban.opIndex !== undefined && i >= (ban.landscapeStart ?? ban.opIndex) && i <= ban.opIndex) {
        const op = b.ops[i];
        if (lcAge < 0 || op[0] !== 1) continue;
        if (i === ban.opIndex) {
          const u = ease(lcAge / LUAN_CHAN_LAND_MS);
          const peak = Math.min(1.09, (ban.gapRight - ban.gapLeft) / ban.w, (ban.bottomLimit - ban.topLimit) / ban.h);
          const scale = lerp(peak, 1, u);
          const sw = ban.w * scale, sh = ban.h * scale;
          const sx = Math.max(ban.gapLeft, Math.min(ban.gapRight - sw, ban.x + (ban.w - sw) / 2));
          const sy = Math.max(ban.topLimit, Math.min(ban.bottomLimit - sh, ban.y + (ban.h - sh) / 2));
          ops.push([1, sx, sy, sw, sh, op[5], op[6] * u]);
        } else {
          // Both landscapes ease outwards to their already fitted positions.
          const u = ease(lcAge / LUAN_CHAN_MOUNTAIN_MS);
          const shift = Math.min(10, op[3] * 0.25) * (1 - u);
          const x = op[1] + (i === ban.landscapeStart ? shift : -shift);
          ops.push([1, x, op[2], op[3], op[4], op[5], op[6] * u]);
        }
        continue;
      }
      if (i === b.seatStart && lc && lcAge >= 0 && b.metrics && !dealing) {
        const p = clamp(lcAge / lc.duration);
        const press = Math.sin(π * clamp(p / 0.76));
        if (press > 0.005) {
          const m = b.metrics;
          const full = b.bounds;
          const night = b.night;
          const depth = Math.min(54, b.w * 0.048) * ease(clamp(p / 0.32));
          const cy = m.arena.y + m.arena.h * 0.46;
          const spanH = Math.max(m.arena.h * 0.92, b.h * 0.52);
          const washW = Math.min(168, b.w * 0.145);
          for (const side of [-1, 1]) {
            const edgeX = side === -1 ? full.x : full.x + full.w;
            const px = edgeX - side * (washW * 0.16 + depth);
            sprite(ops, 'ink-wash.png', px, cy, washW, spanH, press * (night ? 0.36 : 0.30));
            sprite(
              ops,
              'ember.png',
              edgeX - side * (washW * 0.10 + depth * 0.8),
              cy,
              washW * 0.74,
              spanH * 0.76,
              press * (night ? 0.32 : 0.27)
            );
          }
        }
      }
      if (i === b.seatStart && b.metrics && b.tension.amount && b.tension.seat !== undefined && !dealing) {
        const pos = b.metrics.seatPos[b.tension.seat], size = b.metrics.seatW;
        if (b.luanChanUrgent) {
          const cycle = ((now * 0.001) % 1.8) / 1.8;
          const b1 = Math.exp(-(((cycle - 0.18) / 0.11) ** 2));
          const b2 = 0.72 * Math.exp(-(((cycle - 0.42) / 0.13) ** 2));
          const pulse = clamp(b1 + b2);
          const scale = 1 + 0.09 * pulse;
          sprite(
            ops,
            'ember.png',
            pos.x,
            pos.y,
            size * 2.5 * scale,
            size * 2.6 * scale,
            b.tension.amount * (0.52 + 0.22 * pulse)
          );
        } else {
          sprite(ops, 'ember.png', pos.x, pos.y, size*2.5, size*2.6, b.tension.amount*(.54+.1*Math.sin(now*.004)));
        }
      }
      if (i === b.seatStart && b.metrics && b.focus && !dealing) {
        const m = b.metrics,
          z = m.seatPos[b.focus.actor],
          a = this.spotFrom ?? z;
        const span = m.seatW * (2.05 + 0.13 * Math.cos((now - this.origin) * 0.004));
        // Cross-fade in place so the turn light never sweeps across the flying cards.
        sprite(ops, 'glow.png', a.x, a.y, span, span, 0.48 * (1 - turnFade));
        sprite(ops, 'glow.png', z.x, z.y, span, span, 0.48 * turnFade);
        if (b.focus.attacker !== undefined) {
          const attacker = m.seatPos[b.focus.attacker];
          sprite(
            ops,
            b.focus.burn ? 'ember.png' : 'glow.png',
            attacker.x,
            attacker.y,
            span * 1.15,
            span * 1.15,
            0.61
          );
        }
      }
      const inGesture = Boolean(pose && portrait && i >= portrait.start && i < portrait.end);
      const dx = inGesture ? pose!.dx : 0;
      const dy = inGesture ? pose!.dy : 0;
      if (fromPortrait && i >= fromPortrait.start && i < fromPortrait.end) {
        const frame = transformOp(b.ops[i], fromPortrait.cx, fromPortrait.cy, fromScale, dx, dy);
        ops.push(frame);
        if (i === fromPortrait.start && fromFrameAlpha > 0.01) {
          const prev = restyleFrame(frame, turn!.fromFrame, fromFrameAlpha);
          if (prev) ops.push(prev);
        }
      } else if (toPortrait && i >= toPortrait.start && i < toPortrait.end) {
        const frame = transformOp(b.ops[i], toPortrait.cx, toPortrait.cy, toScale, dx, dy);
        if (i === toPortrait.start) {
          if (toInAlpha < 0.995) {
            const prev = restyleFrame(frame, turn!.toPrevFrame, 1 - toInAlpha * 0.85);
            if (prev) ops.push(prev);
          }
          ops.push(withAlpha(frame, toInAlpha));
        } else {
          ops.push(frame);
        }
      } else if (inGesture) {
        const op: Op = [...b.ops[i]];
        op[1] += dx;
        op[2] += dy;
        ops.push(op);
      } else ops.push(b.ops[i]);
      if (i === b.seatEnd - 1 && b.focus && b.metrics && !dealing) {
        const m = b.metrics,
          z = m.seatPos[b.focus.actor];
        const horizontal = m.topSeatHorizontal && b.focus.actor === 3;
        const w = horizontal ? m.topSeatW : m.seatW,
          h = horizontal ? m.topSeatH : m.seatH;
        const t = (now - this.origin) * 0.003;
        sprite(ops, 'gold-ray.png', z.x + Math.sin(t) * w * 0.23, z.y + h / 2, w * 0.7, 5, 0.94 * turnFade);
        if (b.focus.actor !== 0 && !horizontal) {
          for (let j = 0; j < 3; j++)
            sprite(
              ops,
              'glow.png',
              z.x - 8 + 8 * j,
              z.y - h / 2 + 6,
              11,
              11,
              (0.56 + 0.43 * Math.sin(t * 2 - j)) * turnFade
            );
        }
        if (toPortrait) {
          const env = clamp(turnP * 7) * (1 - clamp((turnP - 0.62) / 0.38)) ** 1.4;
          if (env > 0.01) {
            const night = b.night;
            const gx = pose && g?.offset === turn!.to ? pose.dx : 0;
            const gy = pose && g?.offset === turn!.to ? pose.dy : 0;
            const cx = toPortrait.cx + gx;
            const cy = toPortrait.cy + gy;
            const fw = toPortrait.w * toScale;
            const fh = toPortrait.h * toScale;
            const u = ease(turnP);
            const pt = perimeterPoint(fw, fh, toPortrait.horizontal, u);
            const tail = u > 0.05 ? perimeterPoint(fw, fh, toPortrait.horizontal, Math.max(0, u - 0.065)) : undefined;
            const rayLen = Math.min(fw, fh) * (toPortrait.horizontal ? 0.34 : 0.38);
            const rayThick = toPortrait.horizontal ? 3.5 : 4.2;
            const dot = toPortrait.horizontal ? 8.5 : 10.5;
            if (turnP < 0.25) {
              const hh = toPortrait.horizontal ? fh / 2 + 1 : fh / 2;
              sprite(ops, 'glow.png', cx, cy - hh, dot * 1.15, dot * 1.15, (night ? 0.42 : 0.34) * (1 - turnP / 0.25));
            }
            for (const side of [-1, 1]) {
              const ang = side === 1 ? pt.angle : π - pt.angle;
              if (tail) {
                const tang = side === 1 ? tail.angle : π - tail.angle;
                sprite(
                  ops,
                  'gold-ray.png',
                  cx + side * tail.x,
                  cy + tail.y,
                  rayLen * 0.62,
                  rayThick * 0.68,
                  (night ? 0.46 : 0.42) * env,
                  tang
                );
              }
              sprite(
                ops,
                'gold-ray.png',
                cx + side * pt.x,
                cy + pt.y,
                rayLen,
                rayThick,
                (night ? 0.92 : 0.88) * env,
                ang
              );
              sprite(ops, 'glow.png', cx + side * pt.x, cy + pt.y, dot, dot, (night ? 0.44 : 0.34) * env);
            }
          }
        }
      }
    }
    for (const e of this.effects) if (e.under && now >= e.start) e.draw(ops, (now - e.start) / e.duration);
    if (this.inkBloom && b.metrics) {
      const p = clamp((now - this.inkBloom.at) / INK_BLOOM_MS);
      const u = ease(p);
      const fadeOut = (1 - p) ** 1.45;
      const size = Math.min(b.w, b.h);
      const ix = lerp(this.inkBloom.x, b.metrics.trickCenter.x, u * 0.45);
      const iy = lerp(this.inkBloom.y, b.metrics.trickCenter.y, u * 0.45);
      sprite(ops, 'ink-wash.png', ix, iy, size * (0.42 + 0.78 * u), size * (0.42 + 0.78 * u), 0.40 * fadeOut);
      sprite(ops, 'pool.png', ix, iy, size * (0.24 + 0.52 * u), size * (0.24 + 0.52 * u), 0.36 * (1 - p) ** 1.7);
      sprite(ops, 'brush.png', ix, iy, size * (0.46 + 0.52 * u), size * (0.13 + 0.07 * u), 0.20 * fadeOut);
      sprite(
        ops,
        'wake.png',
        ix,
        iy,
        size * (0.34 + 0.68 * u),
        size * (0.11 + 0.20 * u),
        0.12 * Math.sin(p * π) * (1 - p * 0.5)
      );
    }
    if (this.collect) this.collect.draw(ops, clamp((now - this.collect.start) / this.collect.duration));
    if (dealing) this.opening(ops, b, age);
    const incoming = b.trick && this.incoming?.id === b.trick.cards[0].id ? this.incoming : undefined;
    const progress = incoming ? clamp((now - incoming.at) / incoming.duration) : 1;
    // The hand and action row must not hide the card leaving the player's fingers.
    const aboveHand = b.mobile && b.trick?.seat === 0;
    if (incoming) {
      if (!aboveHand) incoming.draw(ops, progress);
    } else if (b.trick) {
      ops.push(...b.flightShadows);
      for (let j = 0; j < b.trick.cards.length; j++) ops.push(b.ops[first + j]);
    }
    const afterPile = first + (b.trick?.cards.length ?? 0);
    // Hold the new nameplate until the previous pile has cleared.
    const start = progress < 0.48 ? Math.max(afterPile, b.ownerEnd) : afterPile;
    for (let i = start; i < (b.cardOps[0]?.start ?? b.ops.length); i++) ops.push(b.ops[i]);
    if (b.ready && b.metrics && b.handBoxes.length && !dealing) {
      const area = b.metrics.handArea;
      const top = b.handBoxes[0].baseY;
      sprite(ops,'glow.png',area.x+area.w/2,top+20,area.w*1.25,140,turnFade*.55);
      sprite(ops,'gold-ray.png',area.x+area.w/2,top-3,area.w*.85,10,turnFade*.8);
    }
    for (let i = 0; i < b.handBoxes.length; i++) {
      const c = b.handBoxes[i],
        { start, end } = b.cardOps[i];
      if (dealing) {
        const pose = dealAt(age / 1000 - dealDelay(i, b.handBoxes.length), i);
        if (pose.t === 0) continue;
        if (pose.t < 1) {
          const img = b.ops[start + (b.ops[start][0] === 0 ? 1 : 0)];
          sprite(ops, img[5], c.x + c.width * (0.5 + pose.dx), c.y + c.height * (0.5 + pose.dy),
            c.width * pose.scale, c.height * pose.scale, pose.alpha, pose.angle);
          continue;
        }
      }
      const shift = this.shifts.get(c.id);
      const off = offset(c, shift, now, this.fan.get(c.id));
      const dx = off.dx + (this.spread.get(c.id) ?? 0), dy = off.dy;
      for (let j = start; j < end; j++) {
        const op = b.ops[j];
        if (shift || dx !== 0 || dy !== 0) {
          const n: Op = [...op];
          n[1] += dx;
          n[2] += dy;
          ops.push(n);
        } else ops.push(op);
      }
    }
    if (aboveHand && incoming) incoming.draw(ops, progress);
    for (const e of this.effects) if (!e.under && now >= e.start) e.draw(ops, (now - e.start) / e.duration);
    const tail = b.cardOps[b.cardOps.length - 1]?.end ?? b.ops.length;
    for (let i = tail; i < b.ops.length; i++) ops.push(b.ops[i]);
    if (settle < 1 && b.dialogStart >= 0) {
      const from = ops.length - (b.ops.length - b.dialogStart);
      // The action row stays exactly on its hit regions even on the first frame.
      const shade: Op = [...ops[from]];
      shade[5] =
        Math.round(164 * ease(settle))
          .toString(16)
          .padStart(2, '0') + '00181C';
      ops[from] = shade;
      if (b.newSeal) ops.splice(from + b.newSeal.start - b.dialogStart, b.newSeal.count);
      const panel = ops[from + 1];
      for (let i = from + 3; i < ops.length; i++) {
        const item: Op = [...ops[i]];
        const row = (item[2] - panel[2]) / panel[4];
        if (row < 0.84) {
          item[2] += (1 - ease(settle * 1.55 - row * 0.58)) * panel[4] * 0.039;
          ops[i] = item;
        }
      }
    }
    return { ops, redraw: motion || settle < 1 ? 16 : 85 };
  }
}
