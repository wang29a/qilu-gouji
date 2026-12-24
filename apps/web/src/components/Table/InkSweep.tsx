// The brush lives behind the trick. Mirroring the whole stroke preserves
// its variation in pressure while reversing a counter-burn.
export function InkSweep({ counter }: { counter: boolean }) {
  return <svg aria-hidden="true" className="burn-stroke" data-counter={counter}
      viewBox="0 0 500 120" preserveAspectRatio="none">
    <g fill="#3d1d17">
      <path d="M23 71Q192 3 465 36Q187 34 48 103Z"/>
      <path d="M28 105Q111 62 420 55Q190 65 41 111Z"/>
    </g>
    <g fill="currentColor">
      <path d="M22 80L52 64L18 76Q123 13 410 25L344 26L477 33Q307 31 196 52Q329 34 476 40L446 43L481 44Q249 56 84 101L88 97L51 111L58 104L35 109L41 102L30 106L34 91L20 99Z"/>
      <path d="M7 72Q107 22 284 19Q139 26 7 72M40 49Q140 13 219 18Q135 20 40 49M92 105Q274 54 465 50Q231 70 92 105M50 117Q133 82 295 72Q142 90 50 117"/>
      <circle cx="14" cy="91" r="3"/><circle cx="54" cy="38" r="2"/><circle cx="65" cy="33" r="1"/>
      <circle cx="465" cy="59" r="2.4"/><circle cx="476" cy="64" r="1.6"/>
    </g>
    <g fill="#ffe2a0">
      <path d="M12 97Q86 61 204 45Q110 62 12 97M96 42Q171 17 393 26Q216 25 96 42M323 61L485 45 404 56ZM269 79L460 59 393 70Z"/>
      <path d="M58 57l6 1-9 4ZM78 50l6-5-1 5ZM406 21l12-6-5 6ZM432 72l11-3-9 6Z"/>
    </g>
  </svg>;
}
