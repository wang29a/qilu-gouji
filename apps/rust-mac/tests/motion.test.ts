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
  const { parts, frame, table } = reply({});
  const parry = parts.find(p => p[0] === 'parry')!;
  const drop = parts.find(p => p[0] === 'group')!;
  const at = parry[1] / 24 + 38;
  expect(at).toBeCloseTo(drop[1] / 24 + 40, 1);
  expect(parts.some(p => p[0] === 'duel' || p[0].startsWith('voice'))).toBe(false);
  const span = table.board.portraits[4]!;
  const face = table.board.ops[span.start + 1]!;
  const portraitX = (ops: Op[]) => ops.find(op => op[5] === face[5] && op[3] === face[3])![1];
  const approaching = frame(at - 10).ops;
  expect(has(approaching, 'brush.png')).toBe(false);
  expect(portraitX(approaching)).toBeLessThan(face[1]);
  expect(frame(100 / animationRate).ops.filter(o => o[5] === 'brush.png')).toHaveLength(2);
  const settled = frame(600 / animationRate).ops;
  expect(has(settled, 'brush.png')).toBe(false);
  expect(portraitX(settled)).toBe(face[1]);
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

describe('本人出牌后余牌收拢手感', () => {
  const handFaces = (table: Table, ops: Op[]) => ops.filter(face).slice(-table.board.handBoxes.length);

  function readyLead(seed = 1) {
    const match = deal(defaults, undefined, seed);
    match.state.turnSubState = { kind: 'LEAD', actor: 0, mustHangJoker: false, mustPlayFour: false };
    const raw = JSON.stringify({
      version: 1,
      match,
      settings: defaults,
      motion: true,
      scene: 0,
      speed: 1,
      muted: true,
    });
    const ui = screen(1220, 760, [0, 0, 0, 0], raw);
    ui.tap('resume');
    ui.frame(1200);
    return ui;
  }

  function tapCard(ui: ReturnType<typeof screen>, id: number) {
    const box = ui.table.board.handBoxes.find((c) => c.id === id)!;
    const x = box.visibleX * ui.table.board.scale;
    const y = box.visibleY * ui.table.board.scale;
    ui.send('down', x, y);
    ui.send('up', x, y);
  }

  it('单处缺口出牌：近缺口牌先收拢、远牌轻微跟随、全程不交叉并准时归位', () => {
    const ui = readyLead(1);
    const before = ui.table.board.handBoxes;
    const midRank = before[Math.floor(before.length / 2)].rank;
    const playedIds = before.filter((c) => c.rank === midRank).map((c) => c.id);
    for (const id of playedIds) tapCard(ui, id);
    ui.frame(260);
    const preBoxes = ui.table.board.handBoxes;
    const playedBoxes = preBoxes.filter((c) => playedIds.includes(c.id));

    ui.tap('play');
    const afterBoxes = ui.table.board.handBoxes;
    const prevById = new Map(preBoxes.map((c) => [c.id, c]));

    // 对比原均匀缓动：近缺口牌进度领先于远牌，且错峰克制
    const uniformEase = (ms: number) => 1 - (1 - Math.min(1, ms / 205)) ** 3;
    const moving = afterBoxes
      .map((card, index) => {
        const prev = prevById.get(card.id)!;
        const dist = Math.min(...playedBoxes.map((r) => Math.hypot(prev.x - r.x, (prev.baseY - r.baseY) * 1.6)));
        return { card, prev, index, dist };
      })
      .filter((item) => Math.abs(item.prev.x - item.card.x) > 4);
    moving.sort((a, b) => a.dist - b.dist);
    const near = moving[0];
    const far = moving[moving.length - 1];
    expect(far.dist).toBeGreaterThan(near.dist * 2);

    let elapsed = 0;
    for (const step of [16, 16, 16, 16, 32, 32, 32, 32, 38]) {
      const ops = ui.frame(step).ops;
      elapsed += step;
      const faces = handFaces(ui.table, ops);
      expect(faces).toHaveLength(afterBoxes.length);
      // 同行相邻牌全程保持严格从左到右，不交叉穿插
      for (let i = 1; i < afterBoxes.length; i++) {
        const prevL = prevById.get(afterBoxes[i - 1].id)!;
        const prevR = prevById.get(afterBoxes[i].id)!;
        if (prevL.row === prevR.row && afterBoxes[i - 1].row === afterBoxes[i].row) {
          expect(faces[i - 1][1]).toBeLessThan(faces[i][1]);
        }
      }
      if (elapsed === 32 || elapsed === 64) {
        const nearP = (faces[near.index][1] - near.prev.x) / (near.card.x - near.prev.x);
        const farP = (faces[far.index][1] - far.prev.x) / (far.card.x - far.prev.x);
        expect(nearP).toBeCloseTo(uniformEase(elapsed), 2);
        expect(nearP).toBeGreaterThan(farP + 0.04);
        expect(farP).toBeGreaterThan(0);
      }
    }

    // 230ms 时全部准确落位到最终布局
    const settled = handFaces(ui.table, ui.frame(0).ops);
    for (let i = 0; i < afterBoxes.length; i++) {
      expect(settled[i][1]).toBeCloseTo(afterBoxes[i].x, 4);
      expect(settled[i][2]).toBeCloseTo(afterBoxes[i].y, 4);
    }
  });

  it('多处缺口出牌：两处缺口旁余牌均优先收拢，无交叉且及时归位', () => {
    const ui = readyLead(1);
    const before = ui.table.board.handBoxes;
    const two = before.find((c) => c.rank === '2')!;
    const low = before.find((c) => c.rank === '7') ?? before[before.length - 2];
    expect(Math.abs(two.order - low.order)).toBeGreaterThan(5);
    tapCard(ui, two.id);
    tapCard(ui, low.id);
    ui.frame(260);
    const preBoxes = ui.table.board.handBoxes;
    const playedBoxes = preBoxes.filter((c) => c.id === two.id || c.id === low.id);

    ui.tap('play');
    const afterBoxes = ui.table.board.handBoxes;
    const prevById = new Map(preBoxes.map((c) => [c.id, c]));

    const moving = afterBoxes
      .map((card, index) => {
        const prev = prevById.get(card.id)!;
        const dist = Math.min(...playedBoxes.map((r) => Math.hypot(prev.x - r.x, (prev.baseY - r.baseY) * 1.6)));
        return { card, prev, index, dist };
      })
      .filter((item) => Math.abs(item.prev.x - item.card.x) > 4);
    moving.sort((a, b) => a.dist - b.dist);
    const nearFirst = moving[0];
    const farMid = moving[moving.length - 1];

    let elapsed = 0;
    for (const step of [16, 16, 32, 32, 64, 70]) {
      const faces = handFaces(ui.table, ui.frame(step).ops);
      elapsed += step;
      for (let i = 1; i < afterBoxes.length; i++) {
        const prevL = prevById.get(afterBoxes[i - 1].id)!;
        const prevR = prevById.get(afterBoxes[i].id)!;
        if (prevL.row === prevR.row && afterBoxes[i - 1].row === afterBoxes[i].row) {
          expect(faces[i - 1][1]).toBeLessThan(faces[i][1]);
        }
      }
      if (elapsed === 32) {
        const nearP = (faces[nearFirst.index][1] - nearFirst.prev.x) / (nearFirst.card.x - nearFirst.prev.x);
        const farP = (faces[farMid.index][1] - farMid.prev.x) / (farMid.card.x - farMid.prev.x);
        expect(nearP).toBeGreaterThan(farP + 0.03);
      }
    }

    const settled = handFaces(ui.table, ui.frame(0).ops);
    for (let i = 0; i < afterBoxes.length; i++) {
      expect(settled[i][1]).toBeCloseTo(afterBoxes[i].x, 4);
      expect(settled[i][2]).toBeCloseTo(afterBoxes[i].y, 4);
    }
  });

  it('收拢中途衔接悬停与选牌无跳变，普通选牌与禁用动画无回退', () => {
    const ui = readyLead(1);
    const before = ui.table.board.handBoxes;
    const playTarget = before[Math.floor(before.length / 2)];
    tapCard(ui, playTarget.id);
    ui.frame(260);
    ui.tap('play');

    // 收拢中途 32ms 立即悬停，不应出现水平/垂直跳变且悬停抬起即时响应
    const mid = handFaces(ui.table, ui.frame(32).ops);
    const pickIdx = ui.table.board.handBoxes.findIndex((c) => !c.locked);
    const pickCard = ui.table.board.handBoxes[pickIdx];
    const hx = pickCard.visibleX * ui.table.board.scale;
    const hy = pickCard.visibleY * ui.table.board.scale;
    ui.send('hover', hx, hy);
    const afterHover = handFaces(ui.table, ui.frame(0).ops);
    expect(afterHover[pickIdx][1]).toBeCloseTo(mid[pickIdx][1], 4);
    expect(afterHover[pickIdx][2]).toBeCloseTo(mid[pickIdx][2], 4);
    expect(handFaces(ui.table, ui.frame(20).ops)[pickIdx][2]).toBeLessThan(afterHover[pickIdx][2]);

    // 紧接着直接点击选中该牌，也不跳变并即时抬起
    const beforeTap = handFaces(ui.table, ui.frame(0).ops);
    tapCard(ui, pickCard.id);
    const afterTap = handFaces(ui.table, ui.frame(0).ops);
    expect(afterTap[pickIdx][1]).toBeCloseTo(beforeTap[pickIdx][1], 4);
    expect(afterTap[pickIdx][2]).toBeCloseTo(beforeTap[pickIdx][2], 4);
    expect(handFaces(ui.table, ui.frame(24).ops)[pickIdx][2]).toBeLessThan(afterTap[pickIdx][2]);

    // 静置后全部归位
    ui.send('hover', 0, 0);
    const done = handFaces(ui.table, ui.frame(260).ops);
    for (let i = 0; i < ui.table.board.handBoxes.length; i++) {
      expect(done[i][1]).toBeCloseTo(ui.table.board.handBoxes[i].x, 4);
      expect(done[i][2]).toBeCloseTo(ui.table.board.handBoxes[i].y, 4);
    }

    // 普通选牌即时抬起且不改变其他牌水平位置
    const normal = readyLead(1);
    const selIdx = 3;
    const selCard = normal.table.board.handBoxes[selIdx];
    const baseFaces = handFaces(normal.table, normal.frame(0).ops);
    tapCard(normal, selCard.id);
    const lifted = handFaces(normal.table, normal.frame(24).ops);
    expect(lifted[selIdx][2]).toBeLessThan(baseFaces[selIdx][2]);
    expect(lifted[selIdx][1]).toBeCloseTo(baseFaces[selIdx][1], 4);
    expect(lifted[0][1]).toBeCloseTo(baseFaces[0][1], 4);

    // 禁用动画时出牌立即静态落位，无中间帧
    const match = deal(defaults, undefined, 1);
    match.state.turnSubState = { kind: 'LEAD', actor: 0, mustHangJoker: false, mustPlayFour: false };
    const still = screen(
      1220,
      760,
      [0, 0, 0, 0],
      JSON.stringify({ version: 1, match, settings: defaults, motion: false, scene: 0, speed: 1, muted: true })
    );
    still.tap('resume');
    const c = still.table.board.handBoxes[Math.floor(still.table.board.handBoxes.length / 2)];
    tapCard(still, c.id);
    const played = still.tap('play');
    expect(played.redraw).toBe(0);
    const staticFaces = handFaces(still.table, played.ops);
    for (let i = 0; i < still.table.board.handBoxes.length; i++) {
      expect(staticFaces[i][1]).toBe(still.table.board.handBoxes[i].x);
      expect(staticFaces[i][2]).toBe(still.table.board.handBoxes[i].y);
    }
  });
});

describe('五种特殊事件视听方向与无动画克制', () => {
  it('开点、烧牌、反烧、闷三、头科各自具备可辨认层次与落牌对齐，关闭动画零特效', () => {
    const { table, tap, frame } = screen(1220, 760);
    tap('start');
    frame(1400);
    const baseView = viewFor(table.model.match!);
    const makeView = (patch: Partial<typeof baseView>) => ({ ...baseView, ...patch });

    function sampleEvent(
      before: typeof baseView,
      after: typeof baseView,
      events: Parameters<Table['board']['paint']>[1] extends never ? never : any[],
      motion = true,
      atMs = 120
    ) {
      const timeline = (table as any).timeline;
      const old = table.board;
      timeline.bind(old, old, 'tick', 5000, motion, false, before, after, events);
      return timeline.sample(old, 5000 + atMs, 0).ops as Op[];
    }

    // 1. 开点：金线 + 墨托 + 水纹 + 朱砂
    const openOps = sampleEvent(
      baseView,
      baseView,
      [{ type: 'POINT_OPENED', seat: 1 }],
      true,
      120
    );
    expect(has(openOps, 'gold-ray.png')).toBe(true);
    expect(has(openOps, 'wake.png')).toBe(true);
    expect(has(openOps, 'ember.png')).toBe(true);
    expect(has(openOps, 'stamp-point.png')).toBe(true);

    // 2. 烧牌 vs 3. 反烧：反烧额外具有双交叉金线与墨托
    const burnOps = sampleEvent(
      baseView,
      baseView,
      [{ type: 'BURN_STARTED', burner: 1, target: 2, counter: false }],
      true,
      140
    );
    const counterOps = sampleEvent(
      baseView,
      baseView,
      [{ type: 'BURN_STARTED', burner: 2, target: 1, counter: true }],
      true,
      140
    );
    expect(has(burnOps, 'brush.png')).toBe(true);
    expect(has(burnOps, 'ember.png')).toBe(true);
    expect(has(burnOps, 'wake.png')).toBe(true);
    expect(counterOps.filter(o => o[5] === 'stroke.png').length).toBeGreaterThan(burnOps.filter(o => o[5] === 'stroke.png').length);
    expect(counterOps.filter(o => o[5] === 'gold-ray.png').length).toBeGreaterThan(burnOps.filter(o => o[5] === 'gold-ray.png').length);

    // 4. 闷三：由抓闷者指向被闷者的墨笔封锁 + 水纹 + 朱砂印
    const menOps = sampleEvent(
      baseView,
      baseView,
      [{ type: 'MEN_EXECUTED', bySeat: 1, victim: 2 }],
      true,
      140
    );
    expect(has(menOps, 'brush.png')).toBe(true);
    expect(has(menOps, 'stroke.png')).toBe(true);
    expect(has(menOps, 'wake.png')).toBe(true);
    expect(has(menOps, 'stamp-trapped.png')).toBe(true);

    // 5. 头科：同心水纹 + 放射金线冠冕 + 头科印
    const afterHead = makeView({
      seats: baseView.seats.map((s, i) => (i === 1 ? { ...s, finishRank: 1 } : s)),
    });
    const headOps = sampleEvent(
      baseView,
      afterHead,
      [{ type: 'PLAYER_FINISHED_RANK', seat: 1, rank: 1 }],
      true,
      140
    );
    expect(has(headOps, 'wake.png')).toBe(true);
    expect(has(headOps, 'ripple.png')).toBe(true);
    expect(headOps.filter(o => o[5] === 'gold-ray.png').length).toBeGreaterThanOrEqual(5);
    expect(has(headOps, 'stamp-head.png')).toBe(true);

    // 关闭动画时零特效层叠
    const stillOps = sampleEvent(
      baseView,
      afterHead,
      [{ type: 'BURN_STARTED', burner: 2, target: 1, counter: true }, { type: 'MEN_EXECUTED', bySeat: 1, victim: 2 }],
      false,
      140
    );
    expect(stillOps).toEqual(table.board.ops);
  });
});

describe('出牌换人金色头像框平滑交接与鎏金走光', () => {
  function setupMidGame(w = 1220, h = 760, opts: { motion?: boolean; scene?: number } = {}) {
    const match = deal(defaults, undefined, 1);
    const save = JSON.stringify({
      version: 1,
      match,
      settings: defaults,
      motion: opts.motion ?? true,
      scene: opts.scene ?? 0,
      speed: 1,
      muted: true,
    });
    const ui = screen(w, h, [0, 0, 0, 0], save);
    ui.tap('resume');
    ui.frame(1200);
    return ui;
  }

  function seatFrameOps(ops: Op[], seat: number, board: Table['board']) {
    const p = board.portraits[seat];
    return ops.filter(
      (o): o is Extract<Op, [1, number, number, number, number, string, number, number?]> =>
        o[0] === 1 &&
        o[5].startsWith('seat-') &&
        Math.abs(o[1] + o[3] / 2 - p.cx) < 18 &&
        Math.abs(o[2] + o[4] / 2 - p.cy) < 18
    );
  }

  function sweepRaysNear(ops: Op[], p: Table['board']['portraits'][number]) {
    return ops.filter(
      (o) =>
        o[0] === 1 &&
        o[5] === 'gold-ray.png' &&
        o[4] < 4.5 &&
        Math.abs(o[1] + o[3] / 2 - p.cx) <= p.w * 0.75 &&
        Math.abs(o[2] + o[4] / 2 - p.cy) <= p.h * 0.75
    );
  }

  it('起中末帧：上家金框迅速淡出收回，新家平滑亮起缩放，走光贴合头像边缘且末帧归稳', () => {
    const ui = setupMidGame(1220, 760);
    const oldActor = ui.table.board.focus!.actor;
    const oldFrameName = ui.table.board.ops[ui.table.board.portraits[oldActor].start][5];
    expect(oldFrameName).toContain('-active.png');

    // 真实 AI 换人
    const atZero = ui.send('tick');
    const newActor = ui.table.board.focus!.actor;
    expect(newActor).not.toBe(oldActor);
    const pOld = ui.table.board.portraits[oldActor];
    const pNew = ui.table.board.portraits[newActor];
    const staticNewFrame = ui.table.board.ops[pNew.start];

    // 0ms 起帧：上家仍有淡出中的旧金框，新家立即可辨金框且尺寸从旧缩放起步
    const oldAt0 = seatFrameOps(atZero.ops, oldActor, ui.table.board);
    expect(oldAt0.some((o) => o[5].includes('-active.png') && o[6] > 0.5)).toBe(true);
    const newAt0 = seatFrameOps(atZero.ops, newActor, ui.table.board);
    const newActive0 = newAt0.find((o) => o[5].includes('-active.png'))!;
    expect(newActive0).toBeTruthy();
    expect(newActive0[6]).toBeGreaterThanOrEqual(0.45);
    expect(newActive0[6]).toBeLessThan(0.8);
    expect(newActive0[3]).toBeLessThan(staticNewFrame[3]);

    // 100ms 中帧：鎏金走光成对出现并严格贴在新家头像边框边缘（不遮中心人脸）
    const mid100 = ui.frame(100);
    expect(mid100.redraw).toBe(16);
    const rays100 = sweepRaysNear(mid100.ops, pNew);
    expect(rays100.length).toBeGreaterThanOrEqual(2);
    for (const r of rays100) {
      const rx = Math.abs(r[1] + r[3] / 2 - pNew.cx);
      const ry = Math.abs(r[2] + r[4] / 2 - pNew.cy);
      // 走光中心必须在边框附近（距中心至少触及外框范围，不能落在人脸内圈）
      const onEdge = rx >= pNew.w * 0.34 || ry >= pNew.h * 0.34;
      expect(onEdge).toBe(true);
      expect(rx).toBeLessThanOrEqual(pNew.w * 0.58);
      expect(ry).toBeLessThanOrEqual(pNew.h * 0.58);
    }

    // 160ms：上家金框已彻底收回（不与新家长时间双亮），新家金框已亮满
    const mid160 = ui.frame(60);
    expect(seatFrameOps(mid160.ops, oldActor, ui.table.board).some((o) => o[5].includes('-active.png'))).toBe(false);
    const newActive160 = seatFrameOps(mid160.ops, newActor, ui.table.board).find((o) => o[5].includes('-active.png'))!;
    expect(newActive160[6]).toBeCloseTo(1, 3);

    // 320ms 末帧：走光收光完毕，新旧头像框完全恢复稳态尺寸与不透明度
    const end320 = ui.frame(160);
    expect(sweepRaysNear(end320.ops, pNew)).toHaveLength(0);
    const finalNew = seatFrameOps(end320.ops, newActor, ui.table.board);
    expect(finalNew).toHaveLength(1);
    expect(finalNew[0][3]).toBeCloseTo(staticNewFrame[3], 4);
    expect(finalNew[0][6]).toBeCloseTo(staticNewFrame[0] === 1 ? staticNewFrame[6] : 1, 4);
  });

  it('快速连续切换无残留，相同 actor 不重启，关闭动效/缩放/暂停不误触', () => {
    const ui = setupMidGame(1220, 760);
    const seatA = ui.table.board.focus!.actor;
    ui.send('tick');
    const seatB = ui.table.board.focus!.actor;
    expect(seatB).not.toBe(seatA);

    // 仅过 50ms 立即再次换人（A -> B -> C）
    ui.frame(50);
    ui.send('tick');
    const seatC = ui.table.board.focus!.actor;
    expect(seatC).not.toBe(seatB);

    // 立刻检查 A 不再残留金框，C 有新走光
    const fastMid = ui.frame(60);
    if (seatA !== seatC) {
      expect(seatFrameOps(fastMid.ops, seatA, ui.table.board).some((o) => o[5].includes('-active.png'))).toBe(false);
    }
    expect(sweepRaysNear(fastMid.ops, ui.table.board.portraits[seatC]).length).toBeGreaterThanOrEqual(2);

    // 结束后全部归稳
    const settled = ui.frame(260);
    expect(sweepRaysNear(settled.ops, ui.table.board.portraits[seatC])).toHaveLength(0);

    // 相同 actor 重绘（如选牌或界面刷新）不重启走光
    ui.send('frame');
    expect(sweepRaysNear(ui.frame(40).ops, ui.table.board.portraits[seatC])).toHaveLength(0);

    // 暂停后不误触且 redraw === 0，恢复后也不误触走光
    ui.tap('paused');
    expect(ui.frame(20).redraw).toBe(0);
    ui.tap('back');
    expect(sweepRaysNear(ui.frame(40).ops, ui.table.board.portraits[seatC])).toHaveLength(0);

    // 缩放后立即清零不误触
    ui.send('tick');
    const seatD = ui.table.board.focus!.actor;
    const resized = ui.table.event('resize', 1000, 640);
    expect(sweepRaysNear(resized.ops, ui.table.board.portraits[seatD])).toHaveLength(0);

    // 关闭动效直接静态切换，无走光、无过渡帧
    const still = setupMidGame(1220, 760, { motion: false });
    const prevStill = still.table.board.focus!.actor;
    const afterStill = still.send('tick');
    const nextStill = still.table.board.focus!.actor;
    expect(nextStill).not.toBe(prevStill);
    expect(afterStill.redraw).toBe(0);
    expect(afterStill.ops).toEqual(still.table.board.ops);
  });

  it('夜景主题与横向窄屏顶座换人均可正常播放并落稳', () => {
    // 夜景
    const nightUi = setupMidGame(1220, 760, { scene: 1 });
    nightUi.send('tick');
    const nightActor = nightUi.table.board.focus!.actor;
    const nightMid = nightUi.frame(90);
    expect(sweepRaysNear(nightMid.ops, nightUi.table.board.portraits[nightActor]).length).toBeGreaterThanOrEqual(2);
    expect(sweepRaysNear(nightUi.frame(240).ops, nightUi.table.board.portraits[nightActor])).toHaveLength(0);

    // 横向窄屏（568×320），强制换到顶座 3
    const narrow = setupMidGame(568, 320);
    expect(narrow.table.board.portraits[3].horizontal).toBe(true);
    let hitTop = false;
    for (let i = 0; i < 12; i++) {
      narrow.send('tick');
      if (narrow.table.board.focus?.actor === 3) {
        hitTop = true;
        const mid = narrow.frame(90);
        expect(sweepRaysNear(mid.ops, narrow.table.board.portraits[3]).length).toBeGreaterThanOrEqual(2);
        expect(sweepRaysNear(narrow.frame(240).ops, narrow.table.board.portraits[3])).toHaveLength(0);
        break;
      }
      narrow.frame(350);
    }
    expect(hitTop).toBe(true);
  });

  it('交接帧序列化无 null 角度，走光亮度跟随手动纸色 b.night', () => {
    const ui = setupMidGame(1220, 760);
    const f0 = ui.send('tick');
    const f80 = ui.frame(80);
    for (const ops of [f0.ops, f80.ops]) {
      const roundtrip = JSON.parse(JSON.stringify(ops)) as Op[];
      for (const op of roundtrip) {
        if (op[0] === 1) {
          expect(op.every((v) => v !== null && v !== undefined)).toBe(true);
          if (op.length === 8) expect(typeof op[7]).toBe('number');
        }
      }
    }

    function peakRayAlpha(scene: number, paperUI: 'xuan' | 'ink') {
      const match = deal(defaults, undefined, 1);
      const save = JSON.stringify({
        version: 1,
        match,
        settings: defaults,
        motion: true,
        scene,
        paperUI: paperUI === 'ink' ? 'ink' : true,
        speed: 1,
        muted: true,
      });
      const inst = screen(1220, 760, [0, 0, 0, 0], save);
      inst.tap('resume');
      inst.frame(1200);
      inst.send('tick');
      const actor = inst.table.board.focus!.actor;
      const rays = sweepRaysNear(inst.frame(100).ops, inst.table.board.portraits[actor]);
      expect(rays.length).toBeGreaterThanOrEqual(2);
      return Math.max(...rays.map((r) => (r[0] === 1 ? r[6] : 0)));
    }

    expect(peakRayAlpha(0, 'ink')).toBeGreaterThan(peakRayAlpha(0, 'xuan'));
    expect(peakRayAlpha(1, 'ink')).toBeGreaterThan(peakRayAlpha(1, 'xuan'));
  });

  it('本人走科触发换人且座位改位时，旧金框与光晕紧跟新布局无旧坐标残影', () => {
    const match = deal(defaults, undefined, 1);
    const lastCard = match.state.seats[0].hand.find((c) => c.rank === '3')!;
    match.state.seats[0].hand = [lastCard];
    match.state.seats[0].openedPoint = true;
    match.state.turnSubState = { kind: 'LEAD', actor: 0, mustHangJoker: false, mustPlayFour: false };
    const save = JSON.stringify({
      version: 1,
      match,
      settings: defaults,
      motion: true,
      scene: 0,
      speed: 1,
      muted: true,
    });
    const ui = screen(1220, 760, [0, 0, 0, 0], save);
    ui.tap('resume');
    ui.frame(1200);

    const oldSeats = ui.table.board.metrics!.seatPos.map((p) => ({ ...p }));
    const oldSelf = { ...ui.table.board.portraits[0] };
    expect(ui.table.board.focus!.actor).toBe(0);

    ui.tap('hint');
    expect(ui.table.model.selected.size).toBe(1);
    const atZero = ui.tap('play');
    expect(ui.table.model.match!.state.seats[0].finishRank).toBe(1);
    const nextActor = ui.table.board.focus!.actor;
    expect(nextActor).not.toBe(0);

    const newSeats = ui.table.board.metrics!.seatPos;
    const newSelf = ui.table.board.portraits[0];
    const newNext = ui.table.board.portraits[nextActor];
    expect(Math.hypot(newSelf.cx - oldSelf.cx, newSelf.cy - oldSelf.cy)).toBeGreaterThan(20);

    for (const ops of [atZero.ops, ui.frame(60).ops]) {
      // 所有 seat-*.png 必须落在新布局的某个座位上，不能孤悬在旧座位坐标
      const seatFrames = ops.filter((o) => o[0] === 1 && o[5].startsWith('seat-'));
      for (const f of seatFrames) {
        const cx = f[1] + f[3] / 2;
        const cy = f[2] + f[4] / 2;
        const distToNew = Math.min(...ui.table.board.portraits.map((p) => Math.hypot(cx - p.cx, cy - p.cy)));
        expect(distToNew).toBeLessThan(8);
      }
      // 淡出的旧金框（seat 0）与新家（nextActor）都存在且居中在新坐标
      const selfFrames = seatFrameOps(ops, 0, ui.table.board);
      expect(selfFrames.some((o) => o[5].includes('-active.png'))).toBe(true);
      expect(seatFrameOps(ops, nextActor, ui.table.board).some((o) => o[5].includes('-active.png'))).toBe(true);
      // 淡出的光晕必须在新布局 seat 0，不能留在旧布局 seat 0
      const glows = ops.filter((o) => o[0] === 1 && o[5] === 'glow.png' && o[3] > ui.table.board.metrics!.seatW * 1.8);
      expect(
        glows.some((g) => Math.hypot(g[1] + g[3] / 2 - newSeats[0].x, g[2] + g[4] / 2 - newSeats[0].y) < 1)
      ).toBe(true);
      expect(
        glows.some((g) => Math.hypot(g[1] + g[3] / 2 - oldSeats[0].x, g[2] + g[4] / 2 - oldSeats[0].y) < 1)
      ).toBe(false);
      // 且不能残留空角度
      for (const op of JSON.parse(JSON.stringify(ops)) as Op[]) {
        if (op[0] === 1) expect(op.every((v) => v !== null && v !== undefined)).toBe(true);
      }
      expect(newNext).toBeDefined();
    }
  });
});
