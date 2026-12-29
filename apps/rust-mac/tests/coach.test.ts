import { expect, it } from 'vitest';
import { chooseBotAction, isPublicForcedPass } from '@gouji/engine';
import { coachRound, rememberLessons, frequency } from '@gouji/table/coach';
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
    send('key:escape');
    tap('home');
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
