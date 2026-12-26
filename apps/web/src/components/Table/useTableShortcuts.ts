import { canForfeitPoint, parsePlay, returnableCards, returnTributeIssue, suggestedTribute } from '@gouji/engine';
import type { PlayerTableView } from '@gouji/shared';
import { useEffect } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { nextSuggestion, selectionIssue, suggestedPlays } from '../ActionBar/decision.js';

interface TableShortcutOptions {
  view: PlayerTableView | null;
  reading: boolean;
  onToggleLedger?: () => void;
  onUndo?: () => void;
}

/**
 * Desktop keyboard tactical shortcuts shared by both Classic & Renew tables:
 * - M: Toggle Tactical Ledger drawer ("牌记·账本")
 * - H: Cycle play/tribute hint ("提示")
 * - G: Select first Gouji play ("选够级牌")
 * - P: Pass ("过") when allowed and no cards are selected
 * - Z: Undo last selection (Renew table)
 * - Enter: Submit current valid selection when focus is not on a button/input
 */
export function useTableShortcuts({ view, reading, onToggleLedger, onUndo }: TableShortcutOptions) {
  useEffect(() => {
    if (!view || reading) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;

      const key = e.key.toLowerCase();
      const openDialog = document.querySelector('dialog[open]');
      const openPopover = document.querySelector(':popover-open');

      if (key === 'm') {
        if (!onToggleLedger) return;
        if (openPopover) return;
        if (openDialog && !openDialog.querySelector('.rule-drawer')) return;
        e.preventDefault();
        onToggleLedger();
        return;
      }

      if (openDialog || openPopover) return;
      if (view.soloPause?.paused) return;
      const me = view.seats[view.viewerSeat];
      if (me.finishRank !== null) return;

      const store = useGameStore.getState();
      const allowed = new Set(view.allowedActions);
      const isMyTurn = allowed.size > 0;
      const opening = isMyTurn && view.turnSubState.mustPlayFour;

      if (key === 'z' && onUndo && !opening) {
        e.preventDefault();
        onUndo();
        return;
      }

      if (key === 'h' && isMyTurn && !opening) {
        e.preventDefault();
        if (view.phase === 'TRIBUTING') {
          store.setSelectedCardIds(suggestedTribute(view).map((c) => c.id));
          return;
        }
        if (view.phase === 'RETURNING_TRIB') {
          const need = view.pendingTributes.reduce(
            (n, t) => (t.toSeat === view.viewerSeat ? n + t.count - t.returnedCount : n),
            0
          );
          const asc = returnableCards(view.myHand, view.rules, me.exemptBieSan);
          store.setSelectedCardIds(asc.slice(0, need).map((c) => c.id));
          return;
        }
        const suggestions = suggestedPlays(view);
        const idSet = new Set(store.selectedCardIds);
        const picked = view.myHand.filter((c) => idSet.has(c.id));
        const next = nextSuggestion(suggestions, picked);
        if (next) store.setSelectedCardIds(next.map((c) => c.id));
        return;
      }

      if (key === 'g' && view.phase === 'PLAYING' && !opening && (allowed.has('PLAY_CARDS') || allowed.has('BURN_PLAY'))) {
        const cards = suggestedPlays(view).find((group) => parsePlay(group, view.rules)?.isGouji);
        if (cards?.length) {
          e.preventDefault();
          store.setSelectedCardIds(cards.map((c) => c.id));
        }
        return;
      }

      if (key === 'p' && allowed.has('PASS') && store.selectedCardIds.length === 0) {
        e.preventDefault();
        store.sendGameAction({ type: 'PASS' });
        return;
      }

      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A' && isMyTurn) {
        const idSet = new Set(store.selectedCardIds);
        const picked = view.myHand.filter((c) => idSet.has(c.id));
        if (!picked.length) return;
        if (allowed.has('SUBMIT_TRIBUTE')) {
          const payment = suggestedTribute(view);
          if (picked.length === payment.length && !payment.some((c, i) => c.rank !== picked[i]?.rank)) {
            e.preventDefault();
            store.sendGameAction({ type: 'SUBMIT_TRIBUTE', cardIds: store.selectedCardIds });
          }
          return;
        }
        if (allowed.has('RETURN_TRIBUTE')) {
          const need = view.pendingTributes.reduce(
            (n, t) => (t.toSeat === view.viewerSeat ? n + t.count - t.returnedCount : n),
            0
          );
          if (picked.length === need && !returnTributeIssue(view.myHand, picked, view.rules, me.exemptBieSan)) {
            e.preventDefault();
            store.sendGameAction({ type: 'RETURN_TRIBUTE', cardIds: store.selectedCardIds });
          }
          return;
        }
        if (allowed.has('PLAY_CARDS') || allowed.has('BURN_PLAY')) {
          // Never accidentally forfeit point via Enter unless 4 was explicitly selected
          if (canForfeitPoint(view, view.viewerSeat) && picked.some((c) => c.rank === '4') && !opening) return;
          if (!selectionIssue(view, picked)) {
            e.preventDefault();
            store.sendGameAction({
              type: 'PLAY_CARDS',
              cardIds: store.selectedCardIds,
              ...(allowed.has('BURN_PLAY') ? { asBurn: true } : {}),
            });
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, reading, onToggleLedger, onUndo]);
}
