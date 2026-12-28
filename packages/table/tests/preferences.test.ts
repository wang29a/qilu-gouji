import { expect, it } from 'vitest';
import { tablePreferences } from '../src/preferences.js';

it('旧存档沿用原开关，新设置保持默认，不共享可变对象', () => {
  const legacy = tablePreferences({ enterPlay: false, openingDeal: false });
  expect(legacy).toMatchObject({ enterPlay: false, openingDeal: false, confirmPlay: false,
    fps: 60, animationRate: 1, fullscreen: false, vsync: true });
  legacy.volume.music = 0;
  legacy.keys.play = 's';
  expect(tablePreferences()).toMatchObject({ volume: { music: 100 }, keys: { play: 'enter' } });
});

it('忽略无效显示参数、非数字音量和冲突按键', () => {
  const bad = tablePreferences({ fps: -1, resolution: 123, animationRate: 0,
    volume: { music: -5, effects: 125, voice: '80' }, keys: { pass: 'h' } });
  expect(bad.volume).toEqual({ music: 0, effects: 100, voice: 100 });
  expect(bad.keys).toEqual(tablePreferences().keys);
  expect(bad).toMatchObject({ fps: 60, resolution: 1, animationRate: 1 });
  expect(tablePreferences({ keys: { hint: 'escape' } }).keys.hint).toBe('h');
});
