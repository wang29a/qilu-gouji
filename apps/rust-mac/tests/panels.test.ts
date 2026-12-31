import { coverRound } from './cover.js';
import { expect, it } from 'vitest';
import { newArena } from '@gouji/shared';
import { sceneIds } from '@gouji/table/scenes';
import { paintMenu } from '../menus.js';
import { Table } from '../src/index.js';
import { Lan } from '../src/lan.js';
import { advance, deal, defaults, viewFor } from '../src/match.js';
import { Board, type Op, type Sheet } from '../src/paint.js';
import { nightPanel, paperPanel } from '../src/panelTheme.js';
import { recentRounds, recentTrials, Review } from '../src/review.js';
import { buildSettledHands } from '../src/settledHands.js';
import { screen } from './screen.js';
import { fixtureSave } from './fixture.js';

// Adding a sheet requires a choice of background context for the audit.
const sheets = {
  hands:true, marks:true, dues:true, exchange:true, arena:false, arenaReplace:false, prize:true, partner:true, lan:false, coach:true, journey:false,
  saveFailed:true, recovery:false, archive:false, challenges:false, challengeEnd:true, preferences:false,
  graphics:false, restore:false, confirmPlay:true, controls:false, quit:false, presets:false, rules:true, credits:false,
  audio:true, options:false, avatar:false, replace:false, career:false, seals:false, history:true,
  paused:true, damaged:false,
} satisfies Record<Exclude<Sheet,''>, boolean>;

function light(hex:string) {
  const [r,g,b] = [0,2,4].map(i => {
    const s = parseInt(hex.slice(i,i+2),16)/255;
    return s <= .04045 ? s/12.92 : ((s+.055)/1.055)**2.4;
  });
  return .2126*r+.7152*g+.0722*b;
}

// Approximate the interior of the generated ornaments, away from the bevels.
// Rectangles are checked in draw order so selected labels use their own fill.
const paper: Record<string,string> = {
  'ledger.png':'F3E7D0', 'ledger-night.png':'103736', 'night-button.png':'123334',
  'paper-button.png':'F8F1DF', 'gold-button.png':'DAA54E', 'dark-button.png':'234D44',
  'seal-button.png':'B84B35', 'stroke.png':'146352',
};
function inspect(ops:Op[], label:string) {
  const fills:Op[] = [];
  for (const o of ops) {
    if (o[0] !== 2) {
      if (o[0] === 0 ? o[5].length===6 : paper[o[5]]) fills.push(o);
      continue;
    }
    const [,x,y,,,text,ink] = o;
    const bg = fills.findLast(([,l,t,w,h])=>x>=l && y>=t && x<=l+w && y<=t+h);
    if (!bg) throw Error(label+' 窗外文字 '+text);
    const base = bg[0]===0 ? bg[5] : paper[bg[5]];
    const a = light(ink), b = light(base);
    const contrast = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    if (!(contrast>=4.5)) throw Error(label+' '+text+' '+ink+' / '+base+' 对比度 '+contrast.toFixed(2));
  }
}

it('切换场景、纸色、返回暂停和重进后保持同一副牌与选择',()=>{
  expect(sceneIds).toEqual(['minghu','taishan','laoshan','autumn','snow']);
  const {table,tap}=screen(fixtureSave(false,1));
  tap('resume');
  const card=table.model.match!.state.seats[0].hand[0].id;
  table.model.selected.add(card);
  const start=structuredClone(table.model.match);
  const ledger=()=>table.board.ops.filter(o=>o[5].startsWith('ledger')).map(o=>o[5]);
  tap('paused');
  expect(ledger()).toEqual(['ledger-night.png']);
  expect(table.board.ops.some(o=>o[5]==='History-night.png')).toBe(true);
  tap('preferences'); tap('graphics');
  const lightSave=tap('paper-xuan').save!;
  expect(ledger()).toEqual(['ledger.png']);
  tap('back');
  expect(ledger()).toEqual(['ledger.png']);
  tap('back');
  expect(table.model.match).toEqual(start);
  expect([...table.model.selected]).toEqual([card]);
  const reopened=screen(lightSave);
  reopened.tap('preferences');
  expect(reopened.table.board.ops.some(o=>o[5]==='ledger.png')).toBe(true);
  reopened.tap('graphics'); reopened.tap('paper-scene');
  expect(reopened.table.board.ops.some(o=>o[5]==='ledger-night.png')).toBe(true);
  reopened.tap('scene-0');
  expect(reopened.table.board.ops.some(o=>o[5]==='ledger.png')).toBe(true);
  const inkSave=reopened.tap('paper-ink').save!;
  expect(reopened.table.board.ops.some(o=>o[5]==='ledger-night.png')).toBe(true);
  const ink=screen(inkSave);
  ink.tap('preferences');
  expect(ink.table.model).toMatchObject({scene:0,paperUI:'ink'});
  expect(ink.table.board.ops.some(o=>o[5]==='ledger-night.png')).toBe(true);
  reopened.tap('scene-1');
  expect(reopened.table.board.ops.some(o=>o[5]==='ledger-night.png')).toBe(true);
});

const live=deal(defaults,undefined,1);
for(let i=0;i<41;i++) advance(live);
const end=structuredClone(live);
while(!end.state.settlement && end.seq<500) advance(end);
const recent=recentRounds([],end);

for(const [width,height,mobile] of [[1100,650,false],[320,568,true],[844,390,true]] as const) {
  it.each([
    { scene:0, paperUI:'scene', theme:paperPanel },
    { scene:1, paperUI:'scene', theme:nightPanel },
    { scene:1, paperUI:'xuan', theme:paperPanel },
    { scene:0, paperUI:'ink', theme:nightPanel },
  ])(width+'×'+height+' 全部菜单的底色、按钮命中与文字对比度 $scene / $paperUI',({scene,paperUI,theme})=>{
    for (const [sheet,playing] of Object.entries(sheets)) {
      const m=new Table().model;
      Object.assign(m,{ sheet,playing,scene,paperUI,match:live,recent,solved:[0,1],cleared:2 });
      if (sheet==='hands') Object.assign(m,{ match:end, handsData:buildSettledHands(end), handsView:{tab:'starting'} });
      if (sheet==='marks') Object.assign(m,new Review(end).seek(0));
      if (sheet==='lan') m.lan=new Lan(defaults);
      if (sheet==='challengeEnd') m.challenge={index:0,goal:'point',moves:[],done:true};
      if (sheet==='partner'||sheet==='prize') m.match={...end,arena:{...newArena('endless'),played:5,pending:true}};
      if (sheet==='confirmPlay') m.selected.add(live.state.seats[0].hand[0].id);
      const b=new Board(width,height,false,undefined,1,mobile);
      b.paint(m,viewFor(m.match!),paintMenu);
      const ops=b.ops.slice(b.dialogStart+1);
      expect(ops[0]?.[5],sheet).toBe(theme.ledger);
      expect(ops.some(o=>o[0]===2),sheet).toBe(true);
      inspect(ops,sheet);
      expect(b.targets.length,sheet).toBeGreaterThan(0);
      for(const {x,y,w,h,key} of b.targets) {
        if(x<0||y<0||x+w>b.w||y+h>b.h||b.hit((x+w/2)*b.scale,(y+h/2)*b.scale)!==key)
          throw Error(sheet+' 无法点击 '+key);
      }
    }
  });
}

it.each([[320,568],[844,390],[1220,740]])('从战报定位到演出中的护三，返回后原谱、战绩与开局入口不变 %i×%i',(w,h)=>{
  const { match }=coverRound();
  const moment=match.state.moment!;
  expect(moment.kind).toBe('护三');
  const raw=JSON.stringify({version:1,match,settings:match.settings,scene:1,muted:false,motion:true,speed:1});
  const {table,tap,send}=screen(raw,w,h);
  tap('resume');
  const career=structuredClone(table.model.career);
  const result=tap('highlight');
  expect(result.save).toBeUndefined();
  const {cursor,match:replay}=table.model;
  expect(cursor!.highlight).toEqual({index:cursor!.index,kind:moment.kind});
  expect(replay!.state.turnSubState.actor).toEqual(moment.seat);
  const action=match.tape!.actions[cursor!.index]!;
  expect(action).toMatchObject({type:'PLAY_CARDS',cardIds:moment.cards.map(c=>c.id)});
  expect(table.board.trick).toMatchObject({seat:moment.seat,cards:moment.cards});
  expect(cursor!.description).toContain(match.state.seats[moment.seat].nickname);
  expect(cursor!.marks.slice(-3)).toMatchObject([
    {index:168,seat:3,kind:'闷牌',other:0}, {index:175,seat:5,kind:'护三',other:3},
    {index:179,seat:2,kind:'闷牌',other:5},
  ]);
  tap('marks');
  expect(table.model.keyPage).toBe(1);
  const direct=()=>table.board.targets.filter(t=>t.key.startsWith('tryKey-')).map(t=>t.key);
  expect(direct()).toEqual(['tryKey-168']);
  send('key:r');
  expect(table.model.sheet).toBe('marks'); // 176 只可回看
  expect(tap('tryKey-168').save).toBeUndefined();
  expect(table.model.match!.seq).toBe(166);
  expect(table.model.sheet).toBe('');
  expect(table.board.ops.some(o=>o[5]==='原局 · 四张9贴2')).toBe(true);
  expect(table.board.ops.some(o=>o[5]==='返回列表')).toBe(true);
  expect(tap('endReview').save).toBeUndefined();
  expect(table.model).toMatchObject({sheet:'marks',keyPage:1,markFocus:168});
  expect(table.model.cursor).toEqual(cursor);
  tap('prevMarks');
  expect(table.model.keyPage).toBe(0);
  expect(direct()).toEqual(['tryKey-6','tryKey-29','tryKey-46','tryKey-123']);
  send('key:next'); send('key:r');
  expect(table.model.match!.seq).toBe(0);
  expect(table.board.ops.some(o=>o[5]==='原局 · 对 5')).toBe(true);
  tap('paused'); tap('home');
  expect(table.model).toMatchObject({sheet:'marks',keyPage:0,markFocus:6});
  expect(table.model.cursor).toEqual(cursor);
  send('key:escape');
  expect(table.model.sheet).toBe('');
  expect(table.model.cursor).toEqual(cursor);
  send('key:m'); send('key:prev'); send('key:enter');
  expect(table.model.cursor?.index).toBe(168);
  expect(table.board.trick?.seat).toBe(3);
  const trapped=table.model.cursor;
  expect(trapped).toMatchObject({retry:false,practiceAt:166});
  expect(table.board.ops.some(o=>o[5]==='改第167手')).toBe(true);
  expect(tap('retry').save).toBeUndefined();
  expect(table.model.match!.state).toEqual(new Review(match).seek(166).match.state);
  expect(table.model.match!.tape!.actions).toEqual([]);
  expect(tap('endReview').save).toBeUndefined();
  expect(table.model.cursor).toEqual(trapped);
  send('key:enter');
  expect(table.model.match?.seq).toBe(166);
  tap('paused'); tap('home');
  expect(table.model.cursor).toEqual(trapped);
  tap('marks'); tap('mark-179');
  expect(table.board.trick?.seat).toBe(2);
  expect(table.board.targets.some(t=>t.key==='retry')).toBe(false);
  tap('marks'); tap('prevMarks'); tap('mark-123');
  expect(table.model.cursor?.retry).toBe(true);
  expect(table.model.cursor?.practiceAt).toBe(121);
  expect(table.model.match!.state.seats[0].hand.some(c=>c.rank==='4')).toBe(true);
  tap('marks'); tap('nextMarks'); tap('mark-175');
  tap('earlier'); tap('later');
  expect(table.model.cursor).toEqual(cursor);
  tap('endReview');
  expect(table.model.career).toEqual(career);
  expect(table.model.match).toEqual(match);
  tap('review');
  expect(table.model.cursor!.index).toBe(0);
  expect(table.model.cursor!.highlight).toEqual(cursor!.highlight);
  tap('endReview');
  expect(table.board.targets.some(t=>t.key==='next')).toBe(true);
});

it('没有演出数据的旧局只提供普通复盘',()=>{
  const match=structuredClone(end);
  delete match.state.moment;
  const {table,tap}=screen(JSON.stringify({version:1,match,settings:defaults,scene:1,muted:false,motion:true,speed:1}));
  tap('resume');
  expect(table.board.targets.some(t=>t.key==='highlight')).toBe(false);
  tap('review');
  expect(table.model.cursor?.index).toBe(0);
  expect(table.model.cursor?.highlight).toBeUndefined();
});

it('教练选题和每一帧推演都使用当前纸色，控件能点且无改牌入口',()=>{
  const {match}=coverRound();
  const {table,tap,send}=screen(JSON.stringify({version:1,match,settings:match.settings,scene:0,muted:true,motion:true,speed:1}));
  tap('resume');
  tap('coach');
  const m=table.model;
  for(let i=0;i<600 && !m.match!.tape!.lessons;i++) send('tick');
  expect(m.match!.tape!.lessons?.length).toBeGreaterThan(0);
  const view=viewFor(m.match!);
  function check(control:string) {
    for(const [w,h,mobile] of [[1100,650,false],[320,568,true],[844,390,true]] as const) {
      for(const [scene,paperUI,theme] of [[0,'scene',paperPanel],[1,'scene',nightPanel],[1,'xuan',paperPanel],[0,'ink',nightPanel]] as const) {
        const b=new Board(w,h,false,undefined,1,mobile);
        b.paint({...m,scene,paperUI},view,paintMenu);
        const ops=b.ops.slice(b.dialogStart+1);
        expect(ops[0]?.[5]).toBe(theme.ledger);
        inspect(ops,control);
        expect(b.targets.some(t=>t.key===control)).toBe(true);
        for(const {key,x,y,w,h} of b.targets) {
          if(key==='pathLeft'||key==='pathRight') throw Error('只读推演出现改牌入口');
          if(x<0||y<0||x+w>b.w||y+h>b.h||b.hit((x+w/2)*b.scale,(y+h/2)*b.scale)!==key)
            throw Error('无法点击 '+key);
        }
      }
    }
  }
  for(const i of m.match!.tape!.lessons!.keys()) {
    tap('lesson-'+i);
    check('coachPath');
    tap('coachPath');
    const route=m.coachPath!;
    for(const frame of route.path.frames.keys()) {
      route.frame=frame;
      check('pathClose');
    }
    send('key:escape');
  }
});

it('从被闷那手改领单 2，打完可重试，返回仍停在被闷的原局',()=>{
  const {match}=coverRound();
  const {table,tap,send}=screen(JSON.stringify({version:1,match,settings:match.settings,scene:0,muted:true,motion:true,speed:1}));
  tap('resume');
  const m=table.model;
  const original=structuredClone({career:m.career,recent:m.recent,match:m.match});
  tap('highlight');
  expect(m.cursor?.description).toBe('吕雉 为 秦琼 护三');
  tap('marks'); tap('mark-168');
  expect(m.cursor?.description).toBe('秦琼 闷住 我');
  tap('retry');
  const opening=structuredClone(m.match!.state);
  const id=opening.seats[0].hand.find(c=>c.rank==='2')!.id;
  const card=table.board.handBoxes.find(b=>b.id===id)!;
  for (const type of ['down','up']) {
    const result=send(type,card.visibleX*table.board.scale,card.visibleY*table.board.scale);
    expect(result.handDraft).toBeUndefined();
  }
  expect([...m.selected]).toEqual([id]);
  expect(tap('play').save).toBeUndefined();
  expect(table.board.ops.some(o=>o[5]==='原局 · 四张9贴2')).toBe(false);
  tap('auto'); tap('finish');
  for(let i=0;i<200&&!m.rematch;i++) expect(send('tick').save).toBeUndefined();
  expect(m.rematch).toMatchObject({start:166,change:{seat:0,index:166}});
  expect(m.rematch!.sides.map(s=>s.action)).toEqual(['四张9贴2','单 2']);
  tap('again');
  expect(m.match!.state).toEqual(opening);
  tap('endReview');
  expect(m.cursor?.index).toBe(168);
  expect(m.returnMark).toBeUndefined();
  expect(m.selected.size).toBe(0);
  const disk=JSON.parse(tap('endReview').save!);
  expect(disk.savedTrials[0].start).toBe(166);
  expect({career:m.career,recent:m.recent,match:m.match}).toEqual(original);
});

it('同局换牌、再试、回看均不改战绩和牌谱，对照窗在各尺寸有独立纸色',()=>{
  const {match}=coverRound();
  const {table,tap,send}=screen(JSON.stringify({version:1,match,settings:match.settings,scene:0,muted:true,motion:true,speed:1}));
  tap('resume');
  const m=table.model;
  const saved=structuredClone({career:m.career,recent:m.recent,match:m.match});
  tap('review');
  for(let i=0;i<23;i++) send('key:next');
  expect(m.cursor?.description).toContain('对 6');
  tap('retry');
  const hand=structuredClone(m.match!.state);
  function finish() {
    tap('auto');
    expect(tap('finish').after).toBe(12);
    for(let i=0;i<400&&!m.match!.state.settlement;i++) expect(send('tick').save).toBeUndefined();
    expect(m.rematch?.start).toBe(23);
  }
  tap('pass');
  finish();
  const comparison=m.rematch!;
  expect(comparison.change).toEqual({seat:0,index:23});
  expect(comparison.sides[0].action).toBe('对 6');
  expect(comparison.sides[1].action).toBe('过牌');
  expect(comparison.sides[0]).toMatchObject({sum:10,won:true,net:-1});
  const end=m.match!.state.settlement!;
  expect(comparison.sides[1].won).toBe(end.winningTeam===0);
  expect(comparison.sides[1].sum).toBe(end.rankings.filter(p=>p.team===0).reduce((n,p)=>n+p.finishRank,0));
  for (const [width,height,mobile] of [[1100,650,false],[320,568,true],[844,390,true]] as const) {
    for (const [scene,paperUI,theme] of [[0,'scene',paperPanel],[1,'scene',nightPanel],[1,'xuan',paperPanel],[0,'ink',nightPanel]] as const) {
      const b=new Board(width,height,false,undefined,1,mobile);
      const finishes=comparison.path.frames.flatMap((pair,i)=>pair.some(c=>typeof c!=='string' && c.finishes.length)?[i]:[]);
      const points=comparison.path.frames.flatMap((pair,i)=>pair.some(c=>typeof c!=='string' && c.point)?[i]:[]);
      for (const frame of [undefined,0,comparison.path.swing,...finishes,...points,comparison.path.frames.length-1]) {
        b.paint({...m,scene,paperUI,rematch:{...comparison,frame}},viewFor(m.match!),paintMenu);
        const ops=b.ops.slice(b.dialogStart+1);
        expect(ops[0]?.[5]).toBe(theme.ledger);
        inspect(ops,frame===undefined?'重打对照':'牌路对照');
        const buttons=b.targets.map(t=>t.key);
        if (frame===undefined) {
          const links=comparison.sides.flatMap((s,i)=>s.ranks.filter(r=>r.stop).map(r=>'pathRank-'+i+'-'+r.seat));
          expect(buttons).toEqual(['pathOpen',...links,'endReview','revisit','again']);
        }
        else {
          expect(buttons).toEqual(expect.arrayContaining(['pathSeek','pathStart','pathSwing','pathClose']));
          expect(buttons.includes('pathPrev')).toBe(frame>0);
          expect(buttons.includes('pathNext')).toBe(frame<comparison.path.frames.length-1);
          expect(buttons.includes('pathFinish')).toBe(finishes.some(i=>i>frame));
          expect(buttons.includes('pathPoint')).toBe(points.some(i=>i>frame));
        }
        for (const {x,y,w,h,key} of b.targets) {
          expect(x>=0 && y>=0 && x+w<=b.w && y+h<=b.h).toBe(true);
          expect(b.hit((x+w/2)*b.scale,(y+h/2)*b.scale)).toBe(key);
        }
      }
    }
  }
  for (const [side,column] of comparison.sides.entries()) for(const r of column.ranks) {
    const pos=comparison.path.frames.findIndex(pair=>{
      const move=pair[side]!;
      return typeof move!=='string' && move.finishes.some(f=>f.seat===r.seat);
    });
    if (pos<0) { expect(r.stop).toBeUndefined(); continue; }
    expect(tap('pathRank-'+side+'-'+r.seat).save).toBeUndefined();
    expect(m.rematch?.frame).toBe(pos);
    expect(m.rematch?.pin).toEqual({seat:r.seat,side,frame:pos});
    send('key:escape');
    expect(m.rematch?.pin).toBeUndefined();
    expect(m.rematch?.frame).toBeUndefined();
  }
  expect(tap('pathOpen').save).toBeUndefined();
  expect(m.rematch?.frame).toBe(0);
  const stops=comparison.path.frames.flatMap((pair,i)=>i && pair.some(c=>typeof c!=='string' && c.finishes.length)?[i]:[]);
  expect(stops.length).toBeGreaterThan(1);
  for (const index of stops) {
    expect(tap('pathFinish').save).toBeUndefined();
    expect(m.rematch?.frame).toBe(index);
  }
  tap('pathStart');
  send('key:next');
  expect(m.rematch?.frame).toBe(1);
  tap('pathSwing');
  expect(m.rematch?.frame).toBe(comparison.path.swing);
  const bar=table.board.targets.find(t=>t.key==='pathSeek')!;
  const y=(bar.y+bar.h/2)*table.board.scale;
  send('down',(bar.x+1)*table.board.scale,y);
  send('drag',1200,y);
  expect(m.rematch?.frame).toBe(comparison.path.frames.length-1);
  send('cancel');
  expect(m.rematch?.frame).toBe(comparison.path.swing);
  tap('pathStart');
  expect(m.rematch?.frame).toBe(0);
  send('key:escape');
  expect(m.rematch?.frame).toBeUndefined();
  send('key:enter');
  expect(m.rematch?.frame).toBe(0);
  send('back');
  expect(m.rematch?.frame).toBeUndefined();
  expect(m.match!.state.settlement).toEqual(end);
  expect(tap('again').save).toBeUndefined();
  expect(m.match!.state).toEqual(hand);
  expect(m.match!.tape!.actions).toEqual([]);
  expect(m.rematch).toBeUndefined();
  tap('pass');
  finish();
  expect(m.rematch).toEqual(comparison);
  tap('revisit');
  expect(m.cursor?.index).toBe(23);
  expect(m.match!.state).toEqual(hand);
  expect(m.practice).toBe(false);
  tap('endReview');
  expect({career:m.career,recent:m.recent,match:m.match}).toEqual(saved);
});

it.each([[320,568],[844,390],[1220,740]])('回桌与六人准备栏随景切换，最后一人准备前房主不能抢开 %i×%i',(w,h)=>{
  for (const [scene,paperUI,theme] of [[0,'scene',paperPanel],[1,'scene',nightPanel],[1,'xuan',paperPanel],[0,'ink',nightPanel]] as const) {
    const lan=new Lan(defaults);
    const m=new Table().model;
    Object.assign(m,{lan,scene,paperUI,playing:true,sheet:'lan'});
    const board=(game:typeof live)=>({
      view:viewFor(game),avatars:game.avatars,events:[],seq:game.seq,actor:null,series:game.series,sound:'',
    });
    function draw(){
      const b=new Board(w,h,false,undefined,1,w<1000);
      b.paint(m,lan.board!.view,paintMenu);
      const ops=b.ops.slice(b.dialogStart+1);
      expect(ops[0]?.[5]).toBe(theme.ledger);
      inspect(ops,lan.phase);
      for (const t of b.targets) {
        expect(b.hit((t.x+t.w/2)*b.scale,(t.y+t.h/2)*b.scale)).toBe(t.key);
      }
      return b.targets.map(t=>t.key);
    }
    lan.board=board(live);
    lan.phase='offline';
    expect(draw()).toEqual(['back','rejoin']);
    lan.phase='returning';
    expect(draw()).toEqual(['back']);
    m.sheet='';
    lan.phase='playing';
    lan.host=true;
    lan.avatars=[0,1,2,3,4,5];
    const guests=([1,2,3,4,5] as const).map(seat=>({seat,ready:seat!==5}));
    lan.board={...board(end),guests};
    expect(draw()).not.toContain('dealLan');
    guests[4]!.ready=true;
    expect(draw()).toContain('dealLan');
    lan.host=false;
    lan.board.guests=[{seat:0,ready:true},...guests.slice(1)];
    expect(draw()).toContain('readyLan');
  }
});

it.each(['pathLeft','pathRight'])('从走科对照的 %s 改牌，能再试并回到原局，战绩不变',key=>{
  const {match}=coverRound();
  const {table,tap,send}=screen(JSON.stringify({version:1,match,settings:match.settings,scene:0,muted:true,motion:true,speed:1}));
  tap('resume');
  const m=table.model;
  const saved=structuredClone({career:m.career,recent:m.recent,match:m.match});
  tap('review');
  for(let i=0;i<8;i++) send('key:next');
  tap('retry');
  function passAndFinish() {
    for (const action of ['pass','auto','finish']) expect(tap(action).save).toBeUndefined();
    for(let i=0;i<400&&!m.match!.state.settlement;i++) expect(send('tick').save).toBeUndefined();
    expect(m.match!.state.settlement).toBeDefined();
  }
  passAndFinish();
  tap('pathOpen');
  tap('pathFinish');
  expect(tap(key).save).toBeUndefined();
  const right=key==='pathRight';
  const position=structuredClone(m.match!.state);
  expect(m.match!.seq).toBe(right?66:72);
  expect(position.seats[0].hand).toHaveLength(right?16:19);
  expect(position.turnSubState).toMatchObject({actor:0,lastPlay:{seat:right?5:4,
    cards:[{rank:'9'},{rank:'9'},{rank:'9'}]}});
  passAndFinish();
  const report=m.rematch!;
  const trialScore=structuredClone(m.match!.series);
  expect(report.labels).toEqual(right?['上次','本次']:['原局','重打']);
  if(right) {
    expect(report.sides.map(s=>[s.action,s.sum])).toEqual([['三张 J',13],['过牌',11]]);
    expect(report.origin).toBe(8);
  }
  expect(tap('again').save).toBeUndefined();
  expect(m.match!.state).toEqual(position);
  expect(m.match!.tape!.actions).toEqual([]);
  passAndFinish();
  expect(m.rematch).toEqual(report);
  tap('revisit');
  expect(m.cursor?.index).toBe(right?8:report.change!.index);
  expect(m.practice).toBe(false);
  const persisted=tap('endReview').save!;
  const disk=JSON.parse(persisted);
  expect(disk.match).toEqual(JSON.parse(JSON.stringify(saved.match)));
  expect(disk.savedTrials).toHaveLength(1);
  const restart=screen(persisted);
  restart.tap('career');
  restart.tap('archive');
  restart.tap('compare-0');
  expect(restart.table.model.rematch).toEqual(report);
  expect(restart.table.model.match!.series).toEqual(trialScore);
  if (right) {
    for (const [side,frame,step] of [[0,32,123],[1,10,90]] as const) {
      expect(restart.tap('pathRank-'+side+'-4').save).toBeUndefined();
      const replay=restart.table.model.rematch!;
      expect(replay.frame).toBe(frame);
      expect(replay.pin).toEqual({side,frame,seat:4});
      expect(replay.path.frames[frame]?.[side]).toMatchObject({index:step-1});
      restart.tap('pathClose');
      expect(restart.table.model.rematch).toEqual(report);
    }
  }
  restart.tap('again');
  expect(restart.table.model.match!.state).toEqual(position);
  restart.tap('paused');
  restart.tap('home');
  expect(restart.table.model.sheet).toBe('archive');
  expect(restart.table.model.match).toEqual(disk.match);
  // A validly encoded but truncated practice record never replaces a live game.
  disk.savedTrials[0].line.pop();
  const bad=screen(JSON.stringify(disk));
  bad.tap('career'); bad.tap('archive'); bad.tap('compare-0');
  expect(bad.table.model.sheet).toBe('archive');
  expect(bad.table.model.match).toEqual(disk.match);
  expect(bad.table.model.notice).toContain('对照无法还原');
  bad.tap('round-0');
  expect(bad.table.model.cursor!.index).toBe(0);
  expect({career:m.career,recent:m.recent,match:m.match}).toEqual(saved);
});

it('归档对照按原局关联，牌谱移出后清除，不影响另一桌未完的比赛',()=>{
  const {match}=coverRound();
  const review=new Review(match);
  const branch=review.retry(8);
  advance(branch,{type:'PASS'});
  while(!branch.state.settlement) advance(branch);
  review.remember();
  const live=deal(defaults,undefined,71);
  const first=recentRounds([],match)[0]!;
  const rounds=Array.from({length:6},(_,index)=>{
    const copy=structuredClone(first);
    copy.tape.start.matchId='new-'+index;
    return copy;
  });
  const recent=recentRounds([...rounds.slice(1),first]);
  const savedTrials=recentTrials([review.pending],recent);
  expect(savedTrials).toHaveLength(1);
  expect(recentTrials(savedTrials,recentRounds([rounds[0],...recent]))).toEqual([]);
  const raw=JSON.stringify({version:1,match:live,settings:live.settings,scene:1,muted:true,motion:true,speed:1,recent,savedTrials});
  const {tap,table}=screen(raw,320,568);
  tap('career'); tap('archive');
  expect(table.board.targets.filter(t=>t.key.startsWith('compare-')).map(t=>t.key)).toEqual(['compare-5']);
  tap('round-5');
  expect(table.model.cursor?.marks).toEqual(review.marks);
  tap('marks'); tap('nextMarks'); tap('tryKey-168');
  expect(table.model.match!.seq).toBe(166);
  tap('endReview');
  expect(table.model).toMatchObject({sheet:'marks',keyPage:1,markFocus:168,cursor:{index:0}});
  tap('mark-175');
  expect(table.board.trick?.cards.map(c=>c.id)).toEqual([150]);
  expect(tap('endReview').save).toBeUndefined();
  expect(table.model.sheet).toBe('archive');
  expect(table.model.savedTrials).toEqual(savedTrials);
  tap('compare-5');
  expect(table.model.rematch).toEqual(review.comparison());
  expect(tap('endReview').save).toBeUndefined();
  tap('back'); tap('back'); tap('resume');
  expect(table.model.match).toEqual(JSON.parse(raw).match);
});

it('吕雉开点时重打回到第 24 步，不能跳到发四后合并的第 31 步过牌',()=>{
  const {match}=coverRound();
  const {table,tap,send}=screen(JSON.stringify({version:1,match,settings:match.settings,scene:1,muted:true,motion:true,speed:1}),320,568);
  tap('resume');
  tap('review');
  for(let i=0;i<8;i++) send('key:next');
  tap('retry');
  for(const key of ['pass','auto','finish']) expect(tap(key).save).toBeUndefined();
  const m=table.model;
  for(let i=0;i<400&&!m.rematch;i++) expect(send('tick').save).toBeUndefined();
  tap('pathOpen');
  expect(tap('pathPoint').save).toBeUndefined();
  expect(m.rematch?.frame).toBe(7);
  expect(tap('pathPoint').save).toBeUndefined();
  expect(m.rematch?.frame).toBe(12);
  expect(table.board.ops.map(op=>op[5])).toEqual(expect.arrayContaining(['吕雉','开点','对 A → 单 4','改第 24 步']));
  expect(tap('pathLeft').save).toBeUndefined();
  expect(m.match!.seq).toBe(23);
  expect(m.match!.state).toEqual(new Review(match).retry(23).state);
  expect(m.match!.state.seats[5].openedPoint).toBe(false);
});

it('设置→游戏底部左右等分玩法说明与制作名单，无首页入口，返回/Esc 回设置且不写盘',()=>{
  for (const [scene, paperUI, ledger] of [[0, 'scene', 'ledger.png'], [1, 'scene', 'ledger-night.png']] as const) {
    const raw = JSON.stringify({ version: 1, settings: { ...defaults }, scene, paperUI, muted: true, motion: true, speed: 1 });
    const { table, tap, send } = screen(raw, 1100, 650);
    // Lobby must not expose a direct credits entry
    expect(table.board.targets.some(t => t.key === 'credits')).toBe(false);

    expect(tap('preferences').save).toBeUndefined();
    expect(table.model.sheet).toBe('preferences');
    const rulesBtn = table.board.targets.find(t => t.key === 'rules')!;
    const creditsBtn = table.board.targets.find(t => t.key === 'credits')!;
    expect(rulesBtn).toBeTruthy();
    expect(creditsBtn).toBeTruthy();
    expect(rulesBtn.w).toBeCloseTo(creditsBtn.w, 1);
    expect(rulesBtn.y).toBeCloseTo(creditsBtn.y, 1);
    expect(rulesBtn.x + rulesBtn.w).toBeLessThan(creditsBtn.x);

    // Open credits without saving
    const opened = tap('credits');
    expect(opened.save).toBeUndefined();
    expect(table.model.sheet).toBe('credits');
    expect(table.board.ops.slice(table.board.dialogStart + 1)[0]?.[5]).toBe(ledger);

    const texts = table.board.ops.filter(o => o[0] === 2).map(o => o[5]);
    for (const expected of [
      '制作名单',
      '齐鲁够级  ·  Qilu Gouji Contributors',
      'OpenAI Codex  ·  Google Gemini',
      'Google Antigravity (agy)',
      'OpenAI 图像生成',
      'Sound',
      'TypeScript / Rust / wgpu / winit',
      'Ma Shan Zheng (OFL)',
      'Latin Modern Roman (GUST)',
      'Lucide (ISC / MIT)',
    ]) {
      expect(texts).toContain(expected);
    }

    // Back button returns to preferences without saving
    expect(tap('back').save).toBeUndefined();
    expect(table.model.sheet).toBe('preferences');

    // Esc also returns to preferences without saving
    expect(tap('credits').save).toBeUndefined();
    expect(table.model.sheet).toBe('credits');
    expect(send('key:escape').save).toBeUndefined();
    expect(table.model.sheet).toBe('preferences');
  }
});
