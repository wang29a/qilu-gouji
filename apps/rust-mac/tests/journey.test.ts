import { expect, it, vi } from 'vitest';
import { BOT_PROFILES, JOURNEY, journeyLineup, journeyStop } from '@gouji/shared';
import { deal, defaults } from '../src/match.js';
import { screen } from './screen.js';

it('七站使用真实预设，阵容不重名，未晋级不能跳站', () => {
  JOURNEY.forEach((stop, i) => {
    const config = journeyStop(i,i);
    expect(config.rules.id).toBe(stop.preset);
    expect(() => journeyStop(i,i-1)).toThrow();
    for (const p of BOT_PROFILES) {
      const names = journeyLineup(i,p.nickname).map(n => BOT_PROFILES[n].nickname);
      expect(new Set([p.nickname,...names]).size).toBe(6);
      const portraits = journeyLineup(i,'我',p.avatar).map(n => BOT_PROFILES[n].avatar);
      expect(new Set([p.avatar,...portraits]).size).toBe(6);
    }
    const game = deal({ ...defaults, ...{ preset:config.preset, series:config.series, level:config.level } },undefined,54,i);
    expect(game.state.seats[3].nickname).toBe(BOT_PROFILES[stop.seats[2]].nickname);
  });
});

it.each([[390,844],[844,390],[1220,740]])('江湖独立续局，普通存档不变 %i × %i',(w,h) => {
  const normal = deal(defaults,undefined,24);
  const old = JSON.stringify({version:1, settings:defaults, speed:1, muted:false, scene:0, match:normal});
  const {tap, table} = screen(old,w,h);
  tap('journey');
  tap('stop-6');
  expect(table.board.targets.some(t=>t.key==='enterStage')).toBe(false);
  tap('stop-0');
  const raw = tap('enterStage').save!;
  expect(JSON.parse(raw).match).toEqual(JSON.parse(old).match);
  const second = screen(raw,w,h);
  second.tap('journey');
  second.tap('enterStage');
  expect(second.table.model.match!.state.matchId).toBe(table.model.match!.state.matchId);
  second.send('back');
  second.tap('home');
  second.tap('resume');
  expect(second.table.model.match!.state.matchId).toBe(normal.state.matchId);
});

it('一局获胜不跳站，赢下整场后才晋级，重启仍可接下一站', () => {
  const {table, tap, send} = screen();
  tap('journey');
  const random = vi.spyOn(Math,'random').mockReturnValue(2/1e9);
  let raw = '';
  try {
    for (let round=0;round<2;round++) {
      tap(round ? 'next' : 'enterStage');
      const m = table.model;
      tap('auto');
      for (let n=0;n<600 && !m.match!.state.settlement;n++) raw = send('tick').save!;
      expect(m.match!.state.settlement?.winningTeam).toBe(0);
      if (!round) expect(m.cleared).toBe(0);
    }
  } finally { random.mockRestore(); }
  expect(table.model.cleared).toBe(1);
  tap('route');
  expect(table.model.page).toBe(1);
  const loaded = screen(raw);
  loaded.tap('journey');
  loaded.tap('enterStage');
  expect(loaded.table.model.match?.stage).toBe(1);
});
