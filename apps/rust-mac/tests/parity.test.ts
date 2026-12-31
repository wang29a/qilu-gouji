import { describe, it, expect } from 'vitest';
import { applyAction, projectStateForSeat } from '@gouji/engine';
import { trickCardLabel } from '@gouji/table/tableLabels';
import { quickGouji } from '@gouji/table/quickFollow';
import { groupCards } from '@gouji/table/groups';
import { hintCards } from '@gouji/table/decision';
import { tableFixture } from '@gouji/table/tableFixture';
import { computeTableMetrics, handLayout, trickLayout } from '@gouji/table/tableLayout';
import { handPresentation } from '@gouji/table/handPresentation';
import { fixtureSave } from './fixture.js';
import { Table } from '../src/index.js';
import { actor, advance, deal, defaults, viewFor } from '../src/match.js';
import { AudioDirector, preferences } from '../src/audio.js';
import { Review } from '../src/review.js';

function client(raw = '', w = 1366, h = 768, dp = 1) {
  let time = 2000;
  const t = new Table();
  function send(type: string, x = 0, y = 0) {
    return t.event(type, w, h, x, y, raw, [0, 0, 0, 0], (time += 23), dp);
  }
  function tap(key: string) {
    const { targets, scale } = t.board;
    const b = targets.find((b) => b.key === key)!;
    expect(b, key).toBeDefined();
    const x = (b.x + b.w / 2) * scale,
      y = (b.y + b.h / 2) * scale;
    expect(t.board.hit(x, y)).toBe(key);
    send('down', x, y);
    return send('up', x, y);
  }
  send('load');
  if (raw) tap('resume');
  return { t, send, tap };
}

describe('焕新版与原生版共用同一副牌', () => {
  it.each([
    [1366, 768, 1],
    [390, 844, 1],
    [320, 568, 1],
    [844, 390, 1],
    [568, 320, 1],
    [2460, 1140, 3],
    [1200, 2403, 3],
  ])('同尺寸的六席、手牌、中心牌和触控 %s × %s @%s', (w, h, dp) => {
    for (const six of [false, true]) {
      const { t } = client(fixtureSave(six), w, h, dp);
      const { state } = tableFixture(six);
      const web = projectStateForSeat(state, 0);
      const metrics = computeTableMetrics(w / dp, h / dp, false);
      expect(t.board.metrics).toEqual(metrics);
      const cols = groupCards(web.myHand);
      const layout = handLayout(metrics, cols, web.myHand.length);
      const style = handPresentation(web, cols);
      expect(t.board.handBoxes.map((b) => b.id)).toEqual(
        layout.rows.flatMap((r) => r.flatMap((col) => col.cards.map((c) => c.id)))
      );
      for (const b of t.board.handBoxes) {
        expect(t.board.hit(b.visibleX * dp, b.visibleY * dp)).toEqual('card' + b.id);
        expect(b.width).toBe(layout.cardW);
        const col = cols.find((c) => c.rank === b.rank)!;
        expect(b.lift).toBe(style.forColumn(col).boost);
        expect(b.locked).toBe(style.forColumn(col).locked);
      }
      if (!six) {
        const last = web.currentTrick.lastPlay!;
        const opponent = web.currentTrick.history.find((entry) => entry.seat === 3)!;
        expect(
          t.board.ops.some(
            (op) => op[0] === 2 && op[5] === trickCardLabel(opponent.cards) && op[1] > metrics.seatPos[3].x
          )
        ).toBe(true);
        expect(t.board.targets.some((b) => b.key === 'clear' || b.key === 'undo')).toBe(false);
        const pile = trickLayout(metrics, last.cards.length);
        // On narrow screens the same name can also be on a seat at this height.
        const caption = t.board.ops.slice(t.board.trick!.start + last.cards.length).filter(
          op => op[0] === 2 && op[2] === pile.topY + pile.totalH + pile.plaqueGap + pile.pillH / 2
        );
        const owner = caption.find(op => op[5] === web.seats[last.seat].nickname)!;
        const pattern = caption.find(op => op[5] === '三张 J')!;
        expect(owner[1] + owner[3] / 2).toBeLessThan(pattern[1] - pattern[3] / 2);
        last.cards.forEach((_, i) => {
          const p = t.board.ops[t.board.trick!.start + i],
            to = pile.at(i);
          expect(p[1] + p[3] * 0.5).toBeCloseTo(to.tx);
          expect(p[2] + p[4] * 0.5).toBeCloseTo(to.ty);
        });
      }
      for (const a of t.board.targets.filter((x) => !x.key.startsWith('card'))) {
        expect(t.board.hit((a.x + a.w / 2) * dp, (a.y + a.h / 2) * dp)).toBe(a.key);
        expect(a.y + a.h).toBeLessThanOrEqual(h / dp + 0.01);
        expect(a.x).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('提示、选够级牌、撤回、清空、快捷键和引擎落牌一致', () => {
    const { t, tap, send } = client(fixtureSave());
    const { state } = tableFixture(false);
    const v = projectStateForSeat(state, 0);
    const first = quickGouji(v, groupCards(v.myHand))!.map((c) => c.id);
    tap('gouji');
    expect([...t.model.selected]).toEqual(first);
    tap('clear');
    expect(t.model.selected.size).toEqual(0);
    send('key:z');
    expect([...t.model.selected]).toEqual(first);
    tap('undo');
    expect(t.model.selected.size).toEqual(0);
    send('key:h');
    expect([...t.model.selected]).toEqual(hintCards(v, [])!.map((c) => c.id));
    send('key:escape');
    send('key:g');
    const prev = t.model.match!.seq;
    send('key:p');
    expect(t.model.match!.seq).toBe(prev);
    send('key:enter');
    const web = applyAction(state, 0, {
      type: 'PLAY_CARDS',
      cardIds: first,
      asBurn: v.allowedActions.includes('BURN_PLAY'),
    }).state;
    expect(JSON.stringify(t.model.match!.state)).toEqual(JSON.stringify(web));
    expect(t.model.undo).toHaveLength(0);
  });
  it('手势取消回到按下前的选择，完整滑选只占一次撤回，重播发牌不改牌局', () => {
    const { t, send, tap } = client(fixtureSave());
    const a = t.board.handBoxes[0],
      z = t.board.handBoxes[3];
    send('down', a.visibleX, a.visibleY);
    send('drag', z.visibleX, z.visibleY);
    send('cancel');
    expect(t.model.selected.size).toBe(0);
    expect(t.model.undo).toHaveLength(0);
    send('down', a.visibleX, a.visibleY);
    send('drag', z.visibleX, z.visibleY);
    send('up', z.visibleX, z.visibleY);
    expect(t.model.undo).toHaveLength(1);
    tap('undo');
    const before = JSON.stringify(t.model.match);
    expect(tap('redeal').save).toBeUndefined();
    expect(JSON.stringify(t.model.match)).toBe(before);
  });
  it('复盘每手的桌心、出牌人和余牌对应动作之后，重打仍取动作之前', () => {
    const m=deal(defaults,undefined,30);
    while (!m.state.settlement && m.seq<600) advance(m);
    const replay=new Review(m);
    let last: number[] = [];
    let by: number | null = null;
    let closed=0;
    for (const [index,action] of m.tape!.actions.entries()) {
      const {cursor,match}=replay.seek(index);
      const seat=actor(match.state)!;
      if(action.type==='PLAY_CARDS') {
        last=action.cardIds.slice().sort();
        by=seat;
      }
      if(match.state.phase!=='PLAYING') continue;
      const frame=cursor.frame!;
      const expected=applyAction(match.state,seat,action).state;
      if(!expected.currentTrickLastPlay && last.length) closed++;
      expect(frame.currentTrick.lastPlay?.cards.map(c=>c.id).sort()??[]).toEqual(last);
      expect(frame.currentTrick.lastPlay?.seat??null).toBe(by);
      expect(frame.myHand).toEqual(expected.seats[0].hand);
      if(seat===0 && action.type==='PLAY_CARDS') {
        expect(match.state.seats[0].hand.map(c=>c.id)).toEqual(expect.arrayContaining(action.cardIds));
        expect(frame.myHand.some(c=>action.cardIds.includes(c.id))).toBe(false);
      }
    }
    expect(closed).toBeGreaterThan(0);
  });
  it('牌谱覆盖进还贡、连续免过和走科，重打隔离，下一局仍按原比分进贡', () => {
    const m = deal(defaults, undefined, 1);
    while (!m.state.settlement && m.seq < 900) advance(m);
    const c = client(
      JSON.stringify({ version: 1, settings: defaults, match: m, muted: false, scene: 0, speed: 1 })
    );
    c.tap('review');
    const start = c.t.model.cursor!.index;
    expect(c.send('tick').after).toBe(0);
    c.tap('later');
    expect(c.t.model.cursor!.index).toBe(start + 1);
    c.tap('earlier');
    c.tap('myMove');
    c.tap('retry');
    expect(actor(c.t.model.match!.state)).toBe(0);
    expect(c.t.model.practice).toBe(true);
    c.tap('auto');
    for (let i = 0; i < 10; i++) expect(c.send('tick').save).toBeUndefined();
    c.tap('endReview');
    expect(JSON.stringify(c.t.model.match)).toBe(JSON.stringify(m));
    c.tap('next');
    const n = c.t.model.match!;
    expect(n.series).toEqual(m.series);
    while (!n.state.settlement && n.seq < 900) advance(n);
    const replay = new Review(n);
    const last = n.tape!.actions.length - 1;
    const before = replay.seek(last).match;
    expect(applyAction(before.state, actor(before.state)!, n.tape!.actions[last]).state.settlement).toEqual(
      n.state.settlement
    );
  });
  it('背景音乐、原声开关可单独存档，暂停、静音、后台和倍速观战不残留语音', () => {
    const c = client();
    c.tap('options');
    c.tap('audio');
    c.tap('audio-hat');
    c.tap('audio-table');
    const raw = c.tap('audio-voices').save;
    const { t, tap, send } = client();
    t.event('load', 1366, 768, 0, 0, raw);
    expect(t.model.audio).toMatchObject({ hat: true, table: true, voices: false });
    expect(tap('start').music).toBe('table');
    expect(tap('paused').stopAudio).toBe(true);
    tap('audio');
    tap('back');
    expect(t.model.sheet).toBe('paused');
    tap('back');
    expect(tap('sound').stopAudio).toBe(true);
    tap('sound');
    expect(send('suspend').stopAudio).toBe(true);
  });
  it('报牌、过牌、碰桌和语录的播放计划按事件合成，自己的牌只响落桌', () => {
    const director = new AudioDirector();
    // A winning round exercises the victory mix, including with named opponents.
    const m = deal(defaults, undefined, 3);
    const seen = new Set<string>();
    let now = 1000;
    while (!m.state.settlement && m.seq < 600) {
      const events: Parameters<AudioDirector['plan']>[1] = [];
      const by = actor(m.state);
      advance(m, undefined, events);
      const v = viewFor(m);
      const mix = director.plan(v, events, m.seq, (now += 2600), preferences(), true);
      for (const part of mix) {
        seen.add(part[0].replace(/\d+$/, ''));
        expect(part[1]).toBeGreaterThanOrEqual(0);
      }
      const play = events.find((e) => e.type === 'CARDS_PLAYED');
      if (play && by === 0) expect(mix.some((p) => p[0].startsWith('call'))).toBe(false);
      if (v.phase === 'PLAYING')
        expect(director.plan(v, events, m.seq, now, preferences(), true, false, true)).toEqual([]);
    }
    for (const key of ['call', 'pass', 'voice', 'single', 'group', 'win']) expect(seen.has(key), key).toBe(true);
  });
});
