import { canForfeitPoint, returnTributeIssue, suggestedTribute } from '@gouji/engine';
import type { PlayerTableView } from '@gouji/shared';
import { useEffect } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { hintCards, returnCountFor, selectionIssue } from '@gouji/table/decision';
import { groupCards } from '../Hand/HandRows.js';
import { quickGouji } from '@gouji/table/quickFollow';

interface TableShortcutOptions {
  view: PlayerTableView | null;
  reading: boolean;
  onToggleLedger?: () => void;
  onUndo?: () => void;
  onPushUndo?: (ids: number[]) => void;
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
export function useTableShortcuts({ view, reading, onToggleLedger, onUndo, onPushUndo }: TableShortcutOptions) {
  useEffect(() => {
    if (!view || reading) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;

      // Holding Enter or P must not commit a second turn. Stop the browser's
      // repeated native click on the focused action button as well.
      if (e.repeat) {
        if (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
        return;
      }
      const key = e.key.toLowerCase();
      const openDialog = document.querySelector('dialog[open]');
      const openPopover = document.querySelector(':popover-open');

      const store = useGameStore.getState();
      const { keys } = store.preferences;
      if (key === 'enter' && (tag === 'BUTTON' || tag === 'A')) return;
      if (key === keys.history) {
        if (!onToggleLedger) return;
        if (openPopover) return;
        if (openDialog && !openDialog.querySelector('.rule-drawer')) return;
        e.preventDefault();
        onToggleLedger();
        return;
      }

      if (openDialog || openPopover) return;
      if (key === 'escape' && view.phase !== 'ROUND_END' && view === store.tableView) {
        const forced = view.turnSubState.actor === view.viewerSeat && view.turnSubState.mustPlayFour;
        if (!view.soloPause?.paused && store.selectedCardIds.length && !forced) {
          e.preventDefault();
          onPushUndo?.(store.selectedCardIds);
          store.clearSelection();
        } else if (view.soloPause && store.connected && view.watchSpeed !== 'finish') {
          e.preventDefault();
          store.setPaused(!view.soloPause.paused);
        }
        return;
      }
      if (view.soloPause?.paused) return;
      const me = view.seats[view.viewerSeat];
      if (me.finishRank !== null) return;

      if (!store.connected || store.actionState !== 'ready' || view !== store.tableView) return;
      const select = (ids: number[]) => {
        if (ids.length === store.selectedCardIds.length && ids.every(id => store.selectedCardIds.includes(id))) return;
        onPushUndo?.(store.selectedCardIds);
        store.setSelectedCardIds(ids);
      };
      const allowed = new Set(view.allowedActions);
      const isMyTurn = allowed.size > 0;
      const opening = isMyTurn && view.turnSubState.mustPlayFour;

      if (key === keys.undo && onUndo && !opening) {
        e.preventDefault();
        onUndo();
        return;
      }

      if (key === keys.hint && isMyTurn && !opening) {
        e.preventDefault();
        const ids = new Set(store.selectedCardIds);
        const next = hintCards(view, view.myHand.filter(c => ids.has(c.id)));
        if (next) select(next.map(c => c.id));
        return;
      }

      if (key === keys.gouji && view.phase === 'PLAYING' && !opening && (allowed.has('PLAY_CARDS') || allowed.has('BURN_PLAY'))) {
        const cards = quickGouji(view, groupCards(view.myHand));
        if (cards?.length) {
          e.preventDefault();
          select(cards.map(c => c.id));
        }
        return;
      }

      if (key === keys.pass && allowed.has('PASS') && store.selectedCardIds.length === 0) {
        e.preventDefault();
        store.sendGameAction({ type: 'PASS' });
        return;
      }

      if (store.preferences.enterPlay && key === keys.play && isMyTurn) {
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
          const need = returnCountFor(view);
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
            store.requestPlay({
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
  }, [view, reading, onToggleLedger, onUndo, onPushUndo]);
}
