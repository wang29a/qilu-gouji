import { expect } from 'vitest';
import { Table } from '../src/index.js';
import { paintMenu } from '../menus.js';

export function screen(raw = '', width = 1100, height = 650) {
  const table = new Table(paintMenu);
  let now = 1000;
  const send = (type: string, x = 0, y = 0, elapsed = 16) => table.event(type, width, height, x, y, raw, undefined, now += elapsed);
  send('load');
  function tap(key: string) {
    const area = table.board.targets.find(t => t.key === key);
    if (!area) throw Error('没有找到 ' + key);
    const x = (area.x + area.w / 2) * table.board.scale;
    const y = (area.y + area.h / 2) * table.board.scale;
    expect(table.board.hit(x, y)).toBe(key);
    send('down',x,y);
    return send('up',x,y);
  }
  return { table, send, tap };
}
