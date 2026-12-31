import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INTRO_DURATION_MS, LOGO_DURATION_MS, TOOLS_DURATION_MS } from '../src/intro.js';
import { defaults } from '../src/match.js';
import { fixtureSave } from './fixture.js';

type Op = [number, number, number, number, number, string, ...unknown[]];
type Frame = {
  ops: Op[];
  redraw: number;
  scale: number;
  save?: string;
  damaged?: boolean;
  requestExit?: boolean;
  display?: { fullscreen: boolean; width: number; height: number; fps: number; vsync: boolean };
};

let dispatchFn: (input: string) => string;

beforeEach(async () => {
  vi.stubGlobal('__QILU_PREVIEW_ICONS__', true);
  vi.resetModules();
  ({ dispatch: dispatchFn } = await import('../menus.js'));
});

function makeSave(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    version: 1,
    settings: { ...defaults },
    scene: 0,
    speed: 1,
    motion: true,
    muted: true,
    ...overrides,
  });
}

function send(
  type: string,
  {
    w = 1220,
    h = 740,
    x = 0,
    y = 0,
    raw = '',
    time = 0,
  }: { w?: number; h?: number; x?: number; y?: number; raw?: string; time?: number } = {}
): Frame {
  return JSON.parse(
    dispatchFn(JSON.stringify([type, w, h, x, y, raw, [0, 0, 0, 0], time, 1, false]))
  );
}

function findPhoto(frame: Frame, name: string) {
  return frame.ops.find((op) => op[0] === 1 && op[5] === name);
}

function countPhoto(frame: Frame, name: string) {
  return frame.ops.filter((op) => op[0] === 1 && op[5] === name).length;
}

function findText(frame: Frame, text: string) {
  return frame.ops.find((op) => op[0] === 2 && op[5] === text);
}

function photoCenter(frame: Frame, name: string): [number, number] {
  const op = findPhoto(frame, name);
  expect(op, `missing ${name}`).toBeTruthy();
  return [(op![1] + op![3] / 2) * frame.scale, (op![2] + op![4] / 2) * frame.scale];
}

function boxesOverlap(a: Op, b: Op): boolean {
  return a[1] < b[1] + b[3] && a[1] + a[3] > b[1] && a[2] < b[2] + b[4] && a[2] + a[4] > b[2];
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('Mac 原生启动片头', () => {
  it.each([0, 1])('公开版片头只展示制作工具名称，保留游戏标志，场景 %i', (scene) => {
    vi.stubGlobal('__QILU_PREVIEW_ICONS__', false);
    send('load', { raw: makeSave({ scene }), time: 100 });
    send('intro', { time: 100 });
    const hold = send('frame', { time: 800 });
    for (const name of ['OpenAI', 'Gemini', 'Antigravity']) expect(findText(hold, name)).toBeTruthy();
    expect(hold.ops.some(op => op[0] === 1 && op[5].startsWith('tool-'))).toBe(false);
    const title = send('frame', { time: 100 + TOOLS_DURATION_MS + 850 });
    expect(findPhoto(title, 'logo.png')).toBeTruthy();
  });

  it('常规 load 不自动触发片头，保持既有行为', () => {
    const f = send('load', { raw: makeSave(), time: 100 });
    expect(findPhoto(f, 'logo.png')).toBeUndefined();
    expect(findText(f, '制作工具')).toBeUndefined();
    expect(findPhoto(f, 'day.png')).toBeTruthy();
    expect(findPhoto(f, 'quick.png')).toBeTruthy();
    expect(f.redraw).not.toBe(16);
  });

  it('总时长为工具屏与 Logo 屏之和，三枚工具图标居中、等距、不交叠（含窄屏）', () => {
    expect(TOOLS_DURATION_MS).toBeGreaterThanOrEqual(1350);
    expect(TOOLS_DURATION_MS).toBeLessThanOrEqual(1550);
    expect(LOGO_DURATION_MS).toBe(1680);
    expect(INTRO_DURATION_MS).toBe(TOOLS_DURATION_MS + LOGO_DURATION_MS);

    for (const [w, h] of [[360, 640], [820, 510], [1220, 740], [1600, 960]] as const) {
      send('load', { raw: makeSave(), w, h, time: 100 });
      send('intro', { w, h, time: 100 });
      const hold = send('frame', { w, h, time: 100 + 700 });
      const heading = findText(hold, '制作工具')!;
      const openaiLbl = findText(hold, 'OpenAI')!;
      const geminiLbl = findText(hold, 'Gemini')!;
      const agyLbl = findText(hold, 'Antigravity')!;
      const openaiIcon = findPhoto(hold, 'tool-openai-day.png')!;
      const geminiIcon = findPhoto(hold, 'tool-gemini.png')!;
      const agyIcon = findPhoto(hold, 'tool-antigravity.png')!;
      expect(heading).toBeTruthy();
      expect(openaiLbl).toBeTruthy();
      expect(geminiLbl).toBeTruthy();
      expect(agyLbl).toBeTruthy();
      expect(openaiIcon).toBeTruthy();
      expect(geminiIcon).toBeTruthy();
      expect(agyIcon).toBeTruthy();
      expect(findPhoto(hold, 'tool-openai-night.png')).toBeUndefined();

      // Full visibility at 700ms and square aspect ratios (never stretched or cropped)
      for (const icon of [openaiIcon, geminiIcon, agyIcon]) {
        expect(Number(icon[6])).toBeCloseTo(1, 3);
        expect(icon[3]).toBeCloseTo(icon[4], 3);
      }
      expect(openaiIcon[3] / geminiIcon[3]).toBeCloseTo(176 / 96, 3);
      expect(agyIcon[3] / geminiIcon[3]).toBeCloseTo(108 / 96, 3);

      // Centered horizontally on the same baseline and equidistant
      const [ox, oy] = photoCenter(hold, 'tool-openai-day.png');
      const [gx, gy] = photoCenter(hold, 'tool-gemini.png');
      const [ax, ay] = photoCenter(hold, 'tool-antigravity.png');
      expect(gx).toBeCloseTo(w * 0.5, 1);
      expect(oy).toBeCloseTo(gy, 1);
      expect(ay).toBeCloseTo(gy, 1);
      expect(gx - ox).toBeCloseTo(ax - gx, 1);
      expect(gx - ox).toBeGreaterThan(0);

      // Subtitles aligned under icons, centered & equidistant
      expect(openaiLbl[1] * hold.scale).toBeCloseTo(ox, 1);
      expect(geminiLbl[1] * hold.scale).toBeCloseTo(gx, 1);
      expect(agyLbl[1] * hold.scale).toBeCloseTo(ax, 1);
      expect(openaiLbl[2]).toBeCloseTo(geminiLbl[2], 1);
      expect(agyLbl[2]).toBeCloseTo(geminiLbl[2], 1);

      // No overlap between icon boxes or subtitle boxes, and cleanly inside viewport
      expect(boxesOverlap(openaiIcon, geminiIcon)).toBe(false);
      expect(boxesOverlap(geminiIcon, agyIcon)).toBe(false);
      expect(boxesOverlap(openaiIcon, agyIcon)).toBe(false);
      expect(openaiIcon[1] * hold.scale).toBeGreaterThan(0);
      expect((agyIcon[1] + agyIcon[3]) * hold.scale).toBeLessThan(w);

      expect(openaiLbl[1] + openaiLbl[3] / 2).toBeLessThan(geminiLbl[1] - geminiLbl[3] / 2);
      expect(geminiLbl[1] + geminiLbl[3] / 2).toBeLessThan(agyLbl[1] - agyLbl[3] / 2);
      expect((openaiLbl[1] - openaiLbl[3] / 2) * hold.scale).toBeGreaterThan(0);
      expect((agyLbl[1] + agyLbl[3] / 2) * hold.scale).toBeLessThan(w);
    }
  });

  for (const [label, scene, titleTex, washTex, openaiTex, altOpenaiTex] of [
    ['日间明湖', 0, 'day.png', 'paper-wash.png', 'tool-openai-day.png', 'tool-openai-night.png'],
    ['夜间泉影', 1, 'night.png', 'ink-wash.png', 'tool-openai-night.png', 'tool-openai-day.png'],
  ] as const) {
    it(`${label}：两阶段依次呈现制作工具图标与 logo/题字/朱印，遮罩稳定，平滑过渡至首页且不叠双标题、不重播`, () => {
      const lobby = send('load', { raw: makeSave({ scene }), time: 100 });
      const targetTitle = findPhoto(lobby, titleTex)!;
      expect(targetTitle).toBeTruthy();

      // Phase 1 frame 0: "制作工具" & soft wash already visible, no logo/menu flashed
      const f0 = send('intro', { time: 100 });
      expect(f0.redraw).toBe(16);
      expect(f0.save).toBeUndefined();
      expect(findText(f0, '制作工具')).toBeTruthy();
      expect(findPhoto(f0, washTex)).toBeTruthy();
      expect(findPhoto(f0, 'logo.png')).toBeUndefined();
      expect(findPhoto(f0, 'quick.png')).toBeUndefined();

      // Phase 1 hold (700ms): all three icons & labels present with theme-matched OpenAI icon, no logo/title
      const toolsHold = send('frame', { time: 100 + 700 });
      expect(toolsHold.redraw).toBe(16);
      expect(findText(toolsHold, '制作工具')).toBeTruthy();
      expect(findText(toolsHold, 'OpenAI')).toBeTruthy();
      expect(findText(toolsHold, 'Gemini')).toBeTruthy();
      expect(findText(toolsHold, 'Antigravity')).toBeTruthy();
      expect(findPhoto(toolsHold, openaiTex)).toBeTruthy();
      expect(findPhoto(toolsHold, altOpenaiTex)).toBeUndefined();
      expect(findPhoto(toolsHold, 'tool-gemini.png')).toBeTruthy();
      expect(findPhoto(toolsHold, 'tool-antigravity.png')).toBeTruthy();
      expect(findPhoto(toolsHold, 'logo.png')).toBeUndefined();
      expect(findPhoto(toolsHold, titleTex)).toBeUndefined();

      // Phase 1 -> Phase 2 boundary: wash opacity stays continuous, tool icons & text already gone
      const beforeBoundary = send('frame', { time: 100 + TOOLS_DURATION_MS - 20 });
      const atBoundary = send('frame', { time: 100 + TOOLS_DURATION_MS });
      expect(findText(beforeBoundary, 'OpenAI')).toBeUndefined();
      expect(findPhoto(beforeBoundary, openaiTex)).toBeUndefined();
      expect(findPhoto(beforeBoundary, 'tool-gemini.png')).toBeUndefined();
      expect(findPhoto(beforeBoundary, 'tool-antigravity.png')).toBeUndefined();
      expect(findText(atBoundary, '制作工具')).toBeUndefined();
      expect(findPhoto(atBoundary, openaiTex)).toBeUndefined();
      expect(findPhoto(atBoundary, 'tool-gemini.png')).toBeUndefined();
      expect(findPhoto(atBoundary, 'tool-antigravity.png')).toBeUndefined();
      expect(Number(findPhoto(beforeBoundary, washTex)![6])).toBeCloseTo(
        Number(findPhoto(atBoundary, washTex)![6]),
        3
      );

      // Phase 2 hold (logoElapsed = 860ms): logo, single calligraphy title, and "齐鲁" seal all present; no tool icons
      const hold = send('frame', { time: 100 + TOOLS_DURATION_MS + 860 });
      expect(hold.redraw).toBe(16);
      expect(hold.save).toBeUndefined();
      expect(findPhoto(hold, 'logo.png')).toBeTruthy();
      expect(findPhoto(hold, openaiTex)).toBeUndefined();
      expect(findPhoto(hold, 'tool-gemini.png')).toBeUndefined();
      expect(findPhoto(hold, 'tool-antigravity.png')).toBeUndefined();
      expect(findText(hold, 'OpenAI')).toBeUndefined();
      expect(findText(hold, 'Gemini')).toBeUndefined();
      expect(findText(hold, 'Antigravity')).toBeUndefined();
      expect(countPhoto(hold, titleTex)).toBe(1);
      const heroTitle = findPhoto(hold, titleTex)!;
      expect(Math.abs((heroTitle[1] + heroTitle[3] / 2) * hold.scale - 610)).toBeLessThan(8);
      expect(hold.ops.some((op) => op[0] === 2 && op[5] === '齐')).toBe(true);
      expect(hold.ops.some((op) => op[0] === 2 && op[5] === '鲁')).toBe(true);

      // Phase 2 glide (logoElapsed = 1280ms): spade & seal already gone, title gliding, menu not overlapping yet
      const glide = send('frame', { time: 100 + TOOLS_DURATION_MS + 1280 });
      expect(glide.redraw).toBe(16);
      expect(findPhoto(glide, 'logo.png')).toBeUndefined();
      expect(glide.ops.some((op) => op[0] === 2 && op[5] === '齐')).toBe(false);
      expect(countPhoto(glide, titleTex)).toBe(1);
      const glideTitle = findPhoto(glide, titleTex)!;
      expect(glideTitle[1]).toBeLessThan(heroTitle[1]);
      expect(glideTitle[1]).toBeGreaterThan(targetTitle[1]);
      expect(findPhoto(glide, 'quick.png')).toBeUndefined();

      // Phase 2 menu fade-in (logoElapsed = 1520ms): title already at final y, menu fading in cleanly
      const fadeIn = send('frame', { time: 100 + TOOLS_DURATION_MS + 1520 });
      expect(fadeIn.redraw).toBe(16);
      expect(countPhoto(fadeIn, titleTex)).toBe(1);
      const settledTitle = findPhoto(fadeIn, titleTex)!;
      expect(settledTitle[1]).toBeCloseTo(targetTitle[1], 1);
      expect(settledTitle[2]).toBeCloseTo(targetTitle[2], 1);
      expect(findPhoto(fadeIn, 'quick.png')).toBeTruthy();

      // End (>= INTRO_DURATION_MS): cleanly hands off to normal lobby & restores original redraw cadence
      const end = send('frame', { time: 100 + INTRO_DURATION_MS + 20 });
      expect(findPhoto(end, 'logo.png')).toBeUndefined();
      expect(findText(end, '制作工具')).toBeUndefined();
      expect(countPhoto(end, titleTex)).toBe(1);
      const endTitle = findPhoto(end, titleTex)!;
      expect(endTitle[1]).toBeCloseTo(targetTitle[1], 1);
      expect(endTitle[2]).toBeCloseTo(targetTitle[2], 1);
      expect(end.redraw).toBeGreaterThan(16);

      // No replay on duplicate intro or suspend/wake
      const again = send('intro', { time: 100 + INTRO_DURATION_MS + 100 });
      expect(findPhoto(again, 'logo.png')).toBeUndefined();
      expect(findText(again, '制作工具')).toBeUndefined();
      expect(again.redraw).toBeGreaterThan(16);
      send('suspend', { time: 100 + INTRO_DURATION_MS + 200 });
      const woke = send('wake', { time: 100 + INTRO_DURATION_MS + 400 });
      expect(findPhoto(woke, 'logo.png')).toBeUndefined();
    });
  }

  it('Logo 滑移全程黑桃与朱印 1280ms 前消失，标题 1440ms 前归位，绝不压过快速开局或齐鲁守擂', () => {
    const lobby = send('load', { raw: makeSave(), time: 100 });
    const targetTitle = findPhoto(lobby, 'day.png')!;
    const targetQuick = findPhoto(lobby, 'quick.png')!;
    const targetArena = findPhoto(lobby, 'home-mode-arena-day.png')!;
    expect(targetTitle).toBeTruthy();
    expect(targetQuick).toBeTruthy();
    expect(targetArena).toBeTruthy();

    const lobbyQiCount = lobby.ops.filter((op) => op[0] === 2 && op[5] === '齐').length;
    send('intro', { time: 100 });

    for (let logoMs = 1100; logoMs <= LOGO_DURATION_MS; logoMs += 20) {
      const f = send('frame', { time: 100 + TOOLS_DURATION_MS + logoMs });
      const title = findPhoto(f, 'day.png');
      const logo = findPhoto(f, 'logo.png');
      const quick = findPhoto(f, 'quick.png');
      const arena = findPhoto(f, 'home-mode-arena-day.png');
      const qiCount = f.ops.filter((op) => op[0] === 2 && op[5] === '齐').length;

      if (logoMs >= 1280) {
        expect(logo, `logo.png should be gone at logoMs=${logoMs}`).toBeUndefined();
        expect(qiCount, `intro seal should be gone at logoMs=${logoMs}`).toBe(
          logoMs <= 1440 ? 0 : lobbyQiCount
        );
      }
      if (logoMs >= 1440 && logoMs < LOGO_DURATION_MS) {
        expect(title, `title missing at logoMs=${logoMs}`).toBeTruthy();
        expect(Math.abs(title![2] - targetTitle[2]), `title y not settled at logoMs=${logoMs}`).toBeLessThan(0.5);
      }
      if (title && quick) {
        expect(boxesOverlap(title, quick), `title overlaps quick.png at logoMs=${logoMs}`).toBe(false);
      }
      if (title && arena) {
        expect(boxesOverlap(title, arena), `title overlaps 齐鲁守擂 at logoMs=${logoMs}`).toBe(false);
      }
      if (title && logo) {
        expect(boxesOverlap(title, logo), `title overlaps logo.png at logoMs=${logoMs}`).toBe(false);
      }
    }
  });

  it('两阶段内常用按键（Enter、Esc、Space peekDown/peekUp）均可一键跳过整段且无穿透与写档', async () => {
    for (const skipOffset of [450, TOOLS_DURATION_MS + 450]) {
      for (const key of ['key:enter', 'key:escape', 'peekDown'] as const) {
        vi.stubGlobal('__QILU_PREVIEW_ICONS__', true);
  vi.resetModules();
        ({ dispatch: dispatchFn } = await import('../menus.js'));

        send('load', { raw: makeSave(), time: 100 });
        send('intro', { time: 100 });
        const running = send('frame', { time: 100 + skipOffset - 50 });
        expect(findPhoto(running, 'quick.png'), `${key}@${skipOffset}`).toBeUndefined();

        const skipped = send(key, { time: 100 + skipOffset });
        expect(findText(skipped, '制作工具'), `${key}@${skipOffset}`).toBeUndefined();
        expect(findPhoto(skipped, 'logo.png'), `${key}@${skipOffset}`).toBeUndefined();
        expect(findPhoto(skipped, 'quick.png'), `${key}@${skipOffset}`).toBeTruthy();
        expect(skipped.save, `${key}@${skipOffset}`).toBeUndefined();
        expect(skipped.requestExit, `${key}@${skipOffset}`).toBeUndefined();
        expect(skipped.ops.some((op) => op[0] === 2 && op[5] === '退出游戏？'), `${key}@${skipOffset}`).toBe(false);

        if (key === 'peekDown') {
          const up = send('peekUp', { time: 100 + skipOffset + 40 });
          expect(findPhoto(up, 'quick.png')).toBeTruthy();
          expect(up.save).toBeUndefined();
        }
      }
    }
  });

  it('片头期间 resize 自适应比例且不遮挡 display 设置，suspend/wake 正确暂停与衔接', () => {
    const lobby = send('load', { raw: makeSave(), w: 1220, h: 740, time: 100 });
    send('intro', { w: 1220, h: 740, time: 100 });
    const fLogoLarge = send('frame', { w: 1220, h: 740, time: 100 + TOOLS_DURATION_MS + 600 });
    const logoLarge = findPhoto(fLogoLarge, 'logo.png')!;
    expect(logoLarge).toBeTruthy();

    const resized = send('resize', { w: 900, h: 540, time: 100 + TOOLS_DURATION_MS + 700 });
    expect(resized.display).toBeTruthy();
    expect(resized.redraw).toBe(16);
    const logoSmall = findPhoto(resized, 'logo.png')!;
    expect(logoSmall).toBeTruthy();
    expect(logoSmall[3] * resized.scale).toBeLessThan(logoLarge[3] * fLogoLarge.scale);
    expect(Math.abs((logoSmall[1] + logoSmall[3] / 2) * resized.scale - 450)).toBeLessThan(8);

    // Suspend pauses intro clock and stops forcing 16ms redraw
    const paused = send('suspend', { w: 900, h: 540, time: 100 + TOOLS_DURATION_MS + 800 });
    expect(findPhoto(paused, 'logo.png')).toBeTruthy();
    expect(paused.redraw).toBe(0);

    // Wake 2000ms later resumes cleanly instead of jumping past end
    const resumed = send('wake', { w: 900, h: 540, time: 100 + TOOLS_DURATION_MS + 2800 });
    expect(findPhoto(resumed, 'logo.png')).toBeTruthy();
    expect(resumed.redraw).toBe(16);

    // Finishes cleanly after remaining duration elapses
    const remaining = LOGO_DURATION_MS - 800;
    const finished = send('frame', { w: 900, h: 540, time: 100 + TOOLS_DURATION_MS + 2800 + remaining + 20 });
    expect(findPhoto(finished, 'logo.png')).toBeUndefined();
    expect(findPhoto(finished, 'quick.png')).toBeTruthy();
    expect(finished.redraw).toBe(lobby.redraw);
  });

  it('关闭动效（motion: false）与存档异常时直接跳过，不遮挡弹窗', async () => {
    send('load', { raw: makeSave({ motion: false }), time: 100 });
    const f1 = send('intro', { time: 100 });
    expect(findText(f1, '制作工具')).toBeUndefined();
    expect(findPhoto(f1, 'logo.png')).toBeUndefined();
    expect(findPhoto(f1, 'quick.png')).toBeTruthy();
    expect(f1.redraw).toBe(0);

    vi.stubGlobal('__QILU_PREVIEW_ICONS__', true);
  vi.resetModules();
    ({ dispatch: dispatchFn } = await import('../menus.js'));
    const damaged = send('load', { raw: '{broken json', time: 200 });
    expect(damaged.damaged).toBe(true);
    const f2 = send('intro', { time: 200 });
    expect(findText(f2, '制作工具')).toBeUndefined();
    expect(findPhoto(f2, 'logo.png')).toBeUndefined();
    expect(f2.ops.some((op) => op[0] === 2 && String(op[5]).includes('存档'))).toBe(true);
  });

  it('点击跳过（含拖动与抬起）不穿透到开局/续局且不写档，下一次正常点击立即生效（可独立运行）', () => {
    const lobby = send('load', { raw: fixtureSave(false, 0), time: 100 });
    const [bx, by] = photoCenter(lobby, 'resume.png');

    // Fresh load for clean intro start
    send('load', { raw: fixtureSave(false, 0), time: 200 });
    const start = send('intro', { time: 200 });
    expect(findText(start, '制作工具')).toBeTruthy();

    // Click-drag-release directly over the primary resume button during Phase 1
    const d = send('down', { x: bx, y: by, time: 600 });
    expect(findText(d, '制作工具')).toBeUndefined();
    expect(findPhoto(d, 'logo.png')).toBeUndefined();
    expect(findPhoto(d, 'resume.png')).toBeTruthy();
    expect(d.save).toBeUndefined();
    expect(d.requestExit).toBeUndefined();

    const drag = send('drag', { x: bx + 2, y: by, time: 620 });
    expect(findPhoto(drag, 'resume.png')).toBeTruthy();
    expect(drag.save).toBeUndefined();

    const u = send('up', { x: bx, y: by, time: 640 });
    expect(findPhoto(u, 'resume.png')).toBeTruthy();
    expect(u.save).toBeUndefined();
    expect(u.requestExit).toBeUndefined();

    // Next normal click on the same button enters the match immediately
    send('down', { x: bx, y: by, time: 720 });
    const launched = send('up', { x: bx, y: by, time: 760 });
    expect(findPhoto(launched, 'resume.png')).toBeUndefined();
  });
});
