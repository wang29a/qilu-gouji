import { RANK_LABELS, type PlayerTableView, type PublicGameEvent } from '@gouji/shared';
import { LANDING_CONTACT, landing, springLift } from '../../web/src/experimental/motion.js';
import { tableCues } from '../../web/src/experimental/tableCues.js';
import { marksFor, seatInk } from '../../web/src/components/Table/ink.js';
import type { Board, Op } from './paint.js';

type Point = { x: number; y: number };
type Layer = (ops: Op[], p: number) => void;
type Effect = { start: number; duration: number; draw: Layer };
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
  const weather = b.portrait ? 12 : 18;
  const night = scene === 1;
  const size = Math.min(b.w, b.h);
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
      [0.169, 0.736],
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
  for (let i = 0; i < weather; i++) {
    const z = 0.43 + (i % 5) * 0.15;
    const f = (i * 0.357 + t * (scene === 3 ? 0.102 : 0.067) * z) % 1;
    const px = ((0.18 + i * 0.618) % 1) * b.w + Math.sin(i + t * 0.72) * size * 0.044 + f * size * 0.09;
    const py = f * b.h * 0.86,
      s = size * (night ? 0.019 : 0.026) * z;
    if (scene === 2) continue;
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

function offset(box: Box, shift: Shift | undefined, now: number) {
  if (!shift) return { dx: 0, dy: 0, velocity: 0, lift: box.lift };
  const age = Math.max(0, now - shift.at);
  const p = 1 - ease(age / 205);
  const { lift, velocity } = springLift(shift.lift, shift.velocity, box.lift, age / 1000);
  return { dx: shift.dx * p, dy: shift.dy * p + box.lift - lift, lift, velocity };
}

// The timeline holds paint data only. Times are absolute so a slow GPU skips
// intermediate poses rather than queuing gestures, saves or extra bot turns.
export class Timeline {
  private dealAt = -Infinity;
  private effects: Effect[] = [];
  private shifts = new Map<number, Shift>();
  private incoming?: { at: number; duration: number; draw: Layer; id: number };
  private collect?: Effect;
  private origin = 0;
  private active = false;
  private previousScene?: { image: Op; at: number };
  private settleAt = -Infinity;
  private reset() {
    this.effects = [];
    this.shifts.clear();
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
    const was = old.handBoxes;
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
    const prev = old.trick,
      next = b.trick;
    if (prev?.cards[0].id === next?.cards[0].id) return;
    const m = b.metrics!;
    this.incoming = undefined;
    if (prev) {
      const cards = old.ops.slice(prev.start, prev.start + prev.cards.length);
      const to = next ? m.trickCenter : m.seatPos[prev.seat];
      this.collect = {
        start: now,
        duration: next ? 146 : 259,
        draw: (out, p) => {
          const u = p * p,
            k = 1 - 0.81 * u;
          for (const card of cards) {
            const a = center(card);
            sprite(
              out,
              card[5],
              lerp(a.x, to.x, u),
              lerp(a.y, to.y, u) - 16 * Math.sin(π * p),
              card[3] * k,
              card[4] * k,
              1 - u,
              0.14 * u
            );
          }
        },
      };
    }
    if (!next) return;
    const physics = landing(next.cards, next.burn);
    const targets = b.ops.slice(next.start, next.start + next.cards.length);
    const dealSeat = m.seatPos[next.seat];
    const duration = (physics.duration + physics.spread) * 1000;
    const starts = next.cards.map((c) => {
      const src = next.seat === 0 ? old.handBoxes.find((x) => x.id === c.id) : undefined;
      if (!src) return { ...dealSeat, width: m.seatW * 0.32, height: undefined };
      const p = offset(src, this.shifts.get(c.id), now);
      return {
        x: src.x + src.width / 2 + p.dx,
        y: src.y + src.height / 2 + p.dy,
        width: src.width,
        height: src.height,
      };
    });
    this.incoming = {
      id: next.cards[0].id,
      at: now,
      duration,
      draw: (out, progress) => {
        targets.forEach((op, i) => {
          const a = starts[i],
            z = center(op);
          const wait = (physics.spread * i) / Math.max(1, targets.length - 1);
          const p = clamp((duration * 0.001 * progress - wait) / physics.duration);
          const fly = clamp(p / LANDING_CONTACT),
            u = 1 - (1 - fly) ** 2,
            bounce = Math.sin(π * clamp((p - LANDING_CONTACT) / (1 - LANDING_CONTACT)));
          const x = lerp(a.x, z.x, u),
            y =
              lerp(a.y, z.y, u) - Math.sin(π * fly) * physics.arc * Math.min(250, Math.hypot(z.x - a.x, z.y - a.y));
          const w = lerp(a.width, op[3], u) * (1 + physics.press * bounce);
          const h = lerp(a.height ?? (op[4] * a.width) / op[3], op[4], u) * (1 - physics.press * bounce * 0.8);
          sprite(
            out,
            op[5],
            x,
            y,
            w,
            h,
            next.seat === 0 ? 1 : clamp(fly * 4),
            (1 - u) * Math.max(-0.34, Math.min(0.34, (z.x - a.x) * 0.00076))
          );
          if (bounce > 0) sprite(out, 'gold-ray.png', z.x, z.y + op[4] * 0.49, op[3] * 1.64, 10, 0.68 * bounce);
        });
      },
    };
  }
  private rules(b: Board, now: number, before: PlayerTableView, after: PlayerTableView, events: PublicGameEvent[]) {
    const marks = events.flatMap(marksFor);
    const m = b.metrics!,
      k = b.portrait ? 0.72 : 1;
    const queue = (duration: number, draw: Layer, wait = 0) =>
      this.effects.push({ start: now + wait, duration, draw });
    const badge = (seat: number, file: string, label = '', color = 'FFF2D2') => {
      const pos = m.seatPos[seat];
      const dx = seat === 3 ? 0 : (pos.x > m.width * 0.5 ? -1 : 1) * (m.seatW * 0.43);
      const y = pos.y + m.seatH * 0.27;
      queue(
        835,
        (out, p) => {
          const size = k * (1 + 0.36 * (1 - ease(p * 5)) - 0.06 * Math.sin(π * clamp(p * 6)));
          const yy = y - k * 10 * p;
          sprite(out, file, pos.x + dx, yy, 77 * size, 44 * size, fade(p), label ? 0 : -0.093);
          if (label && p > 0.035 && p < 0.93) out.push([2, pos.x + dx, yy, 65 * size, 19 * size, label, color, 1]);
        },
        65
      );
    };
    for (let seat = 0; seat < 6; seat++) {
      const seal = seatInk(marks, seat);
      if (seal) badge(seat, 'stamp-' + seal.main + '.png');
    }
    const cues = tableCues(before, after, marks);
    for (const c of cues) {
      if ('from' in c) {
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
          queue(wind ? 670 : 458, (out, p) => {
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
          });
        }
      } else if (!seatInk(marks, c.seat)) {
        if (c.kind === 'rank') badge(c.seat, 'seal-button.png', RANK_LABELS[c.rank]);
        if (c.kind === 'yield' || c.kind === 'seal')
          badge(c.seat, 'dark-button.png', c.kind === 'yield' ? '让牌' : '够死');
      }
    }
    for (const e of events) {
      if (e.type === 'BURN_STARTED') {
        const a = m.seatPos[e.burner],
          z = m.trickCenter;
        queue(485, (out, p) => {
          const q = ease(p * 1.35);
          sprite(
            out,
            'brush.png',
            lerp(a.x, z.x, q),
            lerp(a.y, z.y, q),
            k * 280 * q,
            k * 69,
            fade(p),
            e.counter ? 0.27 : -0.25
          );
          if (e.counter) sprite(out, 'gold-ray.png', z.x, z.y, k * 340, k * 18, fade(p), -0.28);
        });
      }
    }
    // A burst of accelerated AI turns can never accumulate an unbounded queue.
    this.effects = this.effects.slice(-12);
  }
  private opening(out: Op[], b: Board, age: number) {
    const m = b.metrics!,
      a = m.trickCenter;
    for (let i = 0; i < 6; i++) {
      const p = clamp((age - i * 48) / 339);
      if (!p || p === 1) continue;
      const z = m.seatPos[(i + 1) % 6],
        u = ease(p),
        w = m.seatW * (0.36 + 0.16 * Math.sin(π * p));
      sprite(
        out,
        'back.png',
        lerp(a.x, z.x, u),
        lerp(a.y, z.y, u) - m.seatH * 0.4 * Math.sin(π * p),
        w,
        w * 1.42,
        fade(p),
        p * 0.48 - 0.24
      );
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
    const age = now - this.dealAt;
    const dealing = age < 1020 && !!b.metrics;
    if (this.collect && now >= this.collect.start + this.collect.duration) this.collect = undefined;
    if (this.incoming && now >= this.incoming.at + this.incoming.duration) this.incoming = undefined;
    this.effects = this.effects.filter((e) => now < e.start + e.duration);
    for (const [id, shift] of this.shifts) if (now - shift.at >= 230) this.shifts.delete(id);
    const motion =
      dealing || this.previousScene || this.collect || this.incoming || this.effects.length || this.shifts.size;
    const settle = clamp((now - this.settleAt) / 265);
    if (b.dialogStart >= 0 && settle === 1) return { ops: b.ops, redraw: 0 };
    const first = b.trick?.start ?? b.cardOps[0]?.start ?? b.ops.length;
    for (let i = 1; i < first; i++) ops.push(b.ops[i]);
    if (this.collect) this.collect.draw(ops, clamp((now - this.collect.start) / this.collect.duration));
    if (dealing) this.opening(ops, b, age);
    if (b.trick && this.incoming?.id === b.trick.cards[0].id) {
      this.incoming.draw(ops, clamp((now - this.incoming.at) / this.incoming.duration));
    } else if (b.trick) for (let j = 0; j < b.trick.cards.length; j++) ops.push(b.ops[first + j]);
    for (let i = first + (b.trick?.cards.length ?? 0); i < (b.cardOps[0]?.start ?? b.ops.length); i++)
      ops.push(b.ops[i]);
    for (let i = 0; i < b.handBoxes.length; i++) {
      const c = b.handBoxes[i],
        { start, end } = b.cardOps[i];
      if (dealing) {
        const p = clamp((age - 95 - (i / Math.max(1, b.handBoxes.length - 1)) * 695) / 220);
        if (p === 0) continue;
        if (p < 1) {
          const img = b.ops[start + (b.ops[start][0] === 0 ? 1 : 0)];
          const u = ease(p),
            k = 0.83 + 0.17 * u;
          sprite(
            ops,
            img[5],
            c.x + c.width * 0.5 + (1 - u) * c.width * 0.45,
            c.y + c.height * 0.5 + (1 - u) * c.height * 0.92,
            c.width * k,
            c.height * k,
            clamp(p * 3),
            0.21 * (1 - u)
          );
          continue;
        }
      }
      const shift = this.shifts.get(c.id);
      const { dx, dy } = offset(c, shift, now);
      for (let j = start; j < end; j++) {
        const op = b.ops[j];
        if (shift) {
          const n: Op = [...op];
          n[1] += dx;
          n[2] += dy;
          ops.push(n);
        } else ops.push(op);
      }
    }
    for (const e of this.effects) if (now >= e.start) e.draw(ops, (now - e.start) / e.duration);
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
