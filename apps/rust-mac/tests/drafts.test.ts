import { expect, it } from 'vitest';
import { screen } from './screen.js';
import { burnCheckpoint } from './interruption.js';
import { returnCheckpoint } from './tributeCases.js';
import { deal, defaults } from '../src/match.js';
import { coverRound } from './cover.js';

const data = () => JSON.stringify(burnCheckpoint());
function open(raw: string, draft?: string) {
  const app = screen(raw,1100,650,draft);
  app.tap('resume');
  return app;
}
function card(app: ReturnType<typeof screen>, id: number, event = 'up') {
  const { handBoxes, scale } = app.table.board;
  const c = handBoxes.find(c => c.id === id)!;
  return app.send(event, c.visibleX * scale, c.visibleY * scale);
}

it('提示、撤销和清空只写选牌，不覆盖上次完整存档，重开仍需确认', () => {
  const raw = data(), a = open(raw);
  const hinted = a.send('key:h');
  expect(hinted.save).toBeUndefined();
  const restored = open(raw,hinted.handDraft);
  expect([...restored.table.model.selected]).toEqual([160]);
  expect(restored.table.model.sheet).toBe('');
  const cleared = restored.send('key:escape');
  expect(cleared.save).toBeUndefined();
  expect(JSON.parse(cleared.handDraft!).slots.ordinary.ids).toEqual([]);
  expect(open(raw,cleared.handDraft).table.model.selected.size).toBe(0);
  const undo = restored.send('key:z');
  expect([...open(raw,undo.handDraft).table.model.selected]).toEqual([160]);
  expect(restored.tap('play').handDraft).toBeUndefined();
  expect(restored.table.model.sheet).toBe('confirmPlay');
  const approved = restored.tap('playNow');
  expect(approved.handDraft).toBeUndefined();
  const next = JSON.parse(approved.save!);
  expect(next.match.seq).toBe(47);
  expect(next.match.tape.actions[46]).toEqual({type:'PLAY_CARDS',asBurn:true,cardIds:[160]});
  expect(open(approved.save!,undo.handDraft).table.model.selected.has(160)).toBe(false);
});

it('坏暂存、错局、错步、旧版本、重复牌和缺牌都不会破坏主档', () => {
  const raw = data();
  const a = open(raw);
  const draft = JSON.parse(a.tap('hint').handDraft!);
  const save = a.tap('sound').save!;
  expect(JSON.parse(save).match.selection.ids).toEqual([160]);
  const oldClear = JSON.stringify({...draft,slots:{ordinary:{...draft.slots.ordinary,ids:[]}}});
  expect([...open(save,oldClear).table.model.selected]).toEqual([160]);
  const changes = [{matchId:'other'},{seq:45},{ids:[160,160]},{ids:['160']},{ids:[160,157]}];
  for (const bad of ['{',' '.repeat(8300),JSON.stringify({...draft,version:9}),
    JSON.stringify({...draft,revision:1}),
    ...changes.map(change=>JSON.stringify({...draft,slots:{ordinary:{...draft.slots.ordinary,...change}}}))]) {
    const app = open(raw,bad);
    expect(app.table.model.sheet).toBe('');
    expect(app.table.model.match!.seq).toEqual(46);
    expect(app.table.model.selected.size).toBe(0);
  }
});

it('滑选只在松手后暂存，电脑连出三手都保留选择，轮到自己时未松手的滑选撤销', () => {
  const match = deal(defaults,undefined,31043751);
  const raw = JSON.stringify({...burnCheckpoint(),match});
  const a = open(raw);
  const [x,y,z] = a.table.board.handBoxes.filter(c => c.row===0 && !c.locked).map(c=>c.id);
  expect(card(a,x,'down').handDraft).toBeUndefined();
  expect(card(a,y,'drag').handDraft).toBeUndefined();
  const hand = card(a,y).handDraft;
  expect([...open(raw,hand).table.model.selected]).toEqual([x,y]);
  for (let n=1;n<=3;n++) {
    if(n===3) {
      card(a,z,'down');
      card(a,x,'drag');
      expect(a.table.model.selected.has(z)).toBe(true);
    }
    const update=a.send('tick');
    expect(update.handDraft).toBeUndefined();
    const b=open(update.save!);
    expect(b.table.model.match!.seq).toBe(n);
    expect([...b.table.model.selected]).toEqual([x,y]);
  }
  expect([...a.table.model.selected]).toEqual([x,y]);
  expect(card(a,z).handDraft).toBeUndefined();
});

it('还贡显式清空后不恢复建议，重选同两张牌仍按新顺序交付', () => {
  const match = returnCheckpoint();
  const raw = JSON.stringify({...burnCheckpoint(),match});
  const a = open(raw);
  const empty = a.tap('clear').handDraft;
  const b = open(raw, empty);
  expect([...b.table.model.selected]).toEqual([]);
  card(b,68,'down');card(b,68);
  card(b,172,'down');
  const draft = card(b,172).handDraft;
  const c = open(raw,draft);
  expect([...c.table.model.selected]).toEqual([68,172]);
  const accepted=JSON.parse(c.tap('play').save!);
  expect(accepted.match.tape.actions.at(-1)).toEqual({type:'RETURN_TRIBUTE',cardIds:[68,172]});
});

it('备份恢复和重打都不读取或写入实战暂存', () => {
  const raw=data();
  const draft=open(raw).tap('hint').handDraft;
  const damaged=screen('{',1100,650,draft);
  damaged.send('backup',0,0,16,raw);
  damaged.tap('recover');
  damaged.tap('resume');
  expect(damaged.table.model.selected.size).toBe(0);
  const a=open(JSON.stringify({...burnCheckpoint(),match:coverRound().match}));
  a.tap('review');a.tap('myMove');a.tap('retry');
  expect(a.tap('hint').handDraft).toBeUndefined();
});

it.each(['journey','daily','endless'] as const)('冷启动的 %s 暂存和普通桌互不覆盖',mode=>{
  const fixture=burnCheckpoint();
  fixture.match.selection={seq:46,ids:[160]};
  function enter(app:ReturnType<typeof screen>) {
    if(mode==='journey') {
      app.tap('journey');
      return app.tap('enterStage');
    }
    app.tap('arena');
    app.tap(mode);
    return app.tap('enterArena');
  }
  const a=screen(JSON.stringify(fixture));
  const raw=enter(a).save!;
  const id=a.table.board.handBoxes.find(b=>!b.locked)!.id;
  card(a,id,'down');
  const hand=card(a,id).handDraft;
  expect(hand).toBeTruthy();
  const ids=[...a.table.model.selected];
  expect(JSON.parse(hand!).slots[mode].ids).toEqual(ids);
  const b=screen(raw,1100,650,hand);
  enter(b);
  expect([...b.table.model.selected]).toEqual(ids);
  b.tap('paused'); b.tap('home'); b.tap('resume');
  expect([...b.table.model.selected]).toEqual([160]);
});

it('暂存写入失败后重试完整存档，原来选好的牌仍在',()=>{
  const a=open(data());
  const hint=a.send('key:h');
  expect(hint.handDraft).toBeTruthy();
  a.send('saveError');
  expect(a.table.model.sheet).toBe('saveFailed');
  const retried=a.tap('retrySave');
  expect(retried.handDraft).toBeUndefined();
  expect(JSON.parse(retried.save!).match.selection.ids).toEqual([160]);
  expect([...open(retried.save!,hint.handDraft).table.model.selected]).toEqual([160]);
});
