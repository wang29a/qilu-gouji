import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { burnCheckpoint } from '../tests/interruption.ts';

// Each --bench invocation is a new process using the packaged native host.
// Its final event is deliberately never suspend, back, or quit.
const [app,root]=process.argv.slice(2);
const exe=join(app,'Contents/MacOS/qilu-metal');
for(const [id,scene] of [['light',0],['ink',1]]) {
  const dir=join(root,'cold-'+id);
  mkdirSync(dir);
  const path=ext=>join(dir,'rust.'+ext);
  const initial={...burnCheckpoint(scene),muted:true};
  const raw=JSON.stringify(initial);
  writeFileSync(path('json'),raw);
  const run=(name,commands)=>{
    const events=['load','key:enter',...commands];
    const lines=events.map((type,i)=>JSON.stringify([type,0,0,1000+i*500,id,i===events.length-1?name:null]));
    writeFileSync(join(dir,'events.jsonl'),lines.join('\n')+'\n');
    const result=execFileSync(exe,['--bench',dir]);
    assert.equal(JSON.parse(result).length,events.length);
    writeFileSync(join(dir,name+'.jsonl'),lines.join('\n')+'\n');
  };
  run('selected',['key:h','key:enter']);
  assert.equal(readFileSync(path('json'),'utf8'),raw);
  assert(!existsSync(path('bak')));
  const draft=readFileSync(path('hand'),'utf8');
  assert.deepEqual(JSON.parse(draft).slots.ordinary,{matchId:initial.match.state.matchId,seq:46,ids:[160]});
  run('reopened',['key:enter']);
  assert.equal(readFileSync(path('json'),'utf8'),raw);
  assert.equal(readFileSync(path('hand'),'utf8'),draft);
  run('confirmed',['key:enter','key:enter']);
  const game=JSON.parse(readFileSync(path('json')));
  assert.equal(game.match.seq,47);
  assert.deepEqual(game.match.tape.actions[46],{type:'PLAY_CARDS',asBurn:true,cardIds:[160]});
  assert.equal(readFileSync(path('bak'),'utf8'),raw);
  assert(!existsSync(path('hand')));
  console.log('PASS',id,'确认烧牌前冷启动两次，确认后只出一次小王');
}
