import { C2SMessageSchema, RULE_PRESETS, type PlayerTableView } from '@gouji/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDb } from '../src/db/schema.js';
import { PAUSED_RECONNECT_GRACE_MS, RECONNECT_GRACE_MS, RoomManager } from '../src/room/RoomManager.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // Host leads.
});
afterEach(() => {
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(withGuest = false, playing = true) {
  const views: PlayerTableView[] = [];
  const changed = vi.fn();
  const manager = new RoomManager(createDb(':memory:'), (id, msg) => {
    if (msg.type === 'game:view_sync' && id === (withGuest ? 'guest' : 'host')) views.push(msg.view);
  }, changed);
  const room = manager.createRoom('host', '房主', '牌桌', RULE_PRESETS[0]!.id);
  if (withGuest) manager.joinRoom('guest', '牌友', room.roomId);
  room.fillBots();
  if (playing) {
    if (withGuest) room.setReady('guest', true);
    room.setReady('host', true);
  }
  changed.mockClear();
  return { room, manager, views, changed };
}

it('keeps historical names and bot identities unique after swaps and replacements', () => {
  const { room, manager, views } = setup(true, false);
  expect(room.seats.slice(2).map(s => s.nickname)).toEqual(['秦琼', '吕雉', '王羲之', '鲁班']);
  room.swapSeat('host', 2);
  room.setReady('guest', true);
  room.setReady('host', true);
  manager.leaveRoom('host');
  const seats = views.at(-1)!.seats;
  expect(seats[0].nickname).toBe('秦琼');
  expect(seats[1].nickname).toBe('牌友');
  expect(seats[2].nickname).toBe('唐赛儿');
  expect(new Set(seats.map(s => s.playerId)).size).toBe(6);
});

it('reserves the human nickname when it matches a bot', () => {
  const manager = new RoomManager(createDb(':memory:'), vi.fn(), vi.fn());
  const room = manager.createRoom('host', '李清照', '牌桌', RULE_PRESETS[0]!.id);
  room.fillBots();
  expect(room.seats[0]).toMatchObject({ nickname: '李清照', isBot: false });
  expect(new Set(room.seats.map(s => s.nickname)).size).toBe(6);
});

it.each(['waiting', 'playing', 'settled'])('last explicit exit removes a %s room and stops its timers', phase => {
  const { manager, room, views, changed } = setup(false, phase !== 'waiting');
  if (phase === 'settled') {
    room.toggleTrustee('host', true);
    vi.runAllTimers();
    expect(views.at(-1)?.phase).toBe('ROUND_END');
  }
  manager.leaveRoom('host');
  expect(manager.getPlayerRoom('host')).toBeNull();
  expect(manager.listRooms()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  expect(changed).toHaveBeenCalledOnce();
});

it('hands a departing host’s seat to AI without removing other players or resetting the game', () => {
  const { manager, room, views } = setup(true);
  const before = views.at(-1)!;
  manager.leaveRoom('host');
  expect(room.hostId).toBe('guest');
  expect(manager.getPlayerRoom('host')).toBeNull();
  expect(manager.listRooms()[0]).toMatchObject({ humanCount: 1, occupiedCount: 6, status: 'PLAYING' });
  expect(views.at(-1)?.seats[0]).toMatchObject({ isBot: true, handCount: before.seats[0].handCount });
  expect(views.at(-1)?.myHand).toEqual(before.myHand);
  expect(views.at(-1)?.matchId).toBe(before.matchId);
  vi.advanceTimersByTime(2299);
  expect(views.at(-1)?.turnSubState.actor).toBe(0);
  vi.advanceTimersByTime(1);
  expect(views.at(-1)?.turnSubState.actor).not.toBe(0);
  manager.leaveRoom('guest');
  expect(manager.listRooms()).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('reconnect preserves the seat and cancels the old expiry even after another disconnect', () => {
  const { room, manager, views } = setup();
  const opening = views.at(-1)!;
  manager.handleDisconnect('host');
  vi.advanceTimersByTime(1500);
  manager.joinRoom('host', '房主', room.roomId);
  expect(views.at(-1)?.myHand).toEqual(opening.myHand);
  expect(views.at(-1)?.deadlineMs).toBe(opening.deadlineMs);
  manager.handleDisconnect('host');
  vi.advanceTimersByTime(RECONNECT_GRACE_MS - 1);
  expect(manager.getPlayerRoom('host')).toBe(room);
  vi.advanceTimersByTime(1);
  expect(manager.getPlayerRoom('host')).toBeNull();
  expect(manager.listRooms()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

it('leaves a newly created room intact when an older disconnect would expire', () => {
  const { manager } = setup(false, false);
  manager.handleDisconnect('host');
  const next = manager.createRoom('host', '房主', '新桌', RULE_PRESETS[0]!.id);
  vi.advanceTimersByTime(RECONNECT_GRACE_MS);
  expect(manager.getPlayerRoom('host')).toBe(next);
  expect(manager.listRooms()).toHaveLength(1);
});

it('keeps the room difficulty and pace when filling seats and reconnecting', () => {
  const manager = new RoomManager(createDb(':memory:'), () => {});
  const room = manager.createRoom('host', '房主', '测试房', RULE_PRESETS[0]!.id, undefined, 1, 'master', 10);
  room.fillBots();
  expect(manager.listRooms()[0]).toMatchObject({ botLevel: 'master', botTurnSeconds: 10 });
  expect(room.getSnapshot()).toMatchObject({ botLevel: 'master', botTurnSeconds: 10 });
  manager.handleDisconnect('host');
  manager.joinRoom('host', '房主', room.roomId);
  expect(room.getSnapshot()).toMatchObject({ botLevel: 'master', botTurnSeconds: 10 });
  manager.leaveRoom('host');
});

it('matches the advertised level for bots only, keeping human auto-play at regular', async () => {
  const engine = await import('@gouji/engine');
  const choose = vi.spyOn(engine, 'chooseBotAction');
  const manager = new RoomManager(createDb(':memory:'), () => {});
  const room = manager.createRoom('host', '房主', '测试房', RULE_PRESETS[0]!.id, undefined, 1, 'master');
  room.fillBots();
  room.setReady('host', true);
  room.toggleTrustee('host', true);
  vi.advanceTimersToNextTimer();
  vi.advanceTimersToNextTimer();
  expect(choose.mock.calls[0]?.[2]).toBe('regular');
  expect(choose.mock.calls[1]?.[2]).toBe('master');
  manager.leaveRoom('host');
});

it('reveals live AI hands only after the solo player plays out, including on reconnect', () => {
  // The host must actually go out first for five live hands to be visible.
  // Deal 0 puts the trustee first against the named expert bots.
  vi.mocked(Math.random).mockReturnValue(0);
  const { room, manager, views } = setup();
  room.toggleTrustee('host', true);
  for (let i = 0; i < 500 && views.at(-1)!.myHand.length; i++) {
    expect(views.at(-1)).not.toHaveProperty('spectatorHands');
    vi.advanceTimersToNextTimer();
  }
  const first = views.at(-1)!;
  expect(first.phase).toBe('PLAYING');
  expect(first.seats[0]!.finishRank).toBe(1);
  expect(first.myHand).toHaveLength(0);
  expect(first.spectatorHands).toHaveLength(5);
  expect(first.allowedActions).toEqual([]);
  room.setPaused('host', first.matchId, true);
  vi.advanceTimersByTime(60_000);
  expect(views.at(-1)!.spectatorHands).toEqual(first.spectatorHands);
  manager.handleDisconnect('host');
  manager.joinRoom('host', '房主', room.roomId);
  expect(views.at(-1)!.spectatorHands).toEqual(first.spectatorHands);
  expect(views.at(-1)!.soloPause?.paused).toBe(true);
  room.setPaused('host', first.matchId, false);
  vi.runAllTimers();
  const live = views.filter(v => v.spectatorHands);
  expect(live.length).toBeGreaterThan(5);
  for (const v of live) {
    expect(v.myHand).toEqual([]);
    expect(v.spectatorHands!.map(h => [h.seat, h.cards.length])).toEqual(
      v.seats.filter(s => s.isBot && !s.finishRank).map(s => [s.seat, s.handCount]));
    const played = new Set(v.currentTrick.history.flatMap(p => p.cards.map(c => c.id)));
    expect(v.spectatorHands!.some(h => h.cards.some(c => played.has(c.id)))).toBe(false);
  }
  expect(views.at(-1)?.phase).toBe('ROUND_END');
  expect(views.at(-1)).not.toHaveProperty('spectatorHands');
  room.startNextRound();
  expect(views.at(-1)).not.toHaveProperty('spectatorHands');
  manager.leaveRoom('host');
});

it('单人暂停保留真人剩余时间与手牌，重连和重复请求不重置时钟', () => {
  const { manager, room, views } = setup();
  const initial = views.at(-1)!;
  const id = initial.matchId;
  expect(initial.soloPause).toEqual({ paused: false });
  vi.advanceTimersByTime(12500);
  room.setPaused('host', id, true);
  room.setPaused('host', id, true);
  expect(views.at(-1)).toMatchObject({
    soloPause: { paused: true, remainingMs: 47500 }, deadlineMs: null, allowedActions: [],
  });
  expect(() => room.handleAction('host', id, 0, { type: 'PASS' })).toThrow('请先继续');
  expect(() => room.toggleTrustee('host', true)).toThrow('请先继续');
  manager.handleDisconnect('host');
  vi.advanceTimersByTime(5 * 60_000);
  manager.joinRoom('host', '房主', room.roomId);
  expect(views.at(-1)!.myHand).toEqual(initial.myHand);
  expect(views.at(-1)!.soloPause).toEqual({ paused: true, remainingMs: 47500 });
  room.setPaused('host', id, false);
  expect(views.at(-1)!.deadlineMs).toBe(Date.now() + 47500);
  vi.advanceTimersByTime(47499);
  room.setPaused('host', id, false);
  expect(views.at(-1)!.seats[0]!.trustee).toBe(false);
  vi.advanceTimersByTime(1);
  expect(views.at(-1)!.seats[0]!.trustee).toBe(true);
  manager.leaveRoom('host');
});

it('按住回看冻结剩余时间，后台或重连后松手不能代替继续', () => {
  const { manager, room, views } = setup();
  const id = views.at(-1)!.matchId;
  const peek = (paused:boolean) => {
    const msg = C2SMessageSchema.parse({ type:'game:set_paused', matchId:id, paused, peek:true });
    if (msg.type !== 'game:set_paused') throw Error('消息类型不符');
    room.setPaused('host', msg.matchId, msg.paused, msg.peek);
  };
  vi.advanceTimersByTime(3250);
  peek(true);
  const frozen = views.at(-1)!;
  expect(frozen.soloPause).toEqual({ paused:true, peek:true, remainingMs:56750 });
  vi.advanceTimersByTime(90_000);
  expect(views.at(-1)).toBe(frozen);
  peek(false);
  expect(views.at(-1)!.deadlineMs).toBe(Date.now()+56750);
  vi.advanceTimersByTime(750);
  peek(true);
  room.setPaused('host', id, true);
  peek(false);
  expect(views.at(-1)!.soloPause).toEqual({ paused:true, remainingMs:56000 });
  room.setPaused('host', id, false);
  peek(true);
  manager.handleDisconnect('host');
  vi.advanceTimersByTime(9000);
  manager.joinRoom('host', '房主', room.roomId);
  peek(false);
  expect(views.at(-1)!.soloPause).toEqual({ paused:true, remainingMs:56000 });
  room.setPaused('host', id, false);
  expect(views.at(-1)!.deadlineMs).toBe(Date.now()+56000);
  manager.leaveRoom('host');
});

it('临时回看冻结代打，松开一次后沿用余时，旧局松手没有副作用', () => {
  const { manager, room, views } = setup();
  const id = views.at(-1)!.matchId;
  room.toggleTrustee('host', true);
  vi.advanceTimersByTime(2300);
  const ai = views.at(-1)!;
  expect(ai.seats[ai.turnSubState.actor!]!.isBot).toBe(true);
  vi.advanceTimersByTime(500);
  room.setPaused('host', id, true, true);
  const snapshot = views.at(-1)!;
  expect(snapshot.soloPause).toEqual({paused:true, peek:true, remainingMs:1600});
  room.setPaused('host', 'old', false, true);
  vi.advanceTimersByTime(60_000);
  expect(views.at(-1)).toBe(snapshot);
  room.setPaused('host', id, false, true);
  const resumed = views.at(-1);
  vi.advanceTimersByTime(1599);
  room.setPaused('host', id, false, true);
  expect(views.at(-1)).toBe(resumed);
  vi.advanceTimersByTime(1);
  expect(views.at(-1)).not.toBe(resumed);
  manager.leaveRoom('host');
});

it('暂停冻结托管和 AI，结算后旧请求不能影响新一局进贡', () => {
  const { manager, room, views } = setup();
  const id = views.at(-1)!.matchId;
  room.toggleTrustee('host', true);
  for (let i = 0; i < 2; i++) {
    const current = views.at(-1)!;
    expect(current.seats[current.turnSubState.actor!]!.isBot).toBe(i === 1);
    vi.advanceTimersByTime(500);
    room.setPaused('host', id, true);
    const frozen = views.at(-1)!;
    if (!frozen.soloPause?.paused) throw Error('未暂停');
    const left = frozen.soloPause.remainingMs;
    expect(left).toBe(i === 0 ? 1800 : 1600);
    vi.advanceTimersByTime(120000);
    expect(views.at(-1)).toBe(frozen);
    room.setPaused('host', id, false);
    const resumed = views.at(-1)!;
    vi.advanceTimersByTime(left - 1);
    expect(views.at(-1)).toBe(resumed);
    vi.advanceTimersByTime(1);
    expect(views.at(-1)).not.toBe(resumed);
  }
  vi.runAllTimers();
  expect(views.at(-1)!.soloPause).toBeUndefined();
  expect(() => room.setPaused('host', id, true)).toThrow();
  vi.mocked(Math.random).mockReturnValue(1001 / 1e9);
  room.startNextRound();
  expect(() => room.setPaused('host', id, true)).toThrow();
  const fresh = views.at(-1)!;
  expect(fresh.phase).toBe('TRIBUTING');
  room.setPaused('host', fresh.matchId, true);
  expect(vi.getTimerCount()).toBe(0);
  room.setPaused('host', fresh.matchId, false);
  expect(vi.getTimerCount()).toBe(1);
  room.setPaused('host', fresh.matchId, true);
  manager.leaveRoom('host');
  expect(manager.listRooms()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

it('多人开局即使只剩一位真人也不能暂停', () => {
  const { manager, room, views } = setup(true);
  const id = views.at(-1)!.matchId;
  expect(views.at(-1)!.soloPause).toBeUndefined();
  expect(() => room.setPaused('host', id, true)).toThrow('单人');
  manager.leaveRoom('host');
  expect(views.at(-1)!.soloPause).toBeUndefined();
  expect(() => room.setPaused('guest', id, true)).toThrow('单人');
  expect(() => room.setPaused('guest', id, true, true)).toThrow('单人');
  expect(vi.getTimerCount()).toBe(1);
  manager.leaveRoom('guest');
});

it('暂停后断线超过保留期仍回收房间', () => {
  const { manager, room, views } = setup();
  room.setPaused('host', views.at(-1)!.matchId, true);
  manager.handleDisconnect('host');
  vi.advanceTimersByTime(PAUSED_RECONNECT_GRACE_MS - 1);
  expect(manager.getPlayerRoom('host')).toBe(room);
  vi.advanceTimersByTime(1);
  expect(manager.listRooms()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

it('建房的烧牌细则只传给本房，托管整局后保留设置', () => {
  const views: PlayerTableView[] = [];
  const manager = new RoomManager(createDb(':memory:'), (_, msg) => {
    if (msg.type === 'game:view_sync') views.push(msg.view);
  }, vi.fn());
  const shaoPai = { burnFirst:true, canBurnTeammate:true, firstHandJieShao:true, allowCounterBurn:true };
  const room = manager.createRoom('host','房主','自定义',RULE_PRESETS[0]!.id,{shaoPai});
  room.fillBots();
  room.setReady('host',true);
  expect(views[0]?.rules.shaoPai).toMatchObject(shaoPai);
  room.toggleTrustee('host',true);
  vi.runAllTimers();
  expect(views.at(-1)).toMatchObject({phase:'ROUND_END', rules:{shaoPai}});
  expect(RULE_PRESETS[0]!.shaoPai).toMatchObject({burnFirst:false,canBurnTeammate:false,firstHandJieShao:false,allowCounterBurn:false});
  manager.leaveRoom('host');
});

it('等待开局时不能用再来一局跳过其他真人准备', () => {
  const {room,views} = setup(true,false);
  expect(() => room.startNextRound()).toThrow();
  expect(room.status).toBe('WAITING');
  expect(views).toHaveLength(0);
});

it('开关托管不能刷新思考时间，单人暂停仍能冻结剩余时间', () => {
  const {room,views} = setup();
  const initial = views[0]!;
  vi.advanceTimersByTime(54000);
  room.toggleTrustee('host',true);
  vi.advanceTimersByTime(500);
  room.setPaused('host',initial.matchId,true);
  vi.advanceTimersByTime(90000);
  room.setPaused('host',initial.matchId,false);
  room.toggleTrustee('host',false);
  expect(views.at(-1)!.deadlineMs).toBe(initial.deadlineMs! + 90000);
  vi.advanceTimersByTime(5300);
  room.toggleTrustee('host',true);
  room.setPaused('host',initial.matchId,true);
  expect(views.at(-1)!.soloPause).toEqual({paused:true,remainingMs:200});
  room.setPaused('host',initial.matchId,false);
  room.toggleTrustee('host',false);
  vi.advanceTimersByTime(200);
  expect(views.at(-1)!.seats[0].trustee).toBe(true);
});

it('不同局的同序号出牌不能落到当前局，拒绝后正确操作仍可提交', () => {
  const {room,views} = setup();
  const initial = views[0]!;
  const cardIds = initial.myHand.filter(c=>c.rank==='4').map(c=>c.id);
  const play = {type:'PLAY_CARDS' as const, cardIds};
  expect(() => room.handleAction('host','previous-match',0,play)).toThrow('过期');
  expect(views.at(-1)!.myHand).toEqual(initial.myHand);
  room.handleAction('host',initial.matchId,0,play);
  expect(views.at(-1)!.myHand.length).toBe(initial.myHand.length-1);
});

it('江湖按访客解锁，服务端决定阵容、赛制和规则，恢复仍在同一站', () => {
  const db = createDb(':memory:');
  const manager = new RoomManager(db,vi.fn(),vi.fn());
  const enter = (stage:number) => manager.createRoom('host','房主','自选',RULE_PRESETS[1]!.id,
    { deckCount:6 },0,'master',undefined,'free',false,false,stage);
  expect(()=>enter(6)).toThrow('前一站');
  vi.mocked(Math.random).mockReturnValue(2/1e9);
  const room = enter(0);
  const snap = room.getSnapshot();
  expect(snap).toMatchObject({stage:0,privateRoom:true,botLevel:'beginner',seriesMode:'best3',rules:{id:'fast_168',deckCount:4}});
  expect(snap.seats[3].nickname).toBe('秦琼');
  const summary = db.listSolo('host')[0];
  expect(summary.stage).toBe(0);
  manager.saveAndLeave('host',JSON.parse(db.loadSolo('host',room.roomId)!).state.matchId);
  const saved = manager.resume('host','房主',0,room.roomId);
  expect(saved.getSnapshot().stage).toBe(0);
  db.winStage('host',1);
  expect(db.journeyProgress('host')).toBe(0);
  saved.toggleTrustee('host',true);
  vi.runAllTimers();
  expect(db.journeyProgress('host')).toBe(0);
  saved.startNextRound('host');
  saved.toggleTrustee('host',true);
  vi.runAllTimers();
  expect(db.journeyProgress('host')).toBe(1);
  manager.leaveRoom('host');
  db.winStage('host',0);
  expect(db.journeyProgress('host')).toBe(1);
  expect(db.journeyProgress('guest')).toBe(0);
  expect(enter(1).getSnapshot().seats[3].nickname).toBe('鲁班');
});
