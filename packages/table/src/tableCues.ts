import type { PlayerTableView, PlayerFinishRank } from '@gouji/shared';
import { blockedPoint } from './impact.js';
import type { InkMark } from './ink.js';

export type TableCue =
  | { kind: 'wind' | 'duel' | 'tribute' | 'return'; from: number; to: number }
  | { kind: 'point' | 'yield' | 'lead' | 'trapped' | 'counter'; seat: number }
  | { kind: 'cover'; seat: number; ally: number }
  | { kind: 'parry'; count: number }
  | { kind: 'rank'; seat: number; rank: PlayerFinishRank };

// Compare adjacent public views only. No hidden cards, elapsed timers or guesses
// about which team takes the lead: the room's actual recipient wins.
export function tableCues(before: PlayerTableView, after: PlayerTableView, marks: readonly InkMark[]): TableCue[] {
  const cues: TableCue[] = [];
  if (before.matchId !== after.matchId || before.viewerSeat !== after.viewerSeat) return cues;
  if (before.phase === 'TRIBUTING' || before.phase === 'RETURNING_TRIB') {
    const returning = before.phase === 'RETURNING_TRIB';
    before.pendingTributes.forEach((item, i) => {
      const next = after.pendingTributes[i];
      const key = returning ? 'returnedCount' : 'submittedCount';
      if ((next?.[key] ?? item.count) <= item[key]) return;
      const from = returning ? item.toSeat : item.fromSeat;
      const to = returning ? item.fromSeat : item.toSeat;
      if (!cues.some(c => 'from' in c && c.from === from && c.to === to))
        cues.push({ kind: returning ? 'return' : 'tribute', from, to });
    });
    return cues;
  }
  if (after.phase !== 'PLAYING') return cues;
  const prev = before.currentTrick.lastPlay;
  const last = after.currentTrick.lastPlay;
  const turn = after.turnSubState;
  if (last && (blockedPoint(before, after) || marks.some(m => m.kind === 'broken' && m.seat === last.seat))) cues.push({ kind: 'parry', count: last.cards.length });
  else if (last && turn.actor != null && turn.kind === 'GOUJI_OPPONENT' &&
      (last.cards[0]?.id !== prev?.cards[0]?.id || before.turnSubState.kind === 'BURN_WINDOW'))
    cues.push({ kind: 'duel', from: last.seat, to: turn.actor });
  else if (last && prev && !last.isBurn && last.cards[0]?.id !== prev.cards[0]?.id &&
      before.seats[last.seat]!.team !== before.seats[prev.seat]!.team) {
    const team = before.seats[last.seat]!.team;
    const ally = after.seats.find(
      s => s.seat !== last.seat && s.team === team && !s.finishRank &&
        (s.lastActionLabel === '过' || s.lastActionLabel === '让牌' || s.handCount <= 4)
    );
    if (ally) cues.push({ kind: 'cover', seat: last.seat, ally: ally.seat });
  }
  if (before.turnSubState.kind === 'GOUJI_OPPONENT' && before.turnSubState.actor != null &&
      after.seats[before.turnSubState.actor].lastActionLabel === '让牌')
    cues.push({ kind: 'yield', seat: before.turnSubState.actor });
  for (const {kind, seat} of marks) {
    if (kind === 'wind' && prev && seat !== prev.seat)
      cues.push({ kind: 'wind', from: prev.seat, to: seat });
    if (kind === 'point' || kind === 'counter' || kind === 'trapped') cues.push({kind, seat});
  }
  for (const seat of after.seats) {
    if (seat.finishRank && !before.seats[seat.seat].finishRank)
      cues.push({kind: 'rank', seat: seat.seat, rank: seat.finishRank});
  }
  if (prev?.isGouji && !last && turn.kind === 'LEAD' && turn.actor === prev.seat &&
      !cues.some(c => 'seat' in c && c.seat === prev.seat)) cues.push({kind: 'lead', seat: prev.seat});
  return cues;
}
