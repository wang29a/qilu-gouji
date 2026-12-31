import { expect, it } from 'vitest';
import type { PublicGameEvent } from '@gouji/shared';
import { AudioDirector, preferences } from '../src/audio.js';
import { advance, viewFor } from '../src/match.js';
import { replayChoices } from './highPair.js';
import { screen } from './screen.js';

const checkpoint = () => replayChoices('expert', 31043751, [[65, 116], [25, 186]]);
function tableWithReply(volume = { effects: 50, voice: 75 }) {
  const ui = screen(JSON.stringify({
    ...checkpoint(), muted: false, motion: true, audio: { voices: false, music: false },
    preferences: { volume },
  }));
  ui.tap('resume');
  const turn = ui.send('tick', 0, 0, 2500);
  return { ...ui, turn };
}

it('立刻跟牌只替换落牌声，重绘和提示都不重复播放', () => {
  const { send, turn, table } = tableWithReply();
  expect(turn.audioTracks?.[0]?.[0]?.[0]).toBe('group');
  expect(turn.audioTracks?.[1]?.[0]?.[0]).toMatch(/^call/);
  expect(turn.audioTracks?.[1]?.[0]?.[2]).toBeCloseTo(.76 * .75);
  expect(turn.audioTracks?.flat().filter(Boolean)).toEqual(expect.arrayContaining(turn.mix!));
  for (const event of ['frame', 'resize', 'key:h']) expect(send(event).audioTracks).toBeUndefined();
  const reply = send('key:enter', 0, 0, 220);
  expect(table.model.match!.seq).toEqual(4);
  expect(reply.audioTracks?.[0]?.[0]?.[0]).toBe('group');
  expect(reply.audioTracks?.slice(1)).toEqual([null, null, null]);
  expect(send('suspend').stopAudio).toBe(true);
  expect(send('wake').audioTracks).toBeUndefined();
});

it('独立音量调到零时不启动对应播放器', () => {
  const silent = tableWithReply({ effects: 0, voice: 0 });
  expect(silent.turn.mix).toEqual([]);
  expect(silent.turn.audioTracks).toEqual([[], [], [], []]);
  expect(tableWithReply({ effects: 0, voice: 100 }).turn.audioTracks?.[0]).toEqual([]);
  expect(tableWithReply({ effects: 100, voice: 0 }).turn.audioTracks?.slice(1)).toEqual([[], [], []]);
});

it('短尾音允许说完，密集来牌取消过期报牌，切换快进时清空', () => {
  const { match } = checkpoint();
  const events: PublicGameEvent[] = [];
  advance(match, undefined, events);
  const v = viewFor(match), director = new AudioDirector(), pref = preferences({ voices: false });
  const play = (now: number, fast = false) => director.plan(v, events, match.seq, now, pref, true, false, fast);
  play(0);
  expect(director.tracks?.[1]?.[0]?.[0]).toMatch(/^call/);
  play(480);
  expect(director.tracks?.[1]).toBeNull();
  expect(director.tracks?.[2]?.[0]?.[1]).toBeGreaterThan(300 * 24);
  play(490);
  expect(director.tracks?.flat().filter(part => part?.[0].startsWith('call'))).toHaveLength(1);
  expect(director.tracks?.[1]).toBeNull();
  expect(play(700, true)).toEqual([]);
  expect(director.tracks).toEqual([[], [], [], []]);
});

it('新出牌会取消尚未开口的过牌音，避免迟到的过牌误导玩家', () => {
  const { match } = checkpoint();
  const events: PublicGameEvent[] = [];
  advance(match, undefined, events);
  const view = viewFor(match), director = new AudioDirector(), pref = preferences({ voices: false });
  director.plan(view, events, 3, 0, pref, true);
  const pass: PublicGameEvent[] = [{type:'PLAYER_PASSED', seat:0}];
  expect(director.plan(view, pass, 4, 50, pref, true)).toEqual([]);
  director.plan(view, pass, 4, 640, pref, true);
  expect(director.tracks?.[3]?.[0]?.[0]).toMatch(/^pass/);
  expect(director.tracks?.[3]?.[0]?.[1]).toBeGreaterThan(0);
  director.plan(view, events, 5, 650, pref, true);
  expect(director.tracks?.[3]).toEqual([]);
});

it('结算只保留已在播放的短尾音，静音和换局都不保留', () => {
  const { match } = checkpoint();
  const events: PublicGameEvent[] = [];
  advance(match, undefined, events);
  const view = viewFor(match);
  while (!match.state.settlement && match.seq < 600) advance(match);
  const settled = viewFor(match);
  expect(settled.settlement).toBeTruthy();
  function finish(now: number, same = true, calls = true) {
    const director = new AudioDirector();
    director.plan(view, events, 3, 0, preferences(), true);
    director.plan(same ? settled : { ...settled, matchId: 'another' }, [], match.seq, now, preferences({ calls }), true);
    return director.tracks?.slice(1);
  }
  expect(finish(600)).toEqual([null, [], []]);
  for (const tracks of [finish(100), finish(300), finish(600, false), finish(600, true, false)])
    expect(tracks).toEqual([[], [], []]);
});

it('连续过牌抑制重复报过，新出牌后重置；五种特殊事件音效区分且静音/无动画生效', () => {
  const { match } = checkpoint();
  const events: PublicGameEvent[] = [];
  advance(match, undefined, events);
  const view = viewFor(match);
  const director = new AudioDirector();
  const pref = preferences({ voices: false });

  // 同一手牌连续过牌：前两声可报，间隔过短或第 3 声连续报过被抑制，新出牌后恢复
  director.plan(view, events, 3, 0, pref, true);
  const passEv = (seat: 0 | 1 | 2 | 3 | 4 | 5): PublicGameEvent[] => [{ type: 'PLAYER_PASSED', seat }];
  const p1 = director.plan(view, passEv(1), 4, 700, pref, true);
  expect(p1.some(p => p[0].startsWith('pass'))).toBe(true);
  // 紧邻 200ms 内的急促过牌不抢话
  const pTooSoon = director.plan(view, passEv(2), 5, 900, pref, true);
  expect(pTooSoon.some(p => p[0].startsWith('pass'))).toBe(false);
  // 拉开间隔后的第 2 声允许
  const p2 = director.plan(view, passEv(2), 6, 1700, pref, true);
  expect(p2.some(p => p[0].startsWith('pass'))).toBe(true);
  // 同一手牌第 3 声连续报过被抑制
  const p3 = director.plan(view, passEv(3), 7, 2600, pref, true);
  expect(p3.some(p => p[0].startsWith('pass'))).toBe(false);
  // 新出牌重置连过计数
  director.plan(view, events, 8, 3200, pref, true);
  const pAfterPlay = director.plan(view, passEv(1), 9, 4100, pref, true);
  expect(pAfterPlay.some(p => p[0].startsWith('pass'))).toBe(true);

  // 五种特殊事件各自产出清晰音效层次，且无动画时对齐 0 延迟、关音效时静音
  const cases: { name: string; ev: PublicGameEvent[]; clips: string[] }[] = [
    { name: '开点', ev: [{ type: 'CARDS_PLAYED', seat: 1, count: 2, isGouji: true, isBurn: false }, { type: 'POINT_OPENED', seat: 1, viaBurn: false }], clips: ['imprint', 'duel'] },
    { name: '烧牌', ev: [{ type: 'CARDS_PLAYED', seat: 1, count: 2, isGouji: true, isBurn: true }, { type: 'BURN_STARTED', burner: 1, target: 2 }], clips: ['burn', 'duel'] },
    { name: '反烧', ev: [{ type: 'CARDS_PLAYED', seat: 2, count: 2, isGouji: true, isBurn: true }, { type: 'BURN_STARTED', burner: 2, target: 1, counter: true }], clips: ['burn', 'parry'] },
    { name: '闷三', ev: [{ type: 'CARDS_PLAYED', seat: 1, count: 1, isGouji: false, isBurn: false }, { type: 'MEN_EXECUTED', bySeat: 1, victim: 2 }], clips: ['imprint', 'stack'] },
    { name: '头科', ev: [{ type: 'CARDS_PLAYED', seat: 1, count: 1, isGouji: false, isBurn: false }, { type: 'PLAYER_FINISHED_RANK', seat: 1, rank: 1 }], clips: ['finish', 'imprint'] },
  ];
  for (const c of cases) {
    const dMotion = new AudioDirector();
    const withMotion = dMotion.plan(view, c.ev, 10, 0, pref, true);
    for (const clip of c.clips) expect(withMotion.some(p => p[0] === clip)).toBe(true);
    const dStill = new AudioDirector();
    const noMotion = dStill.plan(view, c.ev, 10, 0, pref, false);
    const primary = noMotion.find(p => p[0] === c.clips[0])!;
    expect(primary[1]).toBe(0);
    const dMuted = new AudioDirector();
    const muted = dMuted.plan(view, c.ev, 10, 0, preferences({ voices: false, effects: false, calls: false, passes: false }), true);
    expect(muted).toEqual([]);
  }
});
