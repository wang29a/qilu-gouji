import { DEFAULT_BOT_LEVEL, RULE_PRESETS, type RoomSnapshot, type RoomSummary, type SeatIndex } from '@gouji/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClubHeader } from '../src/components/Lobby/ClubHeader.js';
import { LobbyPage } from '../src/components/Lobby/LobbyPage.js';
import { WaitingRoom } from '../src/components/Lobby/WaitingRoom.js';
import { ThemeProvider } from '../src/components/ThemeSwitch.js';

const store = {
  playerId: 'me', nickname: '春晓', avatar: 1, connected: true, rooms: [] as RoomSummary[],
  saves: [{ roomId: 'recent', series: { mode: 'free' }, round: 3 },
          { roomId: 'older', series: { mode: 'free' }, round: 2 }],
};
vi.mock('../src/store/useGameStore.js', () => ({ useGameStore: () => store }));

beforeEach(() => {
  store.rooms = [];
  store.connected = true;
  vi.stubGlobal('location', { origin: 'http://localhost' });
  vi.stubGlobal('localStorage', { getItem: () => null });
});
afterEach(() => vi.unstubAllGlobals());

function makeRoom(): RoomSnapshot {
  return {
    roomId: 'r_abcdef', hostId: 'me', name: '明湖', status: 'WAITING',
    rules: RULE_PRESETS[0]!, botLevel: DEFAULT_BOT_LEVEL, botTurnSeconds: 5,
    seats: [null, 'guest', 'bot', 'offline', 'me', null].map((id, index) => ({
      seat: index as SeatIndex, team: index % 2 === 0 ? 0 : 1, playerId: id, nickname: id,
      connected: !!id && id !== 'offline', isBot: id === 'bot', ready: id === 'bot',
    })),
  };
}

it('大厅只展示最近一局，有存档时突出继续比赛并保留空桌引导', () => {
  const html = renderToStaticMarkup(<LobbyPage reading={false} onOptions={vi.fn()} />);
  expect(html).toContain('第 3 局');
  expect(html).not.toContain('第 2 局');
  expect(html.match(/继续比赛/g)).toHaveLength(1);
  expect(html).toMatch(/class="ink-start brush"[^>]*>继续比赛/);
  expect(html).toContain('创建一桌等牌友');
  for (const entry of ['存档 (2)', '单人设置', '快速开局', '房号加入', '创建房间']) {
    expect(html).toContain(entry);
  }
});

it('可入座的牌桌按真人数优先展示，满桌与已开局折叠，不修改服务器顺序', () => {
  const room = (name: string, humanCount: number, occupiedCount: number, status: RoomSummary['status'] = 'WAITING'): RoomSummary => ({
    roomId: name, name, humanCount, occupiedCount, status, presetName: '测试', seriesMode: 'free',
    deckMode: RULE_PRESETS[0]!.deckMode, botLevel: DEFAULT_BOT_LEVEL, botTurnSeconds: 5,
  });
  store.rooms = [room('旧桌', 1, 6, 'PLAYING'), room('三缺三', 3, 3), room('满桌', 6, 6), room('五缺一', 5, 5)];
  const html = renderToStaticMarkup(<LobbyPage reading={false} onOptions={vi.fn()} />);
  expect(html).toContain('2 桌可入座');
  expect(html.indexOf('五缺一')).toBeLessThan(html.indexOf('三缺三'));
  expect(html.indexOf('三缺三')).toBeLessThan(html.indexOf('旧桌'));
  expect(html.match(/>选座</g)).toHaveLength(2);
  expect(html.match(/>加入</g)).toHaveLength(2);
  expect(html).toContain('<details class="other-tables">');
  expect(store.rooms[0]!.name).toBe('旧桌');
});

it('从第五座看相对座次，区分直接换座、真人申请和掉线留座', () => {
  const html = renderToStaticMarkup(<WaitingRoom room={makeRoom()} />);
  const seats = html.match(/<button[^>]+data-pos="\d"[^>]*>/g)!;
  expect(seats).toHaveLength(6);
  const at = (pos: number) => seats.find(tag => tag.includes('data-pos="' + pos + '"'));
  expect(at(0)).toContain('5 号座 甲联邦 自己 me 房主');
  expect(at(0)).toContain('disabled');
  expect(at(2)).toContain('1 号座 甲联邦 队友 空位 换座');
  expect(at(3)).toContain('2 号座 乙联邦 对头 guest 未准备 申请换座');
  expect(at(4)).toContain('3 号座 甲联邦 队友 bot AI 已准备 换座');
  expect(at(5)).toContain('掉线留座');
  expect(at(5)).toContain('disabled');
  expect(html.match(/data-lit="true"/g)).toHaveLength(1);
  expect(html).toContain('还差 2 人');
  expect(html).toContain('空位 2');
  expect(html).toContain('掉线留座 1');
  expect(html).toContain('还差 2 人准备');
  expect(html).toContain('AI 补位 (2)');
  expect(html).toContain('给牌友腾座');
});

it('访客收到换座请求时可以接受或拒绝，不能补位或准备', () => {
  const room = makeRoom();
  room.hostId = 'guest';
  room.swap = { from: 1, to: 4, id: 'swap' };
  const html = renderToStaticMarkup(<WaitingRoom room={room} />);
  expect(html).toContain('guest 想和你换座');
  expect(html).toContain('同意换座');
  expect(html).toContain('拒绝');
  expect(html).not.toContain('AI 补位');
  expect(html).not.toContain('给牌友腾座');
  expect(html).toContain('2 号位 · 乙联邦');
  expect(html).not.toContain('点击换座');
  expect(html).toMatch(/<button[^>]*disabled[^>]*>准备开局/);
});

it('掉线时不允许操作上次看到的座位、准备或换座申请', () => {
  store.connected = false;
  const room = makeRoom();
  room.swap = { from: 1, to: 4, id: 'pending' };
  const html = renderToStaticMarkup(<WaitingRoom room={room} />);
  expect(html).toContain('正在重连');
  const seatAndActionButtons = html.slice(html.indexOf('class="seating-plan"')).match(/<button[^>]*>/g)!;
  expect(seatAndActionButtons).toHaveLength(9);
  for (const tag of seatAndActionButtons) expect(tag).toContain('disabled');
});

it('桌心亮标随相对座次旋转，只点亮真实已准备的位置', () => {
  const room = makeRoom();
  const lit = () => {
    const html = renderToStaticMarkup(<WaitingRoom room={room} />);
    return [...html.matchAll(/<g transform="rotate\((\d+)\)">.*?data-lit="(true|false)"/g)]
      .filter(m => m[2] === 'true').map(m => Number(m[1]));
  };
  expect(lit()).toEqual([240]);
  room.seats[4]!.playerId = null;
  room.seats[0]!.playerId = 'me';
  expect(lit()).toEqual([120]);
  room.seats[0]!.ready = true;
  expect(lit()).toEqual([0, 120]);
});

it('顶栏提供经典与焕新双版切换，默认经典并支持本地记忆焕新', () => {
  const classicHtml = renderToStaticMarkup(
    <ThemeProvider>
      <ClubHeader onRead={vi.fn()} />
    </ThemeProvider>
  );
  expect(classicHtml).toContain('aria-label="界面版本"');
  expect(classicHtml).toMatch(/aria-pressed="true"[^>]*>经典/);
  expect(classicHtml).toMatch(/aria-pressed="false"[^>]*>焕新/);

  vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'gouji_edition' ? 'renew' : null) });
  const renewHtml = renderToStaticMarkup(
    <ThemeProvider>
      <ClubHeader onRead={vi.fn()} />
    </ThemeProvider>
  );
  expect(renewHtml).toMatch(/aria-pressed="false"[^>]*>经典/);
  expect(renewHtml).toMatch(/aria-pressed="true"[^>]*>焕新/);
});
