import { tablePreferences, type TablePreferences } from '@gouji/table/preferences';
import { restoredHandIds } from '@gouji/table/handPresentation';
import { marksFor, type InkMark } from '@gouji/table/ink';
import type {
  Arena, ArenaMode, ArenaPrize, ArenaRecords, BotLevel,
  BotTurnSeconds,
  C2SMessage,
  GameAction,
  PlayerTableView,
  PublicGameEvent,
  QuickSignalId,
  RoomSnapshot, RoomPreview,
  RoomSummary,
  RuleConfigOverrides,
  S2CMessage,
  SeatIndex,
  SoloSummary,
  SeriesMode,
  WatchSpeed,
} from '@gouji/shared';
import { create } from 'zustand';
import { suggestedTribute } from '@gouji/engine';
import { AVATAR_COUNT, QUICK_SIGNALS, RANK_LABELS } from '@gouji/shared';
import { tableName } from '@gouji/table/tableLabels';
import { soundEngine } from '../audio/soundEngine.js';
import { WsClient } from '../network/wsClient.js';

interface BannerItem {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'fire' | 'success';
  marks: InkMark[];
}

interface GameStoreState {
  preferences: TablePreferences;
  updatePreferences: (patch: Partial<TablePreferences>) => void;
  pendingPlay?: Extract<GameAction, { type: 'PLAY_CARDS' }>;
  requestPlay: (action: Extract<GameAction, { type: 'PLAY_CARDS' }>) => void;
  finishPlay: (confirm: boolean) => void;
  exitLobby: () => void;
  connected: boolean;
  actionState: 'ready' | 'sending' | 'syncing';
  latencyMs: number | null;
  playerId: string | null;
  nickname: string;
  avatar: number;
  token: string | null;
  rooms: RoomSummary[];
  enteringRoom: boolean;
  preview?: { roomId: string; preview: RoomPreview | null };
  inspectRoom: (roomId: string | null) => void;
  answerSwap: (id: string, accept: boolean) => void;
  cleared: number;
  saves: SoloSummary[];
  arenaDay?: string;
  arenaRecords: ArenaRecords;
  lastArenas: Partial<Record<ArenaMode,Arena>>;
  roomSnapshot: RoomSnapshot | null;
  tableView: PlayerTableView | null;
  dealMatchId: string | null;
  seq: number;
  selectedCardIds: number[];
  errorMsg: string | null;
  banners: BannerItem[];
  seatSignal: { id: number; seat: SeatIndex; text: string } | null;
  muted: boolean;

  initConnection: () => void;
  loginGuest: (nickname: string, avatar: number) => void;
  refreshRooms: () => void;
  createRoom: (name: string, presetId: string, overrides?: RuleConfigOverrides, botLevel?: BotLevel, botTurnSeconds?: BotTurnSeconds, seriesMode?: SeriesMode, solo?: boolean, privateRoom?: boolean, stage?: number, arena?:ArenaMode) => void;
  saveExit: () => void;
  resume: (roomId: string) => void;
  deleteSave: (roomId: string) => void;
  setWatchSpeed: (speed: WatchSpeed | 'finish') => void;
  joinRoom: (roomId: string, preferredSeat?: SeatIndex) => void;
  leaveRoom: () => void;
  swapSeat: (targetSeat: SeatIndex) => void;
  fillBots: () => void;
  releaseBot: (targetSeat: SeatIndex, botId: string) => void;
  setReady: (ready: boolean) => void;
  startNextRound: (prize?:ArenaPrize) => void;
  sendGameAction: (action: GameAction) => void;
  toggleTrustee: (enabled: boolean) => void;
  setPaused: (paused: boolean, source?: 'peek') => void;
  sendSignal: (signalId: QuickSignalId) => void;

  toggleCardSelection: (cardId: number) => void;
  setSelectedCardIds: (ids: number[]) => void;
  clearSelection: () => void;
  clearError: () => void;
  toggleMute: () => void;
}

let wsClient: WsClient | null = null;
let bannerSeq = 1;

// Keep draft ids in this tab only. Never persist an action or its confirmation.
const handKey = (roomId: string) => 'gouji_hand_' + roomId;
function keepHand({ playerId, roomSnapshot: room, tableView: view, seq, selectedCardIds: ids }: GameStoreState) {
  if (!playerId || !room || !view?.soloPause || !view.canSave) return;
  try {
    const key = handKey(room.roomId);
    if (!ids.length) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({playerId,matchId:view.matchId,seq,ids}));
  } catch { /* Unavailable browser storage must not block a pause or save. */ }
}

function recoverHand({playerId,roomSnapshot:room}: GameStoreState, view: PlayerTableView, seq: number) {
  if (!playerId || !room || !view.soloPause || !view.canSave) return;
  try {
    const key = handKey(room.roomId);
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    const saved = JSON.parse(raw);
    if (saved?.playerId === playerId && saved.matchId === view.matchId) return restoredHandIds(view,seq,saved);
  } catch { /* Ignore a damaged draft and keep the normal preselection. */ }
}

function clearedRoom() {
  return { pendingPlay: undefined, actionState: 'ready' as const, enteringRoom: false, preview: undefined, roomSnapshot: null, tableView: null, dealMatchId: null, selectedCardIds: [], banners: [], seatSignal: null, seq: 0 };
}

// The waiting room also uses server deadlines. Anchor both kinds of countdown
// to receipt of the snapshot, including when a player joins halfway through.
function timedRoom(room: RoomSnapshot, latencyMs: number | null): RoomSnapshot {
  if (room.serverTimeMs === undefined) return room;
  const skew = Date.now() - room.serverTimeMs - Math.round((latencyMs ?? 0) / 2);
  return {
    ...room,
    swap: room.swap?.expiresAtMs ? { ...room.swap, expiresAtMs: room.swap.expiresAtMs + skew } : room.swap,
    seats: room.seats.map(s => s.reservedUntilMs ? { ...s, reservedUntilMs: s.reservedUntilMs + skew } : s),
  };
}

// All table clocks, including Pixi and the music cue, use local time. Translate
// once at receipt so a phone's clock offset doesn't change the turn budget.
function timedView(msg: Extract<S2CMessage, { type: 'game:view_sync' }>, latencyMs: number | null) {
  const { view, serverTimeMs } = msg;
  if (view.deadlineMs === null || serverTimeMs === undefined) return view;
  const now = Date.now();
  const skew = now - serverTimeMs - Math.round((latencyMs ?? 0) / 2);
  if (Math.abs(skew) < 250) return view;
  return { ...view, deadlineMs: Math.max(now, view.deadlineMs + skew) };
}

const PREFERENCES_KEY = 'gouji_table_preferences';
const EXITED_LOBBY = 'gouji_exited_lobby';
function savedPreferences() {
  try {
    return tablePreferences(JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? '{}'));
  } catch {
    return tablePreferences();
  }
}

const initialPreferences = savedPreferences();
soundEngine.setLevels(initialPreferences.volume, initialPreferences.animationRate);

const STORAGE_TOKEN_KEY = 'gouji_guest_token';
const STORAGE_NICK_KEY = 'gouji_guest_nickname';
const STORAGE_AVATAR_KEY = 'gouji_guest_avatar';

function savedAvatar(): number {
  const raw = Number.parseInt(localStorage.getItem(STORAGE_AVATAR_KEY) ?? '', 10);
  return Number.isInteger(raw) && raw >= 0 && raw < AVATAR_COUNT ? raw : 0;
}

function eventToBanner(ev: PublicGameEvent, view: PlayerTableView | null): Omit<BannerItem, 'id' | 'marks'> | null {
  const nameOf = (s: SeatIndex) => view ? tableName(view.seats[s]) : `${s + 1}号位`;
  switch (ev.type) {
    case 'MEN_EXECUTED':
      return { text: `${nameOf(ev.victim)} 被 ${nameOf(ev.bySeat)} 闷住`, tone: 'warn' };
    case 'POINT_FORFEITED':
      return { text: `${nameOf(ev.seat)} 发 4 弃点`, tone: 'warn' };
    case 'POINT_OPENED':
      return { text: `${nameOf(ev.seat)} 开点`, tone: 'success' };
    case 'BURN_BROKEN':
      return { text: `${nameOf(ev.bySeat)} 解烧`, tone: 'success' };
    case 'BURN_STARTED':
      return { text: `${nameOf(ev.burner)} ${ev.counter ? '反烧' : '抢烧'} ${nameOf(ev.target)}`, tone: 'fire' };
    case 'BURN_SUCCEEDED':
      return { text: `${nameOf(ev.burner)} 烧成`, tone: 'success' };
    case 'BURN_FAILED':
      return { text: `${nameOf(ev.burner)} 烧漏，${ev.penalty === 'instant_big_luo' ? '判大落' : '罚烧贡'}`, tone: 'fire' };
    case 'LUAN_CHAN_STARTED':
      return { text: `进入乱缠`, tone: 'warn' };
    case 'JIE_FENG':
      return { text: `${nameOf(ev.seat)} 接风`, tone: 'info' };
    case 'PLAYER_FINISHED_RANK':
      return { text: `${nameOf(ev.seat)} · ${RANK_LABELS[ev.rank]}`, tone: 'success' };
    case 'ROUND_ENDED':
      return { text: `${ev.winningTeam === 0 ? '甲联邦' : '乙联邦'} 获胜`, tone: 'success' };
    default:
      return null;
  }
}

export function turnBanners(events: PublicGameEvent[], view: PlayerTableView): BannerItem[] {
  return events.flatMap(ev => {
    const entry = eventToBanner(ev, view);
    return entry ? [{ ...entry, id: bannerSeq++, marks: marksFor(ev) }] : [];
  });
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  connected: false,
  actionState: 'ready',
  latencyMs: null,
  playerId: null,
  nickname: localStorage.getItem(STORAGE_NICK_KEY) ?? '',
  avatar: savedAvatar(),
  token: localStorage.getItem(STORAGE_TOKEN_KEY),
  rooms: [],
  enteringRoom: false,
  cleared: 0, saves: [], arenaRecords: {}, lastArenas:{},
  roomSnapshot: null,
  tableView: null,
  dealMatchId: null,
  seq: 0,
  selectedCardIds: [],
  errorMsg: null,
  banners: [],
  seatSignal: null,
  muted: localStorage.getItem('gouji_muted') === '1',

  preferences: initialPreferences,
  updatePreferences: patch => {
    const preferences = tablePreferences({ ...get().preferences, ...patch });
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    soundEngine.setLevels(preferences.volume, preferences.animationRate);
    set({ preferences });
  },
  requestPlay: action => {
    const state = get();
    if (state.pendingPlay || !state.connected || state.actionState !== 'ready' || state.tableView?.soloPause?.paused) return;
    if (state.preferences.confirmPlay) set({ pendingPlay: action });
    else state.sendGameAction(action);
  },
  finishPlay: confirm => {
    const { pendingPlay, sendGameAction } = get();
    set({ pendingPlay: undefined });
    if (pendingPlay && confirm) sendGameAction(pendingPlay);
  },
  exitLobby: () => {
    if (get().roomSnapshot || get().enteringRoom || !get().playerId) return;
    // Keep the guest token for next time. Reconnect without authenticating
    // until the visitor explicitly chooses to enter on this tab.
    sessionStorage.setItem(EXITED_LOBBY, '1');
    wsClient?.disconnect();
    set({ ...clearedRoom(), playerId: null, rooms: [], cleared: 0, saves: [], arenaRecords:{}, lastArenas:{}, arenaDay:undefined, errorMsg: null, connected: false, latencyMs: null });
    wsClient?.connect();
  },

  initConnection: () => {
    if (wsClient) return;
    // Events carry the count. The matching view arrives next with the revealed ranks.
    let pending: Extract<S2CMessage, { type: 'game:events' }> | undefined;
    const pauseInBackground = () => {
      const { connected, actionState, tableView: view, setPaused } = get();
      keepHand(get());
      if (!connected || actionState === 'syncing' || !view?.soloPause || view.watchSpeed === 'finish') return;
      if (!view.soloPause.paused || view.soloPause.peek) setPaused(true);
    };
    wsClient = new WsClient(
      (msg: S2CMessage) => {
        switch (msg.type) {
          case 'auth:ok':
            if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(EXITED_LOBBY);
            pending = undefined;
            localStorage.setItem(STORAGE_TOKEN_KEY, msg.token);
            localStorage.setItem(STORAGE_NICK_KEY, msg.nickname);
            localStorage.setItem(STORAGE_AVATAR_KEY, String(msg.avatar ?? 0));
            set({
              ...(msg.activeRoomId === get().roomSnapshot?.roomId ? {} : clearedRoom()),
              playerId: msg.playerId,
              nickname: msg.nickname,
              avatar: msg.avatar ?? 0,
              token: msg.token,
            });
            break;

          case 'lobby:saves':
            set({ saves:msg.saves, cleared:msg.cleared ?? 0, arenaRecords:msg.records ?? {}, lastArenas:msg.lastArenas ?? {}, arenaDay:msg.day });
            break;
          case 'lobby:preview':
            if (!get().roomSnapshot) set({ preview: msg });
            break;
          case 'lobby:rooms':
            set({ rooms: msg.rooms });
            break;

          case 'room:snapshot':
            if (location.hash.startsWith('#room=')) history.replaceState(history.state, '', location.pathname + location.search);
            set({ roomSnapshot: timedRoom(msg.room, get().latencyMs), preview: undefined, enteringRoom: false });
            break;

          case 'room:left':
            pending = undefined;
            soundEngine.stopTurn();
            set(clearedRoom());
            break;

          case 'game:view_sync': {
            const validIds = new Set(msg.view.myHand.map((c) => c.id));
            const before = get();
            if (before.tableView?.matchId === msg.view.matchId && msg.seq < before.seq) {
              pending = undefined;
              break;
            }
            // A reconnect can also have seq 0, but only a fresh deal carries ROUND_STARTED.
            const started = pending?.seq === 0 && pending.events.some(e =>
              e.type === 'ROUND_STARTED' && e.roundNumber === msg.view.roundNumber);
            const dealMatchId = before.preferences.openingDeal && msg.seq === 0 && !msg.view.soloPause?.paused &&
              (started || before.dealMatchId === msg.view.matchId) ? msg.view.matchId : null;
            // Wait for the matching public ranks before playing either the impact or the voice.
            const sameMatch = before.tableView?.matchId === msg.view.matchId;
            const paired = sameMatch && pending?.seq === msg.seq && msg.seq > before.seq;
            const live = !msg.view.soloPause?.paused && (msg.view.watchSpeed ?? 1) === 1 &&
              msg.view.phase === 'PLAYING' && !document.hidden;
            const continuous = paired && msg.seq === before.seq + 1 && live;
            const finished = paired && msg.view.phase === 'ROUND_END' && before.tableView?.phase === 'PLAYING' &&
              pending?.events.some(e => e.type === 'ROUND_ENDED');
            if (!sameMatch || msg.view.soloPause?.paused || (msg.view.watchSpeed ?? 1) !== 1 ||
                (msg.seq !== before.seq && !continuous)) soundEngine.stopTurn();
            if (started && dealMatchId && dealMatchId !== before.dealMatchId) soundEngine.playDeal();
            if (pending && (continuous || finished)) {
              const counter = before.tableView?.turnSubState.kind === 'GOUJI_OPPONENT';
              soundEngine.playEvents(pending.events, counter, msg.view, before.tableView ?? undefined);
              if (continuous) soundEngine.speakTurn(msg.view, msg.seq, pending.events, counter);
            }
            const banners = continuous && pending ? turnBanners(pending.events, msg.view) :
              before.seq === msg.seq && before.tableView?.matchId === msg.view.matchId &&
              !msg.view.soloPause?.paused && (msg.view.watchSpeed ?? 1) === 1 ? before.banners : [];
            if (banners.length && banners !== before.banners) {
              const id = banners[0].id;
              setTimeout(() => { if (get().banners[0]?.id === id) set({ banners: [] }); }, 3500);
            }
            pending = undefined;
            // Tribute is simultaneous. The placeholder actor is the future
            // lead, so a different player can advance seq while we still owe
            // the same cards. Preserve their order until our own hand settles.
            const {phase,viewerSeat,pendingTributes}=msg.view;
            const stillOwes=phase==='TRIBUTING'
              ? pendingTributes.some(t=>t.fromSeat===viewerSeat && t.submittedCount<t.count)
              : phase==='RETURNING_TRIB' && pendingTributes.some(t=>t.toSeat===viewerSeat && t.returnedCount<t.count);
            const finishedTurn = before.tableView?.phase!==phase || (before.seq!==msg.seq &&
              (phase==='PLAYING' ? before.tableView?.turnSubState.actor===viewerSeat : !stillOwes));
            const opening = msg.view.turnSubState.mustPlayFour && msg.view.turnSubState.actor === msg.view.viewerSeat;
            // Pausing hides allowedActions. A fresh paused save still needs a
            // default suggestion, but resuming it must preserve manual edits.
            const newPayment = msg.view.phase === 'TRIBUTING' &&
              (!sameMatch || before.tableView?.phase !== 'TRIBUTING') &&
              (msg.view.allowedActions.includes('SUBMIT_TRIBUTE') || msg.view.soloPause?.paused);
            const restored = !sameMatch ? recoverHand(before, msg.view, msg.seq) : undefined;
            const filteredSel = restored ?? (newPayment ? suggestedTribute(msg.view).map(c => c.id)
              : opening ? msg.view.myHand.filter(c => c.rank === '4').map(c => c.id)
              : finishedTurn || before.tableView?.matchId !== msg.view.matchId
              ? [] : before.selectedCardIds.filter((id) => validIds.has(id)));
            // Seat updates may broadcast the same sequence while a move is in flight.
            const waiting = before.actionState === 'sending' && sameMatch && before.seq === msg.seq;
            set({ pendingPlay: undefined, tableView: timedView(msg, before.latencyMs), banners, dealMatchId, seq: msg.seq,
              actionState: waiting ? 'sending' : 'ready', selectedCardIds: filteredSel });
            // The first snapshot or a reconnect can arrive after the tab was hidden.
            if (document.hidden) pauseInBackground();
            break;
          }

          case 'game:events': {
            const view = get().tableView;
            // "直接结算" skips intermediate views. Only the final result may bridge a gap.
            const nextTurn = view?.phase === 'PLAYING' && !view.soloPause?.paused && !document.hidden &&
              (msg.seq === get().seq + 1 || (view.watchSpeed === 'finish' && msg.events.some(e => e.type === 'ROUND_ENDED')));
            pending = msg.seq === 0 || nextTurn ? msg : undefined;
            break;
          }

          case 'room:signal': {
            const id = bannerSeq++;
            const text = QUICK_SIGNALS[msg.signalId];
            set({ seatSignal: { id, seat: msg.seat, text } });
            setTimeout(() => {
              if (get().seatSignal?.id === id) set({ seatSignal: null });
            }, 2200);
            break;
          }

          case 'pong': {
            const sample = Math.max(1, Math.round(Date.now() - msg.ts));
            if (Number.isFinite(sample) && sample < 60_000) {
              const prev = get().latencyMs;
              set({ latencyMs: prev === null ? sample : Math.round(prev * 0.3 + sample * 0.7) });
            }
            break;
          }

          case 'error':
            if (msg.code === 'SESSION_REPLACED') {
              wsClient?.disconnect();
              set({ connected: false, actionState: 'syncing', latencyMs: null, errorMsg: msg.message });
              break;
            }
            set({ errorMsg: msg.message, enteringRoom: false, ...(get().actionState === 'sending' && { actionState: 'ready' as const }) });
            setTimeout(() => {
              if (get().errorMsg === msg.message) set({ errorMsg: null });
            }, 3500);
            break;
        }
      },
      (connected) => {
        pending = undefined;
        if (!connected) {
          soundEngine.stopTurn();
        }
        set({ connected, ...(!connected && { pendingPlay: undefined, banners: [], latencyMs: null, enteringRoom: false, preview: undefined,
          actionState: get().tableView ? 'syncing' as const : 'ready' as const }) });
        if (connected) {
          wsClient?.pingNow();
          const { nickname, token, avatar } = get();
          if (nickname && token && (typeof sessionStorage === 'undefined' || !sessionStorage.getItem(EXITED_LOBBY))) {
            wsClient?.send({ type: 'auth:guest', nickname, avatar, token });
          }
        }
      }
    );
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      window.addEventListener('pagehide', () => keepHand(get()));
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          pending = undefined;
          pauseInBackground();
        }
        else if (get().connected) {
          wsClient?.pingNow();
        }
      });
    }
    wsClient.connect();
  },

  loginGuest: (nickname, avatar) => {
    const clean = nickname.trim();
    if (!clean) return;
    const token = get().token ?? undefined;
    wsClient?.send({ type: 'auth:guest', nickname: clean, avatar, token });
  },

  refreshRooms: () => wsClient?.send({ type: 'lobby:list_rooms' }),

  createRoom: (name, presetId, customOverrides, botLevel, botTurnSeconds, seriesMode, solo, privateRoom, stage, arena) => {
    if (get().enteringRoom) return;
    if (wsClient?.send({
      type: 'lobby:create_room',
      name,
      presetId,
      botLevel,
      botTurnSeconds, seriesMode, solo, privateRoom, stage, arena,
      customOverrides: customOverrides as Extract<C2SMessage, { type: 'lobby:create_room' }>['customOverrides'],
    })) set({ enteringRoom: true, errorMsg: null });
  },

  saveExit: () => {
    const v = get().tableView;
    if (v?.canSave) {
      keepHand(get());
      wsClient?.send({ type: 'room:save_exit', matchId: v.matchId });
    }
  },
  resume: roomId => {
    if (!get().enteringRoom && wsClient?.send({ type: 'lobby:resume', roomId })) {
      set({ enteringRoom: true, errorMsg: null });
    }
  },
  deleteSave: roomId => {
    if (wsClient?.send({ type: 'lobby:delete_save', roomId })) {
      try { sessionStorage.removeItem(handKey(roomId)); } catch { /* No draft storage. */ }
    }
  },
  setWatchSpeed: speed => {
    const v = get().tableView;
    if (v?.watchSpeed) wsClient?.send({ type: 'game:watch', matchId: v.matchId, speed });
  },

  inspectRoom: roomId => {
    set(roomId ? { preview: undefined, errorMsg: null } : { preview: undefined });
    wsClient?.send({ type: 'lobby:preview', roomId });
  },
  answerSwap: (id, accept) => wsClient?.send({ type: 'room:answer_swap', id, accept }),
  joinRoom: (roomId, preferredSeat) => {
    if (!get().enteringRoom && wsClient?.send({ type: 'lobby:join_room', roomId, preferredSeat })) {
      set({ enteringRoom: true, errorMsg: null });
    }
  },

  leaveRoom: () => wsClient?.send({ type: 'room:leave' }),

  swapSeat: (targetSeat) => wsClient?.send({ type: 'room:swap_seat', targetSeat }),

  fillBots: () => wsClient?.send({ type: 'room:fill_bots' }),
  releaseBot: (targetSeat, botId) => wsClient?.send({ type: 'room:release_bot', targetSeat, botId }),

  setReady: (ready) => wsClient?.send({ type: 'room:ready', ready }),

  startNextRound: prize => wsClient?.send({ type: 'room:start_next_round', prize }),

  sendGameAction: (action) => {
    const { tableView, seq, connected, actionState } = get();
    if (!connected || actionState !== 'ready' || !tableView || tableView.soloPause?.paused) return;
    const sent = wsClient?.send({
      type: 'game:action',
      matchId: tableView.matchId,
      expectedSeq: seq,
      action,
    });
    if (sent) set({ actionState: 'sending', errorMsg: null });
  },

  toggleTrustee: (enabled) => wsClient?.send({ type: 'game:toggle_trustee', enabled }),
  setPaused: (paused, source) => {
    const { connected, tableView, pendingPlay } = get();
    if (!connected || !tableView?.soloPause || tableView.watchSpeed === 'finish') return;
    if (paused && pendingPlay) set({ pendingPlay: undefined });
    wsClient?.send({ type: 'game:set_paused', matchId: tableView.matchId, paused,
      ...(source === 'peek' && { peek:true }) });
  },
  sendSignal: (signalId) => {
    if (wsClient) {
      wsClient.send({ type: 'room:signal', signalId });
      return;
    }
    const view = get().tableView;
    if (!view) return;
    const id = bannerSeq++;
    const text = QUICK_SIGNALS[signalId];
    set({ seatSignal: { id, seat: view.viewerSeat, text } });
    setTimeout(() => {
      if (get().seatSignal?.id === id) set({ seatSignal: null });
    }, 2200);
  },

  toggleCardSelection: (cardId) => {
    const { selectedCardIds, setSelectedCardIds } = get();
    setSelectedCardIds(selectedCardIds.includes(cardId)
      ? selectedCardIds.filter(id => id !== cardId)
      : [...selectedCardIds, cardId]);
  },

  setSelectedCardIds: (ids) => {
    const { actionState, tableView } = get();
    if (actionState === 'ready' && !tableView?.soloPause?.paused) set({ pendingPlay: undefined, selectedCardIds: ids });
  },

  clearSelection: () => get().setSelectedCardIds([]),

  clearError: () => set({ errorMsg: null }),

  toggleMute: () => {
    const next = !get().muted;
    soundEngine.setMuted(next);
    localStorage.setItem('gouji_muted', next ? '1' : '0');
    set({ muted: next });
  },
}));
