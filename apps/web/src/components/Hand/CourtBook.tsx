import { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { Dialog } from '../Dialog.js';
import { places, portraits } from './court.js';
import { SuitMark } from './SuitMark.js';

export function CourtBook({ initial = 6, close }: { initial?: number; close: () => void }) {
  const [page, setPage] = useState(initial);
  const p = portraits[page];
  const turn = (by:number) => setPage(n => (n + by + portraits.length) % portraits.length);
  return <Dialog label="齐鲁名人图鉴" onClose={close}>
    <section className="court-book" onKeyDown={e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        turn(e.key === 'ArrowLeft' ? -1 : 1);
      }
    }}>
      <header><h2>齐鲁名人图鉴</h2><button aria-label="关闭图鉴" onClick={close}><X size={20}/></button></header>
      <div className="court-page" aria-live="polite">
        <div className="court-picture" data-place={p.suit}>
          <div className="qilu-card illustrated" data-rank={p.rank} data-suit={p.suit}>
            <span className="card-index">{p.rank}<SuitMark suit={p.suit}/></span>
          </div>
        </div>
        <article>
          <h3>{p.name}<small>齐鲁</small></h3>
          <div>{p.era}</div>
          <b><SuitMark suit={p.suit}/>{places[p.suit]} · {p.rank}</b>
          <p>{p.note}{p.work && <cite>{p.work}</cite>}</p>
          <a href={p.source} rel="noreferrer" target="_blank">人物资料 <ExternalLink size={13}/></a>
        </article>
      </div>
      <footer>
        <div>{portraits.map((person,i) => <button key={person.name} aria-pressed={i===page}
          onClick={() => setPage(i)}>{person.name}</button>)}</div>
        <span><button aria-label="上一位" onClick={() => turn(-1)}><ChevronLeft/></button>
          {String(page+1).padStart(2,'0')} / {portraits.length}
          <button aria-label="下一位" onClick={() => turn(1)}><ChevronRight/></button></span>
      </footer>
    </section>
  </Dialog>;
}
