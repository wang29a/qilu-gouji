import { canForfeitPoint, hasOpeningGroup, findBeatingPlays, findLeadPlays, parsePlay, returnableCards, suggestedTribute } from '@gouji/engine';
import type { PlayerTableView } from '@gouji/shared';
import { Flame, HelpCircle, Play, ShieldAlert, SkipForward } from 'lucide-react';
import { burnActionLabel } from '../Table/tableLabels.js';
import { useMemo } from 'react';
import { useGameStore } from '../../store/useGameStore.js';

interface ActionBarProps {
  view: PlayerTableView;
}

export function ActionBar({ view }: ActionBarProps) {
  const { selectedCardIds, sendGameAction, setSelectedCardIds, toggleTrustee } = useGameStore();
  const me = view.seats[view.viewerSeat];
  const allowed = new Set(view.allowedActions);
  const isMyTurn = allowed.size > 0;
  const opening = isMyTurn && view.turnSubState.mustPlayFour;

  const selectedCards = useMemo(() => {
    const idSet = new Set(selectedCardIds);
    return view.myHand.filter((c) => idSet.has(c.id));
  }, [selectedCardIds, view.myHand]);

  const payment = allowed.has('SUBMIT_TRIBUTE') ? suggestedTribute(view) : [];
  const returnCount = view.pendingTributes.reduce((n, t) =>
    t.toSeat === view.viewerSeat ? n + t.count - t.returnedCount : n, 0);
  const mayForfeit = canForfeitPoint(view, view.viewerSeat);
  const forfeiting = mayForfeit && selectedCards.some(c => c.rank === '4');
  const handleHint = () => {
    if (view.phase === 'TRIBUTING') {
      setSelectedCardIds(payment.map(c => c.id));
      return;
    }

    if (view.phase === 'RETURNING_TRIB') {
      const asc = returnableCards(view.myHand, view.rules, me.exemptBieSan);
      setSelectedCardIds(asc.slice(0, returnCount).map((c) => c.id));
      return;
    }

    if (view.turnSubState.kind === 'LEAD') {
      const plays = findLeadPlays(view.myHand, view.rules, {
        fourLocked: view.fourLocked || (mayForfeit && hasOpeningGroup(view.myHand, view.rules)),
        exemptBieSan: me.exemptBieSan,
        mustHangJoker: view.turnSubState.mustHangJoker,
      });
      if (plays.length > 0) setSelectedCardIds(plays[0]!.map((c) => c.id));
      return;
    }

    if (view.currentTrick.lastPlay) {
      const prev = parsePlay(view.currentTrick.lastPlay.cards, view.rules);
      if (!prev) return;
      const beats = findBeatingPlays(view.myHand, prev, view.rules, {
        fourLocked: view.fourLocked, exemptBieSan: me.exemptBieSan,
        mustHangJoker: false,
        reserveOneJokerForNextHand:
          view.turnSubState.kind === 'BURN_WINDOW' && view.rules.shaoPai.mustHangJokerEveryHand,
      });
      if (beats.length > 0) setSelectedCardIds(beats[0]!.map((c) => c.id));
    }
  };

  if (view.soloPause?.paused) {
    return (
      <div className="play-actions flex items-center justify-center" role="status">
        <span className="text-center text-sm font-semibold text-amber-200">已暂停</span>
      </div>
    );
  }

  return (
    <div className="play-actions flex min-h-12 flex-wrap items-center justify-center gap-2 py-1">
      {allowed.has('SUBMIT_TRIBUTE') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'SUBMIT_TRIBUTE', cardIds: selectedCardIds })}
          disabled={selectedCards.length !== payment.length || payment.some((c,i) => c.rank !== selectedCards[i]?.rank)}
          className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 shadow-lg hover:bg-amber-400 disabled:opacity-40"
        >
          确认进贡 {payment.length} 张
        </button>
      )}

      {allowed.has('RETURN_TRIBUTE') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'RETURN_TRIBUTE', cardIds: selectedCardIds })}
          disabled={selectedCards.length !== returnCount}
          className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950 shadow-lg hover:bg-emerald-400 disabled:opacity-40"
        >
          确认还贡 {returnCount} 张
        </button>
      )}

      {allowed.has('PLAY_CARDS') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'PLAY_CARDS', cardIds: selectedCardIds })}
          disabled={selectedCards.length === 0}
          className="gold"
        >
          <Play className="h-4 w-4" />
          {opening ? '发 4 开点' : forfeiting ? '发 4 弃点' : view.turnSubState.mustHangJoker ? '出牌 (需挂王)' : burnActionLabel(view) ?? '出牌'}
        </button>
      )}

      {allowed.has('BURN_PLAY') && (
        <button
          type="button"
          onClick={() =>
            sendGameAction({ type: 'PLAY_CARDS', cardIds: selectedCardIds, asBurn: true })
          }
          disabled={selectedCards.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-rose-600 px-5 py-2 text-sm font-bold text-white shadow-lg hover:brightness-110 disabled:opacity-40"
        >
          <Flame className="h-4 w-4" />
          {burnActionLabel(view) ?? '烧牌'}
        </button>
      )}

      {allowed.has('YIELD_TO_TEAM') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'YIELD_TO_TEAM' })}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-lg hover:bg-sky-400"
        >
          <ShieldAlert className="h-4 w-4" />
          让牌
        </button>
      )}

      {allowed.has('PASS') && (
        <button
          type="button"
          onClick={() => sendGameAction({ type: 'PASS' })}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-600"
        >
          <SkipForward className="h-4 w-4" />
          过
        </button>
      )}

      {isMyTurn && !opening && (
        <button
          type="button"
          onClick={handleHint}
          className="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 px-3.5 py-2 text-sm font-semibold text-amber-300 ring-1 ring-amber-400/50 hover:bg-amber-500/30"
        >
          <HelpCircle className="h-4 w-4" />
          提示
        </button>
      )}

      <button
        type="button"
        onClick={() => toggleTrustee(!me.trustee)}
        className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
          me.trustee
            ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-400'
            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
        }`}
      >
        {me.trustee ? '取消托管' : '托管'}
      </button>
    </div>
  );
}
