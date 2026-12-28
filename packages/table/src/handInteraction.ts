import type { Card, Rank } from '@gouji/shared';

export interface HandCardBox {
  id: number;
  rank: Rank;
  row: number;
  order: number;
  /** Live rendered left edge on screen (curX - cardW * 0.5) */
  x: number;
  /** Live rendered top edge on screen (curY - curLift - cardH * 0.5) */
  y: number;
  /** Unlifted baseline top edge of this card's row (defaults to y) */
  baseY?: number;
  /** Current live lift distance in CSS pixels (defaults to 0) */
  lift?: number;
  width: number;
  height: number;
  locked: boolean;
}

export interface ExposedCardBox extends HandCardBox {
  baseY: number;
  lift: number;
  colInRow: number;
  exposedX: number;
  exposedY: number;
  exposedW: number;
  exposedH: number;
  /** Guaranteed-visible tap point in the card's left rank column */
  visibleX: number;
  visibleY: number;
  /** Guaranteed-visible tap point near the card's live top-left corner (ideal for lifted-card cancel) */
  topTapX: number;
  topTapY: number;
}

/**
 * Computes each card's actually unoccluded corner region & guaranteed-visible tap points
 * from live rendered coordinates `(x, y)` (already incorporating `curLift`), accounting for
 * both right-hand neighbors and any overlapping lower-row cards in paint order.
 */
export function computeExposedHandBoxes(boxes: readonly HandCardBox[]): ExposedCardBox[] {
  const byRow = new Map<number, HandCardBox[]>();
  for (const box of boxes) {
    const list = byRow.get(box.row);
    if (list) list.push(box);
    else byRow.set(box.row, [box]);
  }
  const rowKeys = [...byRow.keys()].sort((a, b) => a - b);
  for (const rk of rowKeys) {
    byRow.get(rk)!.sort((a, b) => a.x - b.x || a.order - b.order);
  }

  const ordered = [...boxes].sort((a, b) => a.order - b.order);
  const out: ExposedCardBox[] = [];

  for (let ri = 0; ri < rowKeys.length; ri++) {
    const rk = rowKeys[ri]!;
    const list = byRow.get(rk)!;

    for (let ci = 0; ci < list.length; ci++) {
      const box = list[ci]!;
      const next = list[ci + 1];
      const exposedW = next ? Math.max(4, Math.min(box.width, next.x - box.x)) : box.width;

      // Find the highest (smallest y) later-order card that horizontally overlaps this card's exposed left strip
      let minOccluderY = box.y + box.height;
      const stripL = box.x + 1.5;
      const stripR = box.x + Math.max(3, exposedW - 1.5);
      for (const later of ordered) {
        if (later.order <= box.order || later.row === box.row) continue;
        if (later.x + later.width > stripL && later.x < stripR) {
          if (later.y < minOccluderY) minOccluderY = later.y;
        }
      }

      const exposedH = Math.max(8, Math.min(box.height, minOccluderY - box.y));
      const visibleX = box.x + Math.min(exposedW * 0.5, 13);
      const visibleY = box.y + Math.min(exposedH * 0.44, 20);
      const topTapX = visibleX;
      const topTapY = box.y + Math.min(6.5, Math.max(4, exposedH * 0.28));

      out.push({
        ...box,
        baseY: box.baseY ?? box.y,
        lift: box.lift ?? 0,
        colInRow: ci,
        exposedX: box.x,
        exposedY: box.y,
        exposedW,
        exposedH,
        visibleX,
        visibleY,
        topTapX,
        topTapY,
      });
    }
  }
  out.sort((a, b) => a.order - b.order);
  return out;
}

/**
 * Reverse-order hit test so overlapping cards (rendered left-to-right, top-to-bottom)
 * always pick the visually topmost card under the pointer, including lifted top strips.
 */
export function hitTestHandCard<T extends HandCardBox>(boxes: readonly T[], px: number, py: number): T | null {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i]!;
    const topTol = (b.lift ?? 0) >= 2 ? 1.5 : 0;
    if (px >= b.x && px <= b.x + b.width && py >= b.y - topTol && py <= b.y + b.height) {
      return b;
    }
  }
  return null;
}

/**
 * Projects a horizontal pointer position onto the nearest card in `row` as long as `py`
 * remains within a forgiving vertical band around that row (prevents lift-induced dropouts).
 */
export function projectColInRow(
  boxes: readonly ExposedCardBox[],
  row: number,
  px: number,
  py: number
): ExposedCardBox | null {
  const rowBoxes = boxes.filter(b => b.row === row);
  if (!rowBoxes.length) return null;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of rowBoxes) {
    const top = Math.min(b.exposedY, b.baseY);
    const bottom = Math.max(b.exposedY + b.exposedH, b.baseY + b.exposedH);
    if (top < minY) minY = top;
    if (bottom > maxY) maxY = bottom;
  }
  if (py < minY - 28 || py > maxY + 18) return null;

  for (const b of rowBoxes) {
    if (px >= b.exposedX && px <= b.exposedX + b.exposedW) return b;
  }
  if (px < rowBoxes[0]!.exposedX) return rowBoxes[0]!;
  return rowBoxes[rowBoxes.length - 1]!;
}

/**
 * Continuous segment raycast (3px step) along `(x0, y0) -> (x1, y1)` so even a single
 * fast pointermove jumping across 12 cards captures every intermediate card in order.
 */
export function intersectSegmentCards(
  boxes: readonly ExposedCardBox[],
  x0: number,
  y0: number,
  x1: number,
  y1: number
): ExposedCardBox[] {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / 3));
  const hitList: ExposedCardBox[] = [];
  let lastId = -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    const hit = hitTestHandCard(boxes, x, y);
    if (hit && hit.id !== lastId) {
      hitList.push(hit);
      lastId = hit.id;
    }
  }
  return hitList;
}

/**
 * Bidirectional drag-slide state machine:
 * - Captures every card along fast sparse-event swipes via continuous segment raycasting;
 * - Maintains per-row `[startCol .. endCol]` spans so sliding backward immediately un-sweeps
 *   overshot cards ("顺手撤回") and returning to an earlier row pops abandoned rows cleanly;
 * - Guards horizontal swipes in `activeRow` from being hijacked by a lifted card sticking up
 *   from `activeRow + 1` until the pointer genuinely descends past `hit.baseY`.
 */
export class DragSlideController {
  private anchor: ExposedCardBox | null = null;
  private rowStack: number[] = [];
  private rowSpans = new Map<number, { startCol: number; endCol: number }>();
  private lastX = 0;
  private lastY = 0;

  start(anchor: ExposedCardBox, px: number, py: number) {
    this.anchor = anchor;
    this.rowStack = [anchor.row];
    this.rowSpans.clear();
    this.rowSpans.set(anchor.row, { startCol: anchor.colInRow, endCol: anchor.colInRow });
    this.lastX = px;
    this.lastY = py;
  }

  move(boxes: readonly ExposedCardBox[], px: number, py: number): number[] {
    if (!this.anchor) return [];
    const hits = intersectSegmentCards(boxes, this.lastX, this.lastY, px, py);
    this.lastX = px;
    this.lastY = py;

    if (hits.length > 0) {
      for (const hit of hits) {
        const activeRow = this.rowStack[this.rowStack.length - 1]!;
        if (hit.row === activeRow + 1 && hit.lift > 0 && py < hit.baseY) {
          const projected = projectColInRow(boxes, activeRow, hit.visibleX, py);
          if (projected) {
            this.applyRowHit(projected);
            continue;
          }
        }
        this.applyRowHit(hit);
      }
    } else {
      const activeRow = this.rowStack[this.rowStack.length - 1]!;
      const projected = projectColInRow(boxes, activeRow, px, py);
      if (projected) {
        this.applyRowHit(projected);
      }
    }

    return this.currentSweptIds(boxes);
  }

  private applyRowHit(hit: ExposedCardBox) {
    const existingIdx = this.rowStack.indexOf(hit.row);
    if (existingIdx >= 0) {
      while (this.rowStack.length - 1 > existingIdx) {
        const popped = this.rowStack.pop()!;
        this.rowSpans.delete(popped);
      }
      const span = this.rowSpans.get(hit.row)!;
      span.endCol = hit.colInRow;
    } else {
      this.rowStack.push(hit.row);
      this.rowSpans.set(hit.row, { startCol: hit.colInRow, endCol: hit.colInRow });
    }
  }

  currentSweptIds(boxes: readonly ExposedCardBox[]): number[] {
    const ids: number[] = [];
    for (const row of this.rowStack) {
      const span = this.rowSpans.get(row);
      if (!span) continue;
      const lo = Math.min(span.startCol, span.endCol);
      const hi = Math.max(span.startCol, span.endCol);
      for (const b of boxes) {
        if (b.row === row && b.colInRow >= lo && b.colInRow <= hi && !b.locked) {
          ids.push(b.id);
        }
      }
    }
    return ids;
  }

  reset() {
    this.anchor = null;
    this.rowStack = [];
    this.rowSpans.clear();
  }
}

/**
 * Smart tap selection matching GroupedColumnHand:
 * - Early-4 forfeit selects/deselects all 4s together, and tapping another rank exits forfeit mode.
 * - On a legal follow rank, first tap auto-selects the exact required count keeping the tapped card.
 * - Subsequent taps toggle individual cards for mixed plays.
 */
export function smartTapSelection(params: {
  hand: readonly Card[];
  columnCards: readonly Card[];
  clicked: Card;
  selectedIds: readonly number[];
  mayForfeit: boolean;
  opening: boolean;
  locked: boolean;
  responses: ReadonlyMap<Rank, readonly Card[]>;
}): number[] {
  const { hand, columnCards, clicked, selectedIds, mayForfeit, opening, locked, responses } = params;
  if (locked || opening) return [...selectedIds];
  const selectedSet = new Set(selectedIds);

  if (mayForfeit) {
    if (clicked.rank === '4') {
      return columnCards.every(c => selectedSet.has(c.id)) ? [] : columnCards.map(c => c.id);
    }
    if (hand.some(c => c.rank === '4' && selectedSet.has(c.id))) {
      return [clicked.id];
    }
  }

  const response = responses.get(clicked.rank);
  if (response) {
    const ids = response.map(c => c.id);
    if (!selectedSet.size || (selectedSet.size === ids.length && !columnCards.some(c => selectedSet.has(c.id)))) {
      const start = Math.max(0, columnCards.findIndex(c => c.id === clicked.id) + 1 - ids.length);
      return columnCards.slice(start, start + ids.length).map(c => c.id);
    }
  }

  return selectedSet.has(clicked.id)
    ? selectedIds.filter(id => id !== clicked.id)
    : [...selectedIds, clicked.id];
}

/**
 * Drag-slide selection:
 * Applies a uniform paint polarity (adding or removing) to all unlocked cards swept
 * while preserving selections outside the swept set.
 */
export function computeSlideSelection(params: {
  baseSelectedIds: readonly number[];
  sweptIds: readonly number[];
  lockedIds: ReadonlySet<number>;
  adding: boolean;
  opening: boolean;
}): number[] {
  const { baseSelectedIds, sweptIds, lockedIds, adding, opening } = params;
  if (opening) return [...baseSelectedIds];
  const next = new Set(baseSelectedIds);
  for (const id of sweptIds) {
    if (lockedIds.has(id)) continue;
    if (adding) next.add(id);
    else next.delete(id);
  }
  return [...next];
}
