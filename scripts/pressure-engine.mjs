import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Rebuild from the workspace to validate the recording without executing
// any code from the directory under review.
export async function pressureEngine() {
  const root=fileURLToPath(new URL('../',import.meta.url));
  const result=await build({absWorkingDir:root,platform:'node',format:'esm',bundle:true,write:false,stdin:{
    resolveDir:root,contents:`
    export * from './packages/engine/src/index.ts';
    export * from './packages/engine/scripts/probe.ts';
    export {BOT_PROFILES,botLineup,PRESET_SHANDONG_BIESAN as rules} from './packages/shared/src/index.ts';
  `,
  }});
  return result.outputFiles[0].contents;
}
