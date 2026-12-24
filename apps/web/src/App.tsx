import { ThemeSwitch } from './components/ThemeSwitch.js';
import type { RuleConfig } from '@gouji/shared';
import { RulesPage } from './components/Rules/RulesPage.js';
import { ClubHeader } from './components/Lobby/ClubHeader.js';
import { BookOpen, LogOut, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { savedSpeech, savedTrack, SoundSettings } from './components/Table/SoundSettings.js';
import { soundEngine } from './audio/soundEngine.js';
import { ActionBar } from './components/ActionBar/ActionBar.js';
import { GroupedColumnHand } from './components/Hand/GroupedColumnHand.js';
import { LobbyPage } from './components/Lobby/LobbyPage.js';
import { WaitingRoom } from './components/Lobby/WaitingRoom.js';
import { SettlementModal } from './components/Settlement/SettlementModal.js';
import { SpectatorBar } from './components/Table/SpectatorBar.js';
import { HexTableHUD } from './components/Table/HexTableHUD.js';
import { RuleInspectorDrawer } from './components/Table/RuleInspectorDrawer.js';
import { useGameStore } from './store/useGameStore.js';

export function App({ largeHand = false }: { largeHand?: boolean }) {
  const {
    initConnection,
    connected,
    roomSnapshot,
    tableView,
    errorMsg,
    banners,
    muted,
    toggleMute,
    setPaused,
    leaveRoom,
  } = useGameStore();

  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<RuleConfig>();

  // Keep the game socket and profile form alive while reading. A direct
  // request to rules.html also works without a player session.
  function readRules(options?: RuleConfig) {
    setDraft(options ? { ...options, name: `建房预览 · ${options.name.split('·')[0]}` } : undefined);
    setRuleDrawerOpen(false);
    history.pushState({ reading: true }, '', location.protocol === 'file:' ? '#rules' : '/rules.html');
    setReading(true);
  }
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
    return soundEngine.listen(useGameStore.getState().muted);
  }, []);
  const paused = tableView?.soloPause?.paused;
  const onTable = connected && tableView?.phase === 'PLAYING' && !paused;
  const kind = tableView?.turnSubState.kind;
  const deadline = tableView && tableView.turnSubState.actor === tableView.viewerSeat &&
    !tableView.seats[tableView.viewerSeat].trustee ? tableView.deadlineMs : null;
  useEffect(() => {
    if (!onTable) return soundEngine.setScene('idle');
    const duel = kind === 'GOUJI_OPPONENT' || kind === 'BURN_WINDOW';
    soundEngine.setScene(duel ? 'duel' : 'play', musicOff);
    if (!deadline || !soundEngine.hasMusic || musicOff) return;
    const timer = window.setTimeout(() => soundEngine.setScene('urgent'), Math.max(0, deadline - Date.now() - 10000));
    return () => window.clearTimeout(timer);
  }, [onTable, kind, deadline, musicOff]);

  const latestEvent = banners.at(-1);
  const finished = !!tableView?.seats[tableView.viewerSeat].finishRank;

  return (
    <>
      {reading && <RulesPage current={draft ?? roomSnapshot?.rules} showOptions={!!draft}
        inPlay={!!tableView && !finished}
        backLabel={draft ? '返回建房' : tableView ? '返回牌桌' : roomSnapshot ? '返回房间' : '返回大厅'}
        onBack={() => history.back()} />}
      <div hidden={reading} className={tableView ? 'game-shell playing' : 'game-shell'}>
        {!tableView && <ClubHeader onRead={() => readRules()} />}
        {/* Global Error Toast */}
        {errorMsg && (
          <div className="fixed left-1/2 top-4 z-[60] -translate-x-1/2 rounded-xl border border-rose-500/60 bg-rose-950/90 px-4 py-2 text-sm font-semibold text-rose-200 shadow-xl">
            {errorMsg}
          </div>
        )}

        {/* View Router */}
        {!roomSnapshot ? (
          <LobbyPage reading={reading} onOptions={readRules} />
        ) : !tableView ? (
          <WaitingRoom room={roomSnapshot} />
        ) : (
          <div data-finished={finished} className="table-layout mx-auto flex min-h-dvh w-full flex-col gap-2 p-2 sm:p-4">
            {/* Top Bar */}
            <header className="flex items-center justify-between gap-1 rounded-xl border border-slate-700 bg-slate-900/95 px-2 sm:px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="brush text-xl sm:text-2xl">齐鲁够级</span>
                <span className="hidden truncate text-xs text-slate-400 sm:inline">{roomSnapshot.name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                <button
                  type="button"
                  title={tableView.rules.name}
                  onClick={() => readRules()}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-slate-700"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  规则
                </button>
                <ThemeSwitch compact />
                <SoundSettings musicOff={musicOff} onMusic={setMusicOff} />
                <button
                  type="button"
                  onClick={toggleMute}
                  className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                  title={muted ? '开启声音' : '静音'}
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={leaveRoom}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  退出
                </button>
              </div>
            </header>

            <div className="table-events flex gap-2">
              <button type="button" aria-label="够级标准" className="rules-link" onClick={() => setRuleDrawerOpen(true)}>够级标准</button>
              {tableView.soloPause && (
                <button type="button" className="solo-pause" data-paused={paused} disabled={!connected}
                  onClick={() => setPaused(!paused)}>
                  {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
                  {paused ? '继续' : '暂停'}
                </button>
              )}
              <div className="event-line min-w-0 flex-1" data-tone={latestEvent?.tone} role="status">
                {paused ? null : latestEvent?.text}
              </div>
            </div>

            {/* 6-Player Hex Table */}
            <HexTableHUD view={tableView} showRemaining={!largeHand} />

            {finished ? (
              <SpectatorBar key={tableView.matchId} view={tableView} />
            ) : (
              <div className="table-controls rounded-2xl border border-slate-700 bg-slate-900/95 p-2 shadow-xl">
                <ActionBar view={tableView} />
                <GroupedColumnHand view={tableView} large={largeHand} />
              </div>
            )}

            <RuleInspectorDrawer
              onRead={() => readRules()}
              open={ruleDrawerOpen}
              onClose={() => setRuleDrawerOpen(false)}
              rules={tableView.rules}
            />
            {!reading && <SettlementModal view={tableView} />}
          </div>
        )}
      </div>
    </>
  );
}
export default App;
