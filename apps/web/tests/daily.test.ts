import { expect, it } from 'vitest';
import { getActiveSeats, projectStateForSeat } from '@gouji/engine';
import { dayNumber, puzzles, makeDaily, outcome } from '../src/components/Replay/daily.js';
import { advance, type Branch } from '../src/components/Replay/practice.js';

it('按北京时间过零点切题，四周内不重复', () => {
  const t = Date.parse('2026-12-24T16:00:00Z');
  expect(dayNumber(t)).toBe(dayNumber(t-1)+1);
  expect(new Set(puzzles.map(p=>p[1])).size).toBe(28);
});

it.each(puzzles.map(([goal], day) => ({day,goal})))('第 $day 题 $goal 可盲打达成目标', ({day, goal}) => {
  const d = makeDaily(day);
  const { viewer } = d.game;
  const view = projectStateForSeat(d.opening,viewer);
  expect(view.spectatorHands).toBeUndefined();
  expect(d.game.players.every(p => !p.hand.length)).toBe(true);
  expect(view.turnSubState.actor).toBe(viewer);
  let b: Branch = {state:d.opening,moves:[]};
  for(let i=0;i<32 && outcome(d,b)===undefined && !b.state.settlement;i++) b=advance(d.game,b);
  expect(outcome(d,b)).toBe(true);
  if (goal === 'safe') {
    expect(getActiveSeats(d.opening)).toHaveLength(2);
    expect(b.moves[0].cards.some(c=>c.rank==='BJ')).toBe(true);
    expect(b.moves[0].cards.length).toBe(view.myHand.length-1);
  }
  expect(outcome(d,{state:d.opening,moves:[]})).toBeUndefined();
});

it('接风时拆牌抢联邦的 3 会失败，重试不改变牌局', () => {
  const d=makeDaily(1);
  const start={state:d.opening,moves:[]};
  const card=d.opening.seats[d.game.viewer].hand.find(c=> !['3','4'].includes(c.rank))!;
  expect(outcome(d,advance(d.game,start,{type:'PLAY_CARDS',cardIds:[card.id]}))).toBe(false);
  expect(advance(d.game,start).moves[0].kind).toBe('PASS');
});

it('同一截风题可以单 2 或小王收回牌权', () => {
  const d = makeDaily(4);
  for (const rank of ['2','SJ']) {
    const card = d.opening.seats[d.game.viewer].hand.find(c=>c.rank===rank)!;
    let b = advance(d.game,{state:d.opening,moves:[]},{type:'PLAY_CARDS',cardIds:[card.id]});
    for (let n=0;n<8 && outcome(d,b)===undefined;n++) b=advance(d.game,b);
    expect(outcome(d,b)).toBe(true);
  }
});
