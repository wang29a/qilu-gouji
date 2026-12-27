import type { Card, PlayerTableView, Rank, SeatIndex } from '@gouji/shared';
import { createDeckForMode } from './deck.js';
import { canForfeitPoint, canYieldToTeam } from './gouji.js';
import {
  canBeat,
  findBeatingPlays,
  parsePlay,
  passesPostPlayChecks,
  validateBieSanPlay,
  type ParsedPlay,
} from './pattern.js';
import { capacity, opponentOf, reachesLuanChan, type GameState } from './state.js';

export interface RankLedgerEntry {
  rank: Rank;
  total: number;
  mine: number;
  played: number;
  outside: number;
}

export interface RankLedgerGroup {
  id: 'power' | 'gouji' | 'low';
  label: string;
  entries: RankLedgerEntry[];
}

export interface TableSituationSummary {
  myTeamActive: number;
  enemyTeamActive: number;
  unopenedSeats: SeatIndex[];
  luanChanActive: boolean;
  luanChanRemaining: number | null;
  outsideJokers: number;
  outsideTwos: number;
}

export const LEDGER_RANK_GROUPS: ReadonlyArray<{
  id: RankLedgerGroup['id'];
  label: string;
  ranks: readonly Rank[];
}> = [
  { id: 'power', label: '镇场大牌', ranks: ['BJ', 'SJ', '2'] },
  { id: 'gouji', label: '够级主牌', ranks: ['A', 'K', 'Q', 'J', '10'] },
  { id: 'low', label: '点憋散牌', ranks: ['9', '8', '7', '6', '5', '4', '3'] },
];

/**
 * Computes strictly public remaining-card counts outside the viewer's hand:
 * outside = max(0, deckTotal(rank) - mine(rank) - playedFaceUp(rank)).
 */
export function computeRemainingRanks(view: PlayerTableView): {
  byRank: Record<Rank, RankLedgerEntry>;
  groups: RankLedgerGroup[];
  outsideJokers: number;
  outsideTwos: number;
} {
  const totals: Partial<Record<Rank, number>> = {};
  for (const card of createDeckForMode(view.rules)) {
    totals[card.rank] = (totals[card.rank] ?? 0) + 1;
  }
  const mineCounts: Partial<Record<Rank, number>> = {};
  for (const card of view.myHand) {
    mineCounts[card.rank] = (mineCounts[card.rank] ?? 0) + 1;
  }
  const played = view.playedRanks ?? {};

  const byRank = {} as Record<Rank, RankLedgerEntry>;
  const groups: RankLedgerGroup[] = LEDGER_RANK_GROUPS.map((group) => {
    const entries: RankLedgerEntry[] = group.ranks.map((rank) => {
      const total = totals[rank] ?? 0;
      const mine = mineCounts[rank] ?? 0;
      const faceUp = played[rank] ?? 0;
      const outside = Math.max(0, total - mine - faceUp);
      const entry: RankLedgerEntry = { rank, total, mine, played: faceUp, outside };
      byRank[rank] = entry;
      return entry;
    });
    return { id: group.id, label: group.label, entries };
  });

  const outsideJokers = (byRank.BJ?.outside ?? 0) + (byRank.SJ?.outside ?? 0);
  const outsideTwos = byRank['2']?.outside ?? 0;
  return { byRank, groups, outsideJokers, outsideTwos };
}

/**
 * Strict viewer-side legality check mirroring applyPlayCards in phases/playing.ts.
 * Ensures illegal/incomplete selections (e.g. wrong count, locked 4, not your turn,
 * missing joker, breaking bie-san, or unable to beat lastPlay) are rejected.
 */
export function isLegalViewerPlay(view: PlayerTableView, selectedCards: Card[]): boolean {
  if (view.phase !== 'PLAYING' || !selectedCards.length) return false;
  const sub = view.turnSubState;
  if (sub.actor !== view.viewerSeat) return false;
  const canPlay = view.allowedActions.includes('PLAY_CARDS');
  const canBurn = view.allowedActions.includes('BURN_PLAY');
  if (!canPlay && !canBurn) return false;

  const handIds = new Set(view.myHand.map((c) => c.id));
  const seen = new Set<number>();
  for (const c of selectedCards) {
    if (!handIds.has(c.id) || seen.has(c.id)) return false;
    seen.add(c.id);
  }

  const { rules } = view;
  const me = view.seats[view.viewerSeat]!;
  const play = parsePlay(selectedCards, rules);
  if (!play) return false;

  const openingWithFour = sub.kind === 'LEAD' && sub.mustPlayFour;
  const usesFour = selectedCards.some((c) => c.rank === '4');
  const forfeiting = usesFour && canForfeitPoint(view, view.viewerSeat);
  if (openingWithFour || forfeiting) {
    const fourCount = view.myHand.filter((c) => c.rank === '4').length;
    if (selectedCards.some((c) => c.rank !== '4') || selectedCards.length !== fourCount) {
      return false;
    }
  } else if (usesFour && view.fourLocked) {
    return false;
  }

  if (!validateBieSanPlay(view.myHand, selectedCards, rules, me.exemptBieSan)) {
    return false;
  }

  if (sub.kind === 'LEAD') {
    if (sub.mustHangJoker && !play.hasJoker) {
      const isPureThreeFinish = selectedCards.length === view.myHand.length && play.isPureThree;
      if (!isPureThreeFinish) return false;
    }
    return true;
  }

  const last = view.currentTrick.lastPlay;
  if (!last) return false;
  const prev = parsePlay(last.cards, rules);
  if (!prev || !canBeat(prev, play, rules)) return false;

  if (sub.kind === 'BURN_WINDOW') {
    if (!canBurn || !rules.shaoPai.enabled) return false;
    if (rules.kaiDian.enabled && !me.openedPoint) return false;
    if (view.seats[last.seat]?.burningActive && !rules.shaoPai.allowCounterBurn) return false;
    if (
      !passesPostPlayChecks(view.myHand, selectedCards, rules, {
        fourLocked: view.fourLocked,
        exemptBieSan: me.exemptBieSan,
        mustHangJoker: false,
        reserveOneJokerForNextHand: rules.shaoPai.mustHangJokerEveryHand,
      })
    ) {
      return false;
    }
  }
  return true;
}

/**
 * A player-facing guarantee must include legal replies from allies, even if a
 * bot would usually pass. Never inspect other hands or the private burn queue.
 */
export function isGuaranteedTopPlay(view: PlayerTableView, selectedCards: Card[]): boolean {
  if (!isLegalViewerPlay(view, selectedCards)) return false;
  const play = parsePlay(selectedCards, view.rules);
  if (!play) return false;

  const { rules } = view;
  const me = view.seats[view.viewerSeat];
  const opposite = opponentOf(view.viewerSeat);
  const last = view.currentTrick.lastPlay;
  const target = last ? view.seats[last.seat] : undefined;

  // The engine updates finish ranks and starts 乱缠 before routing the reply.
  // When a trap or a failed burn could remove another seat, keep the wider bound.
  const entersScramble = reachesLuanChan(view, selectedCards.length === view.myHand.length);
  const restricted =
    play.isGouji &&
    !view.luanChanActive && !entersScramble &&
    view.seats[opposite].finishRank === null &&
    !target?.burningActive &&
    target?.handCount !== 1;

  const threat = view.seats.some((p) => {
    if (p.seat === view.viewerSeat || p.finishRank !== null) return false;
    const reserve = Number(rules.bieSan.enabled && !p.exemptBieSan);
    if (p.handCount - reserve < selectedCards.length) return false;
    if (!restricted || p.seat === opposite) return true;
    return rules.shaoPai.enabled &&
      (p.team !== me.team || rules.shaoPai.canBurnTeammate) &&
      (!rules.kaiDian.enabled || p.openedPoint);
  });
  if (!threat) return true;

  return noUnseenReply(view, play, view.myHand);
}

// Room timing is public. Never subtract even the leader's private cards here.
// A short opponent can still yield to a partner, and a burn window is a real choice.
export function isPublicForcedPass(state: GameState): boolean {
  const sub = state.turnSubState;
  if (state.phase !== 'PLAYING' || sub.kind === 'LEAD' || sub.kind === 'BURN_WINDOW') return false;
  if (capacity(state, sub.actor) < sub.lastPlay.totalCount && !canYieldToTeam(state)) return true;
  const play = parsePlay(sub.lastPlay.cards, state.rules);
  return play !== null && noUnseenReply(state, play);
}

function noUnseenReply(
  { rules, playedRanks }: Pick<PlayerTableView, 'rules' | 'playedRanks'>,
  play: ParsedPlay,
  knownHand: readonly Card[] = [],
): boolean {
  const playedLeft = { ...playedRanks };
  const mineIds = new Set(knownHand.map((c) => c.id));
  const unseen = createDeckForMode(rules).filter(({ rank, id }) => {
    if (mineIds.has(id)) return false;
    const count = playedLeft[rank] ?? 0;
    if (!count) return true;
    playedLeft[rank] = count - 1;
    return false;
  });

  return (
    findBeatingPlays(unseen, play, rules, {
      mustHangJoker: false,
      exemptBieSan: true,
      maxResults: 1,
    }).length === 0
  );
}

export function summarizeTableSituation(view: PlayerTableView): TableSituationSummary {
  const myTeam = view.seats[view.viewerSeat].team;
  let myTeamActive = 0;
  let enemyTeamActive = 0;
  const unopenedSeats: SeatIndex[] = [];

  for (const s of view.seats) {
    if (s.finishRank === null) {
      if (s.team === myTeam) myTeamActive++;
      else enemyTeamActive++;
      if (view.rules.kaiDian.enabled && !s.openedPoint && !s.forfeitedPoint) {
        unopenedSeats.push(s.seat);
      }
    }
  }

  const activeTotal = myTeamActive + enemyTeamActive;
  const trigger = view.rules.endgame.luanChanTrigger;
  const luanChanRemaining =
    trigger > 0 && !view.luanChanActive ? Math.max(0, activeTotal - trigger) : null;
  const { outsideJokers, outsideTwos } = computeRemainingRanks(view);

  return {
    myTeamActive,
    enemyTeamActive,
    unopenedSeats,
    luanChanActive: view.luanChanActive,
    luanChanRemaining,
    outsideJokers,
    outsideTwos,
  };
}
