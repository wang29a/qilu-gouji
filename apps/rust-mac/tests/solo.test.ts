import { trapCases, trapCheck } from './trapDuel.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOT_LEVELS, BOT_PROFILES, RULE_PRESETS } from '@gouji/shared';
import { actor, advance, deal, defaults, delay, viewFor } from '../src/match.js';
import { Table } from '../src/index.js';
import { teamCheckpoint, checkTeamResponse } from './teamFinish.js';
import { guardCheckpoint, checkGuardResponse } from './guardThree.js';
import { checkPairResponse, pairCheckpoint } from './highPair.js';
import { windCheckpoint, checkWindResponse, checkCounterResponse } from './interceptWind.js';

it.each(['expert','master'] as const)('%s 从单 J 的牌局续打，拆出一张 Q 后回到玩家操作', level => {
  const {table,tap,send}=device(1100,650,JSON.stringify(pairCheckpoint(level)));
  tap('resume');
  expect(actor(table.model.match!.state)).toBe(5);
  const result=send('tick');
  checkPairResponse(JSON.parse(result.save!).match);
  expect(actor(table.model.match!.state)).toBe(0);
  expect(result.after).toBe(0);
});

it.each(['expert','master'] as const)('%s 续局后让过单 2，留小王护对 A', level => {
  const {table,tap,send}=device(1100,650,JSON.stringify(guardCheckpoint(level)));
  tap('resume');
  expect(actor(table.model.match!.state)).toBe(3);
  checkGuardResponse(JSON.parse(send('tick').save!).match);
});

it.each(['expert','master'] as const)('%s 续局后用单 Q 拦截接风，对手拆 K 反压拿下第五', level => {
  const saved=windCheckpoint(level);
  const {tap,send}=device(1100,650,JSON.stringify(saved));
  tap('resume');
  const take=JSON.parse(send('tick').save!).match;
  checkWindResponse(take);
  expect(actor(take.state)).toBe(5);
  const pass=saved.match;
  advance(pass,{type:'PASS'},undefined,4);
  // Giving up the free lead is survivable: split a king to take it back.
  const yieldQueen=structuredClone(take);
  advance(yieldQueen,{type:'PASS'},undefined,5);
  advance(take);
  checkCounterResponse(take);
  for (const m of [pass,take,yieldQueen]) {
    for (let t=0;t<100&&!m.state.settlement;t++) advance(m);
  }
  expect(pass.state.settlement?.winningTeam).toBe(1);
  expect(take.state.settlement?.winningTeam).toBe(1);
  expect(take.state.seats[5].finishRank).toBe(5);
  expect(yieldQueen.state.settlement?.winningTeam).toBe(0);
});

it.each(trapCases)('大师续局后$label', c => {
  const {save,check}=trapCheck(c);
  const {tap,send}=device(1100,650,JSON.stringify(save));
  tap('resume');
  const pass:typeof save.match=JSON.parse(send('tick').save!).match;
  check(pass);
  const cover=save.match;
  advance(cover,{type:'PLAY_CARDS',cardIds:[...c.cover]},undefined,c.seat);
  for(const m of [pass,cover]){
    for(let i=0;i<100&&!m.state.settlement;i++)advance(m);
    expect(m.state.phase).toBe('ROUND_END');
  }
  expect(pass.state.seats[c.seat].finishRank).toBe(cover.state.seats[c.seat].finishRank);
  const debt=(m:typeof save.match,from:number,to:number) => m.state.settlement!.nextTributes
    .filter(t=>t.reason==='MEN' && t.fromSeat===from && t.toSeat===to).reduce((sum,t)=>sum+t.count,0);
  if(c.id==='waitForTrap'){
    expect(debt(pass,c.rival,c.seat)).toBe(1);
    expect(debt(cover,c.rival,c.seat)).toBe(0);
    expect(pass.state.seats[c.rival].wasMenedBy).toBe(c.seat);
    expect(cover.state.seats[c.rival].wasMenedBy).toBeNull();
  }else{
    expect(debt(pass,c.seat,c.rival)).toBe(0);
    expect(debt(cover,c.seat,c.rival)).toBe(1);
    expect(pass.state.seats[c.seat].wasMenedBy).toBeNull();
    expect(cover.state.seats[c.seat].wasMenedBy).toBe(c.rival);
  }
});

it('已有联邦被闷，续局后出大王拿头科，敌家保住对 J 可以反败为胜', () => {
  const saved=teamCheckpoint();
  const {tap,send}=device(1100,650,JSON.stringify(saved));
  tap('resume');
  const take: typeof saved.match=JSON.parse(send('tick').save!).match;
  checkTeamResponse(take);
  const pass=saved.match;
  advance(pass,{type:'PASS'},undefined,2);
  // Replay to the opponent's reply to the human's 4. Splitting the
  // jacks lets a single king give the human third place. Keeping both
  // lets them cover three fives with JJ + 2 and feed their teammate.
  for (let i=0;i<30 && !take.state.settlement;i++) {
    if (actor(take.state)===1 && take.state.currentTrickLastPlay?.seat===0 &&
        take.state.currentTrickLastPlay.baseRank==='4') break;
    advance(take);
  }
  expect(actor(take.state)).toBe(1);
  expect(take.state.currentTrickLastPlay).toMatchObject({seat:0,baseRank:'4'});
  const split=structuredClone(take);
  const jack=split.state.seats[1].hand.find(c=>c.rank==='J')!;
  advance(split,{type:'PLAY_CARDS',cardIds:[jack.id]},undefined,1);
  advance(take);
  expect(take.state.seats[1].hand.filter(c=>c.rank==='J')).toHaveLength(2);
  for (const match of [take,split,pass]) {
    for (let t=0;t<200&&!match.state.settlement;t++) advance(match);
  }
  expect(split.state.settlement?.winningTeam).toBe(0);
  expect([0,2,4].map(i=>split.state.seats[i].finishRank)).toEqual([3,1,6]);
  expect(take.state.settlement?.winningTeam).toBe(1);
  expect([0,2,4].map(i=>take.state.seats[i].finishRank)).toEqual([5,1,6]);
  expect(pass.state.settlement?.winningTeam).toBe(1);
});

function device(w = 1250, h = 740, raw = '') {
  const table = new Table();
  const send = (type: string, x = 0, y = 0) => table.event(type, w, h, x, y, raw);
  send('load');
  function tap(key: string) {
    const target = table.board.targets.find((t) => t.key === key);
    if (!target) throw Error('缺少按钮 ' + key);
    const s = table.board.scale;
    const x = (target.x + target.w / 2) * s,
      y = (target.y + target.h / 2) * s;
    expect(table.board.hit(x, y)).toBe(key);
    send('down', x, y);
    return send('up', x, y);
  }
  return { table, send, tap };
}

describe('原生单机牌局', () => {
  // Use the same opening as the Apple interaction test.
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.000000001);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('新场轮换五名牌友', () => {
    const rosters = new Set<string>();
    for (let seed = 0; seed < 10; seed++) {
      const match = deal(defaults, undefined, seed);
      rosters.add(match.avatars.join(','));
      expect(new Set(match.avatars).size).toBe(6);
      for (const p of match.state.seats.slice(1)) {
        expect(BOT_PROFILES.find(q => q.nickname === p.nickname)?.avatar).toBe(match.avatars[p.seat]);
      }
    }
    expect(rosters.size).toBeGreaterThan(1);
  });

  it('点击牌友头像不展示打法或改变牌局', () => {
    const { tap, table, send } = device();
    tap('start');
    const match = table.model.match!;
    const seq = match.seq;
    for (const seat of match.state.seats.slice(1)) {
      const { x, y } = table.board.metrics!.seatPos[seat.seat]!;
      const scale = table.board.scale;
      expect(table.board.hit(x * scale, y * scale)).toBe('');
      send('down', x * scale, y * scale);
      const frame = send('up', x * scale, y * scale);
      expect(frame.ops.some(o => o[0] === 2 && o[5].startsWith(seat.nickname + ' · '))).toBe(false);
      expect(frame.save).toBeUndefined();
      expect(match.seq).toBe(seq);
    }
  });

  it('五套预设、两种副数、四档 AI 可在本机打完并带贡续局', () => {
    let tribute = false;
    for (let i = 0; i < RULE_PRESETS.length; i++)
      for (const decks of [4, 6] as const) {
        const options = { ...defaults, preset: i, decks, level: BOT_LEVELS[(i + decks) % 4], avatar: 9 };
        const first = deal(options, undefined, 100 + i);
        expect(new Set(first.avatars).size).toBe(6);
        for (let j = 0; j < 900 && !first.state.settlement; j++) advance(first);
        expect(first.state.settlement?.rankings.length).toBe(6);
        const second = deal(options, first, 200 + i);
        expect(second.state.roundNumber).toBe(2);
        expect(second.avatars).toEqual(first.avatars);
        expect(second.state.seats.map(p => p.nickname)).toEqual(first.state.seats.map(p => p.nickname));
        expect(second.series.wins[0] + second.series.wins[1]).toBe(1);
        while (second.state.phase !== 'PLAYING' && second.seq < 60) {
          tribute = true;
          advance(second);
        }
        expect(second.state.phase).toBe('PLAYING');
      }
    expect(tribute).toBe(true);
  }, 30000);

  it('普通过牌留一拍，封顶展示一次，真人操作不限时', () => {
    const match = deal(defaults, undefined, 0);
    expect(delay(match, false, 1)).toBe(0);
    const joker = match.state.seats[0].hand.find(c => c.rank === 'BJ')!;
    advance(match, { type: 'PLAY_CARDS', cardIds: [joker.id] });
    expect(delay(match, false, 1)).toBe(1700);
    expect(delay(match, false, 4)).toBeGreaterThan(1200);
    advance(match);
    expect(delay(match, false, 1)).toBe(0);

    const round = deal(defaults, undefined, 1);
    for (let i = 0; i < 300 && !round.state.settlement; i++) {
      advance(round);
      if (round.previous !== 'PASS' || round.state.turnSubState.kind !== 'NORMAL_CLOCKWISE') continue;
      expect(delay(round, true, 1)).toBe(1000);
      expect(delay(round, true, 2)).toBe(800);
      expect(delay(round, true, 4)).toBe(700);
      return;
    }
    throw Error('未遇到普通过牌');
  });

  it('单机节奏松紧有别：连过与普通跟牌让位给关键争牌与残局，四档有效且不改联机计时', () => {
    // 1. 连续过牌明显短于首过与普通跟牌，四档速度严格递减
    const round = deal(defaults, undefined, 1);
    let consecPassMs = 0, ordFollowMs = 0, duelMs = 0, onlineConsecMs = 0;
    let consec4 = 0, follow4 = 0;
    let speedsChecked = false;
    for (let i = 0; i < 400 && !round.state.settlement; i++) {
      advance(round);
      const s = round.state;
      if (s.phase !== 'PLAYING') continue;
      if (!consecPassMs && round.previous === 'PASS' && s.turnSubState.kind === 'NORMAL_CLOCKWISE') {
        const d1 = delay(round, true, 1);
        if (d1 < 1000) {
          consecPassMs = d1;
          consec4 = delay(round, true, 4);
          onlineConsecMs = delay(round, true, 1, 1, true);
          const tiers = [0.75, 1, 2, 4].map(sp => delay(round, true, sp));
          expect(tiers[0]).toBeGreaterThan(tiers[1]);
          expect(tiers[1]).toBeGreaterThan(tiers[2]);
          expect(tiers[2]).toBeGreaterThan(tiers[3]);
          speedsChecked = true;
        }
      }
      if (!ordFollowMs && round.previous === 'PLAY_CARDS' && s.turnSubState.kind === 'NORMAL_CLOCKWISE' &&
          s.seats.every(p => p.hand.length > 4) && !round.moment) {
        ordFollowMs = delay(round, true, 1);
        follow4 = delay(round, true, 4);
      }
      if (!duelMs && s.turnSubState.kind === 'GOUJI_OPPONENT') {
        duelMs = delay(round, true, 1);
      }
    }
    expect(speedsChecked).toBe(true);
    expect(consecPassMs).toBeGreaterThan(0);
    expect(consecPassMs).toBeLessThan(600);
    expect(onlineConsecMs).toBe(780); // 联机计时保持原值不变
    expect(ordFollowMs).toBeGreaterThan(consecPassMs * 2);
    expect(duelMs).toBeGreaterThan(ordFollowMs + 800);
    // 刚出完牌在 4x 仍保底可读时间，不被连过吃掉
    expect(follow4).toBeGreaterThanOrEqual(1120);
    expect(consec4).toBeLessThan(400);
  });

  it('单机对头争牌节奏按连续对头判定：普通牌后首次够级与非对头前置够级不压缩，再次对头才压缩', () => {
    const match = deal(defaults, undefined, 1);
    const makePlay = (seat: 0 | 1 | 2 | 3 | 4 | 5, baseRank: '10' | 'K' | 'A', isGouji: boolean) => ({
      seat,
      cards: [],
      baseRank,
      totalCount: 2,
      isGouji,
      isBurn: false,
    });
    const normalPlay = makePlay(0, '10', false);
    const firstGouji = makePlay(1, 'K', true);
    const secondGouji = makePlay(4, 'A', true);
    const otherGouji = makePlay(0, 'K', true);

    match.previous = 'PLAY_CARDS';
    match.moment = undefined;

    // 1. 普通跟牌后第一次成为够级：history.length === 2 但 duelLength === 1，不应压缩
    match.state.currentTrickHistory = [normalPlay, firstGouji];
    match.state.currentTrickLastPlay = firstGouji;
    match.state.turnSubState = { kind: 'GOUJI_OPPONENT', actor: 4, attacker: 1, lastPlay: firstGouji };
    expect(delay(match, true, 1)).toBe(3300);
    expect(delay(match, true, 1, 1, true)).toBe(3100);

    // 2. 前置有非对头座位的够级牌（seat 0 与 seat 1 非对头）：duelLength 仍为 1，不应压缩
    match.state.currentTrickHistory = [otherGouji, firstGouji];
    match.state.currentTrickLastPlay = firstGouji;
    match.state.turnSubState = { kind: 'GOUJI_OPPONENT', actor: 4, attacker: 1, lastPlay: firstGouji };
    expect(delay(match, true, 1)).toBe(3300);

    // 3. 对头（seat 4）再次压够级：duelLength === 2，连续对头争牌应压缩
    match.state.currentTrickHistory = [normalPlay, firstGouji, secondGouji];
    match.state.currentTrickLastPlay = secondGouji;
    match.state.turnSubState = { kind: 'GOUJI_OPPONENT', actor: 1, attacker: 4, lastPlay: secondGouji };
    expect(delay(match, true, 1)).toBe(2800);
    expect(delay(match, true, 1, 1, true)).toBe(2600);
  });

  it('观战加速只在本局走科后生效，续局与重启保留自己的节奏', () => {
    const match = deal(defaults, undefined, 4);
    while (!match.state.seats[0].finishRank && !match.state.settlement) advance(match);
    const save = JSON.stringify({ version: 1, match, settings: defaults, scene: 0, speed: 0.75, muted: false });
    const { table, tap, send } = device(1250, 740, save);
    const base = tap('resume').after;
    expect(base).toBeGreaterThan(0);
    expect(tap('watchSpeed').after).toBe(Math.round(base / 2));
    expect(tap('watchSpeed').after).toBe(Math.round(base / 4));
    const saved = send('tick').save!;
    expect(device(1250, 740, saved).table.model).toMatchObject({ speed: 0.75, watchSpeed: 1 });
    for (let i = 0; i < 300 && !table.model.match!.state.settlement; i++) send('tick');
    tap('next');
    expect(table.model).toMatchObject({ speed: 0.75, watchSpeed: 1 });
  });

  it('暂停时自动动作失效，进程重启后继续同一局，操作栏不随选择挪动', () => {
    const { table, tap, send } = device();
    tap('start');
    tap('paused');
    const match = table.model.match!;
    const initial = match.seq;
    expect(send('tick').after).toBe(0);
    expect(match.seq).toBe(initial);
    tap('history');
    tap('back');
    expect(table.model.sheet).toBe('paused');
    tap('back');
    for (let i = 0; i < 150 && !viewFor(match).allowedActions.length; i++) send('tick');
    expect(actor(match.state)).toBe(0);
    const targets = () =>
      table.board.targets.filter((t) => !t.key.startsWith('card') && t.key !== 'undo' && t.key !== 'clear');
    expect(table.board.targets.some((t) => t.key === 'undo' || t.key === 'clear')).toBe(false);
    const before = targets();
    tap('hint');
    expect(targets()).toEqual(before);
    expect(table.board.targets.filter((t) => t.key === 'undo' || t.key === 'clear').map((t) => t.key)).toEqual([
      'undo',
      'clear',
    ]);
    const controls = () => table.board.targets.filter((t) => !t.key.startsWith('card'));
    const picked = controls();
    tap('undo');
    expect(controls()).toEqual(before);
    tap('hint');
    expect(controls()).toEqual(picked);
    const selection = [...table.model.selected];
    const actions = match.tape!.actions.slice();
    const raw = JSON.parse(tap('home').save!);
    expect(raw.match.selection).toEqual({ seq:match.seq, ids:selection });
    expect(raw.match.tape.actions).toEqual(actions);
    tap('resume');
    expect([...table.model.selected]).toEqual(selection);
    const file = tap('sound').save;
    expect(file).toBeTruthy();
    const reopened = device(390, 844, file);
    reopened.tap('resume');
    expect([...reopened.table.model.selected]).toEqual(selection);
    expect(reopened.table.model.match).toEqual(JSON.parse(JSON.stringify(match)));
    expect(reopened.send('suspend').after).toBe(0);
    expect(reopened.table.model.sheet).toBe('paused');
  });

  it('单机触控可跨牌滑选，横竖屏和六副牌每张牌角都有命中区', () => {
    for (const [w, h] of [
      [320, 568],
      [390, 844],
      [844, 390],
      [1366, 768],
      [900, 900],
    ]) {
      const { table, send, tap } = device(w, h);
      tap('options');
      tap('deck1');
      tap('back');
      tap('start');
      const { board } = table;
      expect(board.handBoxes.length).toBe(table.model.match!.state.seats[0].hand.length);
      for (const c of board.handBoxes) {
        expect(board.hit(c.visibleX * board.scale, c.visibleY * board.scale)).toBe('card' + c.id);
        expect(c.x + c.width).toBeLessThanOrEqual(board.w + 0.1);
        expect(c.y + c.height).toBeLessThanOrEqual(board.h + 0.1);
      }
      const first = board.handBoxes.filter((b) => b.row === 0 && !b.locked);
      expect(first.length).toBeGreaterThan(2);
      send('down', first[0].visibleX * board.scale, first[0].visibleY * board.scale);
      send('drag', first[2].visibleX * board.scale, first[2].visibleY * board.scale);
      expect(table.model.selected).toEqual(new Set(first.slice(0, 3).map((c) => c.id)));
    }
  });

  it('竖屏五景的主体在屏内，切换夜景不改变选牌或出牌区', () => {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
    ]) {
      const { table, tap } = device(width, height);
      tap('start');
      const card = table.board.handBoxes.find((b) => !b.locked)!;
      const { scale } = table.board;
      for (const type of ['down', 'up'])
        table.event(type, width, height, card.visibleX * scale, card.visibleY * scale);
      const { selected } = table.model;
      expect(selected.size).toBeGreaterThan(0);
      const targets = table.board.targets;
      const original = table.board.ops.filter((op) => op[0] === 1 && /^(card|avatar)/.test(op[5]));
      for (const landmark of [0.22, 0.165, 0.12, 0.082, 0.782]) {
        const { ops } = tap('scene');
        const [, x, , w] = ops[0];
        expect(x + w * landmark).toBeGreaterThan(0);
        expect(x + w * landmark).toBeLessThan(table.board.w);
        expect(ops.some((op) => op[5] === 'night-button.png')).toBe(landmark === 0.22);
        expect(ops.filter((op) => op[0] === 1 && /^(card|avatar)/.test(op[5]))).toEqual(original);
        expect(table.board.targets).toEqual(targets);
        expect(table.model.selected).toEqual(selected);
      }
    }
  });

  it('损坏存档不得静默覆盖', () => {
    const { table, tap } = device(390, 844, 'invalid');
    expect(table.model.sheet).toBe('damaged');
    tap('back');
    expect(tap('sound').save).toBeUndefined();
    expect(tap('start').save).toBeUndefined();
    expect(tap('start').save).toBeTruthy();
  });
});
