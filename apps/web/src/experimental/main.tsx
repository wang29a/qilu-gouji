import { applyAction, botPauseMs, chooseBotAction, createMatchState, projectStateForSeat, type SeatInput } from '@gouji/engine';
import {
  AVATAR_COUNT,
  BOT_PROFILES,
  BOT_TURN_SECONDS,
  mergeRuleConfig,
  PRESET_SHANDONG_BIESAN as baseRules,
  type GameAction,
  type SeatIndex,
} from '@gouji/shared';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { soundEngine } from '../audio/soundEngine.js';
import { ThemeProvider } from '../components/ThemeSwitch.js';
import { burnStory } from '../preview/story.js';
import '../preview/story.css';
import { turnBanners, useGameStore } from '../store/useGameStore.js';
import '../index.css';
import '../large.css';
import '../daylight.css';
import '../series.css';
import '../components/Lobby/layout.css';
import '../landscape.css';
import '../components/Table/tableFocus.css';
import '../components/Table/surface.css';
import '../components/Lobby/club.css';
import '../qilu-style.css';
import './experimental.css';
import { ExperimentalApp } from './ExperimentalApp.js';

const params = new URLSearchParams(location.search);
const demo = params.get('story');
const directTable = params.has('table') && !demo;
const isFixture = directTable || demo === 'success' || demo === 'broken' || demo === 'failed' || demo === 'counter';

let story: { count: number; show: (i: number) => void } | undefined;

if (isFixture) {
  const six = params.get('decks') === '6';
  const rules = six ? mergeRuleConfig(baseRules, { deckCount: 6 }) : baseRules;
  const seats = BOT_PROFILES.map(({ nickname }, i) => ({
    seat: i as SeatIndex,
    playerId: String(i),
    nickname,
    isBot: i !== 0,
  })) as [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];

  let { state } = createMatchState({
    matchId: 'exp-hand',
    rules,
    seats,
    seed: 146090,
    ...(six && { firstLeadSeat: 0 }),
  });

  for (const rank of six ? [] : ['5', '8', '10', 'J']) {
    const seat = state.turnSubState.actor;
    const cardIds = state.seats[seat].hand
      .filter(c => c.rank === rank)
      .slice(0, 3)
      .map(c => c.id);
    state = applyAction(state, seat, { type: 'PLAY_CARDS', cardIds }).state;
  }

  let seq = 4;
  let timer = 0;
  let toast = 0;

  const showBanners = (banners: ReturnType<typeof turnBanners>) => {
    useGameStore.setState({ banners });
    if (banners.length) {
      window.setTimeout(() => {
        if (useGameStore.getState().banners === banners) useGameStore.setState({ banners: [] });
      }, 3500);
    }
  };

  const sync = (previousAction?: GameAction['type']) => {
    window.clearTimeout(timer);
    const actor = state.turnSubState.actor;
    const human = actor === 0 && !state.seats[0].trustee;
    const delay = human ? 60000 : botPauseMs(state, previousAction) + Math.floor(Math.random() * 400);
    useGameStore.setState({
      seq,
      tableView: projectStateForSeat(state, 0, human ? Date.now() + delay : null),
      selectedCardIds:
        human && state.turnSubState.kind === 'LEAD' && state.turnSubState.mustPlayFour
          ? state.seats[0].hand.filter(c => c.rank === '4').map(c => c.id)
          : [],
      errorMsg: null,
    });
    if (state.phase === 'PLAYING') {
      timer = window.setTimeout(() => play(chooseBotAction(state, actor)), delay);
    }
  };

  const play = (action: GameAction) => {
    try {
      const counter = state.turnSubState.kind === 'GOUJI_OPPONENT';
      const result = applyAction(state, state.turnSubState.actor, action);
      state = result.state;
      seq++;
      sync(action.type);
      const view = useGameStore.getState().tableView!;
      soundEngine.playEvents(result.events, counter, view);
      showBanners(turnBanners(result.events, view));
      soundEngine.speakTurn(view, seq, result.events, counter);
    } catch (e) {
      window.clearTimeout(toast);
      useGameStore.setState({ errorMsg: (e as Error).message });
      toast = window.setTimeout(() => useGameStore.getState().clearError(), 2000);
    }
  };

  const avatar = Math.abs(Number.parseInt(localStorage.getItem('previewAvatar') ?? '0', 10) || 0) % AVATAR_COUNT;
  useGameStore.setState({
    initConnection: () => {},
    connected: true,
    nickname: '我',
    avatar,
    playerId: '0',
    roomSnapshot: {
      roomId: 'exp-preview',
      botLevel: 'regular',
      botTurnSeconds: BOT_TURN_SECONDS.default,
      hostId: '0',
      name: 'PixiJS 实验牌桌',
      rules,
      status: 'PLAYING',
      seats: state.seats.map(s => ({
        seat: s.seat,
        team: s.team,
        playerId: s.playerId,
        nickname: s.nickname,
        avatar: s.seat === 0 ? avatar : avatar === BOT_PROFILES[s.seat]!.avatar ? s.seat : BOT_PROFILES[s.seat]!.avatar,
        isBot: s.isBot,
        ready: true,
        connected: true,
      })),
    },
    leaveRoom: () => location.assign('/experimental.html'),
    startNextRound: () => location.reload(),
    toggleTrustee: enabled => {
      state.seats[0].trustee = enabled;
      sync();
    },
    sendGameAction: play,
  });

  if (directTable) {
    sync();
    window.clearTimeout(timer);
    const skipDeal = params.get('nodeal') === '1';
    useGameStore.setState({
      tableView: projectStateForSeat(state, 0, null),
      dealMatchId: skipDeal ? null : state.matchId,
    });
  } else if (demo === 'success' || demo === 'broken' || demo === 'failed' || demo === 'counter') {
    const frames = burnStory(demo);
    let index = 0;
    state = frames[0]!.state;
    const room = useGameStore.getState().roomSnapshot!;
    useGameStore.setState({
      roomSnapshot: {
        ...room,
        rules: state.rules,
        name: '实验牌例 · ' + ({ success: '烧成', broken: '解烧', failed: '烧漏', counter: '反烧' })[demo],
      },
    });
    const show = (next: number) => {
      const frame = frames[next];
      if (!frame) return;
      window.clearTimeout(timer);
      state = frame.state;
      seq = next + 1;
      const tableView = projectStateForSeat(state, 0, Date.now() + 60000);
      useGameStore.setState({ seq: next + 1, tableView, selectedCardIds: [] });
      showBanners(next === index + 1 ? turnBanners(frame.events, tableView) : []);
      index = next;
      window.history.replaceState(null, '', '#' + (index + 1));
    };
    story = { count: frames.length, show };
    const start = Number(location.hash.slice(1)) - 1;
    show(frames[start] ? start : 0);
  }
}

function StoryGlyph({ kind }: { kind: 'prev' | 'next' | 'play' | 'pause' | 'replay' }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {kind === 'prev' && <path d="M10.5 3.5L6 8l4.5 4.5" />}
      {kind === 'next' && <path d="M5.5 3.5L10 8l-4.5 4.5" />}
      {kind === 'pause' && <path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth="1.8" />}
      {kind === 'play' && <path d="M5 3.5l7.5 4.5L5 12.5z" fill="currentColor" stroke="none" />}
      {kind === 'replay' && (
        <>
          <path d="M3.5 5.5V3h8L13 4.5v7L11.5 13h-7L3 11.5V9" />
          <path d="M5.5 3l-2 2 2 2" />
        </>
      )}
    </svg>
  );
}

function StoryControls({ count, show }: NonNullable<typeof story>) {
  const step = useGameStore(s => s.seq);
  const [auto, setAuto] = useState(false);
  const end = step >= count;
  useEffect(() => {
    const stop = () => setAuto(false);
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open],:popover-open')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        stop();
        show(e.key === 'ArrowRight' ? step % count : (step + count - 2) % count);
      }
    };
    window.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', stop);
    document.addEventListener('pointerdown', stop);
    return () => {
      window.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', stop);
      document.removeEventListener('pointerdown', stop);
    };
  }, [step, count, show]);

  useEffect(() => {
    if (!auto) return;
    if (end) {
      setAuto(false);
      return;
    }
    const id = window.setTimeout(() => show(step), step === 3 ? 2200 : 1650);
    return () => window.clearTimeout(id);
  }, [auto, end, step, show]);

  return (
    <nav className="story-controls" aria-label="牌例演示" onPointerDown={e => e.stopPropagation()}>
      <button aria-label="上一步" onClick={() => { setAuto(false); show((step + count - 2) % count); }}>
        <StoryGlyph kind="prev" />
      </button>
      <button
        aria-label={auto ? '暂停演示' : end ? '重播牌例' : '播放牌例'}
        onClick={() => {
          if (end) show(0);
          setAuto(!auto);
        }}
      >
        <StoryGlyph kind={auto ? 'pause' : end ? 'replay' : 'play'} />
        <span>{end ? '重播' : step + ' / ' + count}</span>
      </button>
      <button aria-label="下一步" onClick={() => { setAuto(false); show(step % count); }}>
        <StoryGlyph kind="next" />
      </button>
    </nav>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ExperimentalApp previewControls={story && <StoryControls {...story} />} />
    </ThemeProvider>
  </StrictMode>
);
