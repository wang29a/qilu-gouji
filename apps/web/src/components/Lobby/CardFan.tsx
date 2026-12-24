import { SuitMark } from '../Hand/SuitMark.js';

// Three aces and auspicious clouds, drawn together so the crest scales as a unit.
export function CardFan() {
  return (
    <svg className="card-fan" viewBox="0 0 320 142" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x2=".3" y2="1">
          <stop stopColor="#fffef4" />
          <stop offset=".7" stopColor="#f9edd0" />
          <stop offset="1" stopColor="#e7c58d" />
        </linearGradient>
        <g id="ace">
          <rect width="74" height="104" rx="7" fill="url(#paper)" stroke="#e5ae5e" strokeWidth="1.6" />
          <rect x="4" y="4" width="66" height="96" rx="4" fill="none" stroke="#b38543" strokeOpacity=".5" />

        </g>
        <path id="cloud" d="M1 10h40c14 0 14-9 5-9-8 0-8 5-3 5h24c8 0 8 8-1 8H25c-13 0-12 9-5 9 6 0 8-5 2-5h66" />
        <path id="star" d="M0-10Q1 0 7 0Q1 0 0 10Q-1 0-7 0Q-1 0 0-10" />
      </defs>
      <g stroke="#f6cc77" fill="none" strokeWidth="1.3">
        <use href="#cloud" transform="translate(12 69)" />
        <use href="#cloud" transform="translate(308 69) scale(-1 1)" />
      </g>
      <g fill="#ffe197">
        <use href="#star" x="65" y="45" /><use href="#star" x="255" y="45" />
        <use href="#star" transform="translate(104 14) scale(.6)" />
        <use href="#star" transform="translate(216 14) scale(.6)" />
        <circle cx="43" cy="57" r="1.6"/><circle cx="277" cy="57" r="1.6"/>
      </g>
      {(['H', 'D', 'S'] as const).map((suit, i) => (
        <g key={suit} transform={['rotate(-26 160 135)', 'rotate(26 160 135)', ''][i]}
          color={i === 2 ? '#052f30' : '#bf1220'} fill="currentColor" style={{filter:'drop-shadow(0 3px 4px #160b0466)'}}>
          <g transform={i === 2 ? 'translate(123 6)' : 'translate(123 20)'}>
            <use href="#ace"/>
            <text x={i === 1 ? 52 : 8} y="22" fontFamily="Georgia, serif" fontWeight="bold" fontSize="18">A</text>
            <g transform={i === 1 ? 'translate(53 25)' : 'translate(9 25)'}><SuitMark suit={suit} size="12" /></g>
            <g transform="translate(17 33)"><SuitMark suit={suit} size="40" /></g>
            <g transform={i === 1 ? 'translate(9 81)' : 'translate(53 81)'}><SuitMark suit={suit} size="12" /></g>
          </g>
        </g>
      ))}
    </svg>
  );
}
