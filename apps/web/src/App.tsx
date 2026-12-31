import { pressure } from '@gouji/table/tableFeel';
import { TableFeel } from './components/Table/TableFeel.js';
import { arenaHud } from '@gouji/shared';
import { TurnGuide } from './components/Table/TurnGuide.js';
import { ThemeSwitch, useEdition, useLedger } from './components/ThemeSwitch.js';
import { SERIES_NAMES, type RuleConfig } from '@gouji/shared';
import { RulesPage } from './components/Rules/RulesPage.js';
import { ClubHeader } from './components/Lobby/ClubHeader.js';
import { BookOpen, LogOut, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { savedSpeech, savedTrack, SoundSettings } from './components/Table/SoundSettings.js';
import { soundEngine } from './audio/soundEngine.js';
import { preloadGameAssets } from './preloadAssets.js';
import { ActionBar } from './components/ActionBar/ActionBar.js';
import { GroupedColumnHand } from './components/Hand/GroupedColumnHand.js';
import { LobbyPage } from './components/Lobby/LobbyPage.js';
import { WaitingRoom } from './components/Lobby/WaitingRoom.js';
import { SettlementModal } from './components/Settlement/SettlementModal.js';
import { SpectatorBar } from './components/Table/SpectatorBar.js';
import { HexTableHUD } from './components/Table/HexTableHUD.js';
import { LatencyBadge } from './components/Table/LatencyBadge.js';
import { RuleInspectorDrawer, type DrawerTab } from './components/Table/RuleInspectorDrawer.js';
import { useTableShortcuts } from './components/Table/useTableShortcuts.js';
import { useGameStore } from './store/useGameStore.js';

const LazyRenewTableShell = lazy(() => import('./experimental/RenewTableShell.js'));

export function App({ largeHand = false, previewControls }: { largeHand?: boolean; previewControls?: ReactNode }) {
  // Hand selection belongs to the controls. A tap should not redraw the table.
  const { edition, setEdition } = useEdition();
  const { ledger: ledgerEnabled } = useLedger();
  const isLargePreview = typeof location !== 'undefined' && (location.pathname ?? '').endsWith('/large.html');
  const isRenew = edition === 'renew' && !isLargePreview;

  useEffect(() => {
    if (!isRenew) return;
    void import('./experimental/RenewTableShell.js');
    const scene = document.documentElement.dataset.scene;
    const validScene =
      scene === 'taishan' || scene === 'laoshan' || scene === 'autumn' || scene === 'snow' ? scene : 'minghu';
    void import('./experimental/pixiAssets.js').then(m => m.ensurePixiAssets(validScene));
  }, [isRenew]);
  const connected = useGameStore(s => s.connected);
  const roomSnapshot = useGameStore(s => s.roomSnapshot);
  const tableView = useGameStore(s => s.tableView);
  const errorMsg = useGameStore(s => s.errorMsg);
  const banners = useGameStore(s => s.banners);
  const muted = useGameStore(s => s.muted);
  const initConnection = useGameStore(s => s.initConnection);
  const toggleMute = useGameStore(s => s.toggleMute);
  const setPaused = useGameStore(s => s.setPaused);
  const leaveRoom = useGameStore(s => s.leaveRoom);
  const saveExit = useGameStore(s => s.saveExit);

  const [drawerTab, setDrawerTab] = useState<DrawerTab | null>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<RuleConfig>();

  // Keep the game socket and profile form alive while reading. A direct
  // request to rules.html also works without a player session.
  function readRules(options?: RuleConfig) {
    setDraft(options ? { ...options, name: `玩法预览 · ${options.name.split('·')[0]}` } : undefined);
    setDrawerTab(null);
    history.pushState({ reading: true }, '', location.protocol === 'file:' ? '#rules' : '/rules.html');
    setReading(true);
  }
  useTableShortcuts({
    view: !isRenew ? tableView : null,
    reading,
    onToggleLedger: ledgerEnabled ? () => setDrawerTab((cur) => (cur === 'ledger' ? null : 'ledger')) : undefined,
  });
  useEffect(() => {
    const sync = () => setReading(history.state?.reading === true);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  useEffect(() => {
    initConnection();
  }, [initConnection]);

  const [musicOff, setMusicOff] = useState(() => localStorage.getItem('gouji_music_off') === '1');
  useEffect(() => {
    soundEngine.setMusicTrack(savedTrack());
    soundEngine.setSpeech(savedSpeech());
    const unlisten = soundEngine.listen(useGameStore.getState().muted);
    void preloadGameAssets(() => soundEngine.warmUp(localStorage.getItem('gouji_music_off') === '1'));
    return unlisten;
  }, []);
  const paused = tableView?.soloPause?.paused;
  const onTable = connected && tableView?.phase === 'PLAYING' && !paused;
  const kind = tableView?.turnSubState.kind;
  const tension = onTable && tableView ? pressure(tableView).amount : 0;
  const deadline = tableView && tableView.turnSubState.actor === tableView.viewerSeat &&
    !tableView.seats[tableView.viewerSeat].trustee ? tableView.deadlineMs : null;
  const prevMusicOff = useRef(musicOff);
  useEffect(() => {
    const toggledOn = prevMusicOff.current && !musicOff;
    prevMusicOff.current = musicOff;
    if (!onTable) {
      soundEngine.setScene('idle', musicOff);
      if (toggledOn) void soundEngine.warmUp(false);
      return;
    }
    const duel = kind === 'GOUJI_OPPONENT' || kind === 'BURN_WINDOW';
    soundEngine.setScene(tension >= .85 ? 'urgent' : duel || tension >= .45 ? 'duel' : 'play', musicOff);
    if (!deadline || !soundEngine.hasMusic || musicOff) return;
    const timer = window.setTimeout(() => soundEngine.setScene('urgent'), Math.max(0, deadline - Date.now() - 10000));
    return () => window.clearTimeout(timer);
  }, [onTable, kind, deadline, musicOff, tension]);

  const series = tableView?.series;
  const scoring = series && (series.mode !== 'free' || tableView!.roundNumber > 1);
  const first = banners.find(b => b.marks.some(m => m.kind === 'head'));
  const burned = first && banners.find(b => b.marks.some(m => m.kind === 'burn' && m.seat === first.marks[0].seat));
  const latestEvent = first && burned ? { ...first, text: first.text + ' · 烧成' } : banners.at(-1);
  const finished = !!tableView?.seats[tableView.viewerSeat].finishRank;

  return (
    <>
      {reading && <RulesPage current={draft ?? roomSnapshot?.rules} showOptions={!!draft}
        inPlay={!!tableView && !finished}
        backLabel={draft ? '返回设置' : tableView ? '返回牌桌' : roomSnapshot ? '返回房间' : '返回大厅'}
        onBack={() => history.back()} />}
      <div hidden={reading} className={`${tableView ? 'game-shell playing' : 'game-shell'}${isRenew ? ' exp-shell' : ''}`}>
        {!tableView && <ClubHeader onRead={() => readRules()} musicOff={musicOff} onMusic={setMusicOff} />}
        {/* Global Error Toast */}
        {errorMsg && (
          <div className="qilu-toast fixed left-1/2 top-4 z-[60] -translate-x-1/2 px-4 py-2 text-sm font-semibold shadow-xl">
            {errorMsg}
          </div>
        )}

        {/* View Router */}
        {!roomSnapshot ? (
          <LobbyPage reading={reading} onOptions={readRules} />
        ) : !tableView ? (
          <WaitingRoom room={roomSnapshot} />
        ) : isRenew ? (
          <Suspense fallback={<div className="table-layout exp-table-layout" />}>
            <LazyRenewTableShell
              roomSnapshot={roomSnapshot}
              tableView={tableView}
              previewControls={previewControls}
              reading={reading}
              musicOff={musicOff}
              setMusicOff={setMusicOff}
              onReadRules={() => readRules()}
              standaloneExp={false}
              onSwitchClassic={() => setEdition('classic')}
            />
          </Suspense>
        ) : (
          <div data-finished={finished} className="table-layout mx-auto flex min-h-dvh w-full flex-col gap-2 p-2 sm:p-4">
            {!reading && <TableFeel view={tableView} />}
            {/* Top Bar */}
            <header className="table-tools">
              <div className="table-identity">
                {roomSnapshot.arena ? <span className="table-score arena-score">{arenaHud(roomSnapshot.arena,tableView.roundNumber)}</span> : scoring ? <span className="table-score" title={SERIES_NAMES[series.mode]}>
                  第{tableView.roundNumber}局 · 甲{(series.mode === 'points6' ? series.points : series.wins).join('∶')}乙
                </span> : <span className="brush text-xl sm:text-2xl">齐鲁够级</span>}
                <span className="hidden truncate text-xs text-slate-400 sm:inline">{roomSnapshot.name}</span>
              </div>
              <div className="table-session">
                {previewControls}
                {tableView.soloPause && (
                  <button type="button" className="solo-pause" aria-label={paused ? '继续' : '暂停'} data-paused={paused} disabled={!connected || tableView.watchSpeed === 'finish'}
                    onClick={() => setPaused(!paused)}>
                    {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
                    <span>{paused ? '继续' : '暂停'}</span>
                  </button>
                )}
                <button type="button" className="rules-link" aria-label="够级标准" title="够级标准" onClick={() => setDrawerTab('rules')}>
                  <BookOpen size={15}/><span>够级标准</span>
                </button>
                {ledgerEnabled && (
                  <button
                    type="button"
                    className="ledger-link hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold"
                    aria-label="牌记"
                    title="外余记牌与开局换牌账 (快捷键 M)"
                    onClick={() => setDrawerTab('ledger')}
                  >
                    牌记
                  </button>
                )}
                <button
                  type="button"
                  data-full-rules title={tableView.rules.name}
                  onClick={() => readRules()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold"
                >
                  规则
                </button>
                {!isLargePreview && (
                  <button
                    type="button"
                    className="edition-table-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold"
                    title="切换到焕新金石木筹牌桌，当前牌局无缝继续"
                    onClick={() => setEdition('renew')}
                  >
                    焕新桌
                  </button>
                )}
              </div>
              <TurnGuide view={tableView} event={latestEvent} />
              <div className="table-preferences">
                <button
                  type="button"
                  className="signal-trigger hidden md:inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold"
                  aria-label="快捷语录"
                  title="牌桌快捷语录与快捷键"
                  onClick={() => setDrawerTab('signals')}
                >
                  语录
                </button>
                <LatencyBadge />
                <ThemeSwitch compact />
                <SoundSettings musicOff={musicOff} onMusic={setMusicOff} />
                <button
                  type="button"
                  onClick={toggleMute}
                  className="p-1.5"
                  title={muted ? '开启声音' : '静音'}
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  disabled={!connected || tableView.watchSpeed === 'finish'}
                  onClick={tableView.canSave ? saveExit : leaveRoom}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {tableView.canSave ? '存档退出' : '退出'}
                </button>
              </div>
            </header>

            {/* 6-Player Hex Table */}
            <HexTableHUD view={tableView} showRemaining={!largeHand} />

            {finished ? (
              <SpectatorBar key={tableView.matchId} view={tableView} />
            ) : (
              <div className="table-controls p-2">
                <ActionBar view={tableView} />
                <GroupedColumnHand view={tableView} large={largeHand} />
              </div>
            )}

            <RuleInspectorDrawer
              onRead={() => { setDrawerTab(null); readRules(); }}
              open={drawerTab !== null}
              initialTab={drawerTab ?? 'rules'}
              onClose={() => setDrawerTab(null)}
              rules={tableView.rules}
              view={tableView}
            />
            {!reading && <SettlementModal view={tableView} />}
          </div>
        )}
      </div>
    </>
  );
}
export default App;
