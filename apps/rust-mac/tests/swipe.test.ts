import { expect, it } from 'vitest';
import { Table } from '../src/index.js';
import { fixtureSave } from './fixture.js';
import { holdMs } from '@gouji/table/tableFeel';

function phone() {
  const table = new Table();
  let now = 1000;
  const raw = fixtureSave(true);
  const send = (type: string, x = 0, y = 1226, history?: number[], elapsed = 9) =>
    table.event(type, 840, 1776, x, y, type === 'load' ? raw : '', [0,0,0,44], now += elapsed, 350/160, true, history);
  send('load');
  send('key:menu-resume');
  return { table, send, ids: () => [...table.model.selected] };
}

it('跨行滑选保留 Android 合并的转弯和回划，撤回仍只占一步', () => {
  const a = phone(), b = phone();
  const path = [405,1226,495,1320];
  for (const ui of [a,b]) ui.send('down',118);
  a.send('drag',405);
  a.send('drag',495,1320);
  a.send('drag',550,1414);
  b.send('drag',550,1414,path);
  expect(b.ids()).toEqual([103,319,98,99,100,155,314,30,31,85,126]);
  expect(b.ids()).toEqual(a.ids());
  b.send('drag',340,1226,[496,1320,405,1226]);
  b.send('up',340);
  expect(b.ids()).toEqual([103,319,98,99,100]);
  expect(b.table.model.undo).toEqual([[]]);
});

it('移动未换牌时不重建牌桌，后续抬牌、触感和取消照常生效', () => {
  const { send, table, ids } = phone();
  send('down',48);
  expect(send('drag',241)).toMatchObject({ haptic:true });
  const board = table.board;
  expect(send('drag',243)).toMatchObject({ unchangedDrag:true, ops:[] });
  expect(table.board).toBe(board);
  expect(ids()).toEqual([269,103,319,98]);
  expect(send('frame').ops.length).toBeGreaterThan(100);
  expect(send('drag',350)).toMatchObject({ haptic:true, unchangedDrag:false });
  expect(ids()).toEqual([269,103,319,98,99,100]);
  send('cancel');
  expect(ids()).toEqual([]);
  expect(table.model.undo).toEqual([]);
});

it('长按时的轻微抖动不会开始滑选，越过邻牌再退回则确实选中', () => {
  const { send, ids } = phone();
  send('down',48);
  send('drag',49,1226,[50,1226,49,1226]);
  send('up',49,1226,undefined,holdMs);
  expect(ids()).toEqual([]);
  send('down',48);
  send('drag',49,1226,[118,1226]);
  send('up',49,1226,undefined,holdMs);
  expect(ids()).toEqual([269]);
});
