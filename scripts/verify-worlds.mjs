// Replay saved actions using the working rules, without consulting either
// policy or the sampler. Also exercise the downloadable page over file://.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { BOT_PROFILES, PRESET_SHANDONG_BIESAN as rules, sortCardsDesc } from '../packages/shared/src/index.ts';
import { applyAction, createMatchState, createDeckForMode, projectStateForSeat } from '../packages/engine/src/index.ts';
import { tableName, trickCardLabel } from '../packages/table/src/tableLabels.ts';
import { burnFilter } from '../packages/engine/src/burnHistory.ts';
import { beginRollout } from '../packages/engine/src/phases/playing.ts';
import { chooseTacticalAction } from '../packages/engine/src/bot/heuristicBot.ts';
import { BOT_SKILLS } from '../packages/engine/src/bot/skills.ts';
import { hiddenDeals, runRollout } from '../packages/engine/src/bot/endgame.ts';
import { unseenCards } from '../packages/engine/src/bot/memory.ts';
import { writeWorldReview } from './world-review.mjs';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const ids=hand=>hand.map(c=>c.id);
const card=new Map(createDeckForMode(rules).map(c=>[c.id,c]));
const tally=()=>({'00':0,'01':0,'10':0,'11':0});
const code=(record,row)=>record.lines.map(l=>Number(l.winner===row.team)).join('');
const score=(line,team)=>line.ranks.reduce((n,r,i)=>n+(i%2===team?r:0),0);

// A single tactical continuation on each saved deal. This is the fast
// policy used inside a master search, not the weighted choice across deals.
function predict(position,line) {
  const sim=beginRollout(position),moves=[];
  const end=runRollout({state:sim.state,step(action){
    moves.push([sim.state.turnSubState.actor,action]);
    return sim.step(action);
  }},line.moves[0][1],(s,seat)=>chooseTacticalAction(s,seat,BOT_SKILLS.expert));
  if(!end)return null;
  let s=position;
  for(const [seat,action] of moves){
    assert.equal(seat,s.turnSubState.actor);
    s=applyAction(s,seat,action).state;
  }
  assert.deepEqual(s.settlement,end);
  return {winner:end.winningTeam,ranks:s.seats.map(p=>p.finishRank),traps:s.seats.map(p=>p.wasMenedBy),moves};
}

function replay(file,row,pair,evidence,forecast) {
  const {trials,summary}=read(file);
  assert.deepEqual(summary,row);
  const {profiles,lead,games,seed}=pair;
  assert.equal(seed,row.seed);
  const seats=profiles.map((id,seat)=>({seat,nickname:BOT_PROFILES[id].nickname,isBot:true,playerId:'local'+seat}));
  const start=createMatchState({matchId:String(seed),seed,rules,seats,firstLeadSeat:lead}).state;
  start.burnHistory={};
  const played=seats.map(()=>[]);
  const moves=[];
  let original=start;
  for(const action of games[0].actions.slice(0,row.step-1)) {
    const {actor,kind}=original.turnSubState;
    const next=applyAction(original,actor,action);
    if(action.type==='PLAY_CARDS')played[actor].push(...action.cardIds);
    moves.push({actor,kind,action,events:next.events});
    original=next.state;
  }
  const view=projectStateForSeat(original,row.seat);
  assert.equal(view.turnSubState.actor,row.seat);
  assert.equal(view.luanChanActive,true);
  assert.deepEqual(view.seats.map(tableName),row.names);
  assert.deepEqual(view.seats.map(p=>p.handCount),row.counts);
  assert.deepEqual(view.myHand.map(c=>c.rank),row.actorHand);
  assert.equal(view.currentTrick.lastPlay?.seat,row.owner);
  assert.deepEqual(view.currentTrick.lastPlay?.cards.map(c=>c.rank),row.last);
  assert.deepEqual([row.team,1-row.team].map(t=>{
    const action=games[t].actions[row.step-1];
    return action.type==='PLAY_CARDS'?trickCardLabel(view.myHand.filter(c=>action.cardIds.includes(c.id))):
      action.type==='PASS'?'过牌':'让牌';
  }),row.plays);
  assert.equal(row.team,row.seat%2);
  assert.equal(trials[0].mode,'actual');
  assert.deepEqual(trials[0].hands,original.seats.map(s=>ids(s.hand)));
  assert.equal(code(trials[0],row),row.actual);
  assert.equal(trials.length,1+row.groups.reduce((s,g)=>s+g.kept,0));
  const accept=burnFilter(original,row.seat);
  if(accept) {
    evidence.informed++;
    evidence.replayed+=trials.length;
    const pool=sortCardsDesc(unseenCards(original,row.seat));
    // Compare equal budgets, independent of the original AI's chosen
    // move, difficulty, trigger thresholds and tactical overrides.
    for(const [mode,count] of [['random',0],['grouped',3]]) {
      const old=hiddenDeals(original,row.seat,pool,5,count);
      assert(old);
      if(!old.length)continue;
      const stats=evidence[mode];
      stats.draws+=old.length;
      const rejected=old.filter(s=>!accept(s)).length;
      stats.rejected+=rejected;
      if(rejected===old.length)stats.empty++;
    }
  }
  for(const group of row.groups){
    const results=trials.filter(t=>t.mode===group.mode);
    const counts=tally(),unique=new Set();
    for(const t of results){
      counts[code(t,row)]++;
      unique.add(JSON.stringify(t.hands.map(h=>h.map(id=>card.get(id).rank))));
    }
    assert.deepEqual(counts,group.tally);
    assert.equal(results.length,group.kept);
    assert.equal(unique.size,group.distinctRanks);
    assert.equal(group.turn+group.events+group.kept,group.attempts);
    assert.equal(Object.values(group.reasons).reduce((n,v)=>n+v.count,0),group.turn+group.events);
  }
  const estimates=[];
  for(const {hands,lines,mode} of trials){
    if(!row.swing)assert.equal(lines[0].winner,lines[1].winner,'已定胜负的名次不应翻盘');
    const initial=start.seats.map((p,i)=>({...p,hand:sortCardsDesc([...hands[i],...played[i]].map(id=>card.get(id)))}));
    const all=initial.flatMap(p=>ids(p.hand));
    assert.equal(all.length,card.size);
    assert.deepEqual(new Set(all),new Set(card.keys()));
    for(const p of initial){
      for(const rank of ['3','4'])assert.equal(p.hand.filter(c=>c.rank===rank).length,1);
    }
    for(const b of start.buyThreeRecords){
      if(b.paidCard)assert(ids(initial[b.seller].hand).includes(b.paidCard.id));
      if(b.receivedThree)assert(ids(initial[b.buyer].hand).includes(b.receivedThree.id));
    }
    let position={...start,seats:initial};
    for(const {actor,kind,action,events} of moves) {
      assert.equal(position.turnSubState.actor,actor);
      assert.equal(position.turnSubState.kind,kind);
      const next=applyAction(position,actor,action);
      assert.deepEqual(next.events,events);
      position=next.state;
    }
    assert.deepEqual(position.seats.map(p=>ids(p.hand)),hands);
    assert.deepEqual(projectStateForSeat(position,row.seat),view);
    assert.deepEqual(position.burnHistory,original.burnHistory);
    if(accept)assert(accept(position),'公开烧牌记录误排合法样本 '+row.seed);
    assert.equal(lines.length,2);
    if(forecast){
      const result=lines.map(line=>predict(position,line));
      estimates.push(result);
      const stats=mode==='actual'?forecast.original:forecast.other;
      if(result.includes(null))stats.unfinished++;
      else {
        const quick=code({lines:result},row),played=code({lines},row);
        stats.matrix[quick][played]++;
        stats.pairs++;
        stats.misses+=Number(quick!==played);
      }
    }
    for(const [j,line] of lines.entries()) {
      let s=position;
      assert.deepEqual(line.moves[0],[row.seat,games[row.team^j].actions[row.step-1]]);
      for(const [actor,action] of line.moves) {
        assert.equal(actor,s.turnSubState.actor);
        s=applyAction(s,actor,action).state;
      }
      assert.equal(s.settlement.winningTeam,line.winner);
      assert.equal(score(line,row.team)<=10,line.winner===row.team);
      assert.deepEqual(s.seats.map(p=>p.finishRank),line.ranks);
      assert.deepEqual(s.seats.map(p=>p.wasMenedBy),line.traps);
    }
  }
  if(forecast)forecast.byCase.set(row.i,estimates);
  return trials.length;
}

async function verify(dir){
  const result=read(join(dir,'result.json'));
  const rows=read(join(dir,'cases.json'));
  assert.equal(result.status,'PASS');
  assert.equal(rows.length,result.positions);
  assert.deepEqual(rows.map(({i,seed,step})=>({i,seed,step})).sort((a,b)=>a.i-b.i),
    read(join(dir,'input.json')).sort((a,b)=>a.i-b.i));
  assert.equal(rows.filter(r=>r.swing).length,result.swing);
  const actual=tally();
  for(const row of rows)actual[row.actual]++;
  assert.deepEqual(actual,result.actual);
  for(const [mode,bucket] of Object.entries(result.buckets)){
    const groups=rows.flatMap(row=>row.groups.filter(g=>g.mode===mode));
    assert.equal(groups.length,bucket.positions);
    assert.equal(groups.filter(g=>!g.kept).length,bucket.empty);
    for(const key of ['attempts','kept','turn','events','distinctRanks']){
      assert.equal(groups.reduce((n,g)=>n+g[key],0),bucket[key]);
    }
    for(const key of Object.keys(tally()))assert.equal(groups.reduce((n,g)=>n+g.tally[key],0),bucket.tally[key]);
  }
  const pairs=new Map();
  for(const [file,hash] of Object.entries(result.hashes)){
    const content=readFileSync(join(result.source,file));
    assert.equal(createHash('sha256').update(content).digest('hex'),hash);
    if(file.startsWith('pairs-'))for(const pair of content.toString().trim().split('\n').map(JSON.parse)){
      pairs.set(pair.i,pair);
    }
  }
  const counts=()=>({draws:0,rejected:0,empty:0});
  const evidence={informed:0,replayed:0,random:counts(),grouped:counts()};
  const stats=()=>({pairs:0,misses:0,unfinished:0,matrix:{'00':tally(),'01':tally(),'10':tally(),'11':tally()}});
  const forecast=withForecast?{byCase:new Map(),original:stats(),other:stats()}:undefined;
  if(forecast)assert.equal(result.level,'master','快速推演对照仅适用于大师');
  const report={status:'RUNNING',positions:rows.length,paired:0,evidence,browser:{}};
  const save=()=>writeFileSync(join(dir,forecast?'forecast.json':'review.json'),JSON.stringify(report,null,2));
  save();
  try {
    for(const row of rows)report.paired+=replay(join(dir,'deal-'+row.i+'.json'),row,pairs.get(row.i),evidence,forecast);
    console.log(dir,report.paired,'组已重放');
    save();
    if(forecast){
      report.prediction={original:forecast.original,other:forecast.other};
      writeFileSync(join(dir,'predictions.json'),JSON.stringify(Object.fromEntries(forecast.byCase)));
    }
    const page=writeWorldReview(dir,rows,result,forecast?.byCase);
    report.browser=await browserCheck(page,dir,rows,forecast?.byCase);
    report.status='PASS';
    console.log(report);
  }catch(e){
    report.status='FAIL';
    report.error=e.stack;
    throw e;
  }finally{
    save();
  }
}

function compare(before,after){
  const base=read(join(before,'result.json')),fast=read(join(after,'result.json'));
  assert.equal(base.status,'PASS');
  assert(!base.screen && fast.screen);
  assert.equal(base.limit??5,fast.limit);
  for(const key of ['status','candidateSHA256','previousSHA256','hashes','level','n','base','positions','actual'])
    assert.deepEqual(base[key],fast[key],key);
  const report={before,after,positions:0,paired:0,attempts:0,screened:0};
  for(const row of read(join(before,'cases.json'))){
    const file='deal-'+row.i+'.json',a=read(join(before,file)),b=read(join(after,file));
    const omitReasons=s=>({...s,groups:s.groups.map(({reasons,...g})=>g)});
    assert.deepEqual(omitReasons(a.summary),omitReasons(b.summary));
    assert.equal(a.shuffleSeed,b.shuffleSeed);
    assert.deepEqual(a.trials,b.trials,'预筛改变了牌局 '+row.seed);
    report.positions++;
    report.paired+=a.trials.length;
    for(const group of b.summary.groups) {
      report.attempts+=group.attempts;
      report.screened+=group.reasons.screen?.count??0;
    }
  }
  assert.equal(report.positions,base.positions);
  writeFileSync(join(after,'screen-check.json'),JSON.stringify({...report,status:'PASS'},null,2));
  console.log(report);
}

const args=process.argv.slice(2);
const withForecast=args[0]==='--forecast';
if(withForecast)args.shift();
assert(args.length,'pnpm qa:worlds:review <换暗牌验收目录> …');
if(args[0]==='--compare'){
  assert.equal(args.length,3,'--compare <完整重放目录> <启用预筛目录>');
  compare(resolve(args[1]),resolve(args[2]));
}else for(const dir of args) await verify(resolve(dir));

async function browserCheck(page,dir,rows,forecasts){
  const browser=await chromium.launch({channel:existsSync(chromium.executablePath())?undefined:'chrome'});
  const errors=[];
  const counters={modes:0,filters:0,empty:0,themes:0};
  try{
    const p=await browser.newPage({viewport:{width:1280,height:850},colorScheme:'light'});
    p.setDefaultTimeout(3500);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url());});
    const screen=async name=>p.screenshot({path:join(dir,(forecasts?'forecast-':'')+name+'.png')});
    const dimensions=async()=>{
      const widths=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
      assert.equal(widths[0],widths[1],'页面越界 '+widths);
    };
    const counterparts=new WeakMap();
    const describe=([s,a])=>[s,a.type==='PLAY_CARDS'?(a.asBurn?'烧 ':'')+
      trickCardLabel(a.cardIds.map(id=>card.get(id))):a.type==='PASS'?'过牌':'让牌'];
    const compare=async(row,t,quick=false)=>{
      const data=await p.locator('article').evaluateAll(articles=>articles.map(a=>[
        a.querySelector('strong').textContent,a.querySelector('b').textContent,
        a.querySelector('.diff')?.textContent??null,
        [...a.querySelectorAll('.line')].map(l=>[l.children[0].textContent,l.children[1].textContent,l.classList.contains('changes')]),
      ]));
      assert.deepEqual(data,[1,0].map(j=>{
        const line=t.lines[j];
        const moves=line.moves.map(describe),other=counterparts.get(line)?.moves.map(describe);
        const first=other?moves.findIndex(([s,a],k)=>s!==other[k]?.[0] || a!==other[k]?.[1]):-1;
        let diff=null;
        if(first>=0){
          const fast=quick?moves:other,played=quick?other:moves;
          diff='第 '+(row.step+first)+' 手 · '+row.names[moves[first][0]]+' '+
            (fast[first]?.[1]??'已结算')+' → '+(played[first]?.[1]??'已结算');
        }
        return [row.plays[j],(line.winner===row.team?'联邦胜':'联邦负')+' · '+score(line,row.team),diff,
          moves.map(([s,text],k)=>[row.names[s],text,first===k]).filter(([,text,change],k)=>!k || text!=='过牌' || change)];
      }));
      await dimensions();
    };
    await p.goto(pathToFileURL(page).href);
    await p.waitForSelector('#sides article');
    const ids=(await p.locator('option').evaluateAll(opts=>opts.map(o=>Number(o.value))));
    assert.deepEqual([...ids].sort(),rows.map(r=>r.seed).sort());
    if(forecasts){
      const misses=rows.filter(r=>forecasts.get(r.i)[0].some((l,j)=>l && Number(l.winner===r.team)!==Number(r.actual[j])));
      assert.deepEqual(ids.slice(0,misses.length),misses.map(r=>r.seed));
    }
    if(ids.length>1) {
      await p.locator('#forward').click();
      await p.waitForFunction(v=>location.hash==='#'+v,ids[1]);
      await p.locator('#back').click();
      await p.waitForFunction(v=>location.hash==='#'+v,ids[0]);
    }
    const sample=rows.find(r=>r.groups.some(g=>g.kept>1 && g.tally['01']))??
      rows.find(r=>r.groups.some(g=>g.kept>1))??rows[0];
    const visit=async row=>{
      await p.goto(pathToFileURL(page).href+'#'+row.seed);
      await p.waitForFunction(v=>document.getElementById('position').value===String(v),row.seed);
    };
    for(const row of rows) {
      await visit(row);
      const {trials}=read(join(dir,'deal-'+row.i+'.json'));
      if(forecasts)trials.forEach((trial,i)=>trial.lines.forEach((line,j)=>{
        const other=forecasts.get(row.i)[i][j];
        if(other){counterparts.set(line,other);counterparts.set(other,line);}
      }));
      await compare(row,trials[0]);
      if(forecasts){
        const lines=forecasts.get(row.i)[0];
        assert.equal(await p.locator('#quick').isDisabled(),lines.includes(null));
        if(!lines.includes(null)){
          await p.locator('#quick').evaluate(b=>b.click());
          await compare(row,{lines},true);
          await p.locator('#played').evaluate(b=>b.click());
          await compare(row,trials[0]);
        }
      }
      for(const [i,group] of row.groups.entries()){
        const matching=trials.filter(t=>t.mode===group.mode);
        await p.locator('#modes button').nth(i+1).evaluate(b=>b.click());
        counters.modes++;
        const counts=await p.locator('#filters b').allTextContents();
        assert.deepEqual(counts,[group.kept,...['01','10','11','00'].map(k=>group.tally[k])].map(String));
        assert.equal(await p.locator('#empty').isVisible(),!group.kept);
        if(!group.kept) {
          assert.equal(await p.locator('article').count(),0);
          assert.equal(await p.locator('#hidden').isVisible(),false);
          counters.empty++;
          continue;
        }
        await compare(row,matching[0]);
        for(const [k,result] of ['01','10','11','00'].entries()){
          const b=p.locator('#filters button').nth(k+1);
          assert.equal(await b.isDisabled(),!group.tally[result]);
          if(!group.tally[result])continue;
          await b.evaluate(el=>el.click());
          await compare(row,matching.find(t=>code(t,row)===result));
          counters.filters++;
        }
      }
      await p.locator('#modes button').first().evaluate(b=>b.click());
    }
    await visit(sample);
    const groupIndex=sample.groups.findIndex(g=>g.kept>1);
    for(const scheme of ['light','dark']){
      await p.emulateMedia({colorScheme:scheme});
      await p.reload();
      await p.waitForSelector('article');
      const night=()=>p.locator('html').evaluate(e=>e.classList.contains('night'));
      assert.equal(await night(),scheme==='dark');
      await p.locator('#theme').click();
      assert.equal(await night(),scheme==='light');
      await p.locator('#theme').click();
      for(const [width,height,kind] of [[1280,850,''],[844,390,'-wide'],[320,720,'-small']]){
        await p.setViewportSize({width,height});
        await p.locator('#modes button').first().click();
        if(!kind)await screen(scheme);
        if(forecasts && !await p.locator('#quick').isDisabled()){
          await p.locator('#quick').click();
          await dimensions();
          await p.evaluate(()=>scrollTo(0,0));
          await screen(scheme+'-quick'+kind);
          await p.locator('#played').click();
        }
        await p.locator('summary').click();
        await dimensions();
        assert.equal(await p.locator('#others i').count(),sample.remaining-sample.actorHand.length);
        if(groupIndex>=0){
          await p.locator('#modes button').nth(groupIndex+1).click();
          await p.locator('#next').click();
          await p.keyboard.press('ArrowLeft');
          assert(await p.locator('#prev').isDisabled());
          await dimensions();
          await p.evaluate(()=>scrollTo(0,0));
          await screen(scheme+(kind || '-sample'));
        }
        await p.locator('summary').click();
        counters.themes++;
      }
    }
    assert.deepEqual(errors,[]);
    return counters;
  }finally{
    await browser.close();
  }
}
