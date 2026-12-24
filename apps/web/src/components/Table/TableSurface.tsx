// All inlay sits below the play layer. No measurements or positions used by the
// game, including flight destinations, depend on the decorative surface.
function WaterLines() {
  return <svg className="water-lines" viewBox="0 0 270 128" fill="none" stroke="currentColor" strokeWidth=".88">
    {Array.from({ length: 10 }, (_, i) =>
      <path key={i} d={`M-10 ${14+i*6} Q48 ${-4+i*7} 123 ${54+i*4} T289 ${68+i*3}`}/>)}
    {Array.from({ length: 6 }, (_, i) =>
      <path key={i} d={`M-10 ${116+i*6} C66 ${86+i*3} 91 ${-8+i*7} 178 ${28+i*4} S233 ${67+i*4} 286 ${55+i*2}`}/>)}
  </svg>;
}

export function TableSurface() {
  return <div className="table-surface" aria-hidden="true">
    <div className="jade-felt">
      <WaterLines />
      <WaterLines />
    </div>
    <svg className="rim-knot" viewBox="0 0 148 16" fill="none" stroke="currentColor">
      <path d="M0 8h45l6-5h11l6 5-6 5h-8l-5-5 5-5m94 5h-45l-6-5H86l-6 5 6 5h8l5-5-5-5"/>
      <path d="m65 8 9-7 9 7-9 7z"/><path fill="currentColor" d="m71 8 3-2.5L77 8l-3 2.5z"/>
    </svg>
  </div>;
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
