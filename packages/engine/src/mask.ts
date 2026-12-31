import type {
  AllowedActionType,
  PlayerTableView,
  PublicSeatState,
  SeatIndex,
} from '@gouji/shared';
import { canYieldToTeam, isFourLocked } from './gouji.js';
import type { GameState } from './state.js';

export function getAllowedActionsForSeat(
  state: GameState,
  seat: SeatIndex
): AllowedActionType[] {
  if (state.phase === 'TRIBUTING') {
    const needsSubmit = state.pendingTributes.some(
      (t) => t.fromSeat === seat && t.submittedCards.length < t.count
    );
    return needsSubmit ? ['SUBMIT_TRIBUTE'] : [];
  }

  if (state.phase === 'RETURNING_TRIB') {
    const needsReturn = state.pendingTributes.some(
      (t) => t.toSeat === seat && t.returnedCards.length < t.count
    );
    return needsReturn ? ['RETURN_TRIBUTE'] : [];
  }

  if (state.phase !== 'PLAYING') return [];

  const sub = state.turnSubState;
  if (sub.actor !== seat) return [];

  switch (sub.kind) {
    case 'LEAD':
      return ['PLAY_CARDS'];
    case 'NORMAL_CLOCKWISE':
    case 'GOUJI_YIELDED':
      return ['PLAY_CARDS', 'PASS'];
    case 'GOUJI_OPPONENT':
      return canYieldToTeam(state) ? ['PLAY_CARDS', 'YIELD_TO_TEAM', 'PASS'] : ['PLAY_CARDS', 'PASS'];
    case 'BURN_WINDOW':
      return ['BURN_PLAY', 'PASS'];
  }
}

export function projectStateForSeat(
  state: GameState,
  viewerSeat: SeatIndex,
  deadlineMs: number | null = null
): PlayerTableView {
  const seats: PublicSeatState[] = state.seats.map((s) => ({
    seat: s.seat,
    team: s.team,
    playerId: s.playerId,
    nickname: s.nickname,
    isBot: s.isBot,
    connected: s.connected,
    trustee: s.trustee,
    handCount: s.hand.length,
    openedPoint: s.openedPoint,
    forfeitedPoint: s.forfeitedPoint,
    burningActive: s.burningActive,
    exemptBieSan: s.exemptBieSan,
    finishRank: s.finishRank,
    lastActionLabel: s.lastActionLabel,
    lastPlayedCards: s.lastPlayedCards,
  }));

  const sub = state.turnSubState;

  const viewer = state.seats[viewerSeat];
  const spectating = state.phase === 'PLAYING' && state.soloViewerSeat === viewerSeat &&
    !viewer.isBot && viewer.finishRank !== null && viewer.hand.length === 0;
  return {
    matchId: state.matchId,
    roundNumber: state.roundNumber,
    viewerSeat,
    phase: state.phase,
    rules: state.rules,
    seats,
    fourLocked: isFourLocked(state, viewerSeat),
    myHand: [...viewer.hand],
    ...(spectating && {
      spectatorHands: state.seats.filter(s => s.isBot && s.finishRank === null)
        .map(s => ({ seat: s.seat, cards: [...s.hand] })),
    }),
    luanChanActive: state.luanChanActive,
    turnSubState: {
      kind: sub.kind,
      actor: state.phase === 'PLAYING' ? sub.actor : null,
      mustPlayFour: sub.kind === 'LEAD' && !!sub.mustPlayFour,
      mustHangJoker: sub.kind === 'LEAD' ? sub.mustHangJoker : false,
      attacker:
        sub.kind === 'GOUJI_OPPONENT' || sub.kind === 'GOUJI_YIELDED'
          ? sub.attacker
          : null,
    },
    ...(state.previousTrick && { previousTrick: state.previousTrick }),
    ...(state.settlement && state.moment && { moment: state.moment }),
    currentTrick: {
      leader: state.currentTrickLeader,
      lastPlay: state.currentTrickLastPlay,
      ...(state.uncontestedBurn && { uncontestedBurn: state.uncontestedBurn }),
      // Keep replies separate. Clients use a change to history as a play
      // signal, and a pass must never replay a flight or a voice line.
      history: state.currentTrickHistory.map(({replies: _replies,...play})=>play),
      ...(state.currentTrickHistory.some(p=>p.replies?.length) && {
        repliesByPlay: state.currentTrickHistory.map(p=>
          (p.replies??[]).map(({seat,kind})=>({seat,kind}))),
      }),
    },
    ...(state.antiTribute && { antiTribute: [...state.antiTribute] }),
    ...(state.tributeShortfall && { tributeShortfall: state.tributeShortfall }),
    pendingTributes: state.pendingTributes.map((t) => ({
      fromSeat: t.fromSeat,
      toSeat: t.toSeat,
      count: t.count,
      reason: t.reason,
      submittedCount: t.submittedCards.length,
      returnedCount: t.returnedCards.length,
    })),
    buyThreeRecords: state.buyThreeRecords,
    tributeRecords: state.tributeRecords.map((t) => {
      const revealReturn =
        state.phase === 'ROUND_END' || viewerSeat === t.fromSeat || viewerSeat === t.toSeat;
      if (revealReturn) return t;
      return {
        ...t,
        returnCards: [],
        returnCount: t.returnCards.length,
      };
    }),
    playedRanks: { ...state.playedRanks },
    allowedActions: getAllowedActionsForSeat(state, viewerSeat),
    deadlineMs,
    settlement: state.settlement,
  };
}
