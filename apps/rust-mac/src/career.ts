import { ACHIEVEMENTS, roundBadges, type Achievement, type PublicGameEvent, type RoundFacts } from '@gouji/shared';
import { computeCareerTier } from '@gouji/table/career';
import type { Match } from './match.js';

export interface Career {
  count: number;
  wins: number;
  streak: number;
  best: number;
  places: number[];
  successes: number;
  traps: number;
  badges: Achievement[];
}

export function readCareer(saved?: Career): Career {
  if (saved && Array.isArray(saved.places) && saved.places.length === 6 &&
    [saved.count, saved.wins, saved.streak, saved.best, saved.successes, saved.traps, ...saved.places]
      .every(n => Number.isSafeInteger(n) && n >= 0) &&
    Array.isArray(saved.badges) && saved.badges.every(id => Object.prototype.hasOwnProperty.call(ACHIEVEMENTS, id))) return saved;
  return { count: 0, wins: 0, streak: 0, best: 0, places: [0,0,0,0,0,0], successes: 0, traps: 0, badges: [] };
}

export function tier(c: Career) {
  return computeCareerTier({ ...c, uniqueBadges: { size: c.badges.length } });
}

export function startFacts(manualMaster = false, fourJokers = false): RoundFacts {
  return { manualMaster, fourJokers, counter: false, rescue: false, pureThree: false, wind: false, traps: 0 };
}

export function observe(facts: RoundFacts, events: PublicGameEvent[]) {
  for (const e of events) {
    if (e.type === 'MEN_EXECUTED' && e.bySeat === 0) facts.traps++;
    if (e.type === 'JIE_FENG' && e.seat === 0) facts.wind = true;
    if (e.type === 'BURN_BROKEN' && e.bySeat === 0) facts.rescue = true;
    if (e.type === 'BURN_STARTED' && e.burner === 0) facts.counter = !!e.counter;
  }
}

// Only the live transition into settlement calls this. The receipt and totals
// travel in the same checkpoint, even when the game is quit on the results page.
export function recordRound(c: Career, match: Match) {
  const end = match.state.settlement;
  if (!end || match.reward) return;
  const me = end.rankings.find(p => p.seat === 0)!;
  const facts = match.facts ?? startFacts();
  const earned = roundBadges(end, 0, facts).filter(id => !c.badges.includes(id));
  const before = tier(c);
  c.badges.push(...earned);
  c.count++;
  c.places[me.finishRank - 1]++;
  c.successes += me.shaoCount;
  c.traps += facts.traps;
  c.streak = end.winningTeam === 0 ? c.streak + 1 : 0;
  if (end.winningTeam === 0) c.wins++;
  c.best = Math.max(c.best, c.streak);
  const after = tier(c);
  match.reward = { earned, gain: after.exp - before.exp, promoted: after.level > before.level };
}
