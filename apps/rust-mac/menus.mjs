import { previewIcons } from './previewArt.mjs';
import { build } from 'esbuild';
import { tsImport } from 'tsx/esm/api';

// Generate only the opening positions. The player and bots still play each
// branch through the shared reducer. Decode only the selected board at runtime.
const { puzzles } = await tsImport('@gouji/table/puzzles', import.meta.url);
const { challengeMatch } = await tsImport('./src/challenge.ts', import.meta.url);
const openings = puzzles.map((_, index) => JSON.stringify(challengeMatch(index, 0)));

await build({
  entryPoints:['menus.ts'], bundle:true, platform:'neutral', mainFields:['module','main'],
  target:'es2019', format:'iife', globalName:'Qilu', minify:true, outfile: process.argv[2] ?? 'build/assets/game.js',
  define:{
    __QILU_PREVIEW_ICONS__: String(previewIcons.length > 0),
    'process.env.NODE_ENV':'"production"',
    __QILU_TEAM_POINTS__: String(process.env.QILU_TEAM_POINTS === '1'),
    __QILU_OPENINGS__: JSON.stringify(openings),
  },
});
