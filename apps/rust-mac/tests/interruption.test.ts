import { expect, it } from 'vitest';
import { burnCheckpoint } from './interruption.js';
import { screen } from './screen.js';
import { deal, defaults, viewFor } from '../src/match.js';
import { coverRound } from './cover.js';

const choices = [['明湖',0,false],['泰山',1,false],['素笺',1,true]] as const;
function restored(raw:string) {
  const s=screen(raw,390,844);
  s.tap('resume');
  return s;
}

it.each(choices)('%s 问烧时切后台、冷启动、取消、确认只提交一次',(name,scene,paper)=>{
  const before=burnCheckpoint(scene,paper);
  const a=restored(JSON.stringify(before));
  a.tap('hint');
  expect([...a.table.model.selected]).toEqual([160]);
  const active=a.tap('play');
  expect(active.save).toBeUndefined();
  expect(a.table.model.sheet).toBe('confirmPlay');
  const ops=a.table.board.ops.slice(a.table.board.dialogStart+1);
  expect(ops[0][5]).toBe(name==='泰山'?'ledger-night.png':'ledger.png');
  for(const text of ['确认烧牌？','cardSJ.png','烧牌']) expect(ops.some(o=>o[5]===text)).toBe(true);
  const paused=a.send('suspend');
  expect(paused).toMatchObject({stopAudio:true,after:0});
  for (const cmd of ['tick','key:menu-playNow','suspend','resize']) {
    const reply=a.send(cmd);
    expect(reply.save).toBeUndefined();
    expect(reply.after).toBe(0);
  }
  expect(a.table.model.match!.seq).toBe(46);
  const save=JSON.parse(paused.save!);
  expect(save.match.selection).toEqual({seq:46,ids:[160]});
  expect(save.match.tape).toEqual(JSON.parse(JSON.stringify(before.match.tape)));
  const b=restored(paused.save!);
  const view=viewFor(b.table.model.match!);
  expect(view.turnSubState).toMatchObject({actor:0,kind:'BURN_WINDOW'});
  expect(view.currentTrick.lastPlay?.seat).toBe(1);
  expect(b.table.model.sheet).toBe('');
  expect([...b.table.model.selected]).toEqual([160]);
  b.tap('play');
  b.tap('back');
  expect(b.table.model.match!.seq).toBe(46);
  b.tap('play');
  const accepted=JSON.parse(b.tap('playNow').save!).match;
  expect(accepted.seq).toBe(47);
  expect(accepted.selection).toBeUndefined();
  expect(accepted.tape.actions[46]).toEqual({type:'PLAY_CARDS',asBurn:true,cardIds:[160]});
  expect(b.send('key:menu-playNow').save).toBeUndefined();
});

it.each(choices)('%s 坏档只预览备份纸色，确认后才读回选牌',(name,scene,paper)=>{
  const checkpoint=burnCheckpoint(scene,paper);
  checkpoint.match.selection={seq:46,ids:[160]};
  const {table,tap}=screen('{',390,844);
  const reply=table.event('backup',390,844,0,0,JSON.stringify(checkpoint));
  expect(reply.save).toBeUndefined();
  expect(table.model.match).toBeUndefined();
  expect(table.model.sheet).toBe('recovery');
  const panel=table.board.ops[table.board.dialogStart+1];
  expect(panel[5]).toBe(name==='泰山'?'ledger-night.png':'ledger.png');
  expect(tap('back').save).toBeUndefined();
  expect(table.model.match).toBeUndefined();
  expect(tap('start').save).toBeUndefined();
  expect(table.model.sheet).toBe('recovery');
  const saved=JSON.parse(tap('recover').save!);
  expect(saved.match).toEqual(JSON.parse(JSON.stringify(checkpoint.match)));
  tap('resume');
  expect([...table.model.selected]).toEqual([160]);
  expect(table.model.sheet).toBe('');
});

it('过期、重复、不在手牌内和锁定的选牌都放弃整组，保留牌局',()=>{
  const base=burnCheckpoint();
  for(const selection of [{seq:45,ids:[160]},{seq:46,ids:[160,160]},{seq:46,ids:[160,157]},
    {seq:46,ids:'160'}]) {
    const raw=JSON.stringify({...base, match:{...base.match,selection}});
    const {table}=restored(raw);
    expect(table.model.selected.size).toBe(0);
    expect(table.model.match!.seq).toBe(46);
  }
  const opening=deal(defaults,undefined,1);
  const view=viewFor(opening);
  expect(view.fourLocked).toBe(true);
  opening.selection={seq:opening.seq,ids:[view.myHand[0].id,view.myHand.find(c=>c.rank==='4')!.id]};
  expect(restored(JSON.stringify({...base,match:opening})).table.model.selected.size).toBe(0);
});

it('暂停前撤销半途滑动，清空选牌并返回后不复活旧选择',()=>{
  const {table,send,tap}=restored(JSON.stringify(burnCheckpoint()));
  tap('hint');
  const [first,last]=table.board.handBoxes.filter(b=>!b.locked && b.row===0 && b.id!==160);
  const s=table.board.scale;
  send('down',s*first.visibleX,s*first.visibleY);
  send('drag',s*last.visibleX,s*last.visibleY);
  expect(table.model.selected.size).toBeGreaterThan(1);
  const pause=send('suspend');
  expect(JSON.parse(pause.save!).match.selection.ids).toEqual([160]);
  send('wake');
  tap('back');
  tap('clear');
  tap('paused');
  const save=tap('home').save!;
  expect(JSON.parse(save).match.selection).toBeUndefined();
  expect(restored(save).table.model.selected.size).toBe(0);
});

it.each(['journey','daily','endless'] as const)('%s 只恢复当前存档的选择，普通桌仍留小王',mode=>{
  const base=burnCheckpoint();
  base.match.selection={seq:46,ids:[160]};
  function enter(app:ReturnType<typeof screen>) {
    if(mode==='journey'){app.tap('journey');app.tap('enterStage');}
    else{app.tap('arena');app.tap(mode);app.tap('enterArena');}
  }
  const a=screen(JSON.stringify(base));
  enter(a);
  const card=a.table.board.handBoxes.find(c=>!c.locked)!;
  const {scale}=a.table.board;
  for(const event of ['down','up']) a.send(event,card.visibleX*scale,card.visibleY*scale);
  const ids=[...a.table.model.selected];
  expect(ids.length).toBeGreaterThan(0);
  const raw=a.send('suspend').save!;
  const b=screen(raw);
  enter(b);
  expect([...b.table.model.selected]).toEqual(ids);
  b.tap('paused'); b.tap('home'); b.tap('resume');
  expect([...b.table.model.selected]).toEqual([160]);
  expect(b.table.model.match!.seq).toBe(46);
});

it('复盘重打中途切后台不污染原谱、贡单、战绩和下一局',()=>{
  const {match}=coverRound();
  const a=restored(JSON.stringify({...burnCheckpoint(),match}));
  const snapshot=structuredClone(a.table.model.match);
  const career=structuredClone(a.table.model.career);
  a.tap('review');a.tap('myMove');a.tap('retry');a.tap('hint');
  expect(a.send('suspend').save).toBeUndefined();
  a.send('wake');
  a.tap('home');
  expect(a.table.model.match).toEqual(snapshot);
  expect(a.table.model.career).toEqual(career);
  const next=JSON.parse(a.tap('next').save!);
  expect(next.match.state.roundNumber).toBe(2);
  expect(next.match.series).toEqual(match.series);
  expect(next.career).toEqual(career);
});
