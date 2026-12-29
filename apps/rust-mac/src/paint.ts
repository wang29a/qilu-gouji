import type { Binding, TablePreferences } from '@gouji/table/preferences';
import { combatOpacity } from '@gouji/table/motion';
import { canForfeitPoint } from '@gouji/engine';
import { themes } from '@gouji/table/puzzles';
import { arenaPage } from './arena.js';
import { arenaHud, type ArenaMode, type ArenaRecords } from '@gouji/shared';
import { coachPage } from './coach.js';
import type { StudyLog } from '@gouji/table/coach';
import { journeyPage } from './journey.js';
import { challengePage, type Challenge } from './challenge.js';
import { tier, type Career } from './career.js';
import { careerPage, roundReport } from './report.js';
import type { ArchivedRound, Cursor } from './review.js';
import type { Preferences } from './audio.js';
import { handPresentation, cardCenter, handLift } from '@gouji/table/handPresentation';
import { quickGouji } from '@gouji/table/quickFollow';
import {
  computeTableMetrics,
  trickLayout,
  handLayout,
  handRowLayout,
  type TableMetrics,
} from '@gouji/table/tableLayout';
import {
  computeExposedHandBoxes,
  type ExposedCardBox,
  type HandCardBox,
} from '@gouji/table/handInteraction';
import { groupCards } from '@gouji/table/groups';
import {
  BOT_LEVEL_NAMES,
  RANK_LABELS,
  RULE_PRESETS,
  SERIES_NAMES,
  type Card,
  type PlayerTableView,
} from '@gouji/shared';
import { handPrompt, trickCardLabel } from '@gouji/table/tableLabels';
import { actor, playChoice, playPaces, type Match, type Settings } from './match.js';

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

export type Sheet = 'arena' | 'arenaReplace' | 'prize' | 'partner' | 'lan' | 'coach' | 'journey' | 'saveFailed' | 'recovery' | 'archive' | 'challenges' | 'challengeEnd' | '' | 'preferences' | 'graphics' | 'restore' | 'confirmPlay' | 'controls' | 'quit' | 'presets' | 'rules' | 'audio' | 'options' | 'avatar' | 'replace' | 'career' | 'seals' | 'history' | 'paused' | 'damaged';
export interface Model {
  lan?: import('./lan.js').Lan;
  preferences: TablePreferences;
  study: StudyLog;
  studyArchive?: ArchivedRound;
  cleared: number;
  journeyMatch?: Match;
  arenas:Partial<Record<ArenaMode,Match>>;
  arenaMode:ArenaMode;
  arenaRecords:ArenaRecords;
  runCoach?:boolean;
  career: Career;
  solved: number[];
  recent: ArchivedRound[];
  archived?: boolean;
  challenge?: Challenge;
  binding?: Binding;
  settings: Settings;
  scene: number;
  muted: boolean;
  audio: Preferences;
  motion: boolean;
  speed: number;
  watchSpeed: number;
  zoom: number;
  lacquer: boolean;
  paperUI: boolean;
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
  newSeal?: { start: number; count: number };
  // Anchor effects to the painted slots, not to the current viewport alone.
  dim = 0;
  veil(alpha: number): Op {
    const { x, y, w, h } = this.bounds;
    const opacity = Math.round(255 * alpha).toString(16).padStart(2, '0');
    return [0, x, y, w, h, opacity + (this.night ? '031416' : '102927'), 0];
  }
  seatStart = -1;
  seatEnd = -1;
  focus?: { actor: number; attacker?: number; burn: boolean };
  // Keep only the geometry under the modal. Its hit targets stay disabled.
  confirmation?: { hand: ExposedCardBox[]; trick: Board['trick'] };
  ownerEnd = 0;
  readonly flightShadows: Op[] = [];
  readonly cardOps: { start: number; end: number }[] = [];
  trick?: { start: number; cards: Card[]; seat: number; burn: boolean; gouji: boolean; shadowDx: number; pile: ReturnType<typeof trickLayout> };
  constructor(
    width: number,
    height: number,
    logical = false,
    edges: Insets = [0, 0, 0, 0],
    density?: number,
    readonly mobile = false,
    zoom = 100
  ) {
    this.portrait = width < height;
    this.scale = logical
      ? 1
      : this.portrait
        ? Math.min(width / 390, height / 560)
        : Math.min(width / 1320, height / 694);
    const factor = mobile ? 1 : zoom / 100;
    if (!logical && !density && !mobile) {
      this.scale = this.portrait
        ? Math.min(this.scale * factor, width / 330, height / 540)
        : Math.min(this.scale * factor, width / 880, height / 490);
    }
    // Window points (Android dp, Apple points, Windows DIPs) correspond to the
    // web table's CSS pixels. Keep the painted lobby's own design scale.
    if (!logical && density) {
      this.scale = this.portrait
        ? Math.max(width / 760, Math.min(density * factor, width / 320, height / 550))
        : Math.min(density * factor, width / 536, height / 300);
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
  private plaque(x: number, y: number, w: number, h: number, style = this.night ? 'ink' : 'paper') {
    const a = w / h;
    const ratio = a < 1.45 ? 1 : a < 3 ? 2 : a < 5 ? 4 : a < 7.5 ? 6 : a < 10.5 ? 9 : 12;
    this.photo(style + '-plaque-' + ratio + '.png', x, y, w, h);
  }
  private ribbon(x: number, y: number, items: [string, string, string, number][], h: number, font: number) {
    const width = items.reduce((sum, i) => sum + i[3], 0);
    this.plaque(x, y, width, h);
    const end = x + width;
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
      if (x < end - 0.5) this.rect(x - 0.5, y + 6, 1, h - 12, this.night ? '846E50' : 'CEB78D');
    }
  }
  button(key: string, title: string, cx: number, cy: number, w: number, h = 46, style = 'dark', size = 19) {
    const mode = style === 'light' ? (this.night ? 'night' : 'paper') : style === 'green' ? 'dark' : style;
    this.photo(mode + '-button.png', cx - w / 2, cy - h / 2, w, h);
    const undo = key === 'undo' && w >= 51;
    if (undo) this.icon('', 'Undo2', cx - w / 2 + 11, cy, size * 0.94, 0);
    this.text(
      title,
      cx + (undo ? 6 : 0),
      cy,
      size,
      key === 'gouji' ? (this.night ? gold : '995410') : mode === 'paper' || mode === 'gold' ? ink : ivory,
      w - (undo ? 20 : 10),
      true
    );
    this.area(key, cx - w / 2, cy - h / 2, w, h);
  }
  paint(m: Model, v?: PlayerTableView, customSheet?: (dialog: Board, model: Model) => boolean) {
    const { w, h } = this;
    const full = this.bounds;
    const sw = Math.max(full.w, (full.h * 1672) / 941),
      sh = (sw * 941) / 1672;
    this.night = m.scene === 1 && !(m.playing && m.paperUI);
    const [landmark, target] = portraitFocus[m.scene];
    const left = this.portrait
      ? Math.max(full.w - sw, Math.min(0, full.w * target - sw * landmark))
      : (full.w - sw) / 2;
    this.photo(scenes[m.scene] + '.jpg', full.x + left, full.y + (full.h - sh) / 2, sw, sh);
    if (m.playing && v) this.table(m, v, !!customSheet);
    else this.lobby(m, !!customSheet);
    if (m.sheet || (m.playing && v?.settlement && !m.challenge)) {
      this.dialogStart = this.ops.length;
      if (this.mobile && m.sheet === 'confirmPlay') this.confirmation = { hand: this.handBoxes, trick: this.trick };
      this.cardOps.length = 0;
      this.trick = undefined;
      const factor = Math.min(1, w / 660, h / 550);
      const dialog = new Board(w / factor, h / factor, true, undefined, undefined, this.mobile);
      this.rect(full.x, full.y, full.w, full.h, 'A400181C');
      if (m.sheet) {
        if (!customSheet?.(dialog, m)) dialog.modal(m);
      } else roundReport(dialog, m);
      if (dialog.newSeal) {
        const { start, count } = dialog.newSeal;
        this.newSeal = { start: this.ops.length + start, count };
      }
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
  private zoomTools(percent: number, right: number, y: number, height: number) {
    const compact = height < 32;
    const unit = compact ? 27 : 34,
      value = compact ? 45 : 54;
    const x = right - unit * 2 - value;
    this.ribbon(
      x,
      y,
      [
        ['zoomOut', '', '−', unit],
        ['zoomReset', '', percent + '%', value],
        ['zoomIn', '', '+', unit],
      ],
      height,
      compact ? 12 : 14
    );
    return x - 8;
  }
  private stamp(x: number, y: number, label: string, size: number) {
    const h = size * 1.58;
    this.rect(x - size / 2, y - h / 2, size, h, seal, 2);
    this.rect(x - size / 2 + 2, y - h / 2 + 2, size - 4, h - 4, 'F7CC97', 1);
    this.rect(x - size / 2 + 3, y - h / 2 + 3, size - 6, h - 6, seal, 1);
    this.text(label[0], x, y - size * 0.31, size * 0.61, ivory, size - 4);
    this.text(label[1], x, y + size * 0.31, size * 0.61, ivory, size - 4);
  }
  lobby(m: Model, menuTools = false) {
    const { w, h, portrait: p } = this;
    const night = this.night, fg = night ? ivory : ink;
    const x = p ? w * 0.5 : w * 0.306,
      k = p ? Math.min(0.71, (w - 12) / 456) : Math.min(1, (h - 90) / 407),
      cy = p ? h * 0.56 : Math.max(80 + 194 * k, h * 0.39);
    const a = m.settings,
      match = m.match,
      resume = match && match.series.result === null;
    if (!menuTools) this.photo((night ? 'ink' : 'paper') + '-wash.png', x - 425 * k, cy - 390 * k, 850 * k, 780 * k);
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
    this.area('avatar', edge, 5, av + (p ? 98 : 118), av + 10);
    this.text(menuTools ? tier(m.career).title : '齐鲁牌友', edge + av + (p ? 40 : 50), 9 + av / 2,
      p ? 14 : 18, fg, p ? 64 : 84, true);
    this.icon('', 'UserRoundPen', edge + av + (p ? 83 : 104), 9 + av / 2, p ? 14 : 17, 0);
    if (menuTools) {
      this.ribbon(w - edge - 52, 14, [['sound', m.muted ? 'VolumeX' : 'Volume2', '', 52]], 42, 16);
      const scale = Math.min(1.14, (h - 92) / 546, (w - 22) / 472);
      const cx = p ? w * 0.5 : w * 0.29;
      const y = (h - 546 * scale + 68) * 0.5;
      const paper = night ? 'ink-wash.png' : 'paper-wash.png';
      this.photo(paper, cx - 428 * scale, y - 256 * scale, 856 * scale, 1110 * scale);
      this.photo((night ? 'night' : 'day') + '.png', cx - 202.5 * scale, y, 405 * scale, 116 * scale);
      this.photo('stroke.png', cx - 209 * scale, y + 129 * scale, 418 * scale, 82 * scale);
      this.photo(resume ? 'resume.png' : 'quick.png', cx - 98 * scale, y + 145 * scale, 196 * scale, 52 * scale);
      this.area(resume ? 'resume' : 'start', cx - 198 * scale, y + 129 * scale, 396 * scale, 82 * scale);
      const rules = resume ? match.state.rules : RULE_PRESETS[a.preset];
      const config = resume ? match.settings : a;
      const summary = [rules.name.split('·')[0], config.decks + ' 副牌', BOT_LEVEL_NAMES[config.level],
        resume ? '第 ' + match.state.roundNumber + ' 局' : SERIES_NAMES[a.series]];
      this.text(summary.join('  ·  '), cx, y + 233 * scale, 17 * scale, fg, 450 * scale);
      const items = [
        ['options', 'RotateCcw', resume ? '另开新局' : '对局设置'],
        ['lan', 'Users', '好友联机'],
        ['arena', 'Trophy', '齐鲁守擂'],
        ['journey', 'BookOpen', '山东够级江湖'],
        ['challenges', 'Layers', '残局挑战'],
        ['career', 'History', '牌友生涯'],
        ['rules', 'BookOpen', '玩法说明'],
        ['preferences', 'SlidersHorizontal', '设置'],
        ['quit', 'LogOut', '退出'],
      ];
      const step = 278 / items.length;
      for (const [i, [key, icon, label]] of items.entries()) {
        const row = y + (259 + step * (i + 0.5)) * scale;
        this.icon('', icon, cx - 92 * scale, row, 23 * scale, 0);
        this.text(label, cx + 14 * scale, row, 25 * scale, fg, 186 * scale, true);
        this.area(key, cx - 154 * scale, row - (step-2)/2 * scale, 308 * scale, (step-2) * scale);
      }
    } else {
      const top: [string, string, string, number][] = [
        ['sound', m.muted ? 'VolumeX' : 'Volume2', '', p ? 41 : 52],
        ['scene', 'Images', p ? '' : '场景', p ? 43 : 89],
        ['rules', 'BookOpen', p ? '玩法' : '玩法说明', p ? 72 : 124],
      ];
      const toolsX = w - edge - top.reduce((sum, t) => sum + t[3], 0);
      this.ribbon(toolsX, p ? 12 : 14, top, p ? 36 : 42, p ? 14 : 16);
      if (!this.mobile && (!p || toolsX > 275)) this.zoomTools(m.zoom, toolsX - 8, p ? 12 : 14, p ? 36 : 42);
      const title = night ? 'night' : 'day';
      this.photo(title + '.png', x - 233 * k, cy - 194 * k, 424 * k, 121 * k);
      this.stamp(x + 209 * k, cy - 132 * k, '单机', 32 * k);
      this.photo('stroke.png', x - 228 * k, cy - 52 * k, 456 * k, 86 * k);
      this.photo(resume ? 'resume.png' : 'quick.png', x - 104 * k, cy - 37 * k, 208 * k, 54 * k);
      this.area(resume ? 'resume' : 'start', x - 224 * k, cy - 52 * k, 448 * k, 86 * k);
      const status = resume
        ? match.state.rules.name.split('·')[0] + '  ·  第 ' + match.state.roundNumber + ' 局'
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
      this.plaque(x - 219 * k, cy + 114 * k, 438 * k, 87 * k);
      actions.forEach(([key, icon, label], i) => {
        const x1 = x + (i - 1) * 145 * k;
        this.icon('', icon, x1, cy + 139 * k, 25 * k, 0);
        this.text(label, x1, cy + 177 * k, 19 * k, fg, 132 * k, true);
        this.area(key, x1 - 68 * k, cy + 110 * k, 136 * k, 92 * k);
        if (i < 2) this.rect(x1 + 72 * k, cy + 126 * k, 1, 53 * k, night ? '718A78' : 'BC9B65');
      });
    }
    const ix = p ? w - 33 : w * 0.695,
      iy = p ? 88 : Math.max(80, h * 0.146),
      sz = p ? 17 : 26;
    this.photo((night ? 'ink' : 'paper') + '-wash.png', ix - sz * 2.3, iy - sz * 2, sz * 4.6, sz * 10);
    [...titles[m.scene]].forEach((ch, i) => this.text(ch, ix, iy + i * sz * 1.34, sz, fg, sz * 1.7, true));
    this.stamp(ix, iy + sz * 5.6, '齐鲁', sz * 1.1);
    this.area('scene', ix - 33, iy - 18, 66, sz * 7);
  }
  table(m: Model, v: PlayerTableView, menuTools = false) {
    const { w, h, portrait: p } = this,
      match = m.lan?.board ?? m.match!,
      a = m.lan?.board ? m.lan.board.actor : actor(m.match!.state);
    const finished = !!v.seats[0].finishRank;
    const metrics = computeTableMetrics(w, h, finished, 0, {
      mobile: this.mobile,
      zoom: this.mobile ? 1 : m.zoom / 100,
      replay: !!m.cursor,
    });
    const compact = metrics.compact;
    const small = p || compact;
    this.metrics = metrics;
    const { series } = match;
    const night = this.night,
      plaque = night ? 'night-button.png' : 'paper-button.png',
      fg = night ? ivory : ink;
    const full = this.bounds;
    const moon = m.scene === 1;
    const last = v.currentTrick.lastPlay ?? v.currentTrick.uncontestedBurn;
    const kind = v.turnSubState.kind;
    const duel = kind === 'GOUJI_OPPONENT',
      asking = kind === 'BURN_WINDOW';
    this.dim = combatOpacity(duel || asking, !!v.luanChanActive);
    if (this.dim) this.ops.push(this.veil(this.dim));
    if (m.lacquer) this.rect(full.x, full.y, full.w, full.h, moon ? '52041315' : '48092222');
    if (last || m.lacquer) {
      const { x, y } = metrics.trickCenter;
      const pw = metrics.arena.w * 0.88,
        ph = metrics.arena.h * 0.91;
      this.ops.push([
        1,
        x - pw / 2,
        y - ph / 2,
        pw,
        ph,
        m.lacquer || moon ? 'pool.png' : 'light-pool.png',
        m.lacquer ? (moon ? 0.42 : 0.32) : moon ? 0.28 : 0.18,
      ]);
    }
    this.photo((night ? 'ink' : 'paper') + '-top.png', full.x, full.y, full.w, (p ? 49 : 70) - full.y);
    const score = series.mode === 'points6' ? series.points : series.wins;
    const showTitle = !p && w >= 720;
    const toolbarH = compact ? 26 : 30;
    const pad = small ? 6 : 14,
      topBar = compact ? 2 : 6;
    const shareHeader = compact && metrics.largeCards;
    const showLabels = !small && w >= 1100;
    const slot = shareHeader && w < 600 ? 30 : small ? 34 : 36;
    if (showTitle) {
      const tw = compact ? 78 : 94;
      this.photo((night ? 'night' : 'day') + '.png', pad, topBar, tw, toolbarH);
      this.stamp(pad + tw + 8, topBar + toolbarH * 0.5, '齐鲁', compact ? 10 : 13);
    }
    const left = pad + (showTitle ? (compact ? 101 : 124) : 0);
    if (menuTools && !m.cursor) {
      const pauseW = small ? 42 : 76;
      const right = w - pad - pauseW - slot;
      this.ribbon(right, topBar, [
        ['sound', m.muted ? 'VolumeX' : 'Volume2', '', slot],
        ['paused', 'Pause', small ? '' : m.lan ? '菜单' : '暂停', pauseW],
      ], toolbarH, 14);
      const room = (shareHeader ? (w - metrics.topSeatW) / 2 : right) - left - 8;
      const width = Math.min(room, small ? 115 : 162);
      if (width >= 45) {
        const title = (m.practice ? '重打  ·  ' : '') + '第 ' + v.roundNumber + ' 局';
        this.plaque(left, topBar, width, toolbarH);
        const caption = !m.lan && m.match?.arena ? arenaHud(m.match.arena,v.roundNumber) : m.challenge ? (m.challenge.index+1)+'  ·  '+themes[m.challenge.goal][0]
          : width < 105 ? title : title + '  ·  ' + score.join(' ∶ ');
        this.text(caption, left + width / 2,
          topBar + toolbarH / 2, small ? 12 : 13, fg, width - 8, true);
      }
    } else if (!menuTools) {
      const tools: [string, string, string, number][] = [
        ['speed', '', playPaces.find(p => p.speed === m.speed)!.label, slot],
        ['scene', 'Images', '', slot],
        ['sound', m.muted ? 'VolumeX' : 'Volume2', '', slot],
        ['paused', 'Pause', showLabels ? '暂停' : '', showLabels ? 68 : slot],
        ['home', 'LogOut', showLabels ? '存档退出' : '', showLabels ? 96 : slot],
      ];
      const right = w - pad - tools.reduce((sum, t) => sum + t[3], 0);
      const slots: [string, string, string, number][] = [
        ['history', 'History', showLabels ? '牌局记录' : '', showLabels ? 94 : small ? 37 : 46],
        ['rules', 'BookOpen', showLabels ? '规则' : '', showLabels ? 66 : small ? 37 : 46],
        ['redeal', 'RotateCcw', showLabels ? '重发牌' : '', showLabels ? 80 : small ? 37 : 46],
      ];
      const leftLimit = shareHeader
        ? (w - metrics.topSeatW) / 2
        : !this.mobile && (!p || w >= 454) && !m.cursor
          ? this.zoomTools(m.zoom, right - 8, topBar, toolbarH)
          : right;
      const room = leftLimit - left - 8 - slots.reduce((sum, t) => sum + t[3], 0);
      if (room >= 48)
        slots.push([
          'history',
          '',
          room < 100 ? '第' + v.roundNumber + '局' : '第 ' + v.roundNumber + ' 局  ·  ' + score.join(' ∶ '),
          Math.min(room, 142),
        ]);
      if (m.practice && !m.cursor)
        this.ribbon(
          left,
          topBar,
          [['endReview', 'History', '退出重打', small ? 105 : 125]],
          toolbarH,
          small ? 12 : 14
        );
      else if (!m.cursor) this.ribbon(left, topBar, slots, toolbarH, small ? 12 : 13);
      if (!m.cursor) this.ribbon(right, topBar, tools, toolbarH, small ? 12 : 13);
    }
    this.seatStart = this.ops.length;
    const attacker = duel || asking ? last?.seat : undefined;
    if (a != null) this.focus = { actor: a, attacker, burn: !!last?.isBurn };
    const centerPile = last ? trickLayout(metrics, last.cards.length) : undefined;
    const ownerWidth = (last?.isBurn || last?.isGouji) ? 170 : 150;
    const previous = v.currentTrick.history.slice(0, last ? -1 : undefined).reverse();
    for (let i = 0; i < 6; i++) {
      const s = v.seats[i],
        { x, y } = metrics.seatPos[i];
      const active = i === a;
      const strike = i === attacker;
      const owner = this.mobile && last?.seat === i;
      const cue = owner ? (last.isBurn ? '烧牌' : '已出') : strike
        ? last?.isBurn
          ? '烧牌'
          : '出击'
        : active && duel
          ? last?.isBurn
            ? '可解烧'
            : '应战'
          : active && asking
            ? last?.isBurn
              ? '待反烧'
              : '待烧'
            : active && kind === 'GOUJI_YIELDED'
              ? '接牌'
              : undefined;
      const showCount = (m.practice || (m.challenge && m.challenge.goal !== 'point')) && i !== 0;
      const tag = s.finishRank ? RANK_LABELS[s.finishRank] : s.burningActive ? '烧牌'
        : showCount ? roles[i]+' '+s.handCount+'张' : roles[i];
      const horizontal = i === 3 && metrics.topSeatHorizontal;
      const sw = horizontal ? metrics.topSeatW : metrics.seatW,
        sh = horizontal ? metrics.topSeatH : metrics.seatH;
      const lx = x - sw / 2;
      let footLabel = '';
      const trim = (right: number, top: number) => {
        if (s.openedPoint || s.forfeitedPoint) {
          const size = small ? 14 : 18;
          const px = horizontal ? lx + size / 2 + 1 : right - size / 2 - 1;
          const stampY = top + 1 + (!horizontal && cue ? (small ? 15 : 19) : 0);
          this.plaque(px - size * 0.5, stampY, size, size, s.openedPoint ? 'alert' : 'ink');
          this.text(s.openedPoint ? '开' : '弃', px, stampY + size * 0.5, small ? 10 : 13, ivory, size - 2, true);
        }
        if (cue) {
          const height = small ? 15 : 19,
            width = Math.min(sw - 2, cue.length * (small ? 11 : 13) + 13);
          // Avoid the toolbar and action rows even on the shortest landscape.
          const cx = horizontal ? x + sh / 2 : x;
          const above = top - height >= topBar + toolbarH || (!small && i === 3 && top > height);
          let cy = horizontal ? y + sh * 0.25 : top + (above ? -1 : 1) * (height / 2 + 1);
          // Place the self badge across the frame edge if the player above
          // would otherwise cover it with their faction strip.
          if (i === 0 && !finished) {
            const clearance = metrics.seatPos[1].y + metrics.seatH * 0.53 + 2;
            cy = Math.max(cy, Math.min(top, clearance) + height / 2);
          }
          const bw = horizontal ? sw - sh : width;
          if (owner) {
            // Use the same ink and gold as the plaque, distinct from the gold turn highlight.
            const color = last.isBurn ? seal : pine;
            if (horizontal) {
              this.rect(cx - bw / 2, y, bw, sh / 2, color, 2);
              this.text(cue, cx, cy, 12, ivory, bw - 4, true);
            } else {
              const tagW = Math.min(sw - 5, 36);
              const tagY = top + 2;
              this.rect(lx + 1, tagY, tagW, 17, gold, 4);
              this.rect(lx + 2, tagY + 1, tagW - 2, 15, color, 3);
              this.text(cue, lx + 1 + tagW / 2, tagY + 8.5, 11.5, ivory, tagW - 2, true);
            }
            return;
          }
          this.plaque(cx - bw / 2, cy - height * 0.5, bw, height, strike ? 'alert' : 'focus');
          this.text(cue, cx, cy, small ? 11 : 13, strike ? ivory : ink, bw - 4, true);
        }
      };
      // The opponent's landscape nameplate also needs the last action chip.
      if (i !== 0 && i !== last?.seat && v.phase === 'PLAYING') {
        const play = previous.find((entry) => entry.seat === s.seat);
        const label = play
          ? trickCardLabel(play.cards)
          : !active && !s.lastPlayedCards.length
            ? s.lastActionLabel
            : '';
        if (label) {
          const width = sw;
          const l = small ? 44 : Math.max(42, label.length * 7.4 + 14),
            chipH = small ? 19 : 20;
          const next = x + (i <= 3 ? 1 : -1) * (width / 2 + 6 + l / 2);
          const cy = y - (p && w <= 400 && i === 3 ? metrics.seatH * 0.22 : 0);
          // A wide pile can leave no room for an extra chip beside a portrait seat.
          const pileOverlap =
            p &&
            i !== 3 &&
            centerPile &&
            Math.abs(next - w / 2) < (Math.max(centerPile.maxRowW, this.mobile ? ownerWidth : 134) + l) / 2 + 3 &&
            cy + chipH / 2 > centerPile.topY &&
            cy - chipH / 2 < centerPile.topY + centerPile.totalH + centerPile.plaqueGap + centerPile.pillH;
          if (pileOverlap && !s.finishRank && !s.burningActive) footLabel = label;
          else {
            this.plaque(next - l / 2, cy - chipH / 2, l, chipH);
            this.rect(next + (i <= 3 ? 4 - l / 2 : l / 2 - 6), cy - 5.5, 2, 11, '8CB83324');
            this.text(label, next, cy, 11, fg, l - 8);
          }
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
        if (!cue) this.text(tag, x + height * 0.5, y + height * 0.25, 11, ivory, width - height - 4, true);
        trim(left + width, top);
        continue;
      }
      const zoom = active ? (p ? 1.045 : compact ? 1.03 : 1.055) : strike ? (compact ? 1.02 : 1.035) : 1;
      const side = sw * zoom, height = sh * zoom, left = x - side / 2, top = y - height / 2;
      const role = i === 3 ? 3 : i % 2 ? 1 : 2;
      const played = i === last?.seat;
      const state = active ? 'active' : strike ? 'attack' : played ? 'played' : 'idle';
      const opacity = (duel || asking) && !strike && !active ? 0.74 : 1;
      const strip = Math.max(14, Math.round(sw * 0.23)) * zoom;
      const foot = height - side;
      this.ops.push([1, left - side / 44, top - height / 54, side * 46 / 44, height * 56 / 54,
        'seat-' + (night ? 'night' : 'day') + '-' + role + '-' + state + '.png', opacity]);
      this.ops.push([1, left + 2, top + 2, side - 4, side - 4, 'avatar-seat-' + match.avatars[i] + '.png',
        (active || played || a == null ? 1 : 0.84) * opacity]);
      if (i !== 0 || s.nickname !== '我') {
        this.rect(left + 2, top + side - strip, side - 4, strip, night ? 'DB071B1C' : 'DBF6EFE0');
        this.text(s.nickname, x, top + side - strip / 2,
          Math.max(10, Math.min(13, Math.round(sw * 0.145))) * zoom, fg, side - 6, true);
      }
      const color = active ? '241504' : role === 3 ? 'FFECC8' : role === 2
        ? night ? gold : '6F4411' : night ? 'C8D8D2' : '3B4D49';
      this.text(footLabel || tag, x, top + height - foot / 2,
        Math.max(10, Math.min(11.5, Math.round(sw * 0.13))) * zoom, color, side - 5, true);
      trim(left + side, top);
    }
    this.seatEnd = this.ops.length;
    const selected = v.myHand.filter((c) => m.selected.has(c.id));
    const deciding = v.allowedActions.length > 0,
      choice = playChoice(v, selected);
    // The active portrait already identifies the next seat. Reserve the
    // hand toolbar for decisions the player can act on.
    const prompt = deciding && !m.auto
      ? (selected.length && choice.issue) || handPrompt(v, selected) || ''
      : '';
    const { y: cy } = metrics.trickCenter;
    if (last && centerPile) {
      const pile = centerPile;
      const { cardW, cardH, pillH: bh, topY, totalH, plaqueGap } = pile;
      const start = this.ops.length;
      const shadowDx = night ? 3 : -2.5;
      this.trick = { start, cards: last.cards, seat: last.seat, burn: last.isBurn, gouji: last.isGouji, shadowDx, pile };
      last.cards.forEach((c, i) => {
        const { tx, ty } = pile.at(i);
        this.flightShadows.push([
          0,
          tx - cardW * 0.46 + shadowDx,
          ty - cardH * 0.46 + 4.5,
          cardW * 0.92,
          cardH * 0.92,
          '38031416',
          cardW * 0.07,
        ]);
        this.photo(face(c), tx - cardW * 0.5, ty - cardH * 0.5, cardW, cardH);
      });
      const who = last.seat === 0 ? '我' : v.seats[last.seat].nickname;
      const pattern = trickCardLabel(last.cards);
      const mark = last.isBurn ? '烧' : last.isGouji ? '够' : '';
      if (this.mobile) {
        const label = who + ' · ' + pattern;
        const bw = Math.min(metrics.trickCenter.maxW, ownerWidth);
        const x = pile.cx - bw / 2, y = topY + totalH + plaqueGap;
        const mid = y + bh / 2, right = x + bw;
        const av = bh - 6;
        const end = right - (last.seat === 0 ? 7 : 22);
        const textLeft = x + av + 11, textRight = end - (mark ? 21 : 0);
        this.rect(x, y + 1.5, bw, bh, '48031416', 7);
        this.rect(x, y, bw, bh, gold, 7);
        this.rect(x + 1.2, y + 1.2, bw - 2.4, bh - 2.4, last.isBurn ? seal : pine, 6);
        this.photo('avatar' + match.avatars[last.seat] + '.png', x + 4, y + 3, av, av);
        this.rect(x + av + 7, y + 5, 1, bh - 10, '99F6D28C');
        this.text(label, (textLeft + textRight) / 2, mid, compact ? 13 : 14, ivory, textRight - textLeft, true);
        if (mark) {
          this.rect(end - 18, mid - 8, 16, 16, last.isBurn ? gold : 'B83324', 3);
          this.text(mark, end - 10, mid, 11, last.isBurn ? ink : ivory, 14, true);
        }
        if (last.seat !== 0) {
          const pos = metrics.seatPos[last.seat];
          const angle = Math.atan2(pos.y - pile.cy, pos.x - pile.cx);
          this.ops.push([1, right - 21, mid - 8, 16, 16, 'owner-arrow.png', 1, angle]);
        }
        this.ownerEnd = this.ops.length;
      } else {
        const font = small ? 11.5 : 13;
        const nameW = who.length * font + 4;
        // Ranks and spaces need less room than full-width Chinese characters.
        const narrow = pattern.match(/[A-Z0-9 ]/g)?.length ?? 0;
        const patternW = Math.max(32, (pattern.length - narrow * 0.34) * font + 6);
        const stamp = mark ? bh - 3 : 0;
        const bw = Math.min(metrics.trickCenter.maxW, bh + nameW + patternW + stamp + 29);
        const y = topY + totalH + plaqueGap;
        const x = pile.cx - bw / 2, mid = y + bh / 2;
        const left = x + bh + 4, right = x + bw - stamp - 8;
        const divider = left + (right - left) * (nameW + 8) / (nameW + patternW + 16);
        this.plaque(x, y, bw, bh, last.isBurn ? 'alert' : 'ink');
        this.photo('avatar' + match.avatars[last.seat] + '.png', x + 4, y + 3, bh - 6, bh - 6);
        this.text(who, (left + divider - 6) / 2, mid, font, ivory, divider - left - 6, true);
        this.rect(divider, y + 7, 1, bh - 14, '99F6D28C');
        this.text(pattern, (divider + 6 + right) / 2, mid, font, gold, right - divider - 6, true);
        if (mark) {
          const sz = bh - 8, end = x + bw - 5;
          this.rect(end - sz, y + 4, sz, sz, last.isBurn ? gold : 'B83324', 2);
          this.text(mark, end - sz / 2, mid, small ? 9.5 : 10.5, last.isBurn ? ink : ivory, sz - 1, true);
        }
      }
    } else if (v.phase === 'TRIBUTING' || v.phase === 'RETURNING_TRIB') {
      const phase = v.phase === 'TRIBUTING' ? '进贡' : '还贡';
      const label = a !== null && a !== 0 ? v.seats[a].nickname + ' · ' + phase : phase;
      this.photo(night ? 'ink-wash.png' : 'paper-wash.png', w / 2 - 146, cy - 75, 292, 150);
      this.text(label, w / 2, cy, compact ? 16 : p ? 20 : 24, fg, 240, true);
    }
    if (m.cursor) {
      this.targets = [];
      const c = m.cursor;
      const status = '第 ' + (c.index + 1) + ' / ' + c.count + ' 手  ·  ' + c.description;
      const panelW = Math.min(554, w - (showTitle ? 258 : 16));
      const panelX = (w - panelW)/2;
      const textW = Math.min(224, panelW*0.61);
      const left = panelX+textW+9, length = panelW-textW-30;
      const cy = compact ? 15 : 21;
      this.plaque(panelX, 2, panelW, compact ? 26 : 38);
      this.text(status,panelX+textW/2+4,cy,small ? 12 : 14,fg,textW-10,true);
      const pos = length*c.index/Math.max(1,c.count-1);
      this.rect(left,cy-2,length,4,night ? '547770' : 'D9C399',2);
      if (pos) this.rect(left,cy-2,pos,4,night ? gold : jade,2);
      this.rect(left+pos-6,cy-6,12,12,night ? gold : seal,6);
      this.area('seek',left-8,cy-13,length+16,26);
      const items = [
        ['earlier', '上一步'],
        ['later', '下一步'],
        ['myMove', '我的决策'],
        ['retry', c.retry ? '从此重打' : '待我出牌'],
        ['endReview', m.archived ? '返回牌谱' : '原战报'],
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
    if (m.challenge?.done !== undefined) {
      this.targets = [];
      if (!finished) {
        const columns = groupCards(v.myHand);
        this.hand(v, m.selected, metrics, columns, handPresentation(v, columns));
        this.targets = [];
        this.handBoxes = [];
      }
      return;
    }
    if (v.settlement) return;
    if (finished) {
      const y = h - (p ? 66 : 44);
      if (m.lan) {
        this.text('已走科  ·  等待其他牌友',w/2,y+12,16,fg,268,true);
        return;
      }
      this.button('watchSpeed', '观战  ' + m.watchSpeed + '×', w / 2 - 62, y + 15, 108, 31, 'light', 13);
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
      buttons.push(['play', choice.label, choice.issue ? 'light' : v.allowedActions.includes('BURN_PLAY') ? 'seal' : 'gold', small ? 52 : 72]);
      if (v.allowedActions.includes('YIELD_TO_TEAM')) buttons.push(['yield', '让牌']);
      if (v.allowedActions.includes('PASS'))
        buttons.push(['pass', v.allowedActions.includes('BURN_PLAY') ? '不烧' : '过']);
      if (!opening) buttons.push(['hint', '提示']);
    }
    if (m.challenge) buttons.push(['retryPuzzle', '重试']);
    else buttons.push(['auto', m.auto ? '取消托管' : '托管', m.auto ? 'gold' : 'light', m.auto ? 86 : 60]);
    const extras: typeof buttons = [];
    if (!opening && !m.auto) {
      if (this.quick.length) extras.push(['gouji', '选够级牌', 'light', 86]);
      extras.push(['undo', '撤回', 'light', 56], ['clear', '清空', 'light', 56]);
    }
    const bh = compact ? 25 : p ? 28 : 30;
    const bottom = metrics.actionBarBottom;
    const gap = small ? 4 : 7;
    const maxW = p ? w - (metrics.seatW + 21) : w - 2 * (metrics.seatW + 18);
    type Item = (typeof buttons)[number];
    const row = (items: typeof buttons, y: number) => {
      if (!items.length) return;
      const ideal = (b: Item) => (b[3] ?? (small ? 52 : 58)) * (compact ? 0.93 : 1) + gap;
      const visible = items.filter(([key]) =>
        key === 'undo' ? m.undo.length > 0 : key === 'clear' ? selected.length > 0 : true
      );
      // Center the desktop controls above the hand, clear of the self portrait.
      const sum = (p ? visible : items).reduce((n, b) => n + ideal(b), 0);
      const tools = items.filter(([key]) => key === 'undo' || key === 'clear').reduce((n, b) => n + ideal(b), 0);
      const k = Math.min(1, maxW / sum);
      const center = small ? w / 2 : metrics.handArea.x + metrics.handArea.w / 2;
      let left = p ? w - 6 - sum * k : Math.min(w - 8 - sum * k, center - (sum - tools) * k / 2);
      for (const b of visible) {
        const width = ideal(b) * k;
        const origin = p && b[0] === 'prompt' ? w - 6 - maxW : left;
        const x = origin + width / 2;
        if (b[0] === 'prompt') {
          if (b[1]) {
            this.plaque(origin + gap / 2, y - bh / 2, width - gap, bh);
            this.text(b[1], x, y, small ? 11 : 12, fg, width - gap - 6, true);
          }
        } else {
          const disabled = b[0] === 'play' && !!choice.issue;
          this.button(b[0], b[1], x, y, width - gap, bh, b[2] ?? 'light', 13);
          if (disabled) this.rect(left + gap / 2, y - bh / 2, width - gap, bh, night ? '780E2432' : '7CF6ECD6', 4);
        }
        left += width;
      }
    };
    const hint: Item = ['prompt', prompt, undefined, small ? (p ? 98 : 95) : 94];
    const tools = prompt ? [hint, ...extras] : extras;
    if (p) {
      row(buttons, bottom - 48);
      row(tools, bottom - 15);
    } else row([...buttons, ...tools], bottom - metrics.actionH * 0.5);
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
          this.rect(
            x + cardW * 0.03 + (this.night ? 1 : -1) * (marked ? 3 : 1.6),
            y + cardH * 0.03 + (marked ? 5.5 : 2.6),
            cardW * 0.94,
            cardH * 0.94,
            marked ? '52041618' : '2E041618',
            cardW * 0.07
          );
          this.photo(face(c), x, y, cardW, cardH);
          if (marked)
            this.photo('pick-ring.png', x - cardW / 35, y - cardH / 50, (cardW * 222) / 210, (cardH * 312) / 300);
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
    this.photo('ledger.png', x - width / 2, top, width, height);
    this.text(title, x, top + 44, 30, ink, width - 55, true);
    this.rect(x - width / 2 + 32, top + 79, width - 64, 1, 'CEB685');
    for (const dir of [-1, 1])
      this.ops.push([1, x + dir * (width * 0.36) - 30, top + 42, 60, 4, 'gold-ray.png', 0.9]);
    return top;
  }
  modal(m: Model) {
    const x = this.w / 2,
      a = m.settings;
    const close = (y: number, text = '返回') => this.button('back', text, x, y, 189, 52, 'green', 21);
    if (m.sheet === 'recovery') {
      const y = this.panel(544, 274, '存档异常');
      this.text('可恢复到上一次保存的进度', x, y+135, 19, ink, 480);
      this.button('back','取消',x-172,y+216,126,50,'light',18);
      this.button('overwrite','另开新局',x-20,y+216,154,50,'light',18);
      this.button('recover','恢复备份',x+153,y+216,168,50,'green',18);
      return;
    }
    if (m.sheet === 'saveFailed') {
      const y = this.panel(524, 274, '保存失败');
      this.text('退出会丢失未保存的进度',x,y+135,19,ink,470);
      this.button('back','暂不保存',x-106,y+216,178,50,'light',18);
      this.button('retrySave','重试',x+106,y+216,178,50,'green',18);
      return;
    }
    if (['arena','arenaReplace','prize','partner'].includes(m.sheet)) return arenaPage(this,m);
    if (m.sheet === 'coach') return coachPage(this,m);
    if (m.sheet === 'journey') return journeyPage(this,m);
    if (m.sheet === 'challenges' || m.sheet === 'challengeEnd') return challengePage(this,m);
    if (m.sheet === 'career' || m.sheet === 'seals' || m.sheet === 'archive') return careerPage(this, m);
    if (m.sheet === 'confirmPlay') {
      const cards = (m.lan?.board?.view.myHand ?? m.match!.state.seats[0].hand).filter(c => m.selected.has(c.id));
      const y = this.panel(530, 274, '确认出牌？');
      this.text(trickCardLabel(cards), x, y + 133, 22, ink, 455);
      this.button('back', '取消', x - 106, y + 217, 163, 50, 'light', 18);
      this.button('playNow', '出牌', x + 106, y + 217, 163, 50, 'green', 18);
    } else if (m.sheet === 'options') {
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
      const y = this.panel(620, 498, '玩法说明');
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
      const y = this.panel(510, 435, '牌局暂停');
      this.button('scene', titles[m.scene] + '  ›', x - 108, y + 131, 196, 53, 'light');
      this.button('history', '牌局记录', x + 108, y + 131, 196, 53, 'light');
      this.button('audio', '声音设置', x - 108, y + 206, 196, 53, 'light');
      this.button('motion', m.motion ? '动画  ·  开启' : '动画  ·  关闭', x + 108, y + 206, 196, 53, 'light');
      this.button('lacquer', m.lacquer ? '桌面  ·  漆案' : '桌面  ·  临水', x - 108, y + 281, 196, 53, 'light');
      this.button('paperUI', m.paperUI ? '界面  ·  素笺' : '界面  ·  随景', x + 108, y + 281, 196, 53, 'light');
      this.button('home', m.practice ? '退出重打' : '存档返回', x - 108, y + 369, 196, 53, 'light');
      this.button('back', '继续对局', x + 108, y + 369, 196, 53, 'green');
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
        bad ? '重开将覆盖原存档，取消可保留。' : '新对局将覆盖当前存档。',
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
