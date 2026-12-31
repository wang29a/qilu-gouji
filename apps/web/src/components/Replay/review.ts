import { isPlayTrap, momentIndex } from '@gouji/table/roundMoment';
import { trickCardLabel } from '@gouji/table/tableLabels';
import { projectStateForSeat, restoreDecision } from '@gouji/engine';
import { RANK_DISPLAY, RANK_LABELS, SERIES_NAMES, type Card, type PlayerTableView, type PublicGameEvent, type ReplayStep, type ReplayView, type RoundMoment } from '@gouji/shared';

export function describeCards(cards: Card[]) {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const label = RANK_DISPLAY[card.rank];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label,n]) => label + (n > 1 ? '×' + n : '')).join(' ');
}

export function relation(seat: number, viewer: number) {
  return ['我','敌方','联邦','对头','联邦','敌方'][(seat + 6 - viewer) % 6];
}

export function highlight(event: PublicGameEvent, names: string[]) {
  switch (event.type) {
    case 'MEN_EXECUTED': return names[event.bySeat] + ' 闷住 ' + names[event.victim];
    case 'POINT_FORFEITED': return names[event.seat] + ' 发 4 弃点';
    case 'POINT_OPENED': return names[event.seat] + ' 开点';
    case 'BURN_BROKEN': return names[event.bySeat] + ' 解烧';
    case 'BURN_STARTED': return names[event.burner] + (event.counter ? ' 反烧 ' : ' 抢烧 ') + names[event.target];
    case 'BURN_SUCCEEDED': return names[event.burner] + ' 烧成';
    case 'BURN_FAILED': return names[event.burner] + ' 烧漏';
    case 'JIE_FENG': return names[event.seat] + ' 接风';
    case 'LUAN_CHAN_STARTED': return '进入乱缠';
    case 'PLAYER_FINISHED_RANK': return names[event.seat] + ' · ' + RANK_LABELS[event.rank];
    case 'ROUND_ENDED': return (event.winningTeam ? '乙' : '甲') + '联邦胜';
    case 'GOUJI_TRIGGERED': return '对头交锋';
    default: return '';
  }
}

export function describeStep(step: ReplayStep) {
  if (step.kind === 'YIELD_TO_TEAM') return '让牌';
  if (step.kind === 'PASS') return step.forcedPass ? '自动过牌' : '过';
  return trickCardLabel(step.cards);
}

export function frame(game: ReplayView, index: number) {
  const used = new Set<number>();
  const ranks = new Map<number, string>();
  const opened = new Set<number>();
  const forfeited = new Set<number>();
  let lastPlay: ReplayStep | undefined;
  for (const step of game.steps.slice(0, index)) {
    if (step.cards.length) lastPlay = step;
    for (const card of step.cards) used.add(card.id);
    for (const event of step.events) {
      if (event.type === 'PLAYER_FINISHED_RANK') ranks.set(event.seat, RANK_LABELS[event.rank]);
      if (event.type === 'POINT_FORFEITED') forfeited.add(event.seat);
      if (event.type === 'POINT_OPENED') opened.add(event.seat);
    }
  }
  if (index === game.steps.length) {
    for (const row of game.settlement?.rankings ?? []) ranks.set(row.seat, RANK_LABELS[row.finishRank]);
  }
  return { ranks, opened, forfeited, lastPlay, hands: game.players.map(p => p.hand.filter(c => !used.has(c.id))) };
}

// Prefer a confirmed result to an attempt. Return a 1-based frame number, matching the scrubber.
export function keyMoment(game: ReplayView, shown?: RoundMoment) {
  if (game.partial || !game.settlement) return;
  const names = game.players.map((p,i) => i === game.viewer ? '我' : p.nickname);
  const index = momentIndex(game.steps, shown);
  if (shown && index !== undefined) {
    return { index: index + 1, text: names[shown.seat] + ' · ' + shown.kind + ' · ' + trickCardLabel(shown.cards) };
  }
  let best: { index: number; text: string; score: number } | undefined;
  let start: { index: number; seat: number; target: number; text: string } | undefined;
  let lastPlay = -1;
  game.steps.forEach((step,i) => {
    if (step.cards.length) lastPlay = i;
    for (const e of step.events) {
      if (e.type==='MEN_EXECUTED' && !isPlayTrap(game.rules,step.events)) continue;
      if (e.type === 'BURN_STARTED' && step.seat === e.burner && step.cards.length) {
        start = { index:i+1, seat:e.burner, target:e.target,
          text:names[e.burner] + '用' + trickCardLabel(step.cards) + (e.counter ? '反烧' : '烧') + names[e.target] };
      }
      const weight = e.type === 'BURN_SUCCEEDED' ? 7 : e.type === 'MEN_EXECUTED' ? 6 :
        e.type === 'BURN_BROKEN' || e.type === 'BURN_FAILED' ? 5 :
        e.type === 'PLAYER_FINISHED_RANK' && e.rank === 1 ? 4 : e.type === 'POINT_OPENED' ? 3 : 0;
      if (!weight) continue;
      const at = e.type==='POINT_OPENED' && game.steps[lastPlay]?.seat===e.seat ? lastPlay : i;
      const score = weight + (game.steps[at].seat === game.viewer ? 1 : 0);
      if (e.type === 'BURN_SUCCEEDED' && start?.seat === e.burner && start.target === e.target) {
        const first = game.settlement?.rankings.some(r => r.seat === e.burner && r.finishRank === 1);
        if (!best || score > best.score) best = { index:start.index, text:start.text + (first ? '，烧成夺头科' : '，最终烧成'), score };
      } else if (!best || score > best.score) {
        best = { index:at+1, text:highlight(e,names), score };
      }
      if (e.type === 'BURN_FAILED' || e.type === 'BURN_BROKEN' || e.type === 'BURN_SUCCEEDED') start = undefined;
    }
  });
  return best;
}

export interface KeyDecision {
  stepIndex: number;
  frame: number;
  text: string;
}

export function myKeyDecision(game: ReplayView, moment?: { index: number }): KeyDecision | undefined {
  if (game.partial || !game.settlement || !game.rules || !game.summary.level) return;
  const target = moment ?? keyMoment(game);
  if (!target) return;
  const momentIdx = target.index - 1;
  if (momentIdx < 0 || momentIdx >= game.steps.length) return;

  let trickStart = momentIdx;
  while (trickStart > 0 && !game.steps[trickStart]!.lead) trickStart--;
  let trickEnd = momentIdx + 1;
  while (trickEnd < game.steps.length && !game.steps[trickEnd]!.lead) trickEnd++;

  const candidates: number[] = [];
  for (let i = momentIdx; i >= trickStart; i--) {
    const step = game.steps[i]!;
    if (step.seat === game.viewer && !step.auto && !step.forcedPass) candidates.push(i);
  }
  for (let i = momentIdx + 1; i < trickEnd; i++) {
    const step = game.steps[i]!;
    if (step.seat === game.viewer && !step.auto && !step.forcedPass) candidates.push(i);
  }

  for (const stepIndex of candidates) {
    try {
      const state = restoreDecision(game, stepIndex);
      const view = projectStateForSeat(state, game.viewer);
      if (state.phase !== 'PLAYING' || state.turnSubState.actor !== game.viewer || !view.allowedActions.length) continue;
    } catch {
      continue;
    }
    const step = game.steps[stepIndex]!;
    const action = step.kind === 'PASS'
      ? '选择过牌'
      : step.kind === 'YIELD_TO_TEAM'
        ? '选择让牌'
        : `打出 ${trickCardLabel(step.cards)}`;
    const nextLead = trickEnd < game.steps.length ? game.steps[trickEnd] : undefined;
    const followUp = nextLead
      ? `下一轮由${nextLead.seat === game.viewer ? '你' : relation(nextLead.seat, game.viewer)}领牌。`
      : '随后本局结束。';
    return {
      stepIndex,
      frame: stepIndex + 1,
      text: `第 ${stepIndex + 1} 步，你${action}。${followUp}`,
    };
  }
}

export function settlementHeadline(view: PlayerTableView): { main: string; seriesLine: string | null } {
  const s = view.settlement;
  if (!s) return { main: '', seriesLine: null };
  const myTeam = view.seats[view.viewerSeat].team;
  const myRank = s.rankings.find(r => r.seat === view.viewerSeat)?.finishRank;
  const roundWon = s.winningTeam === myTeam;
  const main = `本局我方${roundWon ? '胜' : '负'}${myRank ? ` · 我是${RANK_LABELS[myRank]}` : ''}`;

  const series = view.series;
  if (series?.result != null) {
    const result = series.result === 'draw' ? '平局' : series.result === myTeam ? '我方夺冠' : '对方夺冠';
    return { main, seriesLine: SERIES_NAMES[series.mode] + result };
  }
  if (series?.mode === 'best3' || series?.mode === 'best5') {
    const need = (series.mode === 'best3' ? 2 : 3) - series.wins[myTeam];
    return { main, seriesLine: need === 1 ? '再胜一局夺冠' : `还差 ${need} 胜` };
  }
  return { main, seriesLine: series ? null : `第 ${s.roundNumber} 局` };
}
