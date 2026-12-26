import type { Card, Rank } from '@gouji/shared';
import { describe, expect, it } from 'vitest';
import {
  computeExposedHandBoxes,
  computeSlideSelection,
  DragSlideController,
  hitTestHandCard,
  intersectSegmentCards,
  smartTapSelection,
  type HandCardBox,
} from '../src/experimental/handInteraction.js';

const mkCard = (id: number, rank: Rank): Card => ({ id, rank, suit: rank === 'BJ' || rank === 'SJ' ? null : 'S' });

function makeSixDeckTwoRows(): HandCardBox[] {
  const boxes: HandCardBox[] = [];
  let order = 0;
  // Row 0: 15 overlapping cards (cardW=56, step=22)
  for (let i = 0; i < 15; i++) {
    boxes.push({
      id: 100 + i,
      rank: 'K',
      row: 0,
      order: order++,
      x: 12 + i * 22,
      y: 520,
      width: 56,
      height: 80,
      locked: false,
    });
  }
  // Row 1: 15 overlapping cards below Row 0 (overlapping bottom half of Row 0)
  for (let i = 0; i < 15; i++) {
    boxes.push({
      id: 200 + i,
      rank: 'Q',
      row: 1,
      order: order++,
      x: 12 + i * 22,
      y: 562,
      width: 56,
      height: 80,
      locked: false,
    });
  }
  return boxes;
}

describe('experimental hand interaction', () => {
  it('hitTestHandCard picks the topmost overlapping card in reverse paint order', () => {
    const boxes: HandCardBox[] = [
      { id: 1, rank: 'Q', row: 0, order: 0, x: 100, y: 500, width: 70, height: 100, locked: false },
      { id: 2, rank: 'Q', row: 0, order: 1, x: 128, y: 500, width: 70, height: 100, locked: false },
      { id: 3, rank: 'Q', row: 0, order: 2, x: 156, y: 500, width: 70, height: 100, locked: false },
    ];
    expect(hitTestHandCard(boxes, 110, 540)?.id).toBe(1);
    expect(hitTestHandCard(boxes, 140, 540)?.id).toBe(2);
    expect(hitTestHandCard(boxes, 165, 540)?.id).toBe(3);
    expect(hitTestHandCard(boxes, 50, 540)).toBeNull();
  });

  it('computeExposedHandBoxes produces guaranteed unoccluded tap points for every overlapping card', () => {
    const exposed = computeExposedHandBoxes(makeSixDeckTwoRows());
    expect(exposed).toHaveLength(30);
    for (const box of exposed) {
      const hit = hitTestHandCard(exposed, box.visibleX, box.visibleY);
      expect(hit?.id).toBe(box.id);
      if (box.colInRow < 14) {
        expect(box.exposedW).toBe(22);
      } else {
        expect(box.exposedW).toBe(56);
      }
      if (box.row === 0) {
        expect(box.exposedH).toBe(42);
      }
    }
  });

  it('intersectSegmentCards captures all 12 overlapping cards in a single fast segment', () => {
    const exposed = computeExposedHandBoxes(makeSixDeckTwoRows());
    const row0 = exposed.filter(b => b.row === 0);
    const hits = intersectSegmentCards(exposed, row0[0]!.visibleX, row0[0]!.visibleY, row0[11]!.visibleX, row0[11]!.visibleY);
    expect(hits.map(h => h.id)).toEqual(row0.slice(0, 12).map(b => b.id));
  });

  it('DragSlideController selects identical 12 cards for 12/5/3/1 move events and supports bidirectional scrub-back', () => {
    const exposed = computeExposedHandBoxes(makeSixDeckTwoRows());
    const row0 = exposed.filter(b => b.row === 0);
    const row1 = exposed.filter(b => b.row === 1);
    const expected12 = row0.slice(0, 12).map(b => b.id);

    for (const steps of [12, 5, 3, 1]) {
      const ctrl = new DragSlideController();
      const start = row0[0]!;
      const end = row0[11]!;
      ctrl.start(start, start.visibleX, start.visibleY);
      let swept: number[] = [];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        swept = ctrl.move(
          exposed,
          start.visibleX + (end.visibleX - start.visibleX) * t,
          start.visibleY + (end.visibleY - start.visibleY) * t
        );
      }
      expect(swept).toEqual(expected12);
    }

    // Overshoot to card 14 and scrub back to card 11 -> cards 12..14 immediately un-swept
    const scrub = new DragSlideController();
    scrub.start(row0[0]!, row0[0]!.visibleX, row0[0]!.visibleY);
    expect(scrub.move(exposed, row0[14]!.visibleX, row0[14]!.visibleY)).toEqual(row0.slice(0, 15).map(b => b.id));
    expect(scrub.move(exposed, row0[11]!.visibleX, row0[11]!.visibleY)).toEqual(expected12);

    // Dip into row 1 and return to row 0 -> row 1 cleanly popped
    const dipped = scrub.move(exposed, row1[5]!.visibleX, row1[5]!.visibleY);
    expect(dipped.some(id => id >= 200)).toBe(true);
    const returned = scrub.move(exposed, row0[9]!.visibleX, row0[9]!.visibleY);
    expect(returned).toEqual(row0.slice(0, 10).map(b => b.id));
  });

  it('lifted card top corner hits the lifted card itself (never upper row, neighbor, or null)', () => {
    const raw = makeSixDeckTwoRows().map(b => {
      if (b.id === 103 || b.id === 203) {
        return { ...b, baseY: b.y, y: b.y - 10, lift: 10 };
      }
      return { ...b, baseY: b.y, lift: 0 };
    });
    const exposed = computeExposedHandBoxes(raw);
    const liftedRow0 = exposed.find(b => b.id === 103)!;
    const liftedRow1 = exposed.find(b => b.id === 203)!;

    expect(liftedRow0.topTapY).toBeLessThan(liftedRow0.baseY);
    expect(liftedRow1.topTapY).toBeLessThan(liftedRow1.baseY);
    expect(hitTestHandCard(exposed, liftedRow0.topTapX, liftedRow0.topTapY)?.id).toBe(103);
    expect(hitTestHandCard(exposed, liftedRow1.topTapX, liftedRow1.topTapY)?.id).toBe(203);

    // Below lifted Row 1 card's lifted top strip, Row 1's right neighbor still wins on its own face
    const rightNeighbor = exposed.find(b => b.id === 204)!;
    expect(hitTestHandCard(exposed, rightNeighbor.visibleX, rightNeighbor.visibleY)?.id).toBe(204);
  });

  it('DragSlideController horizontal swipe in row 0 ignores grazing a lifted tip from row 1 until py crosses baseY', () => {
    const raw = makeSixDeckTwoRows().map(b =>
      b.id === 205 ? { ...b, baseY: b.y, y: b.y - 14, lift: 14 } : { ...b, baseY: b.y, lift: 0 }
    );
    const exposed = computeExposedHandBoxes(raw);
    const row0 = exposed.filter(b => b.row === 0);
    const liftedRow1 = exposed.find(b => b.id === 205)!;

    const ctrl = new DragSlideController();
    ctrl.start(row0[0]!, row0[0]!.visibleX, row0[0]!.visibleY);
    // Swipe horizontally across row 0 at y = liftedRow1.y + 3 (grazing lifted tip, still above liftedRow1.baseY)
    const grazeY = liftedRow1.y + 3;
    expect(grazeY).toBeLessThan(liftedRow1.baseY);
    const horizontal = ctrl.move(exposed, row0[8]!.visibleX, grazeY);
    expect(horizontal.every(id => id < 200)).toBe(true);
    expect(horizontal).toEqual(row0.slice(0, 9).map(b => b.id));

    // Descending genuinely past liftedRow1.baseY transitions cleanly into row 1
    const crossed = ctrl.move(exposed, liftedRow1.visibleX, liftedRow1.baseY + 8);
    expect(crossed).toContain(205);
  });

  it('hitTestHandCard gives lifted cards 1.5px upward subpixel tolerance without affecting unlifted cards', () => {
    const raw = makeSixDeckTwoRows().map(b =>
      b.id === 203 ? { ...b, baseY: b.y, y: b.y - 7, lift: 7 } : { ...b, baseY: b.y, lift: 0 }
    );
    const exposed = computeExposedHandBoxes(raw);
    const lifted = exposed.find(b => b.id === 203)!;
    const unlifted = exposed.find(b => b.id === 207)!;

    // Tapping 0.4px above the lifted top edge still hits the lifted card (prevents 0.31px subpixel miss)
    expect(hitTestHandCard(exposed, lifted.topTapX, lifted.y - 0.4)?.id).toBe(203);
    // Tapping 0.4px above an unlifted Row 1 card (not under lifted 203) does NOT steal pixels from Row 0
    expect(hitTestHandCard(exposed, unlifted.visibleX, unlifted.y - 0.4)?.row).toBe(0);
  });

  it('smartTapSelection auto-selects legal follow count, supports forfeit 4s, and fine-tunes individually', () => {
    const queens = [mkCard(10, 'Q'), mkCard(11, 'Q'), mkCard(12, 'Q'), mkCard(13, 'Q')];
    const fours = [mkCard(20, '4'), mkCard(21, '4')];
    const hand = [...queens, ...fours];
    const responses = new Map<Rank, readonly Card[]>([['Q', queens.slice(0, 3)]]);

    // First tap on Q[0] selects 3 Queens automatically
    const first = smartTapSelection({
      hand,
      columnCards: queens,
      clicked: queens[0]!,
      selectedIds: [],
      mayForfeit: false,
      opening: false,
      locked: false,
      responses,
    });
    expect(first).toEqual([10, 11, 12]);

    // Subsequent tap on Q[0] fine-tunes by deselecting just Q[0]
    const tuned = smartTapSelection({
      hand,
      columnCards: queens,
      clicked: queens[0]!,
      selectedIds: first,
      mayForfeit: false,
      opening: false,
      locked: false,
      responses,
    });
    expect(tuned).toEqual([11, 12]);

    // Early-4 forfeit selects all 4s together, and tapping Q exits forfeit mode
    const forfeitSel = smartTapSelection({
      hand,
      columnCards: fours,
      clicked: fours[0]!,
      selectedIds: [],
      mayForfeit: true,
      opening: false,
      locked: false,
      responses: new Map(),
    });
    expect(forfeitSel).toEqual([20, 21]);
    const exitForfeit = smartTapSelection({
      hand,
      columnCards: queens,
      clicked: queens[2]!,
      selectedIds: forfeitSel,
      mayForfeit: true,
      opening: false,
      locked: false,
      responses: new Map(),
    });
    expect(exitForfeit).toEqual([12]);
  });

  it('computeSlideSelection paints add/remove uniformly while skipping locked cards', () => {
    const locked = new Set([3]);
    const added = computeSlideSelection({
      baseSelectedIds: [1],
      sweptIds: [2, 3, 4, 5],
      lockedIds: locked,
      adding: true,
      opening: false,
    });
    expect(added).toEqual([1, 2, 4, 5]);

    const removed = computeSlideSelection({
      baseSelectedIds: [1, 2, 4, 5],
      sweptIds: [2, 3, 4],
      lockedIds: locked,
      adding: false,
      opening: false,
    });
    expect(removed).toEqual([1, 5]);
  });
});
