import { expect, it } from 'vitest';
import { dispatch } from '../menus.js';
import type { Op } from '../src/paint.js';

it('手机设置支持触摸、拖动和系统返回，隐藏桌面窗口选项', () => {
  let time = 0;
  function send(type: string, x = 0, y = 0) {
    const input = [type, 1080, 2280, x, y, '', [0, 0, 0, 60], time += 250, 2.75, true];
    return JSON.parse(dispatch(JSON.stringify(input))) as { ops: Op[]; scale: number; save?: string; unchangedDrag?: boolean };
  }
  let frame = send('load');
  function point(label: string) {
    const op = frame.ops.find(o => o[5] === label);
    expect(op, label).toBeDefined();
    return [op![1] * frame.scale, op![2] * frame.scale] as const;
  }
  function tap(label: string) {
    const xy = point(label);
    send('down', ...xy);
    frame = send('up', ...xy);
  }
  tap('设置');
  tap('画面');
  expect(frame.ops.some(op => ['窗口分辨率', '全屏模式', '界面缩放', '垂直同步'].includes(String(op[5])))).toBe(false);
  tap('30');
  expect(JSON.parse(frame.save!).preferences.fps).toBe(30);
  tap('声音');
  const [, y] = point('音乐音量');
  send('down', 540, y);
  const drag = send('drag', 690, y);
  expect(drag.unchangedDrag).toBe(false);
  frame = send('up', 690, y);
  const volume = JSON.parse(frame.save!).preferences.volume.music;
  expect(volume).toBeGreaterThan(50);
  expect(volume).toBeLessThan(100);
  frame = send('key:escape');
  point('quick.png');
});
