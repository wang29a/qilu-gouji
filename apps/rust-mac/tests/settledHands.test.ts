import { expect, it } from 'vitest';
import { journeyStop, newArena, sortCardsDesc } from '@gouji/shared';
import { Table } from '../src/index.js';
import { Lan } from '../src/lan.js';
import { advance, deal, defaults, type Match } from '../src/match.js';
import { buildSettledHands, extractStartingHands } from '../src/settledHands.js';
import { screen } from './screen.js';

function playToSettlement(match: Match, limit = 800) {
  while (!match.state.settlement && match.seq < limit) advance(match);
  expect(match.state.settlement).toBeTruthy();
  return match;
}

function saveFor(match: Match, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    version: 1,
    match,
    settings: match.settings,
    scene: 0,
    muted: true,
    motion: false,
    speed: 1,
    ...extra,
  });
}

it('进还贡后起手牌准确还原到首手正式出牌前，剩余手牌反映终局与已出完/末科', () => {
  const round1 = playToSettlement(deal(defaults, undefined, 1));
  expect(round1.state.settlement!.nextTributes.length).toBeGreaterThan(0);

  const round2 = deal(round1.settings, round1, 2);
  expect(round2.state.phase).toBe('TRIBUTING');
  const preTributeHands = round2.state.seats.map((s) => sortCardsDesc(s.hand).map((c) => c.id));

  let postTributeHands: number[][] | undefined;
  while (!round2.state.settlement && round2.seq < 900) {
    if (!postTributeHands && round2.state.phase === 'PLAYING') {
      postTributeHands = round2.state.seats.map((s) => sortCardsDesc(s.hand).map((c) => c.id));
    }
    advance(round2);
  }
  expect(round2.state.settlement).toBeTruthy();
  expect(postTributeHands).toBeDefined();

  // Post-tribute starting hands must differ from pre-tribute deal
  expect(postTributeHands).not.toEqual(preTributeHands);

  const extracted = extractStartingHands(round2);
  expect(extracted).toBeDefined();
  expect(extracted!.map((h) => h.map((c) => c.id))).toEqual(postTributeHands);

  const data = buildSettledHands(round2);
  expect(data.hasStarting).toBe(true);
  expect(data.seats).toHaveLength(6);

  // Check remaining hands match real settlement seats (finished = empty, last/mened = real cards)
  for (const s of data.seats) {
    const expectedRem = sortCardsDesc(round2.state.seats[s.seat].hand).map((c) => c.id);
    expect(s.remainingCards.map((c) => c.id)).toEqual(expectedRem);
  }
  expect(data.seats.some((s) => s.remainingCards.length === 0)).toBe(true);
  expect(data.seats.some((s) => s.remainingCards.length > 0)).toBe(true);
});

it('旧档无完整牌谱时正常结算且不伪造起手牌，可查看真实剩余手牌', () => {
  const settled = playToSettlement(deal(defaults, undefined, 7));
  const legacy: Match = structuredClone(settled);
  delete legacy.tape;

  const { table, tap, send } = screen(saveFor(legacy));
  tap('resume');
  expect(table.board.targets.some((t) => t.key === 'hands')).toBe(true);

  const opened = tap('hands');
  expect(opened.save).toBeUndefined();
  expect(table.model.sheet).toBe('hands');
  expect(table.model.handsData?.hasStarting).toBe(false);
  expect(table.model.handsView?.tab).toBe('remaining');

  // Cannot switch to starting tab when tape is missing
  send('key:menu-handsTab-starting');
  expect(table.model.handsView?.tab).toBe('remaining');
  expect(table.board.ops.some((o) => o[0] === 2 && o[5] === '已出完')).toBe(true);

  // Esc returns cleanly to report without writing save
  const back = send('key:escape');
  expect(back.save).toBeUndefined();
  expect(table.model.sheet).toBe('');
});

it('结算页操作：默认起手、切换剩余、点击单家放大、Esc/返回、不写盘，下一局与逐手复盘正常', () => {
  const settled = playToSettlement(deal({ ...defaults, decks: 6 }, undefined, 11));
  const beforeMatch = structuredClone(settled);
  const { table, tap, send } = screen(saveFor(settled));
  tap('resume');

  const beforeCareer = structuredClone(table.model.career);
  const beforeSeries = structuredClone(table.model.match!.series);

  expect(table.board.targets.some((t) => t.key === 'hands')).toBe(true);
  const openRes = tap('hands');
  expect(openRes.save).toBeUndefined();
  expect(table.model.sheet).toBe('hands');
  expect(table.model.handsView).toEqual({ tab: 'starting' });
  expect(table.board.ops.some((o) => o[0] === 1 && o[5].startsWith('card'))).toBe(true);

  // Click an empty-remaining seat to zoom in, then toggle to remaining so empty zoom is always verified
  const emptySeat = table.model.handsData!.seats.find((s) => s.remainingCards.length === 0)!;
  expect(emptySeat).toBeDefined();
  const zoomRes = tap('handsSeat-' + emptySeat.seat);
  expect(zoomRes.save).toBeUndefined();
  expect(table.model.handsView).toEqual({ tab: 'starting', focus: emptySeat.seat });
  expect(table.board.targets.some((t) => t.key === 'back')).toBe(true);
  expect(table.board.ops.some((o) => o[0] === 2 && o[5] === '六家手牌')).toBe(true);
  expect(table.board.ops.some((o) => o[0] === 2 && o[5] === '返回六家')).toBe(true);

  // Toggle to remaining while zoomed: 已出完 appears only once
  const remRes = tap('handsTab-remaining');
  expect(remRes.save).toBeUndefined();
  expect(table.model.handsView).toEqual({ tab: 'remaining', focus: emptySeat.seat });
  expect(table.board.ops.filter((o) => o[0] === 2 && o[5] === '已出完')).toHaveLength(1);

  // Clicking shared 'back' button in zoom returns to 6-row overview (stays on hands sheet)
  const unzoom = tap('back');
  expect(unzoom.save).toBeUndefined();
  expect(table.model.sheet).toBe('hands');
  expect(table.model.handsView?.focus).toBeUndefined();
  const emptyCount = table.model.handsData!.seats.filter((s) => s.remainingCards.length === 0).length;
  expect(table.board.ops.filter((o) => o[0] === 2 && o[5] === '已出完')).toHaveLength(emptyCount);

  // Zoom again and verify Esc also returns to 6-row overview
  const nonEmptySeat = table.model.handsData!.seats.find((s) => s.remainingCards.length > 0)!;
  tap('handsSeat-' + nonEmptySeat.seat);
  expect(table.model.handsView?.focus).toBe(nonEmptySeat.seat);
  const escUnzoom = send('key:escape');
  expect(escUnzoom.save).toBeUndefined();
  expect(table.model.sheet).toBe('hands');
  expect(table.model.handsView?.focus).toBeUndefined();

  // Esc from overview returns to settlement report
  const closeRes = send('key:escape');
  expect(closeRes.save).toBeUndefined();
  expect(table.model.sheet).toBe('');
  expect(table.model.handsData).toBeUndefined();
  expect(table.model.career).toEqual(beforeCareer);
  expect(table.model.match!.series).toEqual(beforeSeries);
  expect(table.model.match!.state.matchId).toBe(beforeMatch.state.matchId);

  // Replay (逐手复盘) still works normally
  tap('review');
  expect(table.model.cursor).toBeDefined();
  send('key:escape');
  expect(table.model.cursor).toBeUndefined();
  expect(table.model.sheet).toBe('');

  // Next round (下一局) clears hands state and deals round 2
  const nextRes = tap('next');
  expect(nextRes.save).toBeDefined();
  expect(table.model.match!.state.roundNumber).toBe(2);
  expect(table.model.handsData).toBeUndefined();
  expect(table.model.handsView).toBeUndefined();
  expect(table.board.targets.some((t) => t.key === 'hands')).toBe(false);
});

it('江湖与守擂实际结算页均可打开六家手牌且不影响进度', () => {
  // 江湖 (Journey)
  const stop = journeyStop(0, 0);
  const journey = playToSettlement(
    deal({ ...defaults, preset: stop.preset, decks: stop.rules.deckCount, level: stop.level, series: stop.series }, undefined, 3, 0)
  );
  const jScreen = screen(
    JSON.stringify({
      version: 1,
      journeyMatch: journey,
      cleared: 0,
      settings: defaults,
      scene: 0,
      muted: true,
      motion: false,
      speed: 1,
    })
  );
  jScreen.tap('journey');
  jScreen.tap('enterStage');
  expect(jScreen.table.model.match?.stage).toBe(0);
  expect(jScreen.table.board.targets.some((t) => t.key === 'hands')).toBe(true);
  const jOpen = jScreen.tap('hands');
  expect(jOpen.save).toBeUndefined();
  expect(jScreen.table.model.sheet).toBe('hands');
  jScreen.tap('back');
  expect(jScreen.table.model.sheet).toBe('');

  // 守擂 (Arena)
  const arenaRun = newArena('endless', '2026-12-30', 0);
  const arenaMatch = playToSettlement(deal(defaults, undefined, 5, undefined, arenaRun));
  const aScreen = screen(
    JSON.stringify({
      version: 1,
      arenas: { endless: arenaMatch },
      arenaRecords: {},
      settings: defaults,
      scene: 1,
      muted: true,
      motion: false,
      speed: 1,
    })
  );
  aScreen.tap('arena');
  aScreen.tap('enterArena');
  expect(aScreen.table.model.match?.arena).toBeDefined();
  expect(aScreen.table.board.targets.some((t) => t.key === 'hands')).toBe(true);
  const aOpen = aScreen.tap('hands');
  expect(aOpen.save).toBeUndefined();
  expect(aScreen.table.model.sheet).toBe('hands');
  aScreen.send('key:escape');
  expect(aScreen.table.model.sheet).toBe('');
});

it('防偷看：局中、回放、重打、挑战、联机及键盘绕过均不可打开六家手牌', () => {
  // 1. Mid-game (局中)
  const mid = deal(defaults, undefined, 1);
  for (let i = 0; i < 12; i++) advance(mid);
  const midS = screen(saveFor(mid));
  midS.tap('resume');
  expect(midS.table.board.targets.some((t) => t.key === 'hands')).toBe(false);
  midS.send('key:menu-hands');
  expect(midS.table.model.sheet).toBe('');
  expect(midS.table.model.handsData).toBeUndefined();

  // 2. Replay (回放中) & 3. Practice/Rematch (重打中)
  const settled = playToSettlement(deal(defaults, undefined, 1));
  const s = screen(saveFor(settled));
  s.tap('resume');
  s.tap('review');
  expect(s.table.model.cursor).toBeDefined();
  expect(s.table.board.targets.some((t) => t.key === 'hands')).toBe(false);
  s.send('key:menu-hands');
  expect(s.table.model.sheet).toBe('');
  expect(s.table.model.handsData).toBeUndefined();

  // Jump to our decision and retry (重打中)
  s.tap('myMove');
  s.tap('retry');
  expect(s.table.model.practice).toBe(true);
  expect(s.table.board.targets.some((t) => t.key === 'hands')).toBe(false);
  s.send('key:menu-hands');
  expect(s.table.model.sheet).toBe('');

  // Finish practice match -> rematch report still must NOT allow hands
  s.tap('auto');
  s.tap('finish');
  for (let i = 0; i < 400 && !s.table.model.rematch; i++) s.send('tick');
  expect(s.table.model.rematch).toBeDefined();
  expect(s.table.board.targets.some((t) => t.key === 'hands')).toBe(false);
  s.send('key:menu-hands');
  expect(s.table.model.sheet).toBe('');

  // 4. Challenge (残局挑战)
  const ch = screen(saveFor(settled));
  ch.tap('challenges');
  ch.tap('playPuzzle');
  expect(ch.table.model.challenge).toBeDefined();
  expect(ch.table.board.targets.some((t) => t.key === 'hands')).toBe(false);
  ch.send('key:menu-hands');
  expect(ch.table.model.sheet).toBe('');

  // 5. LAN / Online (联机结算)
  const host = new Lan(defaults);
  host.button('lanHost');
  const table = new Table();
  table.event('load', 1100, 650, 0, 0, saveFor(settled), [0, 0, 0, 0], 0, 1, false);
  table.model.lan = host;
  table.model.playing = true;
  table.event('frame', 1100, 650, 0, 0, '', [0, 0, 0, 0], 100, 1, false);
  table.event('key:menu-hands', 1100, 650, 0, 0, '', [0, 0, 0, 0], 200, 1, false);
  expect(table.model.sheet).not.toBe('hands');
  expect(table.model.handsData).toBeUndefined();
});

it('不向存档序列化 handsView/handsData 等临时状态', () => {
  const settled = playToSettlement(deal(defaults, undefined, 9));
  const { table, tap } = screen(saveFor(settled));
  tap('resume');
  tap('hands');
  expect(table.model.sheet).toBe('hands');
  tap('back');
  // Trigger a real save via next round and confirm no handsData/handsView keys
  const nextSave = tap('next').save!;
  expect(nextSave).toBeDefined();
  const parsed = JSON.parse(nextSave);
  expect(parsed.handsData).toBeUndefined();
  expect(parsed.handsView).toBeUndefined();
});

it('extractStartingHands 对未结算与破损牌谱安全返回 undefined 不抛错', () => {
  const unsettled = deal(defaults, undefined, 4);
  expect(extractStartingHands(unsettled)).toBeUndefined();

  const settled = playToSettlement(deal(defaults, undefined, 4));
  const missingSeats = structuredClone(settled);
  (missingSeats.tape!.start as unknown as Record<string, unknown>).seats = undefined;
  expect(() => extractStartingHands(missingSeats)).not.toThrow();
  expect(extractStartingHands(missingSeats)).toBeUndefined();

  const shortSeats = structuredClone(settled);
  (shortSeats.tape!.start as unknown as { seats: unknown[] }).seats = shortSeats.tape!.start.seats.slice(0, 3);
  expect(extractStartingHands(shortSeats)).toBeUndefined();

  const brokenHand = structuredClone(settled);
  (brokenHand.tape!.start.seats[0] as unknown as Record<string, unknown>).hand = null;
  expect(() => extractStartingHands(brokenHand)).not.toThrow();
  expect(extractStartingHands(brokenHand)).toBeUndefined();
});
