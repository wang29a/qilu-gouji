import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { botChecks } from '../tests/botChecks.ts';

const [, , app, out]=process.argv;
for(const {id,level,save,check,label} of botChecks()){
  const dir=join(out,id+'-'+level);
  mkdirSync(dir);
  const path=join(dir,'rust.json');
  writeFileSync(path,JSON.stringify(save));
  const steps=[['load',1000],['key:menu-resume',2000],['tick',7600]];
  writeFileSync(join(dir,'events.jsonl'),steps.map(([key,time])=>
    JSON.stringify([key,0,0,time,id,key==='tick'?'reply':null])).join('\n')+'\n');
  const trace=execFileSync(join(app,'Contents/MacOS/qilu-metal'),['--bench',dir]);
  writeFileSync(join(dir,'timing.json'),trace);
  check(JSON.parse(readFileSync(path,'utf8')).match);
  console.log('PASS',level,label);
}
