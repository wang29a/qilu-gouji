import { createMatchState, projectStateForSeat } from '@gouji/engine';
import { PRESET_SHANDONG_BIESAN, type PlayerTableView, type ReplayView, type SeatIndex } from '@gouji/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SettlementModal } from '../src/components/Settlement/SettlementModal.js';
import { PracticeBoard } from '../src/components/Replay/PracticeBoard.js';

const store = {
  token: '',
  playerId: '0',
  connected: true,
  roomSnapshot: null,
  startNextRound: vi.fn(),
  leaveRoom: vi.fn(),
  saveExit: vi.fn(),
};
vi.mock('../src/store/useGameStore.js', () => ({
  useGameStore: (selector?: (s: typeof store) => unknown) => (selector ? selector(store) : store),
}));

function makeSettlementView(winningTeam: 0 | 1, series: PlayerTableView['series']): PlayerTableView {
  const { state } = createMatchState({
    matchId: 'settle-ui', seed: 9, rules: PRESET_SHANDONG_BIESAN,
    seats: [0, 1, 2, 3, 4, 5].map(seat => ({
      seat, nickname: '牌友' + seat, playerId: String(seat), isBot: seat !== 0,
    })) as Parameters<typeof createMatchState>[0]['seats'],
  });
  const base = projectStateForSeat(state, 0);
  return {
    ...base,
    phase: 'ROUND_END',
    series,
    settlement: {
      roundNumber: 6,
      winningTeam,
      rankings: [
        { seat: 0, team: 0, finishRank: 2, scoreDelta: 10, openedPoint: true, shaoCount: 0, wasBurnedCount: 0, wasMened: false },
        { seat: 1, team: 1, finishRank: 1, scoreDelta: 20, openedPoint: true, shaoCount: 0, wasBurnedCount: 0, wasMened: false },
      ],
      nextTributes: [],
    },
  };
}

it('结算按本人的联邦顺序展示名次和，贡牌分别统计应交应收，全场结束不预告下场进贡', () => {
  const view = makeSettlementView(1, {
    mode: 'best3', wins: [0, 1], points: [1, -1], streak: 1, lastWinner: 1, netA: 0, result: null,
  });
  view.viewerSeat = 1;
  const result = view.settlement!;
  result.rankings = [2, 1, 3, 4, 6, 5].map((finishRank, seat) => ({
    ...result.rankings[seat % 2], seat, finishRank,
  })) as typeof result.rankings;
  result.nextTributes = [
    { fromSeat: 1, toSeat: 4, count: 2, reason: 'DIAN' },
    { fromSeat: 4, toSeat: 1, count: 1, reason: 'MEN' },
    { fromSeat: 2, toSeat: 5, count: 1, reason: 'DIAN' },
  ];
  const page = renderToStaticMarkup(<SettlementModal view={view} />);
  expect(page).toContain('名次和小者胜 · 我方 10，对方 11');
  expect(page).toContain('下局贡牌 · 我应交 2 张、应收 1 张');
  expect(page).toContain('累计 -1 分');
  view.series!.result = 1;
  expect(renderToStaticMarkup(<SettlementModal view={view} />)).not.toContain('下局贡牌');
});

it('战报奖杯配色严格跟随本局胜负，不与全场赛果冲突', () => {
  // 1. 一局胜，全场负
  const winRoundLoseSeries = renderToStaticMarkup(<SettlementModal view={makeSettlementView(0, {
    mode: 'points6', wins: [3, 3], points: [100, 120], streak: 1, lastWinner: 0, netA: 0, result: 1,
  })} />);
  expect(winRoundLoseSeries).toContain('本局我方胜 · 我是二科');
  expect(winRoundLoseSeries).toContain('六局积分赛对方夺冠');
  expect(winRoundLoseSeries).toContain('data-round-won="true"');
  expect(winRoundLoseSeries).toContain('text-amber-400');

  // 2. 一局负，全场胜
  const loseRoundWinSeries = renderToStaticMarkup(<SettlementModal view={makeSettlementView(1, {
    mode: 'points6', wins: [3, 3], points: [120, 100], streak: 1, lastWinner: 1, netA: 0, result: 0,
  })} />);
  expect(loseRoundWinSeries).toContain('本局我方负 · 我是二科');
  expect(loseRoundWinSeries).toContain('六局积分赛我方夺冠');
  expect(loseRoundWinSeries).toContain('data-round-won="false"');
  expect(loseRoundWinSeries).toContain('text-slate-400');

  // 3. 末局胜，全场平局
  const winRoundDrawSeries = renderToStaticMarkup(<SettlementModal view={makeSettlementView(0, {
    mode: 'points6', wins: [3, 3], points: [110, 110], streak: 1, lastWinner: 0, netA: 0, result: 'draw',
  })} />);
  expect(winRoundDrawSeries).toContain('本局我方胜 · 我是二科');
  expect(winRoundDrawSeries).toContain('六局积分赛平局');
  expect(winRoundDrawSeries).toContain('data-round-won="true"');
  expect(winRoundDrawSeries).toContain('text-amber-400');
});

it('练习界面按来源展示返回战报或返回复盘', () => {
  const mockGame = {
    summary: { matchId: 'p1', room: '明湖', round: 1, rules: PRESET_SHANDONG_BIESAN.name, level: 'master', createdAt: 0, count: 1, winner: 0, viewer: 0 },
    viewer: 0 as SeatIndex,
    partial: true,
    players: [0, 1, 2, 3, 4, 5].map(seat => ({ seat: seat as SeatIndex, nickname: '牌友' + seat, hand: [] })),
    buyThree: [],
    tributes: [],
    steps: [{ seat: 0 as SeatIndex, kind: 'PASS' as const, lead: true, cards: [], events: [] }],
  } as ReplayView;

  const fromSettlement = renderToStaticMarkup(<PracticeBoard game={mockGame} start={0} back={vi.fn()} backLabel="返回战报" />);
  expect(fromSettlement).toContain('>返回战报<');
  expect(fromSettlement).not.toContain('>返回复盘<');

  const fromReplay = renderToStaticMarkup(<PracticeBoard game={mockGame} start={0} back={vi.fn()} />);
  expect(fromReplay).toContain('>返回复盘<');
});

it('多人联机战报展示局间准备进度并防止已准备玩家重复点击', () => {
  store.roomSnapshot = {
    roomId: 'r_multi',
    name: '联机房',
    hostId: '0',
    status: 'PLAYING',
    rules: PRESET_SHANDONG_BIESAN,
    seriesMode: 'free',
    botLevel: 'regular',
    botTurnSeconds: 2.5,
    seats: [
      { seat: 0, team: 0, playerId: '0', nickname: '甲', isBot: false, ready: true, connected: true },
      { seat: 1, team: 1, playerId: '1', nickname: '乙', isBot: false, ready: false, connected: true },
      { seat: 2, team: 0, playerId: 'b2', nickname: 'AI2', isBot: true, ready: true, connected: true },
      { seat: 3, team: 1, playerId: 'b3', nickname: 'AI3', isBot: true, ready: true, connected: true },
      { seat: 4, team: 0, playerId: 'b4', nickname: 'AI4', isBot: true, ready: true, connected: true },
      { seat: 5, team: 1, playerId: 'b5', nickname: 'AI5', isBot: true, ready: true, connected: true },
    ],
  } as unknown as typeof store.roomSnapshot;

  try {
    const html = renderToStaticMarkup(<SettlementModal view={makeSettlementView(0, undefined)} />);
    expect(html).toContain('已准备 (1/2)');
    expect(html).toContain('disabled=""');
  } finally {
    store.roomSnapshot = null;
  }
});

it('本人姓名只标一次，实名仍标出我，零分无正号', () => {
  const view = makeSettlementView(0, undefined);
  view.settlement!.rankings[0]!.scoreDelta = 0;
  const render = () => renderToStaticMarkup(<SettlementModal view={view} />);
  expect(render()).toContain('我 · 牌友0');
  view.seats[0].nickname = '我';
  const html = render();
  expect(html).not.toContain('我 · 我');
  expect(html).toContain('title="我">我</b>');
  expect(html).not.toContain('>+0<');
});
