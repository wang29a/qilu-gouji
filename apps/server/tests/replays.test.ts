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
