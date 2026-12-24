import { RANK_LABELS, type PlayerTableView, type PublicSeatState } from '@gouji/shared';
import { Crosshair, Crown, Medal, Shield, Swords, UserRound } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { TrickHistory } from './TrickHistory.js';
import { burnActionLabel, goujiLabel, showPointLabels, tableName } from './tableLabels.js';
import { useTableMotion } from './useTableMotion.js';
import { OpeningDeal } from './OpeningDeal.js';
import { Avatar } from '../Avatar.js';
import { CardTile } from '../Hand/CardTile.js';

const positions = [
  { label: '自己', icon: UserRound, color: 'text-emerald-200' },
  { label: '敌方', icon: Swords, color: 'text-orange-200' },
  { label: '联邦', icon: Shield, color: 'text-sky-200' },
  { label: '对头', icon: Crosshair, color: 'text-rose-300' },
];

function SeatCard({ seat, offset, active, countdown, side, showRemaining, showPoint, solo, played }: {
  played: boolean;
  solo: boolean;
  showPoint: boolean;
  showRemaining: boolean;
  side?: 'attack' | 'defend';
  seat: PublicSeatState;
  offset: number;
  active: boolean;
  countdown: number | null;
}) {
  const { label, icon: Icon, color } = positions[Math.min(offset, 6 - offset)]!;
  const avatar = useGameStore(state => state.roomSnapshot?.seats[seat.seat]?.avatar ?? seat.seat);
  const pointLabel = seat.forfeitedPoint ? '已弃点' : seat.openedPoint ? '已开点' : '未开点';
  const rank = seat.finishRank;
  const nickname = tableName(seat);
  const selfResponse = !offset && !active && (seat.lastActionLabel === '过' || seat.lastActionLabel === '让牌');
  const status = [
    !rank && seat.burningActive && '烧牌',
    !rank && offset !== 0 && seat.trustee && '托管',
    !rank && seat.exemptBieSan && '免憋',
  ].filter(Boolean).join(' · ');

  return (
    <article className="player-seat" data-seat={offset} data-active={active} data-duel={side} data-played={played}>
      <Avatar id={avatar} />
      {rank && (
        <span className="finish-badge" data-finish={rank}>
          {rank === 1 ? <Crown aria-hidden /> : rank <= 3 ? <Medal aria-hidden /> : null}
          {RANK_LABELS[rank]}
        </span>
      )}
      <span className="pass-mark" aria-hidden="true">{seat.lastActionLabel === '让牌' ? '让牌' : '过'}</span>
      {side && <span className="duel-flag">{side === 'attack' ? '出击' : '应战'}</span>}
      <div className="seat-role flex w-full items-center justify-between gap-1 text-xs">
        <span className={`flex items-center gap-1 font-bold ${color}`}>
          <Icon size={14} />{selfResponse ? `我${seat.lastActionLabel}` : label}
        </span>
        {seat.isBot && <span className={solo ? 'sr-only' : 'bot-label'}>AI</span>}
        {!rank && showRemaining && <span className="text-amber-200">{seat.handCount} 张</span>}
      </div>
      <div className="player-name flex w-full items-center justify-between gap-1">
        <strong className="truncate text-sm" title={seat.nickname}>{nickname}</strong>
        {showPoint && (
          <span className="point-label" data-open={seat.openedPoint} title={pointLabel} aria-label={pointLabel}>
            {seat.forfeitedPoint ? '弃点' : <>{seat.openedPoint ? '已开' : '未开'}<span>点</span></>}
          </span>
        )}
      </div>
      {active && countdown === null && (seat.isBot || seat.trustee || !seat.connected) && (
        <span className="thinking" aria-label="思考中" role="img"><i /><i /><i /></span>
      )}
      {active && countdown !== null && <span className="seat-clock" data-urgent={countdown <= 10}>{countdown}s</span>}
      {status && <span className="seat-status text-[11px] text-emerald-200">{status}</span>}
    </article>
  );
}

export function HexTableHUD({ view, showRemaining = true }: { view: PlayerTableView; showRemaining?: boolean }) {
  const seq = useGameStore(state => state.seq);
  const dealMatchId = useGameStore(state => state.dealMatchId);
  const { table, releasing } = useTableMotion(view, seq);
  const [countdown, setCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (!view.deadlineMs) {
      setCountdown(null);
      return;
    }
    const update = () => setCountdown(Math.max(0, Math.ceil((view.deadlineMs! - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [view.deadlineMs]);

  const { actor, kind } = view.turnSubState;
  const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
  // Passing, yielding and pausing can change the actor without changing the cards.
  const owner = view.phase === 'PLAYING' && last ? view.seats[last.seat] : undefined;
  const active = view.phase === 'PLAYING' && !view.soloPause?.paused && actor !== null ? view.seats[actor] : undefined;
  const focus = releasing ? owner : active;
  const place = (seat: number) => (seat - view.viewerSeat + 6) % 6;
  const mine = active?.seat === view.viewerSeat;
  const action = view.turnSubState.mustPlayFour ? '发 4 开点' :
    burnActionLabel(view) ?? (kind === 'GOUJI_OPPONENT' ? '应战' :
    kind === 'GOUJI_YIELDED' ? '联邦接牌' : kind === 'LEAD' ? '先出牌' : '出牌');
  const duel = kind === 'GOUJI_OPPONENT' && view.phase === 'PLAYING';
  const reason = last?.isGouji && goujiLabel(last.cards, view.rules);
  const playKey = last?.cards.map(card => card.id).join('-');
  // Only beaten hands return to the seats. A pass leaves the current hand in the middle.
  const history = view.currentTrick.history;
  const previousPlays = last ? history.slice(0, -1) : history;
  const showPoint = showPointLabels(view);
  const solo = view.seats.every(s => s.seat === view.viewerSeat || s.isBot);
  const seatAt = (offset: number) => {
    const seat = view.seats[(view.viewerSeat + offset) % 6]!;
    const side = !duel ? undefined : seat.seat === actor ? 'defend' :
      seat.seat === last?.seat ? 'attack' : undefined;
    return (
      <div className="seat-place" data-place={offset}>
        <SeatCard seat={seat} offset={offset} played={seat.seat === owner?.seat}
          active={!releasing && active?.seat === seat.seat} countdown={countdown} side={side}
          showPoint={showPoint} showRemaining={showRemaining} solo={solo} />
        <div className="played-zone" aria-label={`${seat.nickname}本轮出牌`}>
          <TrickHistory history={previousPlays} seat={seat.seat} />
          {offset !== 0 && seat.seat !== active?.seat && seat.seat !== owner?.seat && seat.lastActionLabel && !seat.lastPlayedCards.length && (
            <span className="seat-response">{seat.lastActionLabel}</span>
          )}
        </div>
      </div>
    );
  };

  // Clockwise from the viewer. Left and right allies flank the opponent.
  return (
    <section ref={table} className="felt-table" data-dueling={duel} data-focus={focus && place(focus.seat)} data-releasing={releasing} aria-label="六人牌桌">
      <div className="table-side" data-side="left">{seatAt(2)}{seatAt(1)}</div>
      <div className="table-center">
        {seatAt(3)}
        <div className="trick">
          {view.phase === 'TRIBUTING' && <strong>{view.allowedActions.includes('SUBMIT_TRIBUTE') ? '进贡 · 大王、小王、2' : '等待进贡'}</strong>}
          {view.phase === 'RETURNING_TRIB' && <strong>{view.allowedActions.includes('RETURN_TRIBUTE') ? '选小牌还贡' : '等待还贡'}</strong>}
          {last && owner && (
            <div className="current-play" role="group" data-owner={place(owner.seat)}
              aria-label={`${tableName(owner)}已出，第${history.length || 1}手`}>
              <div className="trick-cards" key={playKey}
                style={{ '--count': last.cards.length } as CSSProperties}
                data-play={last.isBurn ? 'burn' : last.isGouji ? 'gouji' : 'normal'}>
                {last.cards.map(c => <CardTile key={c.id} card={c} mini />)}
              </div>
            </div>
          )}
        </div>
        <div role="status" aria-atomic="true" className="sr-only turn-announcement">
          {owner && `${tableName(owner)}已出${last?.isBurn ? '烧牌' : ''}${reason || ''}。`}
          {active && !releasing && `轮到${mine ? '你' : tableName(active)}${action}`}
        </div>
        {seatAt(0)}
      </div>
      <div className="table-side" data-side="right">{seatAt(4)}{seatAt(5)}</div>
      {dealMatchId === view.matchId && <OpeningDeal key={dealMatchId} />}
    </section>
  );
}
