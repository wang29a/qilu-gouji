import { RANK_DISPLAY, RANK_LABELS, type Card, type PublicGameEvent, type ReplayStep, type ReplayView } from '@gouji/shared';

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
  if (step.kind === 'PASS') return '过';
  return describeCards(step.cards);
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
export function keyMoment(game: ReplayView) {
  if (game.partial || !game.settlement) return;
  const names = game.players.map((p,i) => i === game.viewer ? '我' : p.nickname);
  let best: { index: number; text: string; score: number } | undefined;
  let start: { index: number; seat: number; target: number; text: string } | undefined;
  game.steps.forEach((step,i) => {
    for (const e of step.events) {
      if (e.type === 'BURN_STARTED' && step.seat === e.burner && step.cards.length) {
        start = { index:i+1, seat:e.burner, target:e.target,
          text:names[e.burner] + '用' + describeCards(step.cards) + (e.counter ? '反烧' : '烧') + names[e.target] };
      }
      const weight = e.type === 'BURN_SUCCEEDED' ? 7 : e.type === 'MEN_EXECUTED' ? 6 :
        e.type === 'BURN_BROKEN' || e.type === 'BURN_FAILED' ? 5 :
        e.type === 'PLAYER_FINISHED_RANK' && e.rank === 1 ? 4 : e.type === 'POINT_OPENED' ? 3 : 0;
      if (!weight) continue;
      const score = weight + (step.seat === game.viewer ? 1 : 0);
      if (e.type === 'BURN_SUCCEEDED' && start?.seat === e.burner && start.target === e.target) {
        const first = game.settlement?.rankings.some(r => r.seat === e.burner && r.finishRank === 1);
        if (!best || score > best.score) best = { index:start.index, text:start.text + (first ? '，烧成夺头科' : '，最终烧成'), score };
      } else if (!best || score > best.score) {
        best = { index:i+1, text:highlight(e,names), score };
      }
      if (e.type === 'BURN_FAILED' || e.type === 'BURN_BROKEN' || e.type === 'BURN_SUCCEEDED') start = undefined;
    }
  });
  return best;
}
