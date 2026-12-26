import { expect, it } from 'vitest';
import { BOT_LEVELS, PRESET_JINAN_TIE2, RULE_PRESETS, mergeRuleConfig, PRESET_SHANDONG_BIESAN as rules, type Rank, type TributeRequirement } from '@gouji/shared';
import { applyAction, chooseBotAction, createDeckForMode, createMatchState, dealSixHands, initTributePhase, projectStateForSeat, returnTributeIssue, suggestedTribute } from '../src/index.js';

const seats = ([0,1,2,3,4,5] as const).map(seat =>
  ({seat, playerId:String(seat), nickname:String(seat), isBot:true})
) as Parameters<typeof createMatchState>[0]['seats'];

const debts: TributeRequirement[] = [
  {fromSeat:0,toSeat:1,reason:'LUO',count:2},
  {fromSeat:0,toSeat:1,reason:'MEN',count:1},
  {fromSeat:0,toSeat:3,reason:'DIAN',count:1},
  {fromSeat:0,toSeat:5,reason:'SHAO',count:1},
];

function setup(ranks: Rank[], due = debts) {
  const {state} = createMatchState({rules,seats,seed:107,matchId:'test'});
  const cards = createDeckForMode(rules);
  state.seats[0].hand = ranks.map(rank=>cards.splice(cards.findIndex(c=>c.rank===rank),1)[0]!);
  return initTributePhase(state,due).state;
}

it('用最后一张 2 买三后不再进贡，不要求拿 A 补', () => {
  const {state} = createMatchState({rules,seats,seed:107,matchId:'buy',
    previousTributes:[{fromSeat:1,toSeat:4,count:1,reason:'DIAN'}]});
  expect(state.buyThreeRecords.find(t=>t.buyer===1)?.paidCard?.rank).toBe('2');
  expect(state.seats[1].hand.every(c=>c.weight<15)).toBe(true);
  expect(state.phase).toBe('PLAYING');
  expect(state.pendingTributes).toEqual([]);
  expect(state.tributeRecords).toEqual([]);
});

it('应贡五张实际有四张，按点烧闷落分配并只还实收数', () => {
  const state = setup(['2','A','BJ','SJ','2','3','4']);
  expect(state.pendingTributes.map(t=>[t.reason,t.count])).toEqual([['DIAN',1],['SHAO',1],['MEN',1],['LUO',1]]);
  const suggested = suggestedTribute(projectStateForSeat(state,0));
  expect(suggested.map(c=>c.rank)).toEqual(['BJ','SJ','2','2']);
  for (const level of BOT_LEVELS) {
    expect(chooseBotAction(state,0,level)).toEqual({type:'SUBMIT_TRIBUTE',cardIds:suggested.map(c=>c.id)});
  }
  const invalid = state.seats[0].hand.slice(0,4);
  expect(()=>applyAction(state,0,{type:'SUBMIT_TRIBUTE',cardIds:invalid.map(c=>c.id)})).toThrow('最大');
  let s = applyAction(state,0,{type:'SUBMIT_TRIBUTE',cardIds:suggested.map(c=>c.id).reverse()}).state;
  for (const actor of [1,3,5] as const) s = applyAction(s,actor,chooseBotAction(s,actor)).state;
  expect(s.phase).toBe('PLAYING');
  expect(s.tributeRecords.map(t=>[t.reason,t.tributeCards[0]!.rank,t.returnCards.length]))
    .toEqual([['DIAN','BJ',1],['SHAO','SJ',1],['MEN','2',1],['LUO','2',1]]);
});

it('一人交光不影响别人进贡，收到的王不拿来补欠贡', () => {
  const s = setup(['A','K','4','3']);
  s.seats[1].hand = createDeckForMode(rules).filter(c=>c.rank==='BJ').slice(0,1);
  const t = initTributePhase(s,[...debts,{fromSeat:1,toSeat:0,count:1,reason:'SHAO'}]).state;
  expect(t.pendingTributes).toHaveLength(1);
  const ret = applyAction(t,1,chooseBotAction(t,1)).state;
  expect(ret.phase).toBe('RETURNING_TRIB');
  expect(projectStateForSeat(ret,0).allowedActions).toEqual(['RETURN_TRIBUTE']);
  const play = applyAction(ret,0,chooseBotAction(ret,0)).state;
  expect(play.phase).toBe('PLAYING');
  expect(play.tributeRecords).toHaveLength(1);
  expect(play.seats[0].hand[0]!.rank).toBe('BJ');
});

it.each([[66,3,'SJ'],[105,5,'BJ']] as const)('济南牌局 %i 缺 3 又没钱，座位 %i 保留 %s', (seed,seat,joker) => {
  const original = dealSixHands(PRESET_JINAN_TIE2,seed)[seat];
  expect(original.some(c=>c.rank==='2' || c.rank==='3')).toBe(false);
  expect(original.some(c=>c.rank===joker)).toBe(true);
  const {state} = createMatchState({rules:PRESET_JINAN_TIE2,seed,seats,matchId:'no-money'});
  expect(state.buyThreeRecords.find(r=>r.buyer===seat)).toMatchObject({
    paidCard:null, seller:null, receivedThree:null, exempted:true,
  });
  expect(state.seats[seat].hand).toEqual(original);
});

it('所有预设只用 2 买三，老客户端的王代付选项不再生效', () => {
  for (const preset of RULE_PRESETS) expect(preset.bieSan.buyCurrency).toEqual(['2']);
  const legacy = JSON.parse('{"bieSan":{"buyCurrency":["SJ","BJ","2"]}}');
  const config = mergeRuleConfig(PRESET_JINAN_TIE2,legacy);
  expect(config.bieSan.buyCurrency).toEqual(['2']);
  const {state} = createMatchState({rules:config,seed:2,seats,matchId:'money'});
  expect(state.buyThreeRecords.find(r=>r.buyer===1)?.paidCard?.rank).toBe('2');
});

it('单 3 玩法联邦赠三仍然免费，只有买三才花 2', () => {
  const {state} = createMatchState({rules,seed:1,seats,matchId:'gift'});
  expect(state.buyThreeRecords.find(r=>r.buyer===0)).toMatchObject({
    seller:4, paidCard:null, receivedThree:{rank:'3'}, exempted:false,
  });
  expect(state.buyThreeRecords.find(r=>r.buyer===2)?.paidCard?.rank).toBe('2');
});

it('只憋三不自动买三时，缺 3 的玩家免憋，能正常领牌和还贡', () => {
  const config = mergeRuleConfig(PRESET_JINAN_TIE2, { bieSan: { autoBuyThree: false } });
  const { state } = createMatchState({rules: config, seed: 66, seats, matchId: 'no-buy', firstLeadSeat: 3});
  expect(state.seats[3].hand).toEqual(dealSixHands(config, 66)[3]);
  expect(state.seats[3].exemptBieSan).toBe(true);
  expect(state.buyThreeRecords.find(r => r.buyer === 3)).toMatchObject({exempted: true, paidCard: null});
  for (const level of BOT_LEVELS) {
    expect(() => applyAction(state, 3, chooseBotAction(state, 3, level))).not.toThrow();
  }
  const due = initTributePhase(state, [{ fromSeat: 0, toSeat: 3, reason: 'LUO', count: 1 }]).state;
  const received = applyAction(due, 0, chooseBotAction(due, 0)).state;
  expect(applyAction(received, 3, chooseBotAction(received, 3)).state.phase).toBe('PLAYING');
});

it('缺 3 又无 2 时尊重重发选项，贡单只在最终发牌后执行', () => {
  const config = mergeRuleConfig(PRESET_JINAN_TIE2, { bieSan: { noThreeFallback: 'redealt' } });
  const { state } = createMatchState({rules: config, seed: 66, seats, matchId: 'redeal', previousTributes: debts});
  expect(state.seed).toBeGreaterThan(66);
  const fresh = createMatchState({rules: config, seed: state.seed, seats, matchId: 'fresh', previousTributes: debts}).state;
  expect(state.seats).toEqual(fresh.seats);
  expect(state.pendingTributes).toEqual(fresh.pendingTributes);
  expect(state.buyThreeRecords).toEqual(fresh.buyThreeRecords);
});

it('两张 3 都可单选还贡，但不能同时还掉最后的 3，界面和引擎一致', () => {
  const config = mergeRuleConfig(PRESET_JINAN_TIE2, { tribute: { antiTributeRule: 'none' } });
  const { state } = createMatchState({ rules: config, seed: 13, seats, matchId: 'returns' });
  const deck = createDeckForMode(config);
  const threes = deck.filter(c => c.rank === '3').slice(0, 2);
  const low = deck.find(c => c.rank === '7')!;
  state.seats[1].hand = [...threes, low];
  state.seats[1].exemptBieSan = false;
  state.seats[0].hand = deck.filter(c => c.rank === '2').slice(0, 2);
  const owing = initTributePhase(state, [{ fromSeat:0, toSeat:1, reason:'LUO', count:2 }]).state;
  const paid = applyAction(owing,0,chooseBotAction(owing,0)).state;
  const view = projectStateForSeat(paid,1);
  for (const cards of [threes, ...threes.map(c => [c, low])]) {
    const issue = returnTributeIssue(view.myHand, cards, config, view.seats[1].exemptBieSan);
    const submit = () => applyAction(paid,1,{type:'RETURN_TRIBUTE', cardIds:cards.map(c => c.id)});
    if (cards === threes) {
      expect(issue).toContain('保留');
      expect(submit).toThrow(issue);
    } else {
      expect(issue).toBeUndefined();
      expect(submit().state.phase).toBe('PLAYING');
    }
  }
});
