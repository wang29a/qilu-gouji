import { arenaDay, arenaKey, arenaLevel, continueArena, newArena, type ArenaPrize } from '@gouji/shared';
import { coachRound, rememberLessons, runLessons } from '@gouji/table/coach';
import { manualDecisions } from './coach.js';
import type { RoundTape } from './review.js';
import { tableOptions, tablePreferences, shortcuts, validKey, keyLabel, channels, frameRates, animationRates, windowSizes, type Channel } from '@gouji/table/preferences';
import { nextUnsolved, puzzles, solvedPuzzles } from '@gouji/table/puzzles';
import { challengeHint, challengeMatch, challengeMove, today } from './challenge.js';
import { readCareer, recordRound } from './career.js';
import { recentRounds, Review } from './review.js';
import { AudioDirector, preferences, type Preferences } from './audio.js';
import { canForfeitPoint } from '@gouji/engine';
import { groupCards } from '@gouji/table/groups';
import { quickFollows } from '@gouji/table/quickFollow';
import {
  DragSlideController,
  computeSlideSelection,
  smartTapSelection,
} from '@gouji/table/handInteraction';
import { JOURNEY, journeyStop, AVATAR_COUNT, BOT_LEVELS, RULE_PRESETS, SERIES_MODES, type PlayerTableView, type PublicGameEvent } from '@gouji/shared';
import { Lan, type Command } from './lan.js';
import { Timeline } from './motion.js';
import { actor, advance, deal, defaults, delay, playChoice, playPaces, suggestion, viewFor, type Match } from './match.js';
import { Board, scenes, type Insets, type Model } from './paint.js';

const zoomLevels = [75, 80, 90, 100, 110, 125, 150];
export class Table {
  constructor(private readonly customSheet?: (dialog: Board, model: Model) => boolean) {}
  model: Model = {
    study: [], cleared: 0, arenas:{}, arenaRecords:{}, arenaMode:'endless',
    career: readCareer(),
    solved: [],
    recent: [],
    preferences: tablePreferences(),
    settings: { ...defaults },
    scene: 0,
    muted: false,
    motion: true,
    audio: preferences(),
    speed: 1,
    watchSpeed: 1,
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
  private seeking?: { x:number; width:number; origin:number };
  private volumeDrag?: { channel: Channel; x: number; w: number; previous: number };
  private clock = 0;
  private firstFlightFrame = false;
  private lastTime?: number;
  private dirty = false;
  private requestExit = false;
  private damaged = false;
  private backup?: string;
  private sound = '';
  private fast = false;
  private parents: Model['sheet'][] = [];
  private timeline = new Timeline();
  private review?: Review;
  private ordinary?: Match;
  private queuedArena?: {match:Match;prize?:ArenaPrize};

  private nextArena(match:Match,prize?:ArenaPrize) {
    const next=continueArena(match.arena!,prize);
    // Finish this hand's analysis over normal render ticks, including when
    // the player immediately selects the next bout after the last trick.
    if (match.tape?.manual?.length && match.tape.lessons===undefined) {
      this.queuedArena={match,prize};
      this.model.sheet='';
      this.parents=[];
      return;
    }
    this.begin(deal(match.settings,match,undefined,undefined,next));
  }

  private arenaAction(key:string) {
    const m=this.model, match=m.match;
    if (key==='arena' && !m.playing && !this.damaged) {
      m.sheet='arena';
      return true;
    }
    if (m.sheet==='arena' && (key==='daily'||key==='endless')) {
      m.arenaMode=key;
      return true;
    }
    if ((m.sheet==='arena' && (key==='enterArena'||key==='lastArena')) ||
        (m.sheet==='arenaReplace' && key==='replaceDaily')) {
      const mode=m.arenaMode, saved=m.arenas[mode], day=arenaDay();
      const active=!!saved?.arena?.lights;
      if (mode==='daily' && active && saved!.arena!.day!==day && key==='enterArena') {
        this.parents.push('arena');
        m.sheet='arenaReplace';
        return true;
      }
      const reuse=key==='lastArena' || (active && key!=='replaceDaily');
      const run=newArena(mode,day,m.arenaRecords[arenaKey(mode,day)] ?? 0);
      this.ordinary=match;
      this.begin(reuse?saved!:deal(m.settings,undefined,undefined,undefined,run));
      if (reuse) this.sound='';
      return true;
    }
    if (!match?.arena || !match.state.settlement || this.review) return false;
    if (key==='prizes' && match.arena.pending) {
      m.sheet='prize';
      return true;
    }
    if (m.sheet==='prize' && key==='partner') {
      this.parents.push('prize');
      m.sheet='partner';
      return true;
    }
    if (m.sheet==='partner' && key.startsWith('ally-')) {
      this.nextArena(match,{kind:'partner',profile:Number(key.slice(5))});
      return true;
    }
    if (m.sheet==='prize' && (key==='lamp'||key==='shield')) {
      this.nextArena(match,{kind:key});
      return true;
    }
    if (key==='next' && !m.sheet) {
      this.nextArena(match);
      return true;
    }
    if (key==='runCoach' && !match.arena.lights) {
      m.runCoach=true;
      m.sheet='coach';
      m.page=0;
      return true;
    }
    return false;
  }

  private coaching?: { tape: RoundTape; run: ReturnType<typeof coachRound> };
  private drillPage?: number;

  private coachTape() {
    const m = this.model;
    if (this.review || m.challenge || m.lan || (m.sheet && m.sheet !== 'coach')) return;
    const tape = m.sheet === 'coach' && m.studyArchive ? m.studyArchive.tape :
      m.playing && m.match?.state.settlement ? m.match.tape : undefined;
    return tape?.lessons === undefined ? tape : undefined;
  }

  private coachTick(tape: RoundTape) {
    if (this.coaching?.tape !== tape) this.coaching = { tape, run: coachRound(manualDecisions(tape), this.model.study.filter(r=>r.id!==tape.start.matchId)) };
    const start = Date.now();
    try {
      do {
        const step = this.coaching.run.next();
        if (step.done) {
          tape.lessons = step.value;
          const m=this.model, match=m.match;
          if (match?.arena && match.tape===tape && step.value.length) {
            const source=recentRounds([],match)[0]!;
            match.highlights=runLessons(match.highlights ?? [],source,match.state.roundNumber,step.value);
          }
          if (!this.model.studyArchive && step.value.length)
            this.model.study = rememberLessons(this.model.study,tape.start.matchId,step.value);
          break;
        }
      } while (Date.now()-start < 10);
    } catch { tape.lessons = null; }
    if (tape.lessons !== undefined) {
      this.coaching = undefined;
      this.dirty = true;
      const queued=this.queuedArena;
      if (queued && queued.match===this.model.match && queued.match.tape===tape) {
        this.queuedArena=undefined;
        this.nextArena(queued.match,queued.prize);
      }
    }
  }
  private director = new AudioDirector();
  private before?: PlayerTableView;
  private events: PublicGameEvent[] = [];
  private inactive = false;

  private decode(raw: string) {
    const { version, match, study, cleared = 0, journeyMatch, arenas={}, arenaRecords={}, settings, career, solved, recent, scene, muted, speed, motion, audio, zoom, lacquer, paperUI, preferences: savedOptions } =
      JSON.parse(raw);
    if (
      version !== 1 ||
      !settings ||
      !Number.isInteger(settings.preset) || !RULE_PRESETS[settings.preset] ||
      !Number.isInteger(settings.avatar) || settings.avatar < 0 || settings.avatar >= AVATAR_COUNT ||
      !BOT_LEVELS.includes(settings.level) ||
      ![4, 6].includes(settings.decks) ||
      !SERIES_MODES.includes(settings.series) ||
      !Number.isInteger(scene) || !scenes[scene] ||
      !playPaces.some(p => p.speed === speed) ||
      typeof muted !== 'boolean'
    )
      throw Error();
    if (!Number.isInteger(cleared) || cleared < 0 || cleared > JOURNEY.length || match?.stage != null) throw Error();
    if (journeyMatch) {
      const stop = journeyStop(journeyMatch.stage, cleared);
      if (journeyMatch.state.rules.id !== stop.rules.id || journeyMatch.series.mode !== stop.series ||
          journeyMatch.settings.level !== stop.level) throw Error();
    }
    if (match?.arena || journeyMatch?.arena || !arenas || !arenaRecords) throw Error();
    for (const mode of ['daily','endless'] as const) {
      const slot:Match|undefined=arenas[mode];
      if (!slot) continue;
      const a=slot.arena, n=slot.state.roundNumber;
      if (!a || a.mode!==mode || slot.stage!=null || slot.state.rules.id!=='shandong_biesan' ||
        slot.settings.level!==arenaLevel(n) || slot.series.mode!=='free' ||
        !Number.isInteger(a.lights) || a.lights<0 || a.lights>3 || a.played!==n-Number(!slot.state.settlement) ||
        (a.pending && (mode==='daily'||!slot.state.settlement||!a.lights||a.played%5!==0))) throw Error();
    }
    const slots = [match, journeyMatch, arenas.endless, arenas.daily];
    for (const match of slots) {
      if (!match) continue;
      const v = viewFor(match);
      if (
        v.seats.length !== 6 ||
        !Array.isArray(match.avatars) || match.avatars.length !== 6 ||
        match.avatars.some((id: number) => !Number.isInteger(id) || id < 0 || id >= AVATAR_COUNT) ||
        !BOT_LEVELS.includes(match.settings.level) || !RULE_PRESETS[match.settings.preset] ||
        !SERIES_MODES.includes(match.series.mode) || match.series.wins.length !== 2 || match.series.points.length !== 2 ||
        !Number.isInteger(match.seq) || !Array.isArray(match.state.currentTrickHistory) ||
        (match.tape && !Array.isArray(match.tape.actions)) ||
        (v.settlement && v.settlement.rankings.length !== 6) ||
        !Array.isArray(match.log) ||
        (!v.settlement && actor(match.state) === null)
      )
        throw Error();
    }
    return {
      settings,
      lacquer: lacquer === true,
      paperUI: paperUI === true,
      scene,
      muted,
      speed,
      zoom: zoomLevels.includes(zoom) ? zoom : 100,
      match, journeyMatch, cleared, arenas, arenaRecords,
      study: Array.isArray(study) ? study.filter(r=>typeof r?.id==='string' && Array.isArray(r.topics)).slice(0,20) : [],
      audio: preferences(audio),
      career: readCareer(career),
      solved: solvedPuzzles(solved),
      recent: recentRounds(recent, journeyMatch || arenas.endless || arenas.daily ? undefined : match),
      preferences: tablePreferences(savedOptions),
      motion: motion !== false,
    };
  }
  private load(raw: string) {
    if (!raw) return;
    try {
      Object.assign(this.model, this.decode(raw));
      this.damaged = false;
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
    if (match.stage != null) m.journeyMatch = match;
    if (match.arena) m.arenas[match.arena.mode]=match;
    Object.assign(m, { match, playing: true, auto: false, watchSpeed: 1, sheet: '', notice: '' });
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
  private network: Command[] = [];
  private get view() {
    return this.model.lan?.board?.view ?? viewFor(this.model.match!);
  }
  private get settled() {
    const m = this.model;
    return m.lan ? m.lan.board?.view.settlement : m.match?.state.settlement;
  }
  private leaveLan() {
    this.network.push({op:'close'});
    const m = this.model;
    m.lan = undefined;
    this.parents = [];
    m.selected.clear();
    m.undo = [];
    m.playing = m.auto = false;
    m.sheet = '';
    m.notice = '';
    this.touch('cancel',0,0);
  }
  private lanCommand(key: string) {
    const m = this.model, lan = m.lan!;
    if (key === 'leaveLan' || key === 'home') this.leaveLan();
    else if (key === 'tick') lan.tick();
    else if (key === 'suspend' || key === 'resize') return true;
    else if (m.sheet === 'lan') {
      if (key === 'back') {
        if (lan.phase === 'menu') this.leaveLan();
        else {
          m.lan = new Lan(m.settings);
          this.network.push({op:'close'});
        }
      } else lan.button(key.startsWith('char-') ? key.slice(5) : key);
    } else if (key === 'dealLan' || key === 'auto') lan.button(key);
    else if (key === 'back' && !m.sheet && this.settled) m.sheet = 'paused';
    else if (['back','paused','play','pass','yield','playNow','hint','clear','undo','gouji','sound'].includes(key)) return false;
    return true;
  }
  private syncLan(previous?: Lan['board']) {
    const m = this.model, lan = m.lan!;
    this.network.push(...lan.out.splice(0));
    const next = lan.board;
    if (!next) {
      if (m.playing) {
        this.touch('cancel',0,0);
        m.selected.clear();
        m.undo = [];
        this.parents = [];
      }
      m.sheet = 'lan';
      m.playing = m.auto = false;
      m.notice = '';
      return;
    }
    m.playing = true;
    m.auto = lan.auto;
    if (lan.message) m.notice = lan.message;
    if (next === previous) return;
    const newRound = previous?.view.matchId !== next.view.matchId;
    const moved = newRound || previous?.seq !== next.seq;
    if (newRound || next.view.settlement) {
      m.sheet = '';
      this.parents = [];
      m.watchSpeed = 1;
    }
    if (moved) {
      this.before = newRound ? undefined : previous?.view;
      this.events = next.events;
      this.sound = newRound && !m.preferences.openingDeal ? '' : next.sound;
      m.notice = '';
      lan.message = '';
    }
    if (newRound || m.auto || previous?.view.seats[0].trustee !== m.auto ||
        (moved && (previous?.actor === 0 || previous?.view.phase !== next.view.phase ||
          (next.actor === 0 && (next.view.phase !== 'PLAYING' || next.view.turnSubState.mustPlayFour))))) {
      this.touch('cancel',0,0);
      if (m.sheet === 'confirmPlay') m.sheet = '';
      this.preselect();
    }
  }
  private preselect() {
    this.model.undo = [];
    const m = this.model,
      v = this.view;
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
      v = this.view;
    const selected = v.myHand.filter((c) => m.selected.has(c.id));
    const me = m.lan ? m.lan.board?.actor === 0 : actor(match.state) === 0;
    if (key !== 'tick' && (!me || m.auto || !v.allowedActions.length)) return;
    if (key === 'tick' && !delay(match, m.auto, m.speed, m.watchSpeed)) return;
    const pick = playChoice(v, selected);
    if (key === 'play' && pick.issue) throw Error(pick.issue);
    if (key === 'play' && pick.action.type === 'PLAY_CARDS' && m.preferences.confirmPlay && !confirmed) {
      m.sheet = 'confirmPlay';
      return;
    }
    const input = key === 'tick' ? undefined : key === 'pass' ? { type: 'PASS' } as const
      : key === 'yield' ? { type: 'YIELD_TO_TEAM' } as const : pick.action;
    if (m.lan) {
      if (input) m.lan.play(input);
      return;
    }
    this.sound = m.challenge ? challengeMove(m.challenge, match, this.events, input) : advance(match, input, this.events);
    this.before = v;
    if (me || actor(match.state) === 0 || match.state.phase !== v.phase) {
      m.undo = [];
      this.drag = undefined;
      this.pressed = '';
    }
    if (m.challenge) {
      if (m.challenge.done && !m.solved.includes(m.challenge.index)) {
        m.solved.push(m.challenge.index);
        this.dirty = true;
      }
    } else this.dirty = true;
    if (
      me ||
      (actor(match.state) === 0 &&
        (match.state.phase !== 'PLAYING' ||
          (match.state.turnSubState.kind === 'LEAD' && match.state.turnSubState.mustPlayFour)))
    ) {
      this.preselect();
    }
    if (match.state.settlement) {
      if (!this.review && !m.challenge) {
        if (match.stage === m.cleared && match.series.result === 0) m.cleared++;
        if (match.arena?.lights===0) {
          const a=match.arena, category=arenaKey(a.mode,a.day);
          m.arenaRecords[category]=Math.max(m.arenaRecords[category] ?? 0,a.played);
        }
        recordRound(m.career, match);
        m.recent = recentRounds(m.recent, match);
      }
      this.fast = false;
      m.auto = false;
    }
  }
  private command(key: string) {
    const m = this.model,
      match = m.match;
    m.notice = '';
    if (key === 'lan' && !m.playing && !m.sheet) {
      m.lan = new Lan(m.settings);
      m.sheet = 'lan';
      return;
    }
    if (m.lan && this.lanCommand(key)) return;
    if (key === 'zoomIn' || key === 'zoomOut' || key === 'zoomReset') {
      if (this.board.mobile) return;
      const next = key === 'zoomReset' ? 100 : zoomLevels[zoomLevels.indexOf(m.zoom) + (key === 'zoomIn' ? 1 : -1)];
      if (next && next !== m.zoom) {
        m.zoom = next;
        this.dirty = true;
      }
      return;
    }
    if (m.sheet === 'recovery' && key === 'recover' && this.backup) {
      this.load(this.backup);
      if (!this.damaged) {
        this.backup = undefined;
        this.parents = [];
        m.sheet = '';
        this.dirty = true;
      }
      return;
    }
    if (m.sheet === 'recovery' && key === 'overwrite') {
      this.parents.push('recovery');
      m.sheet = 'damaged';
      return;
    }
    if (m.sheet === 'saveFailed' && key === 'retrySave') {
      this.command('back');
      this.dirty = true;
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
      Object.assign(m, { preferences: tablePreferences(), motion: true, scene: 0, muted: false, speed: 1, watchSpeed: 1,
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
      else if (key.startsWith('speed-')) m.speed = playPaces[Number(key.slice(6))].speed;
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
    if (key!=='tick' && key!=='resize') this.queuedArena=undefined;
    if (this.arenaAction(key)) return;
    if (key === 'journey' && !m.playing && !this.damaged) {
      m.sheet = 'journey';
      m.page = m.journeyMatch?.series.result === null ? m.journeyMatch.stage! : Math.min(m.cleared,JOURNEY.length-1);
      return;
    }
    if (m.sheet === 'journey' && key.startsWith('stop-')) {
      const page = Number(key.slice(5));
      if (JOURNEY[page]) m.page = page;
      return;
    }
    if (m.sheet === 'journey' && key === 'enterStage') {
      const stop = journeyStop(m.page,m.cleared);
      const resume = m.journeyMatch?.series.result === null ? m.journeyMatch : undefined;
      if (resume && resume.stage !== m.page) return;
      const next = resume ?? deal({ ...a, preset: stop.preset, decks: stop.rules.deckCount,
        level: stop.level, series: stop.series }, undefined, undefined, m.page);
      this.ordinary = match;
      this.begin(next);
      if (resume) this.sound = '';
      return;
    }
    if (key === 'challenges' || (m.challenge && (key === 'home' || (key === 'back' && m.sheet === 'challengeEnd')))) {
      const page = m.challenge?.index ?? today();
      if (m.challenge) m.match = m.challenge.original;
      Object.assign(m, { challenge: undefined, playing: false, sheet: 'challenges', page, undo: [] });
      m.selected.clear();
      this.parents = [];
      return;
    }
    if (m.sheet === 'challenges' && (key === 'today' || key.startsWith('puzzle-'))) {
      m.page = key === 'today' ? today() : Number(key.slice(7));
      return;
    }
    if ((key === 'playPuzzle' && m.sheet === 'challenges') || (m.challenge && (key === 'retryPuzzle' || key === 'nextPuzzle'))) {
      let index = m.challenge?.index ?? m.page;
      if (key === 'nextPuzzle') index = nextUnsolved(index,m.solved) ?? index;
      const original = m.challenge ? m.challenge.original : match;
      m.match = challengeMatch(index,a.avatar);
      m.challenge = { index, goal: puzzles[index][0], moves: [], original };
      m.playing = true;
      m.sheet = '';
      m.auto = false;
      this.parents = [];
      this.preselect();
      return;
    }
    if (m.challenge?.done !== undefined && !m.sheet) {
      if (key === 'tick' || key === 'back' || key === 'suspend') m.sheet = 'challengeEnd';
      return;
    }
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
    if (key === 'tick') {
      const tape = this.coachTape();
      if (tape) { this.coachTick(tape); return; }
    }
    if ((key === 'coach' && match?.state.settlement) || (m.sheet === 'archive' && key.startsWith('study-'))) {
      m.studyArchive = m.sheet === 'archive' ? m.recent[Number(key.slice(6))] : undefined;
      if (m.sheet) this.parents.push(m.sheet);
      m.sheet = 'coach';
      m.page = 0;
      return;
    }
    if (m.sheet === 'coach') {
      const tape = m.studyArchive?.tape ?? match?.tape;
      if (key.startsWith('lesson-')) { m.page = Number(key.slice(7)); return; }
      if (key === 'back') { m.studyArchive = undefined; m.runCoach=false; }
      if (key === 'drill') {
        const pick=m.runCoach ? match?.highlights?.[m.page] : undefined;
        const lesson = m.runCoach ? pick?.lesson : tape?.lessons?.[m.page];
        if (!lesson) return;
        const review = new Review(match,pick?.source ?? m.studyArchive);
        const entry = review.seek(lesson.index);
        if (!entry.cursor.retry) throw Error('这一步无法重打');
        this.review = review;
        this.drillPage = m.page;
        Object.assign(m,{ match:entry.match, practice:true, playing:true, archived:!!m.studyArchive, sheet:'', auto:false });
        this.preselect();
        return;
      }
    }
    const archived = m.sheet === 'archive' && key.startsWith('round-') ? m.recent[Number(key.slice(6))] : undefined;
    if ((archived || (key === 'review' && match)) && !this.review) {
      const review = new Review(match, archived);
      const entry = review.seek(0);
      this.review = review;
      m.archived = !!archived;
      m.playing = true;
      m.cursor = entry.cursor;
      m.match = entry.match;
      m.sheet = '';
      m.selected.clear();
      m.undo = [];
      this.fast = false;
      return;
    }
    if (this.review && (key === 'home' || key === 'endReview' || (key === 'back' && !m.sheet))) {
      this.seeking = undefined;
      m.match = this.review.original;
      const archived = !m.runCoach && this.review.archived;
      this.review = undefined;
      m.cursor = undefined;
      m.practice = false;
      m.auto = false;
      m.archived = false;
      m.playing = !archived;
      m.sheet = archived ? 'archive' : '';
      this.parents = archived ? ['career'] : [];
      if (this.drillPage != null) {
        m.sheet = 'coach';
        m.page = this.drillPage;
        this.drillPage = undefined;
        if (archived) this.parents.push('archive');
      }
      this.fast = false;
      m.selected.clear();
      m.undo = [];
      return;
    }
    if (m.cursor && this.review) {
      if (key === 'retry' && m.cursor.retry) {
        this.seeking = undefined;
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
        m.sheet = this.backup ? 'recovery' : 'damaged';
        return;
      }
      this.begin(deal(a));
    } else if (key === 'home' || key === 'route') {
      if (match?.stage != null || match?.arena) {
        m.match = this.ordinary;
        this.ordinary = undefined;
      }
      m.undo = [];
      m.playing = false;
      m.auto = false;
      this.fast = false;
      this.parents = [];
      m.sheet = '';
      m.selected.clear();
      if (key === 'route') this.command('journey');
    } else if (key === 'resume' && match) {
      m.playing = true;
      this.preselect();
    } else if (key === 'next' && match) this.begin(deal(match.settings, match));
    else if (key.startsWith('seal-')) {
      if (m.sheet !== 'seals') {
        if (m.sheet) this.parents.push(m.sheet);
        m.sheet = 'seals';
      }
      m.page = Number(key.slice(5));
    } else if (
      key === 'paused' ||
      key === 'career' ||
      key === 'archive' ||
      key === 'seals' ||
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
    } else if (key === 'watchSpeed' && match?.state.seats[0].finishRank) {
      m.watchSpeed = m.watchSpeed === 4 ? 1 : m.watchSpeed * 2;
    } else if (key === 'speed') {
      const index = playPaces.findIndex(p => p.speed === m.speed);
      m.speed = playPaces[(index + 1) % playPaces.length].speed;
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
    } else if ((match || m.lan?.board) && m.playing && !m.sheet && !this.settled) {
      const old = Array.from(m.selected);
      if (key === 'redeal' && match && !match.state.seats[0].finishRank) {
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
      } else if (key === 'finish' && match?.state.seats[0].finishRank) this.fast = true;
      else if (key === 'clear') {
        m.selected.clear();
        this.remember(old);
      } else if (key === 'hint' && m.challenge) {
        challengeHint(m);
        this.remember(old);
      } else if (key === 'hint') {
        const v = this.view;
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
    if (type === 'down' && key === 'seek' && m.cursor) {
      const bar = this.board.targets.find(t => t.key === key)!;
      this.seeking = { x:bar.x+8, width:bar.w-16, origin:m.cursor.index };
    }
    if (this.seeking && this.review && m.cursor) {
      const bar = this.seeking;
      const index = type === 'cancel' ? bar.origin : Math.round((x-bar.x)/bar.width*(m.cursor.count-1));
      if (type === 'up' || type === 'cancel') this.seeking = undefined;
      if (index !== m.cursor.index) Object.assign(m,this.review.seek(index));
      return;
    }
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
      if (!hit || hit.locked || m.auto || (!m.match && !m.lan?.board)) return;
      const v = this.view;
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
    if (m.lan?.phase === 'join' && (code === 'delete' || /^[a-z0-9.:-]$/.test(code))) {
      m.lan.button(code);
      return;
    }
    if (code.startsWith('menu-') && (m.sheet || !m.playing || this.settled)) {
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
      if (code === 'prev' || code === 'next') this.command(code === 'prev' ? 'earlier' : 'later');
      if (code === 'enter') this.command(m.cursor.retry ? 'retry' : 'myMove');
      return;
    }
    if (code === 'escape' && m.playing && !m.sheet && !m.challenge && this.settled) {
      this.command(m.lan ? 'back' : 'home');
      return;
    }
    if (m.sheet || !m.playing || (!m.match && !m.lan?.board) || this.settled || m.auto || this.drag) {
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
      const view = this.view;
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
        net: undefined,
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
    const previous = m.lan?.board;
    this.requestExit = false;
    this.before = undefined;
    this.events = [];
    this.sound = '';
    try {
      if (type === 'network') m.lan?.receive(raw);
      else if (type === 'load') this.load(raw);
      else if (type === 'backup' && this.damaged && raw) {
        try {
          this.decode(raw);
          this.backup = raw;
          m.sheet = 'recovery';
        } catch { /* An invalid backup must never replace the original. */ }
      }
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
      } else if (type === 'saveError' && m.sheet !== 'saveFailed') {
        this.touch('cancel', 0, 0);
        this.parents.push(m.sheet);
        m.sheet = 'saveFailed';
      }
      if (m.lan) this.syncLan(previous);
    } catch (error) {
      if (type === 'network' && m.lan && !m.lan.host) {
        m.lan.fail('牌桌数据异常，已断开');
        this.syncLan(previous);
      }
      m.notice = error instanceof Error ? error.message : '操作未完成';
      if (type === 'tick') {
        m.auto = false;
        this.fast = false;
        m.sheet = 'paused';
      }
    }
    const match = m.match;
    this.board = new Board(width, height, false, edges, m.playing ? density : undefined, mobile, m.zoom);
    const active = m.lan?.board ?? match;
    const view = m.playing && active ? this.view : undefined;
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
    let after = m.lan ? m.lan.after(m.speed) : m.playing && !m.sheet && !m.cursor && match ? delay(match, m.auto, m.speed, m.watchSpeed) : 0;
    if (m.challenge?.done !== undefined && !m.sheet) after = 1100;
    if (this.coachTape()) after = 16;
    else this.coaching = undefined;
    // Even at the slowest animation rate the hand should settle before the first AI turn.
    if (after && this.sound === 'deal' && m.motion) after = Math.max(after, 2100);
    const live = m.challenge ? m.challenge.original : match;
    const save =
      this.dirty && !this.damaged && !this.review
        ? JSON.stringify({
            version: 1,
            match: live?.stage != null || live?.arena ? this.ordinary : live,
            arenas:m.arenas,arenaRecords:m.arenaRecords,
            journeyMatch: m.journeyMatch, cleared: m.cleared,
            study: m.study, solved: m.solved,
            // The current settled round already carries its complete tape.
            recent: m.journeyMatch || m.arenas.daily || m.arenas.endless ? m.recent : m.recent.filter(r => r.tape !== live?.tape),
            settings: m.settings,
            career: m.career,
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
      !stopAudio && view && active && (this.before || this.sound === 'deal')
        ? this.director.plan(
            view,
            this.events,
            active.seq,
            now,
            m.audio,
            m.motion,
            this.sound === 'deal',
            !!view.seats[0].finishRank && m.watchSpeed !== 1,
            this.replyingToGouji,
            m.preferences.animationRate,
            mobile,
            active.series.result,
            this.before
          )
        : [];
    const { volume, fullscreen, resolution, fps, vsync } = m.preferences;
    for (const part of mix) part[2] *= (/^(call|voice|pass)/.test(part[0]) ? volume.voice : volume.effects) / 100;
    const [widthPx, heightPx] = windowSizes[resolution];
    const music = !stopAudio && !view?.settlement && m.audio.music ? (m.audio.table ? 'table' : 'lake') : '';
    return {
      net: this.network.length ? this.network.splice(0) : undefined,
      display: { fullscreen, width: widthPx, height: heightPx, fps, vsync },
      musicGain: volume.music / 100,
      damaged: this.damaged || undefined,
      requestExit: this.requestExit || undefined,
      stopAudio,
      mix,
      music,
      scale: this.board.scale,
      ...this.timeline.sample(this.board, this.clock, m.scene),
      repaintOnly: false,
      unchangedDrag:
        type === 'drag' && !this.volumeDrag && !this.seeking &&
        oldSelection.size === m.selected.size &&
        [...oldSelection].every((id) => m.selected.has(id)),
      save,
      sound: m.muted || this.fast ? '' : this.sound,
      after: this.fast && after ? 12 : after,
      turn: (view?.matchId ?? '') + '-' + (active?.seq ?? 0) + '-' + m.speed + '-' + m.watchSpeed + '-' + this.fast,
    };
  }
}
