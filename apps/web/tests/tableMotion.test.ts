import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/store/useGameStore.js', () => ({
  useGameStore: vi.fn(),
}));

import { computeFreshBannerId } from '../src/components/Table/HexTableHUD.js';
import {
  lookupPlayedHandOrigin,
  resetHandCardCenters,
  saveHandCardCenters,
} from '../src/components/Table/handMotionOrigin.js';

afterEach(() => {
  resetHandCardCenters();
  vi.unstubAllGlobals();
});

describe('table motion helpers', () => {
  it('computeFreshBannerId emits fresh banners synchronously without replaying stale ones', () => {
    // Mounted while banner 7 was already present: must not replay stale banner 7.
    const mutedRef: { current: number | undefined } = { current: 7 };
    expect(computeFreshBannerId(7, true, mutedRef)).toBeUndefined();

    // New banner 8 arrives while motion is enabled: emits immediately on first render.
    expect(computeFreshBannerId(8, true, mutedRef)).toBe(8);
    expect(computeFreshBannerId(8, true, mutedRef)).toBe(8);

    // Motion turns off (pause / simple mode): suppresses and records banner 8 as seen.
    expect(computeFreshBannerId(8, false, mutedRef)).toBeUndefined();
    // Motion resumes on the same banner 8: must not replay.
    expect(computeFreshBannerId(8, true, mutedRef)).toBeUndefined();

    // Next fresh banner 9 arrives: emits immediately.
    expect(computeFreshBannerId(9, true, mutedRef)).toBe(9);
  });

  it('lookupPlayedHandOrigin averages matching card coordinates and invalidates on match or resize', () => {
    vi.stubGlobal('window', { innerWidth: 1366, innerHeight: 768 });
    saveHandCardCenters('m1', new Map([
      [10, { x: 400, y: 680 }],
      [11, { x: 460, y: 680 }],
      [12, { x: 520, y: 700 }],
    ]));

    expect(lookupPlayedHandOrigin('m1', [10, 11])).toEqual({ x: 430, y: 680 });
    expect(lookupPlayedHandOrigin('m1', [10, 12, 999])).toEqual({ x: 460, y: 690 });
    expect(lookupPlayedHandOrigin('m2', [10, 11])).toBeNull();

    vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844 });
    expect(lookupPlayedHandOrigin('m1', [10, 11])).toBeNull();
  });
});
