import { TableFeel } from '../components/Table/TableFeel.js';
import { arenaHud } from '@gouji/shared';
import { SERIES_NAMES, type PlayerTableView, type RoomSnapshot } from '@gouji/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LobbySettings } from '../components/Lobby/LobbySettings.js';
import { Dialog } from '../components/Dialog.js';
import { BookOpen, ChartNoAxesColumn, Menu, MessagesSquare, ScrollText, Settings } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.js';
import { ActionBar } from '../components/ActionBar/ActionBar.js';
import { SettlementModal } from '../components/Settlement/SettlementModal.js';
import { ExchangeButton } from '../components/Settlement/TributeSheet.js';
import { LatencyBadge } from '../components/Table/LatencyBadge.js';
import { RuleInspectorDrawer, type DrawerTab } from '../components/Table/RuleInspectorDrawer.js';
import { SoundSettings } from '../components/Table/SoundSettings.js';
import { SpectatorBar } from '../components/Table/SpectatorBar.js';
import { goujiLabel, handPrompt, tableName, turnCue } from '@gouji/table/tableLabels';
import { useTableShortcuts } from '../components/Table/useTableShortcuts.js';
import { ThemeSwitch, useLedger } from '../components/ThemeSwitch.js';
import { useGameStore } from '../store/useGameStore.js';
import { PixiTableStage } from './PixiTableStage.js';
import { getHandSelectionMeta } from './tableLayers.js';

/**
 * Qilu woodblock & bronze-fret micro-glyphs (rectilinear carved strokes replacing Lucide icons).
 */
export function ExpGlyph({ kind }: { kind: 'book' | 'redeal' | 'undo' | 'sound' | 'muted' | 'exit' | 'pause' | 'play' }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {kind === 'book' && (
        <>
          <path d="M2.5 2.5h11v11h-11z" />
          <path d="M6 2.5v11M8.5 5.5h2.5M8.5 8.5h2.5" />
        </>
      )}
      {kind === 'redeal' && (
        <>
          <path d="M12.5 5.5V3H4.5L3 4.5v7L4.5 13h7l1.5-1.5V9" />
          <path d="M10.5 3l2 2-2 2" />
        </>
      )}
      {kind === 'undo' && (
        <>
          <path d="M6 4.5L3 7.5l3 3" />
          <path d="M3.5 7.5h7.5l2 2v3H8" />
        </>
      )}
      {kind === 'sound' && (
        <>
          <path d="M2.5 6h2.8L8.5 3.2v9.6L5.3 10H2.5z" />
          <path d="M11 5.5l1.5 1.5v2L11 10.5M13 3.5l1.5 1.5v6L13 12.5" />
        </>
      )}
      {kind === 'muted' && (
        <>
          <path d="M2.5 6h2.8L8.5 3.2v9.6L5.3 10H2.5z" />
          <path d="M11 5.5l3 5M14 5.5l-3 5" />
        </>
      )}
      {kind === 'exit' && (
        <>
          <path d="M9.5 3H3v10h6.5" />
          <path d="M7 8h6M10.8 5.5L13.3 8l-2.5 2.5" />
        </>
      )}
      {kind === 'pause' && (
        <>
          <path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth="1.8" />
        </>
      )}
      {kind === 'play' && <path d="M5 3.5l7.5 4.5L5 12.5z" fill="currentColor" stroke="none" />}
    </svg>
  );
}

export interface RenewTableShellProps {
  roomSnapshot: RoomSnapshot;
  tableView: PlayerTableView;
  previewControls?: ReactNode;
  reading: boolean;
  musicOff: boolean;
  setMusicOff: (off: boolean) => void;
  onReadRules: () => void;
  standaloneExp?: boolean;
  onSwitchClassic?: () => void;
}

export default function RenewTableShell({
  roomSnapshot,
  tableView,
  previewControls,
  reading,
  musicOff,
  setMusicOff,
  onReadRules,
  standaloneExp = false,
  onSwitchClassic,
}: RenewTableShellProps) {
  const connected = useGameStore(s => s.connected);
  const ready = useGameStore(s => s.connected && s.actionState === 'ready');
  const muted = useGameStore(s => s.muted);
  const selectedCardIds = useGameStore(s => s.selectedCardIds);
  const setSelectedCardIds = useGameStore(s => s.setSelectedCardIds);
  const clearSelection = useGameStore(s => s.clearSelection);
  const toggleMute = useGameStore(s => s.toggleMute);
  const setPaused = useGameStore(s => s.setPaused);
  const leaveRoom = useGameStore(s => s.leaveRoom);
  const saveExit = useGameStore(s => s.saveExit);

  const [drawerTab, setDrawerTab] = useState<DrawerTab | null>(null);

  const undoStackRef = useRef<number[][]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const turnKey = `${tableView.matchId}:${tableView.phase}:${tableView.viewerSeat}:${tableView.turnSubState.actor === tableView.viewerSeat}:${tableView.myHand.map(c => c.id).join(',')}`;
  useEffect(() => {
    undoStackRef.current = [];
    setUndoCount(0);
  }, [turnKey]);

  const pushUndo = useCallback((prevIds: number[]) => {
    const stack = undoStackRef.current;
    const top = stack[stack.length - 1];
    if (top && top.length === prevIds.length && top.every((v, i) => v === prevIds[i])) return;
    stack.push([...prevIds]);
    if (stack.length > 14) stack.shift();
    setUndoCount(stack.length);
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    const prev = stack.pop();
    if (!prev) return;
    setUndoCount(stack.length);
    setSelectedCardIds(prev);
  }, [setSelectedCardIds]);

  const { ledger: ledgerEnabled } = useLedger();
  useTableShortcuts({
    view: tableView,
    reading,
    onToggleLedger: ledgerEnabled ? () => setDrawerTab((cur) => (cur === 'ledger' ? null : 'ledger')) : undefined,
    onUndo: handleUndo,
    onPushUndo: pushUndo,
  });

  const isStoryDemo = standaloneExp && typeof location !== 'undefined' && new URLSearchParams(location.search).has('story');
  const isTableDemo =
    standaloneExp && typeof location !== 'undefined' && new URLSearchParams(location.search).has('table') && !isStoryDemo;
  const isSixDeckDemo = isTableDemo && new URLSearchParams(location.search).get('decks') === '6';
  const isFixtureMode = isTableDemo || isStoryDemo || roomSnapshot.roomId === 'exp-preview';
  const formalSwitchLabel = !isFixtureMode ? '正式桌·续局' : isStoryDemo ? '正式桌·同帧' : '正式桌·初局';
  const formalSwitchTitle = !isFixtureMode
    ? '切换到正式牌桌，接着当前同一局继续打'
    : isStoryDemo
      ? '切换到正式牌桌对照当前同一牌例帧'
      : '固定牌例为本地独立演算，切到正式牌桌将从该牌例开局对照';

  const paused = tableView.soloPause?.paused;
  const [preferencesOpen, showPreferences] = useState(false);
  const [localMenu, setLocalMenu] = useState(false);
  const replayAfterResume = useRef<string | null>(null);
  const canPause = !!tableView.soloPause && !isFixtureMode;
  const menuOpen = (canPause ? paused && !tableView.soloPause?.peek : localMenu) &&
    !reading && !drawerTab && tableView.phase !== 'ROUND_END';
  const closeMenu = () => {
    setLocalMenu(false);
    if (paused) setPaused(false);
  };
  const replay = () => {
    window.__expTable?.triggerDeal();
    soundEngine.playDeal();
  };
  useEffect(() => {
    if (paused || !replayAfterResume.current) return;
    if (replayAfterResume.current === tableView.matchId) replay();
    replayAfterResume.current = null;
  }, [paused, tableView.matchId]);
  useEffect(() => { setLocalMenu(false); }, [tableView.matchId]);
  useEffect(() => { if (!paused) showPreferences(false); }, [paused]);
  const opening = tableView.turnSubState.actor === tableView.viewerSeat && tableView.turnSubState.mustPlayFour;
  const series = tableView.series;
  const scoring = series && (series.mode !== 'free' || tableView.roundNumber > 1);
  const finished = !!tableView.seats[tableView.viewerSeat].finishRank;

  const meta = useMemo(() => finished ? null : getHandSelectionMeta(tableView), [tableView, finished]);
  const selectedSet = new Set(selectedCardIds);
  const selectedCards = tableView.myHand.filter(c => selectedSet.has(c.id));
  const forfeiting = !!meta?.mayForfeit && selectedCards.some(c => c.rank === '4');
  const showGoujiQuick =
    tableView.phase === 'PLAYING' &&
    !opening &&
    !forfeiting &&
    !!meta?.firstGouji &&
    (tableView.allowedActions.includes('PLAY_CARDS') || tableView.allowedActions.includes('BURN_PLAY'));
  const showUndoQuick = !opening && undoCount > 0;
  const showClearQuick = !opening && selectedCardIds.length > 0;
  const prompt = !finished && handPrompt(tableView, selectedCards);
  const hasHandQuickTools = !paused && (showGoujiQuick || showUndoQuick || showClearQuick || prompt);
  const lastTrickPlay = tableView.currentTrick.lastPlay ?? tableView.currentTrick.uncontestedBurn;
  const lastTrickOwner = tableView.phase === 'PLAYING' && lastTrickPlay ? tableView.seats[lastTrickPlay.seat] : undefined;
  const lastTrickReason = lastTrickPlay?.isGouji && goujiLabel(lastTrickPlay.cards, tableView.rules);
  const liveTurnCue = turnCue(tableView);

  return (
    <div data-finished={finished} className="table-layout exp-table-layout">
      {!reading && !menuOpen && !drawerTab && <TableFeel view={tableView} />}
      <PixiTableStage view={tableView} onPushUndo={pushUndo} />
      {(tableView.phase==='TRIBUTING' || tableView.phase==='RETURNING_TRIB') &&
        <ExchangeButton key={tableView.matchId} view={tableView} canvas/>}

      <header className="table-tools exp-tools">
        <div className="table-identity">
          {roomSnapshot.arena ? <span className="table-score arena-score">{arenaHud(roomSnapshot.arena,tableView.roundNumber)}</span> : scoring ? (
            <span className="table-score" title={SERIES_NAMES[series.mode]}>
              第{tableView.roundNumber}局 · 甲{(series.mode === 'points6' ? series.points : series.wins).join('∶')}乙
            </span>
          ) : (
            <span className="exp-title-colophon">
              <span className="brush text-xl sm:text-2xl">齐鲁够级</span>
              <i className="exp-title-seal" aria-hidden="true">弈</i>
            </span>
          )}
        </div>
        <div className="table-session">
          {previewControls || <span className="exp-round">{scoring ? tableView.rules.name : '第 ' + tableView.roundNumber + ' 局'}</span>}
        </div>
        <div className="table-preferences">
          <button
            type="button"
            onClick={toggleMute}
            className="exp-mute-btn p-1.5"
            title={muted ? '开启声音' : '静音'}
            aria-label={muted ? '开启声音' : '静音'}
          >
            <ExpGlyph kind={muted ? 'muted' : 'sound'} />
          </button>
          <button type="button" className="exp-menu-trigger" aria-haspopup="dialog"
            aria-label={canPause ? '暂停' : '菜单'} disabled={canPause && (!connected || tableView.watchSpeed === 'finish')}
            onClick={() => canPause ? setPaused(true) : setLocalMenu(true)}>
            {canPause ? <ExpGlyph kind="pause" /> : <Menu size={16} />}
            {canPause ? '暂停' : '菜单'}
          </button>
        </div>
      </header>
      {menuOpen && paused && preferencesOpen && (
        <LobbySettings musicOff={musicOff} onMusic={setMusicOff} onRead={onReadRules} onClose={() => showPreferences(false)} />
      )}
      {menuOpen && !(paused && preferencesOpen) && (
        <Dialog label={paused ? '牌局暂停' : '牌桌菜单'} onClose={closeMenu}>
          <section className="exp-pause">
            <h2>{paused ? '牌局暂停' : '牌桌菜单'}</h2>
            <p>第 {tableView.roundNumber} 局　·　{tableView.rules.name}</p>
            {!canPause && !isFixtureMode && <p className="exp-online">联机对局仍在继续</p>}
            <div className="exp-pause-grid">
              {paused ? <>
                <button type="button" className="exp-continue" onClick={closeMenu} disabled={!connected}>
                  <ExpGlyph kind="play" />继续对局
                </button>
                <button type="button" onClick={() => showPreferences(true)}><Settings size={17} />设置</button>
              </> : <>
                <ThemeSwitch compact />
                <SoundSettings musicOff={musicOff} onMusic={setMusicOff} />
              </>}
              <button type="button" className="rules-link" onClick={() => setDrawerTab('rules')}>
                <BookOpen size={17} />够级标准
              </button>
              <button type="button" data-full-rules onClick={onReadRules}><ScrollText size={17} />玩法规则</button>
              {!paused && <button type="button" className="signal-trigger" onClick={() => setDrawerTab('signals')}>
                <MessagesSquare size={17} />快捷语录
              </button>}
              {!finished && (
                <button type="button" className="exp-redeal-btn" aria-label="重发牌" title="重播发牌动画，手牌不变"
                  onClick={() => {
                    if (paused) replayAfterResume.current = tableView.matchId;
                    else replay();
                    closeMenu();
                  }}>
                  <ExpGlyph kind="redeal" />重播发牌
                </button>
              )}
              {ledgerEnabled && <button type="button" className="ledger-link" onClick={() => setDrawerTab('ledger')}>
                <ChartNoAxesColumn size={17} />牌记
              </button>}
            </div>
            <div className="exp-pause-links">
              <LatencyBadge />
              {isTableDemo && (
                <a
                  className="exp-deck-link"
                  href={isSixDeckDemo ? '/experimental.html?table' : '/experimental.html?table&decks=6'}
                  title={isSixDeckDemo ? '切换四副牌体验' : '切换六副牌 48 张体验'}
                >
                  {isSixDeckDemo ? '四副' : '六副'}
                </a>
              )}
              {onSwitchClassic ? (
                <button
                  type="button"
                  className="exp-formal-link"
                  onClick={onSwitchClassic}
                  title={standaloneExp ? formalSwitchTitle : '切回经典牌桌，当前牌局无缝继续'}
                >
                  {standaloneExp ? formalSwitchLabel : '经典桌'}
                </button>
              ) : standaloneExp ? (
                <a
                  className="exp-formal-link"
                  href="/"
                  title={formalSwitchTitle}
                >
                  {formalSwitchLabel}
                </a>
              ) : null}
            </div>
            <footer>
              <button type="button" className="exp-exit-btn" disabled={!connected || tableView.watchSpeed === 'finish'}
                onClick={tableView.canSave ? saveExit : leaveRoom}>
                <ExpGlyph kind="exit" />{tableView.canSave ? '存档退出' : '退出'}
              </button>
              {!paused && <button type="button" className="exp-continue" onClick={closeMenu}>
                <ExpGlyph kind="play" />返回牌桌
              </button>}
            </footer>
          </section>
        </Dialog>
      )}

      {finished ? (
        <div className="exp-spectator-dock">
          <SpectatorBar key={tableView.matchId} view={tableView} />
        </div>
      ) : (
        <div className="table-controls exp-controls" data-has-sel={selectedCardIds.length > 0}>
          <ActionBar view={tableView} onPushUndo={pushUndo} />
          {hasHandQuickTools && (
            <div className="hand-toolbar exp-hand-toolbar flex items-center justify-end text-xs" inert={!ready}>
              {prompt && <span className="hand-decision" title={prompt} data-risk={forfeiting}>{prompt}</span>}
              <div className="flex shrink-0 items-center gap-2">
                {showGoujiQuick && (
                  <button
                    type="button"
                    onClick={() => {
                      pushUndo(selectedCardIds);
                      setSelectedCardIds(meta!.firstGouji!.map(c => c.id));
                    }}
                    className="exp-gouji-btn rounded px-2.5 py-1 font-medium"
                  >
                    选够级牌
                  </button>
                )}
                {showUndoQuick && (
                  <button
                    type="button"
                    aria-label="撤回选牌"
                    onClick={handleUndo}
                    className="exp-undo-btn inline-flex items-center gap-1 rounded px-2 py-1"
                  >
                    <ExpGlyph kind="undo" />
                    <span>撤回</span>
                  </button>
                )}
                {showClearQuick && (
                  <button
                    type="button"
                    onClick={() => {
                      pushUndo(selectedCardIds);
                      clearSelection();
                    }}
                    className="rounded px-2.5 py-1"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <RuleInspectorDrawer
        onRead={() => {
          setDrawerTab(null);
          onReadRules();
        }}
        open={drawerTab !== null}
        initialTab={drawerTab ?? 'rules'}
        onClose={() => { setDrawerTab(null); setLocalMenu(false); }}
        rules={tableView.rules}
        view={tableView}
      />
      <div role="status" aria-atomic="true" className="sr-only turn-announcement">
        {lastTrickOwner && `${tableName(lastTrickOwner)}已出${lastTrickPlay?.isBurn ? '烧牌' : ''}${lastTrickReason || ''}。`}
        {liveTurnCue && liveTurnCue.text}
      </div>
      {!reading && <SettlementModal view={tableView} />}
    </div>
  );
}
