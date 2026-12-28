// Same starting states as /experimental.html?table, only used in tests.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const dir = 'build/browser-fixtures';
mkdirSync(dir, { recursive: true });
await build({
  entryPoints: ['tests/fixture.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: dir + '/fixture.mjs',
});
const { fixtureSave } = await import('../build/browser-fixtures/fixture.mjs');
for (const mode of ['minghu', 'taishan', 'six']) {
  writeFileSync(dir + '/' + mode + '.json', fixtureSave(mode === 'six', mode === 'taishan' ? 1 : 0));
}
