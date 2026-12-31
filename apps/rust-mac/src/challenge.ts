import { chooseBotAction, teamOf, type GameState, type TrickPlay } from '@gouji/engine';
import { newSeries, type GameAction, type PublicGameEvent, type ReplayStep, type SeatIndex } from '@gouji/shared';
import { trickCardLabel } from '@gouji/table/tableLabels';
import { advance, outcome, dayNumber, makePuzzle, puzzles, themes, type Goal } from '@gouji/table/puzzles';
import type { Match } from './match.js';
import type { Board, Model } from './paint.js';

export interface Challenge {
  index: number;
  goal: Goal;
  moves: ReplayStep[];
  original?: Match;
  done?: boolean;
}

export function today() {
  return dayNumber() % puzzles.length;
}

// The native table always seats the human at the bottom. Rotate the entire
// opening once, without redealing or changing the clockwise order.
function atBottom(s: GameState, viewer: SeatIndex): GameState {
  const seat = (n: SeatIndex) => ((n + 6 - viewer) % 6) as SeatIndex;
  const opt = (n: SeatIndex | null) => n == null ? null : seat(n);
  const play = (p: TrickPlay) => ({ ...p, seat: seat(p.seat),
    ...(p.replies && {replies:p.replies.map(r=>({...r,seat:seat(r.seat)}))}) });
  const turn = s.turnSubState;
  const seats = s.seats.map(p => ({
    ...p, seat: seat(p.seat), team: teamOf(seat(p.seat)), nickname: p.seat === viewer ? '我' : p.nickname,
    burnTargetSeat: opt(p.burnTargetSeat), wasMenedBy: opt(p.wasMenedBy), burnCreditors: p.burnCreditors.map(seat),
  })).sort((a,b) => a.seat-b.seat) as GameState['seats'];
  const sub = { ...turn, actor: seat(turn.actor) };
  if (sub.kind !== 'LEAD') sub.lastPlay = play(sub.lastPlay);
  if ('attacker' in sub) sub.attacker = seat(sub.attacker);
  if ('queue' in sub) sub.queue = sub.queue.map(seat);
  if (sub.kind === 'BURN_WINDOW' && sub.returnTo != null) sub.returnTo = seat(sub.returnTo);
  return {
    ...s, seats, soloViewerSeat: null, firstLeadSeat: seat(s.firstLeadSeat), finishOrder: s.finishOrder.map(seat),
    turnSubState: sub, currentTrickLeader: opt(s.currentTrickLeader),
    currentTrickLastPlay: s.currentTrickLastPlay && play(s.currentTrickLastPlay),
    currentTrickHistory: s.currentTrickHistory.map(play),
    ...(s.previousTrick && {previousTrick:s.previousTrick.map(play)}),
    uncontestedBurn: s.uncontestedBurn && play(s.uncontestedBurn),
    recentTricks: s.recentTricks.map(t => ({ ...t, played: t.played.map(seat), passedLow: t.passedLow.map(seat) })),
    playedFourSeats: s.playedFourSeats.map(seat),
    buyThreeRecords: s.buyThreeRecords.map(t => ({ ...t, buyer: seat(t.buyer), seller: opt(t.seller) })),
    pendingTributes: s.pendingTributes.map(t => ({ ...t, fromSeat: seat(t.fromSeat), toSeat: seat(t.toSeat) })),
    tributeRecords: s.tributeRecords.map(t => ({ ...t, fromSeat: seat(t.fromSeat), toSeat: seat(t.toSeat) })),
  };
}

declare const __QILU_OPENINGS__: readonly string[];

export function challengeMatch(index: number, avatar: number): Match {
  if (typeof __QILU_OPENINGS__ !== 'undefined') {
    const match = JSON.parse(__QILU_OPENINGS__[index]) as Match;
    match.avatars[0] = match.settings.avatar = avatar;
    return match;
  }
  const { game, opening } = makePuzzle(index);
  const state = atBottom(opening, game.viewer);
  const avatars = state.seats.map((_,i) => i ? game.players[(i + game.viewer) % 6].avatar ?? 0 : avatar);
  return { state, series: newSeries('free'), settings: { preset: 0, level: 'regular', decks: 4, series: 'free', avatar },
    seq: 0, log: [], avatars };
}

export function challengeMove(c: Challenge, match: Match, events: PublicGameEvent[], input?: GameAction) {
  const game = { viewer: 0, summary: { level: 'regular' } } as const;
  const branch = advance(game, { state: match.state, moves: c.moves }, input);
  const step = branch.moves.at(-1)!;
  c.moves = branch.moves;
  c.done = outcome({ goal: c.goal, game }, branch);
  match.state = branch.state;
  match.seq++;
  match.previous = step.kind;
  events.push(...step.events);
  const label = step.cards.length ? trickCardLabel(step.cards) : step.kind === 'PASS' ? '过' : '让牌';
  match.log.push(match.state.seats[step.seat].nickname+'  ·  '+label);
  return step.events.some(e => e.type === 'BURN_STARTED') ? 'burn' : step.cards.length ? 'play' : '';
}

export function challengeHint(m: Model) {
  const state = m.match!.state;
  const action = chooseBotAction(state, 0, 'regular');
  m.selected = new Set(action.type === 'PLAY_CARDS' ? action.cardIds : []);
  if (action.type === 'PASS') m.notice = '过牌';
  if (action.type === 'YIELD_TO_TEAM') m.notice = '让牌';
}

export function challengePage(b: Board, m: Model) {
  const { ink, jade, accent: bronze, red: cinnabar, selected: active, selectedInk, rim, self, inset } = b.panelTheme;
  const x = b.w/2;
  if (m.sheet === 'challengeEnd') {
    const {goal, done, index} = m.challenge!;
    const y = b.panel(540, 272, done ? '' : '未破局');
    if (done) {
      b.photo('stroke.png',x-118,y+17,236,54);
      b.text('破局',x,y+43,27,'FFF3D4',128,true);
    }
    b.text('第 '+(index+1)+' 关  ·  '+themes[goal][0], x, y+111, 19, done ? jade : bronze, 430, true);
    if (done) {
      b.rect(x-155,y+151,221,6,rim,3);
      b.rect(x-155,y+151,221*m.solved.length/puzzles.length,6,jade,3);
      b.text(m.solved.length+' / '+puzzles.length,x+118,y+154,17,ink,84,true);
    } else b.text(themes[goal][2],x,y+154,17,ink,482);
    b.button('challenges','选关',x-118,y+218,193,50,'light',18);
    const next = done && m.solved.length < puzzles.length;
    b.button(next ? 'nextPuzzle' : 'retryPuzzle',next ? '下一关' : '再试一次',x+105,y+218,222,50,'green',19);
    return;
  }
  const y = b.panel(612, 516, '残局挑战');
  const day = today(), selected = m.page;
  const [name, objective] = themes[puzzles[selected][0]];
  b.text('已破  '+m.solved.length+' / '+puzzles.length,x-196,y+111,17,jade,138,true);
  b.text(name,x,y+111,23,ink,198,true);
  b.text('今日  '+(day+1),x+206,y+111,16,cinnabar,110,true);
  b.area('today',x+135,y+88,130,43);
  b.text(objective,x,y+145,17,ink,534);
  puzzles.forEach((_,i) => {
    const cx = x + (i%7-3)*75, cy = y+192+Math.floor(i/7)*52;
    const chosen = i === selected, solved = m.solved.includes(i);
    b.rect(cx-33,cy-22,66,44,chosen ? active : i === day ? cinnabar : rim,6);
    if (!chosen) b.rect(cx-32,cy-21,64,42,solved ? self : inset,5);
    b.text(String(i+1),cx,cy,21,chosen ? selectedInk : solved ? jade : ink,42,true);
    if (solved) b.text('✓',cx+21,cy-10,14,chosen ? selectedInk : jade,19,true);
    b.area('puzzle-'+i,cx-36,cy-24,72,48);
  });
  b.button('back','返回',x-149,y+464,212,51,'light',18);
  b.button('playPuzzle','挑战第 '+(selected+1)+' 关',x+118,y+464,274,52,'green',20);
}
