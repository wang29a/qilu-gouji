import { expect, it } from 'vitest';
import type { PlayerTableView, SeatIndex } from '@gouji/shared';
import { portraitAt, portraitGesture, windArrival } from '../src/portrait.js';
import { passVolume, reaction, voiceGap } from '../src/speech.js';
import { turnAccent, turnAccents } from '../src/impact.js';
import { tableCues } from '../src/tableCues.js';

function view(): PlayerTableView {
  return {
    phase: 'PLAYING', viewerSeat: 5,
    seats: ([0,1,2,3,4,5] as const).map(seat => ({
      seat, nickname: ['唐赛儿','李清照','秦琼','吕雉','王羲之','鲁班'][seat]!,
      isBot: true, finishRank: null,
    })),
    currentTrick: { lastPlay: { seat: 2 } },
    turnSubState: { kind: 'NORMAL_CLOCKWISE', actor: 4 },
  } as PlayerTableView;
}

it('角色在落牌时向桌心轻探，收势后完全还原。多人同触发只突出头科', () => {
  const v = view();
  const g = portraitGesture(v, [{ seat: 0, kind: 'point' }, { seat: 3, kind: 'head' }], [], 0.29)!;
  expect(g.offset).toBe(4);
  expect(portraitAt(g, 0, 88)).toBeUndefined();
  expect(portraitAt(g, 0.29, 88)!.dx).toBeLessThan(-3);
  expect(portraitAt(g, 1, 88)).toBeUndefined();
  const top = portraitGesture(v, [], [{kind: 'duel', from: 2, to: 5}], 0.29)!;
  expect(portraitAt(top, 0.29, 88)).toMatchObject({ dx: 0 });
  expect(portraitAt(top, 0.29, 88)!.dy).toBeGreaterThan(0);
  expect(portraitGesture(v, [], [], 0)).toBeUndefined();
  v.seats[2].isBot = false;
  expect(portraitGesture(v, [], [{kind: 'parry', count: 2}], 0.29)).toBeUndefined();
  v.watchSpeed = 2;
  expect(portraitGesture(v, [{ seat: 3, kind: 'head' }], [], 0)).toBeUndefined();
});

it('接风落到本人时才应声，倍率只调整起音，关闭动画无需等待', () => {
  const g = portraitGesture(view(), [{seat:1,kind:'wind'}], [], 0)!;
  expect(g.delay + g.peak).toBeCloseTo(windArrival);
  expect(voiceGap('1-wind', false, true, true, 2)).toBeCloseTo(windArrival / 2);
  expect(voiceGap('1-wind', false, true, false, 1)).toBe(0.05);
  expect(turnAccent([{type:'BURN_BROKEN', burner:1, bySeat:4}], 0.2, false)).toMatchObject({clip:'parry'});
});

it('过牌音量随连续过牌递减，新出牌后恢复，跳过已走科的座位', () => {
  const v = view();
  const volume = (actor: SeatIndex) => {
    v.turnSubState.actor = actor;
    return passVolume(v);
  };
  expect([volume(4), volume(5), volume(0)]).toEqual([0.59, 0.46, 0.38]);
  v.seats[3].finishRank = 1;
  expect(volume(5)).toBe(0.59);
  v.currentTrick.lastPlay!.seat = 4;
  expect(volume(0)).toBe(0.59);
});

it('人物牌风差异明显，对头接战、联邦护住与队友接风具备指向性回应', () => {
  const base = view();
  // 六位角色各自拥有不同的起峰、时长与幅度特征，且沉静明显克制于豪迈/爽快
  const samples = ([0, 1, 2, 3, 4] as const).map(seat => {
    const g = portraitGesture(base, [{ seat, kind: 'point' }], [], 0.3)!;
    return { seat, g, peakPose: portraitAt(g, g.delay + g.peak, 88)! };
  });
  const tang = samples[0]!; // 爽快
  const li = samples[1]!;   // 沉静
  const qin = samples[2]!;  // 豪迈
  const lv = samples[3]!;   // 果断
  const wang = samples[4]!; // 洒脱
  expect(li.g.peak).toBeGreaterThan(lv.g.peak * 2);
  expect(li.g.duration).toBeGreaterThan(lv.g.duration * 1.5);
  expect(qin.g.reach).toBeGreaterThan(li.g.reach * 1.6);
  expect(Math.hypot(tang.peakPose.dx, tang.peakPose.dy)).toBeGreaterThan(Math.hypot(li.peakPose.dx, li.peakPose.dy) * 1.5);
  expect(tang.g.peak).toBeLessThan(wang.g.peak);

  // 对头接战：非招牌人物也能产生指向对头的回应，招牌人物幅度更大
  const v1 = view();
  v1.currentTrick.lastPlay = { seat: 1 } as any;
  const liDuel = portraitGesture(v1, [], [{ kind: 'duel', from: 1, to: 4 }], 0.28)!;
  expect(liDuel.kind).toBe('duel');
  expect(liDuel.targetOffset).toBe((4 - 5 + 6) % 6);
  const v2 = view();
  v2.currentTrick.lastPlay = { seat: 2 } as any;
  const qinDuel = portraitGesture(v2, [], [{ kind: 'duel', from: 2, to: 5 }], 0.28)!;
  expect(qinDuel.reach).toBeGreaterThan(liDuel.reach);

  // 联邦护住：敌方出牌后我方压回并护住刚过牌的队友，触发 cover 指向回应
  const before = {
    matchId: 'm1', viewerSeat: 5, phase: 'PLAYING',
    seats: ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
      seat, team: seat % 2, nickname: ['唐赛儿','李清照','秦琼','吕雉','王羲之','鲁班'][seat]!,
      isBot: true, finishRank: null, handCount: 10, lastActionLabel: seat === 0 ? '过' : '',
    })),
    currentTrick: { lastPlay: { seat: 1, cards: [{ id: 10 }], isBurn: false } },
    turnSubState: { kind: 'NORMAL_CLOCKWISE', actor: 2 },
  } as unknown as PlayerTableView;
  const after = {
    ...before,
    currentTrick: { lastPlay: { seat: 2, cards: [{ id: 20 }], isBurn: false } },
    turnSubState: { kind: 'NORMAL_CLOCKWISE', actor: 3 },
  } as unknown as PlayerTableView;
  const cues = tableCues(before, after, []);
  expect(cues).toContainEqual({ kind: 'cover', seat: 2, ally: 0 });
  const coverGesture = portraitGesture(after, [], cues, 0.25)!;
  expect(coverGesture.kind).toBe('cover');
  expect(coverGesture.targetOffset).toBe((0 - 5 + 6) % 6);

  // 队友接风：风到本人时带指向性迎风
  const wind = portraitGesture(base, [{ seat: 1, kind: 'wind' }], [{ kind: 'wind', from: 3, to: 1 }], 0)!;
  expect(wind.kind).toBe('wind');
  expect(wind.targetOffset).toBe((3 - 5 + 6) % 6);
  expect(wind.delay + wind.peak).toBeCloseTo(windArrival);

  // 解烧可触发反击台词，五种特殊事件音效层次互不混淆
  expect(reaction(base, [{ type: 'BURN_BROKEN', burner: 1, bySeat: 4 }], 9, false)).toMatchObject({ key: '4-counter' });
  const sig = (ev: Parameters<typeof turnAccents>[0]) => turnAccents(ev, 0.24, false).map(a => a.clip);
  expect(sig([{ type: 'POINT_OPENED', seat: 1, viaBurn: false }])).toEqual(['imprint', 'duel']);
  expect(sig([{ type: 'BURN_STARTED', burner: 1, target: 2 }])).toEqual(['burn', 'duel']);
  expect(sig([{ type: 'BURN_STARTED', burner: 1, target: 2, counter: true }])).toEqual(['burn', 'parry']);
  expect(sig([{ type: 'MEN_EXECUTED', bySeat: 1, victim: 2 }])).toEqual(['imprint', 'stack']);
  expect(sig([{ type: 'PLAYER_FINISHED_RANK', seat: 1, rank: 1 }])).toEqual(['finish', 'imprint']);
});
