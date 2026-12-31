import { selectionIssue } from '@gouji/table/decision';
import { canForfeitPoint, isTributeRank } from '@gouji/engine';
import { RANK_DISPLAY, type Card, type PlayerTableView } from '@gouji/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { useMotion } from '../ThemeSwitch.js';
import { saveHandCardCenters, type CardPoint } from '../Table/handMotionOrigin.js';
import { goujiLabel, handPrompt, idleSelectionPrompt, selectionLabel } from '@gouji/table/tableLabels';
import { quickFollows, quickGouji } from '@gouji/table/quickFollow';
import { arrangeHand, groupCards, RankCards } from './HandRows.js';

const portraitQuery = '(orientation: portrait) and (max-width: 760px)';

export function GroupedColumnHand({ view, large = false }: { view: PlayerTableView; large?: boolean }) {
  const { myHand: hand, rules } = view;
  const actionState = useGameStore(s => s.actionState);
  const selectedCardIds = useGameStore(s => s.selectedCardIds);
  const toggleCardSelection = useGameStore(s => s.toggleCardSelection);
  const setSelectedCardIds = useGameStore(s => s.setSelectedCardIds);
  const clearSelection = useGameStore(s => s.clearSelection);

  const opening = view.turnSubState.actor === view.viewerSeat && view.turnSubState.mustPlayFour;
  const mayForfeit = canForfeitPoint(view, view.viewerSeat);
  const rack = useRef<HTMLDivElement>(null);
  const [portrait, setPortrait] = useState(() => large && window.matchMedia(portraitQuery).matches);
  useEffect(() => {
    if (!large) return;
    const query = window.matchMedia(portraitQuery);
    const update = () => setPortrait(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [large]);

  const [scrollable, setScrollable] = useState(false);
  const smartFollow = useGameStore(s => s.preferences.smartFollow);
  const motion = useMotion() && !view.soloPause?.paused && (view.watchSpeed ?? 1) === 1;
  const handKey = hand.map(c => c.id).join(',');
  const prevHandRef = useRef<{ matchId: string; count: number; rects: Map<number, CardPoint> } | null>(null);
  const flipsRef = useRef<Animation[]>([]);

  useEffect(() => {
    const element = rack.current!;
    const observer = new ResizeObserver(() => setScrollable(element.scrollWidth > element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [handKey]);

  useEffect(() => {
    // Hints can select a card beyond the visible portion of a narrow scrolling rack.
    // Large multi-row racks do not scroll horizontally, so skip forced layout flushes.
    if (large || !scrollable) return;
    const id = selectedCardIds.at(-1);
    if (id !== undefined) {
      rack.current?.querySelector(`[data-card="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [selectedCardIds, large, scrollable]);

  useLayoutEffect(() => {
    const el = rack.current;
    if (!el) return;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-card]'));

    let interrupted: Map<number, CardPoint> | undefined;
    if (flipsRef.current.length > 0) {
      interrupted = new Map();
      for (const node of nodes) {
        const id = Number(node.dataset.card);
        const r = node.getBoundingClientRect();
        interrupted.set(id, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }
      for (const anim of flipsRef.current) anim.cancel();
      flipsRef.current = [];
    }

    const nextRects = new Map<number, CardPoint>();
    for (const node of nodes) {
      const id = Number(node.dataset.card);
      const r = node.getBoundingClientRect();
      nextRects.set(id, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    saveHandCardCenters(view.matchId, nextRects);

    const prev = prevHandRef.current;
    if (
      motion &&
      prev &&
      prev.matchId === view.matchId &&
      prev.count > hand.length &&
      hand.length > 0 &&
      !el.classList.contains('dealing')
    ) {
      const sourceRects = interrupted ?? prev.rects;
      const animations: Animation[] = [];
      for (const node of nodes) {
        if (typeof node.animate !== 'function') break;
        const id = Number(node.dataset.card);
        const before = sourceRects.get(id);
        const after = nextRects.get(id);
        if (!before || !after) continue;
        const dx = before.x - after.x;
        const dy = before.y - after.y;
        if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) {
          const anim = node.animate(
            [
              { transform: `translate3d(${dx}px, ${dy}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ],
            { id: 'hand-reflow', duration: 240 / useGameStore.getState().preferences.animationRate, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
          animations.push(anim);
        }
      }
      flipsRef.current = animations;
    }

    prevHandRef.current = { matchId: view.matchId, count: hand.length, rects: nextRects };
  }, [handKey, view.matchId, large, portrait, motion]);

  useEffect(() => () => {
    for (const anim of flipsRef.current) anim.cancel();
    flipsRef.current = [];
  }, []);

  const selectedSet = useMemo(() => new Set(selectedCardIds), [selectedCardIds]);

  const columns = useMemo(() => {
    return groupCards(hand)
      .map(col => ({ ...col, gouji: goujiLabel(col.cards, rules) }));
  }, [hand, rules]);

  const responses = useMemo(() => quickFollows(view, columns), [view, columns]);
  const needed = view.currentTrick.lastPlay?.totalCount;
  const idlePrompt = idleSelectionPrompt(view);
  const selected = hand.filter(c => selectedSet.has(c.id));
  const tribute = view.phase !== 'PLAYING' && handPrompt(view, selected);
  const forfeiting = mayForfeit && selected.some(c => c.rank === '4');
  const selectionHint = view.phase === 'PLAYING' && selectionLabel(selected, view);
  const selection = columns.flatMap(({ rank, cards }) => {
    const count = cards.filter(c => selectedSet.has(c.id)).length;
    return count ? [`${RANK_DISPLAY[rank]}×${count}`] : [];
  }).join(' ');

  const pick = (cards: Card[], clicked?: Card) => {
    if (mayForfeit) {
      // Early fours always travel alone and together. Tapping another
      // rank cancels the forfeit before selecting that card.
      if (cards[0]!.rank === '4') {
        setSelectedCardIds(cards.every(c => selectedSet.has(c.id)) ? [] : cards.map(c => c.id));
        return;
      }
      if (hand.some(c => c.rank === '4' && selectedSet.has(c.id))) {
        setSelectedCardIds(clicked ? [clicked.id] : cards.map(c => c.id));
        return;
      }
    }
    const response = responses.get(cards[0]!.rank);
    if (response && (!clicked || smartFollow)) {
      const ids = response.map(c => c.id);
      if (!clicked) {
        const alreadyPicked = selectedSet.size === ids.length &&
          cards.filter(c => selectedSet.has(c.id)).length === ids.length;
        setSelectedCardIds(alreadyPicked ? [] : ids);
        return;
      }
      if (!selectedSet.size || (selectedSet.size === ids.length &&
          !cards.some(c => selectedSet.has(c.id)))) {
        // Keep the tapped card in the set when multiple suits are interchangeable.
        const start = Math.max(0, cards.indexOf(clicked) + 1 - ids.length);
        setSelectedCardIds(cards.slice(start, start + ids.length).map(c => c.id));
        return;
      }
    }
    // Subsequent taps allow fine-tuning a mixed play one card at a time.
    if (clicked) toggleCardSelection(clicked.id);
    else toggleColumn(cards);
  };

  const toggleColumn = (cards: Card[]) => {
    const allSelected = cards.every((c) => selectedSet.has(c.id));
    if (allSelected) {
      const colIds = new Set(cards.map((c) => c.id));
      setSelectedCardIds(selectedCardIds.filter((id) => !colIds.has(id)));
    } else {
      const merged = new Set([...selectedCardIds, ...cards.map((c) => c.id)]);
      setSelectedCardIds([...merged]);
    }
  };

  const firstGouji = useMemo(() => quickGouji(view, columns, responses), [view, columns, responses]);

  const renderColumn = (col: typeof columns[number]) => {
    const returning = view.phase === 'RETURNING_TRIB';
    const paying = view.phase === 'TRIBUTING';
    const locked = (paying && !isTributeRank(col.rank)) || (col.rank === '4' && (view.fourLocked || (returning && rules.deckMode === 'single4'))) ||
      (returning && col.rank === '3' && col.cards.length === 1 && (rules.bieSan.sixThrees ||
        (rules.bieSan.enabled && !view.seats[view.viewerSeat].exemptBieSan)));
    const isGoujiCol = col.gouji;
    const follow = responses.get(col.rank);
    const allSelected = col.cards.filter(c => selectedSet.has(c.id)).length ===
      (follow?.length ?? col.cards.length);
    return (
      <div key={col.rank} className="hand-column shrink-0 flex flex-col items-center"
        data-rank={col.rank} data-locked={locked} data-opening={opening && col.rank === '4'}>
        {!large && (
          <button
            type="button"
            disabled={locked || opening}
            onClick={() => pick(col.cards)}
            data-follow={follow?.length}
            aria-pressed={allSelected} title={locked ? (paying ? '仅大王、小王和 2 可进贡' : returning ? '保留牌不能还贡' : '轮到自己领牌时可以发 4 弃点') : opening ? '请发 4 开点' : follow ? `跟 ${follow.length} 张 ${RANK_DISPLAY[col.rank]}` : col.gouji ?? `全选/取消 ${RANK_DISPLAY[col.rank]}`}
            className={`mb-2 rounded-full px-1 py-1 sm:px-2 text-[11px] font-bold transition ${
              allSelected
                ? 'bg-amber-400 text-slate-950 shadow'
                : isGoujiCol
                  ? 'bg-amber-500/25 text-amber-300 ring-1 ring-amber-400/60 hover:bg-amber-500/40'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {locked && '锁 '}{RANK_DISPLAY[col.rank]}×{col.cards.length}
          </button>
        )}
        <RankCards cards={col.cards} large={large} disabled={locked || opening}
          selected={selectedSet} onPick={card => pick(col.cards, card)} />
      </div>
    );
  };

  const { rows, rackStyle } = arrangeHand(columns, hand.length, portrait, large);

  return (
    <div className="hand-panel flex flex-col gap-2" data-invalid={!!selectionIssue(view, selected)} inert={actionState !== 'ready' || view.soloPause?.paused}>
      <div className="hand-toolbar flex items-center justify-between px-2 text-xs text-slate-300">
        <div className="mr-2 flex min-w-0 items-center gap-2">
          {large && <span className="rack-count">手牌 <b>{hand.length}</b> 张</span>}
          {tribute ? (
            <span className="truncate font-semibold">{tribute}</span>
          ) : opening ? (
            idlePrompt && <span className="truncate text-amber-200">{idlePrompt}</span>
          ) : forfeiting ? (
            selectionHint && <strong className="selected-gouji" data-cost="true">{selectionHint}</strong>
          ) : selection ? (
            <span className="truncate font-bold text-amber-300" title={selection}>
              {selectionHint ? <span className="selected-gouji">{selection} · {selectionHint}</span> : selection}
            </span>
          ) : large ? (idlePrompt && (
            <span className="truncate text-emerald-200">{idlePrompt}</span>
          )) : (
            <>
              <span className="font-semibold text-amber-300">手牌 {hand.length} 张</span>
              {smartFollow && responses.size > 0 ? <span className="text-emerald-200">点绿列跟 {needed} 张</span>
                : scrollable ? <span>↔ 滑动</span>
                : null}
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {view.phase === 'PLAYING' && !opening && !forfeiting && firstGouji && (
            <button
              type="button"
              onClick={() => setSelectedCardIds(firstGouji.map(c => c.id))}
              className="rounded bg-amber-500/20 px-2.5 py-1 font-medium text-amber-300 hover:bg-amber-500/30"
            >
              选够级牌
            </button>
          )}
          {!opening && selectedCardIds.length > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
            >
              清空
            </button>
          )}
        </div>
      </div>

      <div className="hand-rack" role="group" ref={rack} aria-label="手牌" style={rackStyle}>
        {large ? rows.map((groups, i) => (
          <div className="hand-row" key={i}>
            {groups.map(renderColumn)}
          </div>
        )) : columns.map(renderColumn)}
      </div>
    </div>
  );
}
