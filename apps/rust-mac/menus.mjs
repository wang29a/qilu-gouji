import { build } from 'esbuild';
await build({
  entryPoints:['menus.ts'], bundle:true, platform:'neutral', mainFields:['module','main'],
  target:'es2019', format:'iife', globalName:'Qilu', minify:true, outfile: process.argv[2] ?? 'build/assets/game.js',
  define:{'process.env.NODE_ENV':'"production"'},
});
