import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOT_LEVELS, BOT_PROFILES, RULE_PRESETS } from '@gouji/shared';
import { actor, advance, deal, defaults, delay, viewFor } from '../src/match.js';
import { Table } from '../src/index.js';

function device(w = 1250, h = 740, raw = '') {
  const table = new Table();
  const send = (type: string, x = 0, y = 0) => table.event(type, w, h, x, y, raw);
  send('load');
  function tap(key: string) {
    const target = table.board.targets.find((t) => t.key === key);
    if (!target) throw Error('缺少按钮 ' + key);
    const s = table.board.scale;
    const x = (target.x + target.w / 2) * s,
      y = (target.y + target.h / 2) * s;
    expect(table.board.hit(x, y)).toBe(key);
    send('down', x, y);
    return send('up', x, y);
  }
  return { table, send, tap };
}

describe('原生单机牌局', () => {
  // Use the same opening as the Apple interaction test.
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.000000001);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('新场轮换五名牌友', () => {
    const rosters = new Set<string>();
    for (let seed = 0; seed < 10; seed++) {
      const match = deal(defaults, undefined, seed);
      rosters.add(match.avatars.join(','));
      expect(new Set(match.avatars).size).toBe(6);
      for (const p of match.state.seats.slice(1)) {
        expect(BOT_PROFILES.find(q => q.nickname === p.nickname)?.avatar).toBe(match.avatars[p.seat]);
      }
    }
    expect(rosters.size).toBeGreaterThan(1);
  });

  it('点击牌友头像不展示打法或改变牌局', () => {
    const { tap, table, send } = device();
    tap('start');
    const match = table.model.match!;
    const seq = match.seq;
    for (const seat of match.state.seats.slice(1)) {
      const { x, y } = table.board.metrics!.seatPos[seat.seat]!;
      const scale = table.board.scale;
      expect(table.board.hit(x * scale, y * scale)).toBe('');
      send('down', x * scale, y * scale);
      const frame = send('up', x * scale, y * scale);
      expect(frame.ops.some(o => o[0] === 2 && o[5].startsWith(seat.nickname + ' · '))).toBe(false);
      expect(frame.save).toBeUndefined();
      expect(match.seq).toBe(seq);
    }
  });

  it('五套预设、两种副数、四档 AI 可在本机打完并带贡续局', () => {
    let tribute = false;
    for (let i = 0; i < RULE_PRESETS.length; i++)
      for (const decks of [4, 6] as const) {
        const options = { ...defaults, preset: i, decks, level: BOT_LEVELS[(i + decks) % 4], avatar: 9 };
        const first = deal(options, undefined, 100 + i);
        expect(new Set(first.avatars).size).toBe(6);
        for (let j = 0; j < 900 && !first.state.settlement; j++) advance(first);
        expect(first.state.settlement?.rankings.length).toBe(6);
        const second = deal(options, first, 200 + i);
        expect(second.state.roundNumber).toBe(2);
        expect(second.avatars).toEqual(first.avatars);
        expect(second.state.seats.map(p => p.nickname)).toEqual(first.state.seats.map(p => p.nickname));
        expect(second.series.wins[0] + second.series.wins[1]).toBe(1);
        while (second.state.phase !== 'PLAYING' && second.seq < 60) {
          tribute = true;
          advance(second);
        }
        expect(second.state.phase).toBe('PLAYING');
      }
    expect(tribute).toBe(true);
  }, 30000);

  it('普通过牌留一拍，封顶展示一次，真人操作不限时', () => {
    const match = deal(defaults, undefined, 0);
    expect(delay(match, false, 1)).toBe(0);
    const joker = match.state.seats[0].hand.find(c => c.rank === 'BJ')!;
    advance(match, { type: 'PLAY_CARDS', cardIds: [joker.id] });
    expect(delay(match, false, 1)).toBe(1700);
    expect(delay(match, false, 4)).toBeGreaterThan(1200);
    advance(match);
    expect(delay(match, false, 1)).toBe(0);

    const round = deal(defaults, undefined, 1);
    for (let i = 0; i < 300 && !round.state.settlement; i++) {
      advance(round);
      if (round.previous !== 'PASS' || round.state.turnSubState.kind !== 'NORMAL_CLOCKWISE') continue;
      expect(delay(round, true, 1)).toBe(1000);
      expect(delay(round, true, 2)).toBe(800);
      expect(delay(round, true, 4)).toBe(700);
      return;
    }
    throw Error('未遇到普通过牌');
  });

  it('观战加速只在本局走科后生效，续局与重启保留自己的节奏', () => {
    const match = deal(defaults, undefined, 4);
    while (!match.state.seats[0].finishRank && !match.state.settlement) advance(match);
    const save = JSON.stringify({ version: 1, match, settings: defaults, scene: 0, speed: 0.75, muted: false });
    const { table, tap, send } = device(1250, 740, save);
    const base = tap('resume').after;
    expect(base).toBeGreaterThan(0);
    expect(tap('watchSpeed').after).toBe(Math.round(base / 2));
    expect(tap('watchSpeed').after).toBe(Math.round(base / 4));
    const saved = send('tick').save!;
    expect(device(1250, 740, saved).table.model).toMatchObject({ speed: 0.75, watchSpeed: 1 });
    for (let i = 0; i < 300 && !table.model.match!.state.settlement; i++) send('tick');
    tap('next');
    expect(table.model).toMatchObject({ speed: 0.75, watchSpeed: 1 });
  });

  it('暂停时自动动作失效，进程重启后继续同一局，操作栏不随选择挪动', () => {
    const { table, tap, send } = device();
    tap('start');
    tap('paused');
    const match = table.model.match!;
    const initial = match.seq;
    expect(send('tick').after).toBe(0);
    expect(match.seq).toBe(initial);
    tap('history');
    tap('back');
    expect(table.model.sheet).toBe('paused');
    tap('back');
    for (let i = 0; i < 150 && !viewFor(match).allowedActions.length; i++) send('tick');
    expect(actor(match.state)).toBe(0);
    const targets = () =>
      table.board.targets.filter((t) => !t.key.startsWith('card') && t.key !== 'undo' && t.key !== 'clear');
    expect(table.board.targets.some((t) => t.key === 'undo' || t.key === 'clear')).toBe(false);
    const before = targets();
    tap('hint');
    expect(targets()).toEqual(before);
    expect(table.board.targets.filter((t) => t.key === 'undo' || t.key === 'clear').map((t) => t.key)).toEqual([
      'undo',
      'clear',
    ]);
    const controls = () => table.board.targets.filter((t) => !t.key.startsWith('card'));
    const picked = controls();
    tap('undo');
    expect(controls()).toEqual(before);
    tap('hint');
    expect(controls()).toEqual(picked);
    const raw = tap('home').save;
    expect(raw).toBeUndefined();
    // Save is emitted on accepted moves, without depending on the back button.
    tap('resume');
    const file = tap('sound').save;
    expect(file).toBeTruthy();
    const reopened = device(390, 844, file);
    reopened.tap('resume');
    expect(reopened.table.model.match).toEqual(JSON.parse(JSON.stringify(match)));
    expect(reopened.send('suspend').after).toBe(0);
    expect(reopened.table.model.sheet).toBe('paused');
  });

  it('单机触控可跨牌滑选，横竖屏和六副牌每张牌角都有命中区', () => {
    for (const [w, h] of [
      [320, 568],
      [390, 844],
      [844, 390],
      [1366, 768],
      [900, 900],
    ]) {
      const { table, send, tap } = device(w, h);
      tap('options');
      tap('deck1');
      tap('back');
      tap('start');
      const { board } = table;
      expect(board.handBoxes.length).toBe(table.model.match!.state.seats[0].hand.length);
      for (const c of board.handBoxes) {
        expect(board.hit(c.visibleX * board.scale, c.visibleY * board.scale)).toBe('card' + c.id);
        expect(c.x + c.width).toBeLessThanOrEqual(board.w + 0.1);
        expect(c.y + c.height).toBeLessThanOrEqual(board.h + 0.1);
      }
      const first = board.handBoxes.filter((b) => b.row === 0 && !b.locked);
      expect(first.length).toBeGreaterThan(2);
      send('down', first[0].visibleX * board.scale, first[0].visibleY * board.scale);
      send('drag', first[2].visibleX * board.scale, first[2].visibleY * board.scale);
      expect(table.model.selected).toEqual(new Set(first.slice(0, 3).map((c) => c.id)));
    }
  });

  it('竖屏五景的主体在屏内，切换夜景不改变选牌或出牌区', () => {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
    ]) {
      const { table, tap } = device(width, height);
      tap('start');
      const card = table.board.handBoxes.find((b) => !b.locked)!;
      const { scale } = table.board;
      for (const type of ['down', 'up'])
        table.event(type, width, height, card.visibleX * scale, card.visibleY * scale);
      const { selected } = table.model;
      expect(selected.size).toBeGreaterThan(0);
      const targets = table.board.targets;
      const original = table.board.ops.filter((op) => op[0] === 1 && /^(card|avatar)/.test(op[5]));
      for (const landmark of [0.22, 0.165, 0.12, 0.082, 0.782]) {
        const { ops } = tap('scene');
        const [, x, , w] = ops[0];
        expect(x + w * landmark).toBeGreaterThan(0);
        expect(x + w * landmark).toBeLessThan(table.board.w);
        expect(ops.some((op) => op[5] === 'night-button.png')).toBe(landmark === 0.22);
        expect(ops.filter((op) => op[0] === 1 && /^(card|avatar)/.test(op[5]))).toEqual(original);
        expect(table.board.targets).toEqual(targets);
        expect(table.model.selected).toEqual(selected);
      }
    }
  });

  it('损坏存档不得静默覆盖', () => {
    const { table, tap } = device(390, 844, 'invalid');
    expect(table.model.sheet).toBe('damaged');
    tap('back');
    expect(tap('sound').save).toBeUndefined();
    expect(tap('start').save).toBeUndefined();
    expect(tap('start').save).toBeTruthy();
  });
});
