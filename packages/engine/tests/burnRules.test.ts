import { expect, it } from 'vitest';
import { BOT_LEVELS, mergeRuleConfig, PRESET_SHANDONG_BIESAN as base, type Rank, type RuleConfig,
  type SeatIndex } from '@gouji/shared';
import { applyAction, chooseBotAction, createDeckForMode, createMatchState, finalizeRound,
  projectStateForSeat, type GameState } from '../src/index.js';

const seats = ([0,1,2,3,4,5] as const).map(seat => ({
  seat, nickname: String(seat), playerId: String(seat), isBot: true,
})) as Parameters<typeof createMatchState>[0]['seats'];
const all = { burnFirst: true, canBurnTeammate: true, firstHandJieShao: true, allowCounterBurn: true };
function table(options: Partial<RuleConfig['shaoPai']>, hands: Partial<Record<SeatIndex, Rank[]>> = {}) {
  const rules = mergeRuleConfig(base, { shaoPai: options, endgame: { allowYield: true } });
  const { state } = createMatchState({matchId:'burn', seed:17, seats, rules, firstLeadSeat:0});
  const pool = createDeckForMode('full_216');
  for (const p of state.seats) {
    p.openedPoint = true;
    const ranks: Rank[] = hands[p.seat] ?? (p.seat === 0 ? ['Q','Q','Q','8','9','3'] : ['7','3']);
    p.hand = ranks.map(rank => {
      const i = pool.findIndex(c => c.rank === rank);
      if (i < 0) throw Error('测试牌不足');
      return pool.splice(i,1)[0]!;
    });
  }
  return state;
}
function put(s: GameState, seat: SeatIndex, n: number, asBurn = false) {
  return applyAction(s, seat, {type:'PLAY_CARDS', cardIds:s.seats[seat].hand.slice(0,n).map(c => c.id), asBurn});
}
function putRanks(s: GameState, seat: SeatIndex, ranks: Rank[], asBurn = false) {
  const hand = [...s.seats[seat].hand];
  const cardIds = ranks.map(rank => {
    const at = hand.findIndex(c => c.rank === rank);
    if (at < 0) throw Error('手中没有 ' + rank);
    return hand.splice(at,1)[0]!.id;
  });
  return applyAction(s,seat,{type:'PLAY_CARDS',cardIds,asBurn});
}
const pass = (s: GameState, seat: SeatIndex) => applyAction(s, seat, {type:'PASS'}).state;
const kings: Rank[] = ['K','K','K','7','SJ','3'];

it('烧牌优先先问出牌人的联邦，队内按座次，拒绝后不再让或烧', () => {
  const s = table(all, {1:kings,2:kings,4:kings,5:kings});
  let t = put(s,0,3).state;
  expect(t.turnSubState).toMatchObject({kind:'BURN_WINDOW',actor:2,queue:[4,1,5]});
  for (const seat of [2,4,1,5] as const) {
    expect(projectStateForSeat(t,seat).allowedActions).toEqual(['BURN_PLAY','PASS']);
    t = pass(t,seat);
  }
  expect(projectStateForSeat(t,3).allowedActions).toEqual(['PLAY_CARDS','PASS']);
  expect(() => put(t,3,1,true)).toThrow('当前不能烧牌');
  expect(pass(t,3).turnSubState).toMatchObject({kind:'LEAD',actor:0});
});

it('联邦优先可单开，仍由对头先表态。未开点和烧牌总开关都生效', () => {
  const s = table({canBurnTeammate:true}, {1:kings,2:kings,4:kings});
  s.seats[4].openedPoint = false;
  const t = put(s,0,3).state;
  expect(t.turnSubState).toMatchObject({kind:'GOUJI_OPPONENT',actor:3});
  expect(pass(t,3).turnSubState).toMatchObject({kind:'BURN_WINDOW',actor:2,queue:[1]});
  s.rules = mergeRuleConfig(s.rules, {shaoPai:{...all,enabled:false}});
  const off = put(s,0,3).state;
  expect(projectStateForSeat(off,3).allowedActions).toEqual(['PLAY_CARDS','PASS']);
  expect(pass(off,3).turnSubState.kind).toBe('LEAD');
});

it('首手可直接解烧，不要求开点，不罚烧贡。放过首手后不再能解，出完才烧成', () => {
  const s = table({firstHandJieShao:true}, {1:kings,4:['A','A','A','8','BJ','3']});
  s.seats[4].openedPoint = false;
  const burn = put(pass(put(s,0,3).state,3),1,3,true).state;
  expect(projectStateForSeat(burn,4).allowedActions).toEqual(['PLAY_CARDS','PASS']);
  const broken = put(burn,4,3);
  expect(broken.events).toContainEqual({type:'BURN_BROKEN',burner:1,bySeat:4});
  expect(broken.state.seats[1]).toMatchObject({burningActive:false,burnCreditors:[],burnTargetSeat:null});
  const follow = putRanks(pass(burn,4),1,['7','SJ']).state;
  expect(follow.turnSubState).toMatchObject({kind:'LEAD',actor:1});
  expect(projectStateForSeat(follow,4).currentTrick.uncontestedBurn?.seat).toBe(1);
  expect(() => put(follow,4,2)).toThrow('还没轮到你');
  expect(follow.seats[1].shaoSuccessCount).toBe(0);
  const finish = put(follow,1,1);
  expect(finish.state.uncontestedBurn).toBeUndefined();
  expect(finish.events).toContainEqual({type:'BURN_SUCCEEDED',burner:1,target:0});
});

it('原被烧者能反烧，重新给新对头一次解烧机会，不向前一手重复收贡', () => {
  const s = table({burnFirst:true,allowCounterBurn:true,firstHandJieShao:true},
    {0:['Q','Q','Q','A','A','A','9','BJ','3'],1:kings});
  const t = put(put(s,0,3).state,1,3,true).state;
  expect(t.turnSubState).toMatchObject({kind:'BURN_WINDOW',actor:0});
  expect(() => put(t,0,3)).toThrow('必须声明为烧牌');
  const counter = putRanks(t,0,['A','A','A'],true);
  expect(counter.events).toContainEqual({type:'BURN_STARTED',burner:0,target:1,counter:true});
  expect(counter.state.seats[1]).toMatchObject({burningActive:false,burnCreditors:[]});
  expect(counter.state.turnSubState).toMatchObject({kind:'GOUJI_OPPONENT',actor:3});
  const run = put(pass(counter.state,3),0,2).state;
  const finish = put(run,0,1).state;
  finalizeRound(finish,[]);
  expect(finish.settlement!.nextTributes.filter(t=>t.reason==='SHAO')).toEqual([
    {reason:'SHAO',fromSeat:1,toSeat:0,count:1},
  ]);
});

it('非对头可反烧后续挂王牌，关闭反烧时没有此机会', () => {
  for (const allowCounterBurn of [true,false]) {
    const s = table({firstHandJieShao:true,allowCounterBurn}, {1:['K','K','K','7','SJ','8','BJ','3'],2:['9','BJ','3']});
    const burn = put(pass(put(s,0,3).state,3),1,3,true).state;
    const follow = putRanks(pass(burn,4),1,['7','SJ']).state;
    if (!allowCounterBurn) {
      expect(follow.turnSubState).toMatchObject({kind:'LEAD',actor:1,mustHangJoker:true});
      continue;
    }
    expect(follow.turnSubState).toMatchObject({kind:'BURN_WINDOW',actor:2});
    expect(put(follow,2,2,true).state.turnSubState).toMatchObject({kind:'GOUJI_OPPONENT',actor:5});
    for (const level of BOT_LEVELS) {
      expect(chooseBotAction(follow,2,level)).toMatchObject({type:'PLAY_CARDS',asBurn:true});
    }
  }
});

it('高手和大师可安全接走联邦的牌，但不抢联邦开点或收尾', () => {
  const s = table(all, {0:['Q','Q','Q','4','7','8','9','3'],2:['K','K','BJ','3']});
  for (const level of ['expert','master'] as const) {
    const t = put(s,0,3).state;
    expect(chooseBotAction(t,2,level)).toMatchObject({type:'PLAY_CARDS',asBurn:true});
    t.seats[0].openedPoint = false;
    expect(chooseBotAction(t,2,level).type).toBe('PASS');
    t.seats[0].openedPoint = true;
    t.seats[0].hand = t.seats[0].hand.slice(-2);
    expect(chooseBotAction(t,2,level).type).toBe('PASS');
  }
});

it('四档 AI 在全部 16 种组合下完成对局，不越权出牌或重复起烧', () => {
  for (let bits=0; bits<16; bits++) {
    const rules = mergeRuleConfig(base, {endgame:{allowYield:true}, shaoPai:{
      burnFirst:!!(bits&1),canBurnTeammate:!!(bits&2),firstHandJieShao:!!(bits&4),allowCounterBurn:!!(bits&8),
    }});
    for (const level of BOT_LEVELS) {
      let { state } = createMatchState({matchId:'matrix',rules,seed:813+bits,seats,firstLeadSeat:0});
      let steps=0;
      while (state.phase === 'PLAYING' && ++steps < 1000) {
        const seat = state.turnSubState.actor;
        const choice = chooseBotAction(state,seat,level);
        const next = applyAction(state,seat,choice);
        if (next.state.seats.filter(p=>p.burningActive).length > 1) throw Error('重复起烧');
        state = next.state;
      }
      expect(state.phase).toBe('ROUND_END');
    }
  }
}, 30000);

it('反烧闷住单 3 恰好剩四人，新对头仍有首手解烧权，旁家不能免费截烧', () => {
  const s = table(all,{0:['Q','Q','Q','A','A','A','9','SJ','3'],1:['K','K','K','3'],2:['2','2','2','3']});
  s.seats[5].finishRank = 1;
  s.seats[5].hand = [];
  s.finishOrder = [5];
  s.seats[2].openedPoint = false;
  const attack = put(s,0,3).state;
  const burning = put(attack,1,3,true).state;
  const counter = putRanks(burning,0,['A','A','A'],true);
  expect(counter.state.seats[1]).toMatchObject({finishRank:6,wasMenedBy:0,burnCreditors:[]});
  expect(counter.state.luanChanActive).toBe(true);
  expect(counter.state.turnSubState).toMatchObject({kind:'GOUJI_OPPONENT',actor:3});
  expect(projectStateForSeat(counter.state,2).allowedActions).toEqual([]);
  const lead = pass(counter.state,3);
  expect(lead.turnSubState).toMatchObject({kind:'LEAD',actor:0,mustHangJoker:true});
  const last = put(lead,0,2).state;
  const finish = put(last,0,1).state;
  expect(finish.turnSubState.kind).toBe('NORMAL_CLOCKWISE');
  expect(finish.seats[1].burnCreditors).toEqual([0]);
});

it('起烧闷掉敌方最后一人直接结算，未出完不算烧成也不遗留挂王状态', () => {
  const s = table({ burnFirst: true }, { 0: ['Q','Q','Q','3'], 1: kings });
  s.rules = mergeRuleConfig(s.rules, { endgame: { playToFive: false, luanChanTrigger: 3 } });
  for (const [seat, rank] of [[2,1],[4,2]] as const) {
    s.seats[seat].finishRank = rank;
    s.seats[seat].hand = [];
    s.finishOrder.push(seat);
  }
  const result = put(put(s,0,3).state,1,3,true);
  expect(result.state.phase).toBe('ROUND_END');
  expect(result.state.seats[1]).toMatchObject({ burningActive: false, burnTargetSeat: null, shaoSuccessCount: 0 });
  expect(result.state.settlement!.nextTributes.filter(t => t.reason !== 'LUO'))
    .toEqual([{fromSeat: 0, toSeat: 1, reason: 'MEN', count: 1}]);
  expect(result.events.filter(e => e.type === 'ROUND_ENDED')).toHaveLength(1);
});
