import type { Card, RoundSettlement, SeatIndex } from '@gouji/shared';
import { expect, it } from 'vitest';
import { choiceAt, compareRoutes, divergence, nextFinish, nextPoint, routeCaption, type RecordedMove } from '../src/rematch.js';

const cards: Card[] = [
  {id:12,deck:0,rank:'K',suit:'C',weight:13},
  {id:66,deck:1,rank:'K',suit:'C',weight:13},
];
const play = (seat:SeatIndex,lead=false):RecordedMove => ({seat,lead,cards,kind:'PLAY_CARDS'});
const pass = (seat:SeatIndex):RecordedMove => ({seat,lead:false,cards:[],kind:'PASS'});
const end:RoundSettlement={
  roundNumber:2,winningTeam:1,
  rankings:([5,0,3,1,4,2] as const).map((seat,i)=>({
    seat,team:seat%2 as 0|1,finishRank:(i+1) as 1|2|3|4|5|6,nickname:String(seat),
    openedPoint:true,shaoCount:0,wasBurnedCount:0,wasMened:seat===2,scoreDelta:0,
  })),
  nextTributes:[
    {fromSeat:2,toSeat:5,count:2,reason:'LUO'},
    {fromSeat:1,toSeat:3,count:1,reason:'DIAN'},
    {fromSeat:3,toSeat:0,count:1,reason:'SHAO'},
  ],
};

it('同点数的花色、牌序和副本不改变选择，烧牌和过牌分别记录',()=>{
  const original=play(1);
  const copy={...play(1),cards:[cards[1]!,{...cards[0]!,id:14,suit:'H' as const}]};
  expect(divergence([original],[copy])).toBeNull();
  expect(divergence([{...original,burn:true}],[copy])?.index).toBe(0);
  expect(divergence([pass(1)],[{...pass(1),kind:'YIELD_TO_TEAM'}])?.index).toBe(0);
  const route={moves:[original],end};
  const result=compareRoutes(1,20,route,route);
  expect(result.change).toBeUndefined();
  expect(result.changedLeader).toBe(false);
  expect(result.sides[0]).toEqual(result.sides[1]);
  expect(result.path).toEqual({frames:[],swing:undefined});
});

it('收轮时的名次留在对应出牌下，双人定名次只跳一次，缺事件的旧谱不猜',()=>{
  const a:RecordedMove[]=[play(1),play(3),{...pass(4),events:[
    {type:'PLAYER_FINISHED_RANK',seat:3,rank:1},
  ]},play(5,true)];
  const b:RecordedMove[]=[pass(1),{...play(5,true),events:[
    {type:'PLAYER_FINISHED_RANK',seat:5,rank:5},
    {type:'PLAYER_FINISHED_RANK',seat:2,rank:6},
    {type:'MEN_EXECUTED',victim:2,bySeat:5},
  ]}];
  const {frames}=compareRoutes(1,8,{moves:a,end},{moves:b,end}).path;
  expect(frames[1]).toEqual([expect.objectContaining({seat:3,passed:[4],
    finishes:[{seat:3,rank:1,trapped:false}]}),'本轮结束']);
  expect(frames[2]).toMatchObject([{finishes:[]},{finishes:[
    {seat:5,rank:5,trapped:false},{seat:2,rank:6,trapped:true},
  ]}]);
  expect(nextFinish(frames,0)).toBe(1);
  expect(nextFinish(frames,1)).toBe(2);
  expect(nextFinish(frames,2)).toBeUndefined();
  expect(nextFinish([],0)).toBeUndefined();
});

it('点名次分别定位两路定名次的牌，含起始帧、合并过牌与同一步多人走科',()=>{
  const original:RecordedMove[]=[
    {...play(2),events:[{type:'MEN_EXECUTED',victim:2,bySeat:1},{type:'PLAYER_FINISHED_RANK',seat:2,rank:6}]},
    play(0,true),
    {...pass(5),events:[{type:'PLAYER_FINISHED_RANK',seat:0,rank:2}]},
  ];
  const trial:RecordedMove[]=[pass(2),{...play(1,true),events:[
    {type:'PLAYER_FINISHED_RANK',seat:0,rank:2},
    {type:'PLAYER_FINISHED_RANK',seat:2,rank:6},
  ]}];
  const result=compareRoutes(2,77,{moves:original,end},{moves:trial,end});
  expect(result.sides.map(s=>s.ranks.map(r=>r.stop))).toEqual([
    [{side:0,seat:2,frame:0},undefined,{side:0,seat:0,frame:1}],
    [{side:1,seat:2,frame:1},undefined,{side:1,seat:0,frame:1}],
  ]);
  expect(result.path.frames[1]?.[0]).toMatchObject({index:78,passed:[5]});
  expect(end.rankings.some(r=>'stop' in r)).toBe(false);
});

it('分歧前已经走科、旧谱缺事件或名次矛盾时不跳到另一栏',()=>{
  const first:RecordedMove={...play(0), events:[{type:'PLAYER_FINISHED_RANK',seat:0,rank:2}]};
  const a:RecordedMove={...play(2), events:[{type:'PLAYER_FINISHED_RANK',seat:4,rank:1}]};
  const b:RecordedMove={...pass(2),events:[{type:'PLAYER_FINISHED_RANK',seat:4,rank:5}]};
  const result=compareRoutes(0,11,{moves:[first,a],end},{moves:[first,b],end});
  expect(result.sides[0].ranks.map(r=>r.stop)).toEqual([undefined,undefined,undefined]);
  expect(result.sides[1].ranks.map(r=>r.stop)).toEqual([undefined,undefined,{side:1,seat:4,frame:0}]);
  const same=compareRoutes(0,11,{moves:[first,a],end},{moves:[first,a],end});
  expect(same.sides.every(s=>s.ranks.every(r=>r.stop===undefined))).toBe(true);
});

it('从非零座位重打，先对齐联邦与牌权，再标出真正分歧的步骤',()=>{
  const original=[play(1),pass(2),pass(3),play(4,true),pass(5),play(4,true)];
  const trial=[play(1),play(2),play(4,true),play(5,true)];
  const result=compareRoutes(3,40,{moves:original,end},{moves:trial,end});
  expect(result.change).toEqual({index:41,seat:2});
  expect(result.sides.map(c=>c.lead)).toEqual([{seat:4,index:45},{seat:5,index:43}]);
  expect(result.sides.map(c=>c.action)).toEqual(['过牌','对 K']);
  expect(result.sides[0].ranks.map(r=>r.seat)).toEqual([3,5,1]);
  expect(result.sides[0]).toMatchObject({sum:8,won:true,net:1});
  expect(result.path.swing).toBe(2);
  expect(result.path.frames[0]).toMatchObject([
    {index:41,seat:2,label:'过牌',passed:[3]}, {index:41,seat:2,cards},
  ]);
  expect(result.path.frames[2]).toMatchObject([{seat:4,index:45,lead:true},{seat:5,index:43,lead:true}]);
  const short=compareRoutes(3,40,{moves:original,end},{moves:trial.slice(0,3),end});
  expect(short.changedLeader).toBe(true);
  expect(short.sides[1].lead).toBeUndefined();
  expect(short.path.frames[2]?.[1]).toBe('本局结束');
});

it('同一轮先收的一边停住，过牌按次序合并，下一轮同步领牌',()=>{
  const a=[pass(1),pass(2),play(0,true),pass(1)];
  const b=[{...play(1),burn:true},pass(2),{...pass(3),kind:'YIELD_TO_TEAM' as const},
    play(4),pass(5),play(0,true)];
  const {path}=compareRoutes(1,8,{moves:a,end},{moves:b,end});
  expect(path.swing).toBeUndefined();
  expect(path.frames).toHaveLength(4);
  expect(path.frames[0]).toMatchObject([{label:'过牌',passed:[2]},{label:'烧 对 K',passed:[2]}]);
  expect(path.frames[1]).toMatchObject(['本轮结束',{label:'让牌',passed:[]}]);
  expect(path.frames[2]).toMatchObject(['本轮结束',{seat:4,passed:[5]}]);
  expect(path.frames[3]).toMatchObject([{index:10,seat:0,lead:true},{index:13,seat:0,lead:true}]);
});

it('各栏独立追踪可改的选择，包含合并的过牌，不跳到未来或被迫过牌',()=>{
  const opening={...play(3,true),revisable:true};
  const a=[opening,play(4),pass(5),{...pass(3),revisable:true},play(4,true),pass(3)];
  const b=[opening,pass(4),play(5),{...play(3),revisable:true},play(3,true)];
  const {path:{frames},labels}=compareRoutes(3,27,{moves:a,end},{moves:b,end},0);
  expect(labels).toEqual(['上次','本次']);
  expect(frames.map((_,i)=>choiceAt(frames,i,0))).toEqual([30,30,30,30]);
  expect(frames.map((_,i)=>choiceAt(frames,i,1))).toEqual([27,27,30,30]);
  const noChoice=compareRoutes(3,0,{moves:[play(0)],end},{moves:[pass(0)],end});
  expect(choiceAt(noChoice.path.frames,0,0)).toBeUndefined();
});

const four:Card={id:1,rank:'4',suit:'C',deck:0,weight:4};
const open=(seat:SeatIndex):RecordedMove=>({...play(seat,true),cards:[four],events:[{type:'POINT_OPENED',seat,viaBurn:false}]});

it('开点由实际事件确认，发四关联上轮赢家，之后合并的过牌不能倒改开点',()=>{
  const left: RecordedMove[]=[{...play(3),revisable:true},pass(4),open(3),{...pass(0),revisable:true},play(1)];
  const right: RecordedMove[]=[pass(3),{...play(1,true),cards:[four],events:[{type:'POINT_FORFEITED',seat:1}]}];
  const {frames}=compareRoutes(0,18,{moves:left,end},{moves:right,end}).path;
  expect(nextPoint(frames,-1)).toBe(1);
  expect(nextPoint(frames,1)).toBeUndefined();
  expect(frames[1]).toMatchObject([
    {point:{seat:3,kind:'开点',via:'对 K'},passed:[0]},
    {point:{seat:1,kind:'弃点',via:undefined}},
  ]);
  const played=frames[1]![0];
  expect(typeof played!=='string' && routeCaption(played)).toBe('对 K → 单 4');
  expect(choiceAt(frames,1,0)).toBe(18);
  expect(choiceAt(frames,2,0)).toBe(21);
});

it('对头过牌确认的开点记在赢家名下，合并过牌仍可改，旧谱和终局开点记录不生成跳点',()=>{
  const response:RecordedMove={...pass(0),revisable:true,events:[{type:'POINT_OPENED',seat:3,viaBurn:false}]};
  const paths=compareRoutes(0,2,{moves:[response],end},{moves:[play(0)],end}).path;
  expect(nextPoint(paths.frames,-1)).toBe(0);
  expect(paths.frames[0]).toMatchObject([{seat:0,point:{seat:3,kind:'开点'}},{seat:0}]);
  expect(choiceAt(paths.frames,0,0)).toBe(2);
  const merged=compareRoutes(0,2,{moves:[play(3),response],end},{moves:[pass(3)],end}).path;
  expect(merged.frames[0]![0]).toMatchObject({seat:3,point:{seat:3},passed:[0]});
  expect(choiceAt(merged.frames,0,0)).toBe(3);
  const old=compareRoutes(0,2,{moves:[play(3),pass(0)],end},{moves:[pass(3),{...play(3,true),cards:[four]}],end}).path;
  expect(nextPoint(old.frames,-1)).toBeUndefined();
});

it('争点发生在分歧之前时，只带入公开的赢牌牌型，两个分支分别保留自己的响应',()=>{
  const {frames}=compareRoutes(0,79,{moves:[pass(0),open(3)],prior:play(3),end},
    {moves:[play(0),pass(3),open(0)],prior:play(3),end}).path;
  expect(frames[1]).toMatchObject([{point:{seat:3,via:'对 K'}},{point:{seat:0,via:'对 K'}}]);
  expect(nextPoint(frames,0)).toBe(1);
});
