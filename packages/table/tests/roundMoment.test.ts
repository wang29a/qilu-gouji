import { expect, it } from 'vitest';
import type { GameAction, ReplayStep, RoundMoment } from '@gouji/shared';
import { RULE_PRESETS } from '@gouji/shared';
import { keyHands, keyPage, keyReview, momentIndex, type RecordedHand } from '../src/roundMoment.js';

const moment:RoundMoment={kind:'闷牌',seat:2,cards:[
  {id:12,deck:0,rank:'K',suit:'C',weight:13},
  {id:66,deck:1,rank:'K',suit:'C',weight:13},
]};
it('忽略进还贡，只定位真正打出的同一组实体牌，允许记录中的牌序不同',()=>{
  const moves:GameAction[]=[
    {type:'SUBMIT_TRIBUTE',cardIds:[12,66]}, {type:'RETURN_TRIBUTE',cardIds:[66,12]},
    {type:'PLAY_CARDS',cardIds:[120,174]}, {type:'PLAY_CARDS',cardIds:[66,12]},
  ];
  expect(momentIndex(moves,moment)).toBe(3);
  expect(momentIndex(moves)).toBeUndefined();
  expect(momentIndex([...moves,moves[3]],moment)).toBeUndefined();
  expect(momentIndex([{type:'PLAY_CARDS',cardIds:[12,12]}],moment)).toBeUndefined();
});
it('网页牌谱还要核对出牌人，首手也可定位，缺牌不误跳',()=>{
  const step:ReplayStep={seat:2,kind:'PLAY_CARDS',cards:moment.cards,events:[],lead:true};
  expect(momentIndex([step],moment)).toBe(0);
  expect(momentIndex([{...step,seat:1}],moment)).toBeUndefined();
  expect(momentIndex([{...step,cards:step.cards.slice(0,1)}],moment)).toBeUndefined();
});

it('只在实体出牌上设跳点，末家过牌后确认的开点和接风分别指向两手牌',()=>{
  const steps:RecordedHand[]=[
    {index:6,seat:0,cards:moment.cards,lead:true,events:[]},
    {index:7,seat:1,cards:[],lead:false,events:[{type:'PLAYER_PASSED',seat:1}]},
    {index:8,seat:5,cards:[],lead:false,events:[{type:'POINT_OPENED',seat:0,viaBurn:false}]},
    {index:9,seat:0,cards:[moment.cards[0]],lead:true,events:[{type:'PLAYER_FINISHED_RANK',seat:0,rank:1}]},
    {index:10,seat:1,cards:[],lead:false,events:[{type:'JIE_FENG',seat:4}]},
    {index:11,seat:4,cards:[moment.cards[1]],lead:true,events:[]},
  ];
  expect(keyHands(steps)).toMatchObject([
    {index:6,seat:0,kind:'开点'}, {index:9,seat:0,kind:'头科'}, {index:11,seat:4,kind:'接风',other:0},
  ]);
  expect(keyHands(steps.slice(0,-1))).toHaveLength(2);
  expect(keyHands([...steps.slice(0,-1),{...steps[5],seat:3}])).toHaveLength(2);
});

it('结算按末两家追记的闷牌不归给收尾手，即使出牌人也是收贡人',()=>{
  const last:RecordedHand={index:134,seat:0,cards:moment.cards,lead:false,events:[
    {type:'MEN_EXECUTED',bySeat:0,victim:3},{type:'MEN_EXECUTED',bySeat:1,victim:4},
    {type:'ROUND_ENDED',winningTeam:0},
  ]};
  const delayed=RULE_PRESETS.find(p=>p.menPai.condition==='unopened_last')!;
  expect(delayed).toBeDefined();
  expect(keyHands([last],delayed)).toEqual([]);
  expect(keyHands([last])).toEqual([]);
  const direct=RULE_PRESETS.find(p=>p.menPai.condition==='last_three')!;
  expect(keyHands([{...last,events:[last.events[0],last.events[2]]}],direct))
    .toMatchObject([{index:134,kind:'闷牌',other:3}]);
});

it('同手只标一次，护三支持零号位，键盘翻页不越界',()=>{
  const steps: RecordedHand[] = Array.from({length:7},(_,i)=>({
    index:i*3,seat:2,cards:moment.cards,lead:false,events:[{type:'BURN_STARTED',burner:2,target:5,counter:true}],
  }));
  steps[0].cover=0;
  steps[1].events.push({type:'BURN_SUCCEEDED',burner:2,target:5},{type:'PLAYER_FINISHED_RANK',seat:2,rank:1});
  const marks=keyHands(steps);
  expect(marks.length).toBe(7);
  expect(marks.slice(0,3)).toMatchObject([{kind:'护三',other:0},{kind:'烧成',other:5},{kind:'反烧',other:5}]);
  expect([-1,12,13,20].map(n=>keyPage(marks,n))).toEqual([0,0,1,1]);
  expect(keyPage([],0)).toBe(0);
});

it('改牌限于关键牌所在轮，首手和自愿过牌可改，不能跳到事后的决定',()=>{
  const steps:RecordedHand[]=[
    {index:0,seat:0,cards:moment.cards,lead:true,events:[],revisable:true},
    {index:1,seat:3,cards:moment.cards,lead:false,events:[{type:'BURN_STARTED',burner:3,target:0}]},
    {index:2,seat:0,cards:[],lead:false,events:[],revisable:true},
    {index:3,seat:5,cards:moment.cards,lead:false,events:[{type:'PLAYER_FINISHED_RANK',seat:5,rank:1}]},
    {index:4,seat:0,cards:[],lead:false,events:[{type:'JIE_FENG',seat:1}]},
    {index:5,seat:1,cards:moment.cards,lead:true,events:[]},
    {index:6,seat:4,cards:moment.cards,lead:false,events:[{type:'MEN_EXECUTED',bySeat:4,victim:1}]},
  ];
  const {marks,rewinds}=keyReview(steps);
  expect(marks.map(m=>m.kind)).toEqual(['烧牌','头科','接风','闷牌']);
  expect([...rewinds]).toEqual([[1,0],[3,2],[5,2]]);
});

it('收轮才开点时允许改最后一次应牌，出四开点则回到争点那轮',()=>{
  const steps:RecordedHand[]=[
    {index:8,seat:3,cards:moment.cards,lead:true,events:[]},
    {index:9,seat:0,cards:[],lead:false,events:[],revisable:true},
    {index:10,seat:1,cards:[],lead:false,events:[{type:'POINT_OPENED',seat:3,viaBurn:false}]},
    {index:11,seat:0,cards:moment.cards,lead:true,events:[],revisable:true},
  ];
  expect([...keyReview(steps).rewinds]).toEqual([[8,9]]);
  steps[3]={index:11,seat:3,cards:[{...moment.cards[0]!,rank:'4'}],lead:true,events:steps[2]!.events};
  steps[2]!.events=[];
  expect([...keyReview(steps).rewinds]).toEqual([[11,9]]);
  steps[1]!.revisable=false;
  expect(keyReview(steps).rewinds.size).toBe(0);
});
