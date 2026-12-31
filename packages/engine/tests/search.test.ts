import { expect, it } from 'vitest';
import { mergeRuleConfig, RULE_PRESETS, type Card, type Rank } from '@gouji/shared';
import { canBeat, createDeckForMode, findBeatingPlays, parsePlay, passesPostPlayChecks } from '../src/index.js';
import { publicPool, referenceDeck } from '../src/publicPool.js';

it('复用牌组时只按组牌规则取牌，每次单独扣除手牌和已出的同点牌',()=>{
  for (const preset of RULE_PRESETS) for (const deckCount of [6,4] as const) {
    const rules=mergeRuleConfig(preset,{deckCount});
    for (const sixThrees of [true,false,true]) {
      rules.bieSan.sixThrees=sixThrees;
      const fresh=createDeckForMode(rules);
      const template=referenceDeck(rules);
      expect(template).toEqual(fresh);
      expect(Object.isFrozen(template) && template.every(Object.isFrozen)).toBe(true);
      const kings=fresh.filter(c=>c.rank==='K');
      const mine=[kings[0]!,kings[3]!];
      const played={K:2};
      const pool=publicPool(rules,played,mine);
      expect(pool.filter(c=>c.rank==='K')).toEqual(kings.slice(4));
      pool.reverse().pop();
      expect(publicPool(rules,played,[]).filter(c=>c.rank==='K')).toEqual(kings.slice(2));
      expect(played.K).toBe(2);
      expect(publicPool(rules,{},[])).toEqual(fresh);
    }
  }
});

function cards(ranks:Rank[]) {
  const deck=createDeckForMode('full_216');
  return ranks.map(rank=>deck.splice(deck.findIndex(c=>c.rank===rank),1)[0]!);
}

it('同点不同副可以一起打，重复实体、不同普通点数和空手都不能打',()=>{
  const rules=RULE_PRESETS[0]!;
  const [a,b,c]=cards(['K','K','Q']) as [Card,Card,Card];
  expect(parsePlay([a,b],rules)?.totalCount).toBe(2);
  for(const hand of [[a,a],[a,b,a],[a,c],[]]) expect(parsePlay(hand,rules)).toBeNull();
});

it('所有小手牌子集检验可跟性，先取一个答案与完整候选的第一手一致',()=>{
  const hands:Rank[][]=[
    ['3','4','6','6','K','2','SJ','BJ','BJ'],
    ['3','4','7','7','7','8','2','2','SJ'],
    ['3','3','7','J','Q','A','2','BJ'],
    ['6','8','8','9','2','SJ','SJ','BJ'],
  ];
  const targets:Rank[][]=[['3'],['4'],['7'],['A'],['2'],['SJ'],['BJ'],['6','6'],['A','2'],
    ['6','SJ'],['7','BJ'],['SJ','SJ'],['SJ','BJ'],['BJ','BJ'],['6','6','6'],['7','2','BJ'],['6','6','SJ','SJ']];
  for(const twoAsWildcard of [true,false]) for(const allowMixedJokers of [true,false]) {
    const rules=mergeRuleConfig(RULE_PRESETS[0]!,{wildcard:{twoAsWildcard,allowMixedJokers,doubleBeatsSingleBigJoker:true}});
    for(const h of hands) {
      const hand=cards(h);
      const subsets=Array.from({length:1<<h.length},(_,mask)=>hand.filter((_,i)=>mask&(1<<i)));
      for(const ranks of targets) {
        const prev=parsePlay(cards(ranks),rules);
        if (!prev) continue;
        const possible=subsets.filter(set=>{
          if(set.length!==prev.totalCount) return false;
          const next=parsePlay(set,rules);
          return next && canBeat(prev,next,rules);
        });
        for(const options of [
          {exemptBieSan:true,mustHangJoker:false},
          {exemptBieSan:false,mustHangJoker:false,fourLocked:true},
          {exemptBieSan:false,mustHangJoker:true,reserveOneJokerForNextHand:true},
        ]) {
          const valid=possible.filter(set=>passesPostPlayChecks(hand,set,rules,options));
          const list=findBeatingPlays(hand,prev,rules,{...options,maxResults:1000});
          expect(!!list.length, h+' 接 '+ranks).toBe(!!valid.length);
          expect(findBeatingPlays(hand,prev,rules,{...options,maxResults:1})).toEqual(list.slice(0,1));
          for(const play of list) expect(valid.some(set=>play.every(c=>set.includes(c)))).toBe(true);
        }
      }
    }
  }
});
