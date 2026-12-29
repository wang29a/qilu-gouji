import { afterEach, describe, expect, it, vi } from 'vitest';
import { Table } from '../src/index.js';
import type { Insets, Op } from '../src/paint.js';
import { applyAction } from '@gouji/engine';
import { deal, defaults, viewFor } from '../src/match.js';

const face = (op: Op) => op[0] === 1 && op[5].startsWith('card');
const has = (ops: Op[], name: string) => ops.some((op) => op[5] === name);

function screen(w = 1220, h = 760, edges: Insets = [0, 0, 0, 0], save = '') {
  vi.spyOn(Math, 'random').mockReturnValue(0.000000001);
  const table = new Table();
  let time = 100;
  function send(type: string, x = 0, y = 0) {
    return table.event(type, w, h, x, y, save, edges, time);
  }
  send('load');
  function tap(key: string) {
    const { targets, scale } = table.board;
    const t = targets.find((t) => t.key === key)!;
    const x = (t.x + t.w / 2) * scale,
      y = (t.y + t.h / 2) * scale;
    expect(table.board.hit(x, y)).toBe(key);
    send('down', x, y);
    return send('up', x, y);
  }
  function frame(ms: number) {
    time += ms;
    const result = send('frame');
    expect(result.repaintOnly).toBe(true);
    expect(result.save).toBeUndefined();
    expect(result.sound).toBe('');
    return result;
  }
  return { table, tap, send, frame };
}
afterEach(() => {
  vi.restoreAllMocks();
});

describe('原生全屏和触控', () => {
  it.each([
    [2608, 1200, [144, 0, 0, 60]],
    [2608, 1200, [0, 0, 147, 60]],
    [1200, 2608, [0, 144, 0, 60]],
    [2400, 1080, [0, 0, 0, 0]],
    [1080, 2520, [0, 102, 0, 48]],
    [2176, 1812, [0, 68, 0, 56]],
    [1812, 2176, [68, 0, 0, 56]],
    [932, 430, [59, 0, 59, 21]],
    [390, 844, [0, 47, 0, 34]],
    [568, 320, [22, 0, 0, 16]],
  ] as [number, number, Insets][])('画布铺满 %i × %i，按钮和手牌避开安全区 %j', (w, h, edges) => {
    const [l, t, r, bt] = edges;
    const { table, tap } = screen(w - l - r, h - t - bt, edges);
    for (const action of ['', 'options', 'back', 'start', 'scene', 'paused']) {
      if (action) tap(action);
      const { ops, scale, targets } = table.board;
      const [, x, y, bw, bh] = ops[0];
      expect(x * scale + l).toBeLessThan(0.001);
      expect(y * scale + t).toBeLessThan(0.001);
      expect((x + bw) * scale + l).toBeGreaterThan(w - 0.001);
      expect((y + bh) * scale + t).toBeGreaterThan(h - 0.001);
      for (const target of targets) {
        expect(target.x * scale).toBeGreaterThanOrEqual(-0.001);
        expect(target.y * scale).toBeGreaterThanOrEqual(-0.001);
        expect((target.x + target.w) * scale).toBeLessThanOrEqual(w - l - r + 0.001);
        expect((target.y + target.h) * scale).toBeLessThanOrEqual(h - t - bt + 0.001);
      }
    }
  });
});

describe('原生牌局的动画和逻辑使用不同的时钟', () => {
  it('快速对局也等慢速发牌落稳，换人时高光留在座位上', () => {
    const { table, tap, send, frame } = screen();
    table.model.speed = 4;
    table.model.preferences.animationRate = 0.75;
    const start = tap('start');
    expect(start.after).toBeGreaterThan(1400 / 0.75);
    frame(start.after);
    const old = table.board.focus!.actor;
    const turn = send('tick');
    expect(turn.after).toBeGreaterThan(1200);
    const seats = table.board.metrics!.seatPos;
    const next = table.board.focus!.actor;
    expect(old).not.toBe(next);
    const lights = frame(150).ops.filter(o => o[5] === 'glow.png' && o[3] > table.board.metrics!.seatW * 1.8);
    for (const seat of [old, next]) {
      const { x, y } = seats[seat];
      expect(lights.some(o => Math.hypot(o[1] + o[3] / 2 - x, o[2] + o[4] / 2 - y) < 1)).toBe(true);
    }
  });
  it('关闭开局发牌后直接显示完整手牌，山水动效仍然播放', () => {
    const { table, tap, frame } = screen();
    table.model.preferences.openingDeal = false;
    const started = tap('start');
    expect(has(started.ops, 'back.png')).toBe(false);
    expect(started.ops.filter(face)).toHaveLength(table.board.handBoxes.length);
    expect(frame(350).redraw).toBeGreaterThan(16);
  });
  it('发牌先飞向各座再逐张入手，静置只动山水，不推进 AI，不写盘', () => {
    const { table, tap, frame } = screen();
    const started = tap('start');
    expect(started.ops.filter(face)).toHaveLength(0);
    const before = JSON.stringify(table.model.match);
    const during = frame(317);
    expect(during.redraw).toBe(16);
    expect(has(during.ops, 'back.png')).toBe(true);
    expect(during.ops.filter(face).length).toBeGreaterThan(0);
    expect(during.ops.filter(face).length).toBeLessThan(table.board.handBoxes.length);
    expect(frame(850).redraw).toBe(16);
    const done = frame(240);
    expect(done.ops.filter(face).length).toBe(table.board.handBoxes.length);
    expect(done.redraw).toBeGreaterThan(16);
    const idle = frame(7777);
    expect(idle.ops).not.toEqual(done.ops);
    expect(idle.ops.filter(face)).toEqual(done.ops.filter(face));
    expect(JSON.stringify(table.model.match)).toBe(before);
  });
  it('点击跳过发牌，抬牌中途可退选，重启续局不重播', () => {
    const { table, tap, frame, send } = screen();
    const saved = tap('start').save;
    const c = table.board.handBoxes.find((c) => !c.locked)!;
    const position = (ops: Op[]) => ops.filter(face)[c.order][2];
    const x = c.visibleX * table.board.scale,
      y = c.visibleY * table.board.scale;
    send('down', x, y);
    send('up', x, y);
    const mid = frame(26);
    expect(has(mid.ops, 'back.png')).toBe(false);
    expect(position(mid.ops)).toBeLessThan(c.y);
    expect(position(mid.ops)).toBeGreaterThan(c.y - table.board.metrics!.lift);
    tap('clear');
    expect(position(frame(0).ops)).toBeCloseTo(position(mid.ops));
    expect(position(frame(250).ops)).toBeCloseTo(c.y);
    const dealtCount = table.board.handBoxes.length;
    tap('paused');
    expect(frame(5).redraw).toBe(0);
    const resumed = screen(390, 844, [0, 0, 0, 0], saved);
    expect(resumed.tap('resume').ops.filter(face)).toHaveLength(dealtCount);
    expect(resumed.frame(200).redraw).toBeGreaterThan(16);
    expect(resumed.send('suspend').redraw).toBe(0);
  });
  it('出牌从本人手牌位置起飞，余牌收拢，转屏后只画落点', () => {
    const { table, tap, send, frame } = screen();
    tap('start');
    frame(1200);
    for (let i = 0; i < 100 && !viewFor(table.model.match!).allowedActions.length; i++) {
      send('tick');
      frame(440);
    }
    tap('hint');
    frame(320);
    const source = table.board.handBoxes.find((c) => table.model.selected.has(c.id))!;
    const locked = JSON.stringify(table.model.match);
    tap('play');
    const played = frame(1);
    const trick = table.board.trick!;
    expect(trick.seat).toBe(0);
    const tex = table.board.ops[trick.start][5];
    expect(
      played.ops.some(
        (op) => op[5] === tex && op[0] === 1 &&
          Math.abs(op[1] + op[3] / 2 - source.x - source.width / 2) < 9 &&
          Math.abs(op[2] + op[4] / 2 - source.y - source.height / 2) < 9 &&
          op[6] > 0 && op[6] < 0.03
      )
    ).toBe(true);
    expect(JSON.stringify(table.model.match)).not.toBe(locked);
    const moving = frame(90);
    expect(moving.ops.filter(face)).not.toEqual(table.board.ops.filter(face));
    const rotated = table.event('resize', 390, 844);
    expect(rotated.ops.filter(face)).toEqual(table.board.ops.filter(face));
  });
  it('关闭动画后使用静态帧，设置可持久化', () => {
    const { tap } = screen();
    tap('options');
    const f = tap('motion').save!;
    const other = screen(390, 844, [0, 0, 0, 0], f);
    expect(other.table.model.motion).toBe(false);
    const first = other.tap('start');
    expect(first.redraw).toBe(0);
    expect(first.ops.filter(face).length).toBe(other.table.board.handBoxes.length);
    expect(other.frame(123).ops).toEqual(first.ops);
  });
  it.each([[1220, 760], [390, 844], [568, 320]])('够级无人接时在原出牌人旁短暂盖领牌印 %i × %i', (w, h) => {
    const match = deal(defaults, undefined, 3);
    const two = match.state.seats[3].hand.find(c => c.rank === '2')!;
    const action = { type: 'PLAY_CARDS' as const, cardIds: [two.id] };
    match.state = applyAction(match.state, 3, action).state;
    match.tape!.actions.push(action);
    match.seq++;
    const raw = JSON.stringify({ version: 1, match, settings: defaults, motion: true, scene: 0, speed: 1, muted: true });
    const { table, tap, frame } = screen(w, h, [0, 0, 0, 0], raw);
    tap('resume');
    frame(1200);
    tap('pass');
    expect(table.model.match!.state.turnSubState).toMatchObject({ kind: 'LEAD', actor: 3 });
    const ops = frame(260).ops;
    const stamps = ops.filter(op => op[5] === 'stamp-lead.png');
    expect(stamps).toHaveLength(1);
    const m = table.board.metrics!;
    const seat = m.seatPos[3];
    expect(stamps[0][1]).toBeGreaterThan(seat.x);
    expect(stamps[0][1] + stamps[0][3]).toBeLessThan(m.width);
    expect(has(frame(800).ops, 'stamp-lead.png')).toBe(false);
  });

  it('加速整局可收牌、走科、进还贡，动画结束后仍能直接下一局', () => {
    const { table, tap, send, frame } = screen();
    tap('start');
    frame(1100);
    tap('auto');
    let swept = false,
      rank = false,
      transfer = false;
    for (let i = 0; i < 900 && !table.model.match!.state.settlement; i++) {
      const prev = table.board.trick;
      send('tick');
      const moving = frame(158);
      if (prev && !table.board.trick && table.board.dialogStart < 0) {
        swept ||= moving.ops.filter(face).length > table.board.handBoxes.length;
      }
      rank ||= has(moving.ops, 'stamp-head.png') || has(moving.ops, '头科');
      frame(840);
    }
    expect(table.model.match!.state.settlement).toBeTruthy();
    expect(swept && rank).toBe(true);
    tap('next');
    frame(1200);
    tap('auto');
    for (let i = 0; i < 65 && table.model.match!.state.phase !== 'PLAYING'; i++) {
      send('tick');
      transfer ||= has(frame(200).ops, 'back.png');
      frame(400);
    }
    expect(transfer).toBe(true);
  });
});

it('两倍动画速度提前完成发牌，不改变 AI 思考计时和手牌', () => {
  const a = screen(), b = screen();
  b.table.model.preferences.animationRate = 2;
  const start = a.tap('start'), faster = b.tap('start');
  expect(start.after).toEqual(faster.after);
  const fast = b.frame(735).ops.filter(face);
  expect(a.frame(735).ops.filter(face).length).toBeLessThan(fast.length);
  expect(fast).toEqual(a.frame(735).ops.filter(face));
});

it.each([0.75, 1, 2])('拦点双击与朱笔在第一张牌着桌时对齐，动画倍率 %s', animationRate => {
  const match = deal(defaults, undefined, 1);
  const kings = match.state.seats[1].hand.filter(c => c.rank === 'K').slice(0, 2);
  const action = { type: 'PLAY_CARDS' as const, cardIds: kings.map(c => c.id) };
  match.state = applyAction(match.state, 1, action).state;
  match.tape!.actions.push(action);
  match.seq++;
  const save = { version: 1, match, settings: defaults, motion: true, scene: 0, speed: 1, muted: false,
    preferences: { animationRate } };
  function reply(options: object) {
    const ui = screen(1220, 760, [0, 0, 0, 0], JSON.stringify({ ...save, ...options }));
    ui.tap('resume');
    ui.frame(1000);
    return { ...ui, parts: ui.send('tick').mix ?? [] };
  }
  const { parts, frame } = reply({});
  const parry = parts.find(p => p[0] === 'parry')!;
  const drop = parts.find(p => p[0] === 'group')!;
  const at = parry[1] / 24 + 38;
  expect(at).toBeCloseTo(drop[1] / 24 + 40, 1);
  expect(parts.some(p => p[0] === 'duel' || p[0].startsWith('voice'))).toBe(false);
  expect(has(frame(at - 10).ops, 'brush.png')).toBe(false);
  expect(frame(100 / animationRate).ops.filter(o => o[5] === 'brush.png')).toHaveLength(2);
  expect(has(frame(600 / animationRate).ops, 'brush.png')).toBe(false);
  const still = reply({ motion: false });
  expect(still.parts.find(p => p[0] === 'parry')![1]).toBe(0);
  expect(has(still.frame(260).ops, 'brush.png')).toBe(false);
  const quiet = reply({ audio: { effects: false } });
  expect(quiet.parts.every(p => p[0].startsWith('call'))).toBe(true);
  match.state.seats[1].openedPoint = true;
  const ordinary = reply({});
  expect(ordinary.parts.some(p => p[0] === 'parry')).toBe(false);
  expect(has(ordinary.frame(at + 60).ops, 'brush.png')).toBe(false);
});
