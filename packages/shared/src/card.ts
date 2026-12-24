export type Suit = 'S' | 'H' | 'C' | 'D';

export type Rank =
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K'
  | 'A'
  | '2'
  | 'SJ'
  | 'BJ';

export interface Card {
  /** Unique card ID in up to 6 decks: 0..323 */
  id: number;
  /** Deck index: 0..3 */
  deck: 0 | 1 | 2 | 3 | 4 | 5;
  rank: Rank;
  suit: Suit | null;
  weight: number;
}

export const RANK_WEIGHT: Record<Rank, number> = {
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  '2': 15,
  SJ: 16,
  BJ: 17,
};

export const ALL_RANKS_ASC: readonly Rank[] = [
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
  '2',
  'SJ',
  'BJ',
] as const;

export const ALL_RANKS_DESC: readonly Rank[] = [...ALL_RANKS_ASC].reverse();

export const SUITS: readonly Suit[] = ['S', 'H', 'C', 'D'] as const;

export const SUIT_SYMBOL: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  C: '♣',
  D: '♦',
};

export const RANK_DISPLAY: Record<Rank, string> = {
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '10',
  J: 'J',
  Q: 'Q',
  K: 'K',
  A: 'A',
  '2': '2',
  SJ: '小王',
  BJ: '大王',
};

export function getRankWeight(rank: Rank): number {
  return RANK_WEIGHT[rank];
}

export function isJoker(rank: Rank): boolean {
  return rank === 'SJ' || rank === 'BJ';
}

export function isBigJoker(rank: Rank): boolean {
  return rank === 'BJ';
}

export function isSmallJoker(rank: Rank): boolean {
  return rank === 'SJ';
}

export function isTwo(rank: Rank): boolean {
  return rank === '2';
}

export function isThree(rank: Rank): boolean {
  return rank === '3';
}

export function sortCardsDesc(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.id - b.id;
  });
}

export function sortCardsAsc(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (a.weight !== b.weight) return a.weight - b.weight;
    return a.id - b.id;
  });
}
