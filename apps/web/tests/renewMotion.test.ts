import { applyAction, chooseBotAction, createDeckForMode, createMatchState, projectStateForSeat, type SeatInput } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN as rules, type SeatIndex } from '@gouji/shared';
import { expect, it } from 'vitest';
import { trickCardLabel } from '@gouji/table/tableLabels';
import { marksFor } from '@gouji/table/ink';
import { landing, springLift } from '@gouji/table/motion';
import { tableCues } from '@gouji/table/tableCues';
import { burnStory } from '../src/preview/story.js';

it('手牌的回弹不依赖帧率，快速反向也能静止在原位', () => {
  const sample = (hz: number) => {
    let lift = 0, velocity = 0;
    for (let i=0; i<hz/10; i++) ({lift,velocity} = springLift(lift,velocity,13,1/hz));
    return lift;
  };
  expect(sample(60)).toBeCloseTo(sample(30), 6);
  let {lift,velocity} = springLift(0,0,13,0.04);
  for (let i=0; i<20; i++) ({lift,velocity} = springLift(lift,velocity,0,1/30));
  expect([lift,velocity]).toEqual([0,0]);
});

it('单张轻落、长组铺开、双王同时落桌', () => {
  const deck = createDeckForMode(rules);
  const single = landing(deck.slice(0,1),false);
  const group = landing(deck.filter(c=>c.rank==='10').slice(0,6),false);
  const kings = landing(deck.filter(c=>c.rank==='BJ').slice(0,2),false);
  expect(group.spread).toBeGreaterThan(0);
  expect(group.duration + group.spread).toBeLessThan(0.5);
  expect(group.press).toBeGreaterThan(single.press);
  expect(kings.spread).toBe(0);
  expect(kings.press).toBeGreaterThan(single.press);
});

it('走科与接风分开触发，换局或无事件同步不重复播放', () => {
  const frames = burnStory('success');
  const finish = frames.at(-1)!;
  const project = (frame: typeof finish) => projectStateForSeat(frame.state,4);
  expect(tableCues(project(frames.at(-2)!),project(finish),finish.events.flatMap(marksFor)))
    .toContainEqual({kind:'rank', seat:0, rank:1});
  let frame = finish;
  for(let i=0;i<5;i++) {
    const prev = frame;
    frame = applyAction(prev.state,prev.state.turnSubState.actor,{type:'PASS'});
    const after = project(frame);
    const marks = frame.events.flatMap(marksFor);
    expect(tableCues(project(prev),after,marks)).toEqual(i===4 ? [{kind:'wind',from:0,to:2}] : []);
    expect(tableCues({...project(prev),matchId:'old'},after,marks)).toEqual([]);
    expect(tableCues(after,after,[])).toEqual([]);
  }
});

it('进贡和暗还只传递方向，旁观者不需要牌面', () => {
  const seats = Array.from({length:6},(_,i)=>({seat:i as SeatIndex,playerId:String(i),nickname:String(i),isBot:true})) as
    [SeatInput,SeatInput,SeatInput,SeatInput,SeatInput,SeatInput];
  const {state} = createMatchState({matchId:'exchange',rules,seats,seed:0,
    previousTributes:[{fromSeat:1,toSeat:4,count:1,reason:'LUO'}]});
  const paid = applyAction(state,1,chooseBotAction(state,1)).state;
  const done = applyAction(paid,4,chooseBotAction(paid,4)).state;
  const view = projectStateForSeat(paid,0);
  const final = projectStateForSeat(done,0);
  expect(tableCues(projectStateForSeat(state,0),view,[])).toEqual([{kind:'tribute',from:1,to:4}]);
  expect(tableCues(view,final,[])).toEqual([{kind:'return',from:4,to:1}]);
  expect(final.tributeRecords[0].returnCards).toEqual([]);
});

it('反烧用真实的事件标记，旁家视角也相同', () => {
  const frames = burnStory('counter');
  const frame = frames.at(-1)!;
  const marks = frame.events.flatMap(marksFor);
  for(const seat of [0,3,5] as const) {
    expect(tableCues(projectStateForSeat(frames.at(-2)!.state,seat),projectStateForSeat(frame.state,seat),marks))
      .toContainEqual({kind:'counter',seat:5});
  }
});

it('出牌摘要逐点计数，挂王和贴 2 不会冒充整手的点数', () => {
  const deck = createDeckForMode(rules);
  const kings = deck.filter(c => c.rank === 'K').slice(0, 2);
  const two = deck.find(c => c.rank === '2')!;
  const joker = deck.find(c => c.rank === 'BJ')!;
  expect(trickCardLabel([])).toBe('');
  expect(trickCardLabel([kings[0]!])).toBe('单 K');
  expect(trickCardLabel(kings)).toBe('对 K');
  expect(trickCardLabel([joker])).toBe('大王');
  expect(trickCardLabel([joker, kings[0]!])).toBe('K挂大王');
  expect(trickCardLabel([joker, two, ...kings])).toBe('对K贴2挂大王');
  expect(trickCardLabel(deck.filter(c => c.rank === '10').slice(0, 4))).toBe('四张 10');
});
