// Validate the real native launch path, before any input or scripted load.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateEmulator, until } from './qa-emulator.mjs';

const dir = mkdtempSync(join(tmpdir(), 'qilu-intro-'));
const { boot, close, adb, shell, run } = await privateEmulator(dir);
const pkg = 'com.qilugouji.offline';

// On the default portrait AVD the credits occupy three small ink regions.
// The game logo then fills the centre, before the green start button appears.
function phase() {
  const pixels = run('exec-out', 'screencap');
  const w = pixels.readUInt32LE(0), h = pixels.readUInt32LE(4);
  const offset = pixels.length - w * h * 4;
  assert(w === 840 && h === 1820 && [12, 16].includes(offset));
  function ink(x, y, width, height) {
    let n = 0;
    for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) {
      const p = offset + (j * w + i) * 4;
      const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
      if (r < 95 && g < 120 && g > r + 14 && b > r + 8) n++;
    }
    return n;
  }
  if (ink(160, 802, 510, 95) > 12000) return 'lobby';
  if (ink(350, 716, 140, 100) > 2900) return 'logo';
  if ([90, 355, 590].every(x => ink(x, 856, 165, 50) > 120)) return 'credits';
}
try {
  await boot();
  shell('settings put secure immersive_mode_confirmations confirmed; wm dismiss-keyguard; wm user-rotation lock 0');
  assert.match(adb('install', process.argv[2]), /Success/);
  assert.match(shell('am start -W -n ' + pkg + '/.Main'), /LaunchState: COLD/);
  for (const stage of ['credits', 'logo', 'lobby']) {
    await until(() => phase() === stage, 'Missing launch frame: ' + stage, 5000);
    console.log(stage);
  }
} finally {
  await close();
  rmSync(dir, {recursive: true, force: true});
}
