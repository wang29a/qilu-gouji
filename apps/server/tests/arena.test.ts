import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BOT_PROFILES, C2SMessageSchema, RULE_PRESETS, type ArenaMode } from '@gouji/shared';
import { newArena } from '@gouji/shared';
import { deal, defaults, advance } from '../../rust-mac/src/match.js';
import { createDb } from '../src/db/schema.js';
import { RoomManager } from '../src/room/RoomManager.js';

beforeEach(()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T06:00:00Z'));
  vi.spyOn(Math,'random').mockReturnValue(1/1e9);
});
afterEach(()=>{ vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); });

function setup(mode:ArenaMode) {
  const db=createDb(':memory:');
  const rooms=new RoomManager(db,()=>{},()=>{});
  const enter=(id:string,name:string,avatar:number)=>rooms.createRoom(id,name,'自定',RULE_PRESETS[2]!.id,
    {deckCount:6},avatar,'master',undefined,'best5',false,false,undefined,mode);
  const room=enter('a','秦琼',6);
  function checkpoint(id='a',roomId=room.roomId) {return JSON.parse(db.loadSolo(id,roomId)!);}
  return {rooms,db,room,enter,checkpoint};
}

it('每日同牌跨端逐座一致，换头像、重名、随机数和自定规则不能改变发牌或牌风',()=>{
  const {rooms,room,enter,checkpoint}=setup('daily');
  vi.mocked(Math.random).mockReturnValue(.68);
  const other=enter('b','北海',8);
  const native=deal(defaults,undefined,91234,undefined,newArena('daily','2026-12-04'));
  const one=checkpoint().state, two=checkpoint('b',other.roomId).state;
  expect(rooms.listRooms()).toEqual([]);
  expect(new Set(one.seats.map((p:any)=>p.nickname)).size).toBe(6);
  expect(room.getSnapshot()).toMatchObject({privateRoom:true,botLevel:'beginner',seriesMode:'free',
    rules:{id:'shandong_biesan',deckCount:4},arena:{day:'2026-12-04',mode:'daily',lights:3}});
  for(const s of [one,two]) {
    expect(s.seats.map((p:any)=>p.hand)).toEqual(native.state.seats.map(p=>p.hand));
    expect(s.seats.slice(1).map((p:any)=>p.nickname)).toEqual(native.state.seats.slice(1).map(p=>p.nickname));
    expect(s.turnSubState).toEqual(native.state.turnSubState);
  }
  expect(C2SMessageSchema.safeParse({type:'room:start_next_round',prize:{kind:'partner',profile:99}}).success).toBe(false);
});

it('三次失守结算，逐擂进还贡、跨日续战、个人纪录和复盘归属正确，终局不能续擂',()=>{
  const {db,room,rooms,checkpoint,enter}=setup('daily');
  let native=deal(defaults,undefined,9453,undefined,newArena('daily','2026-12-04'));
  let live=room;
  for(let i=1;i<=3;i++) {
    if(i>1) {
      expect(()=>live.startNextRound('a',{kind:'lamp'})).toThrow();
      live.startNextRound('a');
      native=deal(defaults,native,77,undefined,native.arena);
      const current=checkpoint().state;
      expect(current.seats.map((p:any)=>p.hand)).toEqual(native.state.seats.map(p=>p.hand));
      expect(current.pendingTributes).toEqual(native.state.pendingTributes);
    }
    while(!native.state.settlement) advance(native);
    live.toggleTrustee('a',true);
    vi.runAllTimers();
    expect(live.arena).toMatchObject({lights:3-i,played:i,wins:0});
    expect(live.arena?.firsts).toBe(native.arena!.firsts);
    if(i===1){
      rooms.saveAndLeave('a',checkpoint().state.matchId);
      vi.setSystemTime(new Date('2026-12-04T17:00:00Z'));
      live=rooms.resume('a','秦琼',6,room.roomId);
    }
  }
  expect(live.arena?.replays).toHaveLength(3);
  for(const id of live.arena!.replays!) {
    expect(db.getReplay('a',id)?.settlement).toBeTruthy();
    expect(db.getReplay('b',id)).toBeUndefined();
  }
  expect(db.lastArenas('a').daily).toEqual(live.arena);
  expect(db.lastArenas('b')).toEqual({});
  expect(db.arenaBest('a','2026-12-04')).toBe(3);
  expect(db.arenaBest('b','2026-12-04')).toBe(0);
  expect(db.arenaBest('a','2026-12-05')).toBe(0);
  expect(()=>live.startNextRound('a')).toThrow('已结束');
  expect(live.canSave).toBe(false);
  expect(db.listSolo('a')).toEqual([]);
  rooms.leaveRoom('a');
  expect(enter('a','秦琼',6).arena?.day).toBe('2026-12-05');
});

it('无尽第五擂名家带队，存档保留领奖资格，点将一次生效',()=>{
  vi.setSystemTime(new Date('2026-12-01T06:00:00Z'));
  const {rooms,checkpoint,room}=setup('endless');
  for(let i=1;i<=5;i++) {
    if(i>1)room.startNextRound('a');
    room.toggleTrustee('a',true);
    vi.runAllTimers();
    expect(room.arena?.played).toBe(i);
  }
  expect(room.botLevel).toBe('regular');
  expect(room.seats[3].nickname).toBe('秦琼');
  expect(room.arena?.pending).toBe(true);
  expect(()=>room.startNextRound('a')).toThrow('先选择');
  rooms.saveAndLeave('a',checkpoint().state.matchId);
  const live=rooms.resume('a','秦琼',6,room.roomId);
  live.startNextRound('a',{kind:'partner',profile:0});
  expect(live.seats[2].nickname).toBe(BOT_PROFILES[0].nickname);
  expect(live.arena?.pending).toBe(false);
  expect(()=>live.startNextRound('a',{kind:'shield'})).toThrow();
  expect(checkpoint().state.roundNumber).toBe(6);
});
