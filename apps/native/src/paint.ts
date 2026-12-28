import { canForfeitPoint } from '@gouji/engine';
import type { Cursor } from './review.js';
import type { Preferences } from './audio.js';
import { handPresentation, cardCenter, handLift } from '../../web/src/experimental/handPresentation.js';
import { quickGouji } from '../../web/src/components/Hand/quickFollow.js';
import {
  computeTableMetrics,
  trickLayout,
  handLayout,
  handRowLayout,
  type TableMetrics,
} from '../../web/src/experimental/tableLayout.js';
import {
  computeExposedHandBoxes,
  type ExposedCardBox,
  type HandCardBox,
} from '../../web/src/experimental/handInteraction.js';
import { groupCards } from '../../web/src/components/Hand/groups.js';
import {
  BOT_LEVEL_NAMES,
  RANK_LABELS,
  RULE_PRESETS,
  SERIES_NAMES,
  type Card,
  type PlayerTableView,
} from '@gouji/shared';
import { handPrompt, trickCardLabel, turnCue } from '../../web/src/components/Table/tableLabels.js';
import { actor, playChoice, type Match, type Settings } from './match.js';

export const scenes = ['minghu', 'taishan', 'laoshan', 'autumn', 'snow'];
const titles = ['明湖春晓', '泰山夜月', '崂山观海', '秋山红叶', '瑞雪山居'];
// Horizontal landmarks in the original paintings and their intended position
// in the narrow viewport. Keep the same framing from lobby through settlement.
const portraitFocus = [
  [0.782, 0.5], // bridge and pavilion
  [0.22, 0.37], // moon and its reflection
  [0.165, 0.47], // sail
  [0.12, 0.38], // maples
  [0.082, 0.29], // plum blossom
];
const roles = ['自己', '敌方', '联邦', '对头', '联邦', '敌方'];
const ivory = 'FFF4D8',
  ink = '113835',
  gold = 'F6D28C',
  paper = 'F8F1DF',
  pine = '103F3B',
  jade = '18715D',
  seal = 'A13C2E';

export type Sheet = '' | 'rules' | 'audio' | 'options' | 'avatar' | 'replace' | 'history' | 'paused' | 'damaged';
export interface Model {
  settings: Settings;
  scene: number;
  muted: boolean;
  audio: Preferences;
  motion: boolean;
  speed: number;
  match?: Match;
  playing: boolean;
  auto: boolean;
  undo: number[][];
  cursor?: Cursor;
  practice?: boolean;
  sheet: Sheet;
  page: number;
  selected: Set<number>;
  notice: string;
}
export type Op =
  | [0, number, number, number, number, string, number]
  | [1, number, number, number, number, string, number, number?]
  | [2, number, number, number, number, string, string, number];
export type Insets = readonly [number, number, number, number];
type Target = { x: number; y: number; w: number; h: number; key: string };
const face = (c: Card) => 'card' + c.rank + (c.suit ?? '') + '.png';

// Portable display list. Hosts draw immutable images, rounded fills and centered
// labels with native APIs. All coordinates are logical, including hit regions.
export class Board {
  private night = false;
  readonly ops: Op[] = [];
  targets: Target[] = [];
  readonly w: number;
  readonly h: number;
  readonly scale: number;
  readonly portrait: boolean;
  readonly bounds: { x: number; y: number; w: number; h: number };
  metrics?: TableMetrics;
  quick: number[] = [];
  dialogStart = -1;
  readonly cardOps: { start: number; end: number }[] = [];
  trick?: { start: number; cards: Card[]; seat: number; burn: boolean };
  constructor(width: number, height: number, logical = false, edges: Insets = [0, 0, 0, 0], density?: number) {
    this.portrait = width < height;
    this.scale = logical
      ? 1
      : this.portrait
        ? Math.min(width / 390, height / 560)
        : Math.min(width / 1320, height / 694);
    // Window points (Android dp, Apple points, Windows DIPs) correspond to the
    // web table's CSS pixels. Keep the painted lobby's own design scale.
    if (!logical && density) {
      this.scale = this.portrait
        ? Math.max(width / 760, Math.min(density, width / 320, height / 550))
        : Math.min(density, width / 536, height / 300);
    }
    this.w = width / this.scale;
    this.h = height / this.scale;
    const [l, t, r, b] = edges.map((v) => v / this.scale);
    this.bounds = { x: -l, y: -t, w: this.w + l + r, h: this.h + t + b };
  }
  hit(x: number, y: number) {
    x /= this.scale;
    y /= this.scale;
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      if (x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h) return t.key;
    }
    return '';
  }
  rect(x: number, y: number, w: number, h: number, color: string, r = 0) {
    this.ops.push([0, x, y, w, h, color, r]);
  }
  photo(name: string, x: number, y: number, w: number, h: number) {
    this.ops.push([1, x, y, w, h, name, 1]);
  }
  text(s: string, x: number, y: number, size: number, col: string, width = 460, bold = false) {
    if (s) this.ops.push([2, x, y, width, size, s, col, +bold]);
  }
  area(key: string, x: number, y: number, w: number, h: number) {
    if (key) this.targets.push({ key, x, y, w, h });
  }
  private icon(key: string, name: string, x: number, y: number, size = 18, area = 40) {
    this.photo(name + (this.night ? '-night.png' : '.png'), x - size / 2, y - size / 2, size, size);
    this.area(key, x - area / 2, y - area / 2, area, area);
  }
  private ribbon(x: number, y: number, items: [string, string, string, number][], h: number, font: number) {
    const width = items.reduce((sum, i) => sum + i[3], 0);
    this.rect(x, y, width, h, 'B18A52', 5);
    this.rect(x + 1, y + 1, width - 2, h - 2, this.night ? '102638' : 'F7F0E1', 4);
    for (const [key, icon, text, w] of items) {
      if (icon) this.icon('', icon, x + (text ? font * 1.25 : w / 2), y + h / 2, font * 1.16, 0);
      if (text)
        this.text(
          text,
          x + w / 2 + (icon ? font * 0.7 : 0),
          y + h / 2,
          font,
          this.night ? ivory : ink,
          w - (icon ? font * 2.2 : 6)
        );
      this.area(key, x, y, w, h);
      x += w;
      this.rect(x - 1, y + 6, 1, h - 12, this.night ? '846E50' : 'D3BB91');
    }
  }
  button(key: string, title: string, cx: number, cy: number, w: number, h = 46, style = 'dark', size = 19) {
    const mode = style === 'light' ? (this.night ? 'night' : 'paper') : style === 'green' ? 'dark' : style;
    this.photo(mode + '-button.png', cx - w / 2, cy - h / 2, w, h);
    this.text(title, cx, cy, size, mode === 'paper' || mode === 'gold' ? ink : ivory, w - 10, true);
    this.area(key, cx - w / 2, cy - h / 2, w, h);
  }
  paint(m: Model, v?: PlayerTableView) {
    const { w, h } = this;
    const full = this.bounds;
    const sw = Math.max(full.w, (full.h * 1672) / 941),
      sh = (sw * 941) / 1672;
    this.night = m.scene === 1;
    const [landmark, target] = portraitFocus[m.scene];
    const left = this.portrait
      ? Math.max(full.w - sw, Math.min(0, full.w * target - sw * landmark))
      : (full.w - sw) / 2;
    this.photo(scenes[m.scene] + '.jpg', full.x + left, full.y + (full.h - sh) / 2, sw, sh);
    if (m.playing && v) this.table(m, v);
    else this.lobby(m);
    if (m.sheet || (m.playing && v?.settlement)) {
      this.dialogStart = this.ops.length;
      this.cardOps.length = 0;
      this.trick = undefined;
      const factor = Math.min(1, w / 660, h / 550);
      const dialog = new Board(w / factor, h / factor, true);
      this.rect(full.x, full.y, full.w, full.h, 'A400181C');
      if (m.sheet) dialog.modal(m);
      else dialog.result(m.match!, !!m.practice);
      this.targets = dialog.targets.map((t) => ({
        ...t,
        x: t.x * factor,
        y: t.y * factor,
        w: t.w * factor,
        h: t.h * factor,
      }));
      this.handBoxes = [];
      for (const op of dialog.ops) {
        op[1] *= factor;
        op[2] *= factor;
        op[3] *= factor;
        op[4] *= factor;
        if (op[0] === 0) op[6] *= factor;
        this.ops.push(op);
      }
    }
    if (m.notice) {
      const width = Math.min(450, w - 28);
      this.photo('seal-button.png', (w - width) / 2, 59, width, 41);
      this.text(m.notice, w / 2, 79, 16, ivory, width - 26, true);
    }
  }
  private stamp(x: number, y: number, label: string, size: number) {
    const h = size * 1.58;
    this.rect(x - size / 2, y - h / 2, size, h, seal, 2);
    this.rect(x - size / 2 + 2, y - h / 2 + 2, size - 4, h - 4, 'F7CC97', 1);
    this.rect(x - size / 2 + 3, y - h / 2 + 3, size - 6, h - 6, seal, 1);
    this.text(label[0], x, y - size * 0.31, size * 0.61, ivory, size - 4);
    this.text(label[1], x, y + size * 0.31, size * 0.61, ivory, size - 4);
  }
  lobby(m: Model) {
    const { w, h, portrait: p } = this;
    const night = this.night,
      fg = night ? ivory : ink,
      sub = night ? gold : '874C12';
    const x = p ? w * 0.5 : w * 0.306,
      cy = p ? h * 0.56 : h * 0.445,
      k = p ? 0.71 : 1;
    const a = m.settings,
      match = m.match,
      resume = match && match.series.result === null;
    this.photo((night ? 'ink' : 'paper') + '-wash.png', x - 478 * k, cy - 475 * k, 956 * k, 950 * k);
    this.photo(
      (night ? 'ink' : 'paper') + '-top.png',
      this.bounds.x,
      this.bounds.y,
      this.bounds.w,
      (p ? 79 : 95) - this.bounds.y
    );
    const av = p ? 42 : 54,
      edge = p ? 13 : 36;
    this.photo('avatar' + a.avatar + '.png', edge, 9, av, av);
    this.area('avatar', edge, 5, av + 100, av + 10);
    this.text('齐鲁牌友', edge + av + (p ? 36 : 47), p ? 21 : 24, p ? 14 : 18, fg, 95, true);
    this.text('更换头像', edge + av + (p ? 33 : 42), p ? 41 : 49, p ? 11 : 14, sub, 88);
    const top: [string, string, string, number][] = [
      ['sound', m.muted ? 'VolumeX' : 'Volume2', '', p ? 41 : 52],
      ['scene', 'Images', p ? '' : '场景', p ? 43 : 89],
      ['rules', 'BookOpen', p ? '玩法' : '玩法说明', p ? 72 : 124],
    ];
    this.ribbon(w - edge - top.reduce((sum, t) => sum + t[3], 0), p ? 12 : 14, top, p ? 36 : 42, p ? 14 : 16);
    const title = night ? 'night' : 'day';
    this.photo(title + '.png', x - 233 * k, cy - 194 * k, 424 * k, 121 * k);
    this.stamp(x + 209 * k, cy - 132 * k, '单机', 32 * k);
    this.photo('stroke.png', x - 228 * k, cy - 52 * k, 456 * k, 86 * k);
    this.photo(resume ? 'resume.png' : 'quick.png', x - 104 * k, cy - 37 * k, 208 * k, 54 * k);
    this.area(resume ? 'resume' : 'start', x - 224 * k, cy - 52 * k, 448 * k, 86 * k);
    const status = resume
      ? match.state.rules.name.split('·')[0] + '  ·  第 ' + match.state.roundNumber + ' 局  ·  已存档'
      : RULE_PRESETS[a.preset].name +
        '  ·  ' +
        a.decks +
        ' 副  ·  ' +
        BOT_LEVEL_NAMES[a.level] +
        ' AI  ·  ' +
        SERIES_NAMES[a.series];
    this.text(status, x, cy + 65 * k, 18 * k, fg, 492 * k);
    this.rect(x - 201 * k, cy + 103 * k, 402 * k, 1, night ? '66897E' : 'B59760');
    const actions = resume
      ? [
          ['replace', 'RotateCcw', '另开新局'],
          ['options', 'SlidersHorizontal', '对局设置'],
          ['history', 'History', '牌局记录'],
        ]
      : [
          ['options', 'SlidersHorizontal', '对局设置'],
          ['avatar', 'UserRoundPen', '更换头像'],
          [match ? 'history' : 'rules', match ? 'History' : 'BookOpen', match ? '牌局记录' : '玩法说明'],
        ];
    actions.forEach(([key, icon, label], i) => {
      const x1 = x + (i - 1) * 145 * k;
      this.icon('', icon, x1, cy + 139 * k, 25 * k, 0);
      this.text(label, x1, cy + 177 * k, 19 * k, fg, 132 * k, true);
      this.area(key, x1 - 68 * k, cy + 110 * k, 136 * k, 92 * k);
      if (i < 2) this.rect(x1 + 72 * k, cy + 126 * k, 1, 53 * k, night ? '718A78' : 'BC9B65');
    });
    const ix = p ? w - 33 : w * 0.695,
      iy = p ? 88 : h * 0.146,
      sz = p ? 17 : 26;
    this.photo((night ? 'ink' : 'paper') + '-wash.png', ix - sz * 2.3, iy - sz * 2, sz * 4.6, sz * 10);
    [...titles[m.scene]].forEach((ch, i) => this.text(ch, ix, iy + i * sz * 1.34, sz, fg, sz * 1.7, true));
    this.stamp(ix, iy + sz * 5.6, '齐鲁', sz * 1.1);
    this.area('scene', ix - 33, iy - 18, 66, sz * 7);
  }
  table(m: Model, v: PlayerTableView) {
    const { w, h, portrait: p } = this,
      match = m.match!,
      a = actor(match.state);
    const finished = !!v.seats[0].finishRank;
    const metrics = computeTableMetrics(w, h, finished);
    const compact = metrics.compact;
    const small = p || compact;
    this.metrics = metrics;
    const { series } = match;
    const night = this.night,
      plaque = night ? 'night-button.png' : 'paper-button.png',
      fg = night ? ivory : ink;
    const full = this.bounds;
    this.rect(full.x, full.y, full.w, full.h, night ? '38112642' : '23F2E7CA');
    this.photo((night ? 'ink' : 'paper') + '-top.png', full.x, full.y, full.w, (p ? 49 : 70) - full.y);
    const score = series.mode === 'points6' ? series.points : series.wins;
    const showTitle = !p && w >= 720;
    const toolbarH = compact ? 26 : p ? 30 : 34;
    const pad = small ? 6 : 16,
      topBar = compact ? 2 : 6;
    const showLabels = !small && w >= 1000;
    if (showTitle) {
      const tw = compact ? 78 : 118;
      this.photo((night ? 'night' : 'day') + '.png', pad, topBar, tw, toolbarH);
      this.stamp(pad + tw + 8, topBar + toolbarH * 0.5, '齐鲁', compact ? 10 : 13);
    }
    const left = pad + (showTitle ? (compact ? 101 : 148) : 0);
    const tools: [string, string, string, number][] = [
      ['speed', '', m.speed + '×', small ? 34 : 48],
      ['scene', 'Images', '', small ? 34 : 48],
      ['sound', m.muted ? 'VolumeX' : 'Volume2', '', small ? 34 : 48],
      ['paused', 'Pause', showLabels ? '暂停' : '', showLabels ? 78 : small ? 34 : 48],
      ['home', 'LogOut', showLabels ? '存档退出' : '', showLabels ? 112 : small ? 34 : 48],
    ];
    const right = w - pad - tools.reduce((sum, t) => sum + t[3], 0);
    const slots: [string, string, string, number][] = [
      ['history', 'History', showLabels ? '牌局记录' : '', showLabels ? 108 : small ? 37 : 46],
      ['rules', 'BookOpen', showLabels ? '规则' : '', showLabels ? 76 : small ? 37 : 46],
      ['redeal', 'RotateCcw', showLabels ? '重发牌' : '', showLabels ? 92 : small ? 37 : 46],
    ];
    const room = right - left - 8 - slots.reduce((sum, t) => sum + t[3], 0);
    if (room >= 48)
      slots.push([
        'history',
        '',
        room < 100 ? '第' + v.roundNumber + '局' : '第 ' + v.roundNumber + ' 局  ·  ' + score.join(' ∶ '),
        Math.min(room, 142),
      ]);
    if (m.cursor) {
      /* Replaced by the replay controls. */
    } else if (m.practice)
      this.ribbon(
        left,
        topBar,
        [['endReview', 'History', '退出重打', small ? 105 : 125]],
        toolbarH,
        small ? 12 : 14
      );
    else this.ribbon(left, topBar, slots, toolbarH, small ? 12 : 14);
    if (!m.cursor) this.ribbon(right, topBar, tools, toolbarH, small ? 12 : 14);
    const last = v.currentTrick.lastPlay ?? v.currentTrick.uncontestedBurn;
    const previous = v.currentTrick.history.slice(0, last ? -1 : undefined).reverse();
    for (let i = 0; i < 6; i++) {
      const s = v.seats[i],
        { x, y } = metrics.seatPos[i];
      const active = i === a;
      const tag = s.finishRank
        ? RANK_LABELS[s.finishRank]
        : s.burningActive
          ? '烧牌'
          : s.openedPoint
            ? '已开点'
            : s.forfeitedPoint
              ? '已弃点'
              : roles[i];
      // The opponent's landscape nameplate also needs the last action chip.
      if (i !== 0 && i !== last?.seat && v.phase === 'PLAYING') {
        const play = previous.find((entry) => entry.seat === s.seat);
        const label = play
          ? trickCardLabel(play.cards)
          : !active && !s.lastPlayedCards.length
            ? s.lastActionLabel
            : '';
        if (label) {
          const horizontal = i === 3 && metrics.topSeatHorizontal;
          const width = horizontal ? metrics.topSeatW : metrics.seatW;
          const l = small ? 44 : 58,
            chipH = small ? 19 : 22;
          const next = x + (i <= 3 ? 1 : -1) * (width / 2 + 6 + l / 2);
          const cy = y - (p && w <= 400 && i === 3 ? metrics.seatH * 0.22 : 0);
          this.photo(plaque, next - l / 2, cy - chipH / 2, l, chipH);
          this.text(label, next, cy, small ? 11 : 13, fg, l - 5);
        }
      }
      if (i === 3 && metrics.topSeatHorizontal) {
        const width = metrics.topSeatW,
          height = metrics.topSeatH;
        const left = x - width / 2,
          top = y - height / 2;
        this.rect(left - 2, top - 2, width + 4, height + 4, active ? gold : seal, 6);
        this.rect(left, top, width, height, night ? '102638' : ivory, 4);
        this.photo('avatar' + match.avatars[i] + '.png', left, top, height, height);
        this.text(s.nickname, x + height * 0.5, y - height * 0.25, 12, fg, width - height - 6, true);
        this.rect(left + height, y, width - height, height * 0.5, seal, 2);
        this.text(tag, x + height * 0.5, y + height * 0.25, 11, ivory, width - height - 4, true);
        continue;
      }
      const side = metrics.seatW,
        height = metrics.seatH,
        left = x - side / 2,
        top = y - height / 2;
      const accent = i === 3 ? seal : i === 0 ? 'D5A553' : night ? '122838' : i % 2 ? 'D6CFB8' : 'ECDDC2';
      const foot = compact ? 16 : 20;
      if (active) {
        this.rect(left - 4, top - 4, side + 8, height + 8, 'F5FFE8A3', 10);
        this.rect(left - 2, top - 2, side + 4, height + 4, 'E5B249', 9);
      }
      this.rect(left - 1, top - 1, side + 2, height + 2, i === 3 ? seal : 'B69150', 7);
      this.rect(left, top, side, height, ivory, 6);
      this.photo('avatar' + match.avatars[i] + '.png', left, top, side, side);
      this.rect(left + 1, top + height - foot * 2, side - 2, foot, night ? 'E40B1C2C' : 'E8FFF6E4');
      this.text(
        i === 0 && s.nickname === '我' ? '齐鲁牌友' : s.nickname,
        x,
        top + height - foot * 1.5,
        small ? 11 : 15,
        fg,
        side - 6,
        true
      );
      this.rect(left, top + height - foot, side, foot, accent, 4);
      this.text(
        tag,
        x,
        top + height - foot / 2,
        small ? 11 : 14,
        i === 3 ? ivory : night && i !== 0 ? (i % 2 ? 'C4D1D9' : gold) : i % 2 ? '394D42' : '75440D',
        side - 5,
        true
      );
    }
    const selected = v.myHand.filter((c) => m.selected.has(c.id));
    const deciding = v.allowedActions.length > 0,
      choice = playChoice(v, selected);
    const cue = turnCue(v);
    const prompt = deciding
      ? (selected.length && choice.issue) || handPrompt(v, selected) || '轮到你了'
      : a !== null && v.phase !== 'PLAYING'
        ? v.seats[a].nickname + (v.phase === 'TRIBUTING' ? '进贡' : '还贡')
        : (cue?.text ?? '');
    const { y: cy } = metrics.trickCenter;
    if (last) {
      const pile = trickLayout(metrics, last.cards.length);
      const { cardW, cardH, pillH: bh, topY, totalH, plaqueGap } = pile;
      this.trick = { start: this.ops.length, cards: last.cards, seat: last.seat, burn: last.isBurn };
      last.cards.forEach((c, i) => {
        const { tx, ty } = pile.at(i);
        this.photo(face(c), tx - cardW * 0.5, ty - cardH * 0.5, cardW, cardH);
      });
      const label = (last.seat === 0 ? '我' : v.seats[last.seat].nickname) + ' · ' + trickCardLabel(last.cards);
      const mark = last.isBurn ? '烧' : last.isGouji ? '够' : '';
      const bw = Math.min(metrics.trickCenter.maxW, (small ? 116 : 135) + (mark ? 18 : 0));
      const y = topY + totalH + plaqueGap;
      this.photo(plaque, (w - bw) / 2, y, bw, bh);
      this.photo('avatar' + match.avatars[last.seat] + '.png', (w - bw) / 2 + 4, y + 3, bh - 6, bh - 6);
      this.text(
        label,
        w / 2 + bh / 2 - (mark ? 12 : 3),
        y + bh / 2,
        small ? 11.5 : 13,
        fg,
        bw - bh - (mark ? 25 : 10),
        true
      );
      if (mark) this.text(mark, (w + bw) / 2 - 13, y + bh / 2, small ? 12 : 15, night ? gold : seal, 18, true);
    } else if (!v.settlement) {
      this.photo(night ? 'ink-wash.png' : 'paper-wash.png', w / 2 - 146, cy - 75, 292, 150);
      this.text(
        v.phase === 'PLAYING' ? '第 ' + v.roundNumber + ' 局' : v.phase === 'TRIBUTING' ? '进 贡' : '还 贡',
        w / 2,
        cy - (compact ? 10 : 14),
        compact ? 16 : p ? 20 : 26,
        night ? gold : ink,
        188,
        true
      );
      this.text(prompt, w / 2, cy + (compact ? 10 : 18), compact ? 11 : p ? 13 : 17, fg, 200);
    }
    if (m.cursor) {
      this.targets = [];
      const c = m.cursor;
      const status = '第 ' + (c.index + 1) + ' / ' + c.count + ' 手  ·  ' + c.description;
      this.photo(plaque, (w - 236) / 2, 4, 236, compact ? 23 : 31);
      this.text(status, w / 2, compact ? 15 : 19, compact ? 12 : 14, fg, 221, true);
      const items = [
        ['earlier', '上一步'],
        ['later', '下一步'],
        ['myMove', '我的决策'],
        ['retry', c.retry ? '从此重打' : '待我出牌'],
        ['endReview', '原战报'],
      ];
      const right = w - 7,
        available = p ? w - metrics.seatW - 24 : w - 2 * metrics.seatW - 30;
      const width = Math.min(102, available / items.length);
      const y = metrics.actionBarBottom - (compact ? 15 : p ? 31 : 20);
      items.forEach(([key, title], i) => {
        const x = (p ? right - 2.5 * width : w / 2) + width * (i - 2);
        this.button(
          key,
          title,
          x,
          y,
          width - 4,
          small ? 28 : 35,
          key === 'retry' && c.retry ? 'gold' : 'light',
          small ? 12 : 16
        );
      });
      if (!finished) {
        const columns = groupCards(v.myHand);
        this.hand(v, m.selected, metrics, columns, handPresentation(v, columns));
        this.targets = this.targets.filter((t) => !t.key.startsWith('card'));
      }
      return;
    }
    if (finished) {
      const y = h - (p ? 66 : 44);
      this.text(
        '已获' + RANK_LABELS[v.seats[0].finishRank!] + '   ·   观战中',
        w / 2,
        y - 19,
        small ? 13 : 17,
        fg,
        214,
        true
      );
      this.button('speed', m.speed + '×  观战', w / 2 - 62, y + 15, 108, 31, 'light', 13);
      this.button('finish', '直接结算', w / 2 + 62, y + 15, 108, 31, 'gold', 13);
      return;
    }

    const columns = groupCards(v.myHand);
    const style = handPresentation(v, columns);
    const opening = deciding && v.turnSubState.mustPlayFour;
    const forfeiting = selected.some((c) => c.rank === '4') && canForfeitPoint(v, v.viewerSeat);
    if (
      !opening &&
      !m.auto &&
      !forfeiting &&
      (v.allowedActions.includes('PLAY_CARDS') || v.allowedActions.includes('BURN_PLAY'))
    )
      this.quick = quickGouji(v, columns, style.responses)?.map((c) => c.id) ?? [];
    const buttons: [string, string, string?, number?][] = [];
    if (!m.auto && deciding) {
      buttons.push(['play', choice.label, choice.issue ? 'light' : 'gold']);
      if (v.allowedActions.includes('YIELD_TO_TEAM')) buttons.push(['yield', '让牌']);
      if (v.allowedActions.includes('PASS'))
        buttons.push(['pass', v.allowedActions.includes('BURN_PLAY') ? '不烧' : '过']);
      if (!opening) buttons.push(['hint', '提示']);
    }
    buttons.push(['auto', m.auto ? '取消托管' : '托管', m.auto ? 'gold' : 'light', m.auto ? 86 : 60]);
    const extras: typeof buttons = [];
    if (!opening && !m.auto) {
      if (this.quick.length) extras.push(['gouji', '选够级牌', 'light', 86]);
      extras.push(['undo', '撤回', 'light', 56], ['clear', '清空', 'light', 56]);
    }
    const bh = compact ? 25 : p ? 28 : 32;
    const bottom = metrics.actionBarBottom;
    const gap = small ? 4 : 7;
    const maxW = p ? w - (metrics.seatW + 21) : w - 2 * (metrics.seatW + 18);
    type Item = (typeof buttons)[number];
    const row = (items: typeof buttons, y: number) => {
      const ideal = (b: Item) => (b[3] ?? (small ? 52 : 64)) * (compact ? 0.93 : 1) + gap;
      const visible = items.filter(([key]) =>
        key === 'undo' ? m.undo.length > 0 : key === 'clear' ? selected.length > 0 : true
      );
      // On phones the second row has a left-aligned hint and right-aligned tools.
      // Landscape reserves the full tool width so a selection never moves Play.
      const sum = (p ? visible : items).reduce((n, b) => n + ideal(b), 0);
      const k = Math.min(1, maxW / sum);
      const tools = items
        .filter((b) => b[0] === 'undo' || b[0] === 'clear')
        .reduce((n, b) => n + ideal(b), 0);
      let left = p ? w - 6 - sum * k : (w - sum * k) / 2 + Math.min(tools * k, maxW - sum * k) * 0.5;
      for (const b of visible) {
        const width = ideal(b) * k;
        const origin = p && b[0] === 'prompt' ? w - 6 - maxW : left;
        const x = origin + width / 2;
        if (b[0] === 'prompt') {
          if (b[1]) {
            this.photo(plaque, origin + gap / 2, y - bh / 2, width - gap, bh);
            this.text(b[1], x, y, small ? 11 : 14, fg, width - gap - 6, true);
          }
        } else {
          const disabled = b[0] === 'play' && !!choice.issue;
          this.button(b[0], b[1], x, y, width - gap, bh, b[2] ?? 'light', small ? 13 : 16);
          if (disabled) this.rect(left + gap / 2, y - bh / 2, width - gap, bh, night ? '780E2432' : '7CF6ECD6', 4);
        }
        left += width;
      }
    };
    const hint: Item = ['prompt', prompt, undefined, p ? 98 : compact ? 95 : 127];
    if (p) {
      row(buttons, bottom - 48);
      row([hint, ...extras], bottom - 15);
    } else row([...buttons, hint, ...extras], bottom - metrics.actionH * 0.5);
    this.hand(v, m.selected, metrics, columns, style);
  }
  handBoxes: ExposedCardBox[] = [];
  hand(
    v: PlayerTableView,
    selected: Set<number>,
    metrics: TableMetrics,
    columns: ReturnType<typeof groupCards>,
    style: ReturnType<typeof handPresentation>
  ) {
    const { rows, cardW, cardH, maxWAvail, startTop, rowStep } = handLayout(metrics, columns, v.myHand.length);
    const boxes: HandCardBox[] = [];
    for (const [r, row] of rows.entries()) {
      const { rowW, rankGap, actualFanStep } = handRowLayout(row, cardW, maxWAvail);
      let cursor = metrics.handArea.x + (metrics.handArea.w - rowW) / 2;
      const baseY = cardCenter(startTop + r * rowStep, cardH) - cardH * 0.5;
      for (const [i, col] of row.entries()) {
        if (i) cursor += rankGap;
        const { locked, playable, boost } = style.forColumn(col);
        for (const c of col.cards) {
          const x = cardCenter(cursor, cardW) - cardW * 0.5;
          const start = this.ops.length;
          const marked = selected.has(c.id),
            lift = handLift(metrics.lift, marked, boost),
            y = baseY - lift;
          if (marked) this.rect(x - 2, y - 2, cardW + 4, cardH + 4, 'E6AC38', 6);
          this.photo(face(c), x, y, cardW, cardH);
          if (locked || !playable) this.rect(x, y, cardW, cardH, locked ? '63032016' : '3D031915', cardW * 0.07);
          boxes.push({
            id: c.id,
            rank: c.rank,
            row: r,
            order: boxes.length,
            x,
            y,
            width: cardW,
            height: cardH,
            baseY,
            lift,
            locked,
          });
          this.area('card' + c.id, x, y, cardW, cardH);
          this.cardOps.push({ start, end: this.ops.length });
          cursor += actualFanStep;
        }
      }
    }
    this.handBoxes = computeExposedHandBoxes(boxes);
  }
  panel(width: number, height: number, title: string) {
    this.targets = [];
    const x = this.w / 2,
      top = (this.h - height) / 2;
    this.rect(x - width / 2, top, width, height, gold, 20);
    this.rect(x - width / 2 + 2, top + 2, width - 4, height - 4, paper, 18);
    this.text(title, x, top + 44, 30, ink, width - 55, true);
    this.rect(x - width / 2 + 32, top + 79, width - 64, 1, 'CEB685');
    return top;
  }
  result(m: Match, practice: boolean) {
    const end = m.state.settlement!,
      x = this.w / 2,
      y = this.panel(
        590,
        506,
        m.series.result !== null
          ? m.series.result === 'draw'
            ? '比赛平局'
            : m.series.result === 0
              ? '比赛获胜'
              : '比赛失利'
          : end.winningTeam === 0
            ? '甲方胜出'
            : '乙方胜出'
      );
    this.text(
      '第 ' +
        m.state.roundNumber +
        ' 局    ·    ' +
        SERIES_NAMES[m.series.mode] +
        '    ·    胜局 ' +
        m.series.wins.join(' ∶ '),
      x,
      y + 103,
      18,
      ink
    );
    const rows = [...end.rankings].sort((a, b) => a.finishRank - b.finishRank);
    rows.forEach((s, i) => {
      const cy = y + 146 + i * 42;
      if (s.team === 0) this.rect(x - 247, cy - 19, 494, 38, 'DBE8D8', 6);
      this.text(RANK_LABELS[s.finishRank], x - 194, cy, 20, s.team ? seal : jade, 80, true);
      this.photo('avatar' + m.avatars[s.seat] + '.png', x - 135, cy - 16, 32, 32);
      this.text(s.nickname, x - 52, cy, 18, ink, 96, true);
      this.text(
        [s.openedPoint ? '开点' : '', s.wasMened ? '被闷' : '', s.shaoCount ? '烧成' + s.shaoCount : '']
          .filter(Boolean)
          .join(' · '),
        x + 90,
        cy,
        16,
        ink,
        159
      );
      this.text((s.scoreDelta > 0 ? '+' : '') + s.scoreDelta, x + 205, cy, 20, ink, 68, true);
    });
    this.text('累计积分  ' + m.series.points.join(' ∶ ') + '     甲方净贡  ' + m.series.netA, x, y + 399, 17, ink);
    if (practice) {
      this.button('endReview', '重打结束  ·  返回原战报', x, y + 454, 312, 53, 'green', 19);
    } else {
      this.button('home', '返回', x - 214, y + 454, 106, 52, 'light', 18);
      this.button('history', '记录', x - 94, y + 454, 107, 52, 'light', 18);
      if (m.tape?.actions.length) this.button('review', '逐手复盘', x + 40, y + 454, 132, 52, 'light', 18);
      this.button(
        m.series.result === null ? 'next' : 'start',
        m.series.result === null ? '下一局' : '再来一场',
        x + 193,
        y + 454,
        138,
        52,
        'green',
        19
      );
    }
  }
  modal(m: Model) {
    const x = this.w / 2,
      a = m.settings;
    const close = (y: number, text = '返回') => this.button('back', text, x, y, 189, 52, 'green', 21);
    if (m.sheet === 'options') {
      const y = this.panel(620, 514, '对局设置');
      const row = (title: string, kind: string, labels: string[], active: number, cy: number) => {
        this.text(title, x - 239, cy, 19, ink, 93, true);
        const width = 460 / labels.length;
        labels.forEach((label, i) =>
          this.button(
            kind + i,
            label,
            x - 177 + width * (i + 0.5),
            cy,
            width - 7,
            49,
            i === active ? 'green' : 'light',
            18
          )
        );
      };
      this.button('preset', RULE_PRESETS[a.preset].name + '    ›', x, y + 126, 535, 56, 'dark', 22);
      row('副数', 'deck', ['四副牌', '六副牌'], a.decks === 4 ? 0 : 1, y + 202);
      row(
        '难度',
        'level',
        ['新手', '熟手', '高手', '大师'],
        ['beginner', 'regular', 'expert', 'master'].indexOf(a.level),
        y + 270
      );
      row(
        '赛制',
        'series',
        ['连局', '三局两胜', '五局三胜', '六局积分'],
        ['free', 'best3', 'best5', 'points6'].indexOf(a.series),
        y + 338
      );
      this.button('audio', '声音设置', x - 132, y + 402, 199, 43, 'light', 18);
      this.button(
        'motion',
        m.motion ? '动画  ·  开启' : '动画  ·  关闭',
        x + 132,
        y + 402,
        199,
        43,
        m.motion ? 'green' : 'light',
        18
      );
      close(y + 461, '完成');
    } else if (m.sheet === 'audio') {
      const y = this.panel(600, 481, '声音设置');
      const toggles: [string, string, boolean, string?][] = [
        ['calls', '出牌报读', m.audio.calls],
        ['passes', '过牌报读', m.audio.passes],
        ['voices', '牌友台词', m.audio.voices],
        ['effects', '桌面音效', m.audio.effects],
        ['hat', 'A 的读法', m.audio.hat, m.audio.hat ? '帽' : '尖'],
        ['music', '背景音乐', m.audio.music],
        ['table', '曲目', m.audio.table, m.audio.table ? '双流' : '泉边夜局'],
        ['mute', '全部声音', !m.muted],
      ];
      toggles.forEach(([key, label, on, value], i) =>
        this.button(
          key === 'mute' ? 'sound' : 'audio-' + key,
          label + '  ·  ' + (value ?? (on ? '开' : '关')),
          x + (i % 2 ? 132 : -132),
          y + 127 + Math.floor(i / 2) * 72,
          242,
          54,
          on ? 'green' : 'light',
          19
        )
      );
      close(y + 421, '完成');
    } else if (m.sheet === 'avatar') {
      const y = this.panel(620, 514, '选择头像');
      for (let n = 0; n < 18; n++) {
        const cx = x + ((n % 6) - 2.5) * 94,
          cy = y + 146 + Math.floor(n / 6) * 104;
        if (a.avatar === n) this.rect(cx - 45, cy - 45, 90, 90, jade, 12);
        this.photo('avatar' + n + '.png', cx - 40, cy - 40, 80, 80);
        this.area('avatar' + n, cx - 46, cy - 46, 92, 92);
      }
      close(y + 461, '完成');
    } else if (m.sheet === 'rules') {
      const y = this.panel(620, 498, '齐鲁够级  ·  玩法');
      const rule = m.playing && m.match ? m.match.state.rules : RULE_PRESETS[a.preset];
      this.text(rule.name, x, y + 120, 22, seal, 544, true);
      const lines = [
        '六人交叉入座，隔座为联邦，正对面是对头。',
        '同点数组合出牌，跟牌要张数相同、点数更大。',
        '其他人都过牌后，最后出牌的人领下一手。',
        '点按或划过手牌选中，再点取消。提示可轮换。',
        '单人局无倒计时，每手自动保存到本机。',
        ...(rule.description.match(/.{1,24}/gu) ?? []),
      ];
      lines.forEach((t, i) => this.text(t, x, y + 170 + i * 32, 18, i >= 5 ? seal : ink, 555));
      close(y + 448);
    } else if (m.sheet === 'paused') {
      const y = this.panel(510, 370, '牌局暂停');
      this.button('scene', titles[m.scene] + '  ›', x - 108, y + 131, 196, 53, 'light');
      this.button('history', '牌局记录', x + 108, y + 131, 196, 53, 'light');
      this.button('audio', '声音设置', x - 108, y + 206, 196, 53, 'light');
      this.button('motion', m.motion ? '动画  ·  开启' : '动画  ·  关闭', x + 108, y + 206, 196, 53, 'light');
      this.button('home', m.practice ? '退出重打' : '存档返回', x - 108, y + 294, 196, 53, 'light');
      this.button('back', '继续对局', x + 108, y + 294, 196, 53, 'green');
    } else if (m.sheet === 'history' && m.match) {
      const rows = m.match.log,
        y = this.panel(584, 510, '出牌记录  ·  第 ' + m.match.state.roundNumber + ' 局');
      const entries = rows.slice(Math.max(0, rows.length - (m.page + 1) * 8), rows.length - m.page * 8);
      if (!entries.length) this.text('本局尚未出牌', x, y + 230, 20, ink);
      entries.forEach((t, i) => {
        this.text(
          String(rows.length - m.page * 8 - entries.length + i + 1),
          x - 212,
          y + 117 + i * 39,
          17,
          jade,
          56
        );
        this.text(t, x + 36, y + 117 + i * 39, 20, ink, 428);
      });
      if ((m.page + 1) * 8 < rows.length) this.button('older', '更早', x - 185, y + 452, 130, 53, 'light');
      if (m.page > 0) this.button('newer', '更近', x + 185, y + 452, 130, 53, 'light');
      close(y + 452);
    } else {
      const bad = m.sheet === 'damaged',
        y = this.panel(530, 274, bad ? '无法读取存档' : '另开新局');
      this.text(
        bad ? '可返回退出并保留原文件，或确认重开。' : '新对局会替换本机当前的这份存档。',
        x,
        y + 133,
        20,
        ink,
        480
      );
      this.button('back', '取消', x - 106, y + 217, 163, 50, 'light');
      this.button('start', '确认重开', x + 106, y + 217, 163, 50, 'green');
    }
  }
}
