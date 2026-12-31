import { tributeLedger } from '@gouji/table/tributes';
import { expect, it } from 'vitest';
import { Lan, endpoint, type Command } from '../src/lan.js';
import { defaults } from '../src/match.js';
import { fixtureSave } from './fixture.js';
import { screen } from './screen.js';

it('地址支持默认端口和 TCP 映射的域名、自定义端口', () => {
  expect(endpoint('192.168.0.21')).toBe('192.168.0.21:37655');
  expect(endpoint('game.Example.org:20888')).toBe('game.example.org:20888');
  for (const bad of ['', '1.2.3.456', 'host:0', 'host:65536', 'host:1:2', 'http://example.org', 'host:'])
    expect(endpoint(bad)).toBeUndefined();
});

it('六人入座后，每个连接只收自己的手牌，不能抢出、重放或旁观', () => {
  const h = new Lan(defaults);
  const receive = (e: unknown) => h.receive(JSON.stringify(e));
  h.button('lanHost');
  receive({ kind: 'hosting', code: '123456', addresses: [] });
  for (let id = 1; id <= 6; id++) receive({ kind: 'joined', id, avatar: id });
  expect(h.out.at(-1)?.op).toBe('reject');
  h.out = [];
  h.button('dealLan');
  expect(h.out.length).toBe(5);
  const boards = [
    h.board!,
    ...h.out.map((packet) => {
      if (packet.op !== 'send') throw Error();
      const raw = JSON.stringify(packet.data);
      expect(raw).not.toMatch(/"(seed|hand|state|tape|spectatorHands|code)":/);
      return JSON.parse(raw).board as NonNullable<Lan['board']>;
    }),
  ];
  const hands = boards.flatMap((b) => b.view.myHand.map((c) => c.id));
  expect(new Set(hands).size).toBe(hands.length);
  boards.forEach((b, i) => {
    expect(b.avatars[0]).toBe(i);
    expect(b.view.seats[0].team).toBe(0);
    expect(b.actor).toBe((boards[0].actor! + 6 - i) % 6);
  });
  const wrong = h.board!.actor === 1 ? 2 : 1;
  const data = { match: h.board!.view.matchId, seq: 0, action: { type: 'PASS' } };
  for (const cmd of [data, { ...data, seq: -1 }, { ...data, action: { type: 'BOGUS' } }]) {
    receive({ kind: 'packet', id: wrong, data: cmd });
    expect(h.board!.seq).toBe(0);
    expect(h.out.at(-1)).toMatchObject({ op: 'send', id: wrong, data: { notice: expect.any(String) } });
  }
  receive({ kind: 'left', id: 1 });
  expect(h.board!.view.seats[1].isBot).toBe(true);
  receive({ kind: 'joined', id: 7, avatar: 1 });
  expect(h.out.at(-1)?.op).toBe('reject');
});

it('两台原生牌桌通过消息入座、出牌、托管、结算和续局，退出仍能恢复原单机存档', () => {
  const raw = fixtureSave(),
    host = screen(raw),
    guest = screen('', 390, 818);
  const packet = (who: typeof guest, e: unknown) =>
    who.send('network',0,0,16,JSON.stringify(e));
  const relay = (cmd?: Command[]) => {
    for (const c of cmd ?? [])
      if (c.op === 'send') {
        const dest = c.id ? guest : host;
        const f = packet(dest, { kind: 'packet', id: c.id ? 0 : 1, data: c.data });
        expect(f.save).toBeUndefined();
        relay(f.net);
      }
  };
  host.tap('lan');
  expect(host.tap('lanHost').net).toEqual([{ op: 'host' }]);
  packet(host, { kind: 'hosting', code: '012345', addresses: ['192.168.1.2:37655'] });
  guest.tap('lan');
  guest.tap('lanJoin');
  for (const ch of '127.0.0.1:12345') guest.tap('char-' + ch);
  guest.tap('code');
  for (const ch of '012345') guest.tap('char-' + ch);
  expect(guest.tap('connect').net).toEqual([{ op: 'join', address: '127.0.0.1:12345', code: '012345', avatar: 0 }]);
  relay(packet(host, { kind: 'joined', id: 1, avatar: 0 }).net);
  expect(guest.table.model.lan!.mine).toBe(1);
  relay(host.tap('dealLan').net);
  const h = host.table.model.lan!,
    g = guest.table.model.lan!;
  let played = false, replies=0, liveReplies=0;
  const relative = (s: number) => (s+5)%6;
  for (let i = 0; i < 800 && !h.board!.view.settlement; i++) {
    expect(g.board!.seq).toBe(h.board!.seq);
    const current=h.board!.view.previousTrick ?? [];
    expect((g.board!.view.previousTrick ?? []).map(p=>p.replies)).toEqual(current.map(p=>
      p.replies?.map(r=>({...r,seat:relative(r.seat)}))));
    expect(g.board!.view.currentTrick.history.some(p=>p.replies)).toBe(false);
    const rows=h.board!.view.currentTrick.repliesByPlay;
    expect(g.board!.view.currentTrick.repliesByPlay).toEqual(rows?.map(row=>
      row.map(r=>({...r,seat:relative(r.seat)}))));
    liveReplies+=rows?.flat().length??0;
    replies+=current.at(-1)?.replies?.length??0;
    const a = h.board!.actor!;
    if (h.after(1)) relay(host.send('tick').net);
    else if (a === 1 && !played) {
      const old = h.board!.seq;
      if (g.board!.view.allowedActions.includes('PASS')) relay(guest.tap('pass').net);
      else {
        if (!guest.table.model.selected.size) guest.tap('hint');
        relay(guest.tap('play').net);
      }
      expect(h.board!.seq, guest.table.model.notice).toBe(old + 1);
      played = true;
    } else relay((a === 0 ? host : guest).tap('auto').net);
  }
  expect(played).toBe(true);
  expect(replies).toBeGreaterThan(0);
  expect(liveReplies).toBeGreaterThan(0);
  expect(g.board!.view.settlement!.winningTeam).toBe(1 - h.board!.view.settlement!.winningTeam);
  expect(g.board!.series.wins).toEqual([...h.board!.series.wins].reverse());
  const hostView = h.board!.view, guestView = g.board!.view;
  expect(guestView.previousTrick).toEqual(hostView.previousTrick?.map(p => ({...p,seat:relative(p.seat),
    replies:p.replies?.map(r=>({...r,seat:relative(r.seat)}))})));
  if (hostView.moment)
    expect(guestView.moment).toEqual({...hostView.moment,seat:relative(hostView.moment.seat)});
  expect(guestView.settlement!.nextTributes).toEqual(hostView.settlement!.nextTributes.map(t=>({
    ...t,fromSeat:relative(t.fromSeat),toSeat:relative(t.toSeat),
  })));
  const expected=tributeLedger({...hostView,viewerSeat:1},'dues');
  expect(tributeLedger(guestView,'dues')).toMatchObject({
    pay:expected.pay,receive:expected.receive,net:expected.net,
  });
  expect(expected.net).toBe(-tributeLedger(hostView,'dues').net || 0);
  if (expected.lines.length) {
    // The report links stay covered until the finish animation ends.
    host.send('frame',0,0,3500);
    guest.send('frame',0,0,3500);
    host.tap('dues'); host.tap('back');
    guest.tap('dues');
    expect(guest.table.model.sheet).toBe('dues');
    expect(guest.table.board.ops.some(o=>o[5]==='我应交 '+expected.pay+' 张')).toBe(true);
  }
  relay(host.tap('dealLan').net);
  expect(guest.table.model.sheet).toBe('');
  expect(g.board!.view.roundNumber).toBe(2);
  expect(g.board!.view.antiTribute).toEqual(h.board!.view.antiTribute?.map(relative));
  expect(g.board!.view.tributeShortfall).toEqual(h.board!.view.tributeShortfall);
  expect(g.board!.view.pendingTributes.length).toEqual(h.board!.view.pendingTributes.length);
  if (expected.lines.length) {
    guest.tap('paused');
    guest.tap('exchange');
    expect(guest.table.board.ops.some(o => o[5] === '本局进还贡')).toBe(true);
    guest.tap('back');
    expect(guest.table.model.sheet).toBe('paused');
    guest.tap('back');
    expect(guest.table.model.sheet).toBe('');
  }
  packet(guest, { kind: 'left', id: 0 });
  expect(guest.table.model.playing).toBe(false);
  expect(g.message).toContain('连接中断');
  packet(host, { kind: 'left', id: 1 });
  host.tap('paused');
  expect(host.tap('leaveLan').net).toEqual([{ op: 'close' }]);
  host.tap('resume');
  expect(host.table.model.match).toEqual(JSON.parse(raw).match);
}, 20000);

it('输错房码能保留地址重试，换座只允许进入空位，异常牌局断开', () => {
  const g = new Lan({ ...defaults, avatar: 2 });
  g.button('lanJoin');
  g.address = 'host.example:5432';
  g.code = '005511';
  g.button('connect');
  const packet = (data: unknown) => g.receive(JSON.stringify({ kind: 'packet', id: 0, data }));
  packet({ error: '房码错误' });
  expect(g.phase).toBe('join');
  expect(g.address).toBe('host.example:5432');
  expect(g.code).toBe('');
  g.code = '001234';
  g.button('connect');
  const h = new Lan(defaults);
  h.button('lanHost');
  h.receive(JSON.stringify({ kind: 'hosting', code: g.code, addresses: [] }));
  h.receive(JSON.stringify({ kind: 'joined', id: 8, avatar: 2 }));
  function deliver() {
    const c = h.out.at(-1);
    if (c?.op !== 'send') throw Error();
    packet(c.data);
  }
  deliver();
  g.button('sit-2');
  expect(g.out.at(-1)).toMatchObject({ op: 'send', data: { sit: 2 } });
  for (const sit of [2, 0]) {
    h.receive(JSON.stringify({ kind: 'packet', id: 8, data: { sit } }));
    deliver();
    expect(g.mine).toBe(2);
    expect(h.avatars).toEqual([0, null, 2, null, null, null]);
  }
  h.button('dealLan');
  deliver();
  expect(g.board!.view.seats[0].nickname).toBe('牌友3');
  expect(g.board!.view.seats[4].nickname).toBe('房主');
  packet({ board: { ...g.board, actor: 6 } });
  expect(g.out.at(-1)?.op).toBe('close');
  expect(g.board).toBeUndefined();
  expect(g.settings.avatar).toBe(2);
});

const mark = (id:number)=>id.toString(16).padStart(32,'0');
function room() {
  const host=new Lan(defaults);
  const receive=(e:object)=>host.receive(JSON.stringify(e));
  const join=(id:number,token=id,back=false)=>receive({kind:'joined',id,avatar:id%4,ticket:mark(token),returning:back});
  const packet=(id:number,data:object)=>receive({kind:'packet',id,data});
  const current=(id:number,data:object)=>packet(id,{...data,match:host.board!.view.matchId});
  const drop=(id:number)=>receive({kind:'left',id});
  const read=(id:number)=>{
    const cmd=[...host.out].reverse().find(c=>c.op==='send' && c.id===id);
    if(!cmd||cmd.op!=='send')throw Error('未收到座位快照');
    return JSON.parse(JSON.stringify(cmd.data)).board as NonNullable<Lan['board']>;
  };
  host.button('lanHost');
  receive({kind:'hosting',code:'123456',addresses:[]});
  return {host,join,packet,current,drop,read,receive};
}

it('换位后断线，其他人看不到回座凭据。重连只拿自己的手牌，迟到的断线不会挤掉新连接',()=>{
  const {host,join,packet,current,drop,read}=room();
  join(10);
  packet(10,{sit:4});
  join(11);
  host.button('dealLan');
  const guest=read(10);
  expect(guest.view.seats[0].nickname).toBe('牌友5');
  expect(guest.view.myHand).not.toEqual(read(11).view.myHand);
  expect(JSON.stringify(host.out)).not.toContain(mark(10));
  drop(10);
  expect(host.board!.view.seats[4]).toMatchObject({trustee:true,isBot:true,connected:false});
  join(12,13,true);
  expect(host.out.at(-1)).toMatchObject({op:'reject',id:12});
  join(13,10,true);
  expect(read(13).view.myHand).toEqual(guest.view.myHand);
  expect(read(13).avatars).toEqual(guest.avatars);
  expect(read(13).view.seats[0]).toMatchObject({trustee:false,connected:true,isBot:false});
  join(14,10,true);
  expect(host.out.some(c=>c.op==='reject' && c.id===13)).toBe(true);
  drop(13);
  current(13,{auto:true});
  expect(host.count).toBe(3);
  expect(host.board!.view.seats[4].trustee).toBe(false);
  current(14,{auto:true});
  expect(host.board!.view.seats[4].trustee).toBe(true);
  expect(JSON.stringify(host.out)).not.toContain(mark(10));
});

it('续局只等在线新版牌友，允许取消准备，换局不换人，掉线者可在下一局回到原位',()=>{
  const {host,join,packet,current,drop,read,receive}=room();
  join(1); join(2);
  receive({kind:'joined',id:3,avatar:3}); // installed 1.1 client
  host.button('dealLan');
  host.button('auto');
  for(const id of [1,2,3])current(id,{auto:true});
  const names=host.board!.view.seats.map(p=>p.nickname);
  const avatars=[...host.board!.avatars];
  for(let i=0;i<800 && host.after(1);i++){host.tick();host.out=[];}
  const before=host.board!;
  expect(before.view.settlement).toBeTruthy();
  expect(before.guests).toEqual([{seat:1,ready:false},{seat:2,ready:false}]);
  const deal=()=>host.button('dealLan');
  current(1,{ready:true});
  expect(read(1).guests).toEqual([{seat:0,ready:true},{seat:1,ready:false}]);
  deal();
  expect(host.board!.view.matchId).toBe(before.view.matchId);
  current(1,{ready:false});
  packet(1,{match:'lan-0',ready:true});
  current(2,{ready:true});
  deal();
  expect(host.board!.view.matchId).toBe(before.view.matchId);
  drop(2);
  current(1,{ready:true});
  deal();
  expect(host.board!.view.roundNumber).toBe(2);
  expect(host.board!.avatars).toEqual(avatars);
  expect(host.board!.view.seats.map(p=>p.nickname)).toEqual(names);
  expect(host.board!.guests).toBeUndefined();
  expect(host.board!.view.seats[2].trustee).toBe(true);
  const last=host.board!.view.matchId;
  join(22,2,true);
  expect(read(22).view.matchId).toBe(last);
  expect(read(22).view.seats[0]).toMatchObject({nickname:names[2],trustee:false,isBot:false});
  expect(read(22).view.spectatorHands).toBeUndefined();
  expect(read(22).avatars[0]).toBe(avatars[2]);
});

it.each([[390,844],[844,390],[1100,650]])('断线后冻结最后的桌面，回座失败可重试，成功后不重复发牌 %i×%i',(width,height)=>{
  const {host,read,join,packet,drop}=room();
  const solo=fixtureSave(false,1);
  const {tap,send,table}=screen(solo,width,height);
  tap('lan'); tap('lanJoin');
  for(const c of '127.0.0.1')tap('char-'+c);
  tap('code');
  for(const c of '123456')tap('char-'+c);
  tap('connect');
  const network=(data:object)=>send('network',0,0,16,JSON.stringify(data));
  const guest=(data:object)=>network({kind:'packet',id:0,data});
  join(1);
  packet(1,{sit:3});
  const lobby=host.out.at(-1)!;
  if(lobby.op!=='send')throw Error('未同步座位');
  guest(lobby.data as object);
  host.button('dealLan');
  guest({board:read(1)});
  const initial=table.model.lan!.board!;
  expect(table.model.lan!.mine).toBe(3);
  table.model.selected.add(initial.view.myHand[0]!.id);
  tap('paused');
  const left=network({kind:'left',id:0});
  expect(left.save).toBeUndefined();
  expect(table.model.selected.size).toBe(0);
  expect(table.model.lan!.board).toEqual(initial);
  expect(table.board.targets.map(t=>t.key)).toEqual(['back','rejoin']);
  drop(1);
  expect(tap('rejoin').net).toEqual([{op:'rejoin'}]);
  expect(table.board.targets.map(t=>t.key)).toEqual(['back']);
  network({kind:'error',message:'连接失败'});
  expect(tap('rejoin').net).toEqual([{op:'rejoin'}]);
  join(12,1,true);
  const resumed=guest({board:read(12)});
  expect(resumed.net).toBeUndefined();
  expect(resumed.save).toBeUndefined();
  expect(table.model.lan!.board!.view.myHand).toEqual(initial.view.myHand);
  expect(table.model.sheet).toBe('');
  expect(table.model.lan!.phase).toBe('playing');
  expect(table.model.match).toEqual(JSON.parse(solo).match);
  network({kind:'left',id:0});
  expect(tap('back').net).toEqual([{op:'close'}]);
  expect(table.model.lan).toBeUndefined();
});

it('掉线期间由主机实际代打，回桌同步新手牌与出牌序号，旧动作不会再执行',()=>{
  const {host,join,packet,drop,read}=room();
  join(1);
  host.button('dealLan');
  const old=read(1);
  drop(1);
  host.button('auto');
  // Do not assume a particular seat leads, or that a voluntary pass is a play.
  for(let i=0;i<800 && host.board!.view.seats[1]!.handCount===old.view.myHand.length;i++) {
    expect(host.after(1)).toBeGreaterThan(0);
    host.tick();
  }
  const current=host.board!;
  expect(current.seq).toBeGreaterThan(old.seq);
  expect(current.view.seats[1]!.handCount).toBeLessThan(old.view.myHand.length);
  join(2,1,true);
  const latest=read(2);
  expect(latest.view.myHand).toHaveLength(current.view.seats[1]!.handCount);
  expect(latest.view.myHand.every(c=>old.view.myHand.some(p=>p.id===c.id))).toBe(true);
  expect(latest.seq).toBe(current.seq);
  expect(latest.view.spectatorHands).toBeUndefined();
  expect(latest.view.seats[0].trustee).toBe(false);
  packet(2,{match:old.view.matchId,seq:old.seq,action:{type:'PASS'}});
  expect(host.out.at(-1)).toMatchObject({op:'send',id:2,data:{notice:'请检查当前轮次'}});
  expect(host.board!.seq).toBe(current.seq);
});
