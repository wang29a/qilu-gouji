import { memo } from 'react';
import './scenery.css';

export const TableScenery = memo(function TableScenery() {
  return <div className="table-scenery" aria-hidden>
    <svg className="willow" viewBox="0 0 160 168">
      {[0, 1, 2].map(i => <g key={i} transform={`translate(${20+i*45} -5) scale(${[1,.73,.52][i]})`}>
        <path d="M0 0 Q22 59 1 144" stroke="#6c843a" strokeWidth="1.6" fill="none"/>
        {[0,1,2,3,4,5,6].map(j => <path key={j} transform={`translate(${11-((j-3)**2)} ${12+j*19}) scale(${j%2 ? 1 : -1} 1)`}
          fill={j%2 ? '#658a26' : '#9fb93e'} d="M0 0 Q30 16 24 46 Q22 35 14 26 Q0 13 0 0Z" />)}
      </g>)}
    </svg>
    <span className="egret">
      <svg viewBox="0 0 88 46" fill="#fffef4">
        <path d="M2 34L30 25 Q39 19 58 22 Q56 16 65 14 L74 17 L65 18 Q60 20 63 24 Q45 32 32 28 Z"/>
        <path d="M71 16L87 19L71 18Z" fill="#db9022"/>
      </svg>
      <svg className="wing" viewBox="0 0 88 46" fill="#fffef4">
        <path d="M48 25 Q28 1 9 3 L21 9 L12 9 Q26 22 40 27Z"/>
      </svg>
    </span>
    <i className="mist" /><i className="lanterns" /><i className="reflection" />
  </div>;
});
