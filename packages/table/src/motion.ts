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

export function landing(cards: readonly Card[], burn: boolean, mobile = false) {
  const pair = cards.length === 2 && cards.every(c => c.rank === 'BJ' || c.rank === 'SJ');
  const weight = pair ? 1 : Math.min(1, (cards.length - 1) / 5);
  return {
    weight,
    // Give the phone enough visible travel even at the 30 fps cap.
    duration: (burn ? 0.40 : pair ? 0.26 : 0.255 + 0.087 * weight) + (mobile ? 0.105 : 0),
    spread: pair ? 0 : Math.min(0.105, 0.019 * (cards.length - 1)),
    arc: pair ? 0.13 : 0.31 - 0.10 * weight,
    press: 0.016 + 0.046 * weight,
  };
}

// Both clocks sample the same normalized trajectory. Hosts supply dimensions,
// shadow offsets and their own visual effects at the contact frame.
export function flightAt(progress: number, press: number) {
  const p = Math.max(0, Math.min(1, progress));
  const fly = Math.min(1, p / LANDING_CONTACT);
  const arc = fly === 1 ? 0 : Math.sin(Math.PI * fly);
  const bounce = p <= LANDING_CONTACT || p === 1
    ? 0
    : Math.sin(Math.PI * (p - LANDING_CONTACT) / (1 - LANDING_CONTACT));
  return { ease: 1 - (1 - p) ** 3.2, fly, arc, bounce, scale: 1 - press * bounce };
}

export function flightDelay(spread: number, index: number, count: number) {
  return spread * index / Math.max(1, count - 1);
}

// Seconds throughout. Both hosts sample absolute phase, so a skipped frame
// doesn't push the last card or the landing effect back by another frame.
export const DEAL_SECONDS = 1.4;
export const PACKET_INTERVAL = 0.022;
export function dealDelay(order: number, count: number) {
  return 0.26 + order * Math.min(0.025, 0.84 / Math.max(1, count - 1));
}

export function packetAt(age: number, dx: number) {
  const t = Math.min(1, Math.max(0, age / 0.42));
  const arc = Math.sin(t * Math.PI);
  return { t, ease: 1 - (1 - t) ** 3, lift: 18 * arc, angle: Math.sign(dx) * 0.2 * arc,
    alpha: Math.min(1, t / 0.15, (1 - t) / 0.25) };
}

export function dealAt(age: number, order: number) {
  const t = Math.min(1, Math.max(0, age / 0.24));
  const tail = (1 - t) ** 3;
  return { t, dx: 0.34 * tail, dy: -0.2 * tail, scale: 1 - 0.12 * tail,
    angle: (0.16 - (order % 3) * 0.045) * tail - Math.sin(t * Math.PI) * 0.027,
    alpha: Math.min(1, t * 4) };
}

export function launch(self: boolean, burn: boolean, dx: number, column: number, columns: number, height: number, arc: number) {
  return {
    fromScale: self ? 0.92 : 0.54,
    tilt: Math.sign(dx) * (burn ? 0.19 : 0.09) + (column - (columns - 1) * 0.5) * 0.02,
    lift: Math.min(38, height * arc),
  };
}

export function landingAura(burn: boolean) {
  return { duration: burn ? 0.68 : 0.54, maxW: burn ? 310 : 240, maxH: burn ? 195 : 155,
    baseAlpha: burn ? 0.38 : 0.28 };
}

export function auraAt(p: number) {
  return { scale: 1 - 0.52 * (1 - p) ** 3, alpha: p < 0.16 ? p / 0.16 : 1 - (p - 0.16) / 0.84 };
}

export function combatOpacity(duel: boolean, endgame: boolean) {
  return duel ? 0.20 : endgame ? 0.085 : 0;
}

export function combatEase(seconds: number) {
  return 1 - Math.exp(-8 * seconds);
}
