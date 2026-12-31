import { coverRound } from './cover.js';
import { expect, it } from 'vitest';
import { chooseBotAction, isPublicForcedPass } from '@gouji/engine';
import { coachRound, lessonPath, rememberLessons, frequency } from '@gouji/table/coach';
import { actor, advance, deal, defaults } from '../src/match.js';
import { manualDecisions } from '../src/coach.js';
import { screen } from './screen.js';

function completed(manual:boolean) {
  const m = deal(defaults,undefined,3);
  while (!m.state.settlement && m.seq<600) {
    const play = manual && actor(m.state)===0 && !isPublicForcedPass(m.state);
    advance(m,play?chooseBotAction(m.state,0,'regular'):undefined);
  }
  return m;
}

it('自动代打和旧牌谱不作为个人练习，排除强制过牌',()=>{
  const tape = completed(false).tape!;
  expect([...manualDecisions(tape)]).toHaveLength(0);
  delete tape.manual;
  expect([...manualDecisions(tape)]).toHaveLength(0);
});

it('手动牌谱生成三道题，回到对应决策重练，不覆盖原场和进度',()=>{
  const match = completed(true);
  const raw = JSON.stringify({version:1,settings:defaults,speed:1,muted:false,scene:0,match});
  const {table,send,tap} = screen(raw,390,844);
  tap('resume');
  tap('coach');
  const m = table.model;
  let save;
  for (let i=0;i<600 && !m.match!.tape!.lessons;i++) save = send('tick').save;
  const lessons = m.match!.tape!.lessons!;
  expect(lessons).toHaveLength(3);
  expect(JSON.parse(save!).study).toHaveLength(1);
  for (const [i,l] of lessons.entries()) {
    expect(l.actual).not.toBe(l.alternative);
    expect(match.tape!.manual).toContain(l.index);
    tap('lesson-'+i);
    expect(tap('drill').save).toBeUndefined();
    expect(m.match!.seq).toBe(l.index);
    expect(actor(m.match!.state)).toBe(0);
    expect(m.practice).toBe(true);
    if (i===0) {
      tap('auto');
      tap('finish');
      for(let n=0;n<500 && !m.match!.state.settlement;n++) expect(send('tick').save).toBeUndefined();
      expect(m.rematch?.start).toBe(l.index);
      expect(table.board.ops.some(o=>o[5]==='返回教练')).toBe(true);
      tap('revisit');
      expect(m.cursor).toBeDefined();
      tap('endReview');
    } else {
      send('key:escape');
      tap('home');
    }
    expect(m.sheet).toBe('coach');
    expect(m.page).toBe(i);
    expect(m.match!.state).toEqual(match.state);
  }
  tap('back');
  tap('home');
  tap('career');
  tap('archive');
  tap('study-0');
  tap('drill');
  send('key:escape');
  tap('home');
  tap('back');
  expect(m.sheet).toBe('archive');
});

it('同一手不按花色区分走法，重复打开不增加专题次数',()=>{
  const tape = completed(true).tape!;
  const run = coachRound(manualDecisions(tape));
  let step = run.next();
  while(!step.done) step = run.next();
  const lessons = step.value.map(l=>({...l,delta:1}));
  const log = rememberLessons(rememberLessons([], 'a', lessons),'a',lessons);
  expect(log).toHaveLength(1);
  const next = rememberLessons(log,'b',lessons);
  expect(frequency(next,lessons[0].topic)).toContain('2 局');
});

it('两路推演只读同一题的出牌，离开再读档也能看，不能写入重打和战绩',()=>{
  const {match}=coverRound();
  const original=structuredClone(match);
  const raw=JSON.stringify({version:1,settings:match.settings,speed:1,muted:true,match,scene:1,paperUI:false});
  const {table,send,tap}=screen(raw,320,568);
  tap('resume');
  tap('coach');
  let saved;
  for(let i=0;i<600 && !table.model.match!.tape!.lessons;i++) saved=send('tick').save;
  const tape=table.model.match!.tape!;
  const lesson=tape.lessons![0];
  const state=[...manualDecisions(tape)].find(step=>step.index===lesson.index)!.state;
  const before=structuredClone(state);
  const expected=lessonPath(state,lesson);
  expect(state).toEqual(before);
  expect(tape.actions).toEqual(original.tape!.actions);
  expect(tap('coachPath').save).toBeUndefined();
  const m=table.model;
  expect(m.coachPath?.path).toEqual(expected.path);
  expect(m.coachPath?.frame).toBe(0);
  expect(table.board.targets.some(t=>t.key==='pathLeft'||t.key==='pathRight')).toBe(false);
  expect(send('key:next').save).toBeUndefined();
  expect(m.coachPath?.frame).toBe(1);
  send('key:prev');
  expect(m.coachPath?.frame).toBe(0);
  const bar=table.board.targets.find(t=>t.key==='pathSeek')!;
  const x=(bar.x+bar.w-1)*table.board.scale,y=(bar.y+bar.h/2)*table.board.scale;
  send('down',x,y);
  expect(m.coachPath?.frame).toBe(expected.path.frames.length-1);
  send('cancel',x,y);
  expect(m.coachPath?.frame).toBe(0);
  tap('pathSwing');
  expect(m.coachPath?.frame).toBe(expected.path.swing);
  tap('pathFinish');
  expect(expected.path.frames[m.coachPath!.frame].some(p=>typeof p!=='string'&&p.finishes.length)).toBe(true);
  send('key:escape');
  expect([m.sheet,m.page,m.coachPath,m.rematch,m.savedTrials?.length??0]).toEqual(['coach',0,undefined,undefined,0]);
  tap('lesson-1');
  tap('coachPath');
  tap('pathClose');
  expect(m.page).toBe(1);
  tap('drill');
  expect(m.match!.seq).toBe(tape.lessons![1].index);
  const again=screen(saved,844,390);
  again.tap('career');
  again.tap('archive');
  again.tap('study-0');
  expect(again.tap('coachPath').save).toBeUndefined();
  expect(again.table.model.coachPath?.path).toEqual(expected.path);
  again.tap('pathClose');
  again.tap('back');
  expect(again.table.model.sheet).toBe('archive');
  expect(again.table.model.recent[0].tape.actions).toEqual(original.tape!.actions);
});

it('旧题没有推演时仍能重练，损坏一条推演时不展示错误结果',()=>{
  const {match}=coverRound();
  const gen=coachRound(manualDecisions(match.tape!));
  let step=gen.next();
  while(!step.done) step=gen.next();
  const [old,broken]=step.value;
  delete old.a.moves;
  delete old.b.moves;
  broken.b.moves!.pop();
  match.tape!.lessons=[old,broken];
  const {table,tap}=screen(JSON.stringify({version:1,settings:match.settings,speed:1,muted:true,match,scene:0}));
  tap('resume'); tap('coach');
  expect(table.board.targets.some(t=>t.key==='coachPath')).toBe(false);
  tap('lesson-1'); tap('coachPath');
  expect(table.model.coachPath).toBeUndefined();
  expect(table.model.notice).toContain('无法还原');
  tap('lesson-0'); tap('drill');
  expect(table.model.match!.seq).toBe(old.index);
});
