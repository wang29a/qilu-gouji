import type { RoomSnapshot, SeatIndex } from '@gouji/shared';

// The first petal points down to the viewer. A swap turns the entire diagram
// just as it turns the seats, even if the total ready count stays the same.
export function ReadyDial({ seats, viewer }: { seats: RoomSnapshot['seats']; viewer: SeatIndex }) {
  return <svg viewBox="-100 -100 200 200" className="ready-dial" fill="none" stroke="currentColor" aria-hidden="true">
    <circle r="91" opacity=".34" strokeDasharray="1 4.956"/>
    <circle r="80" opacity=".55"/>
    <circle r="76" opacity=".32"/>
    {seats.map(s => (
      <g key={s.seat} transform={`rotate(${60 * ((s.seat - viewer + 6) % 6)})`}>
        <path d="M-29 76 Q-10 71 -6 83 M29 76 Q10 71 6 83" opacity=".7"/>
        <path data-lit={!!s.playerId && s.ready} d="M0 69 Q4 79 11 82 Q3 88 0 98 Q-3 88 -11 82 Q-4 79 0 69Z"/>
        <path d="M0 78 L2 83 L0 88 L-2 83Z" fill="currentColor" stroke="none"/>
      </g>
    ))}
  </svg>;
}
