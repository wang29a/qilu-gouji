import { expect, it } from 'vitest';
import { PRESET_SHANDONG_BIESAN as rules, type Rank, type SeatIndex, type TributeRequirement } from '@gouji/shared';
import { applyAction, chooseBotAction, createDeckForMode, createMatchState, type GameState } from '../src/index.js';

const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
  seat, playerId: String(seat), nickname: String(seat), isBot: true,
})) as Parameters<typeof createMatchState>[0]['seats'];
const start = (previousTributes?: TributeRequirement[]) =>
  createMatchState({ matchId: 'regression', seed: 1001, rules, seats, previousTributes }).state;

function step(state: GameState, seat = state.turnSubState.actor) {
  return applyAction(state, seat, chooseBotAction(state, seat, 'master')).state;
}

it('互欠点贡和闷贡时，进贡和还贡顺序都不影响分牌', () => {
  const initial = start([
    { fromSeat: 2, toSeat: 1, count: 2, reason: 'LUO' },
    { fromSeat: 3, toSeat: 0, count: 1, reason: 'LUO' },
    { fromSeat: 3, toSeat: 0, count: 1, reason: 'DIAN' },
    { fromSeat: 5, toSeat: 2, count: 1, reason: 'DIAN' },
    { fromSeat: 2, toSeat: 5, count: 1, reason: 'MEN' },
  ]);
  expect(initial.phase).toBe('TRIBUTING');
  const first = step(initial, 5);
  expect(first.seats[2].hand).toEqual(initial.seats[2].hand);
  const king = initial.seats[5].hand[0]!;
  expect(king.rank).toBe('BJ');
  expect(() => applyAction(first, 2, { type: 'SUBMIT_TRIBUTE',
    cardIds: [king.id, ...initial.seats[2].hand.slice(0, 2).map(c => c.id)] })).toThrow();
  const forward = step(step(step(initial, 2), 3), 5);
  const reverse = step(step(first, 3), 2);
  expect(reverse).toEqual(forward);
  expect(reverse.seats[2].hand).toContainEqual(king);
  const returned = step(step(step(reverse, 5), 2), 0);
  const end = step(returned, 1);
  expect(end.phase).toBe('PLAYING');
  expect(end).toEqual(step(step(step(step(forward, 1), 0), 2), 5));
  expect(new Set(end.seats.flatMap(p => p.hand.map(c => c.id))).size).toBe(192);
  expect(end.seats.every(p => p.hand.length === 32)).toBe(true);
});

// Build the public ledger from the same deck as the match, including cards
// still held by players who were trapped. The bot must infer ranks from it.
function position(hands: Rank[][], order: SeatIndex[], actor: SeatIndex) {
  const s = start();
  const pool = createDeckForMode(rules);
  for (const p of s.seats) {
    p.hand = hands[p.seat]!.map(rank => {
      const i = pool.findIndex(c => c.rank === rank);
      if (i < 0) throw Error('牌库不足');
      return pool.splice(i, 1)[0]!;
    });
    p.openedPoint = !p.hand.some(c => c.rank === '4');
    if (p.openedPoint) s.playedFourSeats.push(p.seat);
  }
  s.finishOrder = order;
  order.forEach((seat, i) => { s.seats[seat].finishRank = (i + 1) as 1 | 2 | 3 | 4; });
  for (const c of pool) s.playedRanks[c.rank] = (s.playedRanks[c.rank] ?? 0) + 1;
  s.luanChanActive = order.length >= 2;
  s.turnSubState = { kind: 'LEAD', actor, mustHangJoker: false };
  return s;
}

function finish(state: GameState) {
  for (let i = 0; state.phase === 'PLAYING' && i < 50; i++) state = step(state);
  expect(state.phase).toBe('ROUND_END');
  return state;
}

it('乱缠可以用最后一张大王接 A，敌家都凑不够三张，余下三张 7 能护住 3', () => {
  const s = position([['A','9','3'], ['BJ','7','7','7','3'], [], [], ['Q','K','3'], ['2','3']], [2,3], 0);
  const reply = applyAction(s, 0, { type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[0]!.id] }).state;
  expect(chooseBotAction(reply, 1, 'expert')).toEqual({ type: 'PLAY_CARDS', cardIds: [s.seats[1].hand[0]!.id] });
  // A third usable card in an enemy hand invalidates that guarantee.
  reply.seats[4].hand.push(reply.seats[5].hand.shift()!);
  expect(chooseBotAction(reply, 1, 'expert')).toEqual({ type: 'PASS' });
});

it('把 2 留给对 7 凑三张，大王护单 6，连续拿下两轮', () => {
  let s = position([['BJ','7','7','2','6','3'], ['A','K','3'], [], [], ['J','3'], ['2','2','3']], [2,3], 0);
  const leads: string[][] = [];
  for (let i = 0; i < 20 && s.seats[0].finishRank === null; i++) {
    const actor = s.turnSubState.actor;
    const move = chooseBotAction(s, actor, 'expert');
    if (actor === 0 && move.type === 'PLAY_CARDS') {
      leads.push(s.seats[0].hand.filter(c => move.cardIds.includes(c.id)).map(c => c.rank).sort());
    }
    s = applyAction(s, actor, move).state;
  }
  expect(leads).toEqual([['6', 'BJ'], ['2','7','7'], ['3']]);
  expect(s.seats[0].finishRank).toBe(3);
});

it('联邦裸剩 3 且后手有威胁，能连走两轮再给他接风时出手保护', () => {
  const s = position([['BJ','7','7','7','3'], ['K','8','3'], [], [], ['9','3'], ['6','3']], [2,3], 4);
  const played = applyAction(s, 4, { type: 'PLAY_CARDS', cardIds: [s.seats[4].hand[0]!.id] }).state;
  const reply = applyAction(played, 5, { type: 'PASS' }).state;
  const exposed = applyAction(reply, 0, { type: 'PASS' }).state;
  expect(applyAction(exposed, 1, chooseBotAction(exposed, 1, 'expert')).state.seats[4].wasMenedBy).toBe(1);
  const cover = chooseBotAction(reply, 0, 'expert');
  expect(cover).toEqual({ type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[0]!.id] });
  expect(finish(applyAction(reply, 0, cover).state).seats[4].wasMenedBy).toBeNull();
});

it('接联邦对 8 走头科，比较让过和接牌之后的整队名次', () => {
  // Seed 112018747, immediately before seat 5 leads a pair of eights.
  const s = position([
    ['2','3'], ['BJ','K','3'],
    ['BJ','SJ','SJ','2','2','10','10','10','10','8','8','8','7','7','7','7','7','6','4','3'],
    ['SJ','2','2','10','9','9','9','9','4','3'],
    ['BJ','2','Q','Q','8','8','8','8','7','7','7','7','6','6','6','6','5','5','3'],
    ['2','2','2','2','A','A','Q','J','J','J','J','9','9','9','9','8','8','7','7','7','3'],
  ], [], 5);
  for (const p of s.seats) p.hasPlayedNonThree = true;
  const feed = applyAction(s, 5, { type: 'PLAY_CARDS',
    cardIds: s.seats[5].hand.filter(c => c.rank === '8').map(c => c.id) }).state;
  const turn = applyAction(feed, 0, { type: 'PASS' }).state;
  const move = chooseBotAction(turn, 1, 'expert');
  expect(move.type).toBe('PLAY_CARDS');
  function ranks(action: typeof move) {
    let next = applyAction(turn, 1, action).state;
    for (let i = 0; i < 250 && next.phase === 'PLAYING'; i++) {
      const actor = next.turnSubState.actor;
      next = applyAction(next, actor, chooseBotAction(next, actor, 'expert')).state;
    }
    return next.settlement!.rankings.filter(p => p.team === 1).map(p => p.finishRank);
  }
  expect(ranks({ type: 'PASS' })).toEqual([3,4,5]);
  expect(ranks(move)).toEqual([1,3,5]);
});

it('已有头科时，保留三 Q 和能贴对 A 的 2，避免给对头递四张牌', () => {
  // Deal 732485, decision 154. Freeze the position so earlier strategy
  // changes cannot silently change which decision is being tested.
  const s = position([
    ['BJ','2','8','8','8','3'], [],
    ['SJ','2','2','2','K','K','K','K','J','J','J','7','7','7','3'],
    ['BJ','BJ','SJ','2','A','A','Q','Q','9','9','9','9','9','9','4','3'],
    ['BJ','Q','9','9','9','9','3'], ['2','A','A','Q','Q','Q','3'],
  ], [1], 4);
  for (const p of s.seats) p.hasPlayedNonThree = true;
  const over = applyAction(s, 4, { type: 'PLAY_CARDS',
    cardIds: s.seats[4].hand.filter(c => c.rank === '9').map(c => c.id) }).state;
  const hold = chooseBotAction(over, 5, 'master');
  expect(hold).toEqual({ type: 'PASS' });
  const press = { type: 'PLAY_CARDS' as const,
    cardIds: s.seats[5].hand.filter(c => c.rank === 'Q' || c.rank === '2').map(c => c.id) };
  // Only the first action differs. All six use the same policy afterwards.
  function teamRanks(move: typeof hold) {
    let next = applyAction(over, 5, move).state;
    for (let i = 0; i < 150 && next.phase === 'PLAYING'; i++) {
      const actor = next.turnSubState.actor;
      next = applyAction(next, actor, chooseBotAction(next, actor, 'expert')).state;
    }
    return next.settlement!.rankings.filter(p => p.team === 1).map(p => p.finishRank);
  }
  expect(teamRanks(press)).toEqual([1,5,6]);
  expect(teamRanks(hold)).toEqual([1,2,3]);
});

it('双人残局避开单 10，利用对手必须憋 3 连出双张，保住联邦胜局', () => {
  const s = position([['2','A','A','10','7','7','3'], ['2','3'], [], [], [], []], [2,3,5,4], 0);
  const first = step(s);
  expect(first.currentTrickLastPlay?.cards).toHaveLength(2);
  expect(finish(first).settlement?.winningTeam).toBe(0);
});

it('联邦刚走完，不能把最后一张 3 白让给敌方接手', () => {
  const s = position([['2','A','3'], ['2','9','3'], [], [], ['3'], []], [3,5,2], 4);
  const wind = step(s);
  expect(step(wind).currentTrickLastPlay?.cards.map(c => c.rank)).toEqual(['A']);
  const end = finish(wind);
  expect(end.seats[0].finishRank).toBe(5);
  expect(end.seats[0].wasMenedBy).toBeNull();
});

it('多人接风只在后面还有敌家能拦时保护牌权', () => {
  const s = position([['2','A','3'], ['9','3'], ['6','6','3'], [], ['3'], []], [3,5], 4);
  const wind = step(s);
  expect(chooseBotAction(wind, 0, 'expert').type).toBe('PLAY_CARDS');
  if (wind.turnSubState.kind !== 'NORMAL_CLOCKWISE') throw Error('应进入顺时针跟牌');
  wind.turnSubState.queue = [2];
  expect(chooseBotAction(wind, 0, 'expert').type).toBe('PASS');
});

it('已有玩家被闷时，仍能从公开牌推断残局，使用最后一张大王接 K', () => {
  const s = position([['3'], ['3'], ['BJ','9','9','9','3'], ['K','K','K','3'], [], []], [5,4], 3);
  for (const t of [0,1] as const) {
    s.seats[t].finishRank = t === 0 ? 6 : 5;
    s.seats[t].wasMenedBy = t === 0 ? 3 : 4;
    s.finishOrder.push(t);
  }
  const next = applyAction(s, 3, { type: 'PLAY_CARDS', cardIds: [s.seats[3].hand[0]!.id] }).state;
  expect(step(next).currentTrickLastPlay?.cards[0]?.rank).toBe('BJ');
  expect(finish(next).seats[2].finishRank).toBe(3);
});

it('小王挂 Q 未必安全，面对双 8 避免冒险裸留 3', () => {
  const s = position([['SJ','Q','3'], [], ['2','J','3'], ['BJ','SJ','2','3'],
    ['2','4','3'], ['BJ','SJ','8','8','3']], [1], 5);
  const next = applyAction(s, 5, { type: 'PLAY_CARDS',
    cardIds: s.seats[5].hand.filter(c => c.rank === '8').map(c => c.id) }).state;
  expect(chooseBotAction(next, 0, 'master')).toEqual({ type: 'PASS' });
  // The actual replay held these copies. Suit and deck number must not
  // change the sampled rank distribution or the decision.
  const deck = createDeckForMode(rules);
  for (const id of [214, 146, 3]) {
    const copy = deck.find(c => c.id === id)!;
    const mine = next.seats[0].hand;
    const i = mine.findIndex(c => c.rank === copy.rank);
    for (const p of next.seats.slice(1)) {
      const j = p.hand.findIndex(c => c.id === id);
      if (j >= 0) p.hand[j] = mine[i]!;
    }
    mine[i] = copy;
  }
  expect(chooseBotAction(next, 0, 'master')).toEqual({ type: 'PASS' });
  expect(finish(next).seats[0].wasMenedBy).toBeNull();
});

// 954027664, fourth practice game, just before the four sixes at seat 5.
function jokerRun() {
  const s = position([
    ['3','8','8','9','9','9','SJ','BJ'],
    ['3','A','A','A','2','2'],
    ['3','7','7','7','8','8','8','8','J','K','K','A','A','BJ','BJ'],
    ['3','8','8','8','8','8','8','Q','A','A','2','2','SJ','SJ'],
    ['3','5','5','5','5','6','6','6','10','10','10','A','A','2','2','BJ'],
    ['3','7','7','7','7','7','7','J','Q','Q','Q','2','2','SJ','6','6','6','6'],
  ], [], 5);
  return applyAction(s, 5, { type: 'PLAY_CARDS', cardIds: s.seats[5].hand.slice(-4).map(c => c.id) }).state;
}

it.each(['expert', 'master'] as const)('%s 能在全桌仍有 73 张时用三张 9 挂小王争牌权，留对 8 挂大王收尾', level => {
  let s = jokerRun();
  const plays = [];
  for (let i = 0; i < 16 && s.seats[0].finishRank === null; i++) {
    const actor = s.turnSubState.actor;
    const a = chooseBotAction(s, actor, level);
    if (actor === 0 && a.type === 'PLAY_CARDS') {
      plays.push(s.seats[0].hand.filter(c => a.cardIds.includes(c.id)).map(c => c.rank).sort());
    }
    s = applyAction(s, actor, a).state;
  }
  expect(plays).toEqual([['9','9','9','SJ'], ['8','8','BJ'], ['3']]);
  expect(s.seats[0].finishRank).toBe(1);
});

it('留不出封顶的下一手时不贸然消耗小王', () => {
  const s = jokerRun();
  s.rules = { ...rules, wildcard: { ...rules.wildcard, doubleBeatsSingleBigJoker: true } };
  expect(chooseBotAction(s, 0, 'expert')).toEqual({ type: 'PASS' });
  s.rules = rules;
  s.seats[0].hand = s.seats[0].hand.filter(c => c.rank !== 'BJ');
  expect(chooseBotAction(s, 0, 'expert')).toEqual({ type: 'PASS' });
});

it('多张贡必须逐张交最大牌，允许任选同点花色，按贡单顺序分配', () => {
  const s = start([
    {fromSeat:0,toSeat:1,reason:'LUO',count:1},
    {fromSeat:0,toSeat:3,reason:'DIAN',count:1},
  ]);
  const pool = createDeckForMode(rules);
  const king = pool.find(c=>c.rank==='BJ')!;
  const [a,b] = pool.filter(c=>c.rank==='2');
  s.seats[0].hand = [king,a!,b!];
  const submit = (...cardIds:number[]) => applyAction(s,0,{type:'SUBMIT_TRIBUTE',cardIds}).state;
  expect(() => submit(a!.id,b!.id)).toThrow('最大');
  expect(submit(b!.id,king.id).pendingTributes.map(t=>t.submittedCards)).toEqual([[king],[b]]);
  expect(submit(a!.id,king.id).seats[0].hand).toEqual([b]);
});

it('只剩三张 9 和一张 3 时，大师根据公开余牌决定留后手还是整组走', () => {
  const s = position([['9','9','9','3'], ['K','K','K','3'], ['Q','2','2','3'], ['Q','K','3'], [], []], [4,5], 0);
  const lead = chooseBotAction(s, 0, 'master');
  expect(lead).toEqual({ type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[0]!.id] });
  // Changing the actual owner of the kings must not change the decision.
  [s.seats[1].hand, s.seats[2].hand] = [s.seats[2].hand, s.seats[1].hand];
  expect(chooseBotAction(s, 0, 'master')).toEqual(lead);
  const safe = position([['9','9','9','3'], ['K','K','3'], ['Q','2','2','3'], ['Q','K','3'], [], []], [4,5], 0);
  expect(chooseBotAction(safe, 0, 'master')).toMatchObject({
    type: 'PLAY_CARDS', cardIds: safe.seats[0].hand.slice(0, 3).map(c => c.id),
  });
});

it('三家乱缠时大师能替联邦盖住倒数第二手，避免敌家直接闷 3', () => {
  const s = position([['8','3'], [], ['9','7','3'], ['Q','J','9','3'], [], []], [1,4,5], 0);
  const next = step(s);
  expect(next.turnSubState.actor).toBe(2);
  expect(chooseBotAction(next, 2, 'expert')).toEqual({ type: 'PASS' });
  const covered = step(next);
  expect(covered.currentTrickLastPlay?.seat).toBe(2);
  expect(covered.currentTrickLastPlay?.cards.map(c => c.rank)).toEqual(['9']);
  expect(finish(covered).seats[0].wasMenedBy).toBeNull();
  const passed = applyAction(next, 2, { type: 'PASS' }).state;
  const queen = passed.seats[3].hand.find(c => c.rank === 'Q')!;
  expect(applyAction(passed, 3, { type: 'PLAY_CARDS', cardIds: [queen.id] }).state.seats[0].wasMenedBy).toBe(3);
});

it('盖联邦的牌会让自己只剩 3 且敌方能压时，不把闷牌转给自己', () => {
  const s = position([['8','3'], [], ['9','3'], ['Q','J','9','3'], [], []], [1,4,5], 0);
  expect(chooseBotAction(step(s), 2, 'master')).toEqual({ type: 'PASS' });
});

it('单挑超出穷举范围，用公开余牌判断能否等对手领出最后的单 2', () => {
  const s = position([['6','2','3'], ['BJ','A','A','J','10','10','9','9','8','7','3'], [], [], [], []], [2,3,4,5], 0);
  const next = applyAction(s, 0, { type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[0]!.id] }).state;
  expect(chooseBotAction(next, 1, 'master')).toEqual({ type: 'PASS' });
  expect(finish(next).seats[0].wasMenedBy).toBe(1);
  const other = position([['6','BJ','3'], ['SJ','A','A','J','10','10','9','9','8','7','3'], [], [], [], []], [2,3,4,5], 0);
  const reply = applyAction(other, 0, { type: 'PLAY_CARDS', cardIds: [other.seats[0].hand[0]!.id] }).state;
  expect(chooseBotAction(reply, 1, 'master').type).toBe('PLAY_CARDS');
});

it('三家救闷先算联邦名次，保留大王反闷能以 10 比 11 赢牌', () => {
  // Seed 638262134, step 169. Seat 4 has already been trapped in sixth.
  const s = position([['SJ','J','J','3'], [], [], ['2','3'], ['3'],
    ['BJ','2','2','2','Q','Q','Q','J','J','J','10','10','10','9','9','9','7','7','7','3']], [2,1,4], 3);
  s.seats[4].finishRank = 6;
  s.seats[4].wasMenedBy = 3;
  const next = step(s);
  expect(next.turnSubState.actor).toBe(5);
  expect(chooseBotAction(next, 5, 'master')).toEqual({ type: 'PASS' });
  const held = finish(next);
  expect(held.seats[0].wasMenedBy).toBe(5);
  expect(held.settlement?.winningTeam).toBe(1);
  const covered = applyAction(next, 5, { type: 'PLAY_CARDS', cardIds: [s.seats[5].hand[0]!.id] }).state;
  expect(finish(covered).settlement?.winningTeam).toBe(0);
});

it('最后两家各有十张时算到走科，四张 8 带一张 2 才能拿回牌权', () => {
  const s = position([[], [], ['SJ','2','2','K','K','8','8','8','8','3'], [], [],
    ['BJ','2','2','K','K','7','7','7','7','3']], [1,0,4,3], 2);
  const four = s.seats[2].hand.filter(c => c.rank === '8').map(c => c.id);
  const plain = applyAction(s, 2, { type: 'PLAY_CARDS', cardIds: four }).state;
  expect(finish(plain).finishOrder.slice(-2)).toEqual([5,2]);
  const first = step(s);
  expect(first.seats[2].hand.map(c => c.rank)).toEqual(['SJ','2','K','K','3']);
  expect(finish(first).finishOrder.slice(-2)).toEqual([2,5]);
});

it('乱缠有机会抢三科时，比较整手接五张 8 和过牌的联邦胜负', () => {
  const s = position([['2','2','K','K','K','3'], ['SJ','2','Q','Q','J','J','J','8','8','8','3'],
    [], [], ['BJ','SJ','J','J','J','10','10','10','3'], ['BJ','A','A','9','9','9','8','8','8','8','8','3']], [2,3], 5);
  const reply = applyAction(s, 5, { type: 'PLAY_CARDS',
    cardIds: s.seats[5].hand.filter(c => c.rank === '8').map(c => c.id) }).state;
  expect(finish(applyAction(reply, 0, { type: 'PASS' }).state).settlement?.winningTeam).toBe(1);
  const take = step(reply);
  expect(take.seats[0].hand.map(c => c.rank)).toEqual(['3']);
  const end = finish(take);
  expect(end.finishOrder[2]).toBe(0);
  expect(end.settlement?.winningTeam).toBe(0);
});

it('能让联邦先走时，不抢四张 8 把自己逼到小王和单 3', () => {
  const s = position([['SJ','2','J','J','J','3'], ['SJ','2','2','J','J','J','J','9','9','9','3'],
    ['BJ','SJ','2','2','A','A','Q','Q','10','10','9','8','3'], ['BJ','8','8','8','8','3'], [], []], [4,5], 3);
  const reply = applyAction(s, 3, { type: 'PLAY_CARDS',
    cardIds: s.seats[3].hand.filter(c => c.rank === '8').map(c => c.id) }).state;
  const take = applyAction(reply, 0, { type: 'PLAY_CARDS',
    cardIds: reply.seats[0].hand.slice(1, 5).map(c => c.id) }).state;
  expect(finish(take).seats[0].wasMenedBy).toBe(3);
  expect(chooseBotAction(reply, 0, 'master')).toEqual({ type: 'PASS' });
  expect(finish(reply).finishOrder.slice(2,4)).toEqual([2,0]);
});

it('四人乱缠，接联邦的单 5 用 9 挡闷，留大王给下一轮', () => {
  const s = position([['5','3'], ['A','7','A','3'], ['BJ','9','3'], ['10','3'], [], []], [4,5], 0);
  const played = applyAction(s, 0, { type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[0]!.id] }).state;
  const reply = applyAction(played, 1, { type: 'PASS' }).state;
  const past = finish(applyAction(reply, 2, { type: 'PASS' }).state);
  expect(past.seats[0].wasMenedBy).toBe(3);
  expect(past.settlement!.winningTeam).toBe(1);

  const cover = chooseBotAction(reply, 2, 'master');
  expect(cover).toEqual({ type: 'PLAY_CARDS', cardIds: [s.seats[2].hand[1]!.id] });
  const saved = finish(applyAction(reply, 2, cover).state);
  expect(saved.seats[0].wasMenedBy).toBeNull();
  expect(saved.settlement!.winningTeam).toBe(0);
  // No knowledge of where the 10 and aces actually sit.
  const other = structuredClone(reply);
  [other.seats[1].hand[0], other.seats[3].hand[0]] = [reply.seats[3].hand[0]!, reply.seats[1].hand[0]!];
  expect(chooseBotAction(other, 2, 'master')).toEqual(cover);
});

it('乱缠对手最多能跟两张，贴一张 2 把对 8 变成三张', () => {
  const s = position([['2','8','8','J','5','3'], ['9','3'], ['6','3'], ['6','6','3'], [], []], [5,4], 0);
  const a = chooseBotAction(s, 0, 'master');
  expect(a.type).toBe('PLAY_CARDS');
  if (a.type !== 'PLAY_CARDS') return;
  expect(s.seats[0].hand.filter(c => a.cardIds.includes(c.id)).map(c => c.rank)).toEqual(['2','8','8']);
  expect(finish(applyAction(s, 0, a).state).seats[0].finishRank).toBe(3);
});

it('贴 2 关闭时，不为凑张数生成非法出牌', () => {
  const s = position([['2','8','8','J','5','3'], ['9','3'], ['6','3'], ['6','6','3'], [], []], [5,4], 0);
  s.rules = { ...s.rules, wildcard: { ...s.rules.wildcard, twoAsWildcard: false } };
  expect(() => step(s)).not.toThrow();
});

it('单 8 给短牌队友接，比较拆三张 8 和整组抢先走对联邦的影响', () => {
  const s = position([['2','8','8','8','Q','3'], ['Q','Q','3'], ['Q','3'], ['BJ','7','3'], [], []], [5,4], 0);
  const full = applyAction(s, 0, { type: 'PLAY_CARDS', cardIds: s.seats[0].hand.slice(1,4).map(c => c.id) }).state;
  expect(finish(full).settlement!.winningTeam).toBe(1);
  const a = chooseBotAction(s, 0, 'master');
  expect(a).toEqual({ type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[1]!.id] });
  expect(finish(applyAction(s, 0, a).state).settlement!.winningTeam).toBe(0);
});

it('敌家只余 9 和 3，比较打掉最后一张 2 和放过的名次代价', () => {
  const s = position([['Q','9','3'], ['2','9','3'], ['2','2','3'], ['BJ','9','9','3'], [], []], [5,4], 0);
  const played = applyAction(s, 0, { type: 'PLAY_CARDS', cardIds: [s.seats[0].hand[0]!.id] }).state;
  const claim = chooseBotAction(played, 1, 'master');
  expect(claim).toEqual({ type: 'PLAY_CARDS', cardIds: [s.seats[1].hand[0]!.id] });
  const pass = finish(applyAction(played, 1, { type: 'PASS' }).state);
  const cut = finish(applyAction(played, 1, claim).state);
  expect(pass.seats[3].finishRank).toBe(4);
  expect(cut.seats[3].finishRank).toBe(3);
});
