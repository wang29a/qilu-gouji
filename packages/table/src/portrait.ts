import type { PlayerTableView } from '@gouji/shared';
import type { InkMark } from './ink.js';
import { personality, type Trait } from './personality.js';
import type { TableCue } from './tableCues.js';

// Travel time of the lead leaf. The rest of the spray trails behind it.
export const windSeconds = 0.72;
export const windArrival = windSeconds / 1.36;

const gestures = {
  爽快: { peak: 0.08, duration: 0.40, reach: 0.068 },
  沉静: { peak: 0.22, duration: 0.64, reach: 0.036 },
  豪迈: { peak: 0.11, duration: 0.52, reach: 0.074 },
  果断: { peak: 0.075, duration: 0.36, reach: 0.060 },
  洒脱: { peak: 0.17, duration: 0.58, reach: 0.052 },
  机巧: { peak: 0.10, duration: 0.42, reach: 0.048 },
} satisfies Record<Trait, object>;

export type GestureKind = 'signature' | 'duel' | 'cover' | 'wind' | 'parry';
export type Gesture = {
  offset: number;
  delay: number;
  peak: number;
  duration: number;
  reach: number;
  trait: Trait;
  kind: GestureKind;
  targetOffset?: number;
};

const seatVec: readonly [number, number][] = [
  [0, 1],
  [-1, 0.42],
  [-1, -0.38],
  [0, -1],
  [1, -0.38],
  [1, 0.42],
];

// One portrait gets the beat, even if a burn wins first place and a point.
// The offset is relative to this viewer, never an absolute network seat.
export function portraitGesture(view: PlayerTableView, marks: readonly InkMark[],
  cues: readonly TableCue[], contact: number): Gesture | undefined {
  if (view.phase !== 'PLAYING' || view.soloPause?.paused || (view.watchSpeed ?? 1) !== 1) return;
  function gesture(
    seat: number,
    cue: string,
    kind: GestureKind,
    targetSeat?: number,
    reachScale = 1
  ): Gesture | undefined {
    const profile = personality(view.seats[seat]!);
    const offset = (seat - view.viewerSeat + 6) % 6;
    if (!profile || !offset) return;
    const signature = profile.cues.some(c => c === cue);
    const spec = gestures[profile.trait];
    // Lean in with the card. For a wind the receiver moves as the arc arrives.
    const delay = Math.max(0, (cue === 'wind' ? windArrival : contact) - spec.peak);
    const targetOffset = targetSeat === undefined ? undefined : (targetSeat - view.viewerSeat + 6) % 6;
    return {
      ...spec,
      offset,
      delay,
      reach: spec.reach * (signature ? 1.16 : reachScale),
      trait: profile.trait,
      kind,
      targetOffset,
    };
  }
  const windCue = cues.find(c => c.kind === 'wind');
  const windFrom = windCue && 'from' in windCue ? windCue.from : undefined;
  for (const kind of ['head','burn','counter','broken','trap','start','point','wind'] as const) {
    const mark = marks.find(m => m.kind === kind);
    if (mark) {
      return gesture(
        mark.seat,
        kind === 'start' ? 'burn' : kind === 'burn' ? 'success' : kind === 'point' ? 'open' : kind,
        kind === 'wind' ? 'wind' : 'signature',
        kind === 'wind' ? windFrom : undefined
      );
    }
  }
  const last = view.currentTrick.lastPlay;
  if (!last) return;
  if (cues.some(c => c.kind === 'parry')) return gesture(last.seat, 'counter', 'parry');
  const duel = cues.find(c => c.kind === 'duel');
  if (contact && duel && 'to' in duel) return gesture(last.seat, 'duel', 'duel', duel.to, 0.88);
  const cover = cues.find((c): c is Extract<TableCue, { kind: 'cover' }> => c.kind === 'cover');
  if (contact && cover) return gesture(cover.seat, 'counter', 'cover', cover.ally, 0.78);
}

// Ease in and settle once. Never deform the portrait or move a hit target.
export function portraitAt(g: Gesture, age: number, width: number) {
  const t = age - g.delay;
  if (t <= 0 || t >= g.duration) return;
  const rising = t <= g.peak;
  const u = rising ? t / g.peak : (g.duration - t) / (g.duration - g.peak);
  let shape = u * u * (3 - 2 * u);
  if (g.trait === '爽快' || g.trait === '果断') {
    shape = rising ? 1 - (1 - u) ** 2.4 : u * u * (3 - 2 * u);
  } else if (g.trait === '沉静') {
    shape = Math.sin((u * Math.PI) / 2) ** 1.3;
  } else if (g.trait === '豪迈') {
    shape = rising ? Math.sin((u * Math.PI) / 2) : Math.pow(u, 0.82) * (3 - 2 * u) * u;
    shape = Math.min(1, shape);
  } else if (g.trait === '机巧' && !rising) {
    // Nimble quick settle with a subtle second-beat check.
    const r = (t - g.peak) / (g.duration - g.peak);
    shape = Math.max(0, u * u * (3 - 2 * u) + 0.14 * Math.sin(r * Math.PI * 2) * (1 - r));
  }
  const d = Math.min(6.4, width * g.reach) * shape;
  let vx = g.offset === 3 ? 0 : g.offset < 3 ? 1 : -1;
  let vy = g.offset === 3 ? 0.72 : -0.32;
  if (g.targetOffset !== undefined && g.targetOffset !== g.offset) {
    const a = seatVec[g.offset]!;
    const b = seatVec[g.targetOffset]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len, ty = dy / len;
    if (g.offset === 3 && g.targetOffset === 0) {
      vx = 0;
      vy = 0.86;
    } else {
      const blend = g.kind === 'duel' ? 0.68 : g.kind === 'wind' ? 0.45 : 0.35;
      vx = vx * (1 - blend) + tx * blend;
      vy = vy * (1 - blend) + ty * blend;
    }
  }
  const p = t / g.duration;
  const sway = g.trait === '洒脱' && g.offset !== 3 ? Math.sin(p * Math.PI * 2) * d * 0.18 : 0;
  const lift = g.trait === '豪迈' && g.offset !== 3 ? -0.18 * d : 0;
  return { dx: d * vx, dy: d * vy + sway + lift };
}
