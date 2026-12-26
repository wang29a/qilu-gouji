import type {
  PlayerFinishRank,
  PublicGameEvent,
  RoundSettlement,
  SeatIndex,
  TeamIndex,
  TributeRequirement,
} from '@gouji/shared';
import { isJoker } from '@gouji/shared';
import { tributeOrder } from './tribute.js';
import { getActiveSeats, opponentOf, teamOf, type GameState } from '../state.js';

/**
 * Check if the round has reached end condition:
 * - Only 1 active player left, OR
 * - Only 2 active players left and they are on the same team, OR
 * - All players on one team have finished!
 */
export function shouldEndRound(state: GameState): boolean {
  const active = getActiveSeats(state);
  if (active.length <= 1) return true;
  if (state.rules.endgame.playToFive) return false;
  const teamsAlive = new Set(active.map((s) => teamOf(s)));
  return teamsAlive.size <= 1;
}

/**
 * Finalize round: assign remaining ranks, check MenPai, compute scores & next tributes.
 */
export function finalizeRound(
  state: GameState,
  events: PublicGameEvent[]
): void {
  // Assign remaining active seats to finishOrder (sorted by handCount asc so fewer cards rank higher)
  const remaining = state.seats
    .filter((s) => s.finishRank === null)
    .sort((a, b) => a.hand.length - b.hand.length);

  const usedRanks = new Set(
    state.seats.map((s) => s.finishRank).filter((r): r is PlayerFinishRank => r !== null)
  );
  const availableRanks = ([1, 2, 3, 4, 5, 6] as PlayerFinishRank[]).filter(
    (r) => !usedRanks.has(r)
  );

  for (const s of remaining) {
    const rank = availableRanks.shift()!;
    s.finishRank = rank;
    if (!state.finishOrder.includes(s.seat)) {
      state.finishOrder.push(s.seat);
    }
    events.push({ type: 'PLAYER_FINISHED_RANK', seat: s.seat, rank });
  }

  // Sort finishOrder by finishRank 1..6
  state.finishOrder = [...state.seats]
    .sort((a, b) => (a.finishRank ?? 6) - (b.finishRank ?? 6))
    .map((s) => s.seat);

  // A trap can eliminate the last opposing seat during a burn. The round
  // ended before the burner went out, so neither success nor failure is due.
  for (const s of state.seats) {
    s.burningActive = false;
    s.burnTargetSeat = null;
  }

  // Evaluate both bottom places after sorting. A trapped player may
  // have been recorded before the winner, and fifth may have gone out.
  const head = state.finishOrder[0]!;
  const { enabled, condition } = state.rules.menPai;
  if (enabled && condition !== 'last_three') {
    for (const seat of state.finishOrder.slice(-2)) {
      const s = state.seats[seat];
      if (s.wasMenedBy !== null) continue;
      const mened = condition === 'never_played_non3' ? !s.hasPlayedNonThree
        : condition === 'holding_joker_or_2_when_caught' ? s.hand.some(c => isJoker(c.rank) || c.rank === '2')
        : state.rules.kaiDian.enabled && !s.openedPoint;
      if (!mened) continue;
      const bySeat = teamOf(head) !== s.team ? head : opponentOf(seat);
      s.wasMenedBy = bySeat;
      events.push({ type: 'MEN_EXECUTED', victim: seat, bySeat });
    }
  }

  // Determine winning team by head-ko (头科) or team rank sum
  const rankSum: Record<TeamIndex, number> = { 0: 0, 1: 0 };
  for (const s of state.seats) {
    rankSum[s.team] += s.finishRank ?? 6;
  }
  const winningTeam: TeamIndex =
    rankSum[0] !== rankSum[1] ? (rankSum[0] < rankSum[1] ? 0 : 1) : teamOf(head);

  // Build next tributes
  const nextTributes: TributeRequirement[] = [];
  const second = state.finishOrder[1]!;
  const erLuo = state.finishOrder[4]!;
  const daLuo = state.finishOrder[5]!;

  if (state.rules.tribute.enabled) {
    const [luo1, luo2] = state.rules.tribute.luoTribute;
    if (luo1 > 0 && (state.rules.endgame.playToFive || teamOf(daLuo) !== teamOf(head))) {
      nextTributes.push({ fromSeat: daLuo, toSeat: head, count: luo1, reason: 'LUO' });
    }
    if (luo2 > 0 && (state.rules.endgame.playToFive || teamOf(erLuo) !== teamOf(second))) {
      nextTributes.push({ fromSeat: erLuo, toSeat: second, count: luo2, reason: 'LUO' });
    }

    // Unopened point penalty (点贡)
    if (state.rules.kaiDian.enabled && state.rules.kaiDian.unopenedPenaltyTribute > 0) {
      for (const s of state.seats) {
        if (!s.openedPoint) {
          nextTributes.push({
            fromSeat: s.seat,
            toSeat: opponentOf(s.seat),
            count: state.rules.kaiDian.unopenedPenaltyTribute,
            reason: 'DIAN',
          });
        }
      }
    }

    // MenPai tribute (闷贡)
    if (state.rules.menPai.enabled) {
      for (const s of state.seats) {
        if (s.wasMenedBy !== null) {
          nextTributes.push({
            fromSeat: s.seat,
            toSeat: s.wasMenedBy,
            count: state.rules.menPai.menTributeCount,
            reason: 'MEN',
          });
        }
      }
    }

    // ShaoPai tribute (烧贡)
    if (state.rules.shaoPai.enabled && state.rules.tribute.shaoTribute > 0) {
      for (const s of state.seats) {
        for (const creditor of s.burnCreditors) {
          nextTributes.push({
            fromSeat: s.seat,
            toSeat: creditor,
            count: state.rules.tribute.shaoTribute,
            reason: 'SHAO',
          });
        }
      }
    }
  }

  const baseRankScore: Record<PlayerFinishRank, number> = {
    1: 3,
    2: 2,
    3: 1,
    4: -1,
    5: -2,
    6: -3,
  };

  const rankings: RoundSettlement['rankings'] = state.finishOrder.map((seat) => {
    const s = state.seats[seat];
    const rank = s.finishRank!;
    const scoreDelta =
      baseRankScore[rank] +
      (state.rules.kaiDian.enabled ? (s.openedPoint ? 1 : -1) : 0) +
      s.shaoSuccessCount * 2 -
      s.wasBurnedCount * 2 -
      (s.wasMenedBy !== null ? 2 : 0);
    return {
      seat,
      nickname: s.nickname,
      team: s.team,
      finishRank: rank,
      openedPoint: s.openedPoint,
      shaoCount: s.shaoSuccessCount,
      wasBurnedCount: s.wasBurnedCount,
      wasMened: s.wasMenedBy !== null,
      scoreDelta,
    };
  });

  state.settlement = {
    roundNumber: state.roundNumber,
    winningTeam,
    rankings,
    nextTributes: nextTributes.sort(tributeOrder),
  };
  state.phase = 'ROUND_END';
  events.push({ type: 'ROUND_ENDED', winningTeam });
}
