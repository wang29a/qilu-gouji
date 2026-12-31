import { tributeLedger } from '@gouji/table/tributes';
import { TributeSheet } from './TributeSheet.js';
import { RoundReveal } from '../Table/TableFeel.js';
import { useMotion } from '../ThemeSwitch.js';
import { ArenaPanel, Prizes } from './ArenaPanel.js';
import { RunCoach } from '../Replay/RunCoach.js';
import { Avatar } from '../Avatar.js';
import { useRoundReview } from './RoundReview.js';
import { ACHIEVEMENT_SEAL_GLYPHS } from '../Replay/career.js';
import { settlementHeadline } from '../Replay/review.js';
import { tableName } from '@gouji/table/tableLabels';
import { Dialog } from '../Dialog.js';
import { journeyReward, ACHIEVEMENTS, SERIES_NAMES, RANK_LABELS, type PlayerTableView } from '@gouji/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';

interface SettlementModalProps {
  view: PlayerTableView;
}

type ReviewTrigger = 'dues' | 'moment' | 'decision' | 'replay';

export function SettlementModal({ view }: SettlementModalProps) {
  const { startNextRound, leaveRoom, saveExit, connected, actionState } = useGameStore();
  const review = useRoundReview(view.matchId, !!view.settlement, view.moment);
  const room = useGameStore(s => s.roomSnapshot);
  const [screen,show]=useState<{id:string;page:'reward'|'run'|'dues'}>();
  const arena=room?.arena;
  const bodyRef = useRef<HTMLDivElement>(null);
  const duesRef = useRef<HTMLButtonElement>(null);
  const momentRef = useRef<HTMLButtonElement>(null);
  const decisionRef = useRef<HTMLButtonElement>(null);
  const replayRef = useRef<HTMLButtonElement>(null);
  const savedReturn = useRef<{ matchId: string; scrollTop: number; trigger: ReviewTrigger } | null>(null);
  const wasDialogOpen = useRef(false);

  const s = view.settlement;
  const motion = useMotion();
  const live = useRef<string | undefined>(undefined);
  const [intro, setIntro] = useState(false);
  const dismiss = useCallback(() => setIntro(false), []);
  useLayoutEffect(() => {
    if (view.phase === 'PLAYING') live.current = view.matchId;
    if (!motion || review.dialog || screen || view.phase !== 'ROUND_END') setIntro(false);
    else if (s && live.current === view.matchId) {
      live.current = undefined;
      setIntro(true);
    }
  },[s,view.phase,view.matchId,motion,review.dialog,screen]);
  const showDues=screen?.id===view.matchId && screen.page==='dues';
  const dialogOpen = !!review.dialog || showDues;

  useEffect(() => {
    if (savedReturn.current && savedReturn.current.matchId !== view.matchId) {
      savedReturn.current = null;
    }
  }, [view.matchId]);

  useEffect(() => {
    if (dialogOpen) {
      wasDialogOpen.current = true;
      return;
    }
    if (!wasDialogOpen.current) return;
    wasDialogOpen.current = false;
    const saved = savedReturn.current;
    if (!saved || saved.matchId !== view.matchId) return;
    const restore = () => {
      if (bodyRef.current) bodyRef.current.scrollTop = saved.scrollTop;
      const target = saved.trigger === 'dues' ? duesRef.current : saved.trigger === 'decision'
        ? decisionRef.current
        : saved.trigger === 'moment'
          ? momentRef.current
          : replayRef.current;
      target?.focus({ preventScroll: true });
      if (bodyRef.current) bodyRef.current.scrollTop = saved.scrollTop;
    };
    restore();
    const raf = window.requestAnimationFrame(restore);
    return () => window.cancelAnimationFrame(raf);
  }, [dialogOpen, view.matchId]);

  if (!s || view.phase !== 'ROUND_END') return null;

  if (review.dialog) return review.dialog;
  if (arena && screen?.id===view.matchId) {
    const back=()=>show(undefined);
    if (screen.page==='reward' && arena.pending) return <Dialog label="守擂有赏" onClose={back}>
      <Prizes a={arena} take={prize=>{startNextRound(prize);back();}} back={back}/>
    </Dialog>;
    if (screen.page==='run' && !arena.lights) return <Dialog label="全程教练" onClose={back}>
      <div className="review-shell"><RunCoach ids={arena.replays} back={back}/></div>
    </Dialog>;
  }
  const moment = review.moment;
  const decision = review.decision;
  const myTeam = view.seats[view.viewerSeat].team;
  const series = view.series;
  const complete = series?.result != null || arena?.lights===0;
  const roundWon = s.winningTeam === myTeam;
  const canContinue = connected && actionState !== 'syncing';
  const rankSums = [0, 0];
  for (const rank of s.rankings) rankSums[rank.team] += rank.finishRank;
  if (showDues) return <TributeSheet view={view} complete={complete} arena={!!arena}
    avatars={room?.seats.map(s=>s.avatar??s.seat) ?? []} back={()=>show(undefined)}/>;
  const {pay:myDue,receive:myReceipts}=tributeLedger(view,'dues');
  const net = series ? series.netA * (myTeam === 0 ? 1 : -1) : 0;
  const headline = settlementHeadline(view);
  const connectedHumans = room?.seats.filter(p => p.playerId !== null && !p.isBot && p.connected) ?? [];
  const multiHuman = connectedHumans.length >= 2;
  const myReady = multiHuman && !!room?.seats[view.viewerSeat]?.ready;
  const readyCount = multiHuman ? connectedHumans.filter(p => p.ready).length : 0;
  const nextLabel = arena ? !arena.lights?'全程教练':arena.pending?'选择奖励':'下一擂' : complete ? '再赛一场' : series?.mode === 'free' ? '再来一局' : '下一局';
  const nextButtonText = myReady
    ? `已准备 (${readyCount}/${connectedHumans.length})`
    : multiHuman && readyCount > 0
      ? `${nextLabel} (${readyCount}/${connectedHumans.length})`
      : nextLabel;

  const openFrom = (trigger: ReviewTrigger, open: () => void) => {
    savedReturn.current = {
      matchId: view.matchId,
      scrollTop: bodyRef.current?.scrollTop ?? 0,
      trigger,
    };
    open();
  };

  return (
    <Dialog label="本局战报">
      <div className="round-report max-h-[92dvh] w-full max-w-2xl flex flex-col p-4 sm:p-6">
        {intro && <RoundReveal view={view} avatars={room?.seats.map(p => p.avatar ?? p.seat) ?? []} dismiss={dismiss}/>}
        <div ref={bodyRef} className="report-body" inert={intro}>
          <div className="report-title flex items-center justify-between border-b pb-4">
            <div className="flex items-center gap-3">
              <div
                data-round-won={roundWon}
                className={roundWon ? 'text-amber-400' : 'text-slate-400'}
              >
                <span className="seal-glyph" aria-hidden="true">{roundWon ? '胜' : '局'}</span>
              </div>
              <div>
                <h2 className="text-base sm:text-xl font-black">
                  {headline.main}
                </h2>
                {room?.stage != null && <p className="mt-1 text-sm">{room.name}
                  {complete && ' · ' + journeyReward(room.stage, series?.result === myTeam)}</p>}
                {headline.seriesLine && (
                  <p className="mt-0.5 text-xs font-semibold">{headline.seriesLine}</p>
                )}
                {s.rankings.length === 6 && <p className="mt-1 text-xs">名次和小者胜 · 我方 {rankSums[myTeam]}，对方 {rankSums[1 - myTeam]}</p>}
                {view.rules.tribute.enabled && s.nextTributes.length>0 && (
                  <button ref={duesRef} type="button" className="tribute-open" aria-haspopup="dialog"
                    aria-label={complete?'本局计贡':'下局贡单'}
                    onClick={()=>openFrom('dues',()=>show({id:view.matchId,page:'dues'}))}>
                    {complete?'本局计贡':myDue||myReceipts?'下局贡牌 · 我'+
                      [myDue>0 && `应交 ${myDue} 张`,myReceipts>0 && `应收 ${myReceipts} 张`].filter(Boolean).join('、'):'下局贡单'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="report-ranks mt-3">
            {[myTeam, 1 - myTeam].map(team => <section key={team} data-mine={team === myTeam}>
              <h3>{team === myTeam ? '我方联邦' : '对方联邦'}<small>{team === 0 ? '甲' : '乙'}</small></h3>
              {s.rankings.filter(r => r.team === team).sort((a,b) => a.finishRank - b.finishRank).map(r => {
                const seat = view.seats[r.seat];
                const name = tableName(seat);
                const facts = [view.rules.kaiDian.enabled && (r.openedPoint ? '已开点' : seat.forfeitedPoint ? '弃点' : '未开点'),
                  r.shaoCount > 0 && '烧成×' + r.shaoCount, r.wasBurnedCount > 0 && '被烧×' + r.wasBurnedCount, r.wasMened && '被闷'];
                return <div className="result-seat" style={{ "--place": r.finishRank } as React.CSSProperties} key={r.seat} data-me={r.seat === view.viewerSeat}>
                  <Avatar id={room?.seats[r.seat]?.avatar ?? r.seat}/>
                  <div><b title={seat.nickname}>{r.seat === view.viewerSeat && name !== '我' ? '我 · ' : ''}{name}</b>
                    <small>{facts.filter(Boolean).join(' · ')}</small></div>
                  <strong data-first={r.finishRank === 1}>{RANK_LABELS[r.finishRank]}</strong>
                  <span>{r.scoreDelta > 0 ? '+' : ''}{r.scoreDelta}</span>
                </div>;
              })}
            </section>)}
          </div>

          {arena && <ArenaPanel a={arena}/>}
          {series && <section className="scorecard" aria-label="累计战报">
            <div>
              <strong>{!complete && !arena && SERIES_NAMES[series.mode] + ' · '}第 {s.roundNumber} 局</strong>
              {series.streak >= 2 && <span>{series.lastWinner === myTeam ? '我方' : '对方'} {series.streak} 连胜</span>}
            </div>
            <div className="score-teams">
              {([myTeam, 1 - myTeam] as const).map(team => <div key={team} data-mine={team === myTeam}>
                <span>{team === 0 ? '甲' : '乙'}联邦{team === myTeam && ' · 我方'}</span>
                <strong>{series.mode === 'points6' ? series.points[team] + ' 分' : series.wins[team] + ' 胜'}</strong>
                <span>{series.mode === 'points6' ? series.wins[team] + ' 胜' : '累计 ' + series.points[team] + ' 分'}</span>
              </div>)}
            </div>
            {view.rules.tribute.enabled && <div>累计净贡 {net > 0 ? '+' : ''}{net} 张
              <small>{complete ? '按应贡统计 · 新比赛清零' : '按应贡统计，未扣抗贡'}</small>
            </div>}
          </section>}

          {review.badges.length > 0 && (
            <div className="report-achievements" aria-label="本局达成成就">
              <div className="report-badge-list">
                {review.badges.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="report-badge-chip"
                    title={ACHIEVEMENTS[key][1]}
                    onClick={() => openFrom('replay', () => review.show())}
                  >
                    <span className="jinshi-seal jinshi-seal-sm" data-unlocked="true" aria-hidden="true">
                      {ACHIEVEMENT_SEAL_GLYPHS[key]}
                    </span>
                    <b>{ACHIEVEMENTS[key][0]}</b>
                  </button>
                ))}
              </div>
            </div>
          )}

          {review.coach && <button type="button" className="report-moment w-full" onClick={review.coach.open}>
            <strong>私人教练</strong><span>{review.coach.count == null ? '比较两种走法' : review.coach.count ? '本局精选 '+review.coach.count+' 手' : '本局没有可比较的手动决策'}</span><b>查看 ›</b>
          </button>}
          {(moment || decision) && <div className="report-moments">
            {moment && <button ref={momentRef} type="button" className="report-moment" onClick={() => openFrom('moment', () => review.show(moment.index))}>
              <strong>关键一手</strong><span>{moment.text}</span><b>第 {moment.index} 步 ›</b>
            </button>}
            {decision && <div className="report-decision">
              <div><strong>我的决策</strong><span>{decision.text}</span></div>
              <button ref={decisionRef} type="button" className="secondary" onClick={() => openFrom('decision', () => review.tryDecision(decision.stepIndex))}>换一手试试</button>
            </div>}
          </div>}
        </div>
        <div className="report-actions">
          <button ref={replayRef} type="button" onClick={() => openFrom('replay', () => review.show())} className="secondary">本局复盘</button>
          <button
            type="button"
            disabled={!canContinue}
            onClick={view.canSave ? saveExit : leaveRoom}
            className="secondary"
          >
            {view.canSave ? '存档退出' : '返回大厅'}
          </button>
          <button
            type="button"
            disabled={!canContinue || myReady}
            onClick={()=>arena && (!arena.lights||arena.pending)
              ?show({id:view.matchId,page:arena.pending?'reward':'run'}):startNextRound()}
            className="gold"
          >
            {canContinue ? nextButtonText : connected ? '同步中' : '重连中'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
