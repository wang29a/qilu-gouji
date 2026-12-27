import type { Card } from '@gouji/shared';

// Exact damped spring, independent of the idle/active frame rate. Velocity
// survives mid-gesture reversals so the card never jumps under the finger.
export function springLift(value: number, velocity: number, target: number, dt: number) {
  const d = value - target;
  const w = 28;
  const decay = 25;
  const c = Math.cos(w * dt);
  const s = Math.sin(w * dt);
  const k = Math.exp(-decay * dt);
  const offset = k * (d * c + (velocity + decay * d) * s / w);
  const speed = k * (velocity * c - (velocity * decay + d * (w * w + decay * decay)) * s / w);
  if (Math.abs(offset) < 0.08 && Math.abs(speed) < 4) return { lift: target, velocity: 0 };
  return { lift: Math.max(-1, target + offset), velocity: speed };
}

export const LANDING_CONTACT = 0.82;

export function landing(cards: readonly Card[], burn: boolean) {
  const pair = cards.length === 2 && cards.every(c => c.rank === 'BJ' || c.rank === 'SJ');
  const weight = pair ? 1 : Math.min(1, (cards.length - 1) / 5);
  return {
    weight,
    duration: burn ? 0.40 : pair ? 0.26 : 0.255 + 0.087 * weight,
    spread: pair ? 0 : Math.min(0.105, 0.019 * (cards.length - 1)),
    arc: pair ? 0.13 : 0.31 - 0.10 * weight,
    press: 0.016 + 0.046 * weight,
  };
}
