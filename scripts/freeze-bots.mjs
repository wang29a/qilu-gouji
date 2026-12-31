import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));

// A timestamp alone collides when two suites start in the same millisecond.
// Each run appends JSONL and must own its snapshots and log files exclusively.
export function createAuditDir(suite,level) {
  const base=join(root,'artifacts/acceptance');
  mkdirSync(base,{recursive:true});
  const stamp=new Date().toISOString().replaceAll(':','-');
  return mkdtempSync(join(base,suite+'-'+level+'-'+stamp+'-'));
}

export async function freezeBots(dir,against,{burnHistory=false}={}) {
  const baseline=against??execFileSync('git',['rev-parse','--verify','v1.1.0^{commit}'],{encoding:'utf8'}).trim();
  // Resolve the old policy without checking out over any live work or trusting
  // an arbitrary bundle left behind by a previous trial. Only policies differ.
  const frozen=join(dir,'frozen.mjs');
  const options={bundle:true,format:'esm',platform:'node',nodePaths:[join(root,'packages/shared/node_modules')]};
  if (against) copyFileSync(against,frozen);
  else {
    const old=execFileSync('git',['archive',baseline,'packages/engine/src','packages/shared/src'],{maxBuffer:8e6});
    execFileSync('tar',['-x','-C',dir],{input:old});
    await build({...options,entryPoints:[join(dir,'packages/engine/src/index.ts')],alias:{'@gouji/shared':join(dir,'packages/shared/src/index.ts')},outfile:frozen});
  }
  const current=join(dir,'candidate.mjs');
  await build({...options,define:burnHistory?{__QILU_BURN_HISTORY__:'true'}:{},entryPoints:[join(root,'packages/engine/src/index.ts')],outfile:current});
  return {baseline,current,frozen};
}
