// Match units are paired six-round tables. A round is never shuffled
// between series, because the previous result determines the next tribute.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createAuditDir, freezeBots } from './freeze-bots.mjs';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const {positionals,values}=parseArgs({allowPositionals:true,options:{against:{type:'string'}}});
const [level='expert',count='24',base='19351289']=positionals;
const n=Number(count);
assert(['expert','master'].includes(level));
assert(Number.isSafeInteger(n) && n>0 && Number.isSafeInteger(+base));
const dir=createAuditDir('series',level);
console.log('验收目录',dir);
const meta={level,n,seedBase:+base,rounds:6,order:['new','old']};
const store=data=>writeFileSync(join(dir,'result.json'),JSON.stringify({...meta,...data},null,2));
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');

function check(rows,result,control) {
  const sum={wins:[0,0],first:[0,0],opened:[0,0],trapped:[0,0],tributePaid:[0,0],seriesWins:[0,0]};
  let seriesDraws=0;
  assert.equal(rows.length,result.n);
  assert.equal(result.rounds,meta.rounds);
  for (const [index,{i,series}] of rows.entries()) {
    assert.equal(i,result.start+index);
    assert.equal(series.length,2);
    if (control) assert.deepEqual(series[0],series[1]);
    assert.deepEqual(series[0].map(g=>g.seed),series[1].map(g=>g.seed));
    for (const [team,games] of series.entries()) {
      assert.equal(games.length,meta.rounds);
      assert.equal(games[0].lead,i%6);
      let won=0;
      for (const [round,game] of games.entries()) {
        assert.deepEqual(game.seats.map(p=>p.seat).sort(),[0,1,2,3,4,5]);
        assert.deepEqual(game.seats.map(p=>p.rank).sort(),[1,2,3,4,5,6]);
        const rankSum=game.seats.filter(p=>p.seat%2===team).reduce((n,p)=>n+p.rank,0);
        assert.equal(game.winner,rankSum<=10 ? team : 1-team);
        sum.wins[Number(game.winner!==team)]++;
        won+=Number(game.winner===team);
        for (const p of game.seats) {
          const side=Number(p.seat%2!==team);
          if (round===0) assert.equal(p.paid,0);
          sum.tributePaid[side]+=p.paid;
          sum.first[side]+=Number(p.rank===1);
          sum.trapped[side]+=Number(p.trapped);
          sum.opened[side]+=Number(p.opened);
        }
      }
      if (won===3) seriesDraws++;
      else sum.seriesWins[Number(won<3)]++;
    }
  }
  for (const [key,value] of Object.entries(sum)) assert.deepEqual(value,result[key],key);
  assert.equal(seriesDraws,result.seriesDraws);
}

store({status:'RUNNING'});
try {
  const {current,baseline,frozen}=await freezeBots(dir,values.against);
  Object.assign(meta,{baseline,previousSHA256:digest(frozen),candidateSHA256:digest(current)});
  async function run(start,length,control=false) {
    const path=join(dir,control?'control.jsonl':'pairs-'+start+'.jsonl');
    const args=['--import','tsx','packages/engine/scripts/paired.ts',control?current:frozen,
      level,String(length),base,String(start),'series',path,current];
    const {stdout}=await promisify(execFile)(process.execPath,args);
    const result=JSON.parse(stdout);
    const rows=readFileSync(path,'utf8').trim().split('\n').map(s=>JSON.parse(s));
    check(rows,result,control);
    return result;
  }
  await run(0,Math.min(n,6),true);
  const jobs=[];
  const size=Math.ceil(n/4);
  for(let i=0;i<n;i+=size) jobs.push(run(i,Math.min(size,n-i)));
  const results=await Promise.all(jobs);
  const totals={seriesDraws:results.reduce((v,r)=>v+r.seriesDraws,0)};
  for (const key of ['seriesWins','wins','first','trapped','opened','tributePaid','shutOut']) {
    totals[key]=[0,1].map(side=>results.reduce((v,r)=>v+r[key][side],0));
  }
  assert.equal(totals.seriesWins[0]+totals.seriesWins[1]+totals.seriesDraws,2*n);
  assert.equal(totals.wins[0]+totals.wins[1],2*n*meta.rounds);
  store({status:'PASS',...totals});
  console.log(totals);
} catch(error) {
  store({status:'FAIL',error:String(error)});
  throw error;
}
