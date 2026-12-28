import type { Card, Rank } from '@gouji/shared';

export interface TableMetrics {
  width: number;
  height: number;
  portrait: boolean;
  compact: boolean;
  topH: number;
  actionH: number;
  seatW: number;
  seatH: number;
  topSeatHorizontal: boolean;
  topSeatW: number;
  topSeatH: number;
  avatarSize: number;
  seatPos: { x: number; y: number }[];
  arena: { x: number; y: number; w: number; h: number };
  trickCenter: { x: number; y: number; maxW: number; maxH: number };
  handArea: { x: number; y: number; w: number; h: number };
  actionBarBottom: number;
  lift: number;
  largeCards?: boolean;
  pileWidthLimit?: number;
}

export function computeTableMetrics(
  width: number,
  height: number,
  finished: boolean,
  spectatorDockH = 0,
  fit: { mobile?: boolean; zoom?: number; replay?: boolean } = {}
): TableMetrics {
  const portrait = height > width && width <= 760;
  const compact = !portrait && height <= 460;
  const largeCards = fit.mobile && (portrait || compact);
  const raisedTop = largeCards && compact && !fit.replay;
  const zoom = fit.zoom ?? 1;
  const topH = compact ? 30 : portrait ? 40 : 46;
  const edge = portrait ? 6 : compact ? 8 : Math.max(12, Math.min(24, width * 0.016));

  const spectatorReserve = Math.max(spectatorDockH, portrait ? 132 : 84);
  const actionH = finished ? spectatorReserve : compact ? 30 : portrait ? 64 : 40;
  let handH = finished
    ? 0
    : portrait
      ? Math.max(182, Math.min(324, height * (largeCards ? 0.382 : 0.375)))
      : compact
        ? Math.max(102, Math.min(largeCards ? 165 : 140, Math.round(height * (largeCards ? 0.363 : 0.33))))
        : Math.max(zoom > 1 ? 148 : 168, Math.min(256, height * 0.315 * zoom ** 0.46));

  // Hold card size relative to the unscaled window across the 460px toolbar
  // breakpoint. In a small window the cards can grow less than the text.
  let pileWidthLimit: number | undefined;
  if (!finished && !portrait && zoom !== 1 && !fit.mobile) {
    const normal = computeTableMetrics(width * zoom, height * zoom, false);
    const headroom = Math.min(1, Math.max(0, (height * zoom - 510) / 175));
    const growth = zoom ** (0.32 + 0.68 * headroom);
    pileWidthLimit = (trickLayout(normal, 1).cardW * growth) / zoom;
    if (zoom > 1) {
      const reserve = (normal.handArea.h - normal.lift - 4) / zoom ** 0.78 + (compact ? 10 : 17);
      const grown = Math.max(reserve, height * 0.315 * zoom ** 0.46 - (compact ? 7 : 0));
      handH = Math.max(
        handH,
        Math.min(height * Math.min(0.38, 0.355 + Math.max(0, height - 355) * 0.0005), Math.ceil(grown), 256)
      );
    }
  }
  const handY = height - handH - 4;
  const actionBarBottom = finished ? height - 4 : handY - 5;
  const arenaTop = topH + 4;
  const arenaBottom = Math.max(arenaTop + 96, actionBarBottom - actionH - 4);
  const arenaH = arenaBottom - arenaTop;
  const arenaX = edge + (portrait ? 2 : compact ? 4 : width * 0.045);
  const arenaW = width - arenaX * 2;

  const roleStripH = compact ? 16 : 20;
  const sideBottomLimit = finished ? arenaBottom : handY - 4;
  const sideSpan = Math.max(110, sideBottomLimit - (topH + 6));
  const maxSideSeatH = Math.floor((sideSpan - 12) / 2);

  const seatW = portrait
    ? Math.max(44, Math.min(76, width * 0.17, finished ? maxSideSeatH - roleStripH : 999))
    : compact
      ? Math.max(44, Math.min(height <= 360 ? 54 : 64, maxSideSeatH - roleStripH))
      : Math.max(62, Math.min(106, Math.min(width * 0.08, height * 0.14, maxSideSeatH - roleStripH)));
  const avatarSize = seatW;
  const seatH = avatarSize + roleStripH;

  // On a magnified desktop the vertical opponent would compete with the pile.
  const topSeatHorizontal = compact || (!portrait && zoom > 1 && height <= 660);
  const topSeatW = topSeatHorizontal ? Math.min(138, Math.max(118, Math.round(width * 0.17))) : seatW;
  const topSeatH = topSeatHorizontal ? 38 : seatH;

  const leftX = portrait ? edge + seatW * 0.52 : edge + seatW * 0.54;
  const rightX = width - leftX;
  // On short phone screens, the opponent fits in the gap between the two header strips.
  const topY = raisedTop
    ? 4 + topSeatH * 0.5
    : topSeatH * 0.5 + (zoom > 1 && topSeatHorizontal ? topH : arenaTop + (compact ? 1 : 12));
  const upperSideY = portrait
    ? arenaTop + arenaH * 0.3
    : topH + (compact ? (largeCards || zoom > 1 ? 5 : 12) : 24) + seatH * 0.5;
  const lowerSideY = portrait ? arenaTop + arenaH * 0.74 : sideBottomLimit - seatH * 0.5;

  const selfSeatPos = finished
    ? { x: width * 0.5, y: arenaBottom - seatH * 0.52 }
    : portrait
      ? { x: edge + seatW * 0.52, y: actionBarBottom - seatH * 0.44 }
      : {
          x: edge + seatW * 0.54,
          y: Math.min(height - seatH * 0.5 - 5, handY + Math.min(handH * 0.5, seatH * 0.56)),
        };

  const seatPos = [
    selfSeatPos,
    { x: leftX, y: lowerSideY },
    { x: leftX, y: upperSideY },
    { x: width * 0.5, y: topY },
    { x: rightX, y: upperSideY },
    { x: rightX, y: lowerSideY },
  ];

  const topSeatBottom = topY + topSeatH * 0.5;
  const centerTop = topSeatBottom + (topSeatHorizontal ? 5 : 10);
  const centerBottom = finished
    ? Math.max(centerTop + 44, selfSeatPos.y - seatH * 0.5 - (compact ? 6 : 10))
    : arenaBottom - (compact ? 2 : 4);
  const centerAvailH = Math.max(54, centerBottom - centerTop);
  const trickCy = centerTop + centerAvailH * 0.5;
  const trickMaxW = portrait
    ? largeCards
      ? width - 2 * (edge + seatW + 6)
      : width * 0.56
    : Math.min(largeCards ? 580 : 520, arenaW * (largeCards ? 0.6 : 0.54));
  const trickMaxH = centerAvailH;

  const handLeft = portrait ? edge : edge + seatW + 12;
  const handRight = portrait ? width - edge : width - edge - 12;

  return {
    width,
    height,
    portrait,
    compact,
    topH,
    actionH,
    seatW,
    seatH,
    topSeatHorizontal,
    topSeatW,
    topSeatH,
    avatarSize,
    seatPos,
    arena: { x: arenaX, y: arenaTop, w: arenaW, h: arenaH },
    trickCenter: { x: width * 0.5, y: trickCy, maxW: trickMaxW, maxH: trickMaxH },
    handArea: { x: handLeft, y: handY, w: Math.max(120, handRight - handLeft), h: handH },
    actionBarBottom,
    ...(largeCards && { largeCards: true }),
    ...(pileWidthLimit && { pileWidthLimit }),
    lift: portrait ? 10 : compact ? 6 : 13,
  };
}

function splitBalancedRows<T extends { cards: Card[] }>(columns: T[], lines: number): T[][] {
  const count = columns.reduce((sum, col) => sum + col.cards.length, 0);
  if (lines <= 1 || columns.length <= 1) return [columns];
  let split = 1;
  let left = 0;
  let best = Infinity;
  for (let i = 0; i <= columns.length - lines; i++) {
    left += columns[i]!.cards.length;
    const distance = Math.abs(count / lines - left);
    if (distance < best) {
      best = distance;
      split = i + 1;
    }
  }
  return [columns.slice(0, split), ...splitBalancedRows(columns.slice(split), lines - 1)];
}

export function handLayout(metrics: TableMetrics, columns: { rank: Rank; cards: Card[] }[], count: number) {
  // Adaptive balanced row count:
  // - Narrow portrait (<= 420px) with 6-deck (> 36 cards): 4 rows (~12 cards/row) so every card stays wide & unclipped!
  // - Portrait otherwise: up to 3 rows; narrow landscape with > 36 cards: 3 rows; wide desktop: 2 rows.
  const desiredRows = metrics.portrait
    ? metrics.width <= 420 && count > 36
      ? 4
      : Math.min(3, Math.ceil(count / 12))
    : metrics.width < 700 && count > 36
      ? 3
      : Math.min(2, Math.ceil(count / 17));
  const rowCount = Math.max(1, Math.min(columns.length, desiredRows));
  const rows = splitBalancedRows(columns, rowCount);

  const { y: areaY, w: areaW, h: areaH } = metrics.handArea;
  const maxWAvail = Math.max(120, areaW - 6);
  const overlapRatio = metrics.largeCards
    ? rowCount >= 4
      ? 0.421
      : rowCount === 3
        ? metrics.compact
          ? 0.39
          : 0.466
        : 0.485
    : rowCount >= 4
      ? 0.48
      : rowCount === 3
        ? metrics.compact
          ? 0.44
          : 0.54
        : 0.56;
  const maxCardH = Math.min(
    metrics.largeCards
      ? metrics.portrait
        ? rowCount >= 4
          ? 102
          : 131
        : 109
      : metrics.portrait
        ? rowCount >= 4
          ? 86
          : 114
        : metrics.compact
          ? 94
          : 148,
    (areaH - metrics.lift - 4) / (1 + (rowCount - 1) * overlapRatio)
  );
  const cardH = Math.max(metrics.compact ? 48 : 54, Math.floor(maxCardH));
  const cardW = Math.round(cardH * 0.7);
  const rowStep =
    rowCount > 1 ? Math.min(cardH * overlapRatio, (areaH - cardH - metrics.lift - 2) / (rowCount - 1)) : 0;
  const totalBlockH = cardH + (rowCount - 1) * rowStep;
  const startTop = areaY + Math.max(metrics.lift + 2, (areaH - totalBlockH) * 0.55);

  return { rows, cardW, cardH, maxWAvail, startTop, rowStep };
}

export function handRowLayout(rowCols: { cards: Card[] }[], cardW: number, maxWAvail: number) {
  const cardCount = rowCols.reduce((sum, c) => sum + c.cards.length, 0);
  const gapCount = Math.max(0, rowCols.length - 1);

  // Analytical closed-form row width clamp: guarantees rowW <= maxWAvail on EVERY viewport (including 320x568 48 cards)
  const idealStep = cardW * 0.43;
  const idealGap = Math.max(3, idealStep * 0.28);
  const denom = Math.max(1, cardCount - 1 + gapCount * 0.28);
  const maxStep = (maxWAvail - cardW) / denom;
  const fanStep = Math.max(11, Math.min(idealStep, maxStep));
  let rankGap = Math.min(idealGap, fanStep * 0.28);
  let rowW = cardW + (cardCount - 1) * fanStep + gapCount * rankGap;
  if (rowW > maxWAvail && cardCount > 1) {
    const shrink = (maxWAvail - cardW) / Math.max(1, rowW - cardW);
    rankGap *= shrink;
    rowW = maxWAvail;
  }
  const actualFanStep = cardCount > 1 ? (rowW - cardW - gapCount * rankGap) / (cardCount - 1) : 0;

  return { rowW, rankGap, actualFanStep };
}

// One geometry for the live Pixi pile, the native pile and flights on both.
export function trickLayout(metrics: TableMetrics, count: number) {
  const { x: cx, y: cy, maxW, maxH } = metrics.trickCenter;

  const pillH = metrics.largeCards ? (metrics.portrait ? 30 : 25) : metrics.compact ? 21 : metrics.portrait ? 24 : 28;
  const plaqueGap =
    metrics.largeCards || (metrics.pileWidthLimit && metrics.topSeatHorizontal) ? 4 : metrics.compact ? 5 : 8;

  const cols = Math.min(8, count);
  const rows = Math.ceil(count / cols);
  const stepRatio = metrics.largeCards
    ? count >= 7
      ? 0.46
      : count >= 5
        ? 0.59
        : count === 4
          ? 0.73
          : 0.85
    : count >= 7
      ? 0.52
      : count >= 5
        ? 0.68
        : 0.94;
  const stacked = metrics.largeCards || metrics.pileWidthLimit !== undefined;
  const spread = stacked && rows > 1 ? 0.57 : 1;
  const availCardsH = Math.max(40, maxH - pillH - plaqueGap - (rows - 1) * 4);
  const cardW = Math.max(
    stacked ? 1 : 26,
    Math.min(
      metrics.pileWidthLimit ??
        (metrics.largeCards ? (metrics.portrait ? 69 : 76) : metrics.portrait ? 58 : metrics.compact ? 64 : 88),
      maxW / (1 + (cols - 1) * stepRatio),
      availCardsH / (1 + (rows - 1) * spread) / 1.42
    )
  );
  const cardH = Math.round(cardW * 1.42);
  const step = cardW * stepRatio;
  const stepY = cardH * spread + 4;
  const totalH = cardH + (rows - 1) * stepY;
  const blockH = totalH + plaqueGap + pillH;
  const topY = cy - blockH * 0.5;
  const maxRowW = cardW + (cols - 1) * step;
  function at(i: number) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const rowCols = r === rows - 1 ? count - r * cols : cols;
    const rowW = cardW + (rowCols - 1) * step;
    return { c, rowCols, tx: cx - rowW * 0.5 + c * step + cardW * 0.5, ty: topY + r * stepY + cardH * 0.5 };
  }
  return { cx, cy, pillH, plaqueGap, cardW, cardH, totalH, topY, maxRowW, at };
}
