import { ArenaEntry } from './ArenaEntry.js';
import { Journey } from './Journey.js';
import { SceneInscription } from '../ThemeSwitch.js';
import { DailyChallenge } from '../Replay/DailyChallenge.js';
import { JoinByCode } from './Invites.js';
import { ReplayDialog } from '../Replay/ReplayDialog.js';
import { Dialog } from '../Dialog.js';
import {
  SERIES_MODES, SERIES_NAMES, type SeriesMode,
  BOT_LEVELS, BOT_LEVEL_NAMES, BOT_TURN_SECONDS, BotTurnSecondsSchema, DEFAULT_BOT_LEVEL,
  RULE_PRESETS, deckSpec, mergeRuleConfig, type BotLevel, type BotTurnSeconds, type RuleConfig, type RuleConfigOverrides, type RoomSummary,
} from '@gouji/shared';
import { ProfileForm } from './ProfileForm.js';
import { CardFan } from './CardFan.js';
import { CourtBook } from '../Hand/CourtBook.js';
import { BookOpen, ChartNoAxesColumn, Trash2, History, Plus, RefreshCw, Sliders, Users, X, FolderOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';

export function LobbyPage({ reading, onOptions }: { reading: boolean; onOptions: (draft: RuleConfig) => void }) {
  const { connected, enteringRoom, playerId, rooms, refreshRooms, createRoom, joinRoom, saves, resume, deleteSave } =
    useGameStore();

  const [invite, setInvite] = useState<string>();
  const [review, setReview] = useState<'history' | 'career'>();
  const [book, setBook] = useState(false);
  const [setup, setSetup] = useState<'solo' | 'room'>();
  const setupTitle = setup === 'solo' ? '单人设置' : '创建房间';
  const [manageSaves, setManageSaves] = useState(false);
  // listSolo returns the latest checkpoint first.
  const latest = saves[0];
  const [privateRoom, setPrivateRoom] = useState(false);
  const [roomName, setRoomName] = useState('周末快乐够级房');
  const [botLevel, setBotLevel] = useState<BotLevel>(() =>
    BOT_LEVELS.find(level => level === localStorage.getItem('gouji_bot_level')) ?? DEFAULT_BOT_LEVEL);
  const [botTurnSeconds, setBotTurnSeconds] = useState(() => {
    const saved = BotTurnSecondsSchema.safeParse(Number(localStorage.getItem('gouji_bot_turn_seconds')));
    return saved.success ? saved.data : BOT_TURN_SECONDS.default;
  });
  const [series, setSeries] = useState<SeriesMode>(() =>
    SERIES_MODES.find(mode => mode === localStorage.getItem('gouji_series')) ?? 'free');
  const [rules, setRules] = useState(RULE_PRESETS[0]!);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const update = (patch: RuleConfigOverrides) => setRules(current => {
    const merged = mergeRuleConfig(current, patch);
    const preset = RULE_PRESETS.find(p => p.id === merged.id);
    return preset && JSON.stringify(preset) === JSON.stringify(merged) ? preset : merged;
  });
  const { total, perSeat, trimCount, trimRank, threes } = deckSpec(rules);
  const handleCreate = (solo = false) => {
    const { deckCount, deckMode, bieSan, wildcard, menPai, endgame, tribute, shaoPai } = rules;
    createRoom(solo ? '单人练牌' : roomName.trim() || '够级房间', rules.id, {
      deckCount, deckMode, bieSan, wildcard, menPai, endgame, tribute, shaoPai,
    }, botLevel, botTurnSeconds, series, solo, !solo && privateRoom);
    localStorage.setItem('gouji_series', series);
    localStorage.setItem('gouji_bot_turn_seconds', String(botTurnSeconds));
    localStorage.setItem('gouji_bot_level', botLevel);
    setSetup(undefined);
  };

  const busy = !connected || enteringRoom;
  const canJoin = (r: RoomSummary) => r.status === 'WAITING' && r.occupiedCount < 6;
  const openTables = rooms.filter(canJoin).sort((a, b) => b.humanCount - a.humanCount);
  const otherTables = rooms.filter(r => !canJoin(r));

  const desk = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!playerId || reading || busy) return;
    const navigate = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
      if (document.querySelector('dialog[open], :popover-open') || !desk.current) return;
      const buttons = Array.from(desk.current.querySelectorAll<HTMLButtonElement>('button:enabled'));
      const index = buttons.findIndex(el => el === document.activeElement);
      if (index < 0 && document.activeElement !== document.body) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = e.key === 'ArrowDown' ? index + 1 : Math.max(0, index) - 1;
        buttons[(next + buttons.length) % buttons.length]?.focus();
      } else if (e.key === 'Enter' && index < 0) {
        e.preventDefault();
        buttons[0]?.click();
      }
    };
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, [playerId, reading, busy]);

  if (!playerId) return <main className="entry"><ProfileForm /></main>;

  return (
    <main className="club-panel lobby-home">
      <SceneInscription />
      {book && <CourtBook close={() => setBook(false)} />}
      {review && <ReplayDialog career={review === 'career'} close={() => setReview(undefined)} />}
      <h1 className="hall-title brush">齐鲁够级<small>牌友大厅</small></h1>
      <section ref={desk} className="solo-desk" aria-label="单人练牌">
        <div className="start-game">
          {latest ? (
            <>
              <button type="button" disabled={busy} className="ink-start brush" onClick={() => resume(latest.roomId)}>
                继续比赛
              </button>
              <button type="button" className="resume-game" disabled={busy} onClick={() => handleCreate(true)}>
                快速开局
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} className="ink-start brush" onClick={() => handleCreate(true)}>
              快速开局
            </button>
          )}
        </div>
        {latest && <div className="recent-game">
          <span>上次 · {latest.stage != null || latest.arena ? latest.name : SERIES_NAMES[latest.series.mode]} · 第 {latest.round} 局</span>
          <button type="button" onClick={() => setManageSaves(true)}><FolderOpen size={16}/>存档 ({saves.length})</button>
        </div>}
        <button type="button" className="solo-options" aria-label="单人设置" onClick={() => setSetup('solo')}>
          <span>{RULE_PRESETS.includes(rules) ? rules.name : '自定义玩法'} · {rules.deckCount} 副</span>
          <span>{BOT_LEVEL_NAMES[botLevel]} AI · {botTurnSeconds} 秒 · {SERIES_NAMES[series]}</span>
          <span><Sliders size={14} />单人设置</span>
        </button>
      </section>

      {manageSaves && <Dialog label="单人存档" onClose={() => setManageSaves(false)}>
        <section className="save-book">
          <header><h2 className="brush">单人存档</h2>
            <button aria-label="关闭存档" onClick={() => setManageSaves(false)}><X size={20}/></button>
          </header>
          {!saves.length && <p>暂无单人存档</p>}
          {saves.map(save => <div key={save.roomId} className="saved-table">
            <div><strong>{(save.stage != null || save.arena) && save.name + " · "}{SERIES_NAMES[save.series.mode]} · 第 {save.round} 局</strong>
              <small>{save.preset} · {BOT_LEVEL_NAMES[save.level]} · {new Date(save.savedAt).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>
            </div>
            <button type="button" disabled={busy} className="secondary" onClick={() => resume(save.roomId)}>继续比赛</button>
            <button type="button" disabled={busy} aria-label="删除存档" onClick={() => {
              if (window.confirm('删除这份单人存档？已完成的对局复盘会保留。')) deleteSave(save.roomId);
            }}><Trash2 size={16}/></button>
          </div>)}
        </section>
      </Dialog>}

      <div className="room-tools">
        <button type="button" disabled={busy} onClick={() => setSetup('room')} className="room-create">
          <Plus size={18} />创建房间
        </button>
        <JoinByCode invite={invite} onChange={setInvite} />
      </div>
      <div className="hall-links">
        <DailyChallenge />
        <nav className="lobby-actions" aria-label="牌友工具">
          <ArenaEntry seconds={botTurnSeconds}/>
          <Journey seconds={botTurnSeconds}/>
          <button type="button" onClick={() => setBook(true)}><BookOpen size={22}/>图鉴</button>
          <button type="button" onClick={() => setReview('career')} aria-label="生涯统计"><ChartNoAxesColumn size={22}/>生涯</button>
          <button type="button" onClick={() => setReview('history')}><History size={22}/>复盘</button>
        </nav>
      </div>

      <div className="room-index">
        <h2>公开牌桌{connected && openTables.length > 0 && ` · ${openTables.length} 桌可入座`}</h2>
        <button type="button" disabled={busy} onClick={refreshRooms} aria-label="刷新公开牌桌" title="刷新">
          <RefreshCw size={15} />
        </button>
      </div>
      <div className="room-list" aria-label="公开房间" role="region" aria-busy={!!enteringRoom}>
        {!connected ? <p className="empty-room" role="status">连接中，稍后更新牌桌</p> : <>
          {openTables.length === 0 && (
            <div className="empty-room col-span-full">
              <CardFan />
              <div className="empty-room-copy">
                <p>{rooms.length ? '暂无可入座的牌桌' : '暂无公开房间'}</p>
                <button type="button" className="empty-room-action" disabled={busy} onClick={() => setSetup('room')}>
                  创建一桌等牌友
                </button>
              </div>
            </div>
          )}
          {openTables.map(r => (
            <PublicTable key={r.roomId} room={r}>
              <div className="public-actions">
                <button type="button" disabled={busy} onClick={() => setInvite(r.roomId)}>选座</button>
                <button type="button" disabled={busy} onClick={() => joinRoom(r.roomId)} className="room-create">加入</button>
              </div>
            </PublicTable>
          ))}
          {otherTables.length > 0 && <details className="other-tables">
            <summary>已满或对局中 · {otherTables.length} 桌</summary>
            {otherTables.map(r => (
              <PublicTable key={r.roomId} room={r}>
                <strong>{r.status === 'WAITING' ? '已满员' : '对局中'}</strong>
              </PublicTable>
            ))}
          </details>}
        </>}
      </div>

      {/* Create Room Modal */}
      {setup && !reading && (
        <Dialog label={setupTitle} onClose={() => setSetup(undefined)}>
          <div className="room-form">
            <div className="flex items-center justify-between gap-1">
              <h2 className="text-xl font-black">{setupTitle}</h2>
              <button type="button" className="room-link-btn py-2 text-xs hover:underline"
                onClick={() => onOptions(rules)}>选项说明</button>
            </div>

            <div className="room-form-body">
              <div className="room-settings">
                {setup === 'room' && <>
                  <div className="room-name">
                    <label htmlFor="roomName" className="mb-1 block text-xs font-semibold">房间名</label>
                    <input
                      type="text"
                      id="roomName" maxLength={32} value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm"
                    />
                  </div>

                  <Choices<boolean> label="可见" value={privateRoom} choices={[[false,'公开大厅'],[true,'私人邀请']]} choose={setPrivateRoom} />
                </>}
                <Choices<SeriesMode> label="赛制" value={series} choices={SERIES_MODES.map(k => [k, SERIES_NAMES[k]])}
                  choose={setSeries} />
                {series === 'points6' && <p className="series-note">六局累计联邦三人积分，同分比胜局，再同分则平局。</p>}
                <Choices<BotLevel> label="AI 等级" value={botLevel}
                  choices={BOT_LEVELS.map(level => [level, BOT_LEVEL_NAMES[level]])}
                  choose={setBotLevel} />
                <Choices<BotTurnSeconds> label="AI 出牌" value={botTurnSeconds}
                  choices={BOT_TURN_SECONDS.choices.map(seconds => [seconds, `${seconds} 秒`])}
                  choose={setBotTurnSeconds} />
              </div>
              <div className="room-settings">
                <label className="block text-xs font-semibold">
                  玩法预设
                  <select aria-label="玩法预设" value={RULE_PRESETS.includes(rules) ? rules.id : ""}
                    onChange={e => setRules(RULE_PRESETS.find(p => p.id === e.target.value)!)}
                    className="mt-1 w-full px-3 py-2 text-sm">
                    {!RULE_PRESETS.includes(rules) && <option disabled value="">自定义 · {rules.name.split("·")[0]}</option>}
                    {RULE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <Choices label="副数" value={rules.deckCount} choices={[[4, '四副'], [6, '六副']]}
                  choose={deckCount => update({ deckCount })} />
                {threes > 0 && <>
                  <Choices label="留 3" value={rules.bieSan.sixThrees} choices={[[true, '每人一张 3'], [false, '全 3']]}
                    choose={sixThrees => update({ bieSan: { sixThrees } })} />
                  <Choices label="留 4" value={rules.deckMode}
                    choices={[['single4', '每人一张 4'], ['full_216', '全 4'], ['no4_192', '去 4']]}
                    choose={deckMode => update({ deckMode })} />
                </>}
                <p aria-live="polite" className="room-summary text-center text-xs">
                  <strong>每人 {perSeat} 张</strong> · 共 {total} 张
                  {!threes && ' · 去 3 去 4'}
                  {trimCount > 0 && ` · 抽掉 ${trimCount} 张 ${trimRank}`}
                </p>
              </div>
              <div className="room-advanced">
                <button
                  type="button"
                  aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
                >
                  <Sliders className="h-3.5 w-3.5" />
                  {showAdvanced ? '收起设置' : '更多设置'}
                </button>

                {showAdvanced && (
                  <div className="room-advanced-panel mt-2.5 grid grid-cols-2 gap-3 p-3 text-xs sm:grid-cols-3">
                    {!!threes && <label><input type="checkbox" checked={rules.bieSan.enabled}
                      onChange={e => update({ bieSan: { enabled: e.target.checked, autoBuyThree: e.target.checked } })} /> 憋三买三</label>}
                    <label><input type="checkbox" checked={rules.wildcard.twoAsWildcard}
                      onChange={e => update({ wildcard: { twoAsWildcard: e.target.checked } })} /> 2 可贴普通牌</label>
                    <label><input type="checkbox" checked={rules.wildcard.doubleBeatsSingleBigJoker}
                      onChange={e => update({ wildcard: { doubleBeatsSingleBigJoker: e.target.checked } })} /> 双大王压单大王</label>
                    <label><input type="checkbox" checked={rules.menPai.enabled}
                      disabled={rules.menPai.condition === 'last_three' && !rules.bieSan.enabled}
                      onChange={e => update({ menPai: { enabled: e.target.checked } })} /> {rules.menPai.condition === 'last_three' ? '单 3 被闷判落' : '闷牌罚贡'}</label>
                    <label><input type="checkbox" checked={rules.endgame.playToFive}
                      onChange={e => update({ endgame: { playToFive: e.target.checked } })} /> 五人定名次</label>
                    <label><input type="checkbox" checked={rules.shaoPai.enabled}
                      onChange={e => update({ shaoPai: { enabled: e.target.checked } })} /> 开点后可烧牌</label>
                    <label><input type="checkbox" checked={rules.tribute.enabled}
                      onChange={e => update({ tribute: { enabled: e.target.checked } })} /> 下局进贡</label>
                    {rules.shaoPai.enabled && <fieldset className="col-span-full grid grid-cols-2 gap-3 border-t pt-2 sm:grid-cols-3">
                      <legend className="pr-2 font-semibold">烧牌细则</legend>
                      {([['burnFirst', '烧牌优先'], ['canBurnTeammate', '联邦优先烧牌'],
                        ['firstHandJieShao', '首手解烧'], ['allowCounterBurn', '反烧']] as const).map(([key, text]) =>
                        <label key={key}><input type="checkbox" checked={rules.shaoPai[key]}
                          onChange={e => update({ shaoPai: { [key]: e.target.checked } })} /> {text}</label>)}
                      {rules.shaoPai.burnFirst
                        ? <span className="col-span-2">先询问烧牌，无需再让牌</span>
                        : <label><input type="checkbox" checked={rules.endgame.allowYield}
                            onChange={e => update({ endgame: { allowYield: e.target.checked } })} /> 允许让牌</label>}
                    </fieldset>}
                  </div>
                )}
              </div>
            </div>
            <div className="room-submit">
              <button
                type="button"
                onClick={() => setSetup(undefined)}
                className="secondary"
              >
                返回
              </button>
              {setup === 'room' && <button type="button" className="secondary" disabled={busy} onClick={() => handleCreate(true)}>单人开局</button>}
              <button
                type="button"
                onClick={() => handleCreate(setup === 'solo')}
                className="gold" disabled={busy}
              >
                {setup === 'solo' ? '单人开局' : '创建房间'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </main>
  );
}

function PublicTable({ room, children }: { room: RoomSummary; children: React.ReactNode }) {
  return <div className="public-room">
    <div className="min-w-0">
      <h3 className="truncate font-bold" title={room.name}>{room.name}</h3>
      <p>{room.presetName} · {SERIES_NAMES[room.seriesMode ?? 'free']} · {BOT_LEVEL_NAMES[room.botLevel]} AI · {room.botTurnSeconds} 秒</p>
    </div>
    <span><Users size={15}/>真人 {room.humanCount}
      {room.occupiedCount < 6 && <b>空位 {6 - room.occupiedCount}</b>}
    </span>
    {children}
  </div>;
}

function Choices<T extends boolean | string | number>({ label, value, choices, choose }: {
  label: string;
  value: T;
  choices: [T, string][];
  choose: (next: T) => void;
}) {
  return <div role="group" aria-label={label} className="flex items-center gap-2 text-xs">
    <span className="w-12 shrink-0 font-semibold">{label}</span>
    <div className="choice-group flex flex-1 gap-1 p-1">
      {choices.map(([key, text]) => <button key={text} type="button" aria-pressed={key === value}
        onClick={() => choose(key)}
        className="choice-btn min-h-9 flex-auto px-2 py-1 font-bold transition">
        {text}
      </button>)}
    </div>
  </div>;
}
