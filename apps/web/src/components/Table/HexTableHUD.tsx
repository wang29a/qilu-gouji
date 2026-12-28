import { InkWord } from './calligraphy.js';
import { InkSweep } from './InkSweep.js';
import { useMotion } from '../ThemeSwitch.js';
import { inkWords, seatInk } from '@gouji/table/ink';
import { BotMark } from '../BotMark.js';
import { RANK_LABELS, type PlayerTableView, type PublicSeatState } from '@gouji/shared';
import { ArrowUp, Crosshair, Shield, Swords, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { TrickHistory } from './TrickHistory.js';
import { turnCue, goujiLabel, showPointLabels, tableName } from '@gouji/table/tableLabels';
import { useTableMotion } from './useTableMotion.js';
import { TableSurface, EmptyTrick } from './TableSurface.js';
import { TableScenery } from './TableScenery.js';
import { OpeningDeal } from './OpeningDeal.js';
import { Avatar } from '../Avatar.js';
import { CardTile } from '../Hand/CardTile.js';

const positions = [
  { label: '自己', icon: UserRound, color: 'text-emerald-200' },
  { label: '敌方', icon: Swords, color: 'text-orange-200' },
  { label: '联邦', icon: Shield, color: 'text-sky-200' },
  { label: '对头', icon: Crosshair, color: 'text-rose-300' },
];

export function computeFreshBannerId(
  id: number | undefined,
  motion: boolean,
  mutedRef: { current: number | undefined }
): number | undefined {
  if (!motion) {
    mutedRef.current = id;
    return undefined;
  }
  if (!id || id === mutedRef.current) return undefined;
  return id;
}

function useFreshMarks(motion: boolean) {
  const banners = useGameStore(s => s.banners);
  const id = banners[0]?.id;
  const mutedId = useRef<number | undefined>(id);
  const freshId = computeFreshBannerId(id, motion, mutedId);
  if (!freshId) return null;
  return { id: freshId, marks: banners.flatMap(b => b.marks) };
}

type FreshMarks = ReturnType<typeof useFreshMarks>;
function SeatEffect({ seat, fresh }: { seat: number; fresh: FreshMarks }) {
  if (!fresh) return null;
  const { id, marks } = fresh;
  const cue = seatInk(marks, seat);
  if (!cue) return null;
  return <span key={id} aria-hidden className="seat-effect" data-effect={cue.main}>
    <b><InkWord kind={cue.main}/></b>{cue.seal && <small>{inkWords[cue.seal]}</small>}
  </span>;
}

function SeatAvatar({ seat }: { seat: number }) {
  const avatar = useGameStore(state => state.roomSnapshot?.seats[seat]?.avatar ?? seat);
  return <Avatar id={avatar} />;
}

// Only the clock ticks. A new deadline mounts with its own time immediately.
function SeatClock({ deadline }: { deadline: number }) {
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  useEffect(() => {
    let timer: number | undefined;
    function update() {
      window.clearTimeout(timer);
      const remaining = Math.max(0, deadline - Date.now());
      setSeconds(Math.ceil(remaining / 1000));
      if (remaining > 0) timer = window.setTimeout(update, remaining % 1000 || 1000);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline]);
  return <span className="seat-clock" data-urgent={seconds <= 10}>{seconds}s</span>;
}

function SeatCard({ cue, fresh, signalText, seat, offset, active, deadline, side, showRemaining, showPoint, solo, played }: {
  cue?: string;
  fresh: FreshMarks;
  signalText?: string;
  played: boolean;
  solo: boolean;
  showPoint: boolean;
  showRemaining: boolean;
  side?: 'attack' | 'defend';
  seat: PublicSeatState;
  offset: number;
  active: boolean;
  deadline: number | null;
}) {
  const { label, icon: Icon, color } = positions[Math.min(offset, 6 - offset)]!;
  const pointLabel = seat.forfeitedPoint ? '已弃点' : seat.openedPoint ? '已开点' : '未开点';
  const rank = seat.finishRank;
  const nickname = tableName(seat);
  const selfResponse = !offset && !active && (seat.lastActionLabel === '过' || seat.lastActionLabel === '让牌');
  const status = [
    !rank && seat.burningActive && '烧牌中',
    !rank && offset !== 0 && seat.trustee && '托管',
    !rank && seat.exemptBieSan && '免憋',
  ].filter(Boolean).join(' · ');

  return (
    <article className="player-seat" data-seat={offset} data-active={active} data-duel={side} data-played={played} data-burning={seat.burningActive || undefined}>
      <SeatAvatar seat={seat.seat} />
      <SeatEffect fresh={fresh} seat={seat.seat} />
      {rank && (
        <span className="finish-badge" data-finish={rank}>
          {RANK_LABELS[rank]}
        </span>
      )}
      <span className="pass-mark" aria-hidden="true">{seat.lastActionLabel === '让牌' ? '让牌' : '过'}</span>
      {signalText && <span className="seat-signal" role="status">{signalText}</span>}
      {cue && <span className="duel-flag">{cue}</span>}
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
      {active && deadline === null && (seat.isBot || seat.trustee || !seat.connected) && (
        <span className="thinking" aria-label="思考中" role="img"><BotMark player={seat}/><i /><i /><i /></span>
      )}
      {active && deadline !== null && <SeatClock key={deadline} deadline={deadline} />}
      {status && <span className="seat-status text-[11px] text-emerald-200">{status}</span>}
    </article>
  );
}

// Only the spotlight changes when a flight starts or lands. Keep the same
// children so the two animation updates don't render all six seats again.
function TableFrame({ view, motion, asking, duel, owner, actor, children }: {
  view: PlayerTableView;
  motion: boolean;
  asking: boolean;
  duel: boolean;
  owner?: number;
  actor?: number;
  children: ReactNode;
}) {
  const seq = useGameStore(state => state.seq);
  const { table, releasing } = useTableMotion(view, seq, motion);
  return (
    <section ref={table} className="felt-table" data-motion={motion && view.phase === 'PLAYING'}
      data-asking={asking} data-dueling={duel} data-focus={releasing ? owner : actor}
      data-releasing={releasing} aria-label="六人牌桌">
      {children}
    </section>
  );
}

export function HexTableHUD({ view, showRemaining = true }: { view: PlayerTableView; showRemaining?: boolean }) {
  const dealMatchId = useGameStore(state => state.dealMatchId);
  const seatSignal = useGameStore(state => state.seatSignal);
  const motion = useMotion() && !view.soloPause?.paused && (view.watchSpeed ?? 1) === 1;
  const fresh = useFreshMarks(motion);
  const brush = fresh?.marks.find(m => m.kind === 'counter' || m.kind === 'start');
  const { actor, kind } = view.turnSubState;
  const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
  // Passing, yielding and pausing can change the actor without changing the cards.
  const owner = view.phase === 'PLAYING' && last ? view.seats[last.seat] : undefined;
  const active = view.phase === 'PLAYING' && !view.soloPause?.paused && actor !== null ? view.seats[actor] : undefined;
  const place = (seat: number) => (seat - view.viewerSeat + 6) % 6;
  const turn = turnCue(view);
  const duel = !!active && kind === 'GOUJI_OPPONENT';
  const asking = !!active && kind === 'BURN_WINDOW';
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
    const cue = side === 'attack' ? '出击' : side === 'defend' ? (owner?.burningActive ? '可解烧' : '应战')
      : asking && seat.seat === actor ? (owner?.burningActive ? '待反烧' : '待烧')
      : kind === 'GOUJI_YIELDED' && active?.seat === seat.seat ? '接牌' : undefined;
    return (
      <div className="seat-place" data-place={offset}>
        <SeatCard seat={seat} offset={offset} played={seat.seat === owner?.seat}
          active={active?.seat === seat.seat} fresh={fresh}
          signalText={seatSignal?.seat === seat.seat ? seatSignal.text : undefined}
          cue={cue} deadline={view.deadlineMs} side={side}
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
    <TableFrame view={view} motion={motion} asking={asking} duel={duel}
      owner={owner && place(owner.seat)} actor={active && place(active.seat)}>
      <TableScenery />
      <TableSurface />
      <div className="table-side" data-side="left">{seatAt(2)}{seatAt(1)}</div>
      <div className="table-center">
        {seatAt(3)}
        <div className="trick">
          {!last && view.phase === 'PLAYING' && <EmptyTrick />}
          {view.phase === 'TRIBUTING' && <strong>{view.allowedActions.includes('SUBMIT_TRIBUTE') ? '进贡 · 大王、小王、2' : '等待进贡'}</strong>}
          {view.phase === 'RETURNING_TRIB' && <strong>{view.allowedActions.includes('RETURN_TRIBUTE') ? '选小牌还贡' : '等待还贡'}</strong>}
          {last && owner && (
            <div className="current-play" role="group" data-owner={place(owner.seat)}
              aria-label={`${tableName(owner)}已出，第${history.length || 1}手`}>
              {brush?.seat === owner.seat && last.isBurn && <InkSweep key={fresh?.id} counter={brush.kind === 'counter'}/>}
              <div className="trick-cards" key={playKey}
                style={{ '--count': last.cards.length } as CSSProperties}
                data-play={last.isBurn ? 'burn' : last.isGouji ? 'gouji' : 'normal'}>
                {last.cards.map(c => <CardTile key={c.id} card={c} mini />)}
              </div>
              <div className="play-owner" aria-hidden="true" title={tableName(owner)}>
                <SeatAvatar seat={owner.seat} />
                <span className="truncate">{owner.seat === view.viewerSeat ? '我' : tableName(owner)}</span>
                {owner.seat !== view.viewerSeat && <ArrowUp strokeWidth={3} />}
              </div>
            </div>
          )}
        </div>
        <div role="status" aria-atomic="true" className="sr-only turn-announcement">
          {owner && `${tableName(owner)}已出${last?.isBurn ? '烧牌' : ''}${reason || ''}。`}
          {turn && turn.text}
        </div>
        {seatAt(0)}
      </div>
      <div className="table-side" data-side="right">{seatAt(4)}{seatAt(5)}</div>
      {motion && dealMatchId === view.matchId && <OpeningDeal key={dealMatchId} />}
    </TableFrame>
  );
}
