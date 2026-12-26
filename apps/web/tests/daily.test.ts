import { expect, it, vi } from 'vitest';
import { getActiveSeats, projectStateForSeat } from '@gouji/engine';
import { dayNumber, puzzles, makeDaily, makePuzzle, markPuzzleSolved, readSolvedPuzzles, outcome } from '../src/components/Replay/daily.js';
import { advance, type Branch } from '../src/components/Replay/practice.js';

it('按北京时间过零点切题，五周内不重复且覆盖六大战法', () => {
  const t = Date.parse('2026-12-24T16:00:00Z');
  expect(dayNumber(t)).toBe(dayNumber(t-1)+1);
  expect(new Set(puzzles.map(p=>p[1])).size).toBe(35);
  expect(new Set(puzzles.map(p=>p[0])).size).toBe(6);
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

it('缓存后的每日残局每次返回独立深拷贝，且支持负数日期安全取模', () => {
  const first = makeDaily(0);
  const origLen = first.opening.seats[first.game.viewer].hand.length;
  first.opening.seats[first.game.viewer].hand.pop();
  const second = makeDaily(0);
  expect(second.opening.seats[second.game.viewer].hand.length).toBe(origLen);
  const neg = makeDaily(-1);
  expect(neg.goal).toBe(puzzles[puzzles.length - 1][0]);
  expect(neg.game.summary.matchId).toBe('daily--1');
});

it('烧牌夺势残局选择过牌判负，并支持专修题号加载与本地破局记录', () => {
  const burnIdx = puzzles.findIndex(([goal]) => goal === 'burn');
  expect(burnIdx).toBeGreaterThanOrEqual(28);
  const p = makePuzzle(burnIdx);
  expect(p.goal).toBe('burn');
  const passed = advance(p.game, { state: p.opening, moves: [] }, { type: 'PASS' });
  expect(outcome(p, passed)).toBe(false);

  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  });
  try {
    const solved = markPuzzleSolved('qa-player', burnIdx);
    expect(solved.has(burnIdx)).toBe(true);
    expect(readSolvedPuzzles('qa-player').has(burnIdx)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
