import { applyAction } from '@gouji/engine';
import {
  RANK_LABELS,
  sortCardsDesc,
  type Card,
  type PlayerFinishRank,
  type SeatIndex,
} from '@gouji/shared';
import { actor, type Match } from './match.js';
import type { Board, Model } from './paint.js';
import { pigment } from './panelTheme.js';

export type HandsTab = 'starting' | 'remaining';

export interface HandsViewState {
  tab: HandsTab;
  focus?: SeatIndex;
}

export interface SeatHandSummary {
  seat: SeatIndex;
  nickname: string;
  avatar: number;
  team: 0 | 1;
  finishRank: PlayerFinishRank;
  wasMened: boolean;
  startingCards?: Card[];
  remainingCards: Card[];
}

export interface SettledHandsData {
  hasStarting: boolean;
  seats: SeatHandSummary[];
}

const face = (c: Card) => 'card' + c.rank + (c.suit ?? '') + '.png';

// Restore on-demand only until the first official play (after buy-three and tributes).
// Never runs AI and never fabricates data if the save lacks a complete tape.
export function extractStartingHands(match: Match): Card[][] | undefined {
  if (!match.state?.settlement) return undefined;
  const tape = match.tape;
  if (!tape?.start || !Array.isArray(tape.actions)) return undefined;
  if (tape.start.matchId !== match.state.matchId) return undefined;
  if (!Array.isArray(tape.start.seats) || tape.start.seats.length !== 6) return undefined;
  try {
    let state = tape.start;
    for (const action of tape.actions) {
      if (state.phase === 'PLAYING') break;
      const seat = actor(state);
      if (seat === null) return undefined;
      state = applyAction(state, seat, action).state;
    }
    if (state.phase !== 'PLAYING' || !Array.isArray(state.seats) || state.seats.length !== 6) return undefined;
    if (state.seats.some((s) => !Array.isArray(s?.hand))) return undefined;
    return state.seats.map((s) => sortCardsDesc(s.hand));
  } catch {
    return undefined;
  }
}

export function buildSettledHands(match: Match): SettledHandsData {
  const end = match.state.settlement;
  if (!end) throw Error('本局尚未结算');
  const starting = extractStartingHands(match);
  const ordered = [0, 1].flatMap((team) =>
    end.rankings.filter((r) => r.team === team).sort((a, b) => a.finishRank - b.finishRank)
  );
  const seats: SeatHandSummary[] = ordered.map((r) => ({
    seat: r.seat,
    nickname: r.seat === 0 ? '我' : r.nickname,
    avatar: match.avatars[r.seat] ?? 0,
    team: r.team,
    finishRank: r.finishRank,
    wasMened: r.wasMened,
    startingCards: starting?.[r.seat],
    remainingCards: sortCardsDesc(match.state.seats[r.seat]?.hand ?? []),
  }));
  return {
    hasStarting: !!starting,
    seats,
  };
}

function drawCardStrip(
  b: Board,
  cards: readonly Card[],
  left: number,
  top: number,
  width: number,
  height: number
) {
  const n = cards.length;
  if (!n) return;
  const origH = Math.min(height - 6, 76);
  const origW = origH * 0.7;
  const fitW = n > 1 ? width / (1 + 0.32 * (n - 1)) : origW;

  // Single row when each card stays readable (~42px wide); only wrap to two rows on very narrow viewports.
  if (n === 1 || fitW >= 42) {
    const singleW = Math.min(origW, fitW);
    const singleH = singleW / 0.7;
    const maxStep = n <= 10 ? singleW + 4 : singleW * 0.62;
    const step = n > 1 ? Math.min(maxStep, (width - singleW) / (n - 1)) : singleW;
    const totalW = singleW + (n - 1) * step;
    const startX = left + Math.max(0, (width - totalW) * 0.04);
    const cardY = top + (height - singleH) / 2;
    for (let i = 0; i < n; i++) {
      b.photo(face(cards[i]!), startX + i * step, cardY, singleW, singleH);
    }
    return;
  }

  // Two staggered rows for very narrow viewports.
  const split = Math.ceil(n / 2);
  const rows = [cards.slice(0, split), cards.slice(split)];
  const cardH = Math.min(height * 0.64, 54);
  const cardW = cardH * 0.7;
  const rowYs = [top + 2, top + height - cardH - 2];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const step = row.length > 1 ? Math.min(cardW * 0.68, (width - cardW) / (row.length - 1)) : cardW;
    for (let i = 0; i < row.length; i++) {
      b.photo(face(row[i]!), left + i * step, rowYs[r]!, cardW, cardH);
    }
  }
}

function drawZoomCards(
  b: Board,
  cards: readonly Card[],
  left: number,
  top: number,
  width: number,
  height: number
) {
  const n = cards.length;
  if (!n) return;
  const rowCount = n <= 16 ? 1 : n <= 36 ? 2 : 3;
  const perRow = Math.ceil(n / rowCount);
  const gapY = 12;
  const maxCardH = Math.min(132, (height - gapY * (rowCount - 1)) / rowCount);
  const cardW = maxCardH * 0.7;
  const totalH = rowCount * maxCardH + (rowCount - 1) * gapY;
  const startY = top + Math.max(0, (height - totalH) / 2);
  for (let r = 0; r < rowCount; r++) {
    const slice = cards.slice(r * perRow, (r + 1) * perRow);
    const step =
      slice.length > 1 ? Math.min(cardW * 0.72, (width - cardW) / (slice.length - 1)) : cardW;
    const rowW = cardW + (slice.length - 1) * step;
    const startX = left + Math.max(0, (width - rowW) / 2);
    const cy = startY + r * (maxCardH + gapY);
    for (let i = 0; i < slice.length; i++) {
      b.photo(face(slice[i]!), startX + i * step, cy, cardW, maxCardH);
    }
  }
}

export function handsPage(b: Board, model: Model, data: SettledHandsData) {
  const { ledger, ink, muted, accent, rim, field, self, jade, red, selected, selectedInk } = b.panelTheme;
  const view: HandsViewState = model.handsView ?? { tab: data.hasStarting ? 'starting' : 'remaining' };
  const tab: HandsTab = view.tab === 'starting' && !data.hasStarting ? 'remaining' : view.tab;
  const focused = view.focus !== undefined ? data.seats.find((s) => s.seat === view.focus) : undefined;

  const panelW = Math.min(1040, Math.max(626, b.w - 32));
  const panelH = Math.min(620, Math.max(524, b.h - 24));
  const x = b.w / 2;
  const left = x - panelW / 2;
  const y = (b.h - panelH) / 2;
  const compact = panelW < 760;

  b.targets = [];
  b.photo(ledger, left, y, panelW, panelH);

  // Header bar (inset from ledger corner ornaments)
  const headerY = y + 36;
  b.text('六家手牌', left + 115, headerY, compact ? 20 : 24, ink, compact ? 112 : 140, true);

  // Segmented tabs: 起手牌 | 剩余手牌
  const tabW = compact ? 196 : 228;
  const tabH = 36;
  const tabL = x - tabW / 2;
  const tabT = headerY - tabH / 2;
  b.rect(tabL, tabT, tabW, tabH, rim, 8);
  b.rect(tabL + 1, tabT + 1, tabW - 2, tabH - 2, field, 7);
  const unit = tabW / 2;
  const tabs: readonly [HandsTab, string, boolean][] = [
    ['starting', '起手牌', data.hasStarting],
    ['remaining', '剩余手牌', true],
  ];
  tabs.forEach(([id, label, enabled], i) => {
    const u = tabL + i * unit;
    const active = tab === id;
    if (active) b.rect(u + 2, tabT + 2, unit - 4, tabH - 4, selected, 6);
    b.text(
      label,
      u + unit / 2,
      headerY,
      16,
      active ? selectedInk : enabled ? ink : muted,
      unit - 10,
      true
    );
    if (!active && enabled) b.area('handsTab-' + id, u, tabT, unit, tabH);
  });

  // Back button (uses shared 'back' target for both overview and zoom)
  const backW = focused ? (compact ? 94 : 112) : compact ? 80 : 96;
  b.button(
    'back',
    focused ? '返回六家' : '返回',
    left + panelW - 60 - backW / 2,
    headerY,
    backW,
    36,
    'green',
    16
  );

  b.rect(left + 24, y + 66, panelW - 48, 1, rim);

  const bodyLeft = left + 24;
  const bodyW = panelW - 48;
  const bodyTop = y + 74;
  const bodyH = panelH - 106;

  if (focused) {
    const cards = tab === 'starting' ? (focused.startingCards ?? []) : focused.remainingCards;
    // Player summary strip
    const barH = 52;
    b.rect(bodyLeft, bodyTop, bodyW, barH, focused.seat === 0 ? self : field, 6);
    b.rect(bodyLeft, bodyTop, 4, barH, focused.team === 0 ? pigment.jade : pigment.umber, 2);
    b.photo('avatar' + focused.avatar + '.png', bodyLeft + 14, bodyTop + 8, 36, 36);
    const badgeX = bodyLeft + 62;
    b.rect(badgeX, bodyTop + 16, 38, 20, focused.team === 0 ? pigment.jade : pigment.umber, 4);
    b.text(focused.team === 0 ? '我方' : '对方', badgeX + 19, bodyTop + 26, 12, pigment.cream, 34, true);
    b.text(focused.nickname, badgeX + 82, bodyTop + 26, 18, ink, 92, true);
    b.text(
      RANK_LABELS[focused.finishRank],
      badgeX + 152,
      bodyTop + 26,
      17,
      focused.team === 0 ? jade : red,
      54,
      true
    );
    if (focused.wasMened) {
      b.text('被闷', badgeX + 196, bodyTop + 26, 15, red, 40, true);
    }
    if (cards.length) {
      b.text(cards.length + ' 张', bodyLeft + bodyW - 56, bodyTop + 26, 17, accent, 96, true);
    }

    const cardAreaTop = bodyTop + barH + 14;
    const cardAreaH = bodyH - barH - 14;
    if (!cards.length) {
      b.rect(bodyLeft, cardAreaTop, bodyW, cardAreaH, field, 6);
      b.text('已出完', x, cardAreaTop + cardAreaH / 2, 22, muted, 260, true);
    } else {
      drawZoomCards(b, cards, bodyLeft + 8, cardAreaTop, bodyW - 16, cardAreaH);
    }
    return;
  }

  // Six vertical rows: 我方 (0..2) then 对方 (3..5)
  const teamGap = 10;
  const rowGap = 5;
  const rowH = Math.floor((bodyH - teamGap - rowGap * 4) / 6);
  const metaW = compact ? 168 : 186;
  const avSize = compact ? 32 : rowH >= 74 ? 36 : 32;

  data.seats.forEach((seat, idx) => {
    const rowTop = bodyTop + idx * (rowH + rowGap) + (idx >= 3 ? teamGap - rowGap : 0);
    const cy = rowTop + rowH / 2;
    const cards = tab === 'starting' ? (seat.startingCards ?? []) : seat.remainingCards;

    if (idx === 3) {
      b.rect(bodyLeft + 8, rowTop - teamGap / 2, bodyW - 16, 1, rim);
    }

    b.rect(bodyLeft, rowTop, bodyW, rowH, seat.seat === 0 ? self : field, 6);
    b.rect(bodyLeft, rowTop, 4, rowH, seat.team === 0 ? pigment.jade : pigment.umber, 2);

    // Avatar
    b.photo('avatar' + seat.avatar + '.png', bodyLeft + 10, cy - avSize / 2, avSize, avSize);

    // Team pill + Nickname (top half of meta)
    const infoLeft = bodyLeft + 10 + avSize + 8;
    const pillW = 34;
    const topLineY = cy - (rowH >= 74 ? 13 : 11);
    const botLineY = cy + (rowH >= 74 ? 14 : 12);
    b.rect(infoLeft, topLineY - 9, pillW, 18, seat.team === 0 ? pigment.jade : pigment.umber, 4);
    b.text(seat.team === 0 ? '我方' : '对方', infoLeft + pillW / 2, topLineY, 11, pigment.cream, 30, true);
    const nameW = metaW - (infoLeft - bodyLeft) - pillW - 10;
    b.text(seat.nickname, infoLeft + pillW + 4 + nameW / 2, topLineY, compact ? 15 : 16, ink, nameW, true);

    // Rank + 被闷 + Count (bottom half of meta; empty hands show 已出完 only in card area)
    const rankW = compact ? 32 : 36;
    b.text(
      RANK_LABELS[seat.finishRank],
      infoLeft + rankW / 2,
      botLineY,
      compact ? 13 : 14,
      seat.team === 0 ? jade : red,
      rankW,
      true
    );
    let cursorX = infoLeft + rankW + (compact ? 2 : 4);
    if (seat.wasMened) {
      const menW = compact ? 28 : 32;
      b.text('被闷', cursorX + menW / 2, botLineY, compact ? 12 : 13, red, menW, true);
      cursorX += menW + (compact ? 2 : 4);
    }
    if (cards.length) {
      const countW = Math.max(0, bodyLeft + metaW - cursorX - 4);
      if (countW > 0) {
        b.text(cards.length + '张', cursorX + countW / 2, botLineY, compact ? 13 : 14, accent, countW, true);
      }
    }

    // Divider between meta and cards
    b.rect(bodyLeft + metaW, rowTop + 8, 1, rowH - 16, rim);

    // Cards strip or empty state
    const cardsLeft = bodyLeft + metaW + 8;
    const cardsW = bodyW - metaW - 16;
    if (!cards.length) {
      b.text('已出完', cardsLeft + cardsW / 2, cy, 16, muted, 120, true);
    } else {
      drawCardStrip(b, cards, cardsLeft, rowTop + 2, cardsW, rowH - 4);
      b.area('handsSeat-' + seat.seat, bodyLeft, rowTop, bodyW, rowH);
    }
  });
}
