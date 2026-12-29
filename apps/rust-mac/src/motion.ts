import { RANK_LABELS, type PlayerTableView, type PublicGameEvent } from '@gouji/shared';
import { combatEase, DEAL_SECONDS, PACKET_INTERVAL, dealDelay, packetAt, dealAt, launch, landingAura, auraAt, LANDING_CONTACT, flightAt, flightDelay, landing, springLift } from '@gouji/table/motion';
import { parryAt, parrySeconds, stampPose } from '@gouji/table/impact';
import { tableCues } from '@gouji/table/tableCues';
import { marksFor, seatInk } from '@gouji/table/ink';
import type { Board, Op } from './paint.js';

type Point = { x: number; y: number };
type Layer = (ops: Op[], p: number) => void;
type Effect = { start: number; duration: number; draw: Layer; under?: boolean };
type Shift = { at: number; dx: number; dy: number; lift: number; velocity: number };
type Box = Board['handBoxes'][number];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (p: number) => 1 - (1 - clamp(p)) ** 3;
const fade = (p: number) => clamp(p * 10) * clamp((1 - p) * 4);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const center = (o: Op) => ({ x: o[1] + o[3] / 2, y: o[2] + o[4] / 2 });
const π = Math.PI;
function sprite(out: Op[], file: string, x: number, y: number, w: number, h: number, opacity = 1, angle = 0) {
  if (opacity > 0.005 && w > 0 && h > 0) out.push([1, x - w / 2, y - h / 2, w, h, file, clamp(opacity), angle]);
}

// Anchor light and mist to the actual cover crop, including cutouts.
function landscape(ops: Op[], b: Board, scene: number, t: number) {
  const [, left, top, w, h] = b.ops[0];
  const x = (u: number) => left + w * u,
    y = (v: number) => top + h * v;
  // Keep fewer ambient flecks under an active hand than in the open lobby.
  const weather = b.metrics ? (b.portrait ? 8 : 12) : b.portrait ? 12 : 18;
  const night = scene === 1;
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
  const p = 1 - ease(age / 205);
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
  private shifts = new Map<number, Shift>();
  private incoming?: { at: number; duration: number; draw: Layer; id: number };
  private collect?: Effect;
  private origin = 0;
  private active = false;
  private previousScene?: { image: Op; at: number };
  private settleAt = -Infinity;
  private over?: number;
  private turnAt = -Infinity;
  private spotFrom?: Point;
  private setHover(b: Board, now: number, next?: number) {
    if (next === this.over) return;
    for (const id of [this.over, next]) {
      if (id === undefined) continue;
      const box = b.handBoxes.find((c) => c.id === id);
      if (!box) continue;
      const off = offset(box, this.shifts.get(id), now, this.over === id ? b.metrics!.lift * 0.42 : 0);
      this.shifts.set(id, {
        at: now,
        dx: off.dx,
        dy: off.dy + off.lift - box.lift,
        lift: off.lift,
        velocity: off.velocity,
      });
    }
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
    this.over = undefined;
    this.spotFrom = undefined;
    this.turnAt = -Infinity;
    this.effects = [];
    this.shifts.clear();
    this.dimAt = -Infinity;
    this.dealAt = -Infinity;
    this.incoming = undefined;
    this.collect = undefined;
    this.previousScene = undefined;
    this.settleAt = -Infinity;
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
    if (type === 'down') this.dealAt = -Infinity;
    if (type === 'down' || before || type.startsWith('key:')) this.setHover(old, now);
    if (b.focus && old.focus && old.metrics && b.focus.actor !== old.focus.actor && before) {
      this.spotFrom = old.metrics.seatPos[old.focus.actor];
      this.turnAt = now;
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
    for (const card of b.handBoxes) {
      const prev = was.find((x) => x.id === card.id);
      if (!prev || (prev.x === card.x && prev.baseY === card.baseY && prev.lift === card.lift)) continue;
      const pos = offset(prev, this.shifts.get(card.id), now);
      this.shifts.set(card.id, {
        at: now,
        dx: prev.x + pos.dx - card.x,
        dy: prev.y + pos.dy + pos.lift - card.baseY,
        lift: pos.lift,
        velocity: pos.velocity,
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
            wind ? 670 : 458,
            (out, p) => {
              const file = wind ? 'breeze.png' : 'gold-ray.png';
              if (!wind) sprite(out, file, (a.x + z.x) / 2, (a.y + z.y) / 2, dist, 9 * k, fade(p) * 0.7, ang);
              for (let i = 0; i < (wind ? 7 : 1); i++) {
                const u = clamp(p * 1.34 - i * 0.057),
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
        if (c.kind === 'point' || (c.kind === 'rank' && (!seal || seal.main === 'head'))) {
          const pos = m.seatPos[c.seat];
          const horizontal = c.seat === 3 && m.topSeatHorizontal;
          const w = horizontal ? m.topSeatW : m.seatW, h = horizontal ? m.topSeatH : m.seatH;
          const opening = c.kind === 'point';
          queue(560, (out, p) => {
            const u = ease(p), a = fade(p) * (1 - p);
            for (const side of [-1, 1]) {
              const x = pos.x + side * w * (0.48 + u * 0.15);
              sprite(out, opening ? 'ember.png' : 'glow.png', x, pos.y, w * 0.54, h * 1.14, a * 0.8);
              for (let i = 0; i < 3; i++) {
                const y = pos.y + h * (0.44 - 0.26 * i - 0.47 * u);
                sprite(out, 'gold-ray.png', x + side * i * 4 * k, y, 22 * k, 5 * k, a, -π / 2 + side * 0.28);
              }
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
        const span = Math.min(300, Math.hypot(z.x - a.x, z.y - a.y) + 110) * k;
        queue(
          485,
          (out, p) => {
            const q = ease(p * 1.35);
            sprite(out, 'brush.png', lerp(a.x, z.x, q), lerp(a.y, z.y, q), span * q, k * 69, fade(p), angle);
            if (e.counter) sprite(out, 'gold-ray.png', z.x, z.y, span * 1.18, k * 18, fade(p), angle + π * 0.46);
            for (let j = 0; j < 7; j++) {
              const u = clamp((p - 0.18 - j * 0.026) * 1.7),
                dir = angle + (j - 3) * 0.52;
              const radius = (65 + 68 * ease(u)) * k;
              sprite(
                out,
                j % 2 ? 'glow.png' : 'ember.png',
                z.x + radius * Math.cos(dir),
                z.y + radius * Math.sin(dir) + 22 * u * u,
                18 * k,
                7 * k,
                fade(u),
                dir
              );
            }
          },
          0,
          true
        );
      }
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
    this.effects = this.effects.filter((e) => now < e.start + e.duration);
    for (const [id, shift] of this.shifts) if (now - shift.at >= 230) this.shifts.delete(id);
    const turnFade = clamp((now - this.turnAt) / 230);
    const motion =
      changingLight ||
      turnFade < 1 ||
      dealing ||
      this.previousScene ||
      this.collect ||
      this.incoming ||
      this.effects.length ||
      this.shifts.size;
    const settledFor = now - this.settleAt - 265;
    const settle = clamp(1 + settledFor / 265);
    if (b.dialogStart >= 0 && settle === 1) {
      if (!b.newSeal || settledFor >= 220) return { ops: b.ops, redraw: 0 };
      // A single impression after the report settles. The controls never move.
      const { start, count } = b.newSeal;
      const p = settledFor / 220;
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
    // The static board already includes the final veil directly after the landscape.
    for (let i = changingLight && b.dim ? 2 : 1; i < first; i++) {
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
      ops.push(b.ops[i]);
      if (i === b.seatEnd - 1 && b.focus && b.metrics && !dealing) {
        const m = b.metrics,
          z = m.seatPos[b.focus.actor];
        const horizontal = m.topSeatHorizontal && b.focus.actor === 3;
        const w = horizontal ? m.topSeatW : m.seatW,
          h = horizontal ? m.topSeatH : m.seatH;
        const t = (now - this.origin) * 0.003;
        sprite(ops, 'gold-ray.png', z.x + Math.sin(t) * w * 0.23, z.y + h / 2, w * 0.7, 5, 0.94);
        if (b.focus.actor !== 0 && !horizontal) {
          for (let j = 0; j < 3; j++)
            sprite(ops, 'glow.png', z.x - 8 + 8 * j, z.y - h / 2 + 6, 11, 11, 0.56 + 0.43 * Math.sin(t * 2 - j));
        }
      }
    }
    for (const e of this.effects) if (e.under && now >= e.start) e.draw(ops, (now - e.start) / e.duration);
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
      const { dx, dy } = offset(c, shift, now, this.over === c.id ? b.metrics!.lift * 0.42 : 0);
      for (let j = start; j < end; j++) {
        const op = b.ops[j];
        if (shift || dy !== 0) {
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
