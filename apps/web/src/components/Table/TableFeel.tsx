import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { RANK_LABELS, type Card, type PlayerTableView } from '@gouji/shared';
import { finale, holdMs, myDecision, pageDrag, pressure, peekPage, replyLine, revealMs } from '@gouji/table/tableFeel';
import { useGameStore } from '../../store/useGameStore.js';
import { tableName, trickCardLabel } from '@gouji/table/tableLabels';
import { Avatar } from '../Avatar.js';
import { CardTile } from '../Hand/CardTile.js';
import { useMotion } from '../ThemeSwitch.js';
import './tableFeel.css';

export function PocketCards({ cards }: { cards: Card[] }) {
  return <span className="pocket-cards" style={{ '--step': Math.min(.6, 2.25/Math.max(cards.length-1,1)) } as CSSProperties}>
    {cards.map(c => <CardTile key={c.id} card={c} mini />)}
  </span>;
}

export function heldCard(card:Card,e:PointerEvent) {
  const w = Math.min(innerWidth*.32, innerHeight*.28,132);
  return {card, x:Math.min(innerWidth-w*.55,Math.max(w*.55,e.clientX)), y:Math.max(45+w*10/7,e.clientY)};
}

export function MagnifiedCard({card,x,y}: {card:Card;x:number;y:number}) {
  return <div className="held-card" aria-hidden="true" style={{left:x,top:y}}>
    <CardTile card={card} mini />
  </div>;
}

export function TableFeel({view}: {view:PlayerTableView}) {
  const [shown, show] = useState<{view:PlayerTableView;page:number}>();
  const room = useGameStore(s=>s.roomSnapshot);
  const [zoomed, zoom] = useState<{card:Card;x:number;y:number}>();
  const root = useRef<HTMLDivElement>(null);
  const motion = useMotion();
  const active = view.phase === 'PLAYING' && (!view.soloPause?.paused || !!view.soloPause.peek);
  const available = active && !!(view.previousTrick?.length || view.currentTrick.history.length);
  const current = useRef(view);
  current.current = view;
  // Hold the same public snapshot if a live table moves while it is being read.
  useEffect(() => {
    if (!active) { show(undefined); return; }
    let skipClick = false;
    let timer: number | undefined;
    let finger: PointerEvent | undefined;
    let key = false;
    let swipe: number | undefined;
    let heldMatch: string | undefined;
    const open = () => {
      const snapshot = current.current;
      const store = useGameStore.getState();
      if (snapshot.soloPause && !snapshot.soloPause.paused && snapshot.watchSpeed !== 'finish' &&
          store.connected && store.actionState === 'ready' && store.tableView === snapshot) {
        heldMatch = snapshot.matchId;
        store.setPaused(true, 'peek');
      }
      show({view:snapshot,page:peekPage(snapshot).cursor});
    };
    const turn = (delta:number) => show(s=>s && ({view:s.view,page:peekPage(s.view,s.page+delta).cursor}));
    const clear = () => {
      if (heldMatch) {
        const store = useGameStore.getState();
        const live = store.tableView;
        if (!document.hidden && live?.matchId === heldMatch &&
            (!live.soloPause?.paused || live.soloPause.peek)) store.setPaused(false, 'peek');
        heldMatch = undefined;
      }
      clearTimeout(timer);
      finger = undefined;
      swipe = undefined;
      key = false;
      show(undefined);
      zoom(undefined);
    };
    const loseFocus = () => {
      // Chrome sends blur before visibilitychange. Do not briefly restart the
      // server clock between the two events, even on a nearly expired turn.
      if (heldMatch) {
        const store = useGameStore.getState();
        if (store.tableView?.matchId === heldMatch) store.setPaused(true);
        heldMatch = undefined;
      }
      clear();
    };
    const blocked = () => document.querySelector('[role="dialog"],dialog[open],.overlay');
    const down = (e: KeyboardEvent) => {
      if ((key || swipe!==undefined) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code==='Escape') clear();
        else if (!e.repeat && (e.code==='ArrowLeft'||e.code==='ArrowRight')) turn(e.code==='ArrowLeft'?-1:1);
        return;
      }
      if (!available || e.code !== 'Space' || e.altKey || e.metaKey || e.ctrlKey || blocked() ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true],a'))) return;
      e.preventDefault();
      if (e.repeat || finger) return;
      key = true;
      open();
    };
    const up = (e: KeyboardEvent) => { if (key && e.code === 'Space') clear(); };
    const start = (e: PointerEvent) => {
      skipClick = false;
      if (key || !e.isPrimary || e.button !== 0 || blocked() || !(e.target instanceof Element)) return;
      const layout = root.current?.parentElement;
      if (!layout?.contains(e.target)) return;
      const tile = e.target.closest<HTMLElement>('.hand-rack [data-card]');
      if (tile && e.pointerType === 'touch') {
        const card = current.current.myHand.find(c => c.id === Number(tile.dataset.card));
        if (!card) return;
        finger = e;
        timer = window.setTimeout(() => {
          skipClick = true;
          zoom(heldCard(card,e));
        }, holdMs);
        return;
      }
      if (!available) return;
      if (e.target.closest('canvas')) {
        const rect = e.target.getBoundingClientRect();
        const style = getComputedStyle(layout);
        const cx = parseFloat(style.getPropertyValue('--pile-x'));
        const cy = parseFloat(style.getPropertyValue('--pile-y'));
        if (!(Math.abs(e.clientX-rect.left-cx) < Math.min(180,rect.width*.25) &&
          Math.abs(e.clientY-rect.top-cy) < Math.min(104,rect.height*.12))) return;
      } else if (!e.target.closest('.trick')) return;
      finger = e;
      timer = window.setTimeout(() => {
        swipe=e.clientX;
        open();
      }, holdMs);
    };
    const move = (e:PointerEvent) => {
      if (finger?.pointerId !== e.pointerId) return;
      if (swipe!==undefined) {
        if (Math.abs(swipe-e.clientX)>=pageDrag) {
          turn(e.clientX>swipe?-1:1);
          swipe=e.clientX;
        }
      } else if (Math.hypot(finger.clientX-e.clientX,finger.clientY-e.clientY)>10) clear();
    };
    const finish = (e:PointerEvent) => { if (finger?.pointerId === e.pointerId) clear(); };
    const suppressTap = (e:MouseEvent) => {
      if (!skipClick || !(e.target instanceof Element) || !e.target.closest('.hand-rack [data-card]')) return;
      e.preventDefault();
      e.stopPropagation();
      skipClick = false;
    };
    window.addEventListener('click',suppressTap,true);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('pointerdown', start, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', loseFocus);
    window.addEventListener('resize', clear);
    document.addEventListener('visibilitychange',clear);
    return () => {
      clear();
      window.removeEventListener('click',suppressTap,true);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('blur', loseFocus);
      window.removeEventListener('resize', clear);
      document.removeEventListener('visibilitychange',clear);
    };
  }, [active, available, view.matchId, view.viewerSeat, view.myHand.length]);
  if (!active) return null;
  const page = shown && peekPage(shown.view,shown.page);
  return <>
    <div ref={root} className="table-light" data-ready={myDecision(view)} data-motion={motion}
      style={{'--tension':pressure(view).amount} as CSSProperties} />
    {zoomed && <MagnifiedCard {...zoomed}/>}
    {shown && page && <div className="table-peek" data-live={page.live}>
      <section data-both={page.both}><h3>{page.live?'本轮':'上一轮'}</h3>
        {page.both && page.live && !page.index && <span className="peek-back">‹ 上一轮</span>}
        {page.both && !page.live && page.last && <span className="peek-next">本轮 ›</span>}
        {page.count>1 && <output>{page.index>0 && '‹  '}{page.index+1} / {page.count}{!page.last && '  ›'}</output>}
        <div data-replies={page.hasReplies}
          data-empty-replies={page.hasReplies && !page.plays.some(play => play.replies?.length)}
          style={{'--columns': page.columns} as CSSProperties}>
          {page.plays.map((play,i) => {
            const replies=replyLine(play);
            const latest=page.last && i===page.plays.length-1;
            return <article key={i} data-winner={!page.live && latest} data-current={page.live && latest}>
              <b>{tableName(shown.view.seats[play.seat])}</b>
              {play.isBurn && <em>烧</em>}
              <PocketCards cards={play.cards}/>
              <small>{trickCardLabel(play.cards)}</small>
              {page.hasReplies && <div className="peek-replies" aria-hidden={replies.length===0}>
                {replies.map(({seat,mark},j)=><span key={j} title={tableName(shown.view.seats[seat])}>
                  {mark}<Avatar id={room?.seats[seat]?.avatar ?? seat}/>
                </span>)}
              </div>}
            </article>;
          })}
        </div>
        {page.recipient!==null && <footer style={{visibility:page.last?'visible':'hidden'}}>{tableName(shown.view.seats[page.recipient])}接风</footer>}
        {page.cue && <footer style={{visibility:page.last?'visible':'hidden'}}>{page.cue}</footer>}
      </section>
    </div>}
  </>;
}

export function RoundReveal({view, avatars, dismiss}: {view: PlayerTableView; avatars:number[]; dismiss:()=>void}) {
  const {order, won, reversal, sweep, title} = finale(view);
  const moment = view.moment;
  useEffect(() => {
    const timer = window.setTimeout(dismiss,revealMs);
    return () => clearTimeout(timer);
  },[dismiss]);
  return <div className="round-reveal" data-won={won} data-reversal={reversal} data-sweep={sweep}
    style={{'--duration':revealMs+'ms'} as CSSProperties} onClick={dismiss}>
    <h2>{title}</h2>
    <div>{order.map((r,i) => <article key={r.seat} data-winner={r.team===view.settlement!.winningTeam}
      style={{animationDelay:i*85+'ms'}}>
      <b>{RANK_LABELS[r.finishRank]}</b>
      <Avatar id={avatars[r.seat] ?? r.seat} />
      <span>{tableName(view.seats[r.seat])}</span>
    </article>)}</div>
    {moment && <section><b>{moment.kind}</b>{tableName(view.seats[moment.seat])}<PocketCards cards={moment.cards}/></section>}
  </div>;
}
