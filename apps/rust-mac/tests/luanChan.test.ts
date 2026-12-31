import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyAction } from '@gouji/engine';
import { mergeRuleConfig, RANK_LABELS, type PlayerTableView, type PublicGameEvent } from '@gouji/shared';
import { AudioDirector, preferences } from '../src/audio.js';
import { luanChanBannerFile, luanChanMode } from '../src/luanChan.js';
import { deal, defaults, viewFor } from '../src/match.js';
import { Timeline } from '../src/motion.js';
import { Board, type Op } from '../src/paint.js';
import { paintMenu } from '../menus.js';
import { screen } from './screen.js';

function makeView(overrides: Partial<PlayerTableView> = {}, trigger: 0 | 3 | 4 = 4): PlayerTableView {
  const match = deal(defaults, undefined, 4);
  match.state.rules = mergeRuleConfig(match.state.rules, { endgame: { luanChanTrigger: trigger } });
  const base = viewFor(match);
  return {
    ...base,
    ...overrides,
    rules: mergeRuleConfig(base.rules, { endgame: { luanChanTrigger: trigger } }),
  };
}

function withSeats(
  v: PlayerTableView,
  patch: Partial<Record<number, Partial<PlayerTableView['seats'][number]>>>
): PlayerTableView {
  return {
    ...v,
    seats: v.seats.map((s, i) => (patch[i] ? { ...s, ...patch[i] } : s)),
  };
}

function paintNative(
  v: PlayerTableView,
  opts: { w?: number; h?: number; zoom?: number; scene?: number; mobile?: boolean; menuTools?: boolean; cursor?: boolean } = {}
) {
  const { w = 1280, h = 720, zoom = 100, scene = 0, mobile = false, menuTools = true, cursor = false } = opts;
  const ui = screen(undefined, w, h);
  const m = ui.table.model;
  m.playing = true;
  m.scene = scene;
  m.zoom = zoom;
  m.match = deal(defaults, undefined, 4);
  m.match.state.rules = v.rules;
  m.match.state.luanChanActive = v.luanChanActive;
  m.match.state.settlement = v.settlement;
  if (cursor) {
    m.cursor = {
      index: 0,
      count: 2,
      frame: v,
      description: '回看',
      marks: [],
      retry: () => undefined,
      rewinds: [],
    } as unknown as NonNullable<typeof m.cursor>;
  }
  const board = new Board(w, h, false, [0, 0, 0, 0], undefined, mobile, zoom);
  board.paint(m, v, menuTools ? paintMenu : undefined);
  return { board, model: m };
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('乱缠阶段判定与常驻书法横标', () => {
  it('按 trigger 4/3 区分四户/三户乱缠，0/未激活/非PLAYING/结算/回看/移动端不画', () => {
    const v4 = makeView({ luanChanActive: true }, 4);
    expect(luanChanMode(v4)).toBe(4);
    const { board: b4Day } = paintNative(v4, { scene: 0 });
    expect(b4Day.luanChanBanner?.mode).toBe(4);
    expect(b4Day.luanChanBanner?.w).toBe(150);
    expect(b4Day.luanChanBanner?.h).toBe(36);
    expect(b4Day.ops.some((op) => op[0] === 1 && op[5] === luanChanBannerFile(4, false))).toBe(true);
    // 横标不是可点击按钮，不注册命中区
    const ban = b4Day.luanChanBanner!;
    expect(b4Day.hit((ban.x + ban.w / 2) * b4Day.scale, (ban.y + ban.h / 2) * b4Day.scale)).toBe('');

    // 夜间场景使用暗色横标
    const { board: b4Night } = paintNative(v4, { scene: 1 });
    expect(b4Night.ops.some((op) => op[0] === 1 && op[5] === luanChanBannerFile(4, true))).toBe(true);

    // 三科走掉后仍保留四户乱缠（按规则 trigger 而非当下剩余人数）
    const afterThird = withSeats(v4, {
      1: { finishRank: 1, handCount: 0 },
      2: { finishRank: 2, handCount: 0 },
      4: { finishRank: 3, handCount: 0 },
    });
    const { board: bAfterThird } = paintNative(afterThird);
    expect(bAfterThird.luanChanBanner?.mode).toBe(4);
    expect(bAfterThird.ops.some((op) => op[0] === 1 && op[5] === 'luanchan-4-day.png')).toBe(true);

    // 三户乱缠
    const v3 = makeView({ luanChanActive: true }, 3);
    expect(luanChanMode(v3)).toBe(3);
    const { board: b3 } = paintNative(v3);
    expect(b3.luanChanBanner?.mode).toBe(3);
    expect(b3.ops.some((op) => op[0] === 1 && op[5] === 'luanchan-3-day.png')).toBe(true);

    // 关闭（0）、未激活、非 PLAYING、结算、回看、非原生桌/移动端均不画新资源
    const v0 = makeView({ luanChanActive: true }, 0);
    const vOff = makeView({ luanChanActive: false }, 4);
    const vTrib = makeView({ luanChanActive: true, phase: 'TRIBUTING' }, 4);
    const vSettled = makeView(
      {
        luanChanActive: true,
        settlement: {
          rankings: [0, 1, 2, 3, 4, 5].map((seat, idx) => ({
            seat,
            team: seat % 2,
            finishRank: idx + 1,
            nickname: '座' + seat,
            openedPoint: true,
            menCount: 0,
            burnSuccessCount: 0,
            burnFailCount: 0,
          })),
          winningTeam: 0,
          nextTributes: [],
          tributePlan: [],
          roundPoints: [2, 0],
          reason: 'FOUR_FINISHED',
        } as unknown as PlayerTableView['settlement'],
      },
      4
    );
    for (const bad of [v0, vOff, vTrib, vSettled]) {
      expect(luanChanMode(bad)).toBeUndefined();
      const { board } = paintNative(bad);
      expect(board.luanChanBanner).toBeUndefined();
      expect(board.ops.some((op) => op[0] === 1 && op[5].startsWith('luanchan-'))).toBe(false);
    }
    const { board: bReplay } = paintNative(v4, { cursor: true });
    expect(bReplay.luanChanBanner).toBeUndefined();
    const { board: bMobile } = paintNative(v4, { mobile: true, menuTools: false });
    expect(bMobile.luanChanBanner).toBeUndefined();
    expect(bMobile.ops.some((op) => op[0] === 1 && op[5].startsWith('luanchan-'))).toBe(false);
    const { board: bNonNative } = paintNative(v4, { menuTools: false });
    expect(bNonNative.luanChanBanner).toBeUndefined();
    expect(bNonNative.ops.some((op) => op[0] === 1 && op[5].startsWith('luanchan-'))).toBe(false);
  });

  it.each([
    ['桌面1440', 1440, 900, 100],
    ['桌面1280', 1280, 720, 100],
    ['桌面1024', 1024, 640, 100],
    ['缩放125%', 1280, 720, 125],
    ['缩放150%', 1280, 720, 150],
    ['矮窗紧凑', 880, 420, 100],
    ['窄竖屏540', 540, 960, 100],
    ['窄竖屏390', 390, 844, 100],
  ])('常见尺寸 %s 下横标在安全范围内且不与顶栏按钮或正中头像重叠', (_label, w, h, zoom) => {
    const v = makeView({ luanChanActive: true }, 4);
    const { board } = paintNative(v, { w, h, zoom });
    const ban = board.luanChanBanner;
    expect(ban).toBeDefined();
    expect(ban!.x).toBeGreaterThanOrEqual(0);
    expect(ban!.y).toBeGreaterThanOrEqual(0);
    expect(ban!.x + ban!.w).toBeLessThanOrEqual(board.w + 0.01);
    expect(ban!.y + ban!.h).toBeLessThanOrEqual(board.h + 0.01);

    // 不与顶栏交互目标（声音/暂停/战局条）重叠
    for (const target of board.targets) {
      if (target.y < 50) {
        expect(overlaps(ban!, target)).toBe(false);
      }
    }
    // 不与正中头像（seat 3）重叠
    const p3 = board.portraits[3];
    const seat3Box = { x: p3.cx - p3.w / 2, y: p3.cy - p3.h / 2, w: p3.w, h: p3.h };
    expect(overlaps(ban!, seat3Box)).toBe(false);
  });
});

describe('乱缠持续态：公开短手余量、名次保留与已走科淡出', () => {
  it('≤4张合并显示余量，≤2张醒目区分，≥5张不显示，烧牌与已走科名次优先且已走科头像淡出', () => {
    const v = withSeats(makeView({ luanChanActive: true }, 4), {
      0: { handCount: 2, finishRank: null, burningActive: false },
      1: { handCount: 0, finishRank: 1, burningActive: false },
      2: { handCount: 4, finishRank: null, burningActive: false },
      3: { handCount: 1, finishRank: null, burningActive: false },
      4: { handCount: 2, finishRank: null, burningActive: true },
      5: { handCount: 7, finishRank: null, burningActive: false },
    });
    const { board } = paintNative(v, { w: 1280, h: 720 });
    const texts = board.ops.filter((op): op is Extract<Op, [2, ...unknown[]]> => op[0] === 2).map((op) => op[5]);
    expect(texts).toContain('自己 2张');
    expect(texts).toContain(RANK_LABELS[1]);
    expect(texts).toContain('联邦 4张');
    expect(texts).toContain('对头 1张');
    expect(texts).toContain('烧牌');
    expect(texts).toContain('敌方');
    expect(texts).not.toContain('敌方 7张');
    expect(texts).not.toContain('联邦 2张');

    // ≤2张使用醒目金色/朱砂文字区分
    const selfText = board.ops.find((op) => op[0] === 2 && op[5] === '自己 2张')!;
    const oppText = board.ops.find((op) => op[0] === 2 && op[5] === '对头 1张')!;
    expect(['FFF0C2', '8C1D14']).toContain(selfText[6]);
    expect(['FFF0C2', '8C1D14']).toContain(oppText[6]);

    // 已走科头像适度淡出（0.56），仍在场座位保持可读
    const p1Ops = board.ops.slice(board.portraits[1].start, board.portraits[1].end);
    const p1Avatar = p1Ops.find((op) => op[0] === 1 && op[5].startsWith('avatar-seat-'))!;
    expect(p1Avatar[6]).toBeCloseTo(0.56, 2);
  });
});

describe('乱缠进入瞬间动效：真实触发、去重、读档/禁动效不补播、换局清理', () => {
  it('真实 LUAN_CHAN_STARTED 触发一次 1.05s 落印与墨晕，同局去重，结束后无残影，新局可再触发', () => {
    const before = makeView({ luanChanActive: false }, 4);
    const after = withSeats({ ...before, luanChanActive: true }, {
      1: { finishRank: 1, handCount: 0 },
      2: { finishRank: 2, handCount: 0 },
    });
    const { board: oldBoard } = paintNative(before);
    const { board: nextBoard } = paintNative(after);
    const timeline = new Timeline();
    const events: PublicGameEvent[] = [
      { type: 'CARDS_PLAYED', seat: 2, count: 1, isGouji: false, isBurn: false },
      { type: 'PLAYER_FINISHED_RANK', seat: 2, rank: 2 },
      { type: 'LUAN_CHAN_STARTED', remainingPlayers: 4 },
    ];

    timeline.bind(nextBoard, oldBoard, 'tick', 1000, true, false, before, after, events);
    const mid = timeline.sample(nextBoard, 1500, 0);
    expect(mid.redraw).toBe(16);
    expect(mid.ops.some((op) => op[0] === 1 && op[5] === 'ink-wash.png')).toBe(true);
    const ban = nextBoard.luanChanBanner!;
    expect(
      mid.ops.some(
        (op) =>
          op[0] === 1 &&
          (op[5] === 'glow.png' || op[5] === 'ember.png' || op[5] === 'gold-ray.png') &&
          op[2] + op[4] / 2 < ban.bottomLimit + 6 &&
          op[1] + op[3] > ban.gapLeft &&
          op[1] < ban.gapRight
      )
    ).toBe(false);

    // 动效结束后收束，不再循环
    const done = timeline.sample(nextBoard, 2600, 0);
    expect(done.redraw).toBeGreaterThan(16);
    expect(done.ops.some((op) => op[0] === 1 && op[5] === 'ink-wash.png')).toBe(false);

    // 同局重复事件去重不补播
    const dupBefore: PlayerTableView = { ...after, luanChanActive: false };
    timeline.bind(nextBoard, nextBoard, 'tick', 2700, true, false, dupBefore, after, [
      { type: 'LUAN_CHAN_STARTED', remainingPlayers: 4 },
    ]);
    const dupFrame = timeline.sample(nextBoard, 3100, 0);
    expect(dupFrame.redraw).toBeGreaterThan(16);
    expect(dupFrame.ops.some((op) => op[0] === 1 && op[5] === 'ink-wash.png')).toBe(false);

    // 结算清理不留残影
    const settled = {
      ...after,
      settlement: {
        rankings: [0, 1, 2, 3, 4, 5].map((seat, idx) => ({
          seat,
          team: seat % 2,
          finishRank: idx + 1,
          nickname: '座' + seat,
          openedPoint: true,
          menCount: 0,
          burnSuccessCount: 0,
          burnFailCount: 0,
        })),
        winningTeam: 0,
        nextTributes: [],
        tributePlan: [],
        roundPoints: [2, 0],
        reason: 'FOUR_FINISHED',
      } as unknown as PlayerTableView['settlement'],
    };
    const { board: settledBoard } = paintNative(settled);
    timeline.bind(settledBoard, nextBoard, 'tick', 3200, true, false, after, settled, []);
    // 新一局（不同 matchId）可正常再次触发
    const nextBefore = { ...before, matchId: before.matchId + '-next' };
    const nextAfter = { ...after, matchId: after.matchId + '-next' };
    const { board: bNewOld } = paintNative(nextBefore);
    const { board: bNewNext } = paintNative(nextAfter);
    timeline.bind(bNewNext, bNewOld, 'tick', 4000, true, false, nextBefore, nextAfter, events);
    expect(timeline.sample(bNewNext, 4500, 0).redraw).toBe(16);
  });

  it('读档恢复、暂停恢复与禁动效不补播动效，仍保留静态横标与余量信号', () => {
    const activeView = withSeats(makeView({ luanChanActive: true }, 4), {
      3: { handCount: 2, finishRank: null },
    });
    const { board } = paintNative(activeView);
    const timeline = new Timeline();
    // 初始加载/读档（before 为 undefined）不补播
    timeline.bind(board, new Board(1280, 720), 'load', 1000, true, false, undefined, activeView, []);
    expect(timeline.sample(board, 1300, 0).redraw).toBeGreaterThan(16);
    expect(board.luanChanBanner?.mode).toBe(4);

    // 禁用动效保留静态横标与短手提示
    const disabled = new Timeline();
    const before = makeView({ luanChanActive: false }, 4);
    const { board: oldBoard } = paintNative(before);
    disabled.bind(board, oldBoard, 'tick', 1000, false, false, before, activeView, [
      { type: 'LUAN_CHAN_STARTED', remainingPlayers: 4 },
    ]);
    const still = disabled.sample(board, 1300, 0);
    expect(still.redraw).toBe(0);
    expect(still.ops.some((op) => op[0] === 1 && op[5] === 'luanchan-4-day.png')).toBe(true);
    expect(still.ops.some((op) => op[0] === 2 && op[5] === '对头 2张')).toBe(true);
  });

  it('书法与左右山在 contact+70ms 前隐藏，书法1.09→1于160ms无回弹落定，左右山≤10px向两侧舒展至600ms，顶栏无光线且单次绘制不越界', () => {
    const before = makeView({ luanChanActive: false }, 4);
    const after = withSeats(
      { ...before, luanChanActive: true },
      {
        1: { finishRank: 1, handCount: 0 },
        2: { finishRank: 2, handCount: 0 },
      }
    );
    const { board: oldBoard } = paintNative(before, { w: 1280, h: 720, scene: 0 });
    const { board: nextBoard } = paintNative(after, { w: 1280, h: 720, scene: 0 });
    const ban = nextBoard.luanChanBanner!;
    expect(ban.opIndex).toBeDefined();
    expect(nextBoard.ops[ban.opIndex!][0]).toBe(1);
    expect(nextBoard.ops[ban.opIndex!][5]).toBe('luanchan-4-day.png');
    const origLeft = nextBoard.ops[ban.opIndex! - 2];
    const origRight = nextBoard.ops[ban.opIndex! - 1];
    expect(origLeft?.[0]).toBe(1);
    expect(origLeft?.[5]).toBe('luanchan-left-day.png');
    expect(origRight?.[0]).toBe(1);
    expect(origRight?.[5]).toBe('luanchan-right-day.png');

    const timeline = new Timeline();
    const events: PublicGameEvent[] = [
      { type: 'CARDS_PLAYED', seat: 2, count: 1, isGouji: false, isBurn: false },
      { type: 'PLAYER_FINISHED_RANK', seat: 2, rank: 2 },
      { type: 'LUAN_CHAN_STARTED', remainingPlayers: 4 },
    ];
    timeline.bind(nextBoard, oldBoard, 'tick', 1000, true, false, before, after, events);

    const byName = (ops: Op[], name: string) =>
      ops.filter((op): op is Extract<Op, [1, ...unknown[]]> => op[0] === 1 && op[5] === name);
    const hasTopLight = (ops: Op[]) =>
      ops.some(
        (op) =>
          op[0] === 1 &&
          (op[5] === 'glow.png' || op[5] === 'ember.png' || op[5] === 'gold-ray.png') &&
          op[2] + op[4] / 2 < ban.bottomLimit + 6 &&
          op[1] + op[3] > ban.gapLeft &&
          op[1] < ban.gapRight
      );

    // contact = 0 (no trick in view) => start = 1070ms; 在 1040ms 时书法与左右山均不可见
    const pre = timeline.sample(nextBoard, 1040, 0);
    expect(pre.redraw).toBe(16);
    expect(byName(pre.ops, 'luanchan-4-day.png')).toHaveLength(0);
    expect(byName(pre.ops, 'luanchan-left-day.png')).toHaveLength(0);
    expect(byName(pre.ops, 'luanchan-right-day.png')).toHaveLength(0);
    expect(hasTopLight(pre.ops)).toBe(false);

    // 起落阶段 (1100ms, age=30ms): 书法约1.09→1克制缓落淡入；左右山从中间(≤10px)向两侧舒展渐显；均仅画一次且不越界
    const early = timeline.sample(nextBoard, 1100, 0);
    const earlyBanners = byName(early.ops, 'luanchan-4-day.png');
    const earlyLefts = byName(early.ops, 'luanchan-left-day.png');
    const earlyRights = byName(early.ops, 'luanchan-right-day.png');
    expect(earlyBanners).toHaveLength(1);
    expect(earlyLefts).toHaveLength(1);
    expect(earlyRights).toHaveLength(1);
    const eb = earlyBanners[0];
    expect(eb[6]).toBeGreaterThan(0);
    expect(eb[6]).toBeLessThan(1);
    expect(eb[3]).toBeGreaterThan(ban.w);
    expect(eb[3]).toBeLessThanOrEqual(ban.w * 1.09 + 0.01);
    expect(eb[1]).toBeGreaterThanOrEqual(ban.gapLeft - 0.01);
    expect(eb[1] + eb[3]).toBeLessThanOrEqual(ban.gapRight + 0.01);
    expect(eb[2]).toBeGreaterThanOrEqual(0);
    expect(eb[2] + eb[4]).toBeLessThanOrEqual(ban.bottomLimit + 0.01);

    const el = earlyLefts[0];
    const er = earlyRights[0];
    expect(el[6]).toBeGreaterThan(0);
    expect(el[6]).toBeLessThan(1);
    expect(er[6]).toBeGreaterThan(0);
    expect(er[6]).toBeLessThan(1);
    expect(el[1]).toBeGreaterThan(origLeft[1]);
    expect(el[1] - origLeft[1]).toBeLessThanOrEqual(10 + 0.01);
    expect(er[1]).toBeLessThan(origRight[1]);
    expect(origRight[1] - er[1]).toBeLessThanOrEqual(10 + 0.01);
    expect(el[1]).toBeGreaterThanOrEqual(ban.gapLeft - 0.01);
    expect(el[1] + el[3]).toBeLessThanOrEqual(ban.gapRight + 0.01);
    expect(er[1]).toBeGreaterThanOrEqual(ban.gapLeft - 0.01);
    expect(er[1] + er[3]).toBeLessThanOrEqual(ban.gapRight + 0.01);
    expect(hasTopLight(early.ops)).toBe(false);

    // 第二声 (1230ms, age=160ms): 书法刚好落定至 1.0，左右山仍在向外舒展
    const landed = timeline.sample(nextBoard, 1230, 0);
    const lb = byName(landed.ops, 'luanchan-4-day.png')[0];
    expect(lb[1]).toBeCloseTo(ban.x, 2);
    expect(lb[2]).toBeCloseTo(ban.y, 2);
    expect(lb[3]).toBeCloseTo(ban.w, 2);
    expect(lb[4]).toBeCloseTo(ban.h, 2);
    expect(lb[6]).toBeCloseTo(1, 2);
    const ll = byName(landed.ops, 'luanchan-left-day.png')[0];
    const lr = byName(landed.ops, 'luanchan-right-day.png')[0];
    expect(ll[1]).toBeLessThan(el[1]);
    expect(ll[1]).toBeGreaterThan(origLeft[1]);
    expect(lr[1]).toBeGreaterThan(er[1]);
    expect(lr[1]).toBeLessThan(origRight[1]);
    expect(ll[6]).toBeGreaterThan(el[6]);
    expect(ll[6]).toBeLessThan(1);
    expect(hasTopLight(landed.ops)).toBe(false);

    // 落定后无回弹 (1310ms, 1380ms)，顶栏全程无 glow/ember/gold-ray
    const post = timeline.sample(nextBoard, 1310, 0);
    const pb0 = byName(post.ops, 'luanchan-4-day.png')[0];
    expect(pb0[3]).toBeCloseTo(ban.w, 2);
    expect(pb0[4]).toBeCloseTo(ban.h, 2);
    expect(pb0[6]).toBeCloseTo(1, 2);
    expect(hasTopLight(post.ops)).toBe(false);

    const mid = timeline.sample(nextBoard, 1380, 0);
    expect(hasTopLight(mid.ops)).toBe(false);

    // 约 600ms (1670ms) 左右山收住到原位并保持静态
    const settled = timeline.sample(nextBoard, 1670, 0);
    const sl = byName(settled.ops, 'luanchan-left-day.png');
    const sr = byName(settled.ops, 'luanchan-right-day.png');
    expect(sl).toHaveLength(1);
    expect(sr).toHaveLength(1);
    expect(sl[0][1]).toBeCloseTo(origLeft[1], 2);
    expect(sl[0][6]).toBeCloseTo(1, 2);
    expect(sr[0][1]).toBeCloseTo(origRight[1], 2);
    expect(sr[0][6]).toBeCloseTo(1, 2);
    expect(hasTopLight(settled.ops)).toBe(false);

    // 两侧暖墨位于头像之前，且先向内推进（左侧中心 x 增大、右侧中心 x 减小）
    const firstAvatarIdx = mid.ops.findIndex((op) => op[0] === 1 && op[5].startsWith('avatar-seat-'));
    expect(firstAvatarIdx).toBeGreaterThan(0);
    const getFlankCenters = (ops: Op[]) =>
      ops
        .map((op, idx) => ({ op, idx }))
        .filter(({ op }) => op[0] === 1 && op[5] === 'ink-wash.png')
        .map(({ op, idx }) => ({ cx: op[1] + op[3] / 2, idx, alpha: op[6] }))
        .sort((a, b) => a.cx - b.cx);
    const fEarly = getFlankCenters(early.ops);
    const fMid = getFlankCenters(mid.ops);
    expect(fEarly).toHaveLength(2);
    expect(fMid).toHaveLength(2);
    expect(fMid[0].idx).toBeLessThan(firstAvatarIdx);
    expect(fMid[1].idx).toBeLessThan(firstAvatarIdx);
    expect(fMid[0].cx).toBeGreaterThan(fEarly[0].cx);
    expect(fMid[1].cx).toBeLessThan(fEarly[1].cx);
    // 日景下有清晰可见度但不过亮
    expect(fMid[0].alpha).toBeGreaterThan(0.15);
    expect(fMid[0].alpha).toBeLessThan(0.4);

    // 同局后续过牌/出牌重绘不闪烁、不重启
    timeline.bind(nextBoard, nextBoard, 'tick', 1420, true, false, after, after, [
      { type: 'PLAYER_PASSED', seat: 3 },
    ]);
    const afterPass = timeline.sample(nextBoard, 1450, 0);
    const pb = byName(afterPass.ops, 'luanchan-4-day.png')[0];
    expect(pb[6]).toBeCloseTo(1, 2);
    expect(pb[3]).toBeCloseTo(ban.w, 2);

    // 打开暂停菜单立即复位，无残影（静态展示书法与左右山）
    const { board: pausedBoard } = paintNative(after, { w: 1280, h: 720, scene: 0 });
    pausedBoard.dialogStart = pausedBoard.ops.length - 1;
    timeline.bind(pausedBoard, nextBoard, 'click', 1500, true, false, after, after, []);
    const afterResume = timeline.sample(nextBoard, 1520, 0);
    expect(afterResume.ops.some((op) => op[0] === 1 && op[5] === 'ink-wash.png')).toBe(false);
    expect(hasTopLight(afterResume.ops)).toBe(false);
    const rb = byName(afterResume.ops, 'luanchan-4-day.png')[0];
    const rl = byName(afterResume.ops, 'luanchan-left-day.png')[0];
    const rr = byName(afterResume.ops, 'luanchan-right-day.png')[0];
    expect(rb[3]).toBeCloseTo(ban.w, 2);
    expect(rb[6]).toBeCloseTo(1, 2);
    expect(rl[1]).toBeCloseTo(origLeft[1], 2);
    expect(rl[6]).toBeCloseTo(1, 2);
    expect(rr[1]).toBeCloseTo(origRight[1], 2);
    expect(rr[6]).toBeCloseTo(1, 2);
    expect(timeline.sample(nextBoard, 1900, 0).redraw).toBeGreaterThan(16);
  });

  it('窄屏无左右山或无横标时不在顶栏添加光线，有横标时书法正常落定', () => {
    const before = makeView({ luanChanActive: false }, 4);
    const after = { ...before, luanChanActive: true };
    const { board: oldBoard } = paintNative(before, { w: 390, h: 844, scene: 0 });
    const { board: nextBoard } = paintNative(after, { w: 390, h: 844, scene: 0 });
    const ban = nextBoard.luanChanBanner!;
    expect(nextBoard.ops.some((op) => op[0] === 1 && op[5].startsWith('luanchan-left-'))).toBe(false);
    expect(nextBoard.ops.some((op) => op[0] === 1 && op[5].startsWith('luanchan-right-'))).toBe(false);
    const timeline = new Timeline();
    timeline.bind(nextBoard, oldBoard, 'tick', 1000, true, false, before, after, [
      { type: 'LUAN_CHAN_STARTED', remainingPlayers: 4 },
    ]);
    const pre = timeline.sample(nextBoard, 1040, 0);
    expect(pre.ops.filter((op) => op[0] === 1 && op[5] === 'luanchan-4-day.png')).toHaveLength(0);
    const landed = timeline.sample(nextBoard, 1230, 0);
    const lb = landed.ops.find((op) => op[0] === 1 && op[5] === 'luanchan-4-day.png')!;
    expect(lb[3]).toBeCloseTo(ban.w, 2);
    expect(lb[6]).toBeCloseTo(1, 2);
    const topLights = landed.ops.filter(
      (op) =>
        op[0] === 1 &&
        (op[5] === 'glow.png' || op[5] === 'ember.png' || op[5] === 'gold-ray.png') &&
        op[2] < ban.bottomLimit + 6
    );
    expect(topLights).toHaveLength(0);
  });

  it('乱缠高危短手在 tension 座位背景 ember 上采用轻双拍呼吸，不新增 60fps 且禁动画仍静态', () => {
    const v = withSeats(makeView({ luanChanActive: true }, 4), {
      1: { finishRank: 1, handCount: 0 },
      2: { finishRank: 2, handCount: 0 },
      3: { finishRank: null, handCount: 1 },
    });
    const { board } = paintNative(v, { w: 1280, h: 720, scene: 0 });
    expect(board.tension.seat).toBe(3);
    expect(board.luanChanUrgent).toBe(true);

    const timeline = new Timeline();
    timeline.bind(board, new Board(1280, 720), 'load', 1000, true, false, undefined, v, []);
    const pos3 = board.metrics!.seatPos[3];
    const findEmber = (ops: Op[]) =>
      ops.find(
        (op): op is Extract<Op, [1, ...unknown[]]> =>
          op[0] === 1 &&
          op[5] === 'ember.png' &&
          Math.abs(op[1] + op[3] / 2 - pos3.x) < 1 &&
          Math.abs(op[2] + op[4] / 2 - pos3.y) < 1
      );
    // 1.8s 周期：beat1 ~ 324ms，休止 ~ 1440ms
    const beat1 = timeline.sample(board, 324, 0);
    const rest = timeline.sample(board, 1440, 0);
    expect(beat1.redraw).toBe(85);
    expect(rest.redraw).toBe(85);
    const eBeat = findEmber(beat1.ops);
    const eRest = findEmber(rest.ops);
    expect(eBeat).toBeDefined();
    expect(eRest).toBeDefined();
    expect(eBeat![6]).toBeGreaterThan(eRest![6]);
    expect(eBeat![3]).toBeGreaterThan(eRest![3]);

    // 禁动画保持静态 redraw=0
    const stillTimeline = new Timeline();
    stillTimeline.bind(board, new Board(1280, 720), 'load', 1000, false, false, undefined, v, []);
    expect(stillTimeline.sample(board, 324, 0).redraw).toBe(0);
  });

  it('竖屏短手上一手记录与中间宽牌堆重叠时不硬叠到中间牌面，仍保留短手余量', () => {
    const base = makeView({ luanChanActive: true }, 4);
    const wideCards = base.myHand.slice(0, 6);
    const v = withSeats(
      {
        ...base,
        currentTrick: {
          ...base.currentTrick,
          lastPlay: {
            seat: 0,
            cards: wideCards,
            baseRank: wideCards[0].rank,
            totalCount: wideCards.length,
            isGouji: false,
            isBurn: false,
          },
          history: [
            {
              seat: 1,
              cards: base.myHand.slice(6, 7),
              baseRank: base.myHand[6].rank,
              totalCount: 1,
              isGouji: false,
              isBurn: false,
            },
            {
              seat: 0,
              cards: wideCards,
              baseRank: wideCards[0].rank,
              totalCount: wideCards.length,
              isGouji: false,
              isBurn: false,
            },
          ],
        },
      },
      {
        1: { finishRank: null, handCount: 2, burningActive: false, lastPlayedCards: [], lastActionLabel: '过' },
      }
    );
    const { board } = paintNative(v, { w: 390, h: 844, scene: 0 });
    const texts = board.ops.filter((op): op is Extract<Op, [2, ...unknown[]]> => op[0] === 2).map((op) => op[5]);
    expect(texts).toContain('敌方 2张');
    // 检查中间牌堆区域内没有额外覆盖的上一手记录条文字
    const pile = board.trick!.pile;
    const pileBox = {
      x: pile.cx - pile.maxRowW / 2,
      y: pile.topY,
      w: pile.maxRowW,
      h: pile.totalH,
    };
    const overlappingText = board.ops.find(
      (op) =>
        op[0] === 2 &&
        op[5] !== '敌方 2张' &&
        op[1] > pileBox.x &&
        op[1] < pileBox.x + pileBox.w &&
        op[2] > pileBox.y &&
        op[2] < pileBox.y + pileBox.h
    );
    expect(overlappingText).toBeUndefined();
  });
});

describe('乱缠转折音效：低沉两击、去重与完整门控', () => {
  it('真实 LUAN_CHAN_STARTED 播一次低沉两击（duel + imprint），尊重静音/关音效/加速观战/无动效与去重', () => {
    const before = makeView({ luanChanActive: false }, 4);
    const after: PlayerTableView = { ...before, luanChanActive: true };
    const events: PublicGameEvent[] = [
      { type: 'CARDS_PLAYED', seat: 2, count: 1, isGouji: false, isBurn: false },
      { type: 'PLAYER_FINISHED_RANK', seat: 2, rank: 2 },
      { type: 'LUAN_CHAN_STARTED', remainingPlayers: 4 },
    ];
    const pref = preferences({ voices: false, calls: false, passes: false, effects: true });

    const d = new AudioDirector();
    const mix = d.plan(after, events, 20, 0, pref, true, false, false, false, 1, false, null, before);
    const duel = mix.find((p) => p[0] === 'duel');
    const imprint = mix.find((p) => p[0] === 'imprint');
    const finish = mix.find((p) => p[0] === 'finish');
    expect(finish).toBeDefined();
    expect(duel).toBeDefined();
    expect(imprint).toBeDefined();
    // 音量克制且与走科音效错开，避免轰头
    expect(duel![2]).toBeLessThanOrEqual(0.24);
    expect(imprint![2]).toBeLessThanOrEqual(0.26);
    expect(duel![1]).toBeGreaterThan(finish![1]);
    expect(imprint![1]).toBeGreaterThan(duel![1]);

    // 同局去重不再播放
    const dup = d.plan(after, events, 21, 500, pref, true, false, false, false, 1, false, null, before);
    expect(dup.some((p) => p[0] === 'duel')).toBe(false);
    expect(dup.some((p) => p[0] === 'imprint')).toBe(false);

    // 新局重置去重
    const nextBefore = { ...before, matchId: before.matchId + '-2' };
    const nextAfter = { ...after, matchId: after.matchId + '-2' };
    const nextMix = d.plan(nextAfter, events, 22, 1000, pref, true, false, false, false, 1, false, null, nextBefore);
    expect(nextMix.some((p) => p[0] === 'duel')).toBe(true);
    expect(nextMix.some((p) => p[0] === 'imprint')).toBe(true);

    // 无动效时首击对齐 0 延迟
    const dStill = new AudioDirector();
    const stillMix = dStill.plan(after, events, 20, 0, pref, false, false, false, false, 1, false, null, before);
    expect(stillMix.find((p) => p[0] === 'duel')![1]).toBe(0);
    expect(stillMix.find((p) => p[0] === 'imprint')![1]).toBeGreaterThan(0);

    // 关闭桌面音效、加速观战、规则关闭（0）、已在乱缠中均不播放
    const dMuted = new AudioDirector();
    expect(dMuted.plan(after, events, 20, 0, preferences({ voices: false, calls: false, passes: false, effects: false }), true, false, false, false, 1, false, null, before)).toEqual([]);

    const dFast = new AudioDirector();
    expect(dFast.plan(after, events, 20, 0, pref, true, false, true, false, 1, false, null, before)).toEqual([]);

    const dOff = new AudioDirector();
    const offMix = dOff.plan(makeView({ luanChanActive: true }, 0), events, 20, 0, pref, true, false, false, false, 1, false, null, before);
    expect(offMix.some((p) => p[0] === 'duel')).toBe(false);

    const dAlready = new AudioDirector();
    const alreadyMix = dAlready.plan(after, events, 20, 0, pref, true, false, false, false, 1, false, null, after);
    expect(alreadyMix.some((p) => p[0] === 'duel')).toBe(false);
  });

  it('真实引擎走出二科后同步发出 LUAN_CHAN_STARTED 并被音频与视觉一致消费', () => {
    const match = deal(defaults, undefined, 4);
    const state = match.state;
    // 构造头科已走，2号位剩最后一张合法单牌，打完同步触发四户乱缠
    state.seats[1].finishRank = 1;
    state.seats[1].hand = [];
    state.finishOrder = [1];
    state.seats[2].openedPoint = true;
    state.seats[2].exemptBieSan = true;
    const lastCard = state.seats[2].hand.find((c) => c.rank !== '3') ?? state.seats[2].hand[0];
    state.seats[2].hand = [lastCard];
    state.turnSubState = { kind: 'LEAD', actor: 2, mustHangJoker: false };
    const before = viewFor(match);
    const res = applyAction(state, 2, { type: 'PLAY_CARDS', cardIds: [lastCard.id] });
    expect(res.events.some((e) => e.type === 'LUAN_CHAN_STARTED')).toBe(true);
    const after = viewFor({ ...match, state: res.state, seq: match.seq + 1 });
    expect(luanChanMode(after)).toBe(4);
    const d = new AudioDirector();
    const mix = d.plan(after, res.events, 2, 0, preferences({ voices: false, calls: false, passes: false }), true, false, false, false, 1, false, null, before);
    expect(mix.some((p) => p[0] === 'duel')).toBe(true);
    expect(mix.some((p) => p[0] === 'imprint')).toBe(true);
  });
});
