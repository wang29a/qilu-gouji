import { keyPage, marksPerPage } from '@gouji/table/roundMoment';
import { buildSettledHands, type SettledHandsData } from './settledHands.js';
import { holdMs, pageDrag, peekPage, revealMs } from '@gouji/table/tableFeel';
import { choiceAt, nextFinish, nextPoint } from '@gouji/table/rematch';
import { magnify, peek, reveal } from './reveal.js';
import { arenaDay, arenaKey, arenaLevel, continueArena, newArena, type ArenaPrize } from '@gouji/shared';
import { coachRound, lessonPath, rememberLessons, runLessons } from '@gouji/table/coach';
import { manualDecisions } from './coach.js';
import type { RoundTape } from './review.js';
import { tableOptions, tablePreferences, shortcuts, validKey, keyLabel, channels, frameRates, animationRates, windowSizes, type Channel } from '@gouji/table/preferences';
import { nextUnsolved, puzzles, solvedPuzzles } from '@gouji/table/puzzles';
import { challengeHint, challengeMatch, challengeMove, today } from './challenge.js';
import { readCareer, recordRound } from './career.js';
import { recentRounds, recentTrials, Review } from './review.js';
import { AudioDirector, preferences, type Preferences } from './audio.js';
import { canForfeitPoint } from '@gouji/engine';
import { groupCards } from '@gouji/table/groups';
import { quickFollows } from '@gouji/table/quickFollow';
import { restoredHandIds } from '@gouji/table/handPresentation';
import { HandDrafts, setSelection } from './drafts.js';
import {
  DragSlideController,
  computeSlideSelection,
  smartTapSelection,
} from '@gouji/table/handInteraction';
import { JOURNEY, journeyStop, AVATAR_COUNT, BOT_LEVELS, RULE_PRESETS, SERIES_MODES, type PlayerTableView, type PublicGameEvent, type SeatIndex } from '@gouji/shared';
import { Lan, type Command } from './lan.js';
import { Timeline } from './motion.js';
import { actor, advance, deal, defaults, delay, playChoice, playPaces, suggestion, viewFor, type Match } from './match.js';
import { paperModes } from '@gouji/table/scenes';
import { Board, scenes, type Insets, type Model, type Op } from './paint.js';

const zoomLevels = [75, 80, 90, 100, 110, 125, 150];
const lobbyFeedbackKeys = new Set(['start', 'resume', 'lan', 'arena', 'journey', 'challenges']);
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
    paperUI: 'scene',
    undo: [],
    playing: false,
    auto: false,
    sheet: '',
    page: 0,
    selected: new Set(),
    notice: '',
  };
  board = new Board(1080, 628);
  private displayed?: PlayerTableView;
  private peekKey?: { view:PlayerTableView; page:number };
  get peeking() { return !!this.peekKey; }
  private hold?: { at: number; x: number; y: number; id?: number; tap?: Set<number>; trick?: { view:PlayerTableView; page:number } };
  private finaleAt?: number;
  private sample(now: number) {
    const b = this.board, v = this.displayed;
    const frame = this.timeline.sample(b, this.clock, this.model.scene);
    const feedbackKey =
      !this.model.playing && !this.model.sheet && !this.inactive && b.lobbyButtons.length
        ? this.lobbyPress || this.lobbyHover
        : '';
    const feedbackBtn = feedbackKey ? b.lobbyButtons.find((item) => item.key === feedbackKey) : undefined;
    if (!feedbackBtn && (!v || (!this.peekKey && !this.hold && this.finaleAt === undefined))) return frame;
    const ops = frame.ops.slice();
    if (feedbackBtn) {
      const pressed = this.lobbyPress === feedbackBtn.key;
      const dy = this.model.motion ? (pressed ? 1.8 : -2.0) * feedbackBtn.scale : 0;
      const shift = ops.length - b.ops.length;
      if (dy !== 0) {
        for (let i = feedbackBtn.start; i < feedbackBtn.end; i++) {
          const idx = i + shift;
          const op = ops[idx];
          if (op) {
            const next: Op = [...op];
            next[2] += dy;
            ops[idx] = next;
          }
        }
      }
      const overlay = feedbackBtn.primary
        ? pressed ? 'home-primary-press.png' : 'home-primary-hover.png'
        : 'home-mode-' + (pressed ? 'press-' : 'hover-') + (feedbackBtn.night ? 'night.png' : 'day.png');
      const inserts: Op[] = [[
        1,
        feedbackBtn.x,
        feedbackBtn.y + dy,
        feedbackBtn.w,
        feedbackBtn.h,
        overlay,
        1,
      ]];
      if (feedbackBtn.primary && !pressed && this.model.motion && !this.inactive) {
        if (this.timeline.primaryShimmer(inserts, feedbackBtn, this.clock, dy)) {
          frame.redraw = 16;
        }
      }
      ops.splice(feedbackBtn.start + 1 + shift, 0, ...inserts);
    }
    if (!v || (!this.peekKey && !this.hold && this.finaleAt === undefined)) return { ...frame, ops };
    const held = this.hold && now - this.hold.at >= holdMs;
    if (this.hold && !held) frame.redraw = Math.min(frame.redraw || 32, 32);
    const trick = this.peekKey ?? (held ? this.hold?.trick : undefined);
    if (trick) peek(ops,b,trick.view,(this.model.lan?.board ?? this.model.match)!.avatars,trick.page);
    else if (held && this.hold) {
      const card = v.myHand.find(c => c.id === this.hold?.id);
      if (card) magnify(ops,b,card,this.hold.x,this.hold.y);
    }
    if (this.finaleAt !== undefined) {
      const age = this.clock - this.finaleAt;
      const ledger = b.ops[b.dialogStart+1];
      const match = this.model.lan?.board ?? this.model.match;
      if (age < revealMs && ledger && match && v.settlement) {
        reveal(ops,ledger,v,match.avatars,age,b.panelTheme);
        frame.redraw = 16;
      } else this.finaleAt = undefined;
    }
    return { ...frame, ops };
  }
  private repaint(now: number, unchangedDrag = false) {
    return {
      scale: this.board.scale,
      ...(unchangedDrag ? { ops: [], redraw: 0 } : this.sample(now)),
      repaintOnly: true,
      unchangedDrag: unchangedDrag || undefined,
      net: undefined,
      stopAudio: undefined,
      audioTracks: undefined,
      handDraft: undefined,
      music: undefined,
      mix: undefined,
      after: 0,
      turn: '',
      sound: '',
      save: undefined,
    };
  }
  private slide = new DragSlideController();
  private drag?: { x: number; y: number; start: number[]; adding: boolean; moved: boolean };
  private pressed = '';
  private lobbyHover = '';
  private lobbyPress = '';
  private seeking?: { x:number; width:number; origin:number };
  private volumeDrag?: { channel: Channel; x: number; w: number; previous: number };
  private clock = 0;
  private firstFlightFrame = false;
  private lastTime?: number;
  private dirty = false;
  private requestExit = false;
  private damaged = false;
  private drafts = new HandDrafts();
  private backup?: string;
  private sound = '';
  private fast = false;
  private parents: Model['sheet'][] = [];
  private timeline = new Timeline();
  private review?: Review;
  private ordinary?: Match;
  private queuedArena?: {match:Match;prize?:ArenaPrize};
  private handsCache?: { matchId: string; roundNumber: number; seq: number; data: SettledHandsData };

  private canViewHands() {
    const m = this.model;
    return Boolean(
      m.playing &&
      !m.lan &&
      !m.challenge &&
      !m.practice &&
      !this.review &&
      !m.cursor &&
      !m.rematch &&
      m.match?.state.settlement
    );
  }
  private clearHands() {
    this.handsCache = undefined;
    this.model.handsView = undefined;
    this.model.handsData = undefined;
    if (this.model.sheet === 'hands') this.model.sheet = '';
  }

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
    const { version, revision = 0, match, study, cleared = 0, journeyMatch, arenas={}, arenaRecords={}, settings, career, solved, recent, savedTrials, scene, muted, speed, motion, audio, zoom, lacquer, paperUI, preferences: savedOptions } =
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
    const rounds=recentRounds(recent, journeyMatch || arenas.endless || arenas.daily ? undefined : match);
    return {
      revision,
      settings,
      lacquer: lacquer === true,
      // v1 saves used a boolean for scene / light.
      paperUI: paperUI === 'ink' ? 'ink' : paperUI === true ? 'xuan' : 'scene',
      scene,
      muted,
      speed,
      zoom: zoomLevels.includes(zoom) ? zoom : 100,
      match, journeyMatch, cleared, arenas, arenaRecords,
      study: Array.isArray(study) ? study.filter(r=>typeof r?.id==='string' && Array.isArray(r.topics)).slice(0,20) : [],
      audio: preferences(audio),
      career: readCareer(career),
      solved: solvedPuzzles(solved),
      recent: rounds, savedTrials: recentTrials(savedTrials,rounds),
      preferences: tablePreferences(savedOptions),
      motion: motion !== false,
    };
  }
  private load(raw: string, draft?: string) {
    this.clearHands();
    if (!raw) return;
    try {
      const { revision, ...saved } = this.decode(raw);
      Object.assign(this.model, saved);
      this.drafts.load(this.model, revision, draft);
      this.damaged = false;
    } catch {
      this.damaged = true;
      this.model.sheet = 'damaged';
    }
  }
  private begin(match: Match) {
    const m = this.model;
    this.clearHands();
    this.fast = false;
    this.damaged = false;
    this.parents = [];
    if (match.stage != null) m.journeyMatch = match;
    if (match.arena) m.arenas[match.arena.mode]=match;
    Object.assign(m, { match, playing: true, auto: false, watchSpeed: 1, sheet: '', notice: '' });
    this.dirty = true;
    this.restoreSelection(match);
    if (m.preferences.openingDeal) this.sound = 'deal';
  }
  private keepSelection() {
    const m = this.model, match = m.match;
    if (!m.playing || !match || m.lan || m.challenge || this.review || match.state.settlement) return;
    const previous = match.selection;
    const ids = this.drag?.start ?? [...m.selected];
    if (!previous && !ids.length && !this.drafts.pending(match)) return;
    if (previous?.seq === match.seq && Array.isArray(previous.ids) &&
        previous.ids.length === ids.length && previous.ids.every((id,i) => ids[i]===id)) return;
    setSelection(match, ids);
    this.dirty = true;
  }
  private restoreSelection(match: Match) {
    this.preselect();
    if (!match.selection || match.state.settlement) return;
    const selection = match.selection;
    if (selection.seq === match.seq && Array.isArray(selection.ids) && !selection.ids.length &&
        (match.state.phase === 'TRIBUTING' || match.state.phase === 'RETURNING_TRIB')) {
      this.model.selected.clear();
      return;
    }
    const ids = restoredHandIds(this.view, match.seq, selection);
    if (ids) this.model.selected = new Set(ids);
  }
  private remember(prev: number[]) {
    const { undo, selected } = this.model;
    if (prev.length === selected.size && [...selected].every((id,i) => prev[i]===id)) return;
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
        if (lan.phase === 'menu' || lan.interrupted) this.leaveLan();
        else {
          m.lan = new Lan(m.settings);
          this.network.push({op:'close'});
        }
      } else lan.button(key.startsWith('char-') ? key.slice(5) : key);
    } else if (key === 'dealLan' || key === 'readyLan' || key === 'auto') lan.button(key);
    else if (key === 'back' && !m.sheet && this.settled) m.sheet = 'paused';
    else if (['dues','exchange','prevTribute','nextTribute','back','paused','play','pass','yield','playNow','hint','clear','undo','gouji','sound'].includes(key)) return false;
    return true;
  }
  private syncLan(previous?: Lan['board']) {
    const m = this.model, lan = m.lan!;
    this.network.push(...lan.out.splice(0));
    const next = lan.board;
    if (lan.interrupted) {
      if (m.sheet!=='lan') {
        this.touch('cancel',0,0);
        this.parents = [];
        m.selected.clear();
        m.undo = [];
        m.sheet = 'lan';
        m.notice = '';
      }
      return;
    }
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
    const newRound = m.sheet==='lan' || previous?.view.matchId !== next.view.matchId;
    const moved = newRound || previous?.seq !== next.seq;
    if (newRound || (next.view.settlement && !previous?.view.settlement)) {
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
  private beginTrial(match:Match) {
    this.seeking=undefined;
    Object.assign(this.model,{match,cursor:undefined,rematch:undefined,practice:true,auto:false});
    this.fast=false;
    this.preselect();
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
    // Return recipients are assigned in the order cards were picked.
    // Sorting a hand for display must not change who receives each card.
    const selected = v.phase==='RETURNING_TRIB'
      ? [...m.selected].flatMap(id=>v.myHand.find(c=>c.id===id) ?? [])
      : v.myHand.filter((c) => m.selected.has(c.id));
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
      // A turn change can interrupt a drag just as our seat becomes active.
      // Never let its provisional selection enter the next checkpoint.
      if (this.drag) {
        m.selected = new Set(this.drag.start);
        this.slide.reset();
      }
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
    // The reducer clears selection on every move. Keep the committed choice
    // when another seat plays and it is still visible on the player's rack.
    if (!me && !m.auto && v.phase === 'PLAYING' && match.state.phase === 'PLAYING' &&
        !(match.state.turnSubState.kind === 'LEAD' && match.state.turnSubState.mustPlayFour))
      this.keepSelection();
    if (match.state.settlement) {
      if (this.review && m.practice) {
        // A damaged archive should still let the player leave the trial.
        try {
          m.rematch = this.review.comparison();
          m.returnPath=undefined;
          if (m.rematch?.change) this.review.remember();
        }
        catch { m.notice = '原局牌谱不完整'; }
      }
      if (!this.review && !m.challenge) {
        if (match.stage === m.cleared && match.series.result === 0) m.cleared++;
        if (match.arena?.lights===0) {
          const a=match.arena, category=arenaKey(a.mode,a.day);
          m.arenaRecords[category]=Math.max(m.arenaRecords[category] ?? 0,a.played);
        }
        recordRound(m.career, match);
        m.recent = recentRounds(m.recent, match);
        m.savedTrials = recentTrials(m.savedTrials,m.recent);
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
    const comparison = m.coachPath ?? (!m.sheet ? m.rematch : undefined);
    if (comparison) {
      const { path, frame } = comparison;
      if (frame===undefined && m.rematch && key.startsWith('pathRank-')) {
        const [,side,seat]=key.split('-');
        const stop=m.rematch.sides[Number(side)]?.ranks.find(r=>r.seat===Number(seat))?.stop;
        if (stop) {
          m.rematch.pin=stop;
          m.rematch.frame=stop.frame;
        }
        return;
      }
      if (key === 'pathOpen' && path.frames.length) { comparison.frame = 0; return; }
      if (frame !== undefined) {
        if (!m.coachPath && this.review && (key==='pathLeft' || key==='pathRight')) {
          const side=key==='pathLeft'?0:1;
          const index=choiceAt(path.frames,frame,side);
          if (index!==undefined && m.rematch && match) {
            const branch=this.review.currentTrial();
            const trial=this.review.revise(side,index);
            m.returnPath={match,rematch:m.rematch,branch};
            this.beginTrial(trial);
          }
          return;
        }
        if (key === 'pathClose' || key === 'back' || key === 'home') {
          this.seeking = undefined;
          if (m.coachPath) m.coachPath = undefined;
          else {
            delete comparison.frame;
            if (m.rematch) delete m.rematch.pin;
          }
        }
        if (key === 'pathStart') comparison.frame = 0;
        if (key === 'pathFinish') comparison.frame = nextFinish(path.frames,frame) ?? frame;
        if (key === 'pathPoint') comparison.frame = nextPoint(path.frames,frame) ?? frame;
        if (key === 'pathSwing' && path.swing !== undefined) comparison.frame = path.swing;
        if (key === 'pathPrev') comparison.frame = Math.max(0, frame-1);
        if (key === 'pathNext') comparison.frame = Math.min(path.frames.length-1, frame+1);
        return;
      }
    }
    if (m.cursor && this.review && (key==='marks' || m.sheet==='marks')) {
      const { marks, index } = m.cursor;
      if (key==='marks' && marks.length) {
        m.keyPage = keyPage(marks,index);
        m.markFocus = undefined;
        m.sheet = 'marks';
      } else if (key==='back') m.sheet = '';
      else if (key==='nextMarks' || key==='prevMarks') {
        const page = (m.keyPage ?? 0) + (key==='nextMarks' ? 1 : -1);
        if (page>=0 && page*marksPerPage<marks.length) {
          m.keyPage = page;
          m.markFocus = undefined;
        }
      } else if (key.startsWith('tryKey-')) {
        const row=Number(key.slice(7));
        const start=m.cursor.rewinds.get(row);
        if (start==null) return;
        const trial=this.review.retry(start);
        m.returnMark={index,row};
        m.sheet='';
        this.beginTrial(trial);
      } else if (key.startsWith('mark-')) {
        const mark = marks.find(h => h.index===Number(key.slice(5)));
        if (mark) Object.assign(m,this.review.seek(mark.index),{sheet:''});
      }
      return;
    }
    if (key === 'hands' || m.sheet === 'hands') {
      if (!this.canViewHands()) {
        this.clearHands();
        return;
      }
      if (key === 'hands') {
        const current = m.match!;
        const cached = this.handsCache;
        const data =
          cached &&
          cached.matchId === current.state.matchId &&
          cached.roundNumber === current.state.roundNumber &&
          cached.seq === current.seq
            ? cached.data
            : buildSettledHands(current);
        this.handsCache = {
          matchId: current.state.matchId,
          roundNumber: current.state.roundNumber,
          seq: current.seq,
          data,
        };
        if (m.sheet && m.sheet !== 'hands') this.parents.push(m.sheet);
        m.handsData = data;
        m.handsView = { tab: data.hasStarting ? 'starting' : 'remaining' };
        m.sheet = 'hands';
        return;
      }
      if (key === 'handsTab-starting' && m.handsData?.hasStarting) {
        m.handsView = { tab: 'starting', focus: m.handsView?.focus };
        return;
      }
      if (key === 'handsTab-remaining') {
        m.handsView = { tab: 'remaining', focus: m.handsView?.focus };
        return;
      }
      if (key.startsWith('handsSeat-')) {
        const seat = Number(key.slice(10));
        if (Number.isInteger(seat) && seat >= 0 && seat <= 5) {
          m.handsView = { tab: m.handsView?.tab ?? (m.handsData?.hasStarting ? 'starting' : 'remaining'), focus: seat as SeatIndex };
        }
        return;
      }
      if (key === 'handsBack' || key === 'back') {
        if (m.handsView?.focus !== undefined) {
          m.handsView = { tab: m.handsView.tab };
        } else {
          m.sheet = this.parents.pop() ?? '';
          m.handsView = undefined;
          m.handsData = undefined;
        }
        return;
      }
      return;
    }
    if (key==='dues' || key==='exchange') {
      if (m.sheet) this.parents.push(m.sheet);
      m.sheet=key;
      m.tributePage=0;
      return;
    }
    if (key==='prevTribute' || key==='nextTribute') {
      m.tributePage=Math.max(0,(m.tributePage ?? 0)+(key==='nextTribute'?1:-1));
      return;
    }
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
        zoom: 100, lacquer: false, paperUI: 'scene', audio: preferences() });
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
      else if (key === 'paper-ink') m.paperUI = 'ink';
      else if (key === 'paper-scene') m.paperUI = 'scene';
      else if (key === 'paper-xuan') m.paperUI = 'xuan';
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
      if (key === 'drill' || key === 'coachPath') {
        const pick=m.runCoach ? match?.highlights?.[m.page] : undefined;
        const lesson = m.runCoach ? pick?.lesson : tape?.lessons?.[m.page];
        if (!lesson) return;
        const review = new Review(match,pick?.source ?? m.studyArchive);
        if (key === 'coachPath') {
          try {
            const {state,avatars}=review.retry(lesson.index);
            m.coachPath={...lessonPath(state,lesson), state, avatars, frame:0};
          } catch { m.notice='本手推演无法还原'; }
          return;
        }
        const trial = review.retry(lesson.index);
        this.review = review;
        this.drillPage = m.page;
        Object.assign(m,{ match:trial, practice:true, fromCoach:true, playing:true, archived:!!m.studyArchive, sheet:'', auto:false });
        this.preselect();
        return;
      }
    }
    if (m.sheet==='archive' && key.startsWith('compare-') && !this.review) {
      const round=m.recent[Number(key.slice(8))];
      const saved=round && m.savedTrials?.find(t=>t.matchId===round.tape.start.matchId);
      if (!saved) return;
      const review=new Review(match,round);
      // Never replace the active match until BOTH columns reach settlement.
      try {
        const result=review.reopen(saved);
        this.review=review;
        Object.assign(m,result,{archived:true,playing:true,practice:true,sheet:'',auto:false,undo:[]});
        m.selected.clear();
        this.fast=false;
      } catch {
        m.notice='对照无法还原，仍可回看原局';
      }
      return;
    }
    const archived = m.sheet === 'archive' && key.startsWith('round-') ? m.recent[Number(key.slice(6))] : undefined;
    if ((archived || ((key === 'review' || key === 'highlight') && match)) && !this.review) {
      const review = new Review(match, archived);
      const index = key === 'highlight' ? review.highlight?.index : 0;
      if (index === undefined) return;
      const entry = review.seek(index);
      if (key === 'highlight' && actor(entry.match.state) !== match?.state.moment?.seat) {
        m.notice = '这手牌无法还原';
        return;
      }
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
      if (m.returnPath) {
        const {match,rematch,branch}=m.returnPath;
        this.review.restoreTrial(branch);
        Object.assign(m,{match,rematch,returnPath:undefined,auto:false,sheet:'',undo:[]});
        m.selected.clear();
        this.parents=[];
        this.fast=false;
        return;
      }
      if (m.returnMark!=null) {
        // Browsing a different page must not seek the underlying replay.
        const {index,row}=m.returnMark;
        Object.assign(m,this.review.seek(index),{
          practice:false, returnMark:undefined, rematch:undefined, auto:false, undo:[],
          sheet:row==null?'':'marks', markFocus:row,
        });
        if (row!=null) m.keyPage=keyPage(this.review.marks,row);
        this.fast = false;
        m.selected.clear();
        return;
      }
      m.match = this.review.original;
      const saved=this.review.pending;
      if (saved && m.recent.some(r=>r.tape.start.matchId===saved.matchId)) {
        m.savedTrials=recentTrials([saved,...(m.savedTrials??[]).filter(t=>t.matchId!==saved.matchId)],m.recent);
        this.dirty=true;
      }
      const archived = !m.runCoach && this.review.archived;
      this.review = undefined;
      m.cursor = undefined;
      m.practice = false;
      m.fromCoach = false;
      m.rematch = undefined;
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
    if (this.review && m.rematch && key === 'revisit') {
      const index = m.rematch.origin ?? m.rematch.change?.index ?? m.rematch.start;
      Object.assign(m, this.review.seek(index));
      m.returnMark = undefined;
      m.practice = false;
      m.rematch = undefined;
      m.selected.clear();
      m.undo = [];
      return;
    }
    if (this.review && key==='retry' && m.cursor?.practiceAt!=null) {
      const {index,practiceAt} = m.cursor;
      const trial = this.review.retry(practiceAt);
      m.returnMark = m.cursor.rewinds.has(index) ? {index} : undefined;
      this.beginTrial(trial);
      return;
    }
    if (this.review && key==='again' && m.rematch) {
      this.beginTrial(this.review.again());
      return;
    }
    if (m.cursor && this.review) {
      if (key === 'earlier' || key === 'later' || key === 'myMove') {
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
      this.keepSelection();
      if (m.playing && !m.sheet && !match?.state.settlement) m.sheet = 'paused';
      return;
    }
    if (key.startsWith('audio-')) {
      const field = key.slice(6) as keyof Preferences;
      if (Object.prototype.hasOwnProperty.call(m.audio, field)) {
        m.audio[field] = !m.audio[field];
        this.dirty = true;
      }
    } else if (key === 'paperUI') {
      m.paperUI = paperModes[(paperModes.indexOf(m.paperUI) + 1) % paperModes.length];
      this.dirty = true;
    } else if (key === 'lacquer') {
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
      this.clearHands();
      this.keepSelection();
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
      this.restoreSelection(match);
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
      key === 'credits' ||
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
        if (!m.auto) this.fast = false;
        m.selected.clear();
      } else if (key === 'finish' && (match?.state.seats[0].finishRank || (m.practice && m.auto))) this.fast = true;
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
    const comparison = m.coachPath ?? m.rematch;
    if (type === 'down' && key === 'pathSeek' && comparison?.frame !== undefined) {
      const bar = this.board.targets.find(t => t.key === key)!;
      this.seeking = { x:bar.x, width:bar.w, origin:comparison.frame };
    }
    if (this.seeking && comparison?.frame !== undefined) {
      const bar = this.seeking;
      const ratio = Math.max(0, Math.min(1, (x-bar.x)/bar.width));
      comparison.frame = type === 'cancel' ? bar.origin : Math.round(ratio*(comparison.path.frames.length-1));
      if (type === 'up' || type === 'cancel') this.seeking = undefined;
      return;
    }
    if (type === 'down' && key === 'seek' && m.cursor) {
      const bar = this.board.targets.find(t => t.key === key)!;
      this.seeking = { x:bar.x+8, width:bar.w-16, origin:m.cursor.index };
    }
    if (this.seeking && this.review && m.cursor) {
      const bar = this.seeking;
      // A fractional width and the scale round-trip can place an exact
      // half-step a few ulps below the tie. Keep midpoint taps consistent.
      const index = type === 'cancel' ? bar.origin : Math.round((x-bar.x)/bar.width*(m.cursor.count-1) + 1e-9);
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
    if (m.coachPath || (m.rematch && !m.sheet)) {
      if (m.coachPath || m.rematch?.frame !== undefined) {
        if (code === 'prev' || code === 'next') this.command(code === 'prev' ? 'pathPrev' : 'pathNext');
        if (code === 'escape') this.command('pathClose');
        return;
      }
      if (code === 'enter') { this.command('pathOpen'); return; }
    }
    if (m.sheet==='marks' && m.cursor) {
      const { marks, index } = m.cursor;
      const start = (m.keyPage ?? 0)*marksPerPage;
      const focus = marks.findIndex(mark => mark.index === (m.markFocus ?? index));
      const here = focus >= start && focus < start+marksPerPage;
      if (code==='escape' || code==='m') this.command('back');
      if (code==='enter') this.command('mark-'+marks[here ? focus : start].index);
      if (code==='r') this.command('tryKey-'+marks[here ? focus : start].index);
      if (code==='prev' || code==='next') {
        const n = here ? focus+(code==='next' ? 1 : -1) : code==='next' ? start : start+marksPerPage-1;
        const target = Math.max(0,Math.min(n,marks.length-1));
        m.markFocus = marks[target].index;
        m.keyPage = Math.floor(target/marksPerPage);
      }
      return;
    }
    if (m.cursor) {
      if (code==='m') this.command('marks');
      if (code === 'escape') this.command('endReview');
      if (code === 'prev' || code === 'next') this.command(code === 'prev' ? 'earlier' : 'later');
      if (code === 'enter') this.command(m.cursor.practiceAt!=null ? 'retry' : 'myMove');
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
    mobile = false,
    history?: number[],
    draft?: string
  ) {
    const m = this.model;
    // Only presentation time is scaled. AI delays and speech stay on wall time.
    // Android computes the move, presents the first frame and saves it on
    // one worker. Do not count that work as time spent flying across the table.
    const elapsed = this.lastTime === undefined ? now : now - this.lastTime;
    this.clock += (this.firstFlightFrame ? Math.min(24, elapsed) : elapsed) * m.preferences.animationRate;
    this.firstFlightFrame = false;
    this.lastTime = now;
    // A local turn timer may already be enqueued when the hold starts.
    // Shared tables continue in real time while the reader keeps a snapshot.
    if (type==='tick' && !m.lan && (this.peekKey || this.hold)) type='frame';
    // Painting never advances the match, touches storage or resets a move timer.
    if (type === 'hover') {
      const prevHover = this.lobbyHover;
      if (!m.playing && !m.sheet && !this.inactive && !this.board.mobile && !this.drag && this.board.lobbyButtons.length) {
        const hit = this.board.hit(x, y);
        this.lobbyHover = lobbyFeedbackKeys.has(hit) ? hit : '';
      } else {
        this.lobbyHover = '';
      }
      const isPrimaryHover = this.lobbyHover === 'start' || this.lobbyHover === 'resume';
      if (isPrimaryHover && prevHover !== this.lobbyHover) {
        if (m.motion && !this.inactive && !m.sheet && !m.playing && !this.board.mobile)
          this.timeline.startPrimaryShimmer(this.clock);
      } else if (!isPrimaryHover) {
        this.timeline.clearPrimaryShimmer();
      }
      if (!this.peekKey && !m.auto && !this.drag && !m.cursor)
        this.timeline.hover(this.board, x, y, this.clock, m.selected);
    }
    if (type === 'frame' || type === 'hover') return this.repaint(now);
    if (type === 'suspend') {
      this.inactive = true;
      this.lobbyHover = '';
      this.lobbyPress = '';
      this.timeline.clearPrimaryShimmer();
    } else if (type === 'wake' || type === 'down' || type === 'load') this.inactive = false;
    // A key release or an already scheduled turn can arrive after focus loss.
    // Only an online host can continue advancing a real match in the background.
    if (this.inactive && !m.lan && (type === 'tick' || type.startsWith('key:'))) type = 'cancel';
    const old = this.board;
    const wasFast = this.fast;
    const canLook = !m.sheet && !m.cursor && this.displayed?.phase === 'PLAYING' && !this.inactive;
    const hasTrick = canLook && !!(this.displayed?.previousTrick?.length || this.displayed?.currentTrick.history.length);
    if (type === 'peekDown' && hasTrick && !this.peekKey && !this.drag && !this.hold)
      this.peekKey = {view:this.displayed!,page:peekPage(this.displayed!).cursor};
    if (['peekUp','cancel','resize','suspend','back','load'].includes(type)) this.peekKey = undefined;
    if (this.peekKey && (type==='key:prev'||type==='key:next')) {
      const {view,page} = this.peekKey;
      this.peekKey.page = peekPage(view,page+(type==='key:prev'?-1:1)).cursor;
    }
    if (!['up','down','drag','peekDown','peekUp','network'].includes(type)) this.hold = undefined;
    if (type === 'down' || type.startsWith('key:')) {
      if (this.finaleAt !== undefined) {
        this.timeline.sealAt = this.clock;
        // A covered report link must not activate on a skip.
        if (type === 'down') {
          const panel = old.ops[old.dialogStart+1];
          if (panel && y/old.scale < panel[2]+panel[4]-87*panel[3]/626) type = 'cancel';
        }
      }
      this.finaleAt = undefined;
    }
    const wasHolding = !!this.hold;
    const oldSelection = m.selected;
    const committed = (type === 'up' || type.startsWith('key:')) && m.playing &&
      !m.sheet && !m.lan && !m.challenge && !this.review && !this.damaged && !m.cursor
      ? this.drag?.start ?? [...oldSelection] : undefined;
    const previous = m.lan?.board;
    this.requestExit = false;
    this.before = undefined;
    this.events = [];
    this.sound = '';
    try {
      if (type === 'network') m.lan?.receive(raw);
      else if (type === 'load') {
        this.lobbyHover = '';
        this.lobbyPress = '';
        this.load(raw, draft);
      }
      else if (type === 'backup' && this.damaged && raw) {
        try {
          const {scene, paperUI} = this.decode(raw);
          // Preview the trusted checkpoint's paper without accepting its game.
          Object.assign(m, {scene, paperUI});
          this.backup = raw;
          m.sheet = 'recovery';
        } catch { /* An invalid backup must never replace the original. */ }
      }
      else if (type === 'down' || type === 'drag' || type === 'up' || type === 'cancel') {
        const px = x/old.scale, py = y/old.scale;
        // Android batches motion samples. Walk bends and reversals on the
        // last visible hand before painting the final position once.
        if (mobile && type === 'drag' && history && this.drag && !this.peekKey) {
          for (let i = 0; i + 1 < history.length; i += 2)
            this.touch('drag', history[i], history[i + 1]);
          if (this.drag.moved) this.hold = undefined;
        }
        if (type === 'down' && canLook && !this.peekKey) {
          const key = old.hit(x,y), center = old.metrics?.trickCenter;
          if (old.mobile && key.startsWith('card'))
            this.hold = { at: now, x: px, y: py, id: Number(key.slice(4)) };
          else if (!key && hasTrick && center && Math.abs(px-center.x) < center.maxW*.5 && Math.abs(py-center.y) < old.h*.14)
            this.hold = { at: now, x: px, y: py, trick:{view:this.displayed!,page:peekPage(this.displayed!).cursor} };
        }
        const hold = this.hold;
        if (hold?.trick && type==='drag' && now-hold.at>=holdMs) {
          if (Math.abs(px-hold.x)>=pageDrag) {
            const {view,page}=hold.trick;
            hold.trick.page=peekPage(view,page+(px>hold.x?-1:1)).cursor;
            hold.x=px;
          }
        } else if (hold && Math.hypot(px-hold.x,py-hold.y) >= 7 && !(hold.trick && now-hold.at>=holdMs)) this.hold = undefined;
        if (type === 'up' && this.hold && now-this.hold.at >= holdMs) this.touch('cancel',0,0);
        else if (!this.peekKey || type === 'cancel') {
          if (type === 'up' && this.hold?.tap) m.selected = this.hold.tap;
          this.touch(type,x,y);
          if (type === 'down' && this.hold?.id !== undefined && this.drag) {
            this.hold.tap = m.selected;
            m.selected = new Set(this.drag.start);
          }
        }
        if (type === 'cancel') {
          this.lobbyHover = '';
          this.lobbyPress = '';
          this.timeline.clearPrimaryShimmer();
        } else if (type === 'down' && !m.playing && !m.sheet && !old.mobile && old.lobbyButtons.length) {
          const hit = old.hit(x, y);
          this.lobbyPress = lobbyFeedbackKeys.has(hit) ? hit : '';
          this.lobbyHover = this.lobbyPress;
          this.timeline.clearPrimaryShimmer();
        } else if (type === 'drag' && !m.playing && !m.sheet && !old.mobile && old.lobbyButtons.length) {
          const hit = old.hit(x, y);
          this.lobbyPress = this.pressed && lobbyFeedbackKeys.has(this.pressed) && hit === this.pressed ? this.pressed : '';
        } else if (type === 'up') {
          this.lobbyPress = '';
        }
        if (this.drag?.moved || type === 'up' || type === 'cancel') this.hold = undefined;
      }
      else if (type === 'osFullscreen' || type === 'osWindowed') {
        this.touch('cancel', 0, 0);
        m.preferences.fullscreen = type === 'osFullscreen';
        this.dirty = true;
      }
      else if (type === 'zoomIn' || type === 'zoomOut' || type === 'zoomReset') {
        this.touch('cancel', 0, 0);
        this.command(type);
      } else if (type.startsWith('key:') && !this.peekKey) this.shortcut(type.slice(4));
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
    let sameSelection = oldSelection.size === m.selected.size;
    if (type === 'drag' && sameSelection && oldSelection !== m.selected) {
      // Return tributes use selection order to determine the recipient.
      const next = m.selected.values();
      for (const id of oldSelection) if (id !== next.next().value) { sameSelection = false; break; }
    }
    // The slide controller still needs every point, even on the same
    // card. Android already skips GPU submission for these updates.
    if (mobile && type === 'drag' && this.drag?.moved && sameSelection && !wasHolding &&
        !m.lan && !m.sheet && !m.cursor && !this.dirty && !this.peekKey)
      return this.repaint(now, true);
    const match = m.match;
    this.board = new Board(width, height, false, edges, m.playing ? density : undefined, mobile, m.zoom);
    const active = m.lan?.board ?? match;
    const view = m.playing && active ? this.view : undefined;
    const from = this.displayed;
    this.displayed = view;
    if (m.sheet || m.cursor || view?.phase !== 'PLAYING' || (this.before && !this.peekKey && !this.hold?.trick)) {
      this.hold = undefined;
      this.peekKey = undefined;
    }
    if (m.sheet || !view?.settlement || m.cursor || !m.motion || this.inactive) this.finaleAt = undefined;
    else if (this.before && from && !from.settlement && !m.challenge && !wasFast && !this.review)
      this.finaleAt = this.clock;
    this.board.paint(m, view, this.customSheet);
    if (m.playing || m.sheet || this.inactive || this.board.mobile || !this.board.lobbyButtons.length) {
      this.lobbyHover = '';
      this.lobbyPress = '';
      this.timeline.clearPrimaryShimmer();
    } else if (type === 'up') {
      const hit = this.board.hit(x, y);
      this.lobbyHover = lobbyFeedbackKeys.has(hit) ? hit : '';
      if (this.lobbyHover !== 'start' && this.lobbyHover !== 'resume') this.timeline.clearPrimaryShimmer();
    } else if (type === 'resize' || type.startsWith('key:')) {
      this.lobbyPress = '';
      if (type.startsWith('key:')) {
        this.lobbyHover = '';
        this.timeline.clearPrimaryShimmer();
      }
    }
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
    if (this.finaleAt !== undefined) this.timeline.sealAt = this.finaleAt + revealMs;
    this.firstFlightFrame = mobile && m.motion && !this.fast && (this.sound === 'play' || this.sound === 'burn');
    let after = m.lan ? m.lan.after(m.speed) : m.playing && !m.sheet && !m.cursor && match ? delay(match, m.auto, m.speed, m.watchSpeed) : 0;
    if (!m.lan && (this.peekKey || this.hold)) after = 0;
    if (m.challenge?.done !== undefined && !m.sheet) after = 1100;
    if (this.coachTape()) after = 16;
    else this.coaching = undefined;
    if (this.inactive && !m.lan) after = 0;
    // Even at the slowest animation rate the hand should settle before the first AI turn.
    if (after && this.sound === 'deal' && m.motion) after = Math.max(after, 2100);
    const live = m.challenge ? m.challenge.original : match;
    let handDraft: string | undefined;
    if (committed && !this.before && !this.dirty && !this.drag && !m.sheet && m.playing &&
        match && !match.state.settlement && !this.review && !m.challenge && !m.lan) {
      const ids = [...m.selected];
      if (committed.length !== ids.length || ids.some((id,i) => id !== committed[i]))
        handDraft = this.drafts.record(match, ids);
    }
    if (this.dirty && !this.damaged && match && this.drafts.pending(match)) this.keepSelection();
    const save =
      this.dirty && !this.damaged && !this.review
        ? JSON.stringify({
            version: 1,
            revision: this.drafts.checkpoint(),
            match: live?.stage != null || live?.arena ? this.ordinary : live,
            arenas:m.arenas,arenaRecords:m.arenaRecords,
            journeyMatch: m.journeyMatch, cleared: m.cleared,
            study: m.study, solved: m.solved,
            // The current settled round already carries its complete tape.
            recent: m.journeyMatch || m.arenas.daily || m.arenas.endless ? m.recent : m.recent.filter(r => r.tape !== live?.tape),
            settings: m.settings,
            career: m.career,
            savedTrials: m.savedTrials?.length ? m.savedTrials : undefined,
            preferences: m.preferences,
            scene: m.scene,
            speed: m.speed,
            zoom: m.zoom,
            lacquer: m.lacquer,
            paperUI: m.paperUI === 'ink' ? 'ink' : m.paperUI === 'xuan',
            muted: m.muted,
            motion: m.motion,
            audio: m.audio,
          })
        : undefined;
    this.dirty = false;
    const stopAudio = m.muted || !!m.cursor || this.fast || this.inactive || !!m.sheet || !view;
    if (stopAudio) this.director.clear();
    const { volume, fullscreen, resolution, fps, vsync } = m.preferences;
    const planning = !stopAudio && (this.before || this.sound === 'deal');
    const mix =
      planning && view && active
        ? this.director.plan(
            view,
            this.events,
            active.seq,
            now,
            volume.voice && volume.effects ? m.audio : {
              ...m.audio,
              ...(volume.voice ? {} : { calls: false, voices: false, passes: false }),
              effects: m.audio.effects && volume.effects > 0,
            },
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
    for (const part of mix) part[2] *= (/^(call|voice|pass)/.test(part[0]) ? volume.voice : volume.effects) / 100;
    const [widthPx, heightPx] = windowSizes[resolution];
    const music = !stopAudio && !view?.settlement && m.audio.music ? (m.audio.table ? 'table' : 'lake') : '';
    return {
      net: this.network.length ? this.network.splice(0) : undefined,
      display: { fullscreen, width: widthPx, height: heightPx, fps, vsync },
      musicGain: volume.music / 100 * (1 - this.board.tension.amount * .24),
      haptic: mobile && type === 'drag' && this.drag?.moved && !sameSelection,
      damaged: this.damaged || undefined,
      requestExit: this.requestExit || undefined,
      stopAudio,
      audioTracks: planning && view && active ? this.director.tracks : undefined,
      // The AppKit comparison harness consumes the flat timeline.
      mix,
      music,
      scale: this.board.scale,
      ...this.sample(now),
      repaintOnly: false,
      unchangedDrag:
        type === 'drag' && !wasHolding && !this.volumeDrag && !this.seeking &&
        sameSelection,
      save,
      handDraft,
      sound: m.muted || this.fast ? '' : this.sound,
      after: this.fast && after ? 12 : after,
      turn: (view?.matchId ?? '') + '-' + (active?.seq ?? 0) + '-' + m.speed + '-' + m.watchSpeed + '-' + this.fast,
    };
  }
}
