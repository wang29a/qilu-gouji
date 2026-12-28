import type { RoundTape } from './review.js';
import {
  applyAction,
  botPauseMs,
  canForfeitPoint,
  chooseBotAction,
  createMatchState,
  isPublicForcedPass,
  projectStateForSeat,
  returnTributeIssue,
  type CreateMatchParams,
  type GameState,
} from '@gouji/engine';
import {
  BOT_PROFILES,
  RULE_PRESETS,
  mergeRuleConfig,
  newSeries,
  scoreRound,
  type BotLevel,
  type Card,
  type GameAction,
  type SeatIndex,
  type SeriesMode,
  type SeriesScore,
  type PlayerTableView,
  type PublicGameEvent,
} from '@gouji/shared';
import { hintCards, returnCountFor, selectionIssue } from '../../web/src/components/ActionBar/decision.js';
import { burnActionLabel, trickCardLabel } from '../../web/src/components/Table/tableLabels.js';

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
  state: GameState;
  series: SeriesScore;
  settings: Settings;
  avatars: number[];
  log: string[];
  seq: number;
  tape?: RoundTape;
  previous?: GameAction['type'];
}
export const defaults: Settings = { preset: 0, decks: 4, level: 'expert', series: 'free', avatar: 0 };

export function deal(settings: Settings, prev?: Match, seed = Math.floor(Math.random() * 1e9)): Match {
  if (prev && (!prev.state.settlement || prev.series.result !== null)) throw Error('本场不能续局');
  const series = prev?.series ?? newSeries(settings.series);
  const round = (prev?.state.roundNumber ?? 0) + 1;
  const rules = mergeRuleConfig(RULE_PRESETS[settings.preset], { deckCount: settings.decks });
  const profiles = [
    { nickname: '我', avatar: settings.avatar },
    ...BOT_PROFILES.filter((p) => p.avatar !== settings.avatar).slice(0, 5),
  ];
  const seats = profiles.map(({ nickname }, seat) => ({
    seat,
    playerId: 'local' + seat,
    nickname,
    isBot: seat !== 0,
  })) as CreateMatchParams['seats'];
  const { state } = createMatchState({
    matchId: 'local-' + round + '-' + seed,
    rules,
    roundNumber: round,
    seed,
    previousTributes: prev?.state.settlement?.nextTributes,
    seats,
  });
  return {
    state,
    series,
    tape: { start: state, series, actions: [] },
    settings: { ...settings },
    avatars: profiles.map((p) => p.avatar),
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
  const label = view.turnSubState.mustPlayFour
    ? '开点'
    : cards.some((c) => c.rank === '4') && canForfeitPoint(view, 0)
      ? '弃点'
      : (burnActionLabel(view) ?? '出牌');
  return {
    label,
    issue: cards.length ? selectionIssue(view, cards) : '请先选牌',
    action: { type: 'PLAY_CARDS', cardIds: ids, asBurn },
  };
}

// Each tick is one public move. Collapse chains of publicly forced passes
// exactly as a live room does. A human may take as long as they want.
export function advance(match: Match, manual?: GameAction, visuals?: PublicGameEvent[]): string {
  const before = match.state;
  const seat = actor(before);
  if (seat === null) throw Error('牌局已结束');
  const forced = isPublicForcedPass(before);
  if (manual && (seat !== 0 || forced)) throw Error('请等轮到你操作');
  const action: GameAction =
    manual ??
    (forced ? { type: 'PASS' } : chooseBotAction(before, seat, seat === 0 ? 'regular' : match.settings.level));
  const cards =
    action.type === 'PLAY_CARDS' ? before.seats[seat].hand.filter((c) => action.cardIds.includes(c.id)) : [];
  let { state, events } = applyAction(before, seat, action);
  match.tape?.actions.push(action);
  visuals?.push(...events);
  if (action.type === 'PASS' || action.type === 'YIELD_TO_TEAM') {
    while (isPublicForcedPass(state)) {
      const step = applyAction(state, state.turnSubState.actor, { type: 'PASS' });
      match.tape?.actions.push({ type: 'PASS' });
      visuals?.push(...step.events.filter((e) => e.type !== 'PLAYER_PASSED'));
      state = step.state;
    }
  }
  if (state.settlement) match.series = scoreRound(match.series, state.settlement);
  match.state = state;
  match.seq++;
  match.previous = action.type;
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
  if (state.settlement) return 'win';
  if (action.type !== 'PLAY_CARDS') return '';
  if (action.asBurn) return 'burn';
  return 'play';
}

export function delay(match: Match, auto: boolean, speed: number) {
  const seat = actor(match.state);
  if (seat === null) return 0;
  const forced = isPublicForcedPass(match.state);
  if (!forced && seat === 0 && !auto) return 0;
  return Math.round((forced ? 850 : botPauseMs(match.state, match.previous)) / speed);
}
