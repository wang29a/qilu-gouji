import { createPortal } from 'react-dom';
import { Dialog } from '../Dialog.js';
import { RANK_DISPLAY } from '@gouji/shared';
import { canForfeitPoint, returnTributeIssue, suggestedTribute } from '@gouji/engine';
import type { PlayerTableView } from '@gouji/shared';
import { burnActionLabel } from '@gouji/table/tableLabels';
import { hintCards, returnCountFor, selectionIssue, suggestedPlays } from '@gouji/table/decision';
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';

interface ActionBarProps {
  view: PlayerTableView;
  onPushUndo?: (ids: number[]) => void;
}

export function ActionBar({ view, onPushUndo }: ActionBarProps) {
  const { selectedCardIds, pendingPlay, requestPlay, finishPlay, sendGameAction, setSelectedCardIds, toggleTrustee, connected, actionState } = useGameStore();
  const sending = actionState === 'sending';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!sending) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 350);
    return () => window.clearTimeout(timer);
  }, [sending]);
  const me = view.seats[view.viewerSeat];
  const allowed = new Set(view.allowedActions);
  const isMyTurn = allowed.size > 0;
  const opening = isMyTurn && view.turnSubState.mustPlayFour;

  const selectedCards = useMemo(() => {
    const idSet = new Set(selectedCardIds);
    return view.myHand.filter((c) => idSet.has(c.id));
  }, [selectedCardIds, view.myHand]);

  const payment = allowed.has('SUBMIT_TRIBUTE') ? suggestedTribute(view) : [];
  const returnCount = returnCountFor(view);
  const returnIssue = allowed.has('RETURN_TRIBUTE')
    ? returnTributeIssue(view.myHand, selectedCards, view.rules, me.exemptBieSan) : undefined;
  const mayForfeit = canForfeitPoint(view, view.viewerSeat);
  const forfeiting = mayForfeit && selectedCards.some(c => c.rank === '4');
  const issue = selectionIssue(view, selectedCards);
  const suggestions = useMemo(() => suggestedPlays(view), [view]);
  const noHint = view.phase === 'PLAYING' && suggestions.length === 0;
  const handleHint = () => {
    const next = hintCards(view, selectedCards, suggestions);
    if (!next || (next.length === selectedCardIds.length && next.every(c => selectedCardIds.includes(c.id)))) return;
    onPushUndo?.(selectedCardIds);
    setSelectedCardIds(next.map(card => card.id));
  };

  const status = connected === false ? '连接已断，正在重连' : actionState === 'syncing' ? '正在同步牌桌'
    : view.soloPause?.paused ? '已暂停' : sending && slow ? '已发送，等待确认' : '';
  if (status) {
    return (
      <div className="play-actions flex items-center justify-center" role="status">
        <span className="table-confirmation">{status}</span>
      </div>
    );
  }

  return (
    <div className="play-actions flex min-h-12 flex-wrap items-center justify-center gap-2 py-1"
      data-deciding={isMyTurn} data-burn={allowed.has('BURN_PLAY')} aria-busy={sending}>
      {pendingPlay && createPortal(
        <Dialog label="确认出牌" onClose={() => finishPlay(false)}>
          <section className="lobby-settings">
            <h2>确认{pendingPlay.asBurn ? '烧牌' : '出牌'}？</h2>
            <p>{selectedCards.map(c => RANK_DISPLAY[c.rank]).join('、')}　共 {selectedCards.length} 张</p>
            <footer>
              <button type="button" onClick={() => finishPlay(false)}>取消</button>
              <button type="button" className="settings-primary" onClick={() => finishPlay(true)}>确认出牌</button>
            </footer>
          </section>
        </Dialog>, document.body)}
      {allowed.has('SUBMIT_TRIBUTE') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'SUBMIT_TRIBUTE', cardIds: selectedCardIds })}
          disabled={sending || selectedCards.length !== payment.length || payment.some((c, i) => c.rank !== selectedCards[i]?.rank)}
          className="gold"
        >
          确认进贡 {payment.length} 张
        </button>
      )}

      {allowed.has('RETURN_TRIBUTE') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'RETURN_TRIBUTE', cardIds: selectedCardIds })}
          disabled={sending || selectedCards.length !== returnCount || !!returnIssue}
          title={returnIssue}
          className="gold"
        >
          {returnIssue ?? `确认还贡 ${returnCount} 张`}
        </button>
      )}

      {allowed.has('PLAY_CARDS') && (
        <button
          type="button"
          onClick={() => requestPlay({ type: 'PLAY_CARDS', cardIds: selectedCardIds })}
          disabled={sending || !selectedCards.length || !!issue}
          aria-live="polite"
          data-issue={issue}
          title={issue}
          className="gold"
        >
          {issue ?? (opening ? '发 4 开点' : forfeiting ? '发 4 弃点' : view.turnSubState.mustHangJoker ? '挂王出牌' : burnActionLabel(view) ?? '出牌')}
        </button>
      )}

      {allowed.has('BURN_PLAY') && (
        <button
          type="button"
          onClick={() =>
            requestPlay({ type: 'PLAY_CARDS', cardIds: selectedCardIds, asBurn: true })
          }
          disabled={sending || !selectedCards.length || !!issue}
          aria-live="polite"
          data-issue={issue}
          title={issue}
          className="burn-command"
        >
          {issue ?? burnActionLabel(view) ?? '烧牌'}
        </button>
      )}

      {allowed.has('YIELD_TO_TEAM') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'YIELD_TO_TEAM' })}
          disabled={sending}
          className="table-secondary yield-command"
        >
          让牌
        </button>
      )}

      {allowed.has('PASS') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'PASS' })}
          disabled={sending}
          className="table-secondary"
        >
          过
        </button>
      )}

      {isMyTurn && !opening && (
        <button
          type="button"
          onClick={handleHint}
          disabled={sending || noHint}
          title={noHint ? '暂无建议，可自行选牌' : suggestions.length > 1 ? '再次点击可换一组牌' : '提示'}
          className="table-secondary"
        >
          {noHint ? '无提示' : '提示'}
        </button>
      )}

      <button
        type="button"
        onClick={() => toggleTrustee(!me.trustee)}
        disabled={sending}
        aria-pressed={me.trustee}
        className="trustee-control"
      >
        {me.trustee ? '取消托管' : '托管'}
      </button>
    </div>
  );
}
