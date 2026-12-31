import { expect, it } from 'vitest';
import { PRESET_SHANDONG_BIESAN, mergeRuleConfig, type Card, type RuleConfig, type Rank } from '@gouji/shared';
import { protectedGroups } from '../src/bot/finish.js';
import { createDeckForMode, parsePlay } from '../src/index.js';

// Tiny independent search. Keep each natural rank intact. Try every
// destination for each wildcard and check the finished piles by the rules.
function possible(groups: Card[][], spare: Card[], width: number, rules: RuleConfig): boolean {
  function visit(i: number): boolean {
    if (i === spare.length) return groups.every(g => {
      const big = g.filter(c => c.rank === 'BJ').length;
      return (g.length > width || big >= (rules.wildcard.doubleBeatsSingleBigJoker ? 2 : 1)) && !!parsePlay(g,rules);
    });
    for (const group of groups) {
      group.push(spare[i]!);
      const works = visit(i+1);
      group.pop();
      if (works) return true;
    }
    return false;
  }
  return visit(0);
}

const deck=createDeckForMode(PRESET_SHANDONG_BIESAN);
const cards=(rank:Rank,n:number)=>deck.filter(c=>c.rank===rank).slice(0,n);
const ids=(hand:Card[])=>hand.map(c=>c.id).sort((a,b)=>a-b).join(',');

it('不把底三算入可跟张数，也不把房间禁止混挂的大小王塞在一起', () => {
  const rules = mergeRuleConfig(PRESET_SHANDONG_BIESAN, { wildcard: { allowMixedJokers: false } });
  const hand = [...cards('7',3), ...cards('8',3), ...cards('Q',3)];
  expect(protectedGroups([...hand, ...cards('3',1)], 2, rules)).toBeUndefined();
  expect(protectedGroups([...cards('Q',1), ...cards('SJ',1), ...cards('BJ',1)], 2, rules)).toBeUndefined();
  expect(protectedGroups(hand, 3, rules)).toBeUndefined();
  expect(protectedGroups(hand, 2, rules)?.map(g=>g.length)).toEqual([3,3,3]);
});

it('三组收尾和逐张试贴的结果相同，不能复用一张王或漏掉余牌',()=>{
  let tested=0;
  for(const doubleBeatsSingleBigJoker of [false,true])
    for(const twoAsWildcard of [false,true]){
      const rules=mergeRuleConfig(PRESET_SHANDONG_BIESAN,{wildcard:{twoAsWildcard,doubleBeatsSingleBigJoker}});
      for(let a=1;a<=3;a++) for(let b=1;b<=3;b++) for(let c=1;c<=3;c++)
        for(let twos=0;twos<=2;twos++) for(let sj=0;sj<=1;sj++) for(let bj=0;bj<=2;bj++){
          const groups=[cards('7',a),cards('8',b),cards('Q',c)];
          const spare=[...cards('SJ',sj),...cards('BJ',bj)];
          if(twoAsWildcard)spare.push(...cards('2',twos));
          else if(twos)groups.push(cards('2',twos));
          const hand=[...groups.flat(),...spare].reverse();
          for(const width of [1,2,3,4]){
            const result=protectedGroups(hand,width,rules);
            const answer=possible(groups,spare,width,rules);
            if(!!result!==answer || result && (ids(result.flat())!==ids(hand) || result.some(g=>!possible([g],[],width,rules)))) {
              throw Error(JSON.stringify({a,b,c,twos,sj,bj,width,twoAsWildcard,doubleBeatsSingleBigJoker,answer,result}));
            }
            tested++;
          }
        }
    }
  expect(tested).toBe(7776);
});
