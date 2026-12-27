import { LANDING_CONTACT, landing, springLift } from './motion.js';
import { canForfeitPoint, isTributeRank } from '@gouji/engine';
import {
  RANK_DISPLAY,
  RANK_LABELS,
  type Card,
  type PlayerTableView,
  type PublicSeatState,
  type TrickPlayView,
} from '@gouji/shared';
import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { groupCards } from '../components/Hand/HandRows.js';
import { quickFollows, quickGouji } from '../components/Hand/quickFollow.js';
import { seatInk, type Ink, type InkMark } from '../components/Table/ink.js';
import { showPointLabels, tableName, trickCardLabel } from '../components/Table/tableLabels.js';
import {
  computeExposedHandBoxes,
  type ExposedCardBox,
  type HandCardBox,
} from './handInteraction.js';
import {
  getAvatarTexture,
  getBurnSweepTexture,
  getCardBackTexture,
  getCardTexture,
  getInkStampTexture,
  getPetalMoteTexture,
  getSoftGlowTexture,
} from './pixiAssets.js';

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
}

export function computeTableMetrics(
  width: number,
  height: number,
  finished: boolean,
  spectatorDockH = 0
): TableMetrics {
  const portrait = height > width && width <= 760;
  const compact = !portrait && height <= 460;
  const topH = compact ? 30 : portrait ? 40 : 46;
  const edge = portrait ? 6 : compact ? 8 : Math.max(12, Math.min(24, width * 0.016));

  const spectatorReserve = Math.max(spectatorDockH, portrait ? 132 : 84);
  const actionH = finished ? spectatorReserve : compact ? 30 : portrait ? 64 : 40;
  const handH = finished
    ? 0
    : portrait
      ? Math.max(182, Math.min(324, height * 0.375))
      : compact
        ? Math.max(102, Math.min(140, Math.round(height * 0.33)))
        : Math.max(168, Math.min(256, height * 0.315));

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

  const topSeatHorizontal = compact;
  const topSeatW = topSeatHorizontal ? Math.min(138, Math.max(118, Math.round(width * 0.17))) : seatW;
  const topSeatH = topSeatHorizontal ? 38 : seatH;

  const leftX = portrait ? edge + seatW * 0.52 : edge + seatW * 0.54;
  const rightX = width - leftX;
  const topY = arenaTop + topSeatH * 0.5 + (compact ? 1 : 12);
  const upperSideY = portrait ? arenaTop + arenaH * 0.30 : topH + (compact ? 12 : 24) + seatH * 0.5;
  const lowerSideY = portrait ? arenaTop + arenaH * 0.74 : sideBottomLimit - seatH * 0.5;

  const selfSeatPos = finished
    ? { x: width * 0.5, y: arenaBottom - seatH * 0.52 }
    : portrait
      ? { x: edge + seatW * 0.52, y: actionBarBottom - seatH * 0.44 }
      : { x: edge + seatW * 0.54, y: Math.min(height - seatH * 0.5 - 5, handY + Math.min(handH * 0.5, seatH * 0.56)) };

  const seatPos = [
    selfSeatPos,
    { x: leftX, y: lowerSideY },
    { x: leftX, y: upperSideY },
    { x: width * 0.5, y: topY },
    { x: rightX, y: upperSideY },
    { x: rightX, y: lowerSideY },
  ];

  const topSeatBottom = topY + topSeatH * 0.5;
  const centerTop = topSeatBottom + (compact ? 5 : 10);
  const centerBottom = finished
    ? Math.max(centerTop + 44, selfSeatPos.y - seatH * 0.5 - (compact ? 6 : 10))
    : arenaBottom - (compact ? 2 : 4);
  const centerAvailH = Math.max(54, centerBottom - centerTop);
  const trickCy = centerTop + centerAvailH * 0.5;
  const trickMaxW = portrait ? width * 0.56 : Math.min(520, arenaW * 0.54);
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

const SERIF_FONT = '"Songti SC", "STSong", "Kaiti SC", "STKaiti", Georgia, serif';
const KAI_FONT = '"STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "STSong", serif';

function chamferedPoints(x: number, y: number, w: number, h: number, cut: number): number[] {
  const c = Math.max(0, Math.min(cut, w * 0.44, h * 0.44));
  return [
    x + c, y,
    x + w - c, y,
    x + w, y + c,
    x + w, y + h - c,
    x + w - c, y + h,
    x + c, y + h,
    x, y + h - c,
    x, y + c,
  ];
}

function drawChamferedPlaque(
  g: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number,
  fill: number,
  fillAlpha: number,
  strokeColor: number,
  strokeWidth: number,
  strokeAlpha: number,
  innerColor?: number,
  innerAlpha?: number
) {
  const pts = chamferedPoints(x, y, w, h, cut);
  g.poly(pts)
    .fill({ color: fill, alpha: fillAlpha })
    .stroke({ width: strokeWidth, color: strokeColor, alpha: strokeAlpha });
  if (innerColor !== undefined && innerAlpha && w > 12 && h > 12) {
    const ins = 2.5;
    const ipts = chamferedPoints(x + ins, y + ins, w - ins * 2, h - ins * 2, Math.max(2, cut - 1.5));
    g.poly(ipts).stroke({ width: 0.75, color: innerColor, alpha: innerAlpha });
  }
}

interface LandingAura {
  sp: Sprite;
  age: number;
  duration: number;
  maxW: number;
  maxH: number;
  baseAlpha: number;
}

export class PixiArenaLayer {
  readonly root = new Container();
  private readonly waterPool = new Sprite(Texture.EMPTY);
  private readonly mat = new Graphics();
  private readonly spotlight = new Sprite(Texture.EMPTY);
  private readonly attackerGlow = new Sprite(Texture.EMPTY);
  private readonly auraLayer = new Container();

  private landingAuras: LandingAura[] = [];
  private spotX = 0;
  private spotY = 0;
  private targetSpotX = 0;
  private targetSpotY = 0;
  private spotVisible = false;
  private spotAlpha = 0;
  private spotBaseSize = 180;
  private time = 0;
  private lacquerBox: RectBox | null = null;

  constructor() {
    this.waterPool.anchor.set(0.5);
    this.spotlight.anchor.set(0.5);
    this.spotlight.alpha = 0;
    this.attackerGlow.anchor.set(0.5);
    this.attackerGlow.visible = false;
    this.root.addChild(this.waterPool, this.mat, this.attackerGlow, this.spotlight, this.auraLayer);
  }

  getLacquerBox(): RectBox | null {
    return this.lacquerBox;
  }

  get hasActiveMotion(): boolean {
    return (
      this.landingAuras.length > 0 ||
      Math.hypot(this.targetSpotX - this.spotX, this.targetSpotY - this.spotY) > 0.6 ||
      Math.abs((this.spotVisible ? 1 : 0) - this.spotAlpha) > 0.015
    );
  }

  /** Soft ink/gold landing cushion bloom used exclusively for Gouji & Burn plays (zero wireframe rings). */
  spawnLandingAura(x: number, y: number, color: number, isBurn: boolean) {
    const sp = new Sprite(getSoftGlowTexture());
    sp.anchor.set(0.5);
    sp.position.set(x, y);
    sp.tint = color;
    sp.alpha = 0;
    this.auraLayer.addChild(sp);
    this.landingAuras.push({
      sp,
      age: 0,
      duration: isBurn ? 0.68 : 0.54,
      maxW: isBurn ? 310 : 240,
      maxH: isBurn ? 195 : 155,
      baseAlpha: isBurn ? 0.38 : 0.28,
    });
  }

  sync(
    metrics: TableMetrics,
    day: boolean,
    surface: 'water' | 'lacquer',
    showEmpty: boolean,
    focusOffset: number | null,
    duelPair: { from: number; to: number; burn: boolean } | null,
    motion: boolean
  ) {
    this.mat.clear();

    const glowTex = getSoftGlowTexture();
    this.waterPool.texture = glowTex;
    this.spotlight.texture = glowTex;
    this.attackerGlow.texture = glowTex;
    this.spotlight.tint = day ? 0xffe4a8 : 0xf2ca7e;
    this.spotBaseSize = metrics.portrait ? 168 : 220;

    const { x, y, w, h } = metrics.arena;
    const padX = metrics.portrait ? 4 : metrics.compact ? 6 : w * 0.04;
    const padY = metrics.compact ? 2 : Math.min(12, h * 0.03);
    const mx = x + padX;
    const my = y + padY;
    const mw = w - padX * 2;
    const mh = h - padY * 2;

    if (surface === 'lacquer') {
      // Borderless full-stage pine-lacquer glaze ("全境松烟罩漆") + feathered center focus cushion.
      // Zero geometric boxes, frames, or lines pasted in the middle of the landscape!
      this.lacquerBox = { x: mx, y: my, width: mw, height: mh };
      this.mat
        .rect(0, 0, metrics.width, metrics.height)
        .fill({ color: day ? 0x092222 : 0x041315, alpha: day ? 0.28 : 0.32 });

      this.waterPool.visible = true;
      this.waterPool.position.set(metrics.trickCenter.x, metrics.trickCenter.y);
      this.waterPool.width = mw * (showEmpty ? 0.78 : 0.94);
      this.waterPool.height = mh * (showEmpty ? 0.74 : 0.90);
      this.waterPool.tint = day ? 0x082020 : 0x031113;
      this.waterPool.alpha = showEmpty ? (day ? 0.18 : 0.24) : day ? 0.32 : 0.42;
    } else {
      // Open water ("临水"): pure unobstructed landscape scroll, whisper-soft mist behind active cards only
      this.lacquerBox = null;
      this.waterPool.visible = !showEmpty;
      if (!showEmpty) {
        this.waterPool.position.set(metrics.trickCenter.x, metrics.trickCenter.y);
        this.waterPool.width = mw * 0.88;
        this.waterPool.height = mh * 0.84;
        this.waterPool.tint = day ? 0xf8f2e4 : 0x061b1c;
        this.waterPool.alpha = day ? 0.18 : 0.28;
      }
    }

    this.spotVisible = focusOffset !== null;
    if (focusOffset !== null) {
      const p = metrics.seatPos[focusOffset]!;
      this.targetSpotX = p.x;
      this.targetSpotY = p.y;
      if (!motion || (this.spotX === 0 && this.spotY === 0)) {
        this.spotX = p.x;
        this.spotY = p.y;
      }
    }

    // Keep the central landscape unobstructed: anchor Gouji/burn duel resonance on the
    // two dueling seats (warm cinnabar-amber attacker halo + gilded defender spotlight).
    if (duelPair) {
      const a = metrics.seatPos[duelPair.from]!;
      const glowSize = this.spotBaseSize * 0.94;
      this.attackerGlow.visible = true;
      this.attackerGlow.position.set(a.x, a.y);
      this.attackerGlow.width = glowSize;
      this.attackerGlow.height = glowSize;
      this.attackerGlow.tint = duelPair.burn ? 0xd94e3b : 0xe09b42;
      this.attackerGlow.alpha = day ? 0.26 : 0.34;
    } else {
      this.attackerGlow.visible = false;
    }
  }

  update(dt: number, motion: boolean) {
    const safeDt = Math.min(dt, 0.06);
    this.time += safeDt;

    const lerp = motion ? 1 - Math.exp(-9.5 * safeDt) : 1;
    this.spotX += (this.targetSpotX - this.spotX) * lerp;
    this.spotY += (this.targetSpotY - this.spotY) * lerp;
    const targetA = this.spotVisible ? 1 : 0;
    this.spotAlpha += (targetA - this.spotAlpha) * lerp;

    if (this.spotAlpha > 0.01) {
      const pulse = motion ? 1 + Math.sin(this.time * 2.8) * 0.045 : 1;
      const size = this.spotBaseSize * pulse;
      this.spotlight.visible = true;
      this.spotlight.position.set(this.spotX, this.spotY);
      this.spotlight.width = size;
      this.spotlight.height = size;
      this.spotlight.alpha = 0.34 * this.spotAlpha;
    } else {
      this.spotlight.visible = false;
    }

    for (let i = this.landingAuras.length - 1; i >= 0; i--) {
      const a = this.landingAuras[i]!;
      a.age += safeDt;
      const p = Math.min(1, a.age / a.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      a.sp.width = a.maxW * (0.48 + 0.52 * ease);
      a.sp.height = a.maxH * (0.48 + 0.52 * ease);
      a.sp.alpha = (p < 0.16 ? p / 0.16 : 1 - (p - 0.16) / 0.84) * a.baseAlpha;
      if (p >= 1) {
        a.sp.destroy();
        this.landingAuras.splice(i, 1);
      }
    }
  }
}

interface SeatVisual {
  offset: number;
  root: Container;
  cardGroup: Container;
  frame: Graphics;
  progressRing: Graphics;
  avatar: Sprite;
  nameBg: Graphics;
  nameText: Text;
  roleText: Text;
  pointBg: Graphics;
  pointText: Text;
  badgeGroup: Container;
  badgeBg: Graphics;
  badgeText: Text;
  clockBg: Graphics;
  clockText: Text;
  thinkingDots: Graphics;
  passGroup: Container;
  passBg: Graphics;
  passText: Text;
  stampGroup: Container;
  stampGlow: Sprite;
  stampSprite: Sprite;
  historyLayer: Container;
  scaleCur: number;
  scaleTarget: number;
  passAge: number;
  passDuration: number;
  stampAge: number;
  stampDuration: number;
  lastHistoryKey: string;
  boxW: number;
  boxH: number;
}

// Seat visuals are indexed relative to the viewer. The role never depends on
// the player's hand, including after a play or a switch to the compact layout.
const ROLE_LABELS = ['自己', '敌方', '联邦', '对头', '联邦', '敌方'] as const;

function summarizeTrickPlay(play: TrickPlayView): string {
  const main = trickCardLabel(play.cards);
  if (!main) return '';
  const tag = play.isBurn ? ' 烧' : play.isGouji ? ' 够' : '';
  return main + tag;
}

/**
 * Traces a partial clockwise perimeter along a chamfered octagonal plaque starting at top-center
 * so the incense-gold countdown fuse hugs the Song plaque seamlessly.
 */
function drawOctagonPerimeterProgress(
  g: Graphics,
  hw: number,
  hh: number,
  cut: number,
  ratio: number,
  color: number,
  width: number
) {
  const clamped = Math.max(0, Math.min(1, ratio));
  if (clamped <= 0.005) return;
  const c = Math.max(2, Math.min(cut, hw * 0.4, hh * 0.4));
  const pts: [number, number][] = [
    [0, -hh],
    [hw - c, -hh],
    [hw, -hh + c],
    [hw, hh - c],
    [hw - c, hh],
    [-hw + c, hh],
    [-hw, hh - c],
    [-hw, -hh + c],
    [-hw + c, -hh],
    [0, -hh],
  ];
  let total = 0;
  const segs: { x0: number; y0: number; x1: number; y1: number; len: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    segs.push({ x0, y0, x1, y1, len });
    total += len;
  }
  let rem = total * clamped;
  g.moveTo(pts[0]![0], pts[0]![1]);
  for (const seg of segs) {
    if (rem <= 0) break;
    if (rem >= seg.len) {
      g.lineTo(seg.x1, seg.y1);
      rem -= seg.len;
    } else {
      const t = rem / seg.len;
      g.lineTo(seg.x0 + (seg.x1 - seg.x0) * t, seg.y0 + (seg.y1 - seg.y0) * t);
      rem = 0;
    }
  }
  g.stroke({ width, color, alpha: 0.92, cap: 'butt', join: 'miter' });
}

export class PixiSeatsLayer {
  readonly root = new Container();
  private readonly seats: SeatVisual[] = [];
  private time = 0;
  private lastBannerId: number | undefined;
  private activeDeadline: number | null = null;
  private activeOffset: number | null = null;
  private seatW = 88;
  private seatH = 108;

  constructor() {
    for (let offset = 0; offset < 6; offset++) {
      const root = new Container();
      const cardGroup = new Container();
      const frame = new Graphics();
      const progressRing = new Graphics();
      const avatar = new Sprite();

      const nameBg = new Graphics();
      const nameText = new Text({
        text: '',
        style: new TextStyle({
          fontFamily: SERIF_FONT,
          fontSize: 12,
          fontWeight: '700',
          fill: 0xf6efe0,
        }),
      });
      nameText.anchor.set(0.5, 0.5);

      const roleText = new Text({
        text: ROLE_LABELS[offset]!,
        style: new TextStyle({
          fontFamily: SERIF_FONT,
          fontSize: 11,
          fontWeight: '700',
          fill: 0xf2ca7e,
        }),
      });
      roleText.anchor.set(0.5, 0.5);

      const pointBg = new Graphics();
      const pointText = new Text({
        text: '',
        style: new TextStyle({
          fontFamily: KAI_FONT,
          fontSize: 10.5,
          fontWeight: '800',
          fill: 0xfff6e3,
        }),
      });
      pointText.anchor.set(0.5, 0.5);

      const badgeGroup = new Container();
      const badgeBg = new Graphics();
      const badgeText = new Text({
        text: '',
        style: new TextStyle({
          fontFamily: SERIF_FONT,
          fontSize: 11,
          fontWeight: '800',
          fill: 0xf6efe0,
        }),
      });
      badgeText.anchor.set(0.5, 0.5);
      badgeGroup.addChild(badgeBg, badgeText);

      const clockBg = new Graphics();
      const clockText = new Text({
        text: '',
        style: new TextStyle({
          fontFamily: SERIF_FONT,
          fontSize: 10.5,
          fontWeight: '800',
          fill: 0xf2ca7e,
        }),
      });
      clockText.anchor.set(0.5, 0.5);

      const thinkingDots = new Graphics();

      const passGroup = new Container();
      const passBg = new Graphics();
      const passText = new Text({
        text: '过',
        style: new TextStyle({
          fontFamily: SERIF_FONT,
          fontSize: 13,
          fontWeight: '800',
          fill: 0xf6efe0,
        }),
      });
      passText.anchor.set(0.5, 0.5);
      passGroup.addChild(passBg, passText);
      passGroup.alpha = 0;

      const stampGroup = new Container();
      const stampGlow = new Sprite(Texture.EMPTY);
      stampGlow.anchor.set(0.5);
      const stampSprite = new Sprite(Texture.EMPTY);
      stampSprite.anchor.set(0.5);
      stampGroup.addChild(stampGlow, stampSprite);
      stampGroup.alpha = 0;

      const historyLayer = new Container();

      cardGroup.addChild(
        frame,
        avatar,
        nameBg,
        nameText,
        roleText,
        pointBg,
        pointText,
        progressRing,
        badgeGroup,
        clockBg,
        clockText,
        thinkingDots
      );
      root.addChild(historyLayer, cardGroup, passGroup, stampGroup);
      this.root.addChild(root);

      this.seats.push({
        offset,
        root,
        cardGroup,
        frame,
        progressRing,
        avatar,
        nameBg,
        nameText,
        roleText,
        pointBg,
        pointText,
        badgeGroup,
        badgeBg,
        badgeText,
        clockBg,
        clockText,
        thinkingDots,
        passGroup,
        passBg,
        passText,
        stampGroup,
        stampGlow,
        stampSprite,
        historyLayer,
        scaleCur: 1,
        scaleTarget: 1,
        passAge: 99,
        passDuration: 0.65,
        stampAge: 99,
        stampDuration: 1.05,
        lastHistoryKey: '',
        boxW: 88,
        boxH: 108,
      });
    }
  }

  get hasActiveMotion(): boolean {
    for (const s of this.seats) {
      if (
        Math.abs(s.scaleCur - s.scaleTarget) > 0.002 ||
        s.passAge < s.passDuration ||
        s.stampAge < s.stampDuration ||
        s.thinkingDots.visible
      ) {
        return true;
      }
    }
    return false;
  }

  get hasActiveClock(): boolean {
    return this.activeOffset !== null && this.activeDeadline !== null;
  }

  getSeatBoxes(): ({ offset: number; roleText: string } & RectBox)[] {
    return this.seats.map(s => ({
      offset: s.offset,
      roleText: s.roleText.text,
      x: s.root.x - s.boxW * 0.5,
      y: s.root.y - s.boxH * 0.5,
      width: s.boxW,
      height: s.boxH,
    }));
  }

  triggerPass(offset: number, label: string, day: boolean, duration = 0.65) {
    const s = this.seats[offset];
    if (!s) return;
    s.passText.text = label;
    s.passText.style.fill = day ? 0x162e2c : 0xf6efe0;
    s.passBg.clear();
    const w = Math.max(38, label.length * 14 + 18);
    drawChamferedPlaque(
      s.passBg,
      -w / 2,
      -12,
      w,
      24,
      5,
      day ? 0xf6efe0 : 0x0b2627,
      0.96,
      0xd5a253,
      1.2,
      0.88,
      day ? 0x9c6c28 : 0xf2ca7e,
      0.34
    );
    s.passDuration = duration;
    s.passAge = 0;
  }

  showStaticSignal(offset: number | null, label: string, day: boolean) {
    for (const seat of this.seats) {
      seat.passAge = seat.passDuration;
      seat.stampAge = seat.stampDuration;
    }
    if (offset === null) return;
    this.triggerPass(offset, label, day);
    const seat = this.seats[offset]!;
    seat.passAge = seat.passDuration * 0.45;
  }

  triggerStamp(offset: number, kind: Ink, subSeal?: Ink) {
    const s = this.seats[offset];
    if (!s) return;
    const stamp = getInkStampTexture(kind, subSeal);
    s.stampSprite.texture = stamp.tex;
    s.stampSprite.width = stamp.w;
    s.stampSprite.height = stamp.h;
    s.stampGlow.texture = getSoftGlowTexture();
    s.stampGlow.tint = kind === 'head' ? 0xf2ca7e : kind === 'broken' || kind === 'wind' ? 0x168074 : 0xd94e3b;
    s.stampGlow.width = stamp.w * 1.9;
    s.stampGlow.height = stamp.h * 1.9;
    s.stampGroup.rotation = -0.09;
    s.stampAge = 0;
  }

  sync(
    view: PlayerTableView,
    metrics: TableMetrics,
    avatars: readonly number[],
    day: boolean,
    freshMarks: { id: number; marks: InkMark[] } | null,
    motion: boolean
  ) {
    this.seatW = metrics.seatW;
    this.seatH = metrics.seatH;
    const { actor, kind } = view.turnSubState;
    const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
    const ownerSeat = view.phase === 'PLAYING' && last ? last.seat : null;
    const activeSeat = view.phase === 'PLAYING' && !view.soloPause?.paused ? actor : null;
    const duel = activeSeat !== null && kind === 'GOUJI_OPPONENT';
    const asking = activeSeat !== null && kind === 'BURN_WINDOW';
    const showPoint = showPointLabels(view);
    const isMixedRoom = view.seats.filter(st => !st.isBot).length > 1;
    const history = view.currentTrick.history;
    const previousPlays = last ? history.slice(0, -1) : history;

    this.activeDeadline = view.deadlineMs;
    this.activeOffset = activeSeat !== null ? (activeSeat - view.viewerSeat + 6) % 6 : null;

    const triggerFresh = freshMarks && freshMarks.id !== this.lastBannerId;
    if (freshMarks) this.lastBannerId = freshMarks.id;

    for (let offset = 0; offset < 6; offset++) {
      const seatIndex = (view.viewerSeat + offset) % 6;
      const seat: PublicSeatState = view.seats[seatIndex]!;
      const visual = this.seats[offset]!;
      const pos = metrics.seatPos[offset]!;
      visual.root.position.set(pos.x, pos.y);

      const isActive = activeSeat === seatIndex;
      const isPlayed = ownerSeat === seatIndex;
      const side = !duel ? undefined : seatIndex === actor ? 'defend' : seatIndex === last?.seat ? 'attack' : undefined;
      const cue =
        side === 'attack'
          ? '出击'
          : side === 'defend'
            ? view.seats[last!.seat]!.burningActive
              ? '可解烧'
              : '应战'
            : asking && seatIndex === actor
              ? ownerSeat !== null && view.seats[ownerSeat]!.burningActive
                ? '待反烧'
                : '待烧'
              : kind === 'GOUJI_YIELDED' && activeSeat === seatIndex
                ? '接牌'
                : undefined;

      const isDuelAttacker = side === 'attack' || (asking && ownerSeat === seatIndex);
      const isDuelParticipant = isDuelAttacker || side === 'defend' || (asking && isActive);
      visual.scaleTarget = isActive
        ? metrics.portrait
          ? 1.045
          : metrics.compact
            ? 1.03
            : 1.055
        : isDuelAttacker
          ? metrics.compact
            ? 1.02
            : 1.035
          : 1;
      if (!motion) visual.scaleCur = visual.scaleTarget;
      visual.cardGroup.alpha = duel || asking ? (isDuelParticipant ? 1 : 0.74) : 1;

      const isHorizontalTop = offset === 3 && metrics.topSeatHorizontal;
      const w = isHorizontalTop ? metrics.topSeatW : metrics.seatW;
      const h = isHorizontalTop ? metrics.topSeatH : metrics.seatH;
      visual.boxW = w;
      visual.boxH = h;
      const hw = w * 0.5;
      const hh = h * 0.5;
      const roleH = isHorizontalTop ? Math.round(h * 0.46) : h - w;
      const cut = isHorizontalTop ? 5 : Math.max(5, Math.min(9, Math.round(w * 0.10)));

      // Faction-material artifact semantics:
      // - Rival (offset 3): deep cinnabar lacquer + crimson-gold double border
      // - Ally / Self (0, 2, 4): pine-jade / warm Xuan-gold brocade
      // - Flank Enemy (1, 5): muted ink-slate + iron-bronze border
      const isRival = offset === 3;
      const isAlly = offset === 0 || offset === 2 || offset === 4;

      const bgFill = isRival
        ? day
          ? 0xf4e8dc
          : 0x1e0e0e
        : day
          ? 0xf5eedf
          : 0x0a2526;
      const roleFill = isActive
        ? 0xd5a253
        : isRival
          ? day
            ? 0x7a2119
            : 0x5a1914
          : isAlly
            ? isPlayed
              ? day
                ? 0xe2c794
                : 0x16413d
              : day
                ? 0xeae0c8
                : 0x0f3633
            : isPlayed
              ? day
                ? 0xd7ccb5
                : 0x1c3136
              : day
                ? 0xddd4c1
                : 0x142428;
      const borderColor = isActive
        ? 0xfff0c4
        : isDuelAttacker
          ? day
            ? 0xb83324
            : 0xe8644e
          : isRival
            ? day
              ? 0x9c2b1e
              : 0xd9614c
            : isAlly
              ? day
                ? 0xa87c36
                : 0xd5a253
              : day
                ? 0x7b8882
                : 0x7b9894;
      const borderW = isActive ? 2.2 : isDuelAttacker ? 1.9 : isPlayed || isRival ? 1.5 : 1.05;

      visual.frame.clear();
      drawChamferedPlaque(
        visual.frame,
        -hw,
        -hh,
        w,
        h,
        cut,
        bgFill,
        0.96,
        borderColor,
        borderW,
        isActive || isDuelAttacker ? 1 : isPlayed || isRival ? 0.94 : 0.72,
        isActive ? 0xfff8de : isDuelAttacker || isRival ? 0xf2ca7e : 0xd5a253,
        isActive ? 0.56 : isDuelAttacker ? 0.48 : 0.24
      );
      if (isDuelAttacker && !isActive) {
        visual.frame
          .poly(chamferedPoints(-hw - 2.5, -hh - 2.5, w + 5, h + 5, cut + 1.5))
          .stroke({ width: 1.0, color: 0xf2ca7e, alpha: 0.74 });
      }

      if (isHorizontalTop) {
        const av = h - 4;
        visual.avatar.texture = getAvatarTexture(avatars[seatIndex] ?? seatIndex);
        visual.avatar.position.set(-hw + 2, -hh + 2);
        visual.avatar.width = av;
        visual.avatar.height = av;
        visual.avatar.alpha = isActive || isPlayed || activeSeat === null ? 1 : 0.86;

        const splitX = -hw + av + 3;
        const splitY = hh - roleH;
        const bCut = Math.max(3, cut - 1);
        const rightW = hw - 1.5 - splitX;
        visual.frame
          .poly([
            splitX, splitY,
            hw - 1.5, splitY,
            hw - 1.5, hh - bCut,
            hw - bCut, hh - 1.5,
            splitX, hh - 1.5,
          ])
          .fill({ color: roleFill, alpha: 0.98 });
        visual.frame
          .moveTo(splitX, -hh + 2)
          .lineTo(splitX, hh - 2)
          .moveTo(splitX, splitY)
          .lineTo(hw - 2, splitY)
          .stroke({ width: 0.9, color: isRival ? 0xe5b864 : 0xd5a253, alpha: 0.62 });
        visual.nameBg.clear();

        const hasPointSeal = showPoint && !seat.finishRank && (seat.openedPoint || seat.forfeitedPoint);
        const rawName = tableName(seat);
        const displayName = isMixedRoom && seat.isBot && offset !== 0 ? `${rawName}·AI` : rawName;
        visual.nameText.text = displayName.length > 6 ? displayName.slice(0, 5) + '…' : displayName;
        visual.nameText.style.fontSize = 11;
        visual.nameText.style.fill = day ? 0x1b2b29 : 0xf6efe0;
        visual.nameText.position.set(
          splitX + (hasPointSeal ? (rightW - 14) * 0.5 : rightW * 0.5),
          -hh + (h - roleH) * 0.5
        );

        visual.roleText.style.fontSize = 10;
        visual.roleText.style.fill = isActive ? 0x241504 : isRival ? 0xffecc8 : day ? 0x6b4514 : 0xf2ca7e;
        visual.roleText.position.set(splitX + rightW * 0.5, hh - roleH * 0.5);
      } else {
        visual.avatar.texture = getAvatarTexture(avatars[seatIndex] ?? seatIndex);
        visual.avatar.position.set(-hw + 2, -hh + 2);
        visual.avatar.width = w - 4;
        visual.avatar.height = w - 4;
        visual.avatar.alpha = isActive || isPlayed || activeSeat === null ? 1 : 0.84;

        // Bottom chamfered faction title-slip
        const bCut = Math.max(3, cut - 1);
        visual.frame
          .poly([
            -hw + 1.5, hh - roleH,
            hw - 1.5, hh - roleH,
            hw - 1.5, hh - bCut,
            hw - bCut, hh - 1.5,
            -hw + bCut, hh - 1.5,
            -hw + 1.5, hh - bCut,
          ])
          .fill({ color: roleFill, alpha: 0.98 });
        // Delicate bronze rule separating portrait & title-slip
        visual.frame
          .moveTo(-hw + 3, hh - roleH)
          .lineTo(hw - 3, hh - roleH)
          .stroke({ width: 0.9, color: isRival ? 0xe5b864 : 0xd5a253, alpha: 0.65 });

        const nameStripH = Math.max(14, Math.round(w * 0.23));
        visual.nameBg.clear();
        visual.nameBg
          .rect(-hw + 2, hh - roleH - nameStripH, w - 4, nameStripH)
          .fill({ color: day ? 0xf6efe0 : 0x071b1c, alpha: 0.86 });

        const rawName = tableName(seat);
        const displayName = isMixedRoom && seat.isBot && offset !== 0 ? `${rawName}·AI` : rawName;
        visual.nameText.text = displayName.length > 6 ? displayName.slice(0, 5) + '…' : displayName;
        visual.nameText.style.fontSize = Math.max(9.5, Math.min(13, Math.round(w * 0.145)));
        visual.nameText.style.fill = day ? 0x162b2a : 0xf6efe0;
        visual.nameText.position.set(0, hh - roleH - nameStripH * 0.5);

        visual.roleText.style.fontSize = Math.max(9, Math.min(11.5, Math.round(w * 0.13)));
        visual.roleText.style.fill = isActive
          ? 0x241504
          : isRival
            ? 0xffecc8
            : isAlly
              ? day
                ? 0x6f4411
                : 0xf2ca7e
              : day
                ? 0x3b4d49
                : 0xc8d8d2;
        visual.roleText.position.set(0, hh - roleH * 0.5);
      }

      if (isPlayed && !isActive) {
        visual.frame
          .rect(-hw + cut + 4, -hh - 1, w - (cut + 4) * 2, 2.5)
          .fill({ color: 0xf2ca7e, alpha: 0.95 });
      }

      // Authentic Cinnabar Seal Stamp for openedPoint (`[开]`) / Charcoal Seal (`[弃]`)
      // Eliminates noisy grey `未` sticker boxes when unopened (whisper-subtle blind deboss frame only)
      visual.pointBg.clear();
      if (showPoint && !seat.finishRank) {
        const sealSz = isHorizontalTop ? 14 : 16;
        const sx = hw - sealSz - 3;
        const sy = -hh + 3;
        if (seat.openedPoint || seat.forfeitedPoint) {
          const isOpen = seat.openedPoint;
          visual.pointBg
            .rect(sx, sy, sealSz, sealSz)
            .fill({ color: isOpen ? 0xb83324 : 0x2c2624, alpha: 0.96 })
            .stroke({ width: 1.1, color: isOpen ? 0xfff0cc : 0x9aa39e, alpha: 0.92 });
          visual.pointBg
            .rect(sx + 1.8, sy + 1.8, sealSz - 3.6, sealSz - 3.6)
            .stroke({ width: 0.6, color: isOpen ? 0xfff0cc : 0x9aa39e, alpha: 0.55 });
          visual.pointText.text = isOpen ? '开' : '弃';
          visual.pointText.style.fontSize = isHorizontalTop ? 9.5 : 10.5;
          visual.pointText.style.fill = isOpen ? 0xfff6e3 : 0xd6d9d6;
          visual.pointText.position.set(sx + sealSz * 0.5, sy + sealSz * 0.5);
          visual.pointText.visible = true;
        } else {
          visual.pointText.visible = false;
        }
      } else {
        visual.pointText.visible = false;
      }

      // Top callout badge cleanly separated above frame (chamfered bronze/cinnabar slip)
      const selfPassBadge =
        offset === 0 && !isActive && !isPlayed && !!seat.lastActionLabel && !seat.lastPlayedCards.length
          ? seat.lastActionLabel === '让牌'
            ? '我让牌'
            : '我过'
          : '';
      const badgeLabel = seat.finishRank
        ? RANK_LABELS[seat.finishRank]
        : cue
          ? cue
          : seat.burningActive
            ? '烧牌中'
            : offset !== 0 && !seat.connected && !seat.isBot
              ? '离线'
              : offset !== 0 && seat.trustee
                ? '托管'
                : seat.exemptBieSan && !seat.finishRank
                  ? '免憋'
                  : selfPassBadge;
      visual.badgeGroup.visible = !!badgeLabel;
      if (badgeLabel) {
        const isHot = seat.finishRank === 1 || side === 'attack' || seat.burningActive;
        const isMuted = badgeLabel === '离线' || badgeLabel === '我过' || badgeLabel === '我让牌';
        const bw = Math.max(36, badgeLabel.length * 12 + 14);
        visual.badgeBg.clear();
        drawChamferedPlaque(
          visual.badgeBg,
          -bw / 2,
          -9,
          bw,
          18,
          4,
          isHot ? 0xb83324 : isActive ? 0xffe39b : isMuted ? (day ? 0xe8e0cf : 0x132628) : day ? 0xf6efe0 : 0x0b2627,
          isMuted ? 0.92 : 0.98,
          isHot ? 0xf2ca7e : isMuted ? 0x8f9d96 : 0xd5a253,
          1.1,
          0.92
        );
        visual.badgeText.text = badgeLabel;
        visual.badgeText.style.fill = isHot
          ? 0xfff8e6
          : isActive
            ? 0x241504
            : isMuted
              ? day
                ? 0x3b4d49
                : 0xc2d2cc
              : day
                ? 0x142a29
                : 0xf6efe0;
        visual.badgeGroup.position.set(0, -hh - 10);
      }

      const showClock = isActive && view.deadlineMs !== null;
      const showThinking = isActive && view.deadlineMs === null && (seat.isBot || seat.trustee || !seat.connected);
      visual.clockBg.visible = showClock;
      visual.clockText.visible = showClock;
      visual.thinkingDots.visible = showThinking;
      if (!isActive) visual.progressRing.clear();

      if (triggerFresh && freshMarks) {
        const ink = seatInk(freshMarks.marks, seatIndex);
        if (ink) this.triggerStamp(offset, ink.main, ink.seal);
      }

      this.syncTrickTrail(visual, previousPlays, seat, isActive, isPlayed, metrics, day);
    }
  }

  /**
   * Renders a crisp Song-woodblock trick-trail chip beside each acted seat so players
   * can immediately read "who just played what / who passed" even on 320px phones.
   */
  private syncTrickTrail(
    visual: SeatVisual,
    previousPlays: readonly TrickPlayView[],
    seat: PublicSeatState,
    isActive: boolean,
    isPlayed: boolean,
    metrics: TableMetrics,
    day: boolean
  ) {
    const entries = isPlayed
      ? []
      : previousPlays
          .map((play, idx) => ({ play, idx }))
          .filter(e => e.play.seat === seat.seat);
    const latest = entries.at(-1);
    const showPassChip =
      visual.offset !== 0 && !isActive && !isPlayed && !latest && !!seat.lastActionLabel && !seat.lastPlayedCards.length;
    const key = latest
      ? `p:${latest.idx}:${latest.play.cards.map(c => c.id).join(',')}:${day}:${metrics.portrait}:${metrics.compact}:${visual.boxW}`
      : showPassChip
        ? `r:${seat.lastActionLabel}:${day}:${metrics.portrait}:${metrics.compact}:${visual.boxW}`
        : '';

    if (key === visual.lastHistoryKey) return;
    visual.lastHistoryKey = key;
    visual.historyLayer.removeChildren().forEach(c => c.destroy());
    if (!key || visual.offset === 0) return;

    const dirX = visual.offset === 1 || visual.offset === 2 ? 1 : visual.offset === 4 || visual.offset === 5 ? -1 : 1;
    const halfW = visual.boxW * 0.5;
    const narrowPortrait = metrics.portrait && metrics.width <= 400;
    const gapX = narrowPortrait ? 5 : 7;

    if (showPassChip) {
      const label = seat.lastActionLabel!;
      const chipW = Math.max(30, label.length * 11 + 14);
      const cx = dirX > 0 ? halfW + gapX + chipW * 0.5 : -halfW - gapX - chipW * 0.5;
      const cy = narrowPortrait && visual.offset === 3 ? -visual.boxH * 0.22 : 0;
      const bg = new Graphics();
      drawChamferedPlaque(
        bg,
        cx - chipW * 0.5,
        cy - 10,
        chipW,
        20,
        4,
        day ? 0xf6efe0 : 0x092224,
        0.74,
        day ? 0xa87c36 : 0xd5a253,
        0.95,
        0.48
      );
      const txt = new Text({
        text: label,
        style: new TextStyle({
          fontFamily: SERIF_FONT,
          fontSize: 11,
          fontWeight: '700',
          fill: day ? 0x3b5650 : 0xb4cdc5,
        }),
      });
      txt.anchor.set(0.5);
      txt.position.set(cx, cy);
      visual.historyLayer.addChild(bg, txt);
      return;
    }

    if (!latest) return;
    const summary = summarizeTrickPlay(latest.play);
    const hot = latest.play.isBurn || latest.play.isGouji;
    const chipW = Math.max(42, summary.length * 7.4 + 14);
    const chipH = 20;
    const chipX =
      visual.offset === 3
        ? halfW + gapX + chipW * 0.5
        : dirX > 0
          ? halfW + gapX + chipW * 0.5
          : -halfW - gapX - chipW * 0.5;
    // Separate offset 3 (top) and offset 4 (upper-right) vertically on 320px phones so chips never crowd
    const chipY = narrowPortrait
      ? visual.offset === 3
        ? -visual.boxH * 0.24
        : visual.offset === 2 || visual.offset === 4
          ? 12
          : 0
      : 0;
    const bg = new Graphics();
    drawChamferedPlaque(
      bg,
      chipX - chipW * 0.5,
      chipY - chipH * 0.5,
      chipW,
      chipH,
      4,
      hot ? (latest.play.isBurn ? 0x9c2b1e : day ? 0xe6d4ae : 0x163934) : day ? 0xf6efe0 : 0x092224,
      hot ? 0.90 : 0.76,
      hot ? 0xf2ca7e : day ? 0xa87c36 : 0xd5a253,
      1.0,
      hot ? 0.80 : 0.50
    );
    // Vertical bamboo-slip accent bar
    const barX = dirX > 0 ? chipX - chipW * 0.5 + 3.5 : chipX + chipW * 0.5 - 5.5;
    bg.rect(barX, chipY - 5.5, 2, 11).fill({ color: latest.play.isBurn ? 0xffd680 : 0xb83324, alpha: hot ? 0.9 : 0.55 });
    const txt = new Text({
      text: summary,
      style: new TextStyle({
        fontFamily: SERIF_FONT,
        fontSize: 10.5,
        fontWeight: '700',
        fill: latest.play.isBurn ? 0xf6efe0 : day ? 0x1c3a3a : 0xe4d5b0,
      }),
    });
    txt.anchor.set(0.5);
    if (txt.width > chipW - 10) txt.width = chipW - 10;
    txt.position.set(chipX, chipY);
    visual.historyLayer.addChild(bg, txt);
  }

  update(dt: number, motion: boolean) {
    const safeDt = Math.min(dt, 0.06);
    this.time += safeDt;
    const lerp = motion ? 1 - Math.exp(-12 * safeDt) : 1;

    for (const s of this.seats) {
      s.scaleCur += (s.scaleTarget - s.scaleCur) * lerp;
      s.cardGroup.scale.set(s.scaleCur);

      const hw = s.boxW * 0.5;
      const hh = s.boxH * 0.5;

      if (this.activeOffset === s.offset && this.activeDeadline !== null) {
        const remMs = Math.max(0, this.activeDeadline - Date.now());
        const sec = Math.ceil(remMs / 1000);
        const urgent = sec <= 10;
        s.clockText.text = `${sec}`;
        s.clockText.style.fill = urgent ? 0xfff6e3 : 0xf2ca7e;
        s.clockBg.clear();
        drawChamferedPlaque(
          s.clockBg,
          -hw + 3,
          -hh + 3,
          24,
          16,
          3.5,
          urgent ? 0xb83324 : 0x0c2627,
          0.96,
          urgent ? 0xffe4a8 : 0xd5a253,
          1.0,
          0.92
        );
        s.clockText.position.set(-hw + 15, -hh + 11);

        const ratio = Math.max(0, Math.min(1, remMs / 60000));
        const cut = Math.max(5, Math.min(9, Math.round(s.boxW * 0.10)));
        s.progressRing.clear();
        drawOctagonPerimeterProgress(s.progressRing, hw + 0.8, hh + 0.8, cut, ratio, urgent ? 0xd94e3b : 0xf2ca7e, 1.8);
      } else if (s.thinkingDots.visible) {
        s.thinkingDots.clear();
        drawChamferedPlaque(s.thinkingDots, -hw + 3, -hh + 3, 28, 15, 3, 0x0b2627, 0.94, 0xd5a253, 0.85, 0.72);
        for (let i = 0; i < 3; i++) {
          const phase = motion ? Math.sin(this.time * 5.2 - i * 0.8) : 0;
          const lift = Math.max(0, phase) * 2.2;
          const dx = -hw + 10 + i * 7;
          const dy = -hh + 10.5 - lift;
          s.thinkingDots
            .poly([dx, dy - 2.3, dx + 2.3, dy, dx, dy + 2.3, dx - 2.3, dy])
            .fill({ color: 0xf2ca7e, alpha: 0.52 + Math.max(0, phase) * 0.48 });
        }
      }

      if (s.passAge < s.passDuration) {
        s.passAge += safeDt;
        const p = Math.min(1, s.passAge / s.passDuration);
        const yOff = s.offset === 3 ? this.seatH * 0.5 + 16 : -this.seatH * 0.5 - 16;
        const floatY = p < 0.25 ? 8 * (1 - p / 0.25) : p > 0.72 ? -8 * ((p - 0.72) / 0.28) : 0;
        s.passGroup.position.set(0, yOff + floatY);
        s.passGroup.alpha = p < 0.2 ? p / 0.2 : p > 0.72 ? Math.max(0, 1 - (p - 0.72) / 0.28) : 1;
        s.passGroup.scale.set(p < 0.2 ? 0.85 + (p / 0.2) * 0.18 : 1);
      } else {
        s.passGroup.alpha = 0;
      }

      if (s.stampAge < s.stampDuration) {
        s.stampAge += safeDt;
        const p = Math.min(1, s.stampAge / s.stampDuration);
        const sc =
          p < 0.13
            ? 1.38 - 0.42 * (1 - Math.pow(1 - p / 0.13, 3))
            : p < 0.24
              ? 0.96 + 0.04 * ((p - 0.13) / 0.11)
              : 1;
        s.stampGroup.scale.set(sc);
        s.stampGroup.alpha = p < 0.10 ? p / 0.10 : p > 0.74 ? Math.max(0, 1 - (p - 0.74) / 0.26) : 1;
        s.stampGroup.position.set(0, -6);
        if (motion && s.stampAge < 0.46) {
          const hp = s.stampAge / 0.46;
          s.stampGlow.visible = true;
          s.stampGlow.alpha = (1 - hp) * 0.42;
          s.stampGlow.scale.set(0.85 + hp * 0.35);
        } else {
          s.stampGlow.visible = false;
        }
      } else {
        s.stampGlow.visible = false;
        s.stampGroup.alpha = 0;
      }
    }
  }
}

interface CardFlight {
  sprite: Sprite;
  shadow: Graphics;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromScale: number;
  toScale: number;
  toW: number;
  toH: number;
  tilt: number;
  lift: number;
  delay: number;
  age: number;
  duration: number;
  outgoing: boolean;
  press?: number;
  onLand?: () => void;
  landed: boolean;
}

interface Ember {
  sp: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseScale: number;
  spin: number;
  age: number;
  life: number;
}

export class PixiTrickLayer {
  readonly root = new Container();
  private readonly inkLayer = new Container();
  private readonly burnSweep = new Sprite(Texture.EMPTY);
  private readonly outgoingLayer = new Container();
  private readonly cardsLayer = new Container();
  private readonly phaseGroup = new Container();
  private readonly phaseBg = new Graphics();
  private readonly phaseSealBg = new Graphics();
  private readonly phaseSealText = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: KAI_FONT,
      fontSize: 13,
      fontWeight: '800',
      fill: 0xfff6e3,
    }),
  });
  private readonly phaseTitle = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: SERIF_FONT,
      fontSize: 14,
      fontWeight: '700',
      fill: 0xf6efe0,
    }),
  });
  private readonly phaseSub = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: SERIF_FONT,
      fontSize: 11.5,
      fontWeight: '600',
      fill: 0xd5a253,
    }),
  });
  private readonly ownerGroup = new Container();
  private readonly ownerBg = new Graphics();
  private readonly ownerAvatar = new Sprite();
  private readonly ownerText = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: SERIF_FONT,
      fontSize: 13,
      fontWeight: '700',
      fill: 0xf6efe0,
    }),
  });
  private readonly ownerSealText = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: KAI_FONT,
      fontSize: 10.5,
      fontWeight: '800',
      fill: 0xfff6e3,
    }),
  });
  private readonly ownerArrow = new Graphics();
  private readonly emberLayer = new Container();

  private flights: CardFlight[] = [];
  private embers: Ember[] = [];
  private liveSprites: { id: number; sprite: Sprite; shadow: Graphics; x: number; y: number; w: number; h: number }[] = [];
  private lastPlayKey = '';
  private lastOwnerOffset = -1;
  private arrowAngle = 0;
  private targetArrowAngle = 0;
  private burnAge = 99;
  private burnDuration = 0.74;
  private burnCounter = false;
  private shadowDx = 2;
  private cardsBox: RectBox | null = null;
  private plaqueBox: RectBox | null = null;

  constructor() {
    this.burnSweep.anchor.set(0.5);
    this.burnSweep.visible = false;
    this.phaseSealText.anchor.set(0.5);
    this.phaseTitle.anchor.set(0, 0.5);
    this.phaseSub.anchor.set(0.5, 0.5);
    this.phaseGroup.addChild(this.phaseBg, this.phaseSealBg, this.phaseSealText, this.phaseTitle, this.phaseSub);
    this.phaseGroup.visible = false;
    this.ownerSealText.anchor.set(0.5);
    // Slender Song bronze compass-needle ("司南铜针") replacing generic GPS arrow
    this.ownerArrow
      .poly([0, -6.5, 2.5, 0.5, 0, -0.8, -2.5, 0.5])
      .fill(0xf2ca7e)
      .poly([0, -0.8, 1.3, 4.6, 0, 3.2, -1.3, 4.6])
      .fill({ color: 0xd5a253, alpha: 0.72 });
    this.ownerGroup.addChild(this.ownerBg, this.ownerAvatar, this.ownerText, this.ownerSealText, this.ownerArrow);
    this.inkLayer.addChild(this.burnSweep);
    this.root.addChild(this.inkLayer, this.outgoingLayer, this.cardsLayer, this.phaseGroup, this.ownerGroup, this.emberLayer);
  }

  getTrickBoxes(): { cards: RectBox | null; plaque: RectBox | null; maxShadowOvershootPx: number } {
    let maxShadowOvershootPx = 0;
    for (const entry of this.liveSprites) {
      if (this.flights.some(f => f.sprite === entry.sprite)) continue;
      const overshoot = Math.max(0, entry.shadow.width - entry.sprite.width, entry.shadow.height - entry.sprite.height);
      if (overshoot > maxShadowOvershootPx) maxShadowOvershootPx = overshoot;
    }
    return { cards: this.cardsBox, plaque: this.plaqueBox, maxShadowOvershootPx: +maxShadowOvershootPx.toFixed(1) };
  }

  get activeFlightCount() {
    return this.flights.length;
  }

  get visibleCardCount() {
    return this.liveSprites.length;
  }

  get hasActiveMotion(): boolean {
    return (
      this.flights.length > 0 ||
      this.embers.length > 0 ||
      this.burnAge < this.burnDuration ||
      Math.abs(this.targetArrowAngle - this.arrowAngle) > 0.008
    );
  }

  sync(
    view: PlayerTableView,
    metrics: TableMetrics,
    avatars: readonly number[],
    day: boolean,
    motion: boolean,
    isContinuousMove: boolean,
    counterBurn: boolean,
    handOriginLookup: (cardId: number) => { x: number; y: number } | null,
    onImpact: (x: number, y: number, color: number) => void
  ) {
    const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
    if (view.phase === 'TRIBUTING' || view.phase === 'RETURNING_TRIB') {
      this.clearLive(motion, null);
      this.ownerGroup.visible = false;
      this.cardsBox = null;
      this.lastPlayKey = '';
      this.syncPhaseDecree(view, metrics, day);
      return;
    }
    this.phaseGroup.visible = false;
    if (!last || view.phase !== 'PLAYING') {
      const winner = this.lastOwnerOffset >= 0 ? metrics.seatPos[this.lastOwnerOffset] : null;
      this.clearLive(motion && view.phase === 'PLAYING', winner ?? null);
      this.ownerGroup.visible = false;
      this.cardsBox = null;
      this.plaqueBox = null;
      this.lastPlayKey = '';
      return;
    }

    const playKey = `${view.matchId}:${last.seat}:${last.cards.map(c => c.id).join('-')}`;
    const ownerOffset = (last.seat - view.viewerSeat + 6) % 6;
    const ownerSeat = view.seats[last.seat]!;
    const { x: cx, y: cy, maxW, maxH } = metrics.trickCenter;
    this.shadowDx = day ? -2.5 : 3;

    const pillH = metrics.compact ? 21 : metrics.portrait ? 24 : 28;
    const plaqueGap = metrics.compact ? 5 : 8;
    const count = last.cards.length;
    const cols = Math.min(8, count);
    const rows = Math.ceil(count / cols);
    const stepRatio = count >= 7 ? 0.52 : count >= 5 ? 0.68 : 0.94;
    const availCardsH = Math.max(40, maxH - pillH - plaqueGap - (rows - 1) * 4);
    const cardW = Math.max(
      26,
      Math.min(
        metrics.portrait ? 58 : metrics.compact ? 64 : 88,
        maxW / (1 + (cols - 1) * stepRatio),
        availCardsH / rows / 1.42
      )
    );
    const cardH = Math.round(cardW * 1.42);
    const step = cardW * stepRatio;
    const totalH = rows * cardH + (rows - 1) * 4;
    const blockH = totalH + plaqueGap + pillH;
    const topY = cy - blockH * 0.5;
    const maxRowW = cardW + (cols - 1) * step;
    this.cardsBox = { x: cx - maxRowW * 0.5, y: topY, width: maxRowW, height: totalH };

    if (playKey !== this.lastPlayKey) {
      const prevOwnerPos = this.lastOwnerOffset >= 0 ? metrics.seatPos[this.lastOwnerOffset]! : null;
      this.clearLive(motion && isContinuousMove, prevOwnerPos);

      this.lastPlayKey = playKey;
      this.lastOwnerOffset = ownerOffset;
      const seatPos = metrics.seatPos[ownerOffset]!;

      const feel = landing(last.cards, last.isBurn);
      let impactTriggered = false;
      const fireImpact = () => {
        if (impactTriggered) return;
        impactTriggered = true;
        onImpact(cx, cy - 8, last.isBurn ? 0xd94e3b : last.isGouji ? 0xf2ca7e : 0xd5a253);
        if (motion && isContinuousMove && last.isGouji && !last.isBurn) {
          this.spawnGoujiSparks(cx, cy - 8);
        }
      };

      for (let i = 0; i < count; i++) {
        const card = last.cards[i]!;
        const r = Math.floor(i / cols);
        const c = i % cols;
        const rowCols = r === rows - 1 ? count - r * cols : cols;
        const rowW = cardW + (rowCols - 1) * step;
        const tx = cx - rowW * 0.5 + c * step + cardW * 0.5;
        const ty = topY + r * (cardH + 4) + cardH * 0.5;

        const cardRadius = Math.max(3, Math.round(cardW * (15 / 210)));
        const shadow = new Graphics();
        shadow
          .roundRect(-cardW * 0.46, -cardH * 0.46, cardW * 0.92, cardH * 0.92, cardRadius)
          .fill({ color: 0x031416, alpha: 0.22 });
        const sp = new Sprite(getCardTexture(card.rank, card.suit));
        sp.anchor.set(0.5);
        sp.width = cardW;
        sp.height = cardH;
        this.cardsLayer.addChild(shadow, sp);
        this.liveSprites.push({ id: card.id, sprite: sp, shadow, x: tx, y: ty, w: cardW, h: cardH });

        if (motion && isContinuousMove) {
          const handPt = ownerOffset === 0 ? handOriginLookup(card.id) : null;
          const fx = handPt ? handPt.x : seatPos.x;
          const fy = handPt ? handPt.y : seatPos.y;
          sp.position.set(fx, fy);
          shadow.position.set(fx + 2, fy + 5);
          this.flights.push({
            sprite: sp,
            shadow,
            fromX: fx,
            fromY: fy,
            toX: tx,
            toY: ty,
            fromScale: ownerOffset === 0 ? 0.92 : 0.54,
            toScale: 1,
            toW: cardW,
            toH: cardH,
            tilt: Math.sign(fx - tx) * (last.isBurn ? 0.19 : 0.09) + (c - (rowCols - 1) * 0.5) * 0.02,
            lift: Math.min(38, cardH * feel.arc),
            delay: feel.spread * i / Math.max(1, count - 1),
            press: feel.press,
            age: 0,
            duration: feel.duration,
            outgoing: false,
            onLand: i === 0 ? fireImpact : undefined,
            landed: false,
          });
        } else {
          sp.position.set(tx, ty);
          shadow.position.set(tx + this.shadowDx, ty + 4.5);
        }
      }

      if (motion && isContinuousMove && last.isBurn) {
        this.burnAge = 0;
        this.burnCounter = counterBurn;
        this.spawnBurnEmbers(cx, cy - 8);
      }
    } else {
      for (let i = 0; i < this.liveSprites.length; i++) {
        const entry = this.liveSprites[i]!;
        const r = Math.floor(i / cols);
        const c = i % cols;
        const rowCols = r === rows - 1 ? count - r * cols : cols;
        const rowW = cardW + (rowCols - 1) * step;
        const tx = cx - rowW * 0.5 + c * step + cardW * 0.5;
        const ty = topY + r * (cardH + 4) + cardH * 0.5;
        const sizeChanged = Math.abs(entry.w - cardW) > 0.2 || Math.abs(entry.h - cardH) > 0.2;
        entry.x = tx;
        entry.y = ty;
        entry.w = cardW;
        entry.h = cardH;
        if (sizeChanged) {
          const cardRadius = Math.max(3, Math.round(cardW * (15 / 210)));
          entry.shadow
            .clear()
            .roundRect(-cardW * 0.46, -cardH * 0.46, cardW * 0.92, cardH * 0.92, cardRadius)
            .fill({ color: 0x031416, alpha: 0.22 });
        }
        const inFlight = this.flights.find(f => f.sprite === entry.sprite);
        if (inFlight) {
          inFlight.toX = tx;
          inFlight.toY = ty;
          inFlight.toW = cardW;
          inFlight.toH = cardH;
        } else {
          entry.sprite.position.set(tx, ty);
          entry.sprite.width = cardW;
          entry.sprite.height = cardH;
          entry.shadow.position.set(tx + this.shadowDx, ty + 4.5);
        }
      }
    }

    this.ownerGroup.visible = true;
    const who = last.seat === view.viewerSeat ? '我' : tableName(ownerSeat);
    const basePattern = trickCardLabel(last.cards);
    const label = basePattern ? `${who} · ${basePattern}` : who;
    const sealChar = last.isBurn ? '烧' : last.isGouji ? '够' : '';
    this.ownerText.text = label;
    this.ownerText.style.fontSize = metrics.compact ? 11.5 : 13;
    this.ownerText.style.fill = last.isBurn ? 0xfff5e4 : day ? 0x162b2a : 0xf6efe0;
    const av = pillH - 6;
    const showArrow = last.seat !== view.viewerSeat;
    const sealExtra = sealChar ? 20 : 0;
    this.ownerText.scale.x = 1;
    const textW = Math.min(148, this.ownerText.width);
    if (this.ownerText.width > textW) this.ownerText.width = textW;
    const pillW = av + textW + sealExtra + (showArrow ? 34 : 22);
    this.ownerBg.clear();
    drawChamferedPlaque(
      this.ownerBg,
      -pillW / 2,
      -pillH / 2,
      pillW,
      pillH,
      5,
      last.isBurn ? 0x9c2b1e : day ? 0xf6efe0 : 0x0b2627,
      0.96,
      last.isBurn || last.isGouji ? 0xf2ca7e : day ? 0xa87c36 : 0xd5a253,
      last.isBurn || last.isGouji ? 1.5 : 1.2,
      0.94,
      last.isBurn ? 0xffdfa2 : 0xd5a253,
      0.32
    );

    // Subtle vertical bronze divider between portrait & title text
    const divX = -pillW / 2 + av + 7.5;
    this.ownerBg
      .moveTo(divX, -pillH * 0.28)
      .lineTo(divX, pillH * 0.28)
      .stroke({ width: 0.9, color: 0xd5a253, alpha: 0.55 });

    // Mini cinnabar seal emblem when play is Gouji or Burn
    if (sealChar) {
      const sz = pillH - 8;
      const sx = -pillW / 2 + av + 13 + textW + 4;
      const sy = -sz * 0.5;
      this.ownerBg
        .rect(sx, sy, sz, sz)
        .fill({ color: last.isBurn ? 0xffd678 : 0xb83324, alpha: 0.96 })
        .stroke({ width: 0.85, color: last.isBurn ? 0x5c1910 : 0xfff0cc, alpha: 0.92 });
      this.ownerSealText.visible = true;
      this.ownerSealText.text = sealChar;
      this.ownerSealText.style.fontSize = metrics.compact ? 9.5 : 10.5;
      this.ownerSealText.style.fill = last.isBurn ? 0x42150d : 0xfff6e3;
      this.ownerSealText.position.set(sx + sz * 0.5, 0);
    } else {
      this.ownerSealText.visible = false;
    }

    this.ownerAvatar.texture = getAvatarTexture(avatars[last.seat] ?? last.seat);
    this.ownerAvatar.width = av;
    this.ownerAvatar.height = av;
    this.ownerAvatar.position.set(-pillW / 2 + 4.5, -av / 2);

    this.ownerText.anchor.set(0, 0.5);
    this.ownerText.position.set(-pillW / 2 + av + 12, 0);

    const ownerY = topY + totalH + plaqueGap + pillH * 0.5;
    this.ownerGroup.position.set(cx, ownerY);
    this.plaqueBox = { x: cx - pillW * 0.5, y: ownerY - pillH * 0.5, width: pillW, height: pillH };

    this.ownerArrow.visible = showArrow;
    if (showArrow) {
      this.ownerArrow.position.set(pillW / 2 - 11, 0);
      const seatPos = metrics.seatPos[ownerOffset]!;
      const dx = seatPos.x - (cx + pillW / 2 - 11);
      const dy = seatPos.y - ownerY;
      let nextAngle = Math.atan2(dx, -dy);
      while (nextAngle - this.arrowAngle > Math.PI) nextAngle -= Math.PI * 2;
      while (nextAngle - this.arrowAngle < -Math.PI) nextAngle += Math.PI * 2;
      this.targetArrowAngle = nextAngle;
      if (!motion) this.arrowAngle = nextAngle;
    }
  }

  private syncPhaseDecree(view: PlayerTableView, metrics: TableMetrics, day: boolean) {
    const isTribute = view.phase === 'TRIBUTING';
    const pending = view.pendingTributes ?? [];
    const myPending = pending.filter(t => (isTribute ? t.fromSeat === view.viewerSeat : t.toSeat === view.viewerSeat));
    const sealChar = isTribute ? '贡' : '还';
    const title = isTribute
      ? myPending.length
        ? `请向${tableName(view.seats[myPending[0]!.toSeat]!)}进贡`
        : '进贡阶段 · 等待交贡'
      : myPending.length
        ? `请向${tableName(view.seats[myPending[0]!.fromSeat]!)}还贡`
        : '还贡阶段 · 等待还牌';
    const flows = pending
      .slice(0, 3)
      .map(t => `${tableName(view.seats[t.fromSeat]!)}→${tableName(view.seats[t.toSeat]!)}`)
      .join(' · ');
    const sub = flows || (isTribute ? '选一张最大牌（王或 2）交付' : '任选一张非大牌回赠');

    this.phaseSealText.text = sealChar;
    this.phaseTitle.text = title;
    this.phaseTitle.style.fontSize = metrics.compact ? 12.5 : 14;
    this.phaseTitle.style.fill = day ? 0x162b2a : 0xf6efe0;
    this.phaseSub.text = sub;
    this.phaseSub.style.fontSize = metrics.compact ? 10.5 : 11.5;
    this.phaseSub.style.fill = day ? 0x6b4514 : 0xe4c486;

    const sealSz = metrics.compact ? 20 : 24;
    const contentW = Math.max(sealSz + 10 + this.phaseTitle.width, this.phaseSub.width);
    const maxW = Math.min(metrics.trickCenter.maxW + 40, metrics.width - 28);
    const pw = Math.max(168, Math.min(maxW, contentW + 32));
    const ph = metrics.compact ? 48 : 58;

    this.phaseBg.clear();
    drawChamferedPlaque(
      this.phaseBg,
      -pw * 0.5,
      -ph * 0.5,
      pw,
      ph,
      7,
      day ? 0xf6efe0 : 0x0b2627,
      0.95,
      0xd5a253,
      1.35,
      0.92,
      day ? 0xa87c36 : 0xf2ca7e,
      0.34
    );

    const rowW = sealSz + 8 + this.phaseTitle.width;
    const rowStartX = -rowW * 0.5;
    const topRowY = -ph * 0.19;
    this.phaseSealBg.clear();
    this.phaseSealBg
      .rect(rowStartX, topRowY - sealSz * 0.5, sealSz, sealSz)
      .fill({ color: isTribute ? 0xb83324 : 0x0b524a, alpha: 0.96 })
      .stroke({ width: 1.0, color: 0xffe8ba, alpha: 0.92 });
    this.phaseSealText.position.set(rowStartX + sealSz * 0.5, topRowY);
    this.phaseTitle.position.set(rowStartX + sealSz + 8, topRowY);
    this.phaseSub.position.set(0, ph * 0.24);

    const cx = metrics.trickCenter.x;
    const cy = metrics.trickCenter.y;
    this.phaseGroup.position.set(cx, cy);
    this.phaseGroup.visible = true;
    this.plaqueBox = { x: cx - pw * 0.5, y: cy - ph * 0.5, width: pw, height: ph };
  }

  private clearLive(animateSweep: boolean, dest: { x: number; y: number } | null) {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      if (!this.flights[i]!.outgoing) this.flights.splice(i, 1);
    }

    for (const entry of this.liveSprites) {
      if (animateSweep && dest) {
        this.cardsLayer.removeChild(entry.sprite);
        this.cardsLayer.removeChild(entry.shadow);
        entry.shadow.destroy();
        this.outgoingLayer.addChild(entry.sprite);
        const dummyShadow = new Graphics();
        this.flights.push({
          sprite: entry.sprite,
          shadow: dummyShadow,
          fromX: entry.sprite.x,
          fromY: entry.sprite.y,
          toX: dest.x,
          toY: dest.y,
          fromScale: 1,
          toScale: 0.34,
          toW: entry.w,
          toH: entry.h,
          tilt: 0.08,
          lift: 14,
          delay: 0,
          age: 0,
          duration: 0.28,
          outgoing: true,
          landed: false,
        });
      } else {
        entry.sprite.destroy();
        entry.shadow.destroy();
      }
    }
    this.liveSprites = [];
  }

  private spawnGoujiSparks(cx: number, cy: number) {
    const tex = getPetalMoteTexture();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.38;
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      sp.tint = i % 2 ? 0xffe4a0 : 0xd5a253;
      const baseScale = 0.22 + (i % 2) * 0.08;
      sp.scale.set(baseScale);
      const sx = cx + Math.cos(ang) * 26;
      const sy = cy + Math.sin(ang) * 18;
      sp.position.set(sx, sy);
      this.emberLayer.addChild(sp);
      this.embers.push({
        sp,
        x: sx,
        y: sy,
        vx: Math.cos(ang) * (54 + (i % 3) * 16),
        vy: Math.sin(ang) * (38 + (i % 2) * 12) - 10,
        baseScale,
        spin: (i % 2 ? 1 : -1) * 1.4,
        age: 0,
        life: 0.46,
      });
    }
  }

  private spawnBurnEmbers(cx: number, cy: number) {
    const tex = getPetalMoteTexture();
    for (let i = 0; i < 14; i++) {
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      sp.tint = i % 2 ? 0xffd680 : 0xd94e3b;
      const baseScale = 0.2 + (i % 3) * 0.08;
      sp.scale.set(baseScale);
      const x = cx + (Math.random() - 0.5) * 140;
      const y = cy + (Math.random() - 0.5) * 44;
      sp.position.set(x, y);
      this.emberLayer.addChild(sp);
      this.embers.push({
        sp,
        x,
        y,
        vx: (Math.random() - 0.5) * 84,
        vy: -(40 + Math.random() * 78),
        baseScale,
        spin: (Math.random() - 0.5) * 3.0,
        age: 0,
        life: 0.55 + Math.random() * 0.35,
      });
    }
  }

  update(dt: number, metrics: TableMetrics, motion: boolean) {
    const safeDt = Math.min(dt, 0.06);

    const aLerp = motion ? 1 - Math.exp(-13 * safeDt) : 1;
    this.arrowAngle += (this.targetArrowAngle - this.arrowAngle) * aLerp;
    this.ownerArrow.rotation = this.arrowAngle;

    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i]!;
      if (motion && f.delay > 0) {
        f.delay -= safeDt;
        f.sprite.alpha = 0;
        f.shadow.alpha = 0;
        continue;
      }
      f.age += safeDt;
      const raw = motion ? Math.min(1, f.age / f.duration) : 1;
      const ease = 1 - Math.pow(1 - raw, 3.2);
      const arc = Math.sin(Math.min(1, raw / 0.82) * Math.PI) * f.lift;
      const x = f.fromX + (f.toX - f.fromX) * ease;
      const y = f.fromY + (f.toY - f.fromY) * ease - arc;
      // Subtle decisive table-landing micro-settle in the final 18% of flight
      const settle = !f.outgoing && raw > 0.82 ? 1 - Math.sin(((raw - 0.82) / 0.18) * Math.PI) * (f.press ?? 0.032) : 1;
      const sc = (f.fromScale + (f.toScale - f.fromScale) * ease) * settle;

      f.sprite.position.set(x, y);
      f.sprite.width = f.toW * sc;
      f.sprite.height = f.toH * sc;
      f.sprite.rotation = f.tilt * (1 - ease);
      f.sprite.alpha = f.outgoing ? Math.max(0, 1 - raw * 1.1) : Math.min(1, raw * 4.5);

      if (!f.outgoing) {
        f.shadow.position.set(x + this.shadowDx, y + 4.5 + arc * 0.4);
        f.shadow.scale.set(sc);
        f.shadow.alpha = f.sprite.alpha * 0.9;
      }

      if (raw >= LANDING_CONTACT && !f.landed) {
        f.landed = true;
        if (motion) f.onLand?.();
      }
      if (raw >= 1) {
        if (f.outgoing) {
          f.sprite.destroy();
          f.shadow.destroy();
        } else {
          f.sprite.position.set(f.toX, f.toY);
          f.sprite.width = f.toW;
          f.sprite.height = f.toH;
          f.sprite.rotation = 0;
          f.sprite.alpha = 1;
          f.shadow.position.set(f.toX + this.shadowDx, f.toY + 4.5);
          f.shadow.scale.set(1);
          f.shadow.alpha = 1;
        }
        this.flights.splice(i, 1);
      }
    }

    if (this.burnAge < this.burnDuration) {
      this.burnAge = motion ? this.burnAge + safeDt : this.burnDuration;
      const p = Math.min(1, this.burnAge / this.burnDuration);
      const sweep = Math.min(1, p / 0.34);
      const ease = 1 - Math.pow(1 - sweep, 3);
      const fade = p > 0.64 ? Math.max(0, 1 - (p - 0.64) / 0.36) : 1;
      const cx = metrics.trickCenter.x;
      const cy = metrics.trickCenter.y - 8;
      const targetW = Math.min(metrics.width * 0.72, 460);
      const targetH = targetW * (180 / 750);
      const dir = this.burnCounter ? -1 : 1;
      this.burnSweep.texture = getBurnSweepTexture();
      this.burnSweep.visible = true;
      this.burnSweep.position.set(cx + dir * (1 - ease) * -28, cy);
      this.burnSweep.width = targetW * (0.45 + 0.55 * ease);
      this.burnSweep.height = targetH * (0.76 + 0.24 * ease);
      this.burnSweep.scale.x = Math.abs(this.burnSweep.scale.x) * dir;
      this.burnSweep.rotation = dir * -0.05;
      this.burnSweep.alpha = fade * 0.92;
    } else {
      this.burnSweep.visible = false;
    }

    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i]!;
      e.age = motion ? e.age + safeDt : e.life;
      e.x += e.vx * safeDt;
      e.y += e.vy * safeDt;
      e.sp.position.set(e.x, e.y);
      e.sp.rotation += e.spin * safeDt;
      const remain = Math.max(0, 1 - e.age / e.life);
      e.sp.scale.set(e.baseScale * (0.5 + 0.5 * remain));
      e.sp.alpha = remain * 0.88;
      if (e.age >= e.life) {
        e.sp.destroy();
        this.embers.splice(i, 1);
      }
    }
  }
}

interface HandCardNode {
  card: Card;
  container: Container;
  sprite: Sprite;
  selectionRing: Graphics;
  followGlint: Graphics;
  shadow: Graphics;
  targetX: number;
  targetY: number;
  curX: number;
  curY: number;
  liftVelocity: number;
  curLift: number;
  baseLift: number;
  hoverLift: number;
  targetLift: number;
  cardW: number;
  cardH: number;
  row: number;
  order: number;
  locked: boolean;
  playable: boolean;
  dealDelay: number;
  dealAge: number;
  dealing: boolean;
}

export interface HandBoundsAudit {
  handCount: number;
  outsideCount: number;
  minExposedWidth: number;
  minExposedHeight: number;
  rows: number;
}

export class PixiHandLayer {
  readonly root = new Container();
  private readonly backDeck = new Container();
  private readonly cardLayer = new Container();
  private readonly nodes = new Map<number, HandCardNode>();
  private orderedNodes: HandCardNode[] = [];
  private exposedBoxes: ExposedCardBox[] = [];
  private cachedCenters = new Map<number, { x: number; y: number }>();
  private dealPackets: { sp: Sprite; fromX: number; fromY: number; toX: number; toY: number; delay: number; age: number }[] = [];
  private dealTimer = 0;
  private lastDealMatchId: string | null = null;
  private hoveredId: number | null = null;
  private boxesDirty = true;
  private day = true;
  private lastViewportKey = '';

  constructor() {
    this.root.addChild(this.cardLayer, this.backDeck);
  }

  get isDealing() {
    return this.dealTimer > 0;
  }

  get handCount() {
    return this.orderedNodes.length;
  }

  get hasActiveMotion(): boolean {
    if (this.dealTimer > 0 || this.dealPackets.length > 0) return true;
    for (const n of this.orderedNodes) {
      if (
        n.dealing || Math.abs(n.liftVelocity) > 4 ||
        Math.abs(n.curX - n.targetX) > 0.25 ||
        Math.abs(n.curY - n.targetY) > 0.25 ||
        Math.abs(n.curLift - n.targetLift) > 0.2
      ) {
        return true;
      }
    }
    return false;
  }

  setHovered(id: number | null) {
    if (id === this.hoveredId) return;
    const previous = this.hoveredId === null ? undefined : this.nodes.get(this.hoveredId);
    if (previous) previous.targetLift = previous.baseLift;
    this.hoveredId = id;
    const next = id === null ? undefined : this.nodes.get(id);
    if (next) next.targetLift = next.baseLift + next.hoverLift;
  }

  private ensureLiveBoxes() {
    if (!this.boxesDirty) return;
    this.boxesDirty = false;
    const rawBoxes: HandCardBox[] = [];
    this.cachedCenters.clear();
    for (const n of this.orderedNodes) {
      const liveX = n.curX - n.cardW * 0.5;
      const liveY = n.curY - n.curLift - n.cardH * 0.5;
      const baseY = n.targetY - n.cardH * 0.5;
      rawBoxes.push({
        id: n.card.id,
        rank: n.card.rank,
        row: n.row,
        order: n.order,
        x: liveX,
        y: liveY,
        baseY,
        lift: n.curLift,
        width: n.cardW,
        height: n.cardH,
        locked: n.locked,
      });
      this.cachedCenters.set(n.card.id, { x: n.curX, y: n.curY - n.curLift });
    }
    this.exposedBoxes = computeExposedHandBoxes(rawBoxes);
  }

  getCardCenter(cardId: number): { x: number; y: number } | null {
    this.ensureLiveBoxes();
    return this.cachedCenters.get(cardId) ?? null;
  }

  getExposedBoxes(): ExposedCardBox[] {
    this.ensureLiveBoxes();
    return this.exposedBoxes;
  }

  visibleCardPoints(): { id: number; rank: string; row: number; x: number; y: number }[] {
    this.ensureLiveBoxes();
    return this.exposedBoxes.map(b => ({
      id: b.id,
      rank: b.rank,
      row: b.row,
      x: b.visibleX,
      y: b.visibleY,
    }));
  }

  liftedCardPoints(): { id: number; rank: string; row: number; lift: number; x: number; y: number; topX: number; topY: number }[] {
    this.ensureLiveBoxes();
    return this.exposedBoxes.map(b => ({
      id: b.id,
      rank: b.rank,
      row: b.row,
      lift: +b.lift.toFixed(2),
      x: b.visibleX,
      y: b.visibleY,
      topX: b.topTapX,
      topY: b.topTapY,
    }));
  }

  rankVisiblePoints(rank: string): { id: number; x: number; y: number }[] {
    this.ensureLiveBoxes();
    return this.exposedBoxes
      .filter(b => b.rank === rank)
      .map(b => ({ id: b.id, x: b.visibleX, y: b.visibleY }));
  }

  getHandTopY(): number | null {
    this.ensureLiveBoxes();
    if (!this.exposedBoxes.length) return null;
    let minY = Infinity;
    for (const b of this.exposedBoxes) {
      if (b.y < minY) minY = b.y;
    }
    return Number.isFinite(minY) ? +minY.toFixed(1) : null;
  }

  inspectHandBounds(topH: number, vw: number, vh: number): HandBoundsAudit {
    this.ensureLiveBoxes();
    let outsideCount = 0;
    let minExposedWidth = Infinity;
    let minExposedHeight = Infinity;
    const rowSet = new Set<number>();
    for (const b of this.exposedBoxes) {
      rowSet.add(b.row);
      if (b.x < -0.5 || b.x + b.width > vw + 0.5 || b.y < topH - 0.5 || b.y + b.height > vh + 0.5) {
        outsideCount++;
      }
      if (b.exposedW < minExposedWidth) minExposedWidth = b.exposedW;
      if (b.exposedH < minExposedHeight) minExposedHeight = b.exposedH;
    }
    return {
      handCount: this.exposedBoxes.length,
      outsideCount,
      minExposedWidth: Number.isFinite(minExposedWidth) ? +minExposedWidth.toFixed(1) : 0,
      minExposedHeight: Number.isFinite(minExposedHeight) ? +minExposedHeight.toFixed(1) : 0,
      rows: rowSet.size,
    };
  }

  triggerDeal(metrics: TableMetrics, motion: boolean) {
    if (!motion || !this.orderedNodes.length) return;
    this.spawnDealPackets(metrics);
    const stepMs = Math.min(0.025, 0.84 / Math.max(1, this.orderedNodes.length - 1));
    for (let i = 0; i < this.orderedNodes.length; i++) {
      const n = this.orderedNodes[i]!;
      n.dealDelay = 0.26 + i * stepMs;
      n.dealAge = 0;
      n.dealing = true;
      n.container.alpha = 0;
    }
    this.dealTimer = 1.40;
    this.boxesDirty = true;
  }

  sync(
    view: PlayerTableView,
    metrics: TableMetrics,
    selectedIds: readonly number[],
    dealMatchId: string | null,
    motion: boolean,
    day = true
  ) {
    this.day = day;
    const finished = !!view.seats[view.viewerSeat].finishRank;
    if (finished || !view.myHand.length) {
      for (const n of this.nodes.values()) n.container.destroy({ children: true });
      this.nodes.clear();
      this.orderedNodes = [];
      this.exposedBoxes = [];
      this.boxesDirty = false;
      this.dealTimer = 0;
      return;
    }

    const columns = groupCards(view.myHand);
    const responses = quickFollows(view, columns);
    const following =
      !!view.currentTrick.lastPlay?.totalCount &&
      (view.allowedActions.includes('PLAY_CARDS') || view.allowedActions.includes('BURN_PLAY'));
    const selectedSet = new Set(selectedIds);
    const returning = view.phase === 'RETURNING_TRIB';
    const paying = view.phase === 'TRIBUTING';

    // Adaptive balanced row count:
    // - Narrow portrait (<= 420px) with 6-deck (> 36 cards): 4 rows (~12 cards/row) so every card stays wide & unclipped!
    // - Portrait otherwise: up to 3 rows; narrow landscape with > 36 cards: 3 rows; wide desktop: 2 rows.
    const desiredRows = metrics.portrait
      ? metrics.width <= 420 && view.myHand.length > 36
        ? 4
        : Math.min(3, Math.ceil(view.myHand.length / 12))
      : metrics.width < 700 && view.myHand.length > 36
        ? 3
        : Math.min(2, Math.ceil(view.myHand.length / 17));
    const rowCount = Math.max(1, Math.min(columns.length, desiredRows));
    const rows = splitBalancedRows(columns, rowCount);

    const { x: areaX, y: areaY, w: areaW, h: areaH } = metrics.handArea;
    const maxWAvail = Math.max(120, areaW - 6);
    const overlapRatio = rowCount >= 4 ? 0.48 : rowCount === 3 ? (metrics.compact ? 0.44 : 0.54) : 0.56;
    const maxCardH = Math.min(
      metrics.portrait ? (rowCount >= 4 ? 86 : 114) : metrics.compact ? 94 : 148,
      (areaH - metrics.lift - 4) / (1 + (rowCount - 1) * overlapRatio)
    );
    const cardH = Math.max(metrics.compact ? 48 : 54, Math.floor(maxCardH));
    const cardW = Math.round(cardH * 0.70);
    const rowStep = rowCount > 1 ? Math.min(cardH * overlapRatio, (areaH - cardH - metrics.lift - 2) / (rowCount - 1)) : 0;
    const totalBlockH = cardH + (rowCount - 1) * rowStep;
    const startTop = areaY + Math.max(metrics.lift + 2, (areaH - totalBlockH) * 0.55);

    const triggerDeal = motion && dealMatchId === view.matchId && this.lastDealMatchId !== dealMatchId;
    if (triggerDeal) {
      this.lastDealMatchId = dealMatchId;
      this.spawnDealPackets(metrics);
    } else if (!dealMatchId) {
      this.lastDealMatchId = null;
    }

    const viewportKey = `${metrics.width}x${metrics.height}`;
    const resized = viewportKey !== this.lastViewportKey;
    this.lastViewportKey = viewportKey;

    const aliveIds = new Set<number>();
    const nextOrdered: HandCardNode[] = [];
    let order = 0;

    for (let r = 0; r < rows.length; r++) {
      const rowCols = rows[r]!;
      const cardCount = rowCols.reduce((sum, c) => sum + c.cards.length, 0);
      const gapCount = Math.max(0, rowCols.length - 1);

      // Analytical closed-form row width clamp: guarantees rowW <= maxWAvail on EVERY viewport (including 320x568 48 cards)
      const idealStep = cardW * 0.43;
      const idealGap = Math.max(3, idealStep * 0.28);
      const denom = Math.max(1, (cardCount - 1) + gapCount * 0.28);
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

      let cursorX = areaX + (areaW - rowW) * 0.5;
      const cy = Math.round((startTop + r * rowStep + cardH * 0.5) * 2) / 2;

      for (let ci = 0; ci < rowCols.length; ci++) {
        const col = rowCols[ci]!;
        if (ci > 0) cursorX += rankGap;
        const locked =
          (paying && !isTributeRank(col.rank)) ||
          (col.rank === '4' && (view.fourLocked || (returning && view.rules.deckMode === 'single4'))) ||
          (returning &&
            col.rank === '3' &&
            col.cards.length === 1 &&
            (view.rules.bieSan.sixThrees ||
              (view.rules.bieSan.enabled && !view.seats[view.viewerSeat].exemptBieSan)));
        const playable = !following || responses.has(col.rank);

        for (let idx = 0; idx < col.cards.length; idx++) {
          const card = col.cards[idx]!;
          aliveIds.add(card.id);
          const cx = Math.round((cursorX + cardW * 0.5) * 2) / 2;
          cursorX += actualFanStep;

          let node = this.nodes.get(card.id);
          const isNew = !node;
          if (!node) {
            const container = new Container();
            const shadow = new Graphics();
            const sprite = new Sprite(getCardTexture(card.rank, card.suit));
            sprite.anchor.set(0.5);
            const selectionRing = new Graphics();
            const followGlint = new Graphics();
            container.addChild(shadow, sprite, followGlint, selectionRing);
            this.cardLayer.addChild(container);
            node = {
              card,
              container,
              sprite,
              selectionRing,
              followGlint,
              shadow,
              targetX: cx,
              targetY: cy,
              curX: cx,
              curY: cy,
              liftVelocity: 0,
              curLift: 0,
              baseLift: 0,
              hoverLift: 0,
              targetLift: 0,
              cardW,
              cardH,
              row: r,
              order,
              locked,
              playable,
              dealDelay: 0,
              dealAge: 0,
              dealing: false,
            };
            this.nodes.set(card.id, node);
          }

          node.card = card;
          node.row = r;
          node.order = order;
          node.locked = locked;
          node.playable = playable;
          node.targetX = cx;
          node.targetY = cy;
          node.cardW = cardW;
          node.cardH = cardH;
          if (isNew || !motion || resized) {
            node.curX = cx;
            node.curY = cy;
          }

          node.sprite.width = cardW;
          node.sprite.height = cardH;
          // Physical Xuan-paper cards always remain 100% opaque (alpha = 1) so overlapping rows never bleed through
          node.sprite.tint = locked ? 0x9aa29e : !playable && following ? 0xc2c6be : 0xffffff;
          node.sprite.alpha = 1;

          const selected = selectedSet.has(card.id);
          const followBoost = following && playable && !locked ? 4.5 : 0;
          node.baseLift = selected ? metrics.lift + (followBoost > 0 ? 2 : 0) : followBoost;
          node.hoverLift = motion && !selected && !locked ? metrics.lift * 0.42 : 0;
          node.targetLift = node.baseLift + (this.hoveredId === card.id ? node.hoverLift : 0);
          if (!motion || resized) {
            node.curLift = node.targetLift;
            node.liftVelocity = 0;
          }

          const cardRadius = Math.max(3, Math.round(cardW * (15 / 210)));
          node.selectionRing.clear();
          if (selected) {
            node.selectionRing
              .roundRect(-cardW * 0.5, -cardH * 0.5, cardW, cardH, cardRadius)
              .fill({ color: 0xfbf0d1, alpha: 0.16 })
              .stroke({ width: 2.2, color: 0xf2ca7e, alpha: 0.96 });
          }

          node.followGlint.clear();

          const sdx = this.day ? (selected ? -2.8 : -1.6) : selected ? 3.2 : 1.8;
          const sdy = selected ? 5.5 : 2.6;
          node.shadow.clear();
          node.shadow
            .roundRect(-cardW * 0.47 + sdx, -cardH * 0.47 + sdy, cardW * 0.94, cardH * 0.94, cardRadius)
            .fill({ color: 0x041618, alpha: selected ? 0.32 : 0.18 });

          if (triggerDeal) {
            const stepMs = Math.min(0.025, 0.84 / Math.max(1, view.myHand.length - 1));
            node.dealDelay = 0.26 + order * stepMs;
            node.dealAge = 0;
            node.dealing = true;
            node.container.alpha = 0;
          }

          this.cardLayer.setChildIndex(node.container, order);
          nextOrdered.push(node);
          order++;
        }
      }
    }

    for (const [id, node] of this.nodes) {
      if (!aliveIds.has(id)) {
        node.container.destroy({ children: true });
        this.nodes.delete(id);
      }
    }

    this.orderedNodes = nextOrdered;
    this.boxesDirty = true;
    this.ensureLiveBoxes();
    if (triggerDeal) {
      this.dealTimer = 1.40;
    }
  }

  private spawnDealPackets(metrics: TableMetrics) {
    for (const p of this.dealPackets) p.sp.destroy();
    this.dealPackets = [];
    const cx = metrics.trickCenter.x;
    const cy = metrics.trickCenter.y;
    const tex = getCardBackTexture();
    const w = metrics.portrait ? 46 : 64;
    const h = Math.round(w * 1.42);
    for (let i = 0; i < 6; i++) {
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      sp.width = w;
      sp.height = h;
      sp.position.set(cx, cy);
      sp.alpha = 0;
      this.backDeck.addChild(sp);
      const dest =
        i === 0 ? { x: metrics.handArea.x + metrics.handArea.w * 0.5, y: metrics.handArea.y + 40 } : metrics.seatPos[i]!;
      this.dealPackets.push({
        sp,
        fromX: cx,
        fromY: cy,
        toX: dest.x,
        toY: dest.y,
        delay: i * 0.022,
        age: 0,
      });
    }
  }

  cancelDeal() {
    this.dealTimer = 0;
    for (const p of this.dealPackets) p.sp.destroy();
    this.dealPackets = [];
    for (const n of this.orderedNodes) {
      n.dealing = false;
      n.curX = n.targetX;
      n.curY = n.targetY;
      n.curLift = n.targetLift;
      n.liftVelocity = 0;
      n.container.position.set(n.curX, n.curY - n.curLift);
      n.container.alpha = 1;
      n.container.rotation = 0;
      n.container.scale.set(1);
    }
    this.boxesDirty = true;
  }

  update(dt: number, motion: boolean) {
    const safeDt = Math.min(dt, 0.06);
    if (!motion && this.isDealing) this.cancelDeal();
    if (this.dealTimer > 0) {
      this.dealTimer = Math.max(0, this.dealTimer - safeDt);
    }

    for (let i = this.dealPackets.length - 1; i >= 0; i--) {
      const p = this.dealPackets[i]!;
      if (p.delay > 0) {
        p.delay -= safeDt;
        continue;
      }
      p.age += safeDt;
      const t = Math.min(1, p.age / 0.42);
      const ease = 1 - Math.pow(1 - t, 3);
      p.sp.position.set(
        p.fromX + (p.toX - p.fromX) * ease,
        p.fromY + (p.toY - p.fromY) * ease - Math.sin(t * Math.PI) * 18
      );
      p.sp.rotation = Math.sign(p.toX - p.fromX) * 0.2 * Math.sin(t * Math.PI);
      p.sp.alpha = t < 0.15 ? t / 0.15 : t > 0.75 ? Math.max(0, 1 - (t - 0.75) / 0.25) : 1;
      if (t >= 1) {
        p.sp.destroy();
        this.dealPackets.splice(i, 1);
      }
    }

    const posLerp = motion ? 1 - Math.exp(-16 * safeDt) : 1;

    for (const n of this.orderedNodes) {
      if (n.dealing && motion) {
        if (n.dealDelay > 0) {
          n.dealDelay -= safeDt;
          n.container.alpha = 0;
          continue;
        }
        n.dealAge += safeDt;
        const t = Math.min(1, n.dealAge / 0.24);
        const ease = 1 - Math.pow(1 - t, 3);
        n.container.position.set(
          n.targetX + (1 - ease) * n.cardW * 0.34,
          n.targetY - n.curLift - (1 - ease) * n.cardH * 0.20
        );
        n.container.rotation = (0.16 - (n.order % 3) * 0.045) * (1 - ease)
          - Math.sin(t * Math.PI) * 0.027;
        n.container.scale.set(0.88 + 0.12 * ease);
        n.container.alpha = Math.min(1, t * 4);
        if (t >= 1) {
          n.dealing = false;
          n.curX = n.targetX;
          n.curY = n.targetY;
          n.container.rotation = 0;
          n.container.scale.set(1);
          n.container.alpha = 1;
        }
        continue;
      }

      const prevX = n.curX;
      const prevY = n.curY;
      const prevLift = n.curLift;
      n.curX += (n.targetX - n.curX) * posLerp;
      n.curY += (n.targetY - n.curY) * posLerp;
      if (motion && (n.curLift !== n.targetLift || n.liftVelocity)) {
        const next = springLift(n.curLift, n.liftVelocity, n.targetLift, safeDt);
        n.curLift = next.lift;
        n.liftVelocity = next.velocity;
      }
      if (Math.abs(n.curX - n.targetX) < 0.1) n.curX = n.targetX;
      if (Math.abs(n.curY - n.targetY) < 0.1) n.curY = n.targetY;

      if (n.curX !== prevX || n.curY !== prevY || n.curLift !== prevLift) {
        this.boxesDirty = true;
      }
      n.container.position.set(n.curX, n.curY - n.curLift);
      n.container.alpha = 1;
      n.container.rotation = 0;
      n.container.scale.set(1);
    }
    this.boxesDirty = true;
  }
}

export function getHandSelectionMeta(view: PlayerTableView) {
  const columns = groupCards(view.myHand);
  const responses = quickFollows(view, columns);
  const opening = view.turnSubState.actor === view.viewerSeat && view.turnSubState.mustPlayFour;
  const mayForfeit = canForfeitPoint(view, view.viewerSeat);
  const firstGouji = quickGouji(view, columns, responses);
  return { columns, responses, opening, mayForfeit, firstGouji };
}

export function rankDisplaySummary(view: PlayerTableView, selectedIds: readonly number[]): string {
  const selectedSet = new Set(selectedIds);
  return groupCards(view.myHand)
    .flatMap(({ rank, cards }) => {
      const count = cards.filter(c => selectedSet.has(c.id)).length;
      return count ? [`${RANK_DISPLAY[rank]}×${count}`] : [];
    })
    .join(' ');
}
