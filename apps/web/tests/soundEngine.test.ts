import { afterEach, expect, it, vi } from 'vitest';
import calls from '../src/assets/audio/calls.json';
import passTimes from '../src/assets/audio/pass.json';
import voices from '../src/assets/audio/voices.json';
import { LANDING_CONTACT, landing } from '@gouji/table/motion';
import { SoundEngine } from '../src/audio/soundEngine.js';

afterEach(() => vi.unstubAllGlobals());

function setup(withSpeech = false, extra: ConstructorParameters<typeof SoundEngine>[0] = {}) {
  const start = vi.fn();
  const stop = vi.fn();
  const sources: { buffer?: string; loop?: boolean }[] = [];
  const node = () => ({ connect: (other: unknown) => other });
  const param = () => ({ setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  let now = 0;
  class Context {
    state = 'running';
    get currentTime() { return now; }
    createGain() { return { ...node(), gain: param() }; }
    createBiquadFilter() { return { ...node(), frequency: param(), Q: {} }; }
    createBufferSource() {
      const source = { ...node(), start, stop, loop: false };
      sources.push(source);
      return source;
    }
    async decodeAudioData(url: string) { return url; }
  }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { AudioContext: Context, matchMedia: () => ({ matches: false }) }));
  vi.stubGlobal('document', new EventTarget());
  const fetchAudio = vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => url }));
  vi.stubGlobal('fetch', fetchAudio);
  const engine = new SoundEngine({ ...extra, table: 'music', single: 'single', group: 'group', stack: "stack", ...(withSpeech ? { calls: "calls", voices: "voices", pass: "pass" } : {}) });
  engine.listen(false);
  window.dispatchEvent(new Event('pointerup'));
  return { engine, sources, stop, start, fetchAudio, advance: (time: number) => { now += time; } };
}

it('keeps the same music loop during duels and selects the drop by card count', async () => {
  const { engine, sources, fetchAudio, stop } = setup();
  expect(fetchAudio).not.toHaveBeenCalled();
  engine.setScene('play');
  await vi.waitFor(() => expect(sources).toHaveLength(1));
  engine.setScene('duel');
  engine.setScene('urgent');
  for (const count of [1, 2, 4, 5]) {
    engine.playEvents([{ type: 'CARDS_PLAYED', count, seat: 0, isGouji: false, isBurn: false }], false);
  }
  expect(sources[0]!.loop).toBe(true);
  expect(sources.map(node => node.buffer)).toEqual(['music', 'single', 'group', 'group', 'stack']);
  engine.setMuted(true);
  expect(stop).toHaveBeenCalledOnce();
  engine.setMuted(false);
  expect(sources.at(-1)!.buffer).toBe('music');
  engine.setScene('idle');
  expect(stop).toHaveBeenCalledTimes(2);
  expect(fetchAudio).toHaveBeenCalledTimes(4);
});

it('uses another card sound if one fails, respects mute and works without music', async () => {
  const { engine, sources, fetchAudio } = setup();
  fetchAudio.mockRejectedValueOnce(new Error('single unavailable'));
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const play = () => engine.playEvents([{ type: 'CARDS_PLAYED', count: 1, seat: 0, isGouji: false, isBurn: false }], false);
  play();
  engine.setMuted(true);
  play();
  expect(fetchAudio).not.toHaveBeenCalledWith('music');
  expect(sources.map(node => node.buffer)).toEqual(['group']);
});

it('does not start a late download after leaving or opting out of music', async () => {
  const { engine, start } = setup();
  engine.setScene('play');
  engine.setScene('idle');
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.setScene('duel', true);
  expect(start).not.toHaveBeenCalled();
  engine.setScene('duel', false);
  expect(start).toHaveBeenCalledOnce();
});

const turn = {
  phase: 'PLAYING', matchId: 'game', viewerSeat: 0, turnSubState: { kind: 'LEAD', actor: 1 },
  seats: [{ isBot: false }, { isBot: true, nickname: '李清照' }],
  currentTrick: { history: [], lastPlay: { seat: 1, cards: [{ rank: 'A' }, { rank: 'A' }] } },
} as import('@gouji/shared').PlayerTableView;
const play = { type: 'CARDS_PLAYED', count: 2, seat: 1, isGouji: true, isBurn: false } as const;
const duel = { type: 'GOUJI_TRIGGERED', attacker: 1, defender: 4 } as const;

it('reports only other players’ new plays, then a line, and cancels stale speech on pause', async () => {
  const { engine, start, sources, stop } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.speakTurn(turn, 2, [{ type: 'OPPONENT_YIELDED', seat: 1 }], false);
  engine.speakTurn({ ...turn, viewerSeat: 1 }, 3, [play], false);
  engine.speakTurn(turn, 4, [{ ...play, count: 3 }], false);
  expect(start).not.toHaveBeenCalled();
  engine.speakTurn(turn, 5, [play, duel], false);
  expect(sources.map(s => s.buffer)).toEqual(['calls', 'voices']);
  const [ace, line] = start.mock.calls;
  expect(line[0]).toBeGreaterThan(ace[0] + ace[2]);
  engine.speakTurn(turn, 6, [play, duel], false);
  expect(stop).toHaveBeenCalledTimes(2);
  expect(start).toHaveBeenCalledTimes(3);
  expect(start.mock.calls[2][1]).not.toBe(ace[1]);
  engine.setScene('idle');
  expect(stop).toHaveBeenCalledTimes(3);
  engine.speakTurn(turn, 7, [play], false);
  expect(start).toHaveBeenCalledTimes(3);
});

it('switches narration and reactions independently, with no delayed replay on unmute', async () => {
  const { engine, fetchAudio, sources, stop } = setup(true);
  engine.setSpeech({ calls: false, voices: true, ace: '帽' });
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(fetchAudio).not.toHaveBeenCalledWith('calls');
  engine.speakTurn(turn, 2, [play, duel], false);
  engine.setSpeech({ calls: true, voices: false, ace: '帽' });
  expect(stop).toHaveBeenCalledOnce();
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.speakTurn(turn, 3, [play, duel], false);
  engine.setMuted(true);
  engine.speakTurn(turn, 4, [play, duel], false);
  engine.setMuted(false);
  expect(stop).toHaveBeenCalledTimes(2);
  expect(sources.map(s => s.buffer)).toEqual(['voices', 'calls']);
});

it('lets a reaction finish during the card flight if it ends before the next report', async () => {
  const { engine, start, stop, advance } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.speakTurn(turn, 5, [play, duel], false);
  const [, line] = start.mock.calls;
  const end = line[0] + line[2];
  advance(end - 0.15);
  engine.speakTurn(turn, 6, [play], false);
  expect(stop).not.toHaveBeenCalled();
  expect(start.mock.calls[2][0]).toBeGreaterThan(end);
});

it('voices every pass by the actual passer, even on trick reset, independently of reaction cooldowns', async () => {
  const { engine, start, sources, advance } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const pass = { type: 'PLAYER_PASSED', seat: 1 } as const;
  const cleared = { ...turn, currentTrick: { ...turn.currentTrick, lastPlay: null } };
  for (const seq of [10, 11, 12]) {
    engine.playEvents([pass], false);
    engine.speakTurn(cleared, seq, [pass], false);
    advance(1.3);
  }
  expect(sources.map(s => s.buffer)).toEqual(['pass', 'pass', 'pass']);
  expect(start.mock.calls[0]).toEqual([0.04, ...passTimes['1'][0]]);
  expect(start.mock.calls[1].slice(1)).toEqual(passTimes['1'][1 % passTimes['1'].length]);
  engine.speakTurn(turn, 13, [{ type: 'PLAYER_PASSED', seat: 0 }], false);
  expect(start.mock.calls[3].slice(1)).toEqual(passTimes.narrator[0]);
});

it('keeps passes separate from yielding and follows speech, pause and mute settings', async () => {
  const { engine, start, stop } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const pass = { type: 'PLAYER_PASSED', seat: 1 } as const;
  engine.setSpeech({ calls: true, voices: false, ace: '尖' });
  engine.speakTurn(turn, 1, [pass], false);
  expect(start.mock.calls[0].slice(1)).toEqual(passTimes.narrator[0]);
  engine.setSpeech({ calls: false, voices: false, ace: '尖' });
  expect(stop).toHaveBeenCalledOnce();
  engine.speakTurn(turn, 2, [pass], false);
  engine.setSpeech({ calls: false, voices: true, ace: '尖' });
  engine.speakTurn(turn, 3, [{ type: 'OPPONENT_YIELDED', seat: 1 }], false);
  engine.speakTurn(turn, 4, [{ ...pass, seat: 0 }], false);
  engine.speakTurn({ ...turn, soloPause: { paused: true } } as typeof turn, 5, [pass], false);
  engine.setMuted(true);
  engine.speakTurn(turn, 6, [pass], false);
  expect(start).toHaveBeenCalledOnce();
});

it('牌还在空中时过牌不抢报读，后面一手只撤掉等候的过牌', async () => {
  const { engine, start, stop, sources, advance } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const pass = { type: 'PLAYER_PASSED', seat: 1 } as const;
  engine.speakTurn(turn, 4, [play], false);
  const [at, , duration] = start.mock.calls[0];
  engine.speakTurn(turn, 5, [pass], false);
  expect(stop).not.toHaveBeenCalled();
  expect(start).toHaveBeenCalledOnce();
  advance(at + duration - 0.35);
  engine.speakTurn(turn, 6, [pass], false);
  expect(start.mock.calls[1][0]).toBeGreaterThan(at + duration);
  expect(stop).not.toHaveBeenCalled();
  engine.speakTurn(turn, 7, [play], false);
  expect(start.mock.calls[2][0]).toBeGreaterThan(at + duration);
  expect(sources.map(s => s.buffer)).toEqual(['calls', 'pass', 'calls']);
  expect(stop).toHaveBeenCalledOnce();
  expect(stop.mock.contexts[0]).toBe(sources[1]);
});

it('过牌可以替换闲聊，进来的新牌再替换过牌', async () => {
  const { engine, start, stop, sources } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.speakTurn(turn, 4, [duel], false);
  engine.speakTurn(turn, 5, [{ type: 'PLAYER_PASSED', seat: 1 }], false);
  expect(stop).toHaveBeenCalledOnce();
  engine.speakTurn(turn, 6, [play], false);
  expect(start).toHaveBeenCalledTimes(3);
  expect(stop).toHaveBeenCalledTimes(2);
  expect(sources.map(s => s.buffer)).toEqual(['voices', 'pass', 'calls']);
});

it('连续过牌不会截断贴二挂王，新的出牌可以在短语边界接替旧长句', async () => {
  const { engine, start, stop, sources, advance } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const cards = ['6', '6', '2', 'BJ'].map(rank => ({ rank }));
  const view = { ...turn, currentTrick: { history: [], lastPlay: { seat: 1, cards } } } as typeof turn;
  const pass = { type: 'PLAYER_PASSED', seat: 1 } as const;
  engine.speakTurn(view, 4, [{ ...play, count: 4 }], false);
  advance(0.1);
  engine.speakTurn(turn, 5, [pass], false);
  advance(0.35);
  engine.speakTurn(turn, 6, [pass], false);
  expect(stop).not.toHaveBeenCalled();
  expect(sources.map(s => s.buffer)).toEqual(['calls', 'calls']);
  const [base, tail] = start.mock.calls;
  expect(base[2]).toBeCloseTo(calls['pair 6'][1] - 0.01);
  expect(tail.slice(1)).toEqual(calls['attach 2 hang BJ']);
  expect(tail[0]).toBeCloseTo(base[0] + base[2]);
  engine.speakTurn(turn, 7, [play], false);
  expect(stop).toHaveBeenCalledOnce();
  expect(stop.mock.contexts[0]).toBe(sources[1]);
  expect(start.mock.calls[2][0]).toBeCloseTo(tail[0] + 0.035);
});

it('接风优先于结墩的过牌和普通台词，随后的过牌也不会抢掉接风', async () => {
  const { engine, sources, start, advance, stop } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const pass = { type: 'PLAYER_PASSED', seat: 1 } as const;
  engine.speakTurn(turn, 4, [duel], false);
  advance(0.35);
  engine.speakTurn(turn, 5, [pass, { type: 'JIE_FENG', seat: 1 }], false);
  expect(stop).toHaveBeenCalledOnce();
  expect(start.mock.calls[1].slice(1)).toEqual(voices['1-wind']);
  advance(0.1);
  engine.speakTurn(turn, 6, [pass], false);
  expect(stop).toHaveBeenCalledOnce();
  expect(sources.map(s => s.buffer)).toEqual(['voices', 'voices']);
});

it('可单独关闭过牌、桌面音效，重新开启后也不补播，或单独保留过牌', async () => {
  const { engine, sources, fetchAudio, start, stop } = setup(true, { burn: 'burn' });
  const options = { calls: true, voices: false, passes: false, effects: false, ace: '尖' } as const;
  const pass = { type: 'PLAYER_PASSED', seat: 1 } as const;
  engine.setSpeech(options);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(fetchAudio.mock.calls.map(([url]) => url)).toEqual(['calls']);
  engine.playEvents([play, { type: 'BURN_STARTED', burner: 1, target: 0 }], false, turn);
  engine.speakTurn(turn, 2, [pass], false);
  engine.speakTurn(turn, 3, [play], false);
  expect(sources.map(s => s.buffer)).toEqual(['calls']);
  engine.setSpeech({ ...options, calls: false, passes: true, effects: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(stop).toHaveBeenCalledOnce();
  expect(start).toHaveBeenCalledOnce();
  engine.speakTurn(turn, 4, [pass], false);
  expect(start.mock.calls[1].slice(1)).toEqual(passTimes.narrator[0]);
  engine.setSpeech(options);
  expect(stop).toHaveBeenCalledTimes(2);
});

it('焕新版双王重落，与第一张落桌对齐，简洁和减少动效时立即播放', async () => {
  const { engine, start, sources } = setup(true);
  const dataset = { edition: 'renew', simple: 'false' };
  Object.assign(document, { documentElement: { dataset } });
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const cards = [{ rank: 'BJ' }, { rank: 'SJ' }] as typeof turn.myHand;
  const view = { ...turn, currentTrick: { history: [], lastPlay: { seat: 1, cards } } } as typeof turn;
  engine.playEvents([play], false, view);
  expect(sources[0].buffer).toBe('stack');
  expect(start.mock.calls[0][0] + 0.07).toBeCloseTo(landing(cards, false).duration * LANDING_CONTACT);
  dataset.simple = 'true';
  engine.playEvents([play], false, turn);
  expect(start.mock.calls[1]).toEqual([0]);
  dataset.simple = 'false';
  Object.assign(window, { matchMedia: () => ({ matches: true }) });
  engine.playEvents([play], false, turn);
  expect(start.mock.calls[2]).toEqual([0]);
  engine.speakTurn(turn, 2, [play], false);
  expect(start.mock.calls[3][0]).toBeCloseTo(0.05);
});

it('loads only the selected track and ignores a stale decode after switching', async () => {
  const { engine, sources, fetchAudio, stop } = setup(false, { lake: 'lake' });
  engine.setScene('play');
  await vi.waitFor(() => expect(sources.map(s => s.buffer)).toEqual(['lake']));
  expect(fetchAudio).not.toHaveBeenCalledWith('music');
  engine.setMusicTrack('table');
  engine.setMusicTrack('lake');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(sources).toHaveLength(1);
  engine.setMusicTrack('table');
  expect(sources.map(s => s.buffer)).toEqual(['lake', 'music']);
  expect(stop).toHaveBeenCalledOnce();
  engine.setScene('play', true);
  engine.setMusicTrack('lake');
  expect(sources).toHaveLength(2);
  engine.setScene('play');
  expect(sources.at(-1)?.buffer).toBe('lake');
  expect(fetchAudio.mock.calls.filter(([url]) => url === 'lake')).toHaveLength(1);
});

it('preloads the deal and plays only the highest priority accent even with music off', async () => {
  const { engine, sources, fetchAudio } = setup(false, { deal: 'deal', burn: 'burn', duel: 'duel', win: 'win' });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(fetchAudio.mock.calls).toEqual([['deal']]);
  engine.playDeal();
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const burn = { type: 'BURN_STARTED', burner: 1, target: 4 } as const;
  engine.playEvents([duel], true);
  engine.playEvents([duel, burn], false);
  engine.playEvents([burn, { type: 'ROUND_ENDED', winningTeam: 0 }], false);
  engine.setMuted(true);
  engine.playDeal();
  engine.playEvents([duel], false);
  expect(sources.map(s => s.buffer)).toEqual(['deal', 'duel', 'burn', 'win']);
});

it('连报主牌、贴二和挂王时不另加空拍，随后过牌等最后一个词说完', async () => {
  const { engine, start, sources, advance, stop } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const cards = ['K', 'K', '2', 'BJ', 'BJ'].map(rank => ({ rank }));
  const withJoker = { ...turn, currentTrick: { history: [], lastPlay: { seat: 1, cards } } } as typeof turn;
  engine.speakTurn(withJoker, 4, [{ ...play, count: cards.length }], false);
  expect(sources.map(s => s.buffer)).toEqual(['calls', 'calls', 'calls']);
  const [base, two, joker] = start.mock.calls;
  expect(two[0]).toBeCloseTo(base[0] + base[2], 5);
  expect(joker[0]).toBeCloseTo(two[0] + two[2], 5);
  const end = joker[0] + joker[2];
  advance(end - 0.45);
  engine.speakTurn(turn, 5, [{ type: 'PLAYER_PASSED', seat: 1 }], false);
  expect(stop).not.toHaveBeenCalled();
  expect(start.mock.calls[3][0]).toBeCloseTo(end + 0.035, 5);
});

it('过牌可撤掉排队的闲聊，保留还没说完的牌点', async () => {
  const { engine, start, advance, stop } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.speakTurn(turn, 5, [play, duel], false);
  const [base, remark] = start.mock.calls;
  const end = base[0] + base[2];
  advance(end - 0.3);
  engine.speakTurn(turn, 6, [{ type:'PLAYER_PASSED', seat:1 }], false);
  expect(stop).toHaveBeenCalledOnce();
  expect(start.mock.calls[2][0]).toBeGreaterThan(end);
  expect(start.mock.calls[2][0]).toBeLessThan(remark[0]);
});

it('紧跟出牌时等上一手的牌点收尾，取消尚未开口的台词', async () => {
  const { engine, start, advance, stop } = setup(true);
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  engine.speakTurn(turn, 5, [play, duel], false);
  const [base] = start.mock.calls;
  const end = base[0] + base[2];
  advance(end - 0.38);
  engine.speakTurn(turn, 6, [play], false);
  expect(stop).toHaveBeenCalledOnce();
  expect(start.mock.calls[2][0]).toBeCloseTo(end + 0.035, 5);
});

it('warmUp 在大厅提前下载并解码对局音频，进牌桌后零额外网络请求', async () => {
  const { engine, sources, fetchAudio } = setup(true, { deal: 'deal', duel: 'duel', burn: 'burn', win: 'win' });
  await engine.warmUp(false);
  const preloadedCount = fetchAudio.mock.calls.length;
  expect(preloadedCount).toBe(11);
  engine.setScene('play', false);
  engine.playDeal();
  engine.playEvents([play, duel], false);
  engine.speakTurn(turn, 5, [play, duel], false);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(fetchAudio).toHaveBeenCalledTimes(preloadedCount);
  expect(sources.map(s => s.buffer)).toEqual(['music', 'deal', 'group', 'duel', 'calls', 'voices']);
});

it('warmUp 在解锁 AudioContext 前先缓存原始字节，解锁后直接解码不重复请求', async () => {
  const decode = vi.fn(async (buf: string) => buf);
  class Context {
    state = 'running';
    currentTime = 0;
    createGain() { return { connect: (o: unknown) => o, gain: { value: 1, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() } }; }
    createBiquadFilter() { return { connect: (o: unknown) => o, frequency: { setTargetAtTime: vi.fn() }, Q: {} }; }
    createBufferSource() { return { connect: (o: unknown) => o, start: vi.fn(), stop: vi.fn(), loop: false }; }
    decodeAudioData = decode;
  }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { AudioContext: Context, matchMedia: () => ({ matches: false }) }));
  vi.stubGlobal('document', new EventTarget());
  const fetchAudio = vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => url }));
  vi.stubGlobal('fetch', fetchAudio);
  const engine = new SoundEngine({ table: 'music', single: 'single', group: 'group', stack: 'stack', deal: 'deal' });
  engine.listen(false);
  await engine.warmUp(false);
  expect(fetchAudio).toHaveBeenCalledTimes(5);
  expect(decode).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('pointerup'));
  await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(5));
  expect(fetchAudio).toHaveBeenCalledTimes(5);
});

it('开点、走科和抓闷在落桌时只加一个重音，输局不播胜利音', async () => {
  const { engine, start, sources } = setup(false, { imprint: 'imprint', finish: 'finish', win: 'win', duel: 'duel' });
  Object.assign(document, { documentElement: { dataset: { edition: 'renew' } } });
  engine.setScene('play', true);
  await new Promise(resolve => setTimeout(resolve, 0));
  const point = { type: 'POINT_OPENED', seat: 1, viaBurn: false } as const;
  const rank = { type: 'PLAYER_FINISHED_RANK', rank: 1, seat: 1 } as const;
  engine.playEvents([play, point, duel], false, turn);
  engine.playEvents([play, rank], false, turn);
  engine.playEvents([play, { type: 'MEN_EXECUTED', victim: 0, bySeat: 1 }, rank], false, turn);
  engine.playEvents([{ type: 'ROUND_ENDED', winningTeam: 1 }], false, turn);
  expect(sources.map(s => s.buffer)).toEqual(['group','imprint','group','finish','group','imprint','stack']);
  expect(start.mock.calls[1][0]).toBeCloseTo(landing(turn.currentTrick.lastPlay!.cards, false).duration * LANDING_CONTACT);
  expect(start.mock.calls[3][0]).toBeCloseTo(start.mock.calls[1][0]);
});
