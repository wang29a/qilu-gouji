import { expect, it } from 'vitest';
import { projectStateForSeat, checkSeatAntiTribute } from '@gouji/engine';
import { teamNet, type SeatIndex } from '@gouji/shared';
import { hasTributeExchange, ledgerName, tributeAdjustment, tributeLedger, tributePlan, tributePrompt } from '@gouji/table/tributes';
import { actor, advance, deal, viewFor, type Match } from '../src/match.js';
import { coverRound } from './cover.js';
import { screen } from './screen.js';
import { returnCheckpoint } from './tributeCases.js';

const {match}=coverRound();
const next=(seed:number)=>deal(match.settings,match,seed);
const snapshot=(game:Match)=>JSON.stringify({version:1,match:game,settings:game.settings,scene:1,speed:1,muted:true,motion:true});

it('应贡不扣抗贡或缺牌，实交按本局预算，联邦内部的贡不改变净贡',()=>{
  const source=structuredClone(match);
  for(const seat of [0,1,2,3,4,5] as SeatIndex[]) {
    const v=projectStateForSeat(match.state,seat);
    const expected=teamNet(v.settlement!,seat);
    expect(tributeLedger(v,'dues').net).toBe(expected);
  }
  const due=tributeLedger(viewFor(match),'dues');
  expect(due).toMatchObject({pay:3,receive:0,net:-1});
  expect(due.lines.filter(t=>t.mine).map(t=>[t.from,t.label,t.to,t.count])).toEqual([
    ['我','闷贡','秦琼',1],['我','落贡','王羲之',2],
  ]);
  const anti=next(8);
  expect(due.lines.some(t=>checkSeatAntiTribute(anti.state.seats[t.fromSeat].hand,anti.state.rules))).toBe(true);
  expect(anti.state.phase).toBe('PLAYING');
  expect(tributeLedger(viewFor(anti),'exchange').lines).toEqual([]);
  expect(tributePrompt(viewFor(anti))).toBeUndefined();
  expect(tributeAdjustment(viewFor(anti))).toBe('吕雉抗贡 · 全桌免交');
  const short=next(10);
  expect(tributeAdjustment(viewFor(short))).toBe('王和 2 不足 · 全桌少交 1 张');
  const total=(m:Match)=>tributeLedger(viewFor(m),'exchange').lines.reduce((n,t)=>n+t.count,0);
  expect(total(short)).toBe(5);
  expect(due.lines.reduce((n,t)=>n+t.count,0)).toBe(6);
  while(short.state.phase!=='PLAYING' && short.seq<20) advance(short);
  expect(short.state.phase).toBe('PLAYING');
  expect(total(short)).toBe(5);
  for(const m of [anti,short]) {
    const {tap,send,table}=screen(snapshot(m),390,844);
    tap('resume');
    send('key:escape');
    tap('history');
    tap('exchange');
    expect(table.board.ops.some(o=>o[5]===tributeAdjustment(viewFor(m)))).toBe(true);
    tap('back');
    expect(table.model.sheet).toBe('history');
    expect(table.model.match!.state).toEqual(m.state);
  }
  expect(match).toEqual(source);
});

it('旧存档没有抗贡或短缺标记时只保留能核实的实交记录',()=>{
  for(const seed of [8,10]) {
    const game=next(seed);
    while(game.state.phase!=='PLAYING' && game.seq<20) advance(game);
    for(const state of [game.state,game.tape!.start]) {
      delete state.antiTribute;
      delete state.tributeShortfall;
    }
    const {tap,send,table}=screen(snapshot(game),844,390);
    tap('resume');
    const view=viewFor(table.model.match!);
    expect(tributeAdjustment(view)).toBe('');
    expect(hasTributeExchange(view)).toBe(seed===10);
    send('key:escape');
    tap('history');
    expect(table.board.targets.some(t=>t.key==='exchange')).toBe(seed===10);
    if (seed===10) {
      tap('exchange');
      expect(table.board.ops.some(o=>o[5]==='本局进还贡')).toBe(true);
      expect(tributeLedger(view,'exchange').lines.reduce((n,t)=>n+t.count,0)).toBe(5);
    }
  }
});

it('每个视角只有一个我，同名玩家按位次区分',()=>{
  for(const {seat} of match.state.seats) {
    const view=projectStateForSeat(match.state,seat);
    for(const p of view.seats) p.nickname=p.seat===0?'我':'牌友';
    const names=view.seats.map(p=>ledgerName(view,p.seat));
    expect(names[seat]).toBe('我');
    expect(new Set(names).size).toBe(6);
  }
});

it('同时交牌、依次交牌、反向还贡、暗还和本人查账均按查看者视角',()=>{
  const game=next(94);
  const web=()=>projectStateForSeat(game.state,0);
  expect(tributePrompt(web())).toEqual({title:'我进贡 3 张',detail:'给秦琼 1 张 · 王羲之 2 张',count:3});
  expect(tributePrompt(viewFor(game),actor(game.state))?.title).toBe('鲁班进贡 1 张');
  advance(game);
  expect(tributePrompt(viewFor(game))?.count).toBe(3);
  advance(game);
  expect(tributePrompt(web())?.title).not.toContain('我进贡');
  advance(game);
  expect(game.state.phase).toBe('RETURNING_TRIB');
  const receive=projectStateForSeat(game.state,4);
  expect(tributePrompt(receive)).toEqual({title:'我还贡 2 张',detail:'给1号位 · 落贡',count:2});
  while(game.state.phase!=='PLAYING' && game.seq<20) advance(game);
  for(const viewer of [0,1,2,3,4,5] as SeatIndex[]) {
    const v=projectStateForSeat(game.state,viewer);
    const ledger=tributeLedger(v,'exchange');
    expect(ledger.lines.length).toBe(5);
    for(const line of ledger.lines) {
      if(!line.mine) expect(line.returned).toBe('暗还 '+line.count+' 张');
      else expect(line.returned).not.toContain('暗还');
    }
  }
});

it('进贡先按点数派给各家，还贡仅预览本人合法选择，未选的牌不替人分配',()=>{
  const game=next(94);
  expect(tributePlan(viewFor(game),[49,106,48])).toBeUndefined();
  advance(game);
  const giving=viewFor(game);
  const plan=tributePlan(giving,[49,106,48])!;
  expect(plan.complete).toBe(true);
  expect([...plan.recipients].map(([s,cs])=>[s,cs.map(c=>c.id)])).toEqual([[3,[106]],[4,[48,49]]]);
  expect(tributePlan(giving,[106,48])).toBeUndefined();
  const v=viewFor(returnCheckpoint());
  expect(tributePrompt(v,0,[68])?.detail).toBe('给秦琼 6 · 唐赛儿 待选');
  const partial=tributePlan(v,[68])!;
  expect(partial.complete).toBe(false);
  expect(tributeLedger(v,'exchange',partial).lines.filter(l=>l.mine).map(l=>l.planned)).toEqual(['6',undefined]);
  for(const ids of [[68,68],[68,9999],[4,68],[0,68],[68,172,122]])
    expect(tributePlan(v,ids)).toBeUndefined();
  expect(tributePlan({...v,allowedActions:[]},[68,172])).toBeUndefined();
});

it('调换两张还贡牌后查账、切后台、恢复、提示与撤回都保留去向，暗还不向旁人展示',()=>{
  const match=returnCheckpoint();
  match.selection={seq:match.seq,ids:[172,68]};
  const {table,tap,send}=screen(snapshot(match),390,844);
  tap('resume');
  expect([...table.model.selected]).toEqual([172,68]);
  // Deselect the first card and select it again. The set is identical,
  // but the second recipient now gets the five.
  for(let i=0;i<2;i++) {
    const {scale,handBoxes}=table.board;
    const c=handBoxes.find(c=>c.id===172)!;
    for(const type of ['down','up']) send(type,(c.x+6)*scale,(c.y+12)*scale);
  }
  expect([...table.model.selected]).toEqual([68,172]);
  expect(table.board.ops.some(o=>o[5]==='给秦琼 6 · 唐赛儿 5')).toBe(true);
  expect(tap('exchange').save).toBeUndefined();
  expect(table.board.ops.map(o=>o[5])).toEqual(expect.arrayContaining(['6','5','按选牌顺序还贡']));
  tap('back');
  const raw=send('suspend').save!;
  expect(JSON.parse(raw).match.selection.ids).toEqual([68,172]);
  const restored=screen(raw,390,844);
  restored.tap('resume');
  expect([...restored.table.model.selected]).toEqual([68,172]);
  restored.tap('hint');
  expect([...restored.table.model.selected]).toEqual([172,68]);
  restored.tap('undo');
  expect([...restored.table.model.selected]).toEqual([68,172]);
  const game:Match=JSON.parse(restored.tap('play').save!).match;
  expect(game.tape!.actions.at(-1)).toEqual({type:'RETURN_TRIBUTE',cardIds:[68,172]});
  while(game.state.phase!=='PLAYING' && game.seq<20) advance(game);
  const mine=game.state.tributeRecords.filter(t=>t.toSeat===0);
  expect(mine.map(t=>[t.fromSeat,t.returnCards.map(c=>c.id)])).toEqual([[3,[68]],[5,[172]]]);
  const observer=projectStateForSeat(game.state,1);
  expect(observer.tributeRecords.filter(t=>t.toSeat===0).map(t=>t.returnCards)).toEqual([[],[]]);
});

it.each([[320,568],[844,390],[1100,650]])('进贡查账返回仍保留选择，翻页、返回战报不改结算 %i×%i',(w,h)=>{
  const game=next(94);
  advance(game);
  const {table,tap}=screen(snapshot(game),w,h);
  tap('resume');
  const selected=[...table.model.selected];
  expect(selected).toHaveLength(3);
  expect(tap('exchange').save).toBeUndefined();
  expect(table.board.ops.some(o=>o[5]==='待交 2 张')).toBe(true);
  tap('back');
  expect([...table.model.selected]).toEqual(selected);
  expect(table.model.match!.state).toEqual(game.state);
  const many=structuredClone(match);
  const rows=many.state.settlement!.nextTributes;
  rows.push(...rows.map(t=>({...t})),{...rows[0]!,count:3});
  const report=screen(snapshot(many),w,h);
  report.tap('resume');
  report.tap('dues');
  report.tap('nextTribute');
  report.tap('nextTribute');
  expect(report.table.board.ops.some(o=>o[5]==='3 / 3')).toBe(true);
  report.tap('prevTribute');
  report.send('key:escape');
  expect(report.table.model.sheet).toBe('');
  expect(report.table.model.match).toEqual(many);
  report.tap('dues');
  expect(report.table.model.tributePage).toBe(0);
  report.tap('back');
  expect(report.table.board.targets.some(t=>t.key==='next')).toBe(true);
});
