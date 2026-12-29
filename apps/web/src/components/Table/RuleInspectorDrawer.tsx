import { keyLabel } from '@gouji/table/preferences';
import {
  computeRemainingRanks,
  isGuaranteedTopPlay,
  summarizeTableSituation,
} from '@gouji/engine';
import {
  deckLabel,
  QUICK_SIGNAL_IDS,
  QUICK_SIGNALS,
  RANK_DISPLAY,
  type PlayerTableView,
  type RuleConfig,
} from '@gouji/shared';
import { BookOpen, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Dialog } from '../Dialog.js';
import { describeCards } from '../Replay/review.js';
import { GoujiGuide } from '../Rules/GoujiGuide.js';
import { useLedger } from '../ThemeSwitch.js';
import { tableName } from '@gouji/table/tableLabels';

export type DrawerTab = 'rules' | 'ledger' | 'signals';

interface RuleInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  rules: RuleConfig;
  onRead: () => void;
  view?: PlayerTableView;
  initialTab?: DrawerTab;
}

const REASON_LABELS = { LUO: '落贡', DIAN: '点贡', SHAO: '烧贡', MEN: '闷贡' } as const;

export function RuleInspectorDrawer({
  open,
  onClose,
  rules,
  onRead,
  view,
  initialTab = 'rules',
}: RuleInspectorDrawerProps) {
  const { ledger: ledgerEnabled, setLedger } = useLedger();
  const [tab, setTab] = useState<DrawerTab>(() => (!ledgerEnabled && initialTab === 'ledger' ? 'rules' : initialTab));
  const selectedCardIds = useGameStore((s) => s.selectedCardIds);
  const { enterPlay, keys } = useGameStore(s => s.preferences);
  const sendSignal = useGameStore((s) => s.sendSignal);

  useEffect(() => {
    if (open) setTab(view ? (!ledgerEnabled && initialTab === 'ledger' ? 'rules' : initialTab) : 'rules');
  }, [open, initialTab, view, ledgerEnabled]);

  const activeTab: DrawerTab = !ledgerEnabled && tab === 'ledger' ? 'rules' : tab;

  const ledger = useMemo(() => (open && view && ledgerEnabled ? computeRemainingRanks(view) : null), [open, view, ledgerEnabled]);
  const situation = useMemo(() => (open && view && ledgerEnabled ? summarizeTableSituation(view) : null), [open, view, ledgerEnabled]);
  const ironPlay = useMemo(() => {
    if (!open || !view || !ledgerEnabled || !selectedCardIds.length) return false;
    const ids = new Set(selectedCardIds);
    const picked = view.myHand.filter((c) => ids.has(c.id));
    return isGuaranteedTopPlay(view, picked);
  }, [open, view, ledgerEnabled, selectedCardIds]);

  if (!open) return null;

  const seatLabel = (seat: number) =>
    !view ? `${seat + 1}号位` : seat === view.viewerSeat ? '我' : tableName(view.seats[seat]!);

  return (
    <Dialog label={activeTab === 'ledger' ? '牌记与账本' : activeTab === 'signals' ? '快捷语录' : '够级标准'} drawer onClose={onClose}>
      <div className="rule-drawer flex h-full w-full max-w-md flex-col gap-3 overflow-y-auto p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold">
              {activeTab === 'ledger' ? '牌记 · 换牌账' : activeTab === 'signals' ? '快捷语录' : rules.name}
            </h3>
            <p className="text-xs">{deckLabel(rules)}</p>
          </div>
          <button type="button" aria-label="关闭规则" onClick={onClose} className="p-1.5">
            <X className="h-5 w-5" />
          </button>
        </div>

        {view && (
          <nav className="drawer-tabs" aria-label="牌桌案卷栏目">
            <button type="button" aria-pressed={activeTab === 'rules'} onClick={() => setTab('rules')}>
              够级标准
            </button>
            {ledgerEnabled && (
              <button type="button" aria-pressed={activeTab === 'ledger'} onClick={() => setTab('ledger')}>
                牌记·账本
              </button>
            )}
            <button type="button" aria-pressed={activeTab === 'signals'} onClick={() => setTab('signals')}>
              快捷语录
            </button>
          </nav>
        )}

        {activeTab === 'rules' && (
          <>
            <GoujiGuide rules={rules} />
            <button type="button" className="secondary shrink-0" onClick={onRead}>
              <BookOpen size={17} />
              查看完整规则
            </button>
          </>
        )}

        {activeTab === 'ledger' && ledgerEnabled && view && ledger && situation && (
          <div className="ledger-panel flex flex-col gap-3">
            {ironPlay && (
              <div className="ledger-iron" role="status">
                <span className="jinshi-seal advisor-seal" data-unlocked="true" aria-hidden="true">铁</span>
                <div className="ledger-iron-copy">
                  <strong>铁牌 · 无人能压</strong>
                  <span>按当前规则和公开牌面判断</span>
                </div>
              </div>
            )}

            <section className="ledger-section">
              <div className="ledger-head">
                <h4>外余牌记</h4>
                <small>仅计已公开明牌与自己手牌</small>
              </div>
              {ledger.groups.map((group) => (
                <div key={group.id} className="ledger-group">
                  <div className="ledger-group-title">{group.label}</div>
                  <div className="ledger-grid">
                    {group.entries.map((entry) => (
                      <div
                        key={entry.rank}
                        className="ledger-cell"
                        data-empty={entry.outside === 0}
                        data-hot={group.id === 'power' && entry.outside > 0 && entry.outside <= 2}
                      >
                        <span className="ledger-rank">{RANK_DISPLAY[entry.rank]}</span>
                        <strong className="ledger-out">{entry.total === 0 ? '—' : entry.outside}</strong>
                        <small>
                          {entry.total === 0 ? '未设' : `我${entry.mine}·出${entry.played}`}
                        </small>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </section>

            <section className="ledger-section">
              <div className="ledger-head">
                <h4>牌局态势</h4>
                <small>
                  {situation.luanChanActive
                    ? '已进入乱缠'
                    : situation.luanChanRemaining !== null
                      ? `再走 ${situation.luanChanRemaining} 人进乱缠`
                      : '全程按联邦打'}
                </small>
              </div>
              <div className="ledger-facts">
                <span>
                  我方在场 <b>{situation.myTeamActive}</b>/3
                </span>
                <span>
                  敌方在场 <b>{situation.enemyTeamActive}</b>/3
                </span>
                <span>
                  外余王 <b>{situation.outsideJokers}</b> · 2 <b>{situation.outsideTwos}</b>
                </span>
              </div>
              {situation.unopenedSeats.length > 0 && (
                <p className="ledger-note">
                  未开点：{situation.unopenedSeats.map(seatLabel).join('、')}
                </p>
              )}
            </section>

            <section className="ledger-section">
              <div className="ledger-head">
                <h4>开局换牌账</h4>
                <small>买三与进还贡</small>
              </div>
              {!view.buyThreeRecords.length && !view.tributeRecords.length ? (
                <p className="ledger-note">本局开局无买三或进贡记录。</p>
              ) : (
                <ul className="ledger-list">
                  {view.buyThreeRecords.map((b, i) => (
                    <li key={`b-${i}`}>
                      {seatLabel(b.buyer)}{' '}
                      {b.exempted
                        ? '免憋三'
                        : b.seller !== null
                          ? b.paidCard
                            ? `用 ${RANK_DISPLAY[b.paidCard.rank]} 向 ${seatLabel(b.seller)} 买 3`
                            : `获联邦 ${seatLabel(b.seller)} 赠 3`
                          : '补 3'}
                    </li>
                  ))}
                  {view.tributeRecords.map((t, i) => {
                    const retLen = t.returnCount ?? t.returnCards.length;
                    const retText = t.returnCards.length
                      ? `还 ${describeCards(t.returnCards)}`
                      : retLen > 0
                        ? `暗还 ${retLen} 张`
                        : '';
                    return (
                      <li key={`t-${i}`}>
                        {REASON_LABELS[t.reason]}：{seatLabel(t.fromSeat)} → {seatLabel(t.toSeat)}{' '}
                        <b>{describeCards(t.tributeCards)}</b>
                        {retText && <span> · {retText}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {view.currentTrick.history.length > 0 && (
              <section className="ledger-section">
                <div className="ledger-head">
                  <h4>本轮出牌</h4>
                  <small>共 {view.currentTrick.history.length} 手</small>
                </div>
                <ul className="ledger-list">
                  {view.currentTrick.history.map((play, idx) => (
                    <li key={idx}>
                      {seatLabel(play.seat)}：{describeCards(play.cards)}
                      {play.isBurn ? '（烧）' : play.isGouji ? '（够级）' : ''}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <button
              type="button"
              className="secondary ledger-hide-btn shrink-0"
              onClick={() => {
                setLedger(false);
                onClose();
              }}
            >
              隐藏牌记·账本
            </button>
          </div>
        )}

        {activeTab === 'signals' && view && (
          <div className="ledger-panel flex flex-col gap-3">
            <section className="ledger-section">
              <div className="ledger-head">
                <h4>牌桌快捷语录</h4>
                <small>2 秒冷却 · 全桌可见</small>
              </div>
              <div className="signal-grid">
                {QUICK_SIGNAL_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="signal-btn"
                    onClick={() => {
                      sendSignal(id);
                      onClose();
                    }}
                  >
                    {QUICK_SIGNALS[id]}
                  </button>
                ))}
              </div>
            </section>

            <section className="ledger-section">
              <div className="ledger-head">
                <h4>桌面键盘快捷键</h4>
                <small>局内直接生效</small>
              </div>
              <div className="shortcut-grid">
                {ledgerEnabled && <span><kbd>{keyLabel(keys.history)}</kbd> 开关牌记</span>}
                <span><kbd>{keyLabel(keys.hint)}</kbd> 循环提示</span>
                <span><kbd>{keyLabel(keys.gouji)}</kbd> 选够级牌</span>
                <span><kbd>{keyLabel(keys.pass)}</kbd> 过牌</span>
                <span><kbd>{keyLabel(keys.undo)}</kbd> 撤回选牌</span>
                {enterPlay && <span><kbd>{keyLabel(keys.play)}</kbd> 确认出牌</span>}
              </div>
            </section>
          </div>
        )}
      </div>
    </Dialog>
  );
}
