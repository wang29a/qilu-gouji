import { tableOptions, tablePreferences, shortcuts, validKey, keyLabel, channels, frameRates, animationRates, windowSizes, type Channel } from '@gouji/table/preferences';
import { Review } from './review.js';
import { AudioDirector, preferences, type Preferences } from './audio.js';
import { canForfeitPoint } from '@gouji/engine';
import { groupCards } from '@gouji/table/groups';
import { quickFollows } from '@gouji/table/quickFollow';
import {
  DragSlideController,
  computeSlideSelection,
  smartTapSelection,
} from '@gouji/table/handInteraction';
import { BOT_LEVELS, RULE_PRESETS, SERIES_MODES, type PlayerTableView, type PublicGameEvent } from '@gouji/shared';
import { Timeline } from './motion.js';
import { actor, advance, deal, defaults, delay, playChoice, suggestion, viewFor, type Match } from './match.js';
import { Board, scenes, type Insets, type Model } from './paint.js';

const zoomLevels = [75, 80, 90, 100, 110, 125, 150];
export class Table {
  constructor(private readonly customSheet?: (dialog: Board, model: Model) => boolean) {}
  model: Model = {
    preferences: tablePreferences(),
    settings: { ...defaults },
    scene: 0,
    muted: false,
    motion: true,
    audio: preferences(),
    speed: 1,
    zoom: 100,
    lacquer: false,
    paperUI: false,
    undo: [],
    playing: false,
    auto: false,
    sheet: '',
    page: 0,
    selected: new Set(),
    notice: '',
  };
  board = new Board(1080, 628);
  private slide = new DragSlideController();
  private drag?: { x: number; y: number; start: number[]; adding: boolean; moved: boolean };
  private pressed = '';
  private volumeDrag?: { channel: Channel; x: number; w: number; previous: number };
  private clock = 0;
  private firstFlightFrame = false;
  private lastTime?: number;
  private dirty = false;
  private requestExit = false;
  private damaged = false;
  private sound = '';
  private fast = false;
  private parents: Model['sheet'][] = [];
  private timeline = new Timeline();
  private review?: Review;
  private director = new AudioDirector();
  private before?: PlayerTableView;
  private events: PublicGameEvent[] = [];
  private inactive = false;

  private load(raw: string) {
    if (!raw) return;
    try {
      const { version, match, settings, scene, muted, speed, motion, audio, zoom, lacquer, paperUI, preferences: savedOptions } =
        JSON.parse(raw);
      if (
        version !== 1 ||
        !settings ||
        !RULE_PRESETS[settings.preset] ||
        !BOT_LEVELS.includes(settings.level) ||
        ![4, 6].includes(settings.decks) ||
        !SERIES_MODES.includes(settings.series) ||
        !scenes[scene] ||
        ![1, 2, 4].includes(speed) ||
        typeof muted !== 'boolean'
      )
        throw Error();
      if (match) {
        const v = viewFor(match);
        if (
          v.seats.length !== 6 ||
          match.avatars.length !== 6 ||
          !Array.isArray(match.log) ||
          (!v.settlement && actor(match.state) === null)
        )
          throw Error();
      }
      Object.assign(this.model, {
        settings,
        lacquer: lacquer === true,
        paperUI: paperUI === true,
        scene,
        muted,
        speed,
        zoom: zoomLevels.includes(zoom) ? zoom : 100,
        match,
        audio: preferences(audio),
        preferences: tablePreferences(savedOptions),
        motion: motion !== false,
      });
    } catch {
      this.damaged = true;
      this.model.sheet = 'damaged';
    }
  }
  private begin(match: Match) {
    const m = this.model;
    this.fast = false;
    this.damaged = false;
    this.parents = [];
    Object.assign(m, { match, playing: true, auto: false, sheet: '', notice: '' });
    this.dirty = true;
    this.preselect();
    if (m.preferences.openingDeal) this.sound = 'deal';
  }
  private remember(prev: number[]) {
    const { undo, selected } = this.model;
    if (prev.length === selected.size && prev.every((id) => selected.has(id))) return;
    undo.push(prev);
    if (undo.length > 14) undo.shift();
  }
  private preselect() {
    this.model.undo = [];
    const m = this.model,
      v = viewFor(m.match!);
    m.selected.clear();
    if (
      v.allowedActions.includes('SUBMIT_TRIBUTE') ||
      v.allowedActions.includes('RETURN_TRIBUTE') ||
      (v.allowedActions.length && v.turnSubState.mustPlayFour)
    ) {
      for (const c of suggestion(v)) m.selected.add(c.id);
    }
  }
  private get replyingToGouji() {
    return this.before?.turnSubState.kind === 'GOUJI_OPPONENT';
  }
  private advance(key: string, confirmed = false) {
    const m = this.model,
      match = m.match!,
      v = viewFor(match);
    const selected = v.myHand.filter((c) => m.selected.has(c.id));
    const me = actor(match.state) === 0;
    if (key !== 'tick' && (!me || m.auto || !v.allowedActions.length)) return;
    if (key === 'tick' && !delay(match, m.auto, m.speed)) return;
    const pick = playChoice(v, selected);
    if (key === 'play' && pick.issue) throw Error(pick.issue);
    if (key === 'play' && pick.action.type === 'PLAY_CARDS' && m.preferences.confirmPlay && !confirmed) {
      m.sheet = 'confirmPlay';
      return;
    }
    this.sound = advance(
      match,
      key === 'tick'
        ? undefined
        : key === 'pass'
          ? { type: 'PASS' }
          : key === 'yield'
            ? { type: 'YIELD_TO_TEAM' }
            : pick.action,
      this.events
    );
    this.before = v;
    if (me || actor(match.state) === 0 || match.state.phase !== v.phase) {
      m.undo = [];
      this.drag = undefined;
      this.pressed = '';
    }
    this.dirty = true;
    if (
      me ||
      (actor(match.state) === 0 &&
        (match.state.phase !== 'PLAYING' ||
          (match.state.turnSubState.kind === 'LEAD' && match.state.turnSubState.mustPlayFour)))
    ) {
      this.preselect();
    }
    if (match.state.settlement) {
      this.fast = false;
      m.auto = false;
    }
  }
  private command(key: string) {
    const m = this.model,
      match = m.match;
    m.notice = '';
    if (key === 'zoomIn' || key === 'zoomOut' || key === 'zoomReset') {
      if (this.board.mobile) return;
      const next = key === 'zoomReset' ? 100 : zoomLevels[zoomLevels.indexOf(m.zoom) + (key === 'zoomIn' ? 1 : -1)];
      if (next && next !== m.zoom) {
        m.zoom = next;
        this.dirty = true;
      }
      return;
    }
    if (key === 'confirmQuit' && !m.playing && m.sheet === 'quit') {
      this.requestExit = true;
      return;
    }
    if (m.sheet === 'confirmPlay' && key === 'playNow') {
      m.sheet = '';
      this.advance('play', true);
      return;
    }
    const panel = ['preferences', 'graphics', 'audio', 'controls'].includes(m.sheet);
    m.binding = undefined;
    if (key === 'preferences' || key === 'graphics' || key === 'controls' || key === 'audio' || (key === 'quit' && !m.playing)) {
      if (m.sheet && !panel) this.parents.push(m.sheet);
      m.sheet = key;
      return;
    }
    if (panel && key === 'restore') {
      this.parents.push(m.sheet);
      m.sheet = 'restore';
      return;
    }
    if (m.sheet === 'restore' && key === 'applyReset') {
      Object.assign(m, { preferences: tablePreferences(), motion: true, scene: 0, muted: false, speed: 1,
        zoom: 100, lacquer: false, paperUI: false, audio: preferences() });
      this.dirty = true;
      this.command('back');
      return;
    }
    if (m.sheet === 'controls' && key.startsWith('bind-')) {
      m.binding = shortcuts.find(([id]) => key === 'bind-' + id)?.[0];
      return;
    }
    if (panel) {
      const pref = m.preferences;
      const option = tableOptions.find(item => item.key === key);
      if (option) pref[option.key] = !pref[option.key];
      else if (key === 'fullscreen' || key === 'vsync') pref[key] = !pref[key];
      else if (key.startsWith('resolution-')) pref.resolution = Number(key.slice(11));
      else if (key.startsWith('fps-')) pref.fps = frameRates[Number(key.slice(4))];
      else if (key.startsWith('rate-')) pref.animationRate = animationRates[Number(key.slice(5))];
      else if (key.startsWith('scene-')) m.scene = Number(key.slice(6));
      else if (key.startsWith('speed-')) m.speed = [1,2,4][Number(key.slice(6))];
      else if (key.startsWith('volume-')) {
        const channel = channels.find(([id]) => key === 'volume-' + id)?.[0];
        if (channel) pref.volume[channel] = pref.volume[channel] >= 100 ? 0 : Math.min(100,pref.volume[channel]+10);
      } else return this.basicCommand(key);
      this.dirty = true;
      return;
    }
    this.basicCommand(key);
  }
  private basicCommand(key: string) {
    const m = this.model, a = m.settings, match = m.match;
    if (key === 'presets' && m.sheet === 'options') {
      this.parents.push(m.sheet);
      m.sheet = 'presets';
      return;
    }
    if (m.sheet === 'presets' && key.startsWith('preset-')) {
      const index = Number(key.slice(7));
      if (RULE_PRESETS[index]) {
        a.preset = index;
        this.dirty = true;
        this.command('back');
      }
      return;
    }
    if (key === 'launch' && m.sheet === 'options') {
      // Keep the current match until the user explicitly confirms replacement.
      this.command(match && match.series.result === null ? 'replace' : 'start');
      return;
    }
    if (key === 'review' && match && !this.review) {
      const review = new Review(match);
      const entry = review.seek(0);
      this.review = review;
      m.cursor = entry.cursor;
      m.match = entry.match;
      m.sheet = '';
      m.selected.clear();
      m.undo = [];
      this.fast = false;
      return;
    }
    if (this.review && (key === 'home' || key === 'endReview' || (key === 'back' && !m.sheet))) {
      m.match = this.review.original;
      this.review = undefined;
      m.cursor = undefined;
      m.practice = false;
      m.auto = false;
      m.sheet = '';
      this.parents = [];
      this.fast = false;
      m.selected.clear();
      m.undo = [];
      return;
    }
    if (m.cursor && this.review) {
      if (key === 'retry' && m.cursor.retry) {
        m.cursor = undefined;
        m.practice = true;
        this.preselect();
      } else if (key === 'earlier' || key === 'later' || key === 'myMove') {
        const result =
          key === 'myMove'
            ? this.review.nextDecision(m.cursor.index)
            : this.review.seek(m.cursor.index + (key === 'earlier' ? -1 : 1));
        m.match = result.match;
        m.cursor = result.cursor;
      }
      return;
    }
    if (key === 'back') {
      if (m.sheet) {
        m.sheet = this.parents.pop() ?? '';
      } else if (m.playing) m.sheet = 'paused';
      return;
    }
    if (key === 'suspend') {
      if (m.playing && !m.sheet && !match?.state.settlement) m.sheet = 'paused';
      return;
    }
    if (key.startsWith('audio-')) {
      const field = key.slice(6) as keyof Preferences;
      if (Object.prototype.hasOwnProperty.call(m.audio, field)) {
        m.audio[field] = !m.audio[field];
        this.dirty = true;
      }
    } else if (key === 'lacquer' || key === 'paperUI') {
      m[key] = !m[key];
      this.dirty = true;
    } else if (key === 'motion') {
      m.motion = !m.motion;
      this.dirty = true;
    } else if (key === 'start') {
      if (this.damaged && m.sheet !== 'damaged') {
        m.sheet = 'damaged';
        return;
      }
      this.begin(deal(a));
    } else if (key === 'home') {
      m.undo = [];
      m.playing = false;
      m.auto = false;
      this.fast = false;
      this.parents = [];
      m.sheet = '';
      m.selected.clear();
    } else if (key === 'resume' && match) {
      m.playing = true;
      this.preselect();
    } else if (key === 'next' && match) this.begin(deal(match.settings, match));
    else if (
      key === 'paused' ||
      key === 'history' ||
      key === 'replace' ||
      key === 'options' ||
      key === 'rules' ||
      key === 'avatar'
    ) {
      if (m.sheet) this.parents.push(m.sheet);
      m.sheet = key;
      m.page = 0;
    } else if (key === 'older') m.page++;
    else if (key === 'newer') m.page--;
    else if (key === 'scene') {
      m.scene = (m.scene + 1) % scenes.length;
      this.dirty = true;
    } else if (key === 'speed') {
      m.speed = m.speed === 4 ? 1 : m.speed * 2;
      this.dirty = true;
    } else if (key === 'sound') {
      m.muted = !m.muted;
      this.dirty = true;
    } else if (key === 'preset') {
      a.preset = (a.preset + 1) % RULE_PRESETS.length;
      this.dirty = true;
    } else if (key.startsWith('avatar')) {
      a.avatar = Number(key.slice(6));
      this.dirty = true;
    } else if (key.startsWith('deck')) {
      a.decks = key === 'deck0' ? 4 : 6;
      this.dirty = true;
    } else if (key.startsWith('level')) {
      a.level = BOT_LEVELS[Number(key.slice(5))];
      this.dirty = true;
    } else if (key.startsWith('series')) {
      a.series = SERIES_MODES[Number(key.slice(6))];
      this.dirty = true;
    } else if (key === 'redeal' && m.sheet === 'paused' && match && !match.state.seats[0].finishRank) {
      m.sheet = '';
      this.parents = [];
      this.sound = 'deal';
    } else if (match && m.playing && !m.sheet && !match.state.settlement) {
      const old = Array.from(m.selected);
      if (key === 'redeal' && !match.state.seats[0].finishRank) {
        this.sound = 'deal';
      } else if (key === 'undo') {
        const ids = m.undo.pop();
        if (ids) m.selected = new Set(ids);
      } else if (key === 'gouji' && this.board.quick.length) {
        m.selected = new Set(this.board.quick);
        this.remember(old);
      } else if (key === 'auto') {
        m.undo = [];
        m.auto = !m.auto;
        m.selected.clear();
      } else if (key === 'finish' && match.state.seats[0].finishRank) this.fast = true;
      else if (key === 'clear') {
        m.selected.clear();
        this.remember(old);
      } else if (key === 'hint') {
        const v = viewFor(match);
        const cards = suggestion(
          v,
          v.myHand.filter((c) => m.selected.has(c.id))
        );
        if (!cards.length) m.notice = '没有可提示的牌，可选择过牌';
        if (cards.length) {
          m.selected = new Set(cards.map((c) => c.id));
          this.remember(old);
        }
      } else if (key === 'tick' || key === 'play' || key === 'pass' || key === 'yield') this.advance(key);
    }
  }

  private touch(type: string, x: number, y: number) {
    const m = this.model,
      boxes = m.cursor ? [] : this.board.handBoxes;
    const key = this.board.hit(x, y);
    x /= this.board.scale;
    y /= this.board.scale;
    if (type === 'down' && m.sheet === 'audio') {
      const bar = this.board.targets.find(t => t.key === key);
      const channel = channels.find(([id]) => key === 'volume-' + id)?.[0];
      if (bar && channel) {
        const inset = bar.w * 10 / 335;
        this.volumeDrag = { channel, x: bar.x + inset, w: bar.w - 2 * inset, previous: m.preferences.volume[channel] };
      }
    }
    if (this.volumeDrag) {
      const { channel, x: start, w, previous } = this.volumeDrag;
      m.preferences.volume[channel] = type === 'cancel' ? previous : Math.round(Math.min(1, Math.max(0, (x-start)/w)) * 100);
      if (type === 'up') this.dirty = true;
      if (type === 'up' || type === 'cancel') this.volumeDrag = undefined;
      return;
    }
    if (type === 'cancel') {
      if (this.drag) m.selected = new Set(this.drag.start);
      this.drag = undefined;
      this.pressed = '';
      this.slide.reset();
      return;
    }
    if (type === 'down') {
      this.pressed = key;
      this.drag = undefined;
      const hit = boxes.find((b) => key === 'card' + b.id);
      if (!hit || hit.locked || m.auto || !m.match) return;
      const v = viewFor(m.match);
      const clicked = v.myHand.find((c) => c.id === hit.id);
      if (!clicked || (v.turnSubState.mustPlayFour && v.allowedActions.includes('PLAY_CARDS'))) return;
      const columns = groupCards(v.myHand);
      const start = Array.from(m.selected);
      this.drag = { x, y, start, adding: !m.selected.has(hit.id), moved: false };
      this.slide.start(hit, x, y);
      m.selected = new Set(
        smartTapSelection({
          hand: v.myHand,
          columnCards: v.myHand.filter((c) => c.rank === clicked.rank),
          clicked,
          selectedIds: start,
          mayForfeit: canForfeitPoint(v, 0),
          opening: false,
          locked: false,
          responses: m.preferences.smartFollow ? quickFollows(v, columns) : new Map(),
        })
      );
      m.notice = '';
    } else if (
      this.drag &&
      (this.drag.moved ||
        Math.hypot(x - this.drag.x, y - this.drag.y) >= 7 ||
        (key.startsWith('card') && key !== this.pressed && type === 'drag'))
    ) {
      this.drag.moved = true;
      const sweptIds = this.slide.move(boxes, x, y);
      m.selected = new Set(
        computeSlideSelection({
          baseSelectedIds: this.drag.start,
          sweptIds,
          lockedIds: new Set(boxes.filter((b) => b.locked).map((b) => b.id)),
          adding: this.drag.adding,
          opening: false,
        })
      );
    }
    if (type === 'up') {
      if (this.drag) this.remember(this.drag.start);
      const apply = !this.drag && key === this.pressed && key && !key.startsWith('card');
      this.drag = undefined;
      this.pressed = '';
      this.slide.reset();
      if (apply) this.command(key);
    }
  }

  private shortcut(code: string) {
    const m = this.model;
    if (m.binding) {
      m.notice = '';
      if (code === 'escape') { m.binding = undefined; return; }
      if (!validKey(code)) return;
      const clash = shortcuts.find(([id]) => id !== m.binding && m.preferences.keys[id] === code);
      if (clash) { m.notice = keyLabel(code) + ' 已用于「' + clash[1] + '」'; return; }
      m.preferences.keys[m.binding] = code;
      m.binding = undefined;
      this.dirty = true;
      return;
    }
    if (code.startsWith('menu-') && (m.sheet || !m.playing || m.match?.state.settlement)) {
      const key = code.slice(5);
      if (this.board.targets.some(t => t.key === key)) this.command(key);
      return;
    }
    if (code === 'escape' && !m.playing && !m.sheet && this.customSheet) {
      this.command('quit');
      return;
    }
    if (m.cursor) {
      if (code === 'escape') this.command('endReview');
      return;
    }
    if (code === 'escape' && m.playing && !m.sheet && m.match?.state.settlement) {
      this.command('home');
      return;
    }
    if (m.sheet || !m.playing || !m.match || m.match.state.settlement || m.auto || this.drag) {
      if (code === 'escape') this.command('back');
      return;
    }
    const key = code === 'escape'
      ? (m.selected.size && this.board.targets.some(t => t.key === 'clear') ? 'clear' : 'paused')
      : shortcuts.find(([id]) => m.preferences.keys[id] === code)?.[0];
    if (key === 'play' && !m.preferences.enterPlay) return;
    if (!key || !this.board.targets.some((t) => t.key === key)) return;
    if (key === 'pass' && m.selected.size) return;
    if (key === 'play') {
      const view = viewFor(m.match);
      const cards = view.myHand.filter((c) => m.selected.has(c.id));
      if (!cards.length || playChoice(view, cards).issue) return;
      if (!view.turnSubState.mustPlayFour && canForfeitPoint(view, 0) && cards.some((c) => c.rank === '4')) return;
    }
    this.command(key);
  }

  event(
    type: string,
    width: number,
    height: number,
    x = 0,
    y = 0,
    raw = '',
    edges?: Insets,
    now = Date.now(),
    density = 1,
    mobile = false
  ) {
    const m = this.model;
    // Only presentation time is scaled. AI delays and speech stay on wall time.
    // Android computes the move, presents the first frame and saves it on
    // one worker. Do not count that work as time spent flying across the table.
    const elapsed = this.lastTime === undefined ? now : now - this.lastTime;
    this.clock += (this.firstFlightFrame ? Math.min(24, elapsed) : elapsed) * m.preferences.animationRate;
    this.firstFlightFrame = false;
    this.lastTime = now;
    // Painting never advances the match, touches storage or resets a move timer.
    if (type === 'hover' && !m.auto && !this.drag && !m.cursor)
      this.timeline.hover(this.board, x, y, this.clock, m.selected);
    if (type === 'frame' || type === 'hover')
      return {
        scale: this.board.scale,
        ...this.timeline.sample(this.board, this.clock, m.scene),
        repaintOnly: true,
        stopAudio: undefined,
        music: undefined,
        mix: undefined,
        after: 0,
        turn: '',
        sound: '',
        save: undefined,
      };
    if (type === 'suspend') this.inactive = true;
    else if (type === 'wake' || type === 'down' || type === 'load') this.inactive = false;
    const old = this.board;
    const oldSelection = m.selected;
    this.requestExit = false;
    this.before = undefined;
    this.events = [];
    this.sound = '';
    try {
      if (type === 'load') this.load(raw);
      else if (type === 'down' || type === 'drag' || type === 'up' || type === 'cancel') this.touch(type, x, y);
      else if (type === 'osFullscreen' || type === 'osWindowed') {
        this.touch('cancel', 0, 0);
        m.preferences.fullscreen = type === 'osFullscreen';
        this.dirty = true;
      }
      else if (type === 'zoomIn' || type === 'zoomOut' || type === 'zoomReset') {
        this.touch('cancel', 0, 0);
        this.command(type);
      } else if (type.startsWith('key:')) this.shortcut(type.slice(4));
      else if (type === 'back' || type === 'suspend' || type === 'tick' || type === 'resize') {
        if (type !== 'tick') this.touch('cancel', 0, 0);
        this.command(type);
      } else if (type === 'saveError') m.notice = '存档写入失败，请检查本机剩余空间';
    } catch (error) {
      m.notice = error instanceof Error ? error.message : '操作未完成';
      if (type === 'tick') {
        m.auto = false;
        this.fast = false;
        m.sheet = 'paused';
      }
    }
    const match = m.match;
    this.board = new Board(width, height, false, edges, m.playing ? density : undefined, mobile, m.zoom);
    const view = m.playing && match ? viewFor(match) : undefined;
    this.board.paint(m, view, this.customSheet);
    this.timeline.bind(
      this.board,
      old,
      old.scale !== this.board.scale && this.board.metrics && old.metrics ? 'resize' : type,
      this.clock,
      m.motion && !m.cursor && !this.inactive && !m.sheet && !this.fast,
      this.sound === 'deal',
      this.before,
      view,
      this.events
    );
    this.firstFlightFrame = mobile && m.motion && !this.fast && (this.sound === 'play' || this.sound === 'burn');
    const after = m.playing && !m.sheet && !m.cursor && match ? delay(match, m.auto, m.speed) : 0;
    const save =
      this.dirty && !this.damaged && !this.review
        ? JSON.stringify({
            version: 1,
            match,
            settings: m.settings,
            preferences: m.preferences,
            scene: m.scene,
            speed: m.speed,
            zoom: m.zoom,
            lacquer: m.lacquer,
            paperUI: m.paperUI,
            muted: m.muted,
            motion: m.motion,
            audio: m.audio,
          })
        : undefined;
    this.dirty = false;
    const stopAudio = m.muted || !!m.cursor || this.fast || this.inactive || !!m.sheet || !view;
    if (stopAudio) this.director.clear();
    const mix =
      !stopAudio && view && match && (this.before || this.sound === 'deal')
        ? this.director.plan(
            view,
            this.events,
            match.seq,
            now,
            m.audio,
            m.motion,
            this.sound === 'deal',
            !!view.seats[0].finishRank && m.speed !== 1,
            this.replyingToGouji,
            m.preferences.animationRate,
            mobile
          )
        : [];
    const { volume, fullscreen, resolution, fps, vsync } = m.preferences;
    for (const part of mix) part[2] *= (/^(call|voice|pass)/.test(part[0]) ? volume.voice : volume.effects) / 100;
    const [widthPx, heightPx] = windowSizes[resolution];
    const music = !stopAudio && !view?.settlement && m.audio.music ? (m.audio.table ? 'table' : 'lake') : '';
    return {
      display: { fullscreen, width: widthPx, height: heightPx, fps, vsync },
      musicGain: volume.music / 100,
      requestExit: this.requestExit || undefined,
      stopAudio,
      mix,
      music,
      scale: this.board.scale,
      ...this.timeline.sample(this.board, this.clock, m.scene),
      repaintOnly: false,
      unchangedDrag:
        type === 'drag' && !this.volumeDrag &&
        oldSelection.size === m.selected.size &&
        [...oldSelection].every((id) => m.selected.has(id)),
      save,
      sound: m.muted || this.fast ? '' : this.sound,
      after: this.fast && after ? 12 : after,
      turn: (match?.state.matchId ?? '') + '-' + (match?.seq ?? 0) + '-' + m.speed + '-' + this.fast,
    };
  }
}
