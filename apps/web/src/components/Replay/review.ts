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
