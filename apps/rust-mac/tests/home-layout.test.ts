import { describe, expect, it } from 'vitest';
import { Table } from '../src/index.js';
import { dispatch, paintMenu } from '../menus.js';
import { fixtureSave } from './fixture.js';

type Rect = { x: number; y: number; w: number; h: number; key: string };

function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5 && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5;
}

function loadLobby(opts: {
  save?: string;
  width: number;
  height: number;
  density?: number;
  mobile?: boolean;
}) {
  const table = new Table(paintMenu);
  table.event(
    'load',
    opts.width,
    opts.height,
    0,
    0,
    opts.save ?? '',
    [0, 0, 0, 0],
    1000,
    opts.density,
    opts.mobile ?? false
  );
  return table;
}

describe('原生首页菜单布局与交互回归', () => {
  it('洗底先于顶栏、头像和右上工具条绘制，无存档与续局结构清晰', () => {
    for (const [label, save] of [
      ['fresh-day', ''],
      ['resume-night', fixtureSave(false, 1)],
    ] as const) {
      const table = loadLobby({ save, width: 1220, height: 740 });
      const { ops, targets, w, h } = table.board;
      const night = label === 'resume-night';
      const washIdx = ops.findIndex((o) => o[0] === 1 && o[5] === (night ? 'ink-wash.png' : 'paper-wash.png'));
      const topIdx = ops.findIndex((o) => o[0] === 1 && o[5] === (night ? 'ink-top.png' : 'paper-top.png'));
      const avatarIdx = ops.findIndex((o) => o[0] === 1 && String(o[5]).startsWith('avatar'));
      const settingsIdx = ops.findIndex((o) => o[0] === 2 && o[5] === '设置');
      expect(washIdx, label).toBeGreaterThan(0);
      expect(washIdx, label).toBeLessThan(topIdx);
      expect(topIdx, label).toBeLessThan(avatarIdx);
      expect(topIdx, label).toBeLessThan(settingsIdx);

      // 不使用重置图标表示对局设置/另开新局
      expect(ops.some((o) => o[0] === 1 && String(o[5]).startsWith('RotateCcw'))).toBe(false);

      // 主按钮使用专属山水笔刷底图（不复用通用 stroke.png）且仅绘一次毛笔字（不双重叠字）
      const primaryTex = night ? 'home-primary-night.png' : 'home-primary-day.png';
      const primaryLabelTex = night ? 'resume.png' : 'quick.png';
      const primaryArtIdx = ops.findIndex((o) => o[0] === 1 && o[5] === primaryTex);
      const primaryLabelOps = ops.filter((o) => o[0] === 1 && o[5] === primaryLabelTex);
      const primaryRect = targets.find((t) => t.key === (night ? 'resume' : 'start'))!;
      expect(primaryArtIdx, label).toBeGreaterThan(0);
      expect(ops.some((o) => o[0] === 1 && o[5] === 'stroke.png'), label).toBe(false);
      expect(primaryLabelOps.length, label).toBe(1);
      const primaryArt = ops[primaryArtIdx];
      const primaryLabel = primaryLabelOps[0];
      expect(primaryArt[3], label + ':primaryW').toBeGreaterThanOrEqual(440);
      expect(primaryArt[3], label + ':primaryW').toBeLessThanOrEqual(450);
      expect(primaryArt[4], label + ':primaryH').toBeGreaterThanOrEqual(84);
      expect(primaryArt[4], label + ':primaryH').toBeLessThanOrEqual(92);
      expect(primaryRect.x, label + ':hitX').toBeCloseTo(primaryArt[1], 2);
      expect(primaryRect.y, label + ':hitY').toBeCloseTo(primaryArt[2], 2);
      expect(primaryRect.w, label + ':hitW').toBeCloseTo(primaryArt[3], 2);
      expect(primaryRect.h, label + ':hitH').toBeCloseTo(primaryArt[4], 2);
      const labelCenterRatio = (primaryLabel[1] + primaryLabel[3] / 2 - primaryArt[1]) / primaryArt[3];
      expect(labelCenterRatio, label + ':centerX').toBeCloseTo(0.48, 2);
      if (night) {
        const poolIdx = ops.findIndex((o) => o[0] === 1 && o[5] === 'light-pool.png');
        const labelIdx = ops.findIndex((o) => o[0] === 1 && o[5] === primaryLabelTex);
        expect(poolIdx, label).toBeGreaterThan(primaryArtIdx);
        expect(poolIdx, label).toBeLessThan(labelIdx);
      }
      expect(ops.some((o) => o[0] === 2 && o[5] === (night ? '另开新局' : '对局设置'))).toBe(true);

      // 2×2 模式区等宽对称、尺寸合宜、使用专属齐鲁画笺美术纹理且按列对齐
      const modeKeys = ['lan', 'arena', 'journey', 'challenges'] as const;
      const modeRects = modeKeys.map((k) => targets.find((t) => t.key === k)!);
      for (const r of modeRects) expect(r, label + ':' + r?.key).toBeDefined();
      expect(modeRects[0].w, label).toBeGreaterThanOrEqual(205);
      expect(modeRects[0].w, label).toBeLessThanOrEqual(220);
      expect(modeRects[0].h, label).toBeGreaterThanOrEqual(64);
      expect(modeRects[0].h, label).toBeLessThanOrEqual(70);
      expect(modeRects[0].w).toBeCloseTo(modeRects[1].w, 2);
      expect(modeRects[0].w).toBeCloseTo(modeRects[2].w, 2);
      expect(modeRects[0].w).toBeCloseTo(modeRects[3].w, 2);
      expect(modeRects[0].y).toBeCloseTo(modeRects[1].y, 2);
      expect(modeRects[2].y).toBeCloseTo(modeRects[3].y, 2);
      expect(modeRects[0].x).toBeCloseTo(modeRects[2].x, 2);
      expect(modeRects[1].x).toBeCloseTo(modeRects[3].x, 2);

      // 不再使用四个通用 Lucide 模式图标或通用 plaque 底板绘制模式按钮
      for (const oldIcon of ['Users', 'Trophy', 'BookOpen', 'Layers']) {
        expect(ops.some((o) => o[0] === 1 && String(o[5]).startsWith(oldIcon)), label + ':' + oldIcon).toBe(false);
      }
      const plaques = ops.filter((o) => o[0] === 1 && String(o[5]).includes('-plaque-'));
      expect(plaques.length, label).toBe(1); // 仅右上角工具条保留一枚底板

      const themeSuffix = night ? '-night.png' : '-day.png';
      const modeArts = modeKeys.map(
        (key) => ops.find((o) => o[0] === 1 && o[5] === 'home-mode-' + key + themeSuffix)!
      );
      for (const op of modeArts) expect(op, label).toBeDefined();
      expect(modeArts[0][1]).toBeCloseTo(modeArts[2][1], 2);
      expect(modeArts[1][1]).toBeCloseTo(modeArts[3][1], 2);
      expect(modeArts[0][2]).toBeCloseTo(modeArts[1][2], 2);
      expect(modeArts[2][2]).toBeCloseTo(modeArts[3][2], 2);

      const modeLabels = ['好友联机', '齐鲁守擂', '够级江湖', '残局挑战'].map(
        (text) => ops.find((o) => o[0] === 2 && o[5] === text)!
      );
      for (const [i, op] of modeLabels.entries()) {
        expect(op, label).toBeDefined();
        expect(op[6], label + ':color').toBe(night ? 'F6D28C' : '113835');
        // 独立四字文案位于画笺右侧留白区，同一行同基准线
        expect(op[1], label + ':rightZone').toBeGreaterThan(modeRects[i].x + modeRects[i].w * 0.62);
        expect(op[2], label + ':baseline').toBeCloseTo(modeRects[i].y + modeRects[i].h / 2, 2);
      }
      expect(modeLabels[0][1]).toBeCloseTo(modeLabels[2][1], 2);
      expect(modeLabels[1][1]).toBeCloseTo(modeLabels[3][1], 2);
      expect(modeLabels[0][2]).toBeCloseTo(modeLabels[1][2], 2);
      expect(modeLabels[2][2]).toBeCloseTo(modeLabels[3][2], 2);

      // 底部次导航在同一水平线上
      const navOps = ['牌友生涯', '玩法说明', '退出'].map(
        (text) => ops.find((o) => o[0] === 2 && o[5] === text)!
      );
      expect(navOps[0][2]).toBeCloseTo(navOps[1][2], 2);
      expect(navOps[1][2]).toBeCloseTo(navOps[2][2], 2);

      // 大桌面上下留足空白，菜单不顶天立地
      const titleOp = ops.find((o) => o[0] === 1 && o[5] === (night ? 'night.png' : 'day.png'))!;
      const quitRect = targets.find((t) => t.key === 'quit')!;
      expect(titleOp[2]).toBeGreaterThan(100);
      expect(h - (quitRect.y + quitRect.h)).toBeGreaterThan(80);
      expect(modeRects[1].x + modeRects[1].w).toBeLessThan(w * 0.58);
    }
  });

  it('多尺寸、竖屏、小横屏及桌面缩放下全部入口在屏内且互不重叠', () => {
    const cases: Array<{
      name: string;
      width: number;
      height: number;
      density?: number;
      mobile?: boolean;
      save?: string;
    }> = [
      { name: 'mac-1220x740', width: 1220, height: 740 },
      { name: 'mac-820x510', width: 820, height: 510, save: fixtureSave(false, 1) },
      { name: 'mac-1440x900', width: 1440, height: 900, save: fixtureSave(true, 0) },
      {
        name: 'mac-zoom-130',
        width: 1100,
        height: 650,
        save: JSON.stringify({ ...JSON.parse(fixtureSave(false, 0)), zoom: 130 }),
      },
      { name: 'portrait-390x844', width: 390, height: 844 },
      { name: 'mobile-portrait', width: 1080, height: 2280, density: 2.75, mobile: true },
      { name: 'mobile-small-landscape', width: 667, height: 375, density: 2, mobile: true },
      { name: 'mobile-wide-landscape', width: 844, height: 390, density: 2, mobile: true, save: fixtureSave(false, 1) },
    ];

    const expectedKeys = [
      'avatar',
      'options',
      'lan',
      'arena',
      'journey',
      'challenges',
      'career',
      'rules',
      'quit',
      'sound',
      'preferences',
      'scene',
    ];

    for (const c of cases) {
      const table = loadLobby(c);
      const { targets, w, h, ops } = table.board;
      expect(ops.some((o) => o[0] === 2 && o[5] === '设置'), c.name).toBe(true);
      const primaryKey = table.model.match ? 'resume' : 'start';
      for (const key of [primaryKey, ...expectedKeys]) {
        const rect = targets.find((t) => t.key === key);
        expect(rect, `${c.name} missing ${key}`).toBeDefined();
        expect(rect!.x, `${c.name} ${key} left`).toBeGreaterThanOrEqual(-1);
        expect(rect!.y, `${c.name} ${key} top`).toBeGreaterThanOrEqual(0);
        expect(rect!.x + rect!.w, `${c.name} ${key} right`).toBeLessThanOrEqual(w + 1);
        expect(rect!.y + rect!.h, `${c.name} ${key} bottom`).toBeLessThanOrEqual(h + 1);
      }
      for (let i = 0; i < targets.length; i++) {
        for (let j = i + 1; j < targets.length; j++) {
          expect(
            overlaps(targets[i], targets[j]),
            `${c.name} overlap ${targets[i].key} vs ${targets[j].key}`
          ).toBe(false);
        }
      }
    }
  });

  it('点击规则摘要左侧、江湖入口、右上设置及次导航均正常跳转', () => {
    const table = loadLobby({ width: 1220, height: 740 });
    let now = 2000;
    const clickPoint = (px: number, py: number) => {
      table.event('down', 1220, 740, px, py, '', [0, 0, 0, 0], now += 40, 1, false);
      return table.event('up', 1220, 740, px, py, '', [0, 0, 0, 0], now += 40, 1, false);
    };
    const clickKey = (key: string) => {
      const rect = table.board.targets.find((t) => t.key === key)!;
      expect(rect, key).toBeDefined();
      return clickPoint((rect.x + rect.w / 2) * table.board.scale, (rect.y + rect.h / 2) * table.board.scale);
    };
    const escape = () => table.event('key:escape', 1220, 740, 0, 0, '', [0, 0, 0, 0], now += 40, 1, false);

    // 规则摘要整行可点：点左侧摘要文字也进入开局准备
    const optionsRect = table.board.targets.find((t) => t.key === 'options')!;
    clickPoint((optionsRect.x + optionsRect.w * 0.25) * table.board.scale, (optionsRect.y + optionsRect.h / 2) * table.board.scale);
    expect(table.model.sheet).toBe('options');
    escape();

    // 江湖入口四字标签，内页标题保持「山东够级江湖」
    clickKey('journey');
    expect(table.model.sheet).toBe('journey');
    expect(table.board.ops.some((o) => o[0] === 2 && o[5] === '山东够级江湖')).toBe(true);
    escape();

    // 右上设置与声音
    clickKey('preferences');
    expect(table.model.sheet).toBe('preferences');
    escape();
    clickKey('sound');
    expect(table.model.muted).toBe(true);

    // 底部次导航与其余模式
    for (const [key, sheet] of [
      ['lan', 'lan'],
      ['arena', 'arena'],
      ['challenges', 'challenges'],
      ['career', 'career'],
      ['rules', 'rules'],
      ['quit', 'quit'],
    ] as const) {
      clickKey(key);
      expect(table.model.sheet, key).toBe(sheet);
      escape();
    }
  });

  it('主按钮与四个模式悬停微抬、按下轻压、离开/取消/开弹层清除且尊重关闭动画', () => {
    const table = loadLobby({ width: 1220, height: 740 });
    let now = 3000;
    const send = (type: string, px = 0, py = 0) =>
      table.event(type, 1220, 740, px, py, '', [0, 0, 0, 0], now += 32, 1, false);
    const centerOf = (key: string) => {
      const r = table.board.targets.find((t) => t.key === key)!;
      return [(r.x + r.w / 2) * table.board.scale, (r.y + r.h / 2) * table.board.scale] as const;
    };

    const baseFrame = send('frame');
    const baseLan = baseFrame.ops.find((o) => o[0] === 1 && o[5] === 'home-mode-lan-day.png')!;
    const basePrimary = baseFrame.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-day.png')!;
    const baseTargets = table.board.targets.map((t) => ({ ...t }));

    // 悬停模式按钮：叠加高亮描边并微抬，热区不变
    const [lx, ly] = centerOf('lan');
    const hoverLan = send('hover', lx, ly);
    const hoveredLanOp = hoverLan.ops.find((o) => o[0] === 1 && o[5] === 'home-mode-lan-day.png')!;
    expect(hoverLan.ops.some((o) => o[0] === 1 && o[5] === 'home-mode-hover-day.png')).toBe(true);
    expect(hoveredLanOp[2]).toBeLessThan(baseLan[2]);
    expect(table.board.targets).toEqual(baseTargets);

    // 按下轻压，取消时清除
    const downLan = send('down', lx, ly);
    const pressedLanOp = downLan.ops.find((o) => o[0] === 1 && o[5] === 'home-mode-lan-day.png')!;
    expect(downLan.ops.some((o) => o[0] === 1 && o[5] === 'home-mode-press-day.png')).toBe(true);
    expect(pressedLanOp[2]).toBeGreaterThan(baseLan[2]);

    const cancelFrame = send('cancel');
    expect(cancelFrame.ops.some((o) => o[0] === 1 && String(o[5]).includes('home-mode-press-'))).toBe(false);
    expect(cancelFrame.ops.some((o) => o[0] === 1 && String(o[5]).includes('home-mode-hover-'))).toBe(false);
    expect(cancelFrame.ops.find((o) => o[0] === 1 && o[5] === 'home-mode-lan-day.png')![2]).toBeCloseTo(baseLan[2], 3);

    // 悬停主按钮 -> 离开窗口(-1,-1)立即清除
    const [sx, sy] = centerOf('start');
    const hoverPrimary = send('hover', sx, sy);
    expect(hoverPrimary.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-hover.png')).toBe(true);
    expect(hoverPrimary.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-day.png')![2]).toBeLessThan(basePrimary[2]);

    const leftFrame = send('hover', -1, -1);
    expect(leftFrame.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-hover.png')).toBe(false);
    expect(leftFrame.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png')).toBe(false);
    expect(leftFrame.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-day.png')![2]).toBeCloseTo(basePrimary[2], 3);

    // 点击打开弹层时清除反馈，不带入弹层也不持久化
    send('hover', lx, ly);
    send('down', lx, ly);
    const opened = send('up', lx, ly);
    expect(table.model.sheet).toBe('lan');
    expect(opened.ops.some((o) => o[0] === 1 && String(o[5]).includes('home-mode-hover-'))).toBe(false);
    expect(opened.ops.some((o) => o[0] === 1 && String(o[5]).includes('home-mode-press-'))).toBe(false);
    expect(opened.save).toBeUndefined();
    send('key:escape');

    // 关闭动画模式：保留静态高亮、不位移、不触发无休止重绘(redraw === 0)
    const staticSave = JSON.stringify({ ...JSON.parse(fixtureSave(false, 1)), motion: false });
    const staticTable = loadLobby({ save: staticSave, width: 1220, height: 740 });
    const [ax, ay] = [
      (staticTable.board.targets.find((t) => t.key === 'arena')!.x + 100) * staticTable.board.scale,
      (staticTable.board.targets.find((t) => t.key === 'arena')!.y + 30) * staticTable.board.scale,
    ];
    const baseStatic = staticTable.event('frame', 1220, 740, 0, 0, '', [0, 0, 0, 0], 4000, 1, false);
    const baseArenaY = baseStatic.ops.find((o) => o[0] === 1 && o[5] === 'home-mode-arena-night.png')![2];
    const hoverStatic = staticTable.event('hover', 1220, 740, ax, ay, '', [0, 0, 0, 0], 4032, 1, false);
    expect(hoverStatic.redraw).toBe(0);
    expect(hoverStatic.ops.some((o) => o[0] === 1 && o[5] === 'home-mode-hover-night.png')).toBe(true);
    expect(hoverStatic.ops.find((o) => o[0] === 1 && o[5] === 'home-mode-arena-night.png')![2]).toBeCloseTo(baseArenaY, 3);

    const primaryRect = staticTable.board.targets.find((t) => t.key === 'resume')!;
    const baseStaticPrimaryY = baseStatic.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-night.png')![2];
    const hoverStaticPrimary = staticTable.event(
      'hover',
      1220,
      740,
      (primaryRect.x + primaryRect.w / 2) * staticTable.board.scale,
      (primaryRect.y + primaryRect.h / 2) * staticTable.board.scale,
      '',
      [0, 0, 0, 0],
      4064,
      1,
      false
    );
    expect(hoverStaticPrimary.redraw).toBe(0);
    expect(hoverStaticPrimary.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-hover.png')).toBe(true);
    expect(hoverStaticPrimary.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png')).toBe(false);
    expect(hoverStaticPrimary.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-night.png')![2]).toBeCloseTo(baseStaticPrimaryY, 3);
  });

  it('主按钮首次悬停流光自左向右单次扫过且位于字下方，停留/内移不重启、收尾停帧', () => {
    for (const [label, save, key, artFile, labelFile] of [
      ['fresh-day', '', 'start', 'home-primary-day.png', 'quick.png'],
      ['resume-night', fixtureSave(false, 1), 'resume', 'home-primary-night.png', 'resume.png'],
    ] as const) {
      const table = loadLobby({ save, width: 1220, height: 740 });
      let now = 5000;
      const sendAt = (type: string, t: number, px = 0, py = 0) =>
        table.event(type, 1220, 740, px, py, '', [0, 0, 0, 0], t, 1, false);
      const rect = table.board.targets.find((t) => t.key === key)!;
      const sx = (rect.x + rect.w * 0.45) * table.board.scale;
      const sy = (rect.y + rect.h * 0.5) * table.board.scale;

      // 首次移入触发单次扫光
      const enter = sendAt('hover', now, sx, sy);
      expect(enter.redraw, label).toBe(16);

      // 中间帧位于底图之上、毛笔字之下，且自左向右推进
      const mid1 = sendAt('frame', now + 150);
      const mid2 = sendAt('frame', now + 360);
      const s1 = mid1.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png');
      const s2 = mid2.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png');
      expect(s1, label + ':mid1').toBeDefined();
      expect(s2, label + ':mid2').toBeDefined();
      expect(s2![1], label + ':movesRight').toBeGreaterThan(s1![1]);
      const artIdx = mid2.ops.findIndex((o) => o[0] === 1 && o[5] === artFile);
      const shimmerIdx = mid2.ops.findIndex((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png');
      const textIdx = mid2.ops.findIndex((o) => o[0] === 1 && o[5] === labelFile);
      expect(shimmerIdx, label + ':aboveArt').toBeGreaterThan(artIdx);
      expect(shimmerIdx, label + ':belowText').toBeLessThan(textIdx);

      // 按钮内部反复移动不重启扫光
      const innerMove = sendAt('hover', now + 420, sx + 28, sy - 4);
      const s3 = innerMove.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png');
      expect(s3, label + ':innerMove').toBeDefined();
      expect(s3![1], label + ':notRestarted').toBeGreaterThan(s2![1]);

      // 超过 600ms 收尾：不再绘制流光，不再 16ms 刷帧，再在区域内移动也不重启
      const settled = sendAt('frame', now + 660);
      expect(settled.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png'), label + ':ended').toBe(false);
      expect(settled.redraw, label + ':idleRedraw').toBeGreaterThan(16);

      const moveAfterEnd = sendAt('hover', now + 720, sx - 20, sy + 4);
      expect(moveAfterEnd.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png'), label + ':noRestart').toBe(false);
      expect(moveAfterEnd.redraw, label + ':idleAfterEnd').toBeGreaterThan(16);
    }
  });

  it('点击与键盘进入牌桌触发短促落墨过渡且不遮挡手牌，外松/取消/切后台/开弹层/无动画无残留', () => {
    // 1. 新局点击：立即进入牌桌，落墨在手牌之前绘制，收尾后消失
    const fresh = loadLobby({ width: 1220, height: 740 });
    let now = 6000;
    const sendFresh = (type: string, t: number, px = 0, py = 0) =>
      fresh.event(type, 1220, 740, px, py, '', [0, 0, 0, 0], t, 1, false);
    const startRect = fresh.board.targets.find((t) => t.key === 'start')!;
    const sx = (startRect.x + startRect.w / 2) * fresh.board.scale;
    const sy = (startRect.y + startRect.h / 2) * fresh.board.scale;

    // 按下后拖到按钮外松开：不进入牌桌、不触发落墨
    sendFresh('down', now, sx, sy);
    sendFresh('drag', now + 20, 10, 10);
    const outsideUp = sendFresh('up', now + 40, 10, 10);
    expect(fresh.model.playing).toBe(false);
    expect(outsideUp.ops.some((o) => o[0] === 1 && o[5] === 'pool.png')).toBe(false);

    // 正常点击新局：零延迟进入牌桌，触发落墨过渡
    sendFresh('down', now + 80, sx, sy);
    sendFresh('up', now + 100, sx, sy);
    expect(fresh.model.playing).toBe(true);
    const midBloom = sendFresh('frame', now + 220);
    expect(midBloom.ops.some((o) => o[0] === 1 && o[5] === 'brush.png')).toBe(true);
    expect(midBloom.ops.some((o) => o[0] === 1 && o[5] === 'ink-wash.png')).toBe(true);
    const endedBloom = sendFresh('frame', now + 560);
    expect(endedBloom.ops.some((o) => o[0] === 1 && o[5] === 'brush.png')).toBe(false);
    expect(endedBloom.ops.some((o) => o[0] === 1 && o[5] === 'ink-wash.png')).toBe(false);

    // 2. 续局通过键盘进入：落墨绘制在手牌之前（不遮挡手牌），开弹层或切后台立即清除
    const resumed = loadLobby({ save: fixtureSave(false, 1), width: 1220, height: 740 });
    const sendResume = (type: string, t: number) =>
      resumed.event(type, 1220, 740, 0, 0, '', [0, 0, 0, 0], t, 1, false);
    const keyEnter = sendResume('key:menu-resume', 7000);
    expect(resumed.model.playing).toBe(true);
    expect(keyEnter.redraw).toBe(16);
    const resumeMid = sendResume('frame', 7140);
    const bloomIdx = resumeMid.ops.findIndex((o) => o[0] === 1 && o[5] === 'brush.png');
    const firstCardIdx = resumeMid.ops.findIndex((o) => o[0] === 1 && /^card/.test(String(o[5])));
    expect(bloomIdx).toBeGreaterThan(0);
    expect(firstCardIdx).toBeGreaterThan(bloomIdx);

    // 过渡中开暂停弹层：立即清除无残留
    const paused = sendResume('key:escape', 7180);
    expect(resumed.model.sheet).toBe('paused');
    expect(paused.ops.some((o) => o[0] === 1 && o[5] === 'brush.png')).toBe(false);
    expect(paused.ops.some((o) => o[0] === 1 && o[5] === 'ink-wash.png')).toBe(false);

    // 过渡中切后台 suspend：立即清除无残留
    const bgTable = loadLobby({ save: fixtureSave(false, 1), width: 1220, height: 740 });
    bgTable.event('key:menu-resume', 1220, 740, 0, 0, '', [0, 0, 0, 0], 8000, 1, false);
    const suspended = bgTable.event('suspend', 1220, 740, 0, 0, '', [0, 0, 0, 0], 8120, 1, false);
    expect(suspended.ops.some((o) => o[0] === 1 && o[5] === 'brush.png')).toBe(false);
    expect(suspended.ops.some((o) => o[0] === 1 && o[5] === 'ink-wash.png')).toBe(false);

    // 3. 关闭动画：点击进入无落墨且 redraw === 0
    const noMotionSave = JSON.stringify({ ...JSON.parse(fixtureSave(false, 1)), motion: false });
    const noMotion = loadLobby({ save: noMotionSave, width: 1220, height: 740 });
    const noMotionEnter = noMotion.event('key:menu-resume', 1220, 740, 0, 0, '', [0, 0, 0, 0], 9000, 1, false);
    expect(noMotion.model.playing).toBe(true);
    expect(noMotionEnter.ops.some((o) => o[0] === 1 && o[5] === 'brush.png')).toBe(false);
    expect(noMotionEnter.ops.some((o) => o[0] === 1 && o[5] === 'ink-wash.png')).toBe(false);
    expect(noMotionEnter.redraw).toBe(0);
  });

  it('menus.ts dispatch 首页主按钮与四模式在指针悬停/按下时不叠通用标记，键盘导航在外缘提示且窄屏安全', () => {
    type Frame = { ops: Array<Array<number | string>>; scale: number; redraw: number };
    const call = (
      type: string,
      width: number,
      height: number,
      x = 0,
      y = 0,
      raw = '',
      time = 1000,
      mobile = false
    ): Frame => JSON.parse(dispatch(JSON.stringify([type, width, height, x, y, raw, [0, 0, 0, 0], time, 1, mobile])));

    // 1. 桌面日间（新局 start）与夜间（续局 resume）：指针悬停/按下主按钮和模式按钮只保留专属反馈，不叠通用圆点短横也不放大模式文字
    for (const [label, save, primaryKey, primaryTex] of [
      ['fresh-day', '', 'start', 'home-primary-day.png'],
      ['resume-night', fixtureSave(false, 1), 'resume', 'home-primary-night.png'],
    ] as const) {
      const ref = loadLobby({ save, width: 1220, height: 740 });
      const scale = ref.board.scale;
      const base = call('load', 1220, 740, 0, 0, save, 1000);
      const baseRectCount = base.ops.filter((o) => o[0] === 0).length;

      // 主按钮悬停与按下：不增加圆点/短横 rect，有专属 hover/press 反馈
      const primaryTarget = ref.board.targets.find((t) => t.key === primaryKey)!;
      const px = (primaryTarget.x + primaryTarget.w / 2) * scale;
      const py = (primaryTarget.y + primaryTarget.h / 2) * scale;
      const hoverPrimary = call('hover', 1220, 740, px, py, '', 1200);
      expect(hoverPrimary.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-hover.png'), label + ':pHover').toBe(true);
      expect(hoverPrimary.ops.filter((o) => o[0] === 0).length, label + ':pNoDots').toBe(baseRectCount);

      const downPrimary = call('down', 1220, 740, px, py, '', 1240);
      expect(downPrimary.ops.some((o) => o[0] === 1 && o[5] === 'home-primary-press.png'), label + ':pPress').toBe(true);
      expect(downPrimary.ops.filter((o) => o[0] === 0).length, label + ':pDownNoDots').toBe(baseRectCount);
      call('cancel', 1220, 740, 0, 0, '', 1260);

      // 四个模式按钮悬停：无通用圆点短横，且文字字号与基准一致（不被放大）
      const suffix = label === 'resume-night' ? '-night.png' : '-day.png';
      for (const [key, text] of [
        ['lan', '好友联机'],
        ['arena', '齐鲁守擂'],
        ['journey', '够级江湖'],
        ['challenges', '残局挑战'],
      ] as const) {
        const target = ref.board.targets.find((t) => t.key === key)!;
        const baseText = base.ops.find((o) => o[0] === 2 && o[5] === text)!;
        const hovered = call(
          'hover',
          1220,
          740,
          (target.x + target.w / 2) * scale,
          (target.y + target.h / 2) * scale,
          '',
          1300
        );
        expect(hovered.ops.some((o) => o[0] === 1 && o[5] === 'home-mode-hover' + suffix), `${label}:${key}:hover`).toBe(true);
        expect(hovered.ops.filter((o) => o[0] === 0).length, `${label}:${key}:noDots`).toBe(baseRectCount);
        const hoveredText = hovered.ops.find((o) => o[0] === 2 && o[5] === text)!;
        expect(hoveredText[4], `${label}:${key}:fontSizeUnchanged`).toBeCloseTo(Number(baseText[4]), 3);
      }

      // 其他无专属反馈入口（如对局设置/另开新局 options、牌友生涯 career）保留原标记与文字高亮
      const careerTarget = ref.board.targets.find((t) => t.key === 'career')!;
      const hoverCareer = call(
        'hover',
        1220,
        740,
        (careerTarget.x + careerTarget.w / 2) * scale,
        (careerTarget.y + careerTarget.h / 2) * scale,
        '',
        1500
      );
      expect(hoverCareer.ops.filter((o) => o[0] === 0).length, label + ':careerKeepsMarks').toBe(baseRectCount + 4);

      // 键盘导航进入首页并切换到主按钮与模式按钮：在外缘绘制明确焦点提示，不落入按钮画幅内部
      call('load', 1220, 740, 0, 0, save, 2000);
      // 首次按 key:next 从默认焦点(start/resume)移到 options，按 key:prev 回到 primaryKey
      call('key:next', 1220, 740, 0, 0, '', 2100);
      const kbPrimary = call('key:prev', 1220, 740, 0, 0, '', 2300);
      const kbPrimaryMarks = kbPrimary.ops.slice(base.ops.length).filter((o) => o[0] === 0);
      expect(kbPrimaryMarks.length, label + ':kbPrimaryMarks').toBe(2);
      const primaryArt = kbPrimary.ops.find((o) => o[0] === 1 && o[5] === primaryTex)!;
      const pLeft = Number(primaryArt[1]);
      const pRight = pLeft + Number(primaryArt[3]);
      for (const mark of kbPrimaryMarks) {
        const ml = Number(mark[1]);
        const mr = ml + Number(mark[3]);
        const outside = mr <= pLeft + 0.5 || ml >= pRight - 0.5;
        expect(outside, `${label}:kbPrimaryOutside(${ml}..${mr} vs ${pLeft}..${pRight})`).toBe(true);
      }
    }

    // 2. 窄屏（390x844）键盘焦点提示仍保持在安全视口 [0, w] 内且位于外缘
    const narrowRef = loadLobby({ width: 390, height: 844 });
    const narrowBase = call('load', 390, 844, 0, 0, '', 3000);
    call('key:next', 390, 844, 0, 0, '', 3100);
    const narrowKbPrimary = call('key:prev', 390, 844, 0, 0, '', 3300);
    const narrowMarks = narrowKbPrimary.ops.slice(narrowBase.ops.length).filter((o) => o[0] === 0);
    expect(narrowMarks.length).toBe(2);
    for (const mark of narrowMarks) {
      const ml = Number(mark[1]);
      const mr = ml + Number(mark[3]);
      expect(ml).toBeGreaterThanOrEqual(0);
      expect(mr).toBeLessThanOrEqual(narrowRef.board.w);
    }
  });

  it('主按钮扫光轨迹位于毛笔字下沿偏下墨绿笔触内，收笔顺着金浪且光带高度紧凑', () => {
    const table = loadLobby({ width: 1220, height: 740 });
    const rect = table.board.targets.find((t) => t.key === 'start')!;
    const sx = (rect.x + rect.w * 0.5) * table.board.scale;
    const sy = (rect.y + rect.h * 0.5) * table.board.scale;

    table.event('hover', 1220, 740, sx, sy, '', [0, 0, 0, 0], 5000, 1, false);
    const mid = table.event('frame', 1220, 740, 0, 0, '', [0, 0, 0, 0], 5260, 1, false);
    const endWave = table.event('frame', 1220, 740, 0, 0, '', [0, 0, 0, 0], 5540, 1, false);

    const artMid = mid.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-day.png')!;
    const shimmerMid = mid.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png')!;
    const shimmerEnd = endWave.ops.find((o) => o[0] === 1 && o[5] === 'home-primary-shimmer.png')!;
    expect(shimmerMid).toBeDefined();
    expect(shimmerEnd).toBeDefined();

    // 中段流光中心位于主按钮高度 ~0.76 左右（毛笔字下沿偏下，墨绿笔触内），且高度缩小不再横划字中央
    const midCenterYRatio = (shimmerMid[2] + shimmerMid[4] / 2 - artMid[2]) / artMid[4];
    expect(midCenterYRatio).toBeGreaterThanOrEqual(0.72);
    expect(midCenterYRatio).toBeLessThanOrEqual(0.80);
    expect(shimmerMid[4] / artMid[4]).toBeLessThanOrEqual(0.32);

    // 右边收笔顺着金浪略微上扬
    const endCenterYRatio = (shimmerEnd[2] + shimmerEnd[4] / 2 - artMid[2]) / artMid[4];
    expect(endCenterYRatio).toBeLessThan(midCenterYRatio);
  });
});
