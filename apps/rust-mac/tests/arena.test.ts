import { afterEach, expect, it, vi } from 'vitest';
import {
  arenaDay, arenaLevel, arenaLineup, arenaSummary, continueArena, dailySeed, finishArenaRound,
  newArena, type Arena, type RoundSettlement,
} from '@gouji/shared';
import { chooseBotAction, isPublicForcedPass } from '@gouji/engine';
import { actor, advance, deal, defaults, type Match } from '../src/match.js';
import { screen } from './screen.js';

afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
function score(a:Arena, win:boolean) {
  const row={openedPoint:true,wasMened:false,wasBurnedCount:0,scoreDelta:0};
  return finishArenaRound(a,{
    roundNumber:a.played+1, winningTeam:win?0:1,
    rankings:[{...row,seat:1,team:1,finishRank:win?3:1,nickname:'鲁班',shaoCount:0},
      {...row,seat:0,nickname:'我',team:0,finishRank:win?1:5,shaoCount:1},
      {...row,seat:3,team:1,finishRank:2,nickname:'秦琼',shaoCount:0}],
    nextTributes:[],
  } satisfies RoundSettlement);
}

it('北京时间零点切换，逐擂独立发牌，名家每五擂轮换且难度稳定',()=>{
  expect(arenaDay(Date.parse('2026-12-31T15:59:59.999Z'))).toBe('2026-12-31');
  expect(arenaDay(Date.parse('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
  expect([1,5,10,19,20,101].map(arenaLevel)).toEqual(['beginner','regular','expert','expert','master','master']);
  expect(dailySeed('2026-12-01',1)).not.toBe(dailySeed('2026-12-02',1));
  expect(dailySeed('2026-12-01',1)).not.toBe(dailySeed('2026-12-01',2));
  const a=newArena('daily','2026-12-01');
  for(let round=1;round<=120;round++){
    const x={...a,played:round-1}, order=arenaLineup(x,1);
    expect(order).toEqual(arenaLineup(x,999));
    expect(new Set(order).size).toBe(5);
    if (round%5===0) expect(order[2]).toBe([2,1,5][(round/5-1)%3]);
  }
});

it('累计五胜补灯，第五擂可选三种奖励，护灯只抵一次且熄灯终局不再发奖',()=>{
  let a=newArena('endless','2026-12-01');
  for(const won of [true,true,false,true,true]) a=score(a,won);
  expect(a).toMatchObject({lights:2,played:5,wins:4,pending:true,longest:2,firsts:4,burns:5});
  expect(()=>continueArena(a)).toThrow();
  const lamp=continueArena(a,{kind:'lamp'});
  expect(lamp.lights).toBe(3);
  expect(score(lamp,true).lights).toBe(3);
  const pick=continueArena(a,{kind:'partner',profile:3});
  expect(arenaLineup(pick,83)[1]).toBe(3);
  expect(score(pick,true)).toMatchObject({lights:3,partner:undefined});
  a=continueArena(a,{kind:'shield'});
  expect(()=>continueArena(a,{kind:'lamp'})).toThrow();
  a=score(a,false);expect(a).toMatchObject({lights:2,shield:false});
  a=score(score(a,false),false);
  expect(a).toMatchObject({lights:0,rival:'秦琼',victor:'鲁班',pending:false});
  expect(()=>continueArena(a)).toThrow();
  let daily=newArena('daily');
  for(const won of [true,true,true,false,true])daily=score(daily,won);
  expect(daily).toMatchObject({lights:2,shield:true,pending:false});
  expect(()=>continueArena(daily,{kind:'partner',profile:1})).toThrow();
  expect(score(daily,true).lights).toBe(3);
  let lost=newArena('endless');
  for(const won of [true,true,false,false,false])lost=score(lost,won);
  expect(lost).toMatchObject({lights:0,pending:false});
});

function raw(arenas:Partial<Record<'daily'|'endless',Match>>={}) {
  return JSON.stringify({version:1,settings:defaults,speed:1,muted:false,scene:0,match:deal(defaults,undefined,39),arenas});
}

it.each([[390,844],[844,390],[1220,740]])('普通局、江湖、守擂、每日互不覆盖，跨日先确认 %i×%i',(w,h)=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T14:00:00Z'));
  const one=screen(raw(),w,h);
  one.tap('journey');
  const a=one.tap('enterStage').save!;
  const two=screen(a,w,h);
  two.tap('arena');
  const b=two.tap('enterArena').save!;
  const three=screen(b,w,h);
  three.tap('arena'); three.tap('daily');
  const c=three.tap('enterArena').save!;
  const before=JSON.parse(c);
  expect(before.match).toEqual(JSON.parse(a).match);
  expect(before.journeyMatch).toEqual(JSON.parse(a).journeyMatch);
  expect(before.arenas.endless).toEqual(JSON.parse(b).arenas.endless);
  expect(before.arenas.daily.arena.day).toBe('2026-12-04');
  vi.setSystemTime(new Date('2026-12-04T16:01:00Z'));
  const four=screen(c,w,h);
  four.tap('arena');four.tap('daily');four.tap('enterArena');
  expect(four.table.model.sheet).toBe('arenaReplace');
  four.tap('back');four.tap('lastArena');
  expect(four.table.model.match!.state.matchId).toBe(before.arenas.daily.state.matchId);
  four.send('back');four.tap('home');four.tap('arena');four.tap('daily');four.tap('enterArena');
  const next=JSON.parse(four.tap('replaceDaily').save!);
  expect(next.arenas.daily.arena.day).toBe('2026-12-05');
  expect(next.arenas.endless).toEqual(before.arenas.endless);
});

it('五擂后重载点将选择，进入第六擂带着贡单，不能重复领奖',()=>{
  let prev:Match|undefined;
  for(let i=0;i<5;i++){
    const m:Match=deal(defaults,prev,1,undefined,prev?.arena ?? newArena('endless','2026-12-01'));
    while(!m.state.settlement) advance(m);
    prev=m;
  }
  const s=screen(raw({endless:prev}));
  s.tap('arena'); s.tap('enterArena'); s.tap('prizes'); s.tap('partner');
  // The sixth deal needs a paying hand. A random seed can legally trigger
  // anti-tribute and clear all obligations before we inspect the save.
  vi.spyOn(Math,'random').mockReturnValue(1e-9);
  const next=JSON.parse(s.tap('ally-5').save!).arenas.endless;
  expect(next.state.roundNumber).toBe(6);
  expect(next.state.seats[2].nickname).toBe('鲁班');
  expect(next.arena.pending).toBe(false);
  expect(next.state.pendingTributes.length).toBeGreaterThan(0);
});

it('第三盏灯熄灭后记录当日最佳，提取先前手动操作，重练原局不改变战绩',()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T08:00:00Z'));
  const first=deal(defaults,undefined,1,undefined,newArena('daily','2026-12-04'));
  while(!first.state.settlement) {
    const manual=actor(first.state)===0 && !isPublicForcedPass(first.state);
    advance(first,manual?chooseBotAction(first.state,0,'regular'):undefined);
  }
  const s=screen(raw({daily:first}));
  s.tap('arena');s.tap('daily');s.tap('enterArena');
  const m=s.table.model;
  let last='';
  for(let i=1;i<=2;i++){
    s.tap('next');
    for(let t=0;t<900 && m.match!.state.roundNumber===i;t++)s.send('tick');
    expect(m.match!.state.roundNumber).toBe(i+1);
    s.tap('auto');
    for(let t=0;t<700 && !m.match!.state.settlement;t++)last=s.send('tick').save!;
  }
  expect(m.match!.arena!.lights).toBe(0);
  expect(m.arenaRecords['2026-12-04']).toBe(3);
  expect(arenaSummary(m.match!.arena!)[0]).toContain('0 胜 3 负');
  const check=screen(last,390,844);
  check.tap('arena');check.tap('daily');check.tap('lastArena');check.tap('runCoach');
  check.send('tick');
  const model=check.table.model;
  expect(model.match!.highlights).toHaveLength(3);
  expect(model.match!.highlights!.every(p=>p.round===1)).toBe(true);
  const count=model.career.count;
  // The last table is round three. Viewing a lesson must use the stored
  // first-round deal, while leaving the last table and its result in place.
  check.tap('lesson-1');
  expect(check.tap('coachPath').save).toBeUndefined();
  expect(model.coachPath?.state.matchId).toBe(first.state.matchId);
  expect(model.coachPath?.state.roundNumber).toBe(1);
  expect(model.coachPath?.avatars).toEqual(first.avatars);
  expect(model.match!.state.roundNumber).toBe(3);
  check.send('key:next');
  check.send('key:escape');
  expect(model.coachPath).toBeUndefined();
  expect(model.page).toBe(1);
  expect(check.tap('drill').save).toBeUndefined();
  expect(model.match!.state.roundNumber).toBe(1);
  check.send('key:escape');check.tap('home');
  expect(model.sheet).toBe('coach');
  check.tap('back');
  expect(model.playing).toBe(true);
  expect(model.match!.arena?.played).toBe(3);
  expect(model.career.count).toBe(count);
  expect(model.arenaRecords['2026-12-04']).toBe(3);
});
