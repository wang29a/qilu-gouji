import type { Card, Rank, RuleConfig } from '@gouji/shared';
import { createDeckForMode } from './deck.js';

// Only the unshuffled deck composition is shared. A live deal still owns
// its cards and no hand, played count or sampling result is ever cached.
const decks = new Map<string, readonly Card[]>();
export function referenceDeck(rules: RuleConfig) {
  const key = [rules.deckMode, rules.deckCount, rules.bieSan.sixThrees].join('/');
  let deck = decks.get(key);
  if (!deck) {
    deck = Object.freeze(createDeckForMode(rules).map(c => Object.freeze(c)));
    decks.set(key, deck);
  }
  return deck;
}

// Preserve deck order and remove our own copies before consuming public
// counts. A public forced pass supplies no hand, even the leader's.
export function publicPool(rules: RuleConfig, playedRanks: Partial<Record<Rank, number>>, known: readonly Card[]) {
  const left = { ...playedRanks };
  const mine = known.length ? new Set(known.map(c => c.id)) : undefined;
  const result: Card[] = [];
  for (const card of referenceDeck(rules)) {
    if (mine?.has(card.id)) continue;
    const count = left[card.rank];
    if (count) left[card.rank] = count - 1;
    else result.push(card);
  }
  return result;
}
