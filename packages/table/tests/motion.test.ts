import { expect, it } from 'vitest';
import { DEAL_SECONDS, auraAt, dealAt, dealDelay, launch, packetAt, LANDING_CONTACT, flightAt, flightDelay } from '../src/motion.js';

it('出牌先抛起，触桌时弧线归零，压缩后恢复原尺寸', () => {
  expect(flightAt(-0.2, 0.06)).toEqual({ ease: 0, fly: 0, arc: 0, bounce: 0, scale: 1 });
  expect(flightAt(LANDING_CONTACT / 2, 0.06).arc).toBeCloseTo(1);
  expect(flightAt(LANDING_CONTACT, 0.06)).toMatchObject({ fly: 1, arc: 0, bounce: 0, scale: 1 });
  expect(flightAt((1 + LANDING_CONTACT) / 2, 0.06).scale).toBeCloseTo(0.94);
  expect(flightAt(1.1, 0.06)).toEqual({ ease: 1, fly: 1, arc: 0, bounce: 0, scale: 1 });
});

it('单张与双王无延迟，长组最后一张用满展开时间', () => {
  expect(flightDelay(0, 0, 1)).toBe(0);
  expect(flightDelay(0, 1, 2)).toBe(0);
  expect(flightDelay(0.1, 2, 5)).toBeCloseTo(0.05);
  expect(flightDelay(0.1, 4, 5)).toBeCloseTo(0.1);
});

it('四副、六副依次入手，最后一张在发牌结束前落稳', () => {
  for (const count of [32, 48]) {
    const end = dealDelay(count - 1, count);
    expect(end).toBeCloseTo(count === 32 ? 1.035 : 1.1);
    expect(dealAt(-0.001, 0).alpha).toBe(0);
    expect(dealAt(DEAL_SECONDS - end, count - 1)).toMatchObject({ alpha: 1, scale: 1, dx: 0 });
  }
  expect(packetAt(0.21, -100)).toMatchObject({ lift: 18, angle: -0.2, alpha: 1 });
  expect(packetAt(0.42, 100).alpha).toBe(0);
});

it('出牌斜率随座位镜像，光晕触桌后增强再收回', () => {
  expect(launch(false, true, -200, 0, 1, 200, 0.31)).toEqual({ fromScale: 0.54, tilt: -0.19, lift: 38 });
  expect(launch(true, false, 200, 0, 1, 100, 0.31)).toEqual({ fromScale: 0.92, tilt: 0.09, lift: 31 });
  expect(auraAt(0).alpha).toBe(0);
  expect(auraAt(0.16).alpha).toBe(1);
  expect(auraAt(1)).toEqual({ scale: 1, alpha: 0 });
});
