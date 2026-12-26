// All inlay sits below the play layer. No measurements or positions used by the
// game, including flight destinations, depend on the decorative surface.
const corners = ['tl', 'tr', 'bl', 'br'] as const;

function CornerFret({ corner }: { corner: typeof corners[number] }) {
  return (
    <svg className="corner-fret" data-corner={corner} viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="square" strokeLinejoin="miter">
      <path d="M2 42V10H10V2H42" />
      <path d="M7 34V15H15V7H34" opacity=".62" />
      <path d="M10 10H18V18H10Z" opacity=".48" />
    </svg>
  );
}

export function TableSurface() {
  return (
    <div className="table-surface" aria-hidden="true">
      <div className="lacquer-mat" />
      {corners.map(corner => <CornerFret key={corner} corner={corner} />)}
    </div>
  );
}

// A quiet landscape in the space reserved for the next hand. The moment a
// player leads, the entire mark yields its space to the live play.
export function EmptyTrick() {
  return <svg aria-hidden="true" className="trick-landscape" viewBox="0 0 240 110" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="126" cy="42" r="26" fill="currentColor" fillOpacity=".14" stroke="none"/>
    <path d="M100 41a26 26 0 1 1 49 13M94 36a32 32 0 0 1 50-20"/>
    <path strokeWidth="1.6" d="M11 73h24l13-6 10 1 26-18 9 2 18-16 7 9 4-1 33 25 15 4h59M54 79h59m-4 6h36m-65 6h43m-17 6h11"/>
    <path d="m34 73 17-2 16-10 8 1 9-12m-3 20 12-18m20-14-8 18 5-2-6 11 13-14 6 4 3-7m-1 10 11 6 7 1m-5-9 16-7 20 12 7-2 14 10 21 4M21 64h18q6 0 6-4t-6-3m132-12h35q8 0 8-5t-7-4m-29 4h17m-56 40h52m-39 9h16"/>
    <path fill="currentColor" stroke="none" d="M55 36q6-1 11 2 4-6 12-6-8 3-11 10zM75 25q4-1 7 1 3-4 9-3-6 1-9 6z"/>
  </svg>;
}
