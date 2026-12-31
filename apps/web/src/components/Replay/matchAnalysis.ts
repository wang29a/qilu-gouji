import { trickCardLabel } from '@gouji/table/tableLabels';
import {
  applyAction, chooseBotAction, isLegalViewerPlay, projectStateForSeat, replayDecisions,
  type GameState,
} from '@gouji/engine';
import { teamNet, type Card, type GameAction, type ReplayStep, type ReplayView, type SeatIndex } from '@gouji/shared';
import { suggestedPlays } from '@gouji/table/decision';
import { analyzeMasterDecision } from './advisor.js';
import { highlight } from './review.js';

export function matchesDecision(step: ReplayStep, action: GameAction, hand: Card[]) {
  if (action.type !== step.kind) return false;
  if (action.type !== 'PLAY_CARDS') return true;
  const selected = hand.filter(c => action.cardIds.includes(c.id));
  const ranks = (cards: Card[]) => cards.map(c => c.rank).sort().join('/');
  return selected.length === action.cardIds.length && ranks(step.cards) === ranks(selected);
}

function simulate(start: GameState, first: GameAction, names: string[]) {
  const viewer = start.turnSubState.actor;
  let s = start;
  const leads: SeatIndex[] = [];
  const sequence: { seat: SeatIndex; text: string; lead: boolean; note: string }[] = [];
  for (let i = 0; i < 2000 && s.phase === 'PLAYING'; i++) {
    const { actor, kind } = s.turnSubState;
    const a = i === 0 ? first : chooseBotAction(s, actor, 'expert');
    if (i && kind === 'LEAD') leads.push(actor);
    const { state, events } = applyAction(s, actor, a);
    const note = events.map(e => highlight(e, names)).filter(Boolean).join(' · ');
    if (a.type !== 'PASS' || note || !i) {
      const text = a.type === 'PLAY_CARDS'
        ? (a.asBurn ? '烧 ' : '') + trickCardLabel(s.seats[actor].hand.filter(c => a.cardIds.includes(c.id)))
        : a.type === 'YIELD_TO_TEAM' ? '让牌' : '过';
      sequence.push({ seat: actor, lead: kind === 'LEAD', text, note });
    }
    s = state;
  }
  if (!s.settlement) throw Error('推演未完成');
  const ours = s.settlement.rankings.filter(r => r.team === viewer % 2);
  return {
    win: s.settlement.winningTeam === viewer % 2,
    ranks: ours.map(r => ({ seat: r.seat, rank: r.finishRank, trapped: r.wasMened })),
    rankSum: ours.reduce((n,r) => n + r.finishRank, 0),
    net: teamNet(s.settlement, viewer),
    leads, sequence,
  };
}
export type Line = ReturnType<typeof simulate>;

// Select the alternative before either simulation. Full hands are used for
// resolving the two continuations, never for choosing a favourable example.
function compare(state: GameState, step: ReplayStep, index: number, actual: GameAction, names: string[]) {
  const viewer = step.seat;
  const view = projectStateForSeat(state, viewer);
  const advice = analyzeMasterDecision(state, viewer);
  if (!advice) return;
  const same = matchesDecision(step, advice.action, view.myHand);
  let alternative: GameAction | undefined;
  if (!same) alternative = advice.action;
  else if (view.allowedActions.includes('PASS') && step.kind !== 'PASS') alternative = { type: 'PASS' };
  else {
    for (const cards of suggestedPlays(view)) {
      const play = { type: 'PLAY_CARDS' as const, cardIds: cards.map(c => c.id), asBurn: view.turnSubState.kind === 'BURN_WINDOW' };
      if (!matchesDecision(step, play, view.myHand) && isLegalViewerPlay(view, cards)) {
        alternative = play;
        break;
      }
    }
    if (!alternative && view.allowedActions.includes('YIELD_TO_TEAM')) alternative = { type: 'YIELD_TO_TEAM' };
  }
  if (!alternative) return;

  const a = simulate(state, actual, names);
  const b = simulate(state, alternative, names);
  let change = 0;
  while (a.leads[change] != null && a.leads[change] === b.leads[change]) change++;
  const differentLead = a.leads[change] !== b.leads[change];
  const trapChanged = a.ranks.some(p => p.trapped !== b.ranks.find(q => q.seat === p.seat)?.trapped);
  const topic = a.win !== b.win ? '胜负变化' : trapChanged ? '闷牌变化' :
    a.rankSum !== b.rankSum ? '名次和变化' : a.net !== b.net ? '净贡变化' : differentLead ? '牌权变化' : '走法对照';
  const last = view.currentTrick.lastPlay;
  const context = last ? names[last.seat] + '出 ' + trickCardLabel(last.cards) +
    (view.seats[last.seat].finishRank ? '，已走科' : '，余 ' + view.seats[last.seat].handCount + ' 张') : '轮到我领牌';
  return {
    index, topic, context, same, reason: advice.reason,
    a, b, change: differentLead ? change : null,
    // Win flips first, then alliance effects. A difference is not an error.
    priority: [a.win !== b.win, trapChanged, a.rankSum !== b.rankSum, a.net !== b.net, differentLead, !same]
      .reduce((n,flag) => 2*n + Number(flag), 0),
  };
}

export function analyzeMatch(game: ReplayView, progress?: (n: number) => void) {
  const names = game.players.map((p,i) => i === game.viewer ? '我' : p.nickname);
  const items = [];
  let manual = 0;
  for (const { index, state, action } of replayDecisions(game)) {
    const step = game.steps[index];
    if (step.auto || step.forcedPass) continue;
    manual++;
    const item = compare(state, step, index, action, names);
    if (item) items.push(item);
    progress?.(manual);
  }
  items.sort((a,b) => b.priority - a.priority || a.index - b.index);
  return { manual, items };
}
export type MatchAnalysis = ReturnType<typeof analyzeMatch>;
export type AnalysisMessage = { progress: number } | { report: MatchAnalysis } | { error: string };
