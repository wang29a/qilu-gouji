import { ALL_RANKS_DESC, type Card, type Rank } from '@gouji/shared';

export function groupCards(hand: Card[]) {
  const map = new Map<Rank, Card[]>();
  for (const c of hand) {
    const list = map.get(c.rank);
    if (list) list.push(c);
    else map.set(c.rank, [c]);
  }
  return ALL_RANKS_DESC.map((rank) => ({
    rank,
    cards: map.get(rank) ?? [],
  })).filter((col) => col.cards.length > 0);
}
