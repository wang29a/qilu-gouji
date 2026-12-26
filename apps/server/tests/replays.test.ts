import { applyAction, chooseBotAction, createFullFourDecks, projectStateForSeat, restoreDecision } from '@gouji/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { personalRecord, RULE_PRESETS, type PlayerTableView } from '@gouji/shared';
import { createDb } from '../src/db/schema.js';
import { RoomManager } from '../src/room/RoomManager.js';

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(0); });
afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); });

function setup(two = false) {
  const db = createDb(':memory:');
  const views: PlayerTableView[] = [];
  const manager = new RoomManager(db, (id, msg) => {
    if (id === 'h' && msg.type === 'game:view_sync') views.push(msg.view);
  });
  const room = manager.createRoom('h', '房主', '牌桌', RULE_PRESETS[0].id);
  if (two) manager.joinRoom('g', '牌友', room.roomId);
  room.fillBots();
  if (two) room.setReady('g', true);
  room.setReady('h', true);
  return { manager, room, db, views };
}

it('keeps hands private until all humans have left an unfinished game', () => {
  const { manager, room, db, views } = setup(true);
  const id = views[0].matchId;
  room.toggleTrustee('h', true);
  vi.advanceTimersToNextTimer();
  expect(db.getReplay('h', id)).toBeUndefined();
  manager.leaveRoom('h');
  expect(db.listReplays('h')).toEqual([]);
  manager.leaveRoom('g');
  expect(db.getReplay('h', id)?.viewer).toBe(0);
  expect(db.getReplay('g', id)?.viewer).toBe(1);
  expect(db.getReplay('g', id)?.settlement).toBeNull();
  expect(db.getReplay('g', id)?.players[0].nickname).toBe('房主');
  expect(db.getReplay('other', id)).toBeUndefined();
  expect(db.listReplays('other')).toEqual([]);
});

it('reconstructs the real hands at every step, including the next round after tribute', () => {
  const { room, db, views } = setup();
  for (let round = 1; round <= 2; round++) {
    if (round === 2) { views.length = 0; room.startNextRound(); }
    room.toggleTrustee('h', true);
    vi.runAllTimers();
    const end = views.at(-1)!;
    const game = db.getReplay('h', end.matchId)!;
    expect(game.settlement).toEqual(end.settlement);
    expect(game.tributes).toEqual(end.tributeRecords);
    expect(game.players[0].hand).toEqual(views.find(v => v.phase === 'PLAYING')!.myHand);
    const hands = game.players.map(p => new Set(p.hand.map(c => c.id)));
    for (const step of game.steps) {
      for (const card of step.cards) expect(hands[step.seat].delete(card.id)).toBe(true);
    }
    expect(hands.map(h => h.size)).toEqual(end.seats.map(s => s.handCount));
    expect(JSON.stringify(game)).not.toContain('playerId');
    expect(db.listReplays('h')).toHaveLength(round);
  }
});

it('restores decisions after tribute without altering the source replay or the official record', () => {
  const { room, db, views } = setup();
  for (let round = 1; round <= 2; round++) {
    if (round === 2) room.startNextRound();
    room.toggleTrustee('h', true);
    vi.runAllTimers();
    const game = db.getReplay('h', views.at(-1)!.matchId)!;
    const original = structuredClone(game);
    const decisions = game.steps.flatMap((s,i) => s.seat === game.viewer ? [i] : []);
    const index = decisions[Math.floor(decisions.length/2)];
    const state = restoreDecision(game, index);
    const projected = projectStateForSeat(state,game.viewer);
    const actual = views.filter(v => v.matchId === game.summary.matchId && v.phase === 'PLAYING');
    expect(actual.some(v => JSON.stringify(v.currentTrick) === JSON.stringify(projected.currentTrick) &&
      JSON.stringify(v.myHand) === JSON.stringify(projected.myHand) && v.turnSubState.actor === 0)).toBe(true);
    expect(projected.spectatorHands).toBeUndefined();
    expect(state.tributeRecords).toEqual(game.tributes);
    expect(game.summary.humans).toBe(1);
    expect(game.summary.mode).toBe('free');
    expect(game.rules).toEqual(room.rules);
    expect(() => restoreDecision({...game,rules:undefined}, index)).toThrow();
    expect(() => restoreDecision(game, game.steps.findIndex(s => s.seat !== 0))).toThrow();
    let practice = state;
    for(let i=0; i<500 && !practice.settlement; i++) {
      const actor = practice.turnSubState.actor;
      practice = applyAction(practice, actor, chooseBotAction(practice,actor,game.summary.level)).state;
    }
    expect(practice.settlement).toBeTruthy();
    expect(game).toEqual(original);
    expect(db.listRecords('h')).toHaveLength(round);
    expect(db.listRecords('other')).toEqual([]);
    expect(db.listRecords('h')[0]).not.toHaveProperty('players');
    expect(db.getReplay('h',game.summary.matchId)).toEqual(original);
  }
});

it('uses actual anti-tribute and counterburn events to credit achievements', () => {
  const { room,db,views } = setup();
  room.toggleTrustee('h', true);
  vi.runAllTimers();
  const game = db.getReplay('h',views.at(-1)!.matchId)!;
  const rank = game.settlement!.rankings.find(s => s.seat === 0)!;
  rank.finishRank = 1;
  rank.shaoCount = 1;
  game.players[0].hand = createFullFourDecks().filter(c=>c.rank === 'BJ');
  game.steps = [{seat:0, kind:'PLAY_CARDS', cards:[], lead:true, events:[
    {type:'BURN_STARTED',burner:0,target:1,counter:true},
    {type:'BURN_SUCCEEDED',burner:0,target:1},
    {type:'MEN_EXECUTED',bySeat:0,victim:1},
    {type:'MEN_EXECUTED',bySeat:0,victim:3},
  ]}];
  expect(personalRecord(game,0)?.badges).not.toContain('resist');
  game.antiTribute = [0];
  expect(personalRecord(game,0)?.badges).toEqual(expect.arrayContaining(['resist','double','counter']));
  expect(personalRecord({...game,settlement:null},0)).toBeNull();
  game.steps[0].events.push({type:'BURN_STARTED',burner:0,target:3});
  expect(personalRecord(game,0)?.badges).not.toContain('counter');
  game.rules!.shaoPai.allowCounterBurn = !game.rules!.shaoPai.allowCounterBurn;
  expect(personalRecord(game,0)?.rules).toContain('反烧');
});

it('生涯按当前玩家结算并区分联邦与个人贡牌，记录托管和烧漏', () => {
  const {room,db,views}=setup();
  room.toggleTrustee('h',true);
  vi.runAllTimers();
  const game=db.getReplay('h',views.at(-1)!.matchId)!;
  const me=game.settlement!.rankings.find(p=>p.seat===0)!;
  expect(db.listRecords('h')[0]).toMatchObject({score:me.scoreDelta,auto:true,trapped:me.wasMened});
  game.settlement!.nextTributes=[
    {fromSeat:2,toSeat:0,count:2,reason:'LUO'},
    {fromSeat:0,toSeat:3,count:1,reason:'DIAN'},
    {fromSeat:1,toSeat:4,count:1,reason:'SHAO'},
  ];
  game.steps=[{seat:0,kind:'PASS',lead:false,cards:[],events:[
    {type:'POINT_FORFEITED',seat:0},{type:'BURN_FAILED',burner:0,penalty:'extra_tribute'},
    {type:'BURN_FAILED',burner:3,penalty:'extra_tribute'},
  ]}];
  game.rules!.menPai.enabled=false;
  expect(personalRecord(game,0)).toMatchObject({
    dues:[{reason:'LUO',delta:2},{reason:'DIAN',delta:-1}],net:0,trapped:null,forfeited:true,failedBurns:1,auto:null,
  });
  expect(personalRecord({...game,partial:true},0)).toBeNull();
});

it('新增 7 项单局实战成就、名士结缘位掩码及旧版缓存自动升版均正确工作', () => {
  const { room, db, views } = setup();
  room.toggleTrustee('h', true);
  vi.runAllTimers();
  const game = db.getReplay('h', views.at(-1)!.matchId)!;

  // Configure a rich winning master match by viewer 0 (team 0: seats 0, 2, 4)
  game.summary.level = 'master';
  game.settlement!.winningTeam = 0;
  for (const r of game.settlement!.rankings) {
    if (r.seat === 0) { r.finishRank = 1; r.shaoCount = 1; r.openedPoint = true; }
    if (r.seat === 2) { r.finishRank = 2; r.openedPoint = true; }
    if (r.seat === 4) { r.finishRank = 3; r.openedPoint = true; }
    if (r.seat === 1) { r.finishRank = 4; }
    if (r.seat === 3) { r.finishRank = 5; }
    if (r.seat === 5) { r.finishRank = 6; }
  }
  game.settlement!.nextTributes = [
    { fromSeat: 1, toSeat: 0, count: 2, reason: 'LUO' },
    { fromSeat: 3, toSeat: 0, count: 1, reason: 'SHAO' },
  ];
  game.players[0].exemptBieSan = false;
  game.steps = [
    {
      seat: 0, kind: 'PLAY_CARDS', lead: true, auto: false,
      cards: [{ id: 1, deck: 0, rank: 'K', suit: 'S', weight: 13 }], // 孔子 (bit 8)
      events: [
        { type: 'BURN_BROKEN', burner: 1, bySeat: 0 },
        { type: 'JIE_FENG', seat: 0 },
      ],
    },
    {
      seat: 0, kind: 'PLAY_CARDS', lead: true, auto: false,
      cards: [{ id: 2, deck: 0, rank: '3', suit: 'H', weight: 3 }],
      events: [{ type: 'PLAYER_FINISHED_RANK', seat: 0, rank: 1 }],
    },
  ];

  const rec = personalRecord(game, 0)!;
  expect(rec.badges).toEqual(
    expect.arrayContaining(['sweep', 'blaze', 'rescue', 'windwin', 'purethree', 'harvest', 'masterwin', 'opened'])
  );
  expect(rec.courtMask).toBe(1 << 8);

  // Exempt seat must not receive purethree; losing match must not light courtMask
  game.players[0].exemptBieSan = true;
  expect(personalRecord(game, 0)!.badges).not.toContain('purethree');
  game.settlement!.winningTeam = 1;
  expect(personalRecord(game, 0)!.courtMask).toBe(0);
  expect(personalRecord(game, 0)!.badges).not.toContain('masterwin');
});
