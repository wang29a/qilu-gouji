import { observe, startFacts } from './career.js';
import { arenaLevel, arenaLineup, dailySeed, finishArenaRound, type Arena } from '@gouji/shared';
import type { RunLesson } from '@gouji/table/coach';
import type { RoundTape, ArchivedRound } from './review.js';
import {
  applyAction,
  botPauseMs,
  FORCED_PASS_HOLD_MS,
  chooseBotAction,
  createMatchState,
  duelLength,
  isPublicForcedPass,
  mulberry32,
  projectStateForSeat,
  returnTributeIssue,
  successivePasses,
  type CreateMatchParams,
  type GameState,
} from '@gouji/engine';
import {
  BOT_PROFILES,
  botLineup, journeyLineup,
  RULE_PRESETS,
  mergeRuleConfig,
  newSeries,
  scoreRound,
  type Achievement,
  type RoundFacts,
  type BotLevel,
  type Card,
  type GameAction,
  type SeatIndex,
  type SeriesMode,
  type SeriesScore,
  type PlayerTableView,
  type PublicGameEvent,
} from '@gouji/shared';
import { hintCards, returnCountFor, selectionIssue } from '@gouji/table/decision';
import { playActionLabel, trickCardLabel } from '@gouji/table/tableLabels';

// The native VMs have no DOM structuredClone. GameState is the same JSON value
// used for solo checkpoints. Preserve undefined fields and shared references.
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = function clone<T>(value: T): T {
    const seen = new Map<object, any>();
    function copy(v: any): any {
      if (v === null || typeof v !== 'object') return v;
      if (seen.has(v)) return seen.get(v);
      const out: any = Array.isArray(v) ? [] : {};
      seen.set(v, out);
      for (const key of Object.keys(v)) out[key] = copy(v[key]);
      return out;
    }
    return copy(value);
  };
}
if (!Array.prototype.at)
  Object.defineProperty(Array.prototype, 'at', {
    value(this: unknown[], i: number) {
      return this[i < 0 ? this.length + i : i];
    },
  });

export interface Settings {
  preset: number;
  decks: 4 | 6;
  level: BotLevel;
  series: SeriesMode;
  avatar: number;
}
export interface Match {
  arena?: Arena;
  highlights?: RunLesson<ArchivedRound>[];
  stage?: number;
  state: GameState;
  series: SeriesScore;
  settings: Settings;
  avatars: number[];
  log: string[];
  seq: number;
  // Unsubmitted card ids belong to this checkpoint, never to the replay.
  selection?: { seq: number; ids: number[] };
  tape?: RoundTape;
  // Only a replay branch overrides ordinary live-table trustee strength.
  trusteeLevel?: BotLevel;
  // Only present on a practice branch, never a live game or its save.
  trialChoice?: string;
  facts?: RoundFacts;
  reward?: { earned: Achievement[]; gain: number; promoted: boolean };
  previous?: GameAction['type'];
  moment?: 'special' | 'wind';
}
export const defaults: Settings = { preset: 0, decks: 4, level: 'expert', series: 'free', avatar: 0 };

export function deal(settings: Settings, prev?: Match, seed = Math.floor(Math.random() * 1e9), stage = prev?.stage, arena?:Arena): Match {
  if (prev && (!prev.state.settlement || prev.series.result !== null)) throw Error('本场不能续局');
  if (prev?.arena && !arena) throw Error('请从守擂战报继续');
  const series = prev?.series ?? newSeries(settings.series);
  const round = (prev?.state.roundNumber ?? 0) + 1;
  const idSeed = seed;
  if (arena) {
    if (arena.pending || !arena.lights || arena.played!==round-1 || stage!=null) throw Error('守擂进度不符');
    if (arena.mode==='daily') seed=dailySeed(arena.day,round);
    settings={...settings,series:'free',level:arenaLevel(round),decks:4,preset:RULE_PRESETS.findIndex(p=>p.id==='shandong_biesan')};
  }
  const rules = mergeRuleConfig(RULE_PRESETS[settings.preset], { deckCount: settings.decks });
  const me = { nickname: '我', avatar: settings.avatar };
  const profiles = arena
    ? [me, ...arenaLineup(arena,seed).map(i=>BOT_PROFILES[i]!)]
    : prev
    ? prev.state.seats.map((p, i) => ({ nickname: p.nickname, avatar: prev.avatars[i]! }))
    : [me, ...(stage == null ? botLineup([me], mulberry32(seed ^ 0x51494c55)).slice(0, 5) : journeyLineup(stage, me.nickname, me.avatar)).map(i => BOT_PROFILES[i]!)];
  const seats = profiles.map(({ nickname }, seat) => ({
    seat,
    playerId: 'local' + seat,
    nickname,
    isBot: seat !== 0,
  })) as CreateMatchParams['seats'];
  const { state, events } = createMatchState({
    matchId: (arena ? arena.mode+'-'+Date.now()+'-' : 'local-') + round + '-' + idSeed,
    rules,
    roundNumber: round,
    seed,
    previousTributes: prev?.state.settlement?.nextTributes,
    seats,
  });
  return {
    state, stage, arena, highlights:arena ? prev?.highlights ?? [] : undefined,
    series,
    tape: { start: state, series, actions: [], manual: [] },
    facts: startFacts(settings.level === 'master',
      events.some(e => e.type === 'ANTI_TRIBUTE_TRIGGERED' && e.seats.includes(0)) &&
      state.seats[0].hand.filter(c => c.rank === 'BJ' || c.rank === 'SJ').length >= 4),
    settings: { ...settings },
    avatars: profiles.map((p,i) => arena && i && p.avatar===me.avatar ? 0 : p.avatar),
    seq: 0,
    log: [],
  };
}

export function actor(s: GameState): SeatIndex | null {
  if (s.phase === 'TRIBUTING')
    return s.pendingTributes.find((t) => t.submittedCards.length < t.count)?.fromSeat ?? null;
  if (s.phase === 'RETURNING_TRIB')
    return s.pendingTributes.find((t) => t.returnedCards.length < t.count)?.toSeat ?? null;
  return s.phase === 'PLAYING' ? s.turnSubState.actor : null;
}

export function viewFor(match: Match) {
  const view = projectStateForSeat(match.state, 0);
  if (actor(match.state) !== 0 || isPublicForcedPass(match.state)) view.allowedActions = [];
  return view;
}

export function suggestion(view: PlayerTableView, selected: Card[] = []) {
  if (view.turnSubState.mustPlayFour && view.allowedActions.includes('PLAY_CARDS')) {
    return view.myHand.filter((c) => c.rank === '4');
  }
  return hintCards(view, selected) ?? [];
}

export function playChoice(
  view: PlayerTableView,
  cards: Card[]
): { label: string; issue?: string; action: GameAction } {
  const ids = cards.map((c) => c.id);
  if (view.allowedActions.includes('SUBMIT_TRIBUTE')) {
    const payment = suggestion(view);
    const valid = cards.length === payment.length && cards.every((c, i) => c.rank === payment[i].rank);
    return {
      label: '进贡',
      issue: valid ? undefined : '请选最大的 ' + payment.length + ' 张贡牌',
      action: { type: 'SUBMIT_TRIBUTE', cardIds: ids },
    };
  }
  if (view.allowedActions.includes('RETURN_TRIBUTE')) {
    const count = returnCountFor(view);
    const issue =
      cards.length === count
        ? returnTributeIssue(view.myHand, cards, view.rules, view.seats[0].exemptBieSan)
        : '需还 ' + count + ' 张';
    return { label: '还贡', issue, action: { type: 'RETURN_TRIBUTE', cardIds: ids } };
  }
  const asBurn = view.allowedActions.includes('BURN_PLAY');
  return {
    label: playActionLabel(view,cards),
    issue: cards.length ? selectionIssue(view, cards) : '请先选牌',
    action: { type: 'PLAY_CARDS', cardIds: ids, asBurn },
  };
}

// Each tick is one public move. Collapse chains of publicly forced passes
// exactly as a live room does. A human may take as long as they want.
export function advance(match: Match, manual?: GameAction, visuals?: PublicGameEvent[], sender: SeatIndex = 0): string {
  const before = match.state;
  const seat = actor(before);
  if (seat === null) throw Error('牌局已结束');
  const forced = isPublicForcedPass(before);
  if (manual && (seat !== sender || forced)) throw Error('请等轮到你操作');
  const action: GameAction =
    manual ??
    (forced ? { type: 'PASS' } : chooseBotAction(before, seat, seat === 0 ? match.trusteeLevel ?? 'regular' : match.settings.level));
  const cards =
    action.type === 'PLAY_CARDS' ? before.seats[seat].hand.filter((c) => action.cardIds.includes(c.id)) : [];
  let { state, events } = applyAction(before, seat, action);
  const facts = match.facts ??= startFacts();
  if (seat === 0 && before.phase === 'PLAYING') {
    if (!manual && !forced) facts.manualMaster = false;
    if (cards.length) facts.pureThree = before.rules.bieSan.enabled &&
      !before.seats[0].exemptBieSan && cards.every(c => c.rank === '3');
  }
  observe(facts, events);
  if (manual && seat === 0 && before.phase === 'PLAYING' && match.tape) {
    (match.tape.manual ??= []).push(match.tape.actions.length);
  }
  match.tape?.actions.push(action);
  visuals?.push(...events);
  if (action.type === 'PASS' || action.type === 'YIELD_TO_TEAM') {
    while (isPublicForcedPass(state)) {
      const step = applyAction(state, state.turnSubState.actor, { type: 'PASS' });
      observe(facts, step.events);
      match.tape?.actions.push({ type: 'PASS' });
      visuals?.push(...step.events.filter((e) => e.type !== 'PLAYER_PASSED'));
      state = step.state;
    }
  }
  if (state.settlement) {
    match.series = scoreRound(match.series, state.settlement);
    if (match.arena) match.arena=finishArenaRound(match.arena,state.settlement);
  }
  match.state = state;
  match.seq++;
  delete match.selection;
  match.previous = action.type;
  const allEvents = events;
  match.moment = allEvents.some(
    (e) =>
      e.type === 'MEN_EXECUTED' ||
      e.type === 'POINT_OPENED' ||
      e.type === 'BURN_STARTED' ||
      e.type === 'BURN_SUCCEEDED' ||
      e.type === 'BURN_BROKEN' ||
      (e.type === 'PLAYER_FINISHED_RANK' && e.rank === 1)
  )
    ? 'special'
    : allEvents.some((e) => e.type === 'JIE_FENG')
      ? 'wind'
      : undefined;
  const name = before.seats[seat].nickname;
  const label = cards.length
    ? trickCardLabel(cards)
    : action.type === 'PASS'
      ? '过'
      : action.type === 'YIELD_TO_TEAM'
        ? '让牌'
        : action.type === 'SUBMIT_TRIBUTE'
          ? '进贡'
          : '还贡';
  match.log.push(name + '  ·  ' + label + (action.type === 'PLAY_CARDS' && action.asBurn ? '  烧' : ''));
  if (state.settlement) return (match.series.result ?? state.settlement.winningTeam) === 0 ? 'win' : 'stack';
  if (action.type !== 'PLAY_CARDS') return '';
  if (action.asBurn) return 'burn';
  return 'play';
}

// Retain the saved 1/2/4 settings. While playing, accelerate only the
// thinking portion of a turn, leaving time to see the public action.
export const playPaces = [
  { speed: 0.75, label: '舒缓' },
  { speed: 1, label: '标准' },
  { speed: 2, label: '轻快' },
  { speed: 4, label: '快速' },
];

function soloTiming(match: Match, forced: boolean): { base: number; read: number } {
  if (forced) return { base: FORCED_PASS_HOLD_MS, read: 1200 };
  const s = match.state;
  if (s.phase !== 'PLAYING') return { base: 1400, read: 700 };
  const sub = s.turnSubState;
  const last = s.currentTrickLastPlay;
  const prevPlay = s.currentTrickHistory.at(-2);
  const special =
    match.previous === 'PLAY_CARDS' &&
    Boolean(
      match.moment === 'special' ||
        (last &&
          (last.isBurn ||
            s.seats[last.seat].finishRank === 1 ||
            (prevPlay && s.seats[prevPlay.seat].wasMenedBy === last.seat)))
    );
  const hold = special ? 500 : 0;
  // Only public hand counts are inspected — never private card identities.
  const live = s.seats.filter((p) => !p.finishRank && p.hand.length > 0);
  const menThreat = Boolean(
    last &&
      !s.seats[last.seat].finishRank &&
      s.seats[last.seat].hand.length === 1 &&
      !s.seats[last.seat].exemptBieSan &&
      s.rules.bieSan.enabled &&
      s.rules.menPai.enabled
  );
  const endgameKey = s.finishOrder.length < 4 && (menThreat || live.some((p) => p.hand.length <= 4));

  if (sub.kind === 'NORMAL_CLOCKWISE' && match.previous === 'PASS') {
    const streak = successivePasses(s);
    if (streak <= 1) return { base: 1000, read: 600 };
    if (streak === 2) return { base: 520, read: 280 };
    return { base: 400, read: 220 };
  }
  if (sub.kind === 'GOUJI_OPPONENT') {
    const duelBase = duelLength(s.currentTrickHistory) > 1 ? 2800 : 3300;
    return { base: duelBase + hold + (endgameKey ? 240 : 0), read: 1400 };
  }
  if (sub.kind === 'BURN_WINDOW') {
    if (match.previous === 'PASS') return { base: 1450 + (endgameKey ? 180 : 0), read: 760 };
    return { base: 2550 + hold + (endgameKey ? 220 : 0), read: 1350 };
  }
  if (sub.kind === 'LEAD') {
    if (match.moment === 'wind' || match.moment === 'special') return { base: 2400, read: 1150 };
    if (match.previous === 'PASS') return { base: endgameKey ? 1950 : 1600, read: endgameKey ? 900 : 680 };
    return { base: endgameKey ? 2200 : 1950, read: 1050 };
  }
  if (match.previous === 'PLAY_CARDS') {
    const bonus = menThreat ? 340 : endgameKey ? 240 : 0;
    return { base: 1650 + hold + bonus, read: special || menThreat ? 1320 : 1120 };
  }
  return { base: 1180, read: 580 };
}

export function delay(match: Match, auto: boolean, speed: number, watchSpeed = 1, online = false) {
  const seat = actor(match.state);
  if (seat === null) return 0;
  const forced = isPublicForcedPass(match.state);
  if (!forced && seat === 0 && !auto) return 0;
  if (online) {
    const base = forced ? FORCED_PASS_HOLD_MS : botPauseMs(match.state, match.previous);
    if (match.state.seats[0].finishRank) return Math.round(base / watchSpeed);
    if (speed <= 1) return Math.round(base / speed);
    const read = forced || match.previous === 'PLAY_CARDS' ? 1200 : 600;
    return Math.round(read + (base - read) / speed);
  }
  const { base, read } = soloTiming(match, forced);
  if (match.state.seats[0].finishRank) return Math.round(base / watchSpeed);
  if (speed <= 1) return Math.round(base / speed);
  return Math.round(read + Math.max(0, base - read) / speed);
}
