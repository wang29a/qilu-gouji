import { trickCardLabel } from '@gouji/table/tableLabels';
import {
  canOpenPoint,
  canForfeitPoint,
  capacity,
  chooseBotAction,
  isGuaranteedTopPlay,
  isLegalViewerPlay,
  isPureGouji,
  parsePlay,
  projectStateForSeat,
  type GameState,
} from '@gouji/engine';
import type { GameAction, PlayerTableView, ReplayStep, SeatIndex } from '@gouji/shared';
import { suggestedPlays } from '@gouji/table/decision';
import { outcome, type Daily, type Goal } from './daily.js';
import { advance, type Branch } from './practice.js';

export interface MasterAdvice {
  action: GameAction;
  label: string;
  reason: string;
  isIronPlay: boolean;
  cardIds: number[];
}

function actionKey(action: GameAction): string {
  if (action.type === 'PLAY_CARDS') {
    return `PLAY:${action.asBurn ? 'B' : 'N'}:${[...action.cardIds].sort((a, b) => a - b).join(',')}`;
  }
  return action.type;
}

function satisfiesDailyGoal(
  daily: Daily,
  state: GameState,
  seat: SeatIndex,
  candidate: GameAction,
  priorMoves?: ReplayStep[]
): boolean {
  let baseMoves: ReplayStep[] = priorMoves ? [...priorMoves] : [];
  // If caller omitted priorMoves on Turn 2+ of an `assist` drill where an ally
  // already responded to our lead, synthesize the prior lead so `outcome()` evaluates accurately.
  if (
    !priorMoves &&
    daily.goal === 'assist' &&
    state.turnSubState.kind !== 'LEAD' &&
    state.turnSubState.lastPlay.seat !== seat &&
    state.seats[state.turnSubState.lastPlay.seat]!.team === state.seats[seat]!.team
  ) {
    const allySeat = state.turnSubState.lastPlay.seat;
    baseMoves = [
      { seat, lead: true, kind: 'PLAY_CARDS', cards: state.turnSubState.lastPlay.cards, events: [] },
      { seat: allySeat, lead: false, kind: 'PLAY_CARDS', cards: state.turnSubState.lastPlay.cards, events: [] },
    ];
  }

  let sim: Branch;
  try {
    sim = advance(daily.game, { state, moves: baseMoves }, candidate);
  } catch {
    return false;
  }

  for (let i = 0; i < 32 && outcome(daily, sim) === undefined && !sim.state.settlement; i++) {
    sim = advance(daily.game, sim);
  }
  return outcome(daily, sim) === true;
}

function chooseDailyAlignedAction(
  state: GameState,
  seat: SeatIndex,
  view: PlayerTableView,
  daily: Daily,
  priorMoves?: ReplayStep[]
): GameAction {
  const candidates: GameAction[] = [];
  const seen = new Set<string>();
  const push = (action: GameAction) => {
    const key = actionKey(action);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(action);
  };

  const allowed = new Set(view.allowedActions);
  const sub = view.turnSubState;
  const allyHoldsTrick =
    sub.kind !== 'LEAD' &&
    !!view.currentTrick.lastPlay &&
    view.currentTrick.lastPlay.seat !== seat &&
    view.seats[view.currentTrick.lastPlay.seat]!.team === view.seats[seat]!.team;

  // Objective-first priority ordering before general heuristics
  if (daily.goal === 'wind' && allowed.has('PASS')) push({ type: 'PASS' });
  if (daily.goal === 'assist' && allyHoldsTrick && allowed.has('PASS')) push({ type: 'PASS' });

  push(chooseBotAction(state, seat, 'master'));
  push(chooseBotAction(state, seat, 'regular'));

  if (daily.goal === 'safe' && sub.kind === 'LEAD') {
    const nonThree = view.myHand.filter((c) => c.rank !== '3');
    if (nonThree.length && isLegalViewerPlay(view, nonThree)) {
      push({ type: 'PLAY_CARDS', cardIds: nonThree.map((c) => c.id) });
    }
  }

  if (allowed.has('PASS')) push({ type: 'PASS' });
  if (allowed.has('YIELD_TO_TEAM')) push({ type: 'YIELD_TO_TEAM' });

  const isBurn = allowed.has('BURN_PLAY');
  for (const cards of suggestedPlays(view)) {
    push({
      type: 'PLAY_CARDS',
      cardIds: cards.map((c) => c.id),
      ...(isBurn ? { asBurn: true } : {}),
    });
  }

  for (const cand of candidates) {
    if (satisfiesDailyGoal(daily, state, seat, cand, priorMoves)) {
      return cand;
    }
  }
  return chooseBotAction(state, seat, 'regular');
}

function dailyReasonFor(goal: Goal, action: GameAction, isIronPlay: boolean, view: PlayerTableView): string {
  if (action.type === 'PASS') {
    if (goal === 'wind') return '联邦刚走科，按兵不动保住全部手牌，顺势接风领牌。';
    if (goal === 'assist') return '联邦已接上手，顺手过牌让队友下一轮领出单 3 走科。';
    return '暂避锋芒，保留关键手牌等待更好时机。';
  }
  if (action.type === 'YIELD_TO_TEAM') {
    return '让牌给联邦接管，协同达成残局目标。';
  }
  if (view.turnSubState.mustPlayFour) {
    return '已拿到开点机会，顺手发 4 完成开点。';
  }
  switch (goal) {
    case 'safe':
      return isIronPlay
        ? '封顶铁牌一次带走 3 以外的手牌，下一手稳出单 3 避闷走科。'
        : '一次带走 3 以外的手牌，稳拿下一手出 3 走科。';
    case 'assist':
      return '按联邦剩余牌量喂出小牌，送队友接牌并在下轮出 3 走科。';
    case 'cut':
      return '果断出大牌截断敌方接风，夺回下一轮领牌权。';
    case 'point':
      return '纯够级争本轮牌权，拿下下一手发 4 开点机会。';
    default:
      return '顺势出牌，推进残局目标。';
  }
}

export function analyzeMasterDecision(
  state: GameState,
  seat: SeatIndex,
  daily?: Daily,
  priorMoves?: ReplayStep[]
): MasterAdvice | null {
  if (state.phase !== 'PLAYING' || state.turnSubState.actor !== seat) return null;
  const view = projectStateForSeat(state, seat);
  if (!view.allowedActions.length) return null;

  const action = daily
    ? chooseDailyAlignedAction(state, seat, view, daily, priorMoves)
    : chooseBotAction(state, seat, 'master');
  const sub = state.turnSubState;
  const me = view.seats[seat]!;
  const prior = sub.kind === 'LEAD' ? undefined : view.seats[sub.lastPlay.seat];
  const exposedAlly = sub.kind === 'NORMAL_CLOCKWISE' && view.luanChanActive &&
    view.rules.bieSan.enabled && view.rules.menPai.enabled && view.rules.menPai.condition === 'last_three' &&
    prior?.team === me.team && prior.finishRank == null && !prior.exemptBieSan && prior.handCount === 1 &&
    sub.queue.some(s => view.seats[s].team !== me.team && capacity(state, s) >= sub.lastPlay.totalCount);

  if (action.type === 'PASS') {
    let reason = '过牌保留现有牌型，等下一次接牌机会。';
    if (daily) reason = dailyReasonFor(daily.goal, action, false, view);
    else if (exposedAlly) reason = '队友只剩最后一张 3。过牌让他争取直接走科，也要承担后手敌家抓闷的风险。';
    else if (prior?.team === me.team) reason = '顺手让联邦保牌权或接风，不必拆大牌硬抢。';
    else if (sub.kind === 'BURN_WINDOW') reason = '起烧还要考虑后续挂王，过牌可以避免烧漏。';
    return { action, label: '过牌', reason, isIronPlay: false, cardIds: [] };
  }

  if (action.type === 'YIELD_TO_TEAM') {
    return {
      action,
      label: '让牌给联邦',
      reason: daily
        ? dailyReasonFor(daily.goal, action, false, view)
        : '暂将接牌权让与联邦，协同压制对头够级。',
      isIronPlay: false,
      cardIds: [],
    };
  }

  if (action.type !== 'PLAY_CARDS') return null;

  const idSet = new Set(action.cardIds);
  const cards = view.myHand.filter((c) => idSet.has(c.id));
  const cardsText = trickCardLabel(cards);
  const isIronPlay = isGuaranteedTopPlay(view, cards);
  const parsed = parsePlay(cards, view.rules);
  const prefix = view.turnSubState.mustPlayFour
    ? '发 4 开点'
    : action.asBurn
      ? '抢烧'
      : '打出';
  const label = view.turnSubState.mustPlayFour ? '发 4 开点' : `${prefix} ${cardsText}`;

  let reason: string;
  if (cards.length === view.myHand.length) {
    if (me.burningActive || action.asBurn) {
      reason = parsed?.isPureThree ? '最后一手纯 3 可以不挂王，出完走科，烧牌成功。' : '打完手牌即可走科，烧牌成功。';
    } else {
      reason = parsed?.isPureThree ? '最后一手出完所有 3，直接走科。' : '这一手能出完所有手牌，直接走科。';
    }
  } else if (action.asBurn) {
    reason = isIronPlay ? '这手铁牌无人能压，可以起烧。' : '这手能压住上家，可以起烧。';
  } else if (view.turnSubState.mustHangJoker) {
    reason = isIronPlay ? '这一手挂王续烧，无人能压。' : '烧牌进行中，这一手要挂王。';
  } else if (daily) {
    reason = dailyReasonFor(daily.goal, action, isIronPlay, view);
  } else if (view.turnSubState.mustPlayFour) {
    reason = '已拿到开点机会，顺手发 4 解除憋点风险。';
  } else if (canForfeitPoint(view, seat) && parsed?.baseRank === '4') {
    reason = '主动发完手中的 4，本局弃点，之后不能再开点或烧牌。';
  } else if (exposedAlly) {
    reason = '队友只剩最后一张 3。先接过这一手，即使后手敌家再压，也闷不到他。';
  } else if (sub.kind === 'LEAD' && view.luanChanActive && parsed?.twoCount && !parsed.isPureTwo &&
      view.seats.every(p => p.team === me.team || capacity(state, p.seat) < cards.length)) {
    reason = '贴 2 凑成 ' + cards.length + ' 张，敌家都凑不够这个张数，牌权能留在联邦。';
  } else if (sub.kind === 'LEAD' && view.luanChanActive && cards.every(c => c.weight >= 5 && c.weight <= 10) &&
      view.seats.some(p => p.team === me.team && p.seat !== seat && capacity(state, p.seat) === cards.length)) {
    reason = '领出低牌，张数恰好匹配队友当前能打的余牌数，给他一次顺势接牌的机会。';
  } else if (view.luanChanActive && prior && prior.team !== me.team && prior.finishRank == null &&
      prior.handCount <= 4 && cards.some(c => c.weight >= 15)) {
    reason = '敌家只剩 ' + prior.handCount + ' 张。现在用大牌截住他，争取先把领牌权拿回来。';
  } else if (isIronPlay && cards.length === view.myHand.length - 1 && view.myHand.some(c => c.rank === '3' && !idSet.has(c.id))) {
    reason = '这手铁牌无人能压，手里只留一张 3，准备走科。';
  } else if (isIronPlay) {
    reason = '按当前规则和公开牌面判断，这一手无人能压。';
  } else if (canOpenPoint(view, seat) && parsed && isPureGouji(parsed)) {
    reason = view.myHand.some(c => c.rank === '4')
      ? '用纯够级争牌权，赢下本轮后发完所有 4 开点。'
      : '手中没有 4，用纯够级赢下本轮即可直接开点。';
  } else if (view.turnSubState.kind === 'GOUJI_OPPONENT') {
    reason = '压住对头的牌，争取下一轮领牌权。';
  } else if (view.turnSubState.kind === 'LEAD') {
    reason = '顺牌梳理手牌结构，优先出掉难脱手的牌型。';
  } else {
    reason = '顺势接管牌权，同时尽量保留高张与王牌弹性。';
  }

  return { action, label, reason, isIronPlay, cardIds: [...action.cardIds] };
}
