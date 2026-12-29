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
    who.table.event('network', who === guest ? 390 : 1100, who === guest ? 818 : 650, 0, 0, JSON.stringify(e));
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
  let played = false;
  for (let i = 0; i < 800 && !h.board!.view.settlement; i++) {
    expect(g.board!.seq).toBe(h.board!.seq);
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
  expect(g.board!.view.settlement!.winningTeam).toBe(1 - h.board!.view.settlement!.winningTeam);
  expect(g.board!.series.wins).toEqual([...h.board!.series.wins].reverse());
  relay(host.tap('dealLan').net);
  expect(g.board!.view.roundNumber).toBe(2);
  expect(g.board!.view.pendingTributes.length).toEqual(h.board!.view.pendingTributes.length);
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
