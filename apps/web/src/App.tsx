import { TurnGuide } from './components/Table/TurnGuide.js';
import { ThemeSwitch } from './components/ThemeSwitch.js';
import { SERIES_NAMES, type RuleConfig } from '@gouji/shared';
import { RulesPage } from './components/Rules/RulesPage.js';
import { ClubHeader } from './components/Lobby/ClubHeader.js';
import { BookOpen, LogOut, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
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

export function App({ largeHand = false, previewControls }: { largeHand?: boolean; previewControls?: ReactNode }) {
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
    leaveRoom, saveExit,
  } = useGameStore();

  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<RuleConfig>();

  // Keep the game socket and profile form alive while reading. A direct
  // request to rules.html also works without a player session.
  function readRules(options?: RuleConfig) {
    setDraft(options ? { ...options, name: `玩法预览 · ${options.name.split('·')[0]}` } : undefined);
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
            <header className="table-tools">
              <div className="table-identity">
                {scoring ? <span className="table-score" title={SERIES_NAMES[series.mode]}>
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
                <button type="button" className="rules-link" aria-label="够级标准" title="够级标准" onClick={() => setRuleDrawerOpen(true)}>
                  <BookOpen size={15}/><span>够级标准</span>
                </button>
                <button
                  type="button"
                  data-full-rules title={tableView.rules.name}
                  onClick={() => readRules()}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-slate-700"
                >
                  规则
                </button>
              </div>
              <TurnGuide view={tableView} event={latestEvent} />
              <div className="table-preferences">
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
                  disabled={!connected || tableView.watchSpeed === 'finish'}
                  onClick={tableView.canSave ? saveExit : leaveRoom}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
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
              <div className="table-controls rounded-2xl border border-slate-700 bg-slate-900/95 p-2 shadow-xl">
                <ActionBar view={tableView} />
                <GroupedColumnHand view={tableView} large={largeHand} />
              </div>
            )}

            <RuleInspectorDrawer
              onRead={() => { setRuleDrawerOpen(false); readRules(); }}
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
