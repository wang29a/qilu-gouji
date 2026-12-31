import { myDecision, pressure } from './tableFeel.js';
import { canOpenPoint, isPureGouji } from '@gouji/engine';
import type { PlayerTableView, PublicGameEvent } from '@gouji/shared';
import type { TableMetrics } from './tableLayout.js';

// A change of defender after a burn window is not a new play. Check the
// previous eligibility before a finish can close the opening window.
export function blockedPoint(before: PlayerTableView, after: PlayerTableView): boolean {
  const attack = before.currentTrick.lastPlay;
  const reply = after.currentTrick.lastPlay;
  return before.matchId === after.matchId && before.viewerSeat === after.viewerSeat &&
    before.phase === 'PLAYING' && after.phase === 'PLAYING' &&
    before.turnSubState.kind === 'GOUJI_OPPONENT' && !!attack && !!reply && !reply.isBurn &&
    reply.seat === before.turnSubState.actor && attack.seat !== reply.seat &&
    before.seats[attack.seat]!.team !== before.seats[reply.seat]!.team &&
    isPureGouji(attack) && canOpenPoint(before, attack.seat);
}

export type Accent = 'parry' | 'imprint' | 'finish' | 'burn' | 'duel';
export type AccentLayer = { clip: Accent | 'stack'; gain: number; delay: number };

// One accent in addition to the paper sound. Delay is in real seconds,
// measured from the start of the turn. The samples themselves never speed up.
export function turnAccent(events: readonly PublicGameEvent[], impact: number, counter: boolean,
  before?: PlayerTableView, after?: PlayerTableView): { clip: Accent; gain: number; delay: number } | undefined {
  if (events.some(e => e.type === 'BURN_BROKEN'))
    return { clip: 'parry', gain: 0.52, delay: Math.max(0, impact - 0.038) };
  const burn = events.find(e => e.type === 'BURN_STARTED');
  if (burn) return { clip: 'burn', gain: burn.counter ? 0.36 : 0.30, delay: Math.max(0, impact - (burn.counter ? 0.05 : 0.06)) };
  if (events.some(e => e.type === 'MEN_EXECUTED')) return { clip: 'imprint', gain: 0.46, delay: impact };
  const finish = events.find(e => e.type === 'PLAYER_FINISHED_RANK');
  if (finish) return { clip: 'finish', gain: finish.rank === 1 ? 0.46 : 0.28, delay: impact };
  if (events.some(e => e.type === 'POINT_OPENED')) return { clip: 'imprint', gain: 0.38, delay: impact };
  if (before && after && blockedPoint(before, after))
    return { clip: 'parry', gain: 0.48, delay: Math.max(0, impact - 0.038) };
  if (events.some(e => e.type === 'GOUJI_TRIGGERED'))
    return { clip: 'duel', gain: counter ? 0.46 : 0.34, delay: Math.max(0, impact - 0.048) };
  if (before && after && before.matchId === after.matchId) {
    if (!myDecision(before) && myDecision(after))
      return { clip: 'imprint', gain: .14, delay: impact + .06 };
    if (events.some(e => e.type === 'CARDS_PLAYED') &&
      pressure(after).amount >= .85 && pressure(before).amount < .85)
      return { clip: 'duel', gain: .17, delay: impact };
  }
}

// Distinct layered audio signatures for the five key moments using existing clips,
// aligned to card drop contact. Ordinary plays stay restrained (at most one layer).
export function turnAccents(events: readonly PublicGameEvent[], impact: number, counter: boolean,
  before?: PlayerTableView, after?: PlayerTableView): AccentLayer[] {
  const primary = turnAccent(events, impact, counter, before, after);
  if (!primary) return [];
  const layers: AccentLayer[] = [primary];
  const burn = events.find(e => e.type === 'BURN_STARTED');
  if (burn) {
    if (burn.counter) layers.push({ clip: 'parry', gain: 0.42, delay: Math.max(0, impact - 0.02) });
    else layers.push({ clip: 'duel', gain: 0.18, delay: impact });
    return layers;
  }
  if (events.some(e => e.type === 'MEN_EXECUTED')) {
    layers.push({ clip: 'stack', gain: 0.32, delay: Math.max(0, impact - 0.02) });
    return layers;
  }
  const finish = events.find(e => e.type === 'PLAYER_FINISHED_RANK');
  if (finish?.rank === 1) {
    layers.push({ clip: 'imprint', gain: 0.24, delay: impact + 0.075 });
    return layers;
  }
  if (events.some(e => e.type === 'POINT_OPENED')) {
    layers.push({ clip: 'duel', gain: 0.18, delay: impact + 0.055 });
    return layers;
  }
  return layers;
}

// A pair of brush tips breaks outward from the actual edges of the
// pile. The centre stays behind the cards and the name strip stays clear.
export const parrySeconds = 0.46;
export function parryAt(p: number, width: number, height: number, room: number) {
  const t = Math.min(1, Math.max(0, p));
  const out = 1 - (1 - t) ** 3;
  const span = Math.min(height * 0.9, room * 0.84, 112);
  const fade = Math.min(1, t * 11) * (1 - t * t);
  const reach = span * (0.16 + 0.84 * out);
  return {
    x: width / 2 + reach * 0.27, y: -0.12 * reach, angle: -0.19,
    w: reach * 1.38, h: span * (0.14 + 0.26 * (1 - out)), alpha: fade,
    sparks: [-0.62, -0.28, 0.14, 0.38].map((angle, i) => {
      const r = span * out * (i % 2 ? 1.14 : 0.76);
      return { x: width / 2 + r * Math.cos(angle), y: r * Math.sin(angle) + span * 0.25 * t * t,
        length: span * (0.16 + 0.16 * (i % 2)) * (1 - t), angle: angle + t * 0.32 };
    }),
  };
}

// Offset from the portrait. Keep the ink off the bottom name strip, the
// hand and the centre pile even when a phone has no spare side gutter.
export function stampPose(m: TableMetrics, seat: number) {
  const pos = m.seatPos[seat]!;
  const dir = pos.x > m.width * 0.5 ? -1 : 1;
  const scale = m.portrait || m.compact ? 0.7 : 1;
  if (seat === 0 && !m.portrait) {
    return { dx: m.seatW / 2 + 47 * scale, dy: m.handArea.y - pos.y - 25 * scale, scale };
  }
  if (seat === 3 && m.topSeatHorizontal) {
    return { dx: -(m.topSeatW - m.topSeatH) / 2, dy: 0, scale: 0.51 };
  }
  if (seat === 3 && m.portrait) return { dx: 0, dy: -m.seatH * 0.16, scale: 0.60 };
  const side = m.seatW / 2 + 46 * scale;
  const room = Math.abs(pos.x - m.trickCenter.x) - m.trickCenter.maxW / 2;
  if (seat === 3 || (room > side + 41 * scale && seat !== 0))
    return { dx: dir * side, dy: -m.seatH * 0.11, scale };
  return { dx: dir * m.seatW * 0.16, dy: -m.seatH * 0.15, scale: Math.min(scale, m.seatW / 92) };
}
