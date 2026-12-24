import { Avatar } from '../Avatar.js';
import { useRoundReview } from './RoundReview.js';
import { tableName } from '../Table/tableLabels.js';
import { Dialog } from '../Dialog.js';
import { SERIES_NAMES, RANK_LABELS, type PlayerTableView } from '@gouji/shared';
import { Trophy } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore.js';

interface SettlementModalProps {
  view: PlayerTableView;
}

export function SettlementModal({ view }: SettlementModalProps) {
  const { startNextRound, leaveRoom, saveExit, connected } = useGameStore();
  const review = useRoundReview(view.matchId, !!view.settlement);
  const room = useGameStore(s => s.roomSnapshot);
  const s = view.settlement;
  if (!s || view.phase !== 'ROUND_END') return null;

  if (review.dialog) return review.dialog;
  const moment = review.moment;
  const myTeam = view.seats[view.viewerSeat].team;
  const series = view.series;
  const complete = series?.result != null;
  const didWin = (series?.result ?? s.winningTeam) === myTeam;
  const net = series ? series.netA * (myTeam === 0 ? 1 : -1) : 0;
  const title = series?.result === 'draw' ? '全场平局' : series?.result === 0 ? '甲联邦夺冠' : '乙联邦夺冠';

  return (
    <Dialog label="本局战报">
      <div className="round-report max-h-[92dvh] w-full max-w-2xl flex flex-col rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-6 shadow-2xl">
        <div className="report-body">
          <div className="report-title flex items-center justify-between border-b border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div
                className={`rounded-xl p-2.5 ${
                  didWin ? 'bg-amber-500/20 text-amber-400' : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Trophy className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base sm:text-xl font-black text-white">
                  {complete ? <>{title}<br/><small>第 {s.roundNumber} 局 · </small></> : '第 ' + s.roundNumber + ' 局 · '}{s.winningTeam === 0 ? '甲联邦' : '乙联邦'}胜
                </h2>
              </div>
            </div>
          </div>

          {series && <section className="scorecard" aria-label="累计战报">
            <div><strong>{SERIES_NAMES[series.mode]}</strong><span>{series.streak >= 2
              ? (series.lastWinner === 0 ? '甲' : '乙') + '联邦 ' + series.streak + ' 连胜'
              : '已赛 ' + s.roundNumber + ' 局'}</span></div>
            <div className="score-teams">
              {([0, 1] as const).map(team => <div key={team} data-mine={team === myTeam}>
                <span>{team === 0 ? '甲' : '乙'}联邦{team === myTeam && ' · 我方'}</span>
                <strong>{series.mode === 'points6' ? series.points[team] + ' 分' : series.wins[team] + ' 胜'}</strong>
                <span>{series.mode === 'points6' ? series.wins[team] + ' 胜' : series.points[team] + ' 分'}</span>
              </div>)}
            </div>
            {view.rules.tribute.enabled && <div>我方累计净贡 {net > 0 ? '+' : ''}{net} 张
              <small>{complete ? '按应贡统计 · 新比赛清零' : '按应贡统计，未扣抗贡'}</small>
            </div>}
          </section>}

          {moment && <button className="report-moment" onClick={() => review.show(moment.index)}>
            <strong>关键一手</strong><span>{moment.text}</span><b>第 {moment.index} 步 ›</b>
          </button>}
          <div className="report-ranks mt-3">
            {[myTeam, 1 - myTeam].map(team => <section key={team}>
              <h3>{team === myTeam ? '我方联邦' : '对方联邦'}<small>{team === 0 ? '甲' : '乙'}</small></h3>
              {s.rankings.filter(r => r.team === team).sort((a,b) => a.finishRank - b.finishRank).map(r => {
                const seat = view.seats[r.seat];
                const facts = [view.rules.kaiDian.enabled && (r.openedPoint ? '已开点' : seat.forfeitedPoint ? '弃点' : '未开点'),
                  r.shaoCount > 0 && '烧成×' + r.shaoCount, r.wasBurnedCount > 0 && '被烧×' + r.wasBurnedCount, r.wasMened && '被闷'];
                return <div className="result-seat" key={r.seat} data-me={r.seat === view.viewerSeat}>
                  <Avatar id={room?.seats[r.seat]?.avatar ?? r.seat}/>
                  <div><b title={seat.nickname}>{r.seat === view.viewerSeat ? '我 · ' : ''}{tableName(seat)}</b>
                    <small>{facts.filter(Boolean).join(' · ')}</small></div>
                  <strong data-first={r.finishRank === 1}>{RANK_LABELS[r.finishRank]}</strong>
                  <span>{r.scoreDelta >= 0 ? '+' : ''}{r.scoreDelta}</span>
                </div>;
              })}
            </section>)}
          </div>


          {!complete && s.nextTributes.length > 0 && (
            <div className="report-dues mt-4 rounded-xl bg-slate-800/70 p-3 text-xs text-slate-300">
              <div className="mb-1 font-bold text-amber-300">下局应贡 · 王和 2 交完即止</div>
              <div className="flex flex-wrap gap-2">
                {s.nextTributes.map((t, idx) => (
                  <span key={idx} className="break-all rounded bg-slate-900 px-2 py-1">
                    {tableName(view.seats[t.fromSeat])} → {tableName(view.seats[t.toSeat])} · {({ LUO: '落', DIAN: '点', SHAO: '烧', MEN: '闷' })[t.reason]}贡×{t.count}
                  </span>
                ))}
              </div>
            </div>
          )}

        </div>
        <div className="report-actions">
          <button type="button" onClick={() => review.show()} className="secondary">本局复盘</button>
          <button
            type="button"
            disabled={!connected}
            onClick={view.canSave ? saveExit : leaveRoom}
            className="secondary"
          >
            {view.canSave ? '存档退出' : '返回大厅'}
          </button>
          <button
            type="button"
            disabled={!connected}
            onClick={startNextRound}
            className="gold"
          >
            {complete ? '再赛一场' : series?.mode === 'free' ? '再来一局' : '下一局'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
