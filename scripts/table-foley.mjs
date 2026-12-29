// Rebuild the three short, non-verbal table effects. Each strike excites a
// fixed set of inharmonic resonances plus a filtered contact transient.
import { writeFileSync } from 'node:fs';

const rate = 24000;
function render(name, seconds, strikes) {
  const pcm = new Float64Array(Math.ceil(seconds * rate));
  let seed = 7309;
  for (const [at, gain, noise, modes] of strikes) {
    let body = 0;
    const start = Math.round(at * rate);
    for (let i = start; i < pcm.length; i++) {
      const t = (i - start) / rate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = seed / 2147483648 - 1;
      body += 0.36 * (grain - body);
      let value = noise * (0.25 * grain + body) * Math.exp(-145 * t);
      for (const [hz, amp, decay] of modes)
        value += amp * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / decay);
      pcm[i] += gain * value * (1 - Math.exp(-2000 * t)) * Math.min(1, (seconds - i / rate) / 0.018);
    }
  }
  const wav = Buffer.alloc(44 + pcm.length * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(2 * rate, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  const peak = Math.max(...pcm.map(Math.abs));
  pcm.forEach((v, i) => wav.writeInt16LE(Math.round(v * 22800 / peak), 44 + i * 2));
  writeFileSync(new URL('../apps/web/src/assets/audio/' + name + '.wav', import.meta.url), wav);
}

const block = [[362, 0.75, 0.022], [881, 0.54, 0.016], [1630, 0.3, 0.009], [3791, 0.16, 0.008]];
const stone = [[192, 0.83, 0.046], [313, 0.56, 0.025], [705, 0.39, 0.023], [1475, 0.22, 0.013]];
const jade = [[1171, 0.44, 0.094], [1967, 0.28, 0.069], [3181, 0.23, 0.054], [5192, 0.1, 0.027]];
render('parry', 0.21, [[0, 0.46, 1.3, block], [0.038, 1, 1.5, block]]);
render('imprint', 0.29, [[0, 1, 1.25, stone], [0.014, 0.35, 0.7, block]]);
render('finish', 0.52, [[0, 0.78, 1.1, stone], [0.012, 0.82, 0.68, jade]]);
