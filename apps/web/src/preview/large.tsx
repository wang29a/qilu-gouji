import { ThemeProvider } from '../components/ThemeSwitch.js';
import { applyAction, botPauseMs, chooseBotAction, createMatchState, projectStateForSeat, type SeatInput } from '@gouji/engine';
import { AVATAR_COUNT, BOT_PROFILES, BOT_TURN_SECONDS, PRESET_SHANDONG_BIESAN as rules, type GameAction, type SeatIndex } from '@gouji/shared';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App.js';
import { ProfileForm } from '../components/Lobby/ProfileForm.js';
import { soundEngine } from '../audio/soundEngine.js';
import { useGameStore } from '../store/useGameStore.js';
import '../index.css';
import '../large.css';
import '../daylight.css';

// Local playable layout preview. Keep the network client disconnected and start
// on the same decision each time for side-by-side comparisons across devices.
const seats = BOT_PROFILES
  .map(({ nickname }, i) => ({ seat: i as SeatIndex, playerId: String(i), nickname, isBot: i !== 0 })) as
  [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
let { state } = createMatchState({ matchId: 'large-hand', rules, seats, seed: 146090 });
for (const rank of ['5', '8', '10', 'J']) {
  const seat = state.turnSubState.actor;
  const cardIds = state.seats[seat].hand.filter(c => c.rank === rank).slice(0, 3).map(c => c.id);
  state = applyAction(state, seat, { type: 'PLAY_CARDS', cardIds }).state;
}

let seq = 4;
let timer: number;
let toast: number;
function play(action: GameAction) {
  try {
    const counter = state.turnSubState.kind === 'GOUJI_OPPONENT';
    const result = applyAction(state, state.turnSubState.actor, action);
    state = result.state;
    seq++;
    soundEngine.playEvents(result.events, counter);
    sync(action.type);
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
    localStorage.setItem('previewName', nickname);
    localStorage.setItem('previewAvatar', String(avatar));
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
function Preview() {
  const playing = useGameStore(s => !!s.roomSnapshot);
  // Capture the entry gesture before App mounts, just as the regular lobby does.
  useEffect(() => {
    if (!playing) return soundEngine.listen(useGameStore.getState().muted);
  }, [playing]);
  return playing ? <App largeHand /> :
    <div className="game-shell"><main className="entry"><ProfileForm practice /></main></div>;
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Preview /></ThemeProvider>);
