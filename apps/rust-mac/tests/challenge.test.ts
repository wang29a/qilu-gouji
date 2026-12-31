import { expect, it } from 'vitest';
import { advance as step, makePuzzle, outcome, puzzles } from '@gouji/table/puzzles';
import { advance, deal, defaults } from '../src/match.js';
import { recentRounds } from '../src/review.js';
import { screen } from './screen.js';

const snapshot = (match = deal(defaults,undefined,4)) =>
  JSON.stringify({ version:1, settings:defaults, speed:1, muted:false, scene:0, match });

it('逐题在单机牌桌上解题，和 Web 逐手对照，原比赛与战绩不变', () => {
  const raw = snapshot(), original = JSON.parse(raw).match;
  const { table, tap, send } = screen(raw);
  const m = table.model;
  tap('challenges');
  let save = '';
  for (let i=0; i<puzzles.length; i++) {
    const puzzle = makePuzzle(i);
    let branch = { state:puzzle.opening, moves:[] } as Parameters<typeof step>[1];
    tap('puzzle-'+i);
    tap('playPuzzle');
    expect(m.challenge!.index).toBe(i);
    expect(m.match!.state.seats[0].hand).toEqual(puzzle.opening.seats[puzzle.game.viewer].hand);
    for (let j=0; j<40 && outcome(puzzle,branch) === undefined; j++) {
      branch = step(puzzle.game,branch);
      const web = branch.moves.at(-1)!;
      const has = (key:string) => table.board.targets.some(t => t.key === key);
      let f;
      if (has('hint')) {
        tap('hint');
        f = tap(web.kind === 'PASS' ? 'pass' : web.kind === 'YIELD_TO_TEAM' ? 'yield' : 'play');
      } else if (has('play')) f = tap('play');
      else f = send('tick');
      const move = m.challenge!.moves.at(-1)!;
      expect(move.seat).toBe((web.seat+6-puzzle.game.viewer)%6);
      expect(move.kind).toBe(web.kind);
      expect(move.cards.map(c=>c.id)).toEqual(web.cards.map(c=>c.id));
      expect(m.challenge!.done).toBe(outcome(puzzle,branch));
      if (f.save) save = f.save;
    }
    expect(m.challenge!.done, '第 '+(i+1)+' 关').toBe(true);
    expect(JSON.parse(save).match).toEqual(original);
    send('tick');
    expect(m.sheet).toBe('challengeEnd');
    tap('challenges');
  }
  tap('back');
  expect(m.match).toEqual(original);
  expect(m.career.count).toBe(0);
  expect(m.recent).toEqual([]);
  expect(screen(save).table.model.solved).toHaveLength(puzzles.length);
  tap('resume');
  expect(m.match).toEqual(original);
});

it.each([[390,844], [844,390], [1220,740]])('残局失败、重试、切后台和退出不覆盖进度 %i × %i', (w,h) => {
  const raw = snapshot();
  const { table, tap, send } = screen(raw,w,h);
  const m = table.model;
  tap('challenges');
  for (let i=0; i<puzzles.length; i++) tap('puzzle-'+i);
  tap('puzzle-28');
  expect(tap('playPuzzle').save).toBeUndefined();
  const hand = m.match!.state.seats[0].hand;
  expect(tap('pass').save).toBeUndefined();
  expect(m.challenge!.done).toBe(false);
  send('tick');
  tap('retryPuzzle');
  expect(m.match!.state.seats[0].hand).toEqual(hand);
  send('suspend');
  expect(m.sheet).toBe('paused');
  send('wake');
  tap('preferences');
  expect(JSON.parse(tap('smartFollow').save!).match).toEqual(JSON.parse(raw).match);
  tap('back');
  tap('home');
  tap('back');
  expect(m.solved).toHaveLength(0);
  expect(m.match).toEqual(JSON.parse(raw).match);
});

it('旧档牌谱跨局保留，回看重打后仍能继续进行中的比赛', () => {
  const match = deal(defaults,undefined,7);
  while(!match.state.settlement) advance(match);
  const old = screen(snapshot(match));
  old.tap('resume');
  const save = old.tap('next').save!;
  const { table, tap, send } = screen(save);
  const current = JSON.parse(save).match;
  tap('career');
  tap('archive');
  tap('round-0');
  expect(table.model.match!.state).toEqual(match.tape!.start);
  send('key:next');
  expect(table.model.cursor!.index).toBe(1);
  send('key:prev');
  expect(table.model.cursor!.index).toBe(0);
  tap('myMove');
  send('key:enter');
  expect(table.model.practice).toBe(true);
  tap('auto');
  for (let i=0; i<12; i++) expect(send('tick').save).toBeUndefined();
  tap('paused');
  tap('home');
  expect(table.model.sheet).toBe('archive');
  expect(table.model.playing).toBe(false);
  tap('round-0');
  tap('myMove');
  tap('retry');
  tap('auto');
  tap('finish');
  for (let i=0;i<500 && !table.model.match!.state.settlement;i++) expect(send('tick').save).toBeUndefined();
  expect(table.model.rematch).toBeDefined();
  expect(table.board.ops.some(o=>o[5]==='返回牌谱')).toBe(true);
  tap('endReview');
  expect(table.model.sheet).toBe('archive');
  expect(table.model.match).toEqual(current);
  tap('back');
  tap('back');
  tap('resume');
  expect(table.model.match).toEqual(current);
  const all = Array.from({length:10}, () => table.model.recent[0]);
  expect(recentRounds([null, {}, ...all])).toHaveLength(6);
});

it('恢复备份前需要确认，备份损坏和取消都不会写盘，保存失败支持重试', () => {
  const raw = snapshot(), { table, tap, send } = screen('broken');
  const backup = (text:string) => table.event('backup',1100,650,0,0,text);
  expect(backup('broken too').save).toBeUndefined();
  expect(table.model.sheet).toBe('damaged');
  expect(backup(raw).save).toBeUndefined();
  expect(table.model.sheet).toBe('recovery');
  expect(send('key:escape').save).toBeUndefined();
  expect(tap('start').save).toBeUndefined();
  expect(JSON.parse(tap('recover').save!).match).toEqual(JSON.parse(raw).match);
  tap('resume');
  send('saveError');
  expect(table.model.sheet).toBe('saveFailed');
  expect(send('tick').after).toBe(0);
  expect(JSON.parse(tap('retrySave').save!).match).toEqual(JSON.parse(raw).match);
  expect(table.model.sheet).toBe('');
});

it.each([[390,844],[844,390],[1220,740]])('复盘拖动可定位首尾，取消后回到原手 %i × %i', (w,h) => {
  const match = deal(defaults,undefined,1);
  while(!match.state.settlement) advance(match);
  const {table,tap,send} = screen(snapshot(match),w,h);
  tap('resume');
  tap('review');
  const bar = table.board.targets.find(t=>t.key==='seek')!;
  const at = (v:number) => (bar.x+8+v*(bar.w-16))*table.board.scale;
  const y = (bar.y+bar.h/2)*table.board.scale;
  send('down',at(0.5),y);
  const last = match.tape!.actions.length-1;
  expect(table.model.cursor!.index).toBe(Math.round(last/2));
  const f = send('drag',at(1),y);
  expect(f).toMatchObject({unchangedDrag:false});
  expect(f.save).toBeUndefined();
  expect(table.model.cursor!.index).toBe(last);
  send('cancel');
  expect(table.model.cursor!.index).toBe(0);
  send('down',at(0),y);
  send('up',at(1),y);
  expect(table.model.cursor!.index).toBe(last);
  tap('endReview');
  expect(table.model.match).toEqual(match);
});

it('下一关跳过已破题，最后一关之后回到最早未破题', async () => {
  const { nextUnsolved, solvedPuzzles } = await import('@gouji/table/puzzles');
  const cleared = solvedPuzzles([-1,0,0,1,'2',null,35]);
  expect(cleared).toEqual([0,1]);
  expect(nextUnsolved(34,cleared)).toBe(2);
  expect(nextUnsolved(0,new Set(cleared))).toBe(2);
  expect(nextUnsolved(34,new Set(puzzles.keys()))).toBeUndefined();
});
