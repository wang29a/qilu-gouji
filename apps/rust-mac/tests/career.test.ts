import { revealMs } from '@gouji/table/tableFeel';
import { expect, it } from 'vitest';
import { chooseBotAction, isPublicForcedPass } from '@gouji/engine';
import { ACHIEVEMENTS, ACHIEVEMENT_GROUPS, personalRecord, type ReplayStep } from '@gouji/shared';
import { ACHIEVEMENT_SEAL_GLYPHS } from '@gouji/table/career';
import { readCareer, recordRound, tier } from '../src/career.js';
import { actor, advance, deal, defaults, viewFor } from '../src/match.js';
import { AudioDirector, preferences } from '../src/audio.js';
import { screen } from './screen.js';

it('本机战报与网页版牌谱使用相同的成就条件，手动和托管有别', () => {
  const settings = { ...defaults, level: 'master' as const };
  const career = readCareer();
  // The second deal lets seat zero finish first on the winning team.
  for (const seed of [1,24]) {
    const match = deal(settings, undefined, seed);
    const start = match.tape!.start;
    const steps: ReplayStep[] = [];
    while (!match.state.settlement && match.seq < 600) {
      const before = match.state;
      const seat = actor(before)!;
      const action = seat === 0 && !isPublicForcedPass(before) ? chooseBotAction(before, 0, 'master') : undefined;
      const events: ReplayStep['events'] = [];
      const index = match.tape!.actions.length;
      advance(match, action, events);
      const move = match.tape!.actions[index];
      if (move.type === 'SUBMIT_TRIBUTE' || move.type === 'RETURN_TRIBUTE') continue;
      const cards = move.type === 'PLAY_CARDS' ? before.seats[seat].hand.filter(c => move.cardIds.includes(c.id)) : [];
      steps.push({ seat, kind: move.type, cards, events, auto: false, lead: before.turnSubState.kind === 'LEAD' });
    }
    const web = personalRecord({
      summary: { matchId: start.matchId, room: '', round: 1, rules: start.rules.name, level: 'master', createdAt: 0, count: steps.length },
      players: start.seats, rules: start.rules, settlement: match.state.settlement, steps, buyThree: [], tributes: [],
    },0)!;
    const fresh = web.badges.filter(id => !career.badges.includes(id));
    const old = tier(career);
    recordRound(career, match);
    expect(match.reward!.earned).toEqual(fresh);
    expect(match.reward!.gain).toBe(tier(career).exp - old.exp);
    const snapshot = structuredClone(career);
    recordRound(career, match);
    expect(career).toEqual(snapshot);
  }
  expect(career.badges).toContain('masterwin');
  expect(career.badges.filter(id => id === 'opened')).toHaveLength(1);
  const auto = deal(settings,undefined,0);
  advance(auto);
  expect(auto.facts!.manualMaster).toBe(false);
});

it('结算立即存档，重启、看印谱、复盘重打和另开新局不重复结算', () => {
  const s = screen(JSON.stringify({ version: 1, settings: defaults, match: deal(defaults, undefined, 1),
    speed: 1, muted: false, scene: 0 }));
  s.tap('resume');
  s.tap('auto');
  let save = '';
  for (let i = 0; i < 600 && !s.table.model.match!.state.settlement; i++) save = s.send('tick').save!;
  const { start } = s.table.board.newSeal!;
  const reveal = s.send('frame',0,0,1200);
  expect(reveal.ops.some(op => op[5] === s.table.model.match!.state.moment!.kind)).toBe(true);
  const press = s.send('frame',0,0,revealMs-1200+5);
  expect(press.ops[start][3]).toBeGreaterThan(s.table.board.ops[start][3]);
  expect(s.send('frame',0,0,240).ops).toEqual(s.table.board.ops);
  const progress = JSON.parse(save).career;
  expect(progress.count).toBe(1);
  const { table, tap, send } = screen(save);
  tap('resume');
  expect(table.board.targets.some(t=>t.key === 'watchSpeed')).toBe(false);
  tap('career');
  tap('seals');
  for (let i=0; i<Object.keys(ACHIEVEMENTS).length; i++) {
    tap('seal-'+i);
    expect(table.model.page).toBe(i);
  }
  tap('back');
  tap('back');
  tap('review');
  tap('myMove');
  tap('retry');
  tap('auto');
  for (let i = 0; i < 600 && !table.model.match!.state.settlement; i++) expect(send('tick').save).toBeUndefined();
  expect(table.model.match!.state.settlement).toBeTruthy();
  expect(table.model.career).toEqual(progress);
  tap('endReview');
  tap('home');
  tap('options');
  tap('launch');
  expect(JSON.parse(tap('start').save!).career).toEqual(progress);
});

it.each([[390,844],[844,390],[1220,740]])('新版读取旧存档，生涯与印谱可逐层返回 %i × %i', (w,h) => {
  const old = JSON.stringify({ version: 1, settings: defaults, speed: 1, muted: false, scene: 0 });
  const {table, tap, send} = screen(old,w,h);
  expect(table.model.career.count).toBe(0);
  send('key:menu-career');
  expect(table.model.sheet).toBe('career');
  tap('seal-11');
  expect(table.model.sheet).toBe('seals');
  const labels = table.board.ops.filter(op => op[0] === 2).map(op => op[5]);
  const [title, condition] = ACHIEVEMENTS.masterwin;
  expect(labels.filter(text => text.includes(title))).toEqual([title]);
  expect(labels.filter(text => text === condition)).toHaveLength(1);
  for (const t of table.board.targets) {
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.x+t.w).toBeLessThanOrEqual(table.board.w);
    expect(t.y+t.h).toBeLessThanOrEqual(table.board.h);
  }
  send('key:escape');
  expect(table.model.sheet).toBe('career');
  tap('back');
  expect(table.model.sheet).toBe('');
});

it.each([1, 3, 5, 6, 12])('战报上的 %i 枚新印都能直接打开各自的达成条件', count => {
  const match = deal(defaults,undefined,2);
  while (!match.state.settlement && match.seq<600) advance(match);
  const seals = ACHIEVEMENT_GROUPS.flatMap(group => group.keys);
  const earned = seals.slice(-count);
  match.reward = { earned, promoted: false, gain: 10 };
  const { table, tap } = screen(JSON.stringify({ version: 1, settings: defaults, speed: 1, muted: false, scene: 0,
    match, career: { ...readCareer(), badges: earned } }),844,390);
  tap('resume');
  for (const id of earned) {
    const target = 'seal-' + seals.indexOf(id);
    const glyph = table.board.ops.find(op => op[0] === 2 && op[5] === ACHIEVEMENT_SEAL_GLYPHS[id])!;
    expect(table.board.hit(glyph[1] * table.board.scale, glyph[2] * table.board.scale)).toBe(target);
    tap(target);
    expect(table.board.ops.some(op => op[0] === 2 && op[5] === ACHIEVEMENTS[id][1])).toBe(true);
    tap('back');
  }
  tap('next');
});

it('负局和积分赛平局不播获胜音效', () => {
  const m = deal(defaults,undefined,2);
  while (!m.state.settlement && m.seq<600) advance(m);
  const view = viewFor(m);
  expect(view.settlement!.winningTeam).toBe(1);
  const director = new AudioDirector();
  for (const result of [null,'draw',1,0] as const) {
    const mix = director.plan(view, [], m.seq, 0, preferences(), true, false, false, false, 1, false, result);
    expect(mix[0][0]).toBe(result === 0 ? 'win' : 'stack');
  }
});
