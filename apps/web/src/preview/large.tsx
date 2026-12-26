import { ThemeProvider } from '../components/ThemeSwitch.js';
import { applyAction, botPauseMs, chooseBotAction, createMatchState, projectStateForSeat, type SeatInput } from '@gouji/engine';
import { AVATAR_COUNT, BOT_PROFILES, BOT_TURN_SECONDS, PRESET_SHANDONG_BIESAN as baseRules, mergeRuleConfig, type GameAction, type SeatIndex } from '@gouji/shared';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import './story.css';
import { createRoot } from 'react-dom/client';
import App from '../App.js';
import { ProfileForm } from '../components/Lobby/ProfileForm.js';
import { soundEngine } from '../audio/soundEngine.js';
import { burnStory } from './story.js';
import { turnBanners, useGameStore } from '../store/useGameStore.js';
import '../index.css';
import '../large.css';
import '../daylight.css';
import '../series.css';
import '../components/Lobby/layout.css';
import '../landscape.css';
import '../components/Table/tableFocus.css';
import '../components/Table/surface.css';
import '../qilu-style.css';

// Local playable layout preview. Keep the network client disconnected and start
// on the same decision each time for side-by-side comparisons across devices.
const params = new URLSearchParams(location.search);
const six = params.get('decks') === '6';
const directTable = params.has('table') && !params.has('story');
const rules = six ? mergeRuleConfig(baseRules, { deckCount:6 }) : baseRules;
const seats = BOT_PROFILES
  .map(({ nickname }, i) => ({ seat: i as SeatIndex, playerId: String(i), nickname, isBot: i !== 0 })) as
  [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
let { state } = createMatchState({ matchId: 'large-hand', rules, seats, seed: 146090, ...(six && { firstLeadSeat:0 }) });
for (const rank of six ? [] : ['5', '8', '10', 'J']) {
  const seat = state.turnSubState.actor;
  const cardIds = state.seats[seat].hand.filter(c => c.rank === rank).slice(0, 3).map(c => c.id);
  state = applyAction(state, seat, { type: 'PLAY_CARDS', cardIds }).state;
}

let seq = 4;
let timer = 0;
let toast: number;
function showBanners(banners: ReturnType<typeof turnBanners>) {
  useGameStore.setState({ banners });
  if (banners.length) window.setTimeout(() => {
    if (useGameStore.getState().banners === banners) useGameStore.setState({ banners:[] });
  },3500);
}

function play(action: GameAction) {
  try {
    const counter = state.turnSubState.kind === 'GOUJI_OPPONENT';
    const result = applyAction(state, state.turnSubState.actor, action);
    state = result.state;
    seq++;
    soundEngine.playEvents(result.events, counter);
    sync(action.type);
    showBanners(turnBanners(result.events,useGameStore.getState().tableView!));
    soundEngine.speakTurn(useGameStore.getState().tableView!, seq, result.events, counter);
  } catch (e) {
    window.clearTimeout(toast);
    useGameStore.setState({ errorMsg: (e as Error).message });
    toast = window.setTimeout(() => useGameStore.getState().clearError(), 2000);
  }
}

function sync(previousAction?: GameAction['type']) {
  window.clearTimeout(timer);
  const actor = state.turnSubState.actor;
  const human = actor === 0 && !state.seats[0].trustee;
  const delay = human ? 60000 : botPauseMs(state, previousAction) + Math.floor(Math.random() * 400);
  useGameStore.setState({
    seq, tableView: projectStateForSeat(state, 0, human ? Date.now() + delay : null),
    selectedCardIds: human && state.turnSubState.kind === 'LEAD' && state.turnSubState.mustPlayFour
      ? state.seats[0].hand.filter(c => c.rank === '4').map(c => c.id) : [],
    errorMsg: null,
  });
  if (state.phase === 'PLAYING') {
    timer = window.setTimeout(() => play(chooseBotAction(state, actor)), delay);
  }
}

useGameStore.setState({
  initConnection: () => {},
  connected: true,
  nickname: localStorage.getItem('previewName') ?? useGameStore.getState().nickname,
  avatar: Math.abs(Number.parseInt(localStorage.getItem('previewAvatar') ?? '0', 10) || 0) % AVATAR_COUNT,
  loginGuest: (nickname, avatar) => {
    if (!params.has('story') && !directTable) {
      localStorage.setItem('previewName', nickname);
      localStorage.setItem('previewAvatar', String(avatar));
    }
    state.seats[0].nickname = nickname;
    useGameStore.setState({
      nickname, avatar, playerId: '0',
      roomSnapshot: {
        roomId: 'preview', botLevel: 'regular', botTurnSeconds: BOT_TURN_SECONDS.default, hostId: '0', name: '大牌试玩', rules, status: 'PLAYING',
        seats: state.seats.map(s => ({
          seat: s.seat, team: s.team, playerId: s.playerId, nickname: s.nickname,
          avatar: s.seat === 0 ? avatar : avatar === BOT_PROFILES[s.seat].avatar ? s.seat : BOT_PROFILES[s.seat].avatar,
          isBot: s.isBot, ready: true, connected: true,
        })),
      },
    });
    sync();
  },
  leaveRoom: () => location.protocol === 'file:' ? location.reload() : location.assign('/'),
  startNextRound: () => location.reload(),
  toggleTrustee: enabled => { state.seats[0].trustee = enabled; sync(); },
  sendGameAction: play,
});
// The ordinary table can be inspected without a countdown. Play, pass or
// delegate to resume the same local game with the usual turn timer.
if (directTable) {
  const { nickname, avatar, loginGuest } = useGameStore.getState();
  loginGuest(nickname || '我', avatar);
  window.clearTimeout(timer);
  useGameStore.setState({ tableView:projectStateForSeat(state,0,null) });
}
const demo = params.get('story');
let story: { count:number; show:(i:number) => void } | undefined;
if (demo === 'success' || demo === 'broken' || demo === 'failed' || demo === 'counter') {
  const frames = burnStory(demo);
  let index = 0;
  state = frames[index].state;
  useGameStore.getState().loginGuest('我', 0);
  window.clearTimeout(timer);
  const room = useGameStore.getState().roomSnapshot!;
  useGameStore.setState({ roomSnapshot: { ...room, rules:state.rules, name:'牌例 · ' + ({ success:'烧成', broken:'解烧', failed:'烧漏', counter:'反烧' })[demo] } });
  function show(next: number) {
    const frame = frames[next];
    if (!frame) return;
    window.clearTimeout(timer);
    state = frame.state;
    seq = next + 1;
    const tableView = projectStateForSeat(state, 0, Date.now() + 60000);
    useGameStore.setState({ seq:next + 1, tableView, selectedCardIds:[] });
    showBanners(next === index + 1 ? turnBanners(frame.events,tableView) : []);
    index = next;
    window.history.replaceState(null,'','#' + (index + 1));
  }
  useGameStore.setState({
    sendGameAction: action => {
      if (state.turnSubState.actor !== 0) return;
      const following = frames[index+1];
      const trick = following && projectStateForSeat(following.state,0,null).currentTrick;
      const expected = trick?.lastPlay ?? trick?.uncontestedBurn;
      if (action.type === 'PLAY_CARDS' && expected?.seat === 0 &&
          expected.cards.length === action.cardIds.length && expected.cards.every(c => action.cardIds.includes(c.id))) {
        show(index+1);
      } else play(action);
    },
    toggleTrustee: enabled => {
      state = structuredClone(state);
      state.seats[0].trustee = enabled;
      sync();
    },
  });
  story = { count:frames.length, show };
  const start = Number(location.hash.slice(1)) - 1;
  show(frames[start] ? start : 0);
}

function StoryControls({ count, show }: NonNullable<typeof story>) {
  const step = useGameStore(s => s.seq);
  const [auto, setAuto] = useState(false);
  const end = step >= count;
  useEffect(() => {
    function stop() { setAuto(false); }
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open],:popover-open')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        stop();
        show(e.key === 'ArrowRight' ? step % count : (step + count - 2) % count);
      }
    }
    window.addEventListener('keydown',key);
    document.addEventListener('visibilitychange',stop);
    document.addEventListener('pointerdown',stop);
    return () => {
      window.removeEventListener('keydown',key);
      document.removeEventListener('visibilitychange',stop);
      document.removeEventListener('pointerdown',stop);
    };
  }, [step, count, show]);
  useEffect(() => {
    if (!auto) return;
    if (end) { setAuto(false); return; }
    const id = window.setTimeout(() => show(step),step === 3 ? 2200 : 1650);
    return () => window.clearTimeout(id);
  }, [auto, end, step, show]);

  return <nav className="story-controls" aria-label="牌例演示" onPointerDown={e => e.stopPropagation()}>
    <button aria-label="上一步" onClick={() => {setAuto(false); show((step+count-2)%count);}}><ChevronLeft size={16}/></button>
    <button aria-label={auto ? '暂停演示' : end ? '重播牌例' : '播放牌例'} onClick={() => {
      if (end) show(0);
      setAuto(!auto);
    }}>
      {auto ? <Pause size={14}/> : end ? <RotateCcw size={14}/> : <Play size={14} fill="currentColor"/>}
      <span>{end ? '重播' : step + ' / ' + count}</span>
    </button>
    <button aria-label="下一步" onClick={() => {setAuto(false); show(step%count);}}><ChevronRight size={16}/></button>
  </nav>;
}

function Preview() {
  const playing = useGameStore(s => !!s.roomSnapshot);
  // Capture the entry gesture before App mounts, just as the regular lobby does.
  useEffect(() => {
    if (!playing) return soundEngine.listen(useGameStore.getState().muted);
  }, [playing]);
  return playing ? <App largeHand previewControls={story && <StoryControls {...story}/>} /> :
    <div className="game-shell"><main className="entry"><ProfileForm practice /></main></div>;
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Preview /></ThemeProvider>);
