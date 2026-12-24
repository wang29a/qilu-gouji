import {
  RANK_WEIGHT,
  isJoker,
  sortCardsDesc,
  type Card,
  type Rank,
  type RuleConfig,
} from '@gouji/shared';

export interface ParsedPlay {
  cards: Card[];
  totalCount: number;
  /** Base rank of normal cards (3..A), or '2' for pure 2s, or 'SJ'/'BJ' for pure jokers */
  baseRank: Rank | null;
  baseWeight: number;
  baseCount: number;
  twoCount: number;
  smallJokerCount: number;
  bigJokerCount: number;
  isPureThree: boolean;
  isPureTwo: boolean;
  isPureJoker: boolean;
  hasJoker: boolean;
  isGouji: boolean;
  goujiReason: 'jokers' | 'withJoker' | 'twos' | 'withTwo' | 'rank' | null;
}

const GOUJI_RANK_KEYS = ['10', 'J', 'Q', 'K', 'A'] as const;
type GoujiRankKey = (typeof GOUJI_RANK_KEYS)[number];

function isGoujiRankKey(rank: Rank): rank is GoujiRankKey {
  return (GOUJI_RANK_KEYS as readonly string[]).includes(rank);
}

/**
 * Parse a set of cards into a normalized Gouji play according to RuleConfig.
 * Returns null if the combination is structurally illegal.
 */
export function parsePlay(cards: readonly Card[], rules: RuleConfig): ParsedPlay | null {
  if (cards.length === 0) return null;

  // Check duplicate card IDs
  const idSet = new Set<number>();
  for (const c of cards) {
    if (idSet.has(c.id)) return null;
    idSet.add(c.id);
  }

  let smallJokerCount = 0;
  let bigJokerCount = 0;
  let twoCount = 0;
  const normalRanks = new Set<Rank>();
  let normalCount = 0;

  for (const c of cards) {
    if (c.rank === 'SJ') {
      smallJokerCount++;
    } else if (c.rank === 'BJ') {
      bigJokerCount++;
    } else if (c.rank === '2') {
      twoCount++;
    } else {
      normalRanks.add(c.rank);
      normalCount++;
    }
  }

  // Cannot mix different normal ranks (3..A)
  if (normalRanks.size > 1) return null;

  // Mixed jokers check
  if (!rules.wildcard.allowMixedJokers && smallJokerCount > 0 && bigJokerCount > 0) {
    return null;
  }

  const hasJoker = smallJokerCount > 0 || bigJokerCount > 0;
  const totalCount = cards.length;

  // Case 1: Only jokers
  if (normalCount === 0 && twoCount === 0) {
    const baseRank: Rank = bigJokerCount > 0 ? 'BJ' : 'SJ';
    const baseWeight = RANK_WEIGHT[baseRank];
    return {
      cards: sortCardsDesc(cards),
      totalCount,
      baseRank,
      baseWeight,
      baseCount: totalCount,
      twoCount: 0,
      smallJokerCount,
      bigJokerCount,
      isPureThree: false,
      isPureTwo: false,
      isPureJoker: true,
      hasJoker: true,
      isGouji: true,
      goujiReason: 'jokers',
    };
  }

  // Case 2: Pure 2s or 2s + jokers
  if (normalCount === 0 && twoCount > 0) {
    const isPureTwo = !hasJoker;
    const goujiReason = hasJoker && rules.goujiThreshold.withJokerIsGouji
      ? 'withJoker'
      : totalCount >= rules.goujiThreshold.pureTwosMinCount ? 'twos' : null;
    return {
      cards: sortCardsDesc(cards),
      totalCount,
      baseRank: '2',
      baseWeight: RANK_WEIGHT['2'],
      baseCount: twoCount,
      twoCount,
      smallJokerCount,
      bigJokerCount,
      isPureThree: false,
      isPureTwo,
      isPureJoker: false,
      hasJoker,
      isGouji: goujiReason !== null,
      goujiReason,
    };
  }

  // Case 3: Normal cards (3..A), optionally with 2s and/or jokers
  const baseRank = [...normalRanks][0]!;

  // If 2s are included alongside normal cards, twoAsWildcard must be enabled
  if (twoCount > 0 && !rules.wildcard.twoAsWildcard) {
    return null;
  }

  // Pure 3s cannot hang 2 or joker in bieSan? Actually 3s can be played normally if not bieSan or on last hand,
  // but hanging jokers/2s on 3 is only relevant if someone actually does it; in Gouji 3s are normal rank 3.
  const isPureThree = baseRank === '3' && twoCount === 0 && !hasJoker;
  const effectiveBaseCount = normalCount + twoCount;
  const baseWeight = RANK_WEIGHT[baseRank];

  let goujiReason: ParsedPlay['goujiReason'] = null;
  if (hasJoker && rules.goujiThreshold.withJokerIsGouji) {
    goujiReason = 'withJoker';
  } else if (twoCount > 0 && rules.goujiThreshold.withTwoIsGouji) {
    goujiReason = 'withTwo';
  } else if (isGoujiRankKey(baseRank)) {
    const threshold = rules.goujiThreshold.rankMinCount[baseRank];
    if (effectiveBaseCount >= threshold) {
      goujiReason = 'rank';
    }
  }

  return {
    cards: sortCardsDesc(cards),
    totalCount,
    baseRank,
    baseWeight,
    baseCount: normalCount,
    twoCount,
    smallJokerCount,
    bigJokerCount,
    isPureThree,
    isPureTwo: false,
    isPureJoker: false,
    hasJoker,
    isGouji: goujiReason !== null,
    goujiReason,
  };
}

export function canBeat(prev: ParsedPlay, next: ParsedPlay, rules: RuleConfig): boolean {
  if (next.totalCount !== prev.totalCount) return false;
  // parsePlay enforces a single natural rank, with any wildcard 2s taking
  // that rank. A better joker never compensates for a lower or equal base.
  if (!next.isPureJoker && next.baseWeight <= prev.baseWeight) return false;
  if (!prev.hasJoker) return true;
  if (prev.bigJokerCount === 0) return next.bigJokerCount > 0;

  // A big joker caps the trick unless this room allows exactly two over one.
  return rules.wildcard.doubleBeatsSingleBigJoker === true &&
    prev.bigJokerCount === 1 && next.bigJokerCount === 2;
}

/**
 * Check BieSan (憋三) legality when playing `selectedCards` from `hand`.
 * - If bieSan is disabled or player is exemptBieSan, always valid.
 * - Otherwise:
 *   1. If player plays all remaining cards, they must be pure 3s (or if player has no 3s—impossible unless exempt).
 *   2. If player does NOT play all remaining cards:
 *      - `selectedCards` must NOT contain any '3'.
 *      - Remaining hand after play must STILL contain at least one '3'.
 */
export function validateBieSanPlay(
  hand: readonly Card[],
  selectedCards: readonly Card[],
  rules: RuleConfig,
  exemptBieSan: boolean
): boolean {
  if (!rules.bieSan.enabled || exemptBieSan) return true;

  const selectedIds = new Set(selectedCards.map((c) => c.id));
  const remaining = hand.filter((c) => !selectedIds.has(c.id));

  if (remaining.length === 0) {
    // Finishing hand: must be pure 3s
    return selectedCards.every((c) => c.rank === '3');
  }

  // Non-finishing hand: cannot play any 3, and must keep at least one 3
  if (selectedCards.some((c) => c.rank === '3')) {
    return false;
  }
  return remaining.some((c) => c.rank === '3');
}

export interface SearchPlayOptions {
  exemptBieSan: boolean;
  mustHangJoker: boolean;
  fourLocked?: boolean;
  /** If true, remaining hand (if non-empty and not pure 3s) must still contain >= 1 joker */
  reserveOneJokerForNextHand?: boolean;
  maxResults?: number;
}

/**
 * Group cards in hand by rank.
 */
export function groupHandByRank(hand: readonly Card[]): Map<Rank, Card[]> {
  const map = new Map<Rank, Card[]>();
  for (const c of hand) {
    const arr = map.get(c.rank);
    if (arr) arr.push(c);
    else map.set(c.rank, [c]);
  }
  return map;
}

export function passesPostPlayChecks(
  hand: readonly Card[],
  candidate: readonly Card[],
  rules: RuleConfig,
  opts: SearchPlayOptions
): boolean {
  if (opts.fourLocked && candidate.some(c => c.rank === '4')) return false;
  if (!validateBieSanPlay(hand, candidate, rules, opts.exemptBieSan)) {
    return false;
  }
  if (opts.mustHangJoker && !candidate.some((c) => isJoker(c.rank))) {
    // Exception: if candidate is pure 3s finishing the hand, no joker needed
    const isFinishingPureThree =
      candidate.length === hand.length && candidate.every((c) => c.rank === '3');
    if (!isFinishingPureThree) return false;
  }
  if (opts.reserveOneJokerForNextHand) {
    const ids = new Set(candidate.map((c) => c.id));
    const remaining = hand.filter((c) => !ids.has(c.id));
    if (remaining.length > 0) {
      const onlyThreesLeft =
        rules.bieSan.enabled && !opts.exemptBieSan && remaining.every((c) => c.rank === '3');
      if (!onlyThreesLeft && !remaining.some((c) => isJoker(c.rank))) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Find legal plays in `hand` that beat `prevPlay`.
 * Returns card arrays sorted roughly from weakest/cheapest to strongest.
 */
export function findBeatingPlays(
  hand: readonly Card[],
  prevPlay: ParsedPlay,
  rules: RuleConfig,
  opts: SearchPlayOptions
): Card[][] {
  const results: Card[][] = [];
  const maxResults = opts.maxResults ?? 20;
  const needCount = prevPlay.totalCount;
  if (hand.length < needCount) return results;

  const groups = groupHandByRank(hand);
  const sjs = groups.get('SJ') ?? [];
  const bjs = groups.get('BJ') ?? [];
  const twos = groups.get('2') ?? [];


  const tryAdd = (cards: Card[]) => {
    if (cards.length !== needCount) return;
    if (!passesPostPlayChecks(hand, cards, rules, opts)) return;
    const parsed = parsePlay(cards, rules);
    if (!parsed) return;
    if (canBeat(prevPlay, parsed, rules)) {
      results.push(cards);
    }
  };

  // Candidate base ranks in ascending weight order
  const rankOrder: Rank[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

  // 1. Pure rank plays (no joker, no 2-wildcard)
  if (!prevPlay.hasJoker && !opts.mustHangJoker) {
    for (const r of rankOrder) {
      const pool = groups.get(r) ?? [];
      if (pool.length >= needCount) {
        tryAdd(pool.slice(0, needCount));
        if (results.length >= maxResults) return results;
      }
    }
  }

  // 2. Plays with 2 as wildcard (no joker)
  if (rules.wildcard.twoAsWildcard && !prevPlay.hasJoker && !opts.mustHangJoker && twos.length > 0) {
    for (const r of rankOrder) {
      if (r === '2') continue;
      const pool = groups.get(r) ?? [];
      if (pool.length === 0) continue;
      if (pool.length + twos.length >= needCount && pool.length < needCount) {
        const takeTwo = needCount - pool.length;
        tryAdd([...pool, ...twos.slice(0, takeTwo)]);
        if (results.length >= maxResults) return results;
      }
    }
  }

  // 3. Plays with joker(s) attached
  const jokerPools: Card[][] = [];
  // Generate small combinations of jokers up to min(needCount, sjs+bjs)
  const maxJ = Math.min(needCount, sjs.length + bjs.length);
  for (let jTotal = 1; jTotal <= maxJ; jTotal++) {
    for (let bjCount = 0; bjCount <= Math.min(jTotal, bjs.length); bjCount++) {
      const sjCount = jTotal - bjCount;
      if (sjCount > sjs.length) continue;
      if (!rules.wildcard.allowMixedJokers && bjCount > 0 && sjCount > 0) continue;
      jokerPools.push([...bjs.slice(0, bjCount), ...sjs.slice(0, sjCount)]);
    }
  }

  // Sort jokerPools by cost (total jokers asc, big jokers asc)
  jokerPools.sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    const bjA = a.filter((c) => c.rank === 'BJ').length;
    const bjB = b.filter((c) => c.rank === 'BJ').length;
    return bjA - bjB;
  });

  for (const jCards of jokerPools) {
    const remNeed = needCount - jCards.length;
    if (remNeed === 0) {
      tryAdd(jCards);
      if (results.length >= maxResults) return results;
      continue;
    }

    for (const r of rankOrder) {
      const pool = groups.get(r) ?? [];
      if (pool.length >= remNeed) {
        tryAdd([...pool.slice(0, remNeed), ...jCards]);
        if (results.length >= maxResults) return results;
      } else if (
        rules.wildcard.twoAsWildcard &&
        r !== '2' &&
        pool.length > 0 &&
        pool.length + twos.length >= remNeed
      ) {
        const takeTwo = remNeed - pool.length;
        tryAdd([...pool, ...twos.slice(0, takeTwo), ...jCards]);
        if (results.length >= maxResults) return results;
      }
    }
  }

  return results;
}

/**
 * Find valid leading plays from `hand` (used by AI and UI hint).
 */
export function findLeadPlays(
  hand: readonly Card[],
  rules: RuleConfig,
  opts: SearchPlayOptions
): Card[][] {
  const results: Card[][] = [];
  const groups = groupHandByRank(hand);
  const sjs = groups.get('SJ') ?? [];
  const bjs = groups.get('BJ') ?? [];

  const rankOrder: Rank[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

  const tryAdd = (cards: Card[]) => {
    if (!passesPostPlayChecks(hand, cards, rules, opts)) return;
    if (parsePlay(cards, rules)) {
      results.push(cards);
    }
  };

  if (!opts.mustHangJoker) {
    for (const r of rankOrder) {
      const pool = groups.get(r) ?? [];
      if (pool.length > 0) {
        // Full group of same rank
        tryAdd(pool);
      }
    }
    if (sjs.length > 0) tryAdd(sjs);
    if (bjs.length > 0) tryAdd(bjs);
  } else {
    // Must hang joker
    const minJoker = sjs.length > 0 ? sjs[0]! : bjs[0];
    if (minJoker) {
      for (const r of rankOrder) {
        const pool = groups.get(r) ?? [];
        if (pool.length > 0) {
          tryAdd([...pool, minJoker]);
        }
      }
      tryAdd([minJoker]);
    }
    // Also allow pure 3 finishing if applicable
    const threes = groups.get('3') ?? [];
    if (threes.length > 0 && threes.length === hand.length) {
      tryAdd(threes);
    }
  }

  return results;
}
