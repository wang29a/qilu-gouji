import type { ReplayView } from '@gouji/shared';
import { keyPage, marksPerPage, type KeyHand } from '@gouji/table/roundMoment';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../Avatar.js';
import { Dialog } from '../Dialog.js';
import './keyHands.css';

interface Props {
  game: ReplayView;
  names: string[];
  marks: KeyHand[];
  rewinds?: ReadonlyMap<number,number>;
  returnRow?: number;
  practice: (row:number, start:number) => void;
  index: number;
  jump: (step: number) => void;
  close: () => void;
}

export function KeyHands({ game, names, marks, index, rewinds, returnRow, practice, jump, close }: Props) {
  const [page,setPage] = useState(() => keyPage(marks,returnRow ?? index));
  const pages = Math.ceil(marks.length / marksPerPage);
  const list = useRef<HTMLDivElement>(null);
  const focus = useRef(returnRow ?? index);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const target = box.querySelector<HTMLButtonElement>('button[value="'+(focus.current+1)+'"]') ??
      box.querySelector<HTMLButtonElement>('button');
    target?.focus({preventScroll:true});
    box.scrollTop = target?.parentElement?.offsetTop ?? 0;
  },[page]);
  function moveTo(n: number) {
    if (n < 0 || n >= marks.length) return;
    focus.current = marks[n].index;
    setPage(Math.floor(n / marksPerPage));
    list.current?.querySelector<HTMLButtonElement>('button[value="'+(focus.current+1)+'"]')?.focus();
  }
  return <Dialog label="关键手" onClose={close}>
    <section className="key-hands" onKeyDown={e => {
      if (e.ctrlKey || e.altKey || e.metaKey || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','m','M','r','R'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key.toLowerCase()==='m') return close();
      const row = (e.target as HTMLElement).closest<HTMLElement>('.key-row');
      if (e.key.toLowerCase()==='r') {
        if (!e.repeat) row?.querySelector<HTMLButtonElement>('.key-try')?.click();
        return;
      }
      const current = row ? marks.findIndex(m => m.index===Number(row.dataset.index)) : -1;
      const pos = current<0 ? page*marksPerPage : current;
      moveTo(pos+(e.key==='ArrowLeft' || e.key==='ArrowUp' ? -1 : 1));
    }}>
      <h3>关键手</h3>
      <div className="key-rows" ref={list}>
        {marks.slice(page*marksPerPage,(page+1)*marksPerPage).map(mark => {
          const avatar = game.players[mark.seat].avatar;
          const start = rewinds?.get(mark.index);
          const action = start!=null ? '从第'+(start+1)+'手重打' : undefined;
          return <div className="key-row" key={mark.index} data-index={mark.index}>
            <button type="button" className="key-jump" value={mark.index+1} aria-current={mark.index===index}
              onClick={() => jump(mark.index)}>
              <small>第 {mark.index+1} 手</small>
              <span aria-hidden="true">{avatar !== undefined && <Avatar id={avatar}/>}</span>
              <span className="key-owner"><b>{names[mark.seat]}</b><strong>
                {mark.play.split(/(?=[贴挂、])/).map((part,i)=><span key={i}>{part}</span>)}
              </strong></span>
              <span className="key-event"><em>{mark.kind}</em>
                {mark.other!=null && <b>{names[mark.other]}</b>}
              </span>
              {start==null && <span className="key-arrow" aria-hidden="true">›</span>}
            </button>
            {start!=null && <button type="button" className="primary key-try" aria-keyshortcuts="R"
              title={action+' (R)'} aria-label={action} onClick={()=>practice(mark.index,start)}>重打</button>}
          </div>;
        })}
      </div>
      <footer>
        {pages>1 && <>
          <button type="button" disabled={!page} onClick={() => setPage(page-1)}>上一页</button>
          <span aria-live="polite">{page+1} / {pages}</span>
          <button type="button" disabled={page+1===pages} onClick={() => setPage(page+1)}>下一页</button>
        </>}
        <button type="button" className="primary" onClick={close}>返回</button>
      </footer>
    </section>
  </Dialog>;
}
