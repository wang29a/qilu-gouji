import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { C2SMessageSchema, RULE_PRESETS, newSeries, scoreRound, type PlayerTableView,
  type SeriesMode, type RoundSettlement, type TeamIndex, type S2CMessage } from '@gouji/shared';
import { createDb } from '../src/db/schema.js';
import { RoomManager, RECONNECT_GRACE_MS } from '../src/room/RoomManager.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(mode: SeriesMode = 'free') {
  const db = createDb(':memory:');
  const views: PlayerTableView[] = [];
  const capture = (id: string, msg: S2CMessage) => {
    if (id === 'me' && msg.type === 'game:view_sync') views.push(msg.view);
  };
  const manager = new RoomManager(db, capture);
  const room = manager.createRoom('me','练牌','我的牌桌',RULE_PRESETS[0]!.id,undefined,5,'expert',2.5,mode,true);
  const latest = () => views.at(-1)!;
  return { db, views, capture, manager, room, latest };
}

it('快速坐满后自动开局，拒绝提前快进、无效速度和旧牌局指令', () => {
  const { room, latest } = setup('best5');
  expect(room.getHumanCount()).toBe(1);
  expect(room.getOccupiedCount()).toBe(6);
  expect(latest()).toMatchObject({phase:'PLAYING',series:{mode:'best5',wins:[0,0]},canSave:true});
  expect(() => room.setWatchSpeed('me', latest().matchId, 'finish')).toThrow();
  expect(() => room.setWatchSpeed('me', 'stale', 4)).toThrow();
  expect(C2SMessageSchema.safeParse({type:'game:watch',matchId:'x',speed:3}).success).toBe(false);
  expect(C2SMessageSchema.safeParse({type:'lobby:create_room',name:'房',presetId:'x',seriesMode:'invalid'}).success).toBe(false);
});

it('观战倍速按比例调整正在等待的回合，直接结算与正常速度牌谱相同', () => {
  vi.mocked(Math.random).mockReturnValue(42 / 1e9);
  function watch() {
    const ctx = setup();
    ctx.room.toggleTrustee('me', true);
    for (let i = 0; !ctx.latest().watchSpeed && i < 500; i++) vi.advanceTimersToNextTimer();
    expect(ctx.latest().watchSpeed).toBe(1);
    return ctx;
  }
  const normal = watch();
  vi.runAllTimers();
  const baseline = normal.db.getReplay('me',normal.latest().matchId)!;
  const {room, latest, views, db} = watch();
  const id = latest().matchId;
  room.setPaused('me',id,true);
  const paused = latest().soloPause;
  if (!paused?.paused) throw Error('暂停失败');
  room.setWatchSpeed('me',id,2);
  expect(latest().soloPause).toMatchObject({remainingMs:Math.round(paused.remainingMs/2)});
  room.setWatchSpeed('me',id,4);
  expect(latest().watchSpeed).toBe(4);
  const count = views.length;
  room.setWatchSpeed('me',id,'finish');
  vi.runAllTimers();
  expect(views.length).toBe(count+2);
  expect(latest().settlement).toEqual(baseline.settlement);
  expect(db.getReplay('me',id)?.steps).toEqual(baseline.steps);
  expect(() => room.setWatchSpeed('me',id,'finish')).toThrow();
  room.startNextRound();
  expect(latest().watchSpeed).toBeUndefined();
  expect(latest().roundNumber).toBe(2);
});

it('暂停存档可跨房管重启，保留倒计时、身份和手牌，其他人不能读取', () => {
  const {room,manager,db,latest,capture} = setup('best3');
  vi.advanceTimersByTime(12500);
  const before = latest();
  room.setPaused('me',before.matchId,true);
  manager.saveAndLeave('me',before.matchId);
  expect(manager.listRooms()).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(db.listSolo('other')).toEqual([]);
  expect(JSON.stringify(db.listSolo('me'))).not.toMatch(/hand|playerId|seed|cardIds/);
  const fresh = new RoomManager(db,capture);
  expect(() => fresh.resume('other','别人',4,room.roomId)).toThrow();
  vi.advanceTimersByTime(86400000);
  const resumed = fresh.resume('me','练牌',5,room.roomId);
  expect(latest().myHand).toEqual(before.myHand);
  expect(latest()).toMatchObject({ matchId:before.matchId,soloPause:{paused:true,remainingMs:47500} });
  resumed.setPaused('me',before.matchId,false);
  expect(latest().deadlineMs).toBe(Date.now()+47500);
  expect(() => fresh.resume('me','练牌',5,room.roomId)).toThrow();
  fresh.leaveRoom('me');
  expect(db.listSolo('me')).toEqual([]);
});

it('断线回收后可继续，未完牌谱不公开，进贡时存档可接续结算', () => {
  const {room,manager,db,latest} = setup('points6');
  room.toggleTrustee('me',true);
  for (let i=0;i<17;i++) vi.advanceTimersToNextTimer();
  const before = latest();
  manager.handleDisconnect('me');
  vi.advanceTimersByTime(RECONNECT_GRACE_MS);
  expect(manager.listRooms()).toEqual([]);
  expect(db.listReplays('me')).toEqual([]);
  manager.resume('me','练牌',5,room.roomId);
  expect(latest().myHand).toEqual(before.myHand);
  expect(latest().currentTrick).toEqual(before.currentTrick);
  vi.runAllTimers();
  const end = latest();
  expect(end.phase).toBe('ROUND_END');
  const replay = db.getReplay('me',end.matchId)!;
  expect(replay.steps.filter(s=>s.kind==='PLAY_CARDS').flatMap(s=>s.cards).length)
    .toBe(replay.players.flatMap(s=>s.hand).length-end.seats.reduce((n,p)=>n+p.handCount,0));
  manager.saveAndLeave('me',end.matchId);
  manager.resume('me','练牌',5,room.roomId).startNextRound();
  expect(latest().phase).toBe('TRIBUTING');
  const trib = latest();
  expect(trib.series).toEqual(end.series);
  manager.saveAndLeave('me',trib.matchId);
  const back = manager.resume('me','练牌',5,room.roomId);
  expect(latest().pendingTributes).toEqual(trib.pendingTributes);
  back.toggleTrustee('me',true);
  vi.runAllTimers();
  expect(latest().series!.wins.reduce((a,b)=>a+b)).toBe(2);
  expect(db.listReplays('me')).toHaveLength(2);
});

it.each(['best3','best5','points6','free'] as const)('%s 累计比分、连胜、净贡，终场再赛重置', mode => {
  const {room,latest,db} = setup(mode);
  let netA=0;
  for (let round=1;round<=6;round++) {
    room.toggleTrustee('me',true);
    vi.runAllTimers();
    const {series,settlement} = latest();
    expect(latest().roundNumber).toBe(round);
    expect(series!.wins[0]+series!.wins[1]).toBe(round);
    for (const t of settlement!.nextTributes) netA+=t.count*((t.fromSeat%2)-(t.toSeat%2));
    expect(series!.netA).toBe(netA);
    if (series!.result!==null) break;
    if (round<6) room.startNextRound();
  }
  if(mode==='free'){
    expect(latest().series!.result).toBeNull();
    expect(latest().roundNumber).toBe(6);
    return;
  }
  expect(latest().series!.result).not.toBeNull();
  if(mode==='points6') expect(latest().roundNumber).toBe(6);
  else expect(Math.max(...latest().series!.wins)).toBe(mode==='best3'?2:3);
  expect(db.listSolo('me')).toHaveLength(0);
  room.startNextRound();
  expect(latest()).toMatchObject({roundNumber:1,series:newSeries(mode),phase:'PLAYING',pendingTributes:[]});
});

it('六局积分优先，积分相同再比胜局，仍相同则平局', () => {
  function series(winners: TeamIndex[], bonus: number) {
    let result = newSeries('points6');
    for (const winningTeam of winners) {
      const round: RoundSettlement = {winningTeam,roundNumber:result.wins[0]+result.wins[1]+1,nextTributes:[],
        rankings:[{seat:0,nickname:'甲',finishRank:1,team:0,openedPoint:true,wasMened:false,shaoCount:0,wasBurnedCount:0,scoreDelta:bonus}]};
      result = scoreRound(result,round);
    }
    return result;
  }
  expect(series([0,0,0,0,0,1],-1).result).toBe(1);
  expect(series([0,0,0,0,0,1],0).result).toBe(0);
  expect(series([0,0,0,1,1,1],0)).toMatchObject({streak:3,result:'draw'});
});

it('多人局不能存档、快进或查看他家暗牌', () => {
  const db=createDb(':memory:');
  let matchId = '';
  const manager=new RoomManager(db,(_,msg)=>{
    if (msg.type === 'game:view_sync') {
      matchId = msg.view.matchId;
      expect(msg.view.spectatorHands).toBeUndefined();
      expect(msg.view.watchSpeed).toBeUndefined();
    }
  });
  const room=manager.createRoom('a','甲','测试',RULE_PRESETS[0]!.id);
  manager.joinRoom('b','乙',room.roomId);
  room.fillBots();
  room.setReady('a',true);
  room.setReady('b',true);
  expect(matchId).not.toBe('');
  manager.leaveRoom('b');
  expect(room.canSave).toBe(false);
  expect(db.listSolo('a')).toEqual([]);
  expect(() => manager.saveAndLeave('a',matchId)).toThrow();
  expect(() => room.setWatchSpeed('a',matchId,4)).toThrow();
  expect(manager.getPlayerRoom('a')).toBe(room);
});

it('多份存档相互独立，恢复观战保留倍速，下一局回到常速', () => {
  vi.mocked(Math.random).mockReturnValue(42 / 1e9);
  const { manager, room, latest, db } = setup('free');
  room.toggleTrustee('me', true);
  for (let i = 0; !latest().watchSpeed && i < 500; i++) vi.advanceTimersToNextTimer();
  const id = latest().matchId;
  room.setWatchSpeed('me',id,4);
  const before = latest();
  manager.saveAndLeave('me',id);
  const other = manager.createRoom('me','练牌','另一场',RULE_PRESETS[0]!.id,undefined,2,'master',10,'best5',true);
  manager.saveAndLeave('me',latest().matchId);
  expect(db.listSolo('me')).toHaveLength(2);
  const resumed = manager.resume('me','练牌',5,room.roomId);
  expect(latest().watchSpeed).toBe(4);
  expect(latest().spectatorHands).toEqual(before.spectatorHands);
  vi.advanceTimersToNextTimer();
  expect(latest().turnSubState).not.toEqual(before.turnSubState);
  resumed.setWatchSpeed('me',id,'finish');
  vi.runAllTimers();
  resumed.startNextRound();
  expect(latest().watchSpeed).toBeUndefined();
  manager.leaveRoom('me');
  expect(db.listSolo('me')).toMatchObject([{roomId:other.roomId,level:'master'}]);
  expect(manager.resume('me','练牌',5,other.roomId).botTurnSeconds).toBe(10);
  expect(latest().series).toEqual(newSeries('best5'));
});
