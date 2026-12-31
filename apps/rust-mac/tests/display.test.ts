import { describe, expect, it } from 'vitest';
import { Table } from '../src/index.js';
import { paperPanel } from '../src/panelTheme.js';
import { fixtureSave } from './fixture.js';
import { trickLayout } from '@gouji/table/tableLayout';

function client(w: number, h: number, mobile = false, raw = fixtureSave(), density = 1) {
  const t = new Table();
  let time = 3000;
  function send(type: string, x = 0, y = 0, dt = 24) {
    return t.event(type, w, h, x, y, raw, [0, 0, 0, 0], (time += dt), density, mobile);
  }
  function tap(key: string) {
    const { scale, targets } = t.board;
    const target = targets.find((v) => v.key === key)!;
    expect(target, key).toBeDefined();
    const x = (target.x + target.w / 2) * scale,
      y = (target.y + target.h / 2) * scale;
    expect(t.board.hit(x, y)).toBe(key);
    send('down', x, y);
    return send('up', x, y);
  }
  function resize(width: number, height: number) {
    w = width;
    h = height;
    return send('resize');
  }
  function accessible() {
    const b = t.board,
      m = b.metrics!;
    for (const c of b.handBoxes) {
      expect(b.hit(c.visibleX * b.scale, c.visibleY * b.scale)).toBe('card' + c.id);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.width).toBeLessThanOrEqual(b.w);
      expect(c.y).toBeGreaterThan(m.actionBarBottom);
      expect(c.y + c.height).toBeLessThanOrEqual(b.h);
    }
    for (const q of b.targets.filter((v) => !v.key.startsWith('card'))) {
      expect(b.hit((q.x + q.w / 2) * b.scale, (q.y + q.h / 2) * b.scale)).toBe(q.key);
      expect(q.x).toBeGreaterThanOrEqual(-0.01);
      expect(q.x + q.w).toBeLessThanOrEqual(b.w + 0.01);
      expect(q.y).toBeGreaterThanOrEqual(-0.01);
      expect(q.y + q.h).toBeLessThanOrEqual(b.h + 0.01);
    }
  }
  send('load');
  if (raw) tap('resume');
  return { t, send, tap, resize, accessible };
}

describe('手机放大牌面', () => {
  it.each([
    [844, 390, 1],
    [390, 844, 1],
    [568, 320, 1],
    [320, 568, 1],
    [2461, 1140, 3],
    [1200, 2403, 3],
  ])('安全区 %d × %d @%d', (w, h, dpr) => {
    for (const six of [false, true]) {
      const raw = fixtureSave(six);
      const { t, accessible, tap, send, resize } = client(w, h, true, raw, dpr);
      const reference = client(w, h, false, raw, dpr).t.board;
      const board = t.board,
        m = board.metrics!;
      expect(board.handBoxes[0].width).toBeGreaterThan(reference.handBoxes[0].width);
      expect(board.handBoxes[0].height).toBeGreaterThan(reference.handBoxes[0].height);
      expect(board.targets.some((q) => q.key.startsWith('zoom'))).toBe(false);
      expect(send('zoomIn').save).toBeUndefined();
      expect(t.model.zoom).toBe(100);
      for (const count of [1, 3, 5, 8, 12, 16, 24]) {
        const pile = trickLayout(m, count);
        if (count <= 3) expect(pile.cardW).toBeGreaterThan(trickLayout(reference.metrics!, count).cardW);
        expect(pile.topY).toBeGreaterThanOrEqual(m.seatPos[3].y + m.topSeatH / 2);
        expect(pile.topY + pile.totalH + pile.plaqueGap + pile.pillH).toBeLessThan(m.actionBarBottom - m.actionH);
        expect(pile.maxRowW).toBeLessThanOrEqual(m.trickCenter.maxW + 0.01);
      }
      accessible();
      if (!six) {
        tap('gouji');
        const ids = [...t.model.selected];
        expect(ids).toHaveLength(3);
        resize(h, w);
        expect([...t.model.selected]).toEqual(ids);
        accessible();
        tap('undo');
        expect(t.model.selected.size).toBe(0);
      }
    }
  });
});
describe('桌面缩放和触控坐标一致', () => {
  it.each([
    [1366, 768, 1],
    [820, 510, 1],
    [1920, 1080, 1.5],
    [1024, 640, 1.25],
    [1120, 690, 1],
  ])('%d × %d @%d', (w, h, dpr) => {
    const { t, send, tap, accessible } = client(w, h, false, fixtureSave(), dpr);
    const turn = send('resize').turn;
    tap('gouji');
    const ids = [...t.model.selected];
    const state = t.model.match!.state;
    for (const percent of [110, 125, 150, 150, 125, 110, 100, 90, 80, 75, 75]) {
      const res = tap(percent >= t.model.zoom && percent !== 75 ? 'zoomIn' : 'zoomOut');
      expect(res.turn).toBe(turn);
      expect(t.model.zoom).toBe(percent);
      expect(t.model.match!.state).toBe(state);
      expect([...t.model.selected]).toEqual(ids);
      accessible();
    }
    const saved = send('zoomIn').save!;
    const next = client(w, h, false, saved, dpr);
    expect(next.t.model.zoom).toBe(80);
    next.tap('zoomReset');
    expect(next.t.model.zoom).toBe(100);
    const corrupt = JSON.stringify({ ...JSON.parse(saved), zoom: 900 });
    expect(client(w, h, false, corrupt, dpr).t.model.zoom).toBe(100);
    send('zoomReset');
    tap('undo');
    expect(t.model.selected.size).toBe(0);
  });
  it('小窗口跨过上下工具栏换排临界点后，放大时牌张不会回缩', () => {
    for (const height of [510, 550, 580, 620, 660, 700, 720, 768]) {
      const { t, send } = client(Math.max(820, Math.round(height * 1.65)), height);
      for (let i = 0; i < 3; i++) send('zoomOut');
      let lastHand = 0,
        lastPile = 0;
      for (const zoom of [75, 80, 90, 100, 110, 125, 150]) {
        if (zoom !== 75) send('zoomIn');
        const b = t.board;
        const pile = trickLayout(b.metrics!, 3);
        const handWidth = Math.round(b.handBoxes[0].width * b.scale);
        const pileWidth = Math.round(pile.cardW * b.scale);
        expect(handWidth).toBeGreaterThanOrEqual(lastHand);
        expect(pileWidth).toBeGreaterThanOrEqual(lastPile);
        expect(pile.topY + pile.totalH + pile.plaqueGap + pile.pillH).toBeLessThan(
          b.metrics!.actionBarBottom - b.metrics!.actionH
        );
        lastHand = handWidth;
        lastPile = pileWidth;
      }
    }
  });
  it('放大时牌桌中央的牌也一起变大，调整尺寸不会误出牌', () => {
    const { t, send, tap, resize } = client(1366, 768);
    const width = () => trickLayout(t.board.metrics!, 3).cardW * t.board.scale;
    const initial = width();
    const hand = t.board.handBoxes[0].width;
    const card = t.board.handBoxes.find((c) => !c.locked)!;
    send('down', card.visibleX, card.visibleY);
    expect(t.model.selected.size).toBeGreaterThan(0);
    send('zoomIn');
    send('up', card.visibleX, card.visibleY);
    expect(t.model.selected.size).toBe(0);
    for (const zoom of [110, 125, 150]) {
      if (t.model.zoom !== zoom) tap('zoomIn');
      expect(width()).toBeGreaterThan(initial);
      expect(t.board.handBoxes[0].width * t.board.scale).toBeGreaterThan(hand);
    }
    resize(1080, 650);
    expect(t.model.zoom).toBe(150);
    tap('paused');
    tap('lacquer');
    const saved = tap('paperUI').save!;
    const c = client(1366, 768, false, saved);
    expect(c.t.model).toMatchObject({ zoom: 150, lacquer: true, paperUI: 'xuan' });
  });
  it('悬停只抬起目标牌，回到原位时没有额外的出牌、计时或存档操作', () => {
    const { t, send, tap } = client(1366, 768);
    const index = t.board.handBoxes.findIndex((c) => !c.locked),
      card = t.board.handBoxes[index];
    const key = t.board.ops[t.board.cardOps[index].start + 1][5];
    const pos = (event: ReturnType<typeof send>) => event.ops.find((o) => o[0] === 1 && o[5] === key)![2];
    const state = t.model.match!.state;
    const f = send('hover', card.visibleX, card.visibleY);
    expect(f).toMatchObject({ repaintOnly: true, after: 0, sound: '' });
    expect(f.save).toBeUndefined();
    expect(pos(send('frame', 0, 0, 300))).toBeLessThan(card.y);
    send('hover', -1, -1);
    expect(pos(send('frame', 0, 0, 300))).toBe(card.y);
    expect(t.model.selected.size).toBe(0);
    tap('redeal');
    const during = send('frame', 0, 0, 120);
    expect(during.ops.some((o) => o[5] === 'back.png')).toBe(true);
    send('down', card.visibleX, card.visibleY);
    send('up', card.visibleX, card.visibleY);
    expect(t.model.selected.size).toBeGreaterThan(0);
    expect(t.model.match!.state).toBe(state);
  });
  it('五景动态随切景更新，关闭动画时停止重绘', () => {
    for (const [scene, file] of ['willow', 'boat', 'gull', 'leaf', 'snowflake'].entries()) {
      const { send, tap } = client(1366, 768, false, fixtureSave(false, scene));
      const a = send('frame', 0, 0, 400);
      const b = send('frame', 0, 0, 400);
      const select = (r: typeof a) => r.ops.filter((o) => o[5] === file + '.png');
      expect(select(a).length).toBeGreaterThan(0);
      expect(select(a)).not.toEqual(select(b));
      tap('paused');
      tap('motion');
      send('back');
      const still = send('frame');
      expect(still.redraw).toBe(0);
      expect(select(still)).toEqual([]);
    }
  });
});

it('三张 Q 够级时，出击签不被上家的身份条挡住，应战签在对头头像上方', () => {
  const { t, send } = client(1100, 650);
  const q = t.board.handBoxes.find(c => c.rank === 'Q')!;
  send('down', q.visibleX, q.visibleY);
  send('up', q.visibleX, q.visibleY);
  send('key:enter');
  const m = t.board.metrics!;
  const label = (text: string) => t.board.ops.find(op => op[0] === 2 && op[5] === text)!;
  expect(label('出击')[2] - 9.5).toBeGreaterThan(m.seatPos[1].y + m.seatH / 2);
  expect(label('应战')[2] + 9.5).toBeLessThan(m.seatPos[3].y - m.seatH / 2);
  const first = send('frame', 0, 0, 90);
  const end = send('frame', 0, 0, 900);
  expect(first.ops[0]).toEqual(end.ops[0]);
  expect(end.ops).toContainEqual(t.board.veil(0.2));
  expect(first.ops).not.toContainEqual(t.board.veil(0.2));
});

it('读取操作习惯后，单张点选和回车出牌可以独立关闭', () => {
  for (const smartFollow of [true, false]) {
    const raw = JSON.stringify({ ...JSON.parse(fixtureSave()), preferences: { smartFollow, enterPlay: false } });
    const { t, send } = client(1100, 650, false, raw);
    const q = t.board.handBoxes.find(c => c.rank === 'Q')!;
    send('down', q.visibleX, q.visibleY);
    send('up', q.visibleX, q.visibleY);
    expect(t.model.selected.size).toBe(smartFollow ? 3 : 1);
    const state = t.model.match!.state;
    send('key:enter');
    expect(t.model.match!.state).toBe(state);
    expect(t.model.preferences.openingDeal).toBe(true);
  }
});

it('改键与二次确认同时生效，取消不丢选牌，确认只出一次', () => {
  const raw = JSON.stringify({ ...JSON.parse(fixtureSave()), preferences: {
    confirmPlay: true, keys: { play: 'k' }, volume: { music: 45, effects: 25 },
  } });
  const { t, send, tap } = client(1100, 650, false, raw);
  const q = t.board.handBoxes.find(c => c.rank === 'Q')!;
  send('down', q.visibleX, q.visibleY);
  send('up', q.visibleX, q.visibleY);
  const seq = t.model.match!.seq;
  send('key:enter');
  expect(t.model.sheet).toBe('');
  send('key:k');
  expect(t.model.sheet).toBe('confirmPlay');
  send('key:escape');
  expect(t.model.selected.size).toBe(3);
  expect(t.model.match!.seq).toBe(seq);
  send('key:k');
  const played = tap('playNow');
  expect(t.model.match!.seq).toBe(seq + 1);
  expect('musicGain' in played && played.musicGain).toBe(0.45);
  expect(played.mix?.find(([clip]) => clip === 'group')?.[2]).toBeLessThan(0.2);
  send('key:k');
  expect(t.model.match!.seq).toBe(seq + 1);
});

describe('Android 出牌归属和飞牌', () => {
  it.each([
    [390, 844],
    [844, 390],
    [568, 320],
    [320, 568],
  ])('过牌、旋转和关闭动画都保留原出牌人 %d × %d', (w, h) => {
    const raw = JSON.stringify({ ...JSON.parse(fixtureSave()), motion: false });
    const { t, send, resize } = client(w, h, true, raw);
    const owner = t.board.trick!.seat;
    expect(owner).not.toBe(0);
    function check() {
      const { ops, metrics, trick } = t.board;
      expect(trick!.seat).toBe(owner);
      const seat = metrics!.seatPos[owner];
      const badges = ops.filter((op) => op[5] === '已出');
      expect(badges).toHaveLength(1);
      expect(Math.abs(badges[0][1] - seat.x)).toBeLessThan(metrics!.seatW / 2);
      expect(Math.abs(badges[0][2] - seat.y)).toBeLessThan(metrics!.seatH / 2);
      const pointer = ops.find((op) => op[5] === 'owner-arrow.png')!;
      const { cx, cy, topY, totalH } = trick!.pile;
      expect(pointer[7]).toBeCloseTo(Math.atan2(seat.y - cy, seat.x - cx));
      expect(pointer[2]).toBeGreaterThan(topY + totalH);
      expect(pointer[2] + pointer[4]).toBeLessThan(metrics!.actionBarBottom - metrics!.actionH);
      expect(send('frame').redraw).toBe(0);
    }
    check();
    const seq = t.model.match!.seq;
    send('key:p');
    expect(t.model.match!.seq).toBe(seq + 1);
    check();
    resize(h, w);
    check();
  });
  it.each([true, false])('出牌从每张选牌的原位置起飞，首帧延迟不会跳到落点，二次确认 %s', (confirmPlay) => {
    const raw = JSON.stringify({ ...JSON.parse(fixtureSave()), preferences: { confirmPlay } });
    const { t, send, tap } = client(390, 844, true, raw);
    const q = t.board.handBoxes.find((c) => c.rank === 'Q')!;
    send('down', q.visibleX, q.visibleY);
    send('up', q.visibleX, q.visibleY);
    send('frame', 0, 0, 300);
    const selected = t.board.handBoxes.filter((c) => t.model.selected.has(c.id));
    expect(selected).toHaveLength(3);
    let first = send('key:enter');
    if (confirmPlay) {
      expect(t.board.handBoxes).toHaveLength(0);
      first = tap('playNow');
    }
    const pile = t.board.trick!;
    expect(pile.seat).toBe(0);
    const flights = first.ops.filter((op) => op[0] === 1 && op[5].startsWith('card')).slice(-3);
    pile.cards.forEach((card, i) => {
      const src = selected.find((c) => c.id === card.id)!;
      const op = flights[i];
      expect(op[5]).toBe(t.board.ops[pile.start + i][5]);
      expect(op[1]).toBeCloseTo(src.x);
      expect(op[2]).toBeCloseTo(src.y);
      expect(op[3]).toBeCloseTo(src.width);
      expect(op[6]).toBe(1);
    });
    const start = send('frame', 0, 0, 300);
    const mid = send('frame', 0, 0, 140);
    const plate = send('frame', 0, 0, 370);
    const flightY = (f: typeof first) =>
      f.ops.filter((op) => op[0] === 1 && op[5].startsWith('card')).slice(-3)[0][2];
    expect(flightY(start)).toBeGreaterThan(flightY(mid));
    expect(flightY(mid)).toBeGreaterThan(pile.pile.topY);
    expect(start.ops.some((op) => op[5].startsWith('我 · '))).toBe(false);
    expect(plate.ops.some((op) => op[5] === '我 · 三张 Q')).toBe(true);
    expect(plate.ops.some((op) => op[5] === 'owner-arrow.png')).toBe(false);
  });
});

describe('桌面和手机出牌人名牌随纸色统一', () => {
  function saveWithPlay(opts: {
    scene: number;
    paperUI: 'scene' | 'xuan' | 'ink';
    isGouji: boolean;
    isBurn: boolean;
  }) {
    const parsed = JSON.parse(fixtureSave(false, opts.scene));
    const last = parsed.match.state.currentTrickLastPlay;
    last.isGouji = opts.isGouji;
    last.isBurn = opts.isBurn;
    if (parsed.match.state.turnSubState?.lastPlay) {
      parsed.match.state.turnSubState.lastPlay.isGouji = opts.isGouji;
      parsed.match.state.turnSubState.lastPlay.isBurn = opts.isBurn;
    }
    parsed.paperUI = opts.paperUI === 'ink' ? 'ink' : opts.paperUI === 'xuan';
    parsed.motion = false;
    return JSON.stringify(parsed);
  }

  it.each([
    { label: '日景随景(亮)', scene: 0, paperUI: 'scene' as const, dark: false },
    { label: '夜景手动素笺(亮)', scene: 1, paperUI: 'xuan' as const, dark: false },
    { label: '夜景随景(夜)', scene: 1, paperUI: 'scene' as const, dark: true },
    { label: '日景手动夜色(夜)', scene: 0, paperUI: 'ink' as const, dark: true },
  ])('桌面名牌：$label 覆盖普通、够级、烧牌', ({ scene, paperUI, dark }) => {
    for (const kind of [
      { isGouji: false, isBurn: false, mark: '' },
      { isGouji: true, isBurn: false, mark: '够' },
      { isGouji: true, isBurn: true, mark: '烧' },
    ]) {
      const { t } = client(1200, 700, false, saveWithPlay({ scene, paperUI, ...kind }));
      const { ops, trick } = t.board;
      expect(trick).toBeDefined();
      const plateStart = trick!.start + trick!.cards.length;
      const plateOps = ops.slice(plateStart, plateStart + (kind.mark ? 7 : 5));
      const bg = plateOps[0];
      const who = plateOps[2];
      const sep = plateOps[3];
      const pat = plateOps[4];
      expect(bg[0]).toBe(1);
      expect(who[0]).toBe(2);
      expect(sep[0]).toBe(0);
      expect(pat[0]).toBe(2);
      if (kind.isBurn) {
        expect(bg[5]).toMatch(/^alert-plaque-\d+\.png$/);
        expect(who[6]).toBe('FFF4D8');
        expect(sep[5]).toBe('99F6D28C');
        expect(pat[6]).toBe('F6D28C');
        expect(plateOps[5][5]).toBe('F6D28C');
        expect(plateOps[6][5]).toBe('烧');
        expect(plateOps[6][6]).toBe('113835');
      } else {
        expect(bg[5]).toMatch(dark ? /^ink-plaque-\d+\.png$/ : /^paper-plaque-\d+\.png$/);
        expect(who[6]).toBe(dark ? 'FFF4D8' : paperPanel.ink);
        expect(sep[5]).toBe(dark ? '99F6D28C' : paperPanel.border);
        expect(pat[6]).toBe(dark ? 'F6D28C' : paperPanel.accent);
        if (kind.mark) {
          expect(plateOps[5][5]).toBe('B83324');
          expect(plateOps[6][5]).toBe('够');
          expect(plateOps[6][6]).toBe('FFF4D8');
        }
      }
    }
  });

  it.each([
    { label: '日景随景(亮)', scene: 0, paperUI: 'scene' as const, dark: false },
    { label: '夜景手动素笺(亮)', scene: 1, paperUI: 'xuan' as const, dark: false },
    { label: '夜景随景(夜)', scene: 1, paperUI: 'scene' as const, dark: true },
    { label: '日景手动夜色(夜)', scene: 0, paperUI: 'ink' as const, dark: true },
  ])('手机牌下条：$label 覆盖普通、够级、烧牌与亮色箭头圆衬', ({ scene, paperUI, dark }) => {
    for (const kind of [
      { isGouji: false, isBurn: false, mark: '' },
      { isGouji: true, isBurn: false, mark: '够' },
      { isGouji: true, isBurn: true, mark: '烧' },
    ]) {
      const { t } = client(390, 844, true, saveWithPlay({ scene, paperUI, ...kind }));
      const { ops, trick, ownerEnd } = t.board;
      const plateOps = ops.slice(trick!.start + trick!.cards.length, ownerEnd);
      const border = plateOps[1];
      const fill = plateOps[2];
      const sep = plateOps[4];
      const label = plateOps[5];
      expect(border[0]).toBe(0);
      expect(fill[0]).toBe(0);
      expect(sep[0]).toBe(0);
      expect(label[0]).toBe(2);
      const arrowIdx = plateOps.findIndex((o) => o[0] === 1 && o[5] === 'owner-arrow.png');
      expect(arrowIdx).toBeGreaterThan(0);
      const arrow = plateOps[arrowIdx];
      if (kind.isBurn) {
        expect(border[5]).toBe('F6D28C');
        expect(fill[5]).toBe('A13C2E');
        expect(sep[5]).toBe('99F6D28C');
        expect(label[6]).toBe('FFF4D8');
        expect(plateOps[arrowIdx - 1][5]).not.toBe('103F3B');
      } else if (dark) {
        expect(border[5]).toBe('F6D28C');
        expect(fill[5]).toBe('103F3B');
        expect(sep[5]).toBe('99F6D28C');
        expect(label[6]).toBe('FFF4D8');
        expect(plateOps[arrowIdx - 1][5]).not.toBe('103F3B');
      } else {
        expect(border[5]).toBe(paperPanel.border);
        expect(fill[5]).toBe(paperPanel.base);
        expect(sep[5]).toBe(paperPanel.border);
        expect(label[6]).toBe(paperPanel.ink);
        const backing = plateOps[arrowIdx - 1];
        expect(backing).toEqual([0, arrow[1], arrow[2], arrow[3], arrow[4], '103F3B', 8]);
      }
      if (kind.mark) {
        const markText = plateOps.find((o) => o[0] === 2 && o[5] === kind.mark)!;
        expect(markText).toBeDefined();
        expect(markText[6]).toBe(kind.isBurn ? '113835' : 'FFF4D8');
      }
    }
  });
});
