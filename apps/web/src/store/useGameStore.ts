import { marksFor, type InkMark } from '../components/Table/ink.js';
import type {
  BotLevel,
  BotTurnSeconds,
  GameAction,
  PlayerTableView,
  PublicGameEvent,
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
import { RANK_LABELS } from '@gouji/shared';
import { tableName } from '../components/Table/tableLabels.js';
import { soundEngine } from '../audio/soundEngine.js';
import { WsClient } from '../network/wsClient.js';

interface BannerItem {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'fire' | 'success';
  marks: InkMark[];
}

interface GameStoreState {
  connected: boolean;
  playerId: string | null;
  nickname: string;
  avatar: number;
  token: string | null;
  rooms: RoomSummary[];
  preview?: { roomId: string; preview: RoomPreview | null };
  inspectRoom: (roomId: string) => void;
  answerSwap: (id: string, accept: boolean) => void;
  saves: SoloSummary[];
  roomSnapshot: RoomSnapshot | null;
  tableView: PlayerTableView | null;
  dealMatchId: string | null;
  seq: number;
  selectedCardIds: number[];
  errorMsg: string | null;
  banners: BannerItem[];
  muted: boolean;

  initConnection: () => void;
  loginGuest: (nickname: string, avatar: number) => void;
  refreshRooms: () => void;
  createRoom: (name: string, presetId: string, overrides?: RuleConfigOverrides, botLevel?: BotLevel, botTurnSeconds?: BotTurnSeconds, seriesMode?: SeriesMode, solo?: boolean, privateRoom?: boolean) => void;
  saveExit: () => void;
  resume: (roomId: string) => void;
  deleteSave: (roomId: string) => void;
  setWatchSpeed: (speed: WatchSpeed | 'finish') => void;
  joinRoom: (roomId: string, preferredSeat?: SeatIndex) => void;
  leaveRoom: () => void;
  swapSeat: (targetSeat: SeatIndex) => void;
  fillBots: () => void;
  setReady: (ready: boolean) => void;
  startNextRound: () => void;
  sendGameAction: (action: GameAction) => void;
  toggleTrustee: (enabled: boolean) => void;
  setPaused: (paused: boolean) => void;

  toggleCardSelection: (cardId: number) => void;
  setSelectedCardIds: (ids: number[]) => void;
  clearSelection: () => void;
  clearError: () => void;
  toggleMute: () => void;
}

let wsClient: WsClient | null = null;
let bannerSeq = 1;

function clearedRoom() {
  return { preview: undefined, roomSnapshot: null, tableView: null, dealMatchId: null, selectedCardIds: [], banners: [], seq: 0 };
}

const STORAGE_TOKEN_KEY = 'gouji_guest_token';
const STORAGE_NICK_KEY = 'gouji_guest_nickname';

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
  playerId: null,
  nickname: localStorage.getItem(STORAGE_NICK_KEY) ?? '',
  avatar: 0,
  token: localStorage.getItem(STORAGE_TOKEN_KEY),
  rooms: [],
  saves: [],
  roomSnapshot: null,
  tableView: null,
  dealMatchId: null,
  seq: 0,
  selectedCardIds: [],
  errorMsg: null,
  banners: [],
  muted: localStorage.getItem('gouji_muted') === '1',

  initConnection: () => {
    if (wsClient) return;
    // Events carry the count. The matching view arrives next with the revealed ranks.
    let pending: Extract<S2CMessage, { type: 'game:events' }> | undefined;
    wsClient = new WsClient(
      (msg: S2CMessage) => {
        switch (msg.type) {
          case 'auth:ok':
            localStorage.setItem(STORAGE_TOKEN_KEY, msg.token);
            localStorage.setItem(STORAGE_NICK_KEY, msg.nickname);
            set({
              ...(msg.activeRoomId === get().roomSnapshot?.roomId ? {} : clearedRoom()),
              playerId: msg.playerId,
              nickname: msg.nickname,
              avatar: msg.avatar ?? 0,
              token: msg.token,
            });
            break;

          case 'lobby:saves':
            set({ saves: msg.saves });
            break;
          case 'lobby:preview':
            set({ preview: msg });
            break;
          case 'lobby:rooms':
            set({ rooms: msg.rooms });
            break;

          case 'room:snapshot':
            if (location.hash.startsWith('#room=')) history.replaceState(history.state, '', location.pathname);
            set({ roomSnapshot: msg.room, preview: undefined });
            break;

          case 'room:left':
            set(clearedRoom());
            break;

          case 'game:view_sync': {
            const validIds = new Set(msg.view.myHand.map((c) => c.id));
            const before = get();
            // A reconnect can also have seq 0, but only a fresh deal carries ROUND_STARTED.
            const started = pending?.seq === 0 && pending.events.some(e =>
              e.type === 'ROUND_STARTED' && e.roundNumber === msg.view.roundNumber);
            const dealMatchId = msg.seq === 0 && !msg.view.soloPause?.paused &&
              (started || before.dealMatchId === msg.view.matchId) ? msg.view.matchId : null;
            if (started && dealMatchId && dealMatchId !== before.dealMatchId) soundEngine.playDeal();
            if ((msg.view.watchSpeed ?? 1) === 1 && pending?.seq === msg.seq && msg.seq === before.seq + 1 &&
                before.tableView?.matchId === msg.view.matchId) {
              soundEngine.speakTurn(msg.view, msg.seq, pending.events, before.tableView.turnSubState.kind === 'GOUJI_OPPONENT');
            }
            // Pair events with their own view. Reconnection snapshots and fast-forward
            // cannot trigger a delayed seat effect or announce a stale play.
            const continuous = pending?.seq === msg.seq && msg.seq === before.seq + 1 &&
              before.tableView?.matchId === msg.view.matchId && !msg.view.soloPause?.paused &&
              (msg.view.watchSpeed ?? 1) === 1 && msg.view.phase === 'PLAYING' && !document.hidden;
            const banners = continuous && pending ? turnBanners(pending.events, msg.view) :
              before.seq === msg.seq && before.tableView?.matchId === msg.view.matchId &&
              !msg.view.soloPause?.paused && (msg.view.watchSpeed ?? 1) === 1 ? before.banners : [];
            if (banners.length && banners !== before.banners) {
              const id = banners[0].id;
              setTimeout(() => { if (get().banners[0]?.id === id) set({ banners: [] }); }, 3500);
            }
            pending = undefined;
            const finishedTurn = before.tableView?.turnSubState.actor === msg.view.viewerSeat &&
              before.seq !== msg.seq;
            const opening = msg.view.turnSubState.mustPlayFour && msg.view.turnSubState.actor === msg.view.viewerSeat;
            const submitting = msg.view.allowedActions.includes('SUBMIT_TRIBUTE');
            const newPayment = submitting && (before.tableView?.matchId !== msg.view.matchId ||
              !before.tableView?.allowedActions.includes('SUBMIT_TRIBUTE'));
            const filteredSel = newPayment ? suggestedTribute(msg.view).map(c => c.id)
              : opening ? msg.view.myHand.filter(c => c.rank === '4').map(c => c.id)
              : finishedTurn || before.tableView?.matchId !== msg.view.matchId
              ? [] : before.selectedCardIds.filter((id) => validIds.has(id));
            set({ tableView: msg.view, banners, dealMatchId, seq: msg.seq, selectedCardIds: filteredSel });
            break;
          }

          case 'game:events': {
            const view = get().tableView;
            const nextTurn = view?.phase === 'PLAYING' && !view.soloPause?.paused && msg.seq === get().seq + 1;
            pending = msg.seq === 0 || nextTurn ? msg : undefined;
            if (view) soundEngine.playEvents(msg.events, view.turnSubState.kind === 'GOUJI_OPPONENT');
            break;
          }

          case 'error':
            set({ errorMsg: msg.message });
            setTimeout(() => {
              if (get().errorMsg === msg.message) set({ errorMsg: null });
            }, 3500);
            break;
        }
      },
      (connected) => {
        pending = undefined;
        set({ connected, ...(!connected && { banners: [] }) });
        if (connected) {
          const { nickname, token } = get();
          if (nickname && token) {
            wsClient?.send({ type: 'auth:guest', nickname, token });
          }
        }
      }
    );
    wsClient.connect();
  },

  loginGuest: (nickname, avatar) => {
    const clean = nickname.trim();
    if (!clean) return;
    const token = get().token ?? undefined;
    wsClient?.send({ type: 'auth:guest', nickname: clean, avatar, token });
  },

  refreshRooms: () => wsClient?.send({ type: 'lobby:list_rooms' }),

  createRoom: (name, presetId, customOverrides, botLevel, botTurnSeconds, seriesMode, solo, privateRoom) => {
    wsClient?.send({
      type: 'lobby:create_room',
      name,
      presetId,
      botLevel,
      botTurnSeconds, seriesMode, solo, privateRoom,
      customOverrides: customOverrides as Record<string, unknown> | undefined,
    });
  },

  saveExit: () => {
    const v = get().tableView;
    if (v?.canSave) wsClient?.send({ type: 'room:save_exit', matchId: v.matchId });
  },
  resume: roomId => wsClient?.send({ type: 'lobby:resume', roomId }),
  deleteSave: roomId => wsClient?.send({ type: 'lobby:delete_save', roomId }),
  setWatchSpeed: speed => {
    const v = get().tableView;
    if (v?.watchSpeed) wsClient?.send({ type: 'game:watch', matchId: v.matchId, speed });
  },

  inspectRoom: roomId => {
    set({ preview: undefined, errorMsg: null });
    wsClient?.send({ type: 'lobby:preview', roomId });
  },
  answerSwap: (id, accept) => wsClient?.send({ type: 'room:answer_swap', id, accept }),
  joinRoom: (roomId, preferredSeat) => {
    wsClient?.send({ type: 'lobby:join_room', roomId, preferredSeat });
  },

  leaveRoom: () => wsClient?.send({ type: 'room:leave' }),

  swapSeat: (targetSeat) => wsClient?.send({ type: 'room:swap_seat', targetSeat }),

  fillBots: () => wsClient?.send({ type: 'room:fill_bots' }),

  setReady: (ready) => wsClient?.send({ type: 'room:ready', ready }),

  startNextRound: () => wsClient?.send({ type: 'room:start_next_round' }),

  sendGameAction: (action) => {
    const { tableView, seq } = get();
    if (!tableView || tableView.soloPause?.paused) return;
    wsClient?.send({
      type: 'game:action',
      matchId: tableView.matchId,
      expectedSeq: seq,
      action,
    });
  },

  toggleTrustee: (enabled) => wsClient?.send({ type: 'game:toggle_trustee', enabled }),
  setPaused: (paused) => {
    const { tableView } = get();
    if (tableView?.soloPause) wsClient?.send({ type: 'game:set_paused', matchId: tableView.matchId, paused });
  },

  toggleCardSelection: (cardId) =>
    set((s) => ({
      selectedCardIds: s.selectedCardIds.includes(cardId)
        ? s.selectedCardIds.filter((id) => id !== cardId)
        : [...s.selectedCardIds, cardId],
    })),

  setSelectedCardIds: (ids) => set({ selectedCardIds: ids }),

  clearSelection: () => set({ selectedCardIds: [] }),

  clearError: () => set({ errorMsg: null }),

  toggleMute: () => {
    const next = !get().muted;
    soundEngine.setMuted(next);
    localStorage.setItem('gouji_muted', next ? '1' : '0');
    set({ muted: next });
  },
}));
