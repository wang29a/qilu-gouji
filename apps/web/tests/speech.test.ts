import { ALL_RANKS_ASC, type Rank, type PlayerTableView } from '@gouji/shared';
import { expect, it } from 'vitest';
import { cardCall, reaction, recordedCall } from '@gouji/table/speech';
import calls from '../src/assets/audio/calls.json';
import voices from '../src/assets/audio/voices.json';

const cards = (...ranks: Rank[]) => ranks.map(rank => ({ rank }));

it('reads exposed ranks in order including actual attachments, not substitute counts', () => {
  expect(cardCall(cards('SJ', '8', '8'), '帽')).toEqual(['pair', '8', 'hang', 'SJ']);
  expect(cardCall(cards('BJ', '2', 'J', '2', 'J', 'J', 'BJ'), '尖')).toEqual(['n3', 'J', 'attach', 'twos', 'BJ2']);
  expect(cardCall(cards('2', 'Q', 'SJ'), '帽')).toEqual(['Q', 'attach', '2', 'hang', 'SJ']);
  expect(cardCall(cards('BJ', 'SJ'), '尖')).toEqual(['SJ', 'BJ']);
  expect(cardCall(cards('2', '2'), '帽')).toEqual(['pair', '2']);
  expect(cardCall(cards('A', 'A'), '帽')).toEqual(['pair', 'hat']);
  expect(cardCall(cards('A', 'A'), '尖')).toEqual(['pair', 'A']);
});

it('has recordings for all counts supported by six decks, including hanging multiple jokers', () => {
  for (const rank of ALL_RANKS_ASC) {
    const joker = rank === 'BJ' || rank === 'SJ';
    for (let n = 1; n <= (joker ? 6 : 24); n++) {
      const hand = Array.from({ length: n }, () => ({ rank }));
      const mixed = joker || rank === '2' ? [...cards('A'), ...hand] : hand;
      for (const word of cardCall(hand, '尖').concat(cardCall(mixed, '帽'))) {
        expect(calls).toHaveProperty(word);
      }
    }
  }
  for (let id = 0; id < 6; id++) {
    for (const cue of ['lead','duel','counter','open','burn','success','fail','trapped','trap','head','wind','pass']) {
      expect(voices).toHaveProperty(id + '-' + cue);
    }
  }
});

it('follows the bot through seat swaps and never speaks for a human in trustee mode', () => {
  const view = { seats: [
    { isBot: false, nickname: '李清照', trustee: true },
    { isBot: true, nickname: '吕雉' },
  ] } as PlayerTableView;
  expect(reaction(view, [{ type: 'POINT_OPENED', seat: 0, viaBurn: false }], 9, false)).toBeUndefined();
  expect(reaction(view, [
    { type: 'GOUJI_TRIGGERED', attacker: 1, defender: 4 },
    { type: 'BURN_STARTED', burner: 1, target: 0 },
  ], 9, false)?.key).toBe('3-burn');
  expect(reaction(view, [{ type: 'MEN_EXECUTED', victim: 0, bySeat: 1 }], 9, false)?.key).toBe('3-trap');
});

it('uses a continuous recording for common hands and keeps every attachment in unusual ones', () => {
  const read = (...ranks: Rank[]) => recordedCall(cardCall(cards(...ranks), '尖'), calls);
  expect(read('8', '8', 'SJ')).toEqual(['pair 8 hang SJ']);
  expect(read('Q', 'Q', 'Q')).toEqual(['n3 Q']);
  expect(read('K', 'K', '2', 'BJ')).toEqual(['pair K attach 2 hang BJ']);
  expect(read('6', '6', '2', 'BJ')).toEqual(['pair 6', 'attach 2 hang BJ']);
  expect(read('Q', 'Q', 'Q', '2', '2', 'BJ', 'BJ')).toEqual(['n3 Q', 'attach twos BJ2']);
  expect(read(...Array(10).fill('J'))).toEqual(['n10', 'J']);
  for (const rank of ALL_RANKS_ASC) {
    const max = rank === 'SJ' || rank === 'BJ' ? 6 : 9;
    for (let n = 1; n <= max; n++) {
      const hand = cards(...Array(n).fill(rank));
      for (const ace of ['尖', '帽'] as const) {
        const phrase = cardCall(hand, ace).join(' ');
        expect(calls).toHaveProperty(phrase);
      }
    }
  }
});

it('单字报牌保持短读，首出也不用另一套拖长的读法', () => {
  for (const rank of ['3','4','5','6','7','8','9','10','J','Q','K','A','hat','2'] as const) {
    expect(calls[rank][1]).toBeLessThan(0.43);
    expect(calls).not.toHaveProperty('alt ' + rank);
  }
});

it('牌友换座后仍按人物选择说话时机，真人同名也不会代说', () => {
  const view = { seats: [
    { isBot:true, nickname:'李清照' }, { isBot:true, nickname:'秦琼' },
    { isBot:true, nickname:'鲁班' }, { isBot:false, nickname:'吕雉' },
    { isBot:true, nickname:'唐赛儿' }, { isBot:true, nickname:'王羲之' },
  ] } as PlayerTableView;
  const duel = { type:'GOUJI_TRIGGERED', attacker:0, defender:3 } as const;
  expect(reaction(view,[{type:'BURN_STARTED',burner:4,target:1}],5,false)?.cooldown).toBe(3);
  expect(reaction(view,[{type:'BURN_STARTED',burner:5,target:0}],5,false)?.cooldown).toBe(5);
  expect(reaction(view,[{type:'JIE_FENG',seat:5}],5,false)?.cooldown).toBe(3);
  expect(reaction(view,[duel],5,false)).toEqual({key:'1-duel',cooldown:16});
  expect(reaction(view,[{...duel,attacker:1}],5,false)).toEqual({key:'2-duel',cooldown:3});
  expect(reaction(view,[{type:'MEN_EXECUTED',victim:1,bySeat:2}],6,false)?.key).toBe('5-trap');
  expect(reaction(view,[{type:'MEN_EXECUTED',victim:1,bySeat:3}],6,false)?.key).toBe('2-trapped');
});

it('优先按机器人稳定 playerId 识别角色语音与性格，不受昵称改写影响', () => {
  const view = { seats: [
    { isBot: true, playerId: 'bot_r123_3', nickname: '自定义名称' },
    { isBot: false, playerId: 'human_1', nickname: '吕雉' },
  ] } as unknown as PlayerTableView;
  // BOT_PROFILES[3] 是吕雉（果断，trap 偏好冷却 3）
  expect(reaction(view, [{ type: 'MEN_EXECUTED', victim: 1, bySeat: 0 }], 6, false)).toEqual({
    key: '3-trap',
    cooldown: 3,
  });
});

it('同时产生多个声音事件时先说结果，避免反烧或走科掩盖上一手结论', () => {
  const view = { seats: [{ isBot: true, nickname: '李清照' }] } as PlayerTableView;
  const start = { type: 'BURN_STARTED', burner: 0, target: 3 } as const;
  expect(reaction(view, [start, { type: 'BURN_SUCCEEDED', burner: 0, target: 3 }], 20, false)?.key).toBe('1-success');
  expect(reaction(view, [start, { type: 'PLAYER_FINISHED_RANK', seat: 0, rank: 1 }], 21, false)?.key).toBe('1-head');
});

it('普通回压不喊反烧，抢烧和反烧用各自的录音', () => {
  const view = { seats: [{ isBot: true, nickname: '李清照' }] } as PlayerTableView;
  const duel = { type: 'GOUJI_TRIGGERED', attacker: 0, defender: 3 } as const;
  const burn = { type: 'BURN_STARTED', burner: 0, target: 4 } as const;
  expect(reaction(view, [duel], 5, true)).toBeUndefined();
  expect(reaction(view, [burn, duel], 5, false)?.key).toBe('1-burn');
  expect(reaction(view, [{ ...burn, counter: true }, duel], 5, false)?.key).toBe('1-counter');
});
