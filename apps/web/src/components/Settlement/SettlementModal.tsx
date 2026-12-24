import { useState } from 'react';
import { ReplayDialog } from '../Replay/ReplayDialog.js';
import { tableName } from '../Table/tableLabels.js';
import { Dialog } from '../Dialog.js';
import { RANK_LABELS, type PlayerTableView } from '@gouji/shared';
import { Trophy } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore.js';

interface SettlementModalProps {
  view: PlayerTableView;
}

export function SettlementModal({ view }: SettlementModalProps) {
  const { startNextRound, leaveRoom } = useGameStore();
  const [review, setReview] = useState(false);
  const s = view.settlement;
  if (!s || view.phase !== 'ROUND_END') return null;

  if (review) return <ReplayDialog matchId={view.matchId} close={() => setReview(false)} />;
  const myTeam = view.seats[view.viewerSeat].team;
  const didWin = s.winningTeam === myTeam;

  return (
    <Dialog label="本局战报">
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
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
                第 {s.roundNumber} 局 · {s.winningTeam === 0 ? '甲联邦' : '乙联邦'} 胜
              </h2>
            </div>
          </div>
        </div>

        <div className="mt-3">
          <table className="rankings w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-2">名次</th>
                <th className="py-2">玩家</th>
                <th className="py-2">联邦</th>
                <th className="py-2">开点</th>
                <th className="py-2">烧牌 / 闷牌</th>
                <th className="py-2 text-right">积分</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {s.rankings.map((r) => (
                <tr key={r.seat} className={r.seat === view.viewerSeat ? 'bg-amber-500/10' : ''}>
                  <td className="py-2 font-bold text-amber-300">{RANK_LABELS[r.finishRank]}</td>
                  <td className="max-w-32 truncate py-2 font-medium text-slate-100">{tableName(view.seats[r.seat])}</td>
                  <td className="py-2 text-xs text-slate-300">
                    {r.team === 0 ? '甲联邦' : '乙联邦'}
                  </td>
                  <td className="py-2 text-xs">
                    {r.openedPoint ? (
                      <span className="text-emerald-400">已开</span>
                    ) : (
                      <span className="text-rose-400">{view.seats[r.seat].forfeitedPoint ? '弃点' : '未开'}</span>
                    )}
                  </td>
                  <td className="py-2 text-xs text-slate-300">
                    {r.shaoCount > 0 && <span className="mr-1 text-orange-400">烧×{r.shaoCount}</span>}
                    {r.wasBurnedCount > 0 && (
                      <span className="mr-1 text-rose-400">被烧×{r.wasBurnedCount}</span>
                    )}
                    {r.wasMened && <span className="text-purple-400">被闷</span>}
                    {r.shaoCount === 0 && r.wasBurnedCount === 0 && !r.wasMened && '-'}
                  </td>
                  <td
                    className={`py-2 text-right font-bold ${
                      r.scoreDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {r.scoreDelta >= 0 ? `+${r.scoreDelta}` : r.scoreDelta}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {s.nextTributes.length > 0 && (
          <div className="mt-4 rounded-xl bg-slate-800/70 p-3 text-xs text-slate-300">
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

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => setReview(true)} className="secondary">本局复盘</button>
          <button
            type="button"
            onClick={leaveRoom}
            className="secondary"
          >
            返回大厅
          </button>
          <button
            type="button"
            onClick={startNextRound}
            className="gold"
          >
            再来一局
          </button>
        </div>
      </div>
    </Dialog>
  );
}
