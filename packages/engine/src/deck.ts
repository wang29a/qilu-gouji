import {
  ALL_RANKS_ASC,
  RANK_WEIGHT,
  SUITS,
  sortCardsDesc,
  type Card,
  deckSpec,
  type RuleConfig,
  type DeckMode,
  type Rank,
} from '@gouji/shared';

/** Deterministic Mulberry32 PRNG */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function createFullFourDecks(): Card[] {
  return createDecks(4);
}

function createDecks(count: 4 | 6): Card[] {
  const cards: Card[] = [];
  let id = 0;
  const standardRanks: Rank[] = ALL_RANKS_ASC.filter((r) => r !== 'SJ' && r !== 'BJ');

  for (let deck = 0; deck < count; deck++) {
    const d = deck as Card['deck'];
    for (const rank of standardRanks) {
      for (const suit of SUITS) {
        cards.push({
          id: id++,
          deck: d,
          rank,
          suit,
          weight: RANK_WEIGHT[rank],
        });
      }
    }
    cards.push({
      id: id++,
      deck: d,
      rank: 'SJ',
      suit: null,
      weight: RANK_WEIGHT.SJ,
    });
    cards.push({
      id: id++,
      deck: d,
      rank: 'BJ',
      suit: null,
      weight: RANK_WEIGHT.BJ,
    });
  }
  return cards;
}

export function createDeckForMode(mode: DeckMode | RuleConfig): Card[] {
  const rules = typeof mode === 'string'
    ? { deckMode: mode, deckCount: 4 as const, bieSan: { sixThrees: mode === 'single4' } }
    : mode;
  const { threes, fours, trimRank, trimCount } = deckSpec(rules);
  return createDecks(rules.deckCount).filter(card => {
    const index = card.deck * 4 + SUITS.indexOf(card.suit!);
    if (card.rank === '3') return index < threes;
    if (card.rank === '4') return index < fours;
    if (card.rank === trimRank) return index >= trimCount;
    return true;
  });
}

export function shuffleCards(cards: readonly Card[], seed: number): Card[] {
  const arr = [...cards];
  const rand = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function dealSixHands(
  deckMode: DeckMode | RuleConfig,
  seed: number,
  forceSingleThree = false
): [Card[], Card[], Card[], Card[], Card[], Card[]] {
  const deck = shuffleCards(createDeckForMode(deckMode), seed);
  const hands: [Card[], Card[], Card[], Card[], Card[], Card[]] = [[], [], [], [], [], []];
  const singleFour = (typeof deckMode === 'string' ? deckMode : deckMode.deckMode) === 'single4';
  const singleThree = typeof deckMode === 'string' ? singleFour
    : deckMode.bieSan.sixThrees && (forceSingleThree || !deckMode.bieSan.enabled);
  let four = 0, three = 0, ordinary = 0;
  for (const card of deck) {
    if (singleFour && card.rank === '4') hands[four++]!.push(card);
    else if (singleThree && card.rank === '3') hands[three++]!.push(card);
    else hands[ordinary++ % 6]!.push(card);
  }
  return [
    sortCardsDesc(hands[0]),
    sortCardsDesc(hands[1]),
    sortCardsDesc(hands[2]),
    sortCardsDesc(hands[3]),
    sortCardsDesc(hands[4]),
    sortCardsDesc(hands[5]),
  ];
}
