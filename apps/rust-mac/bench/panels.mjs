import { writePanelReview } from '../../../scripts/panel-review.mjs';
// Drive the preview bundle and replay its input events through the actual Metal
// renderer. Only synthetic saves under the acceptance directory are touched.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { panelSample, panelThemes } from '../../web/qa/panelSample.mjs';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const app = resolve(root, 'apps/rust-mac/dist/齐鲁够级 · 棋逢对手.app/Contents');
const bytes = readFileSync(join(app,'Resources/assets/game.js'),'utf8');
const out = join(root,'artifacts/acceptance','metal-'+new Date().toISOString().replaceAll(':','-'));
console.log('验收目录',out);
const { hand, last, burn, duel, live,opening,end, index, paying, returning, paid, exempt } = await panelSample();
const results = [];
for (const theme of panelThemes) {
  for (const [sample,match] of [['table',hand],['duel',duel],['live',live],['opening',opening],['end',last],['burn',burn],['pay',paying],['repay',returning],['paid',paid],['exempt',exempt]]) {
    const dir = join(out,theme.name+'-'+sample);
    mkdirSync(dir,{recursive:true});
    const save = JSON.stringify({
      version:1,match,settings:match.settings,scene:theme.scene==='taishan'?1:0,
      speed:1,motion:true,muted:true,paperUI:theme.paper==='ink'?'ink':theme.paper==='xuan',
      preferences:{confirmPlay:sample==='burn'},
    });
    writeFileSync(join(dir,'rust.json'),save);
    const game = vm.runInNewContext(bytes+';Qilu');
    const events = [];
    let frame, time=0;
    const send = (type, elapsed=500, snap=null, x=0, y=0) => {
      time+=elapsed;
      frame=JSON.parse(game.dispatch(JSON.stringify([type,1100,650,x,y,type==='load'?save:'',[0,0,0,0],time,1,false])));
      events.push([type,x,y,time,sample,snap]);
    };
    const tap = label => {
      const op=frame.ops.findLast(o=>o[0]===2 && o[5]===label);
      assert(op,'未找到按钮 '+label);
      const x=op[1]*frame.scale, y=op[2]*frame.scale;
      send('down',80,null,x,y);
      send('up',50,null,x,y);
    };
    const has = name => frame.ops.some(o=>o[5]===name);
    const check = (name,title,ms=480) => {
      send('frame',ms,name);
      assert(has(theme.dark?'ledger-night.png':'ledger.png'),theme.name+' '+name+' 底色');
      assert(has(title),name+' '+title);
    };
    const menu = key=>send('key:menu-'+key);
    send('load',1000);
    if (sample==='table') {
      for (const [key,title] of [['journey','山东够级江湖'],['arena','齐鲁守擂'],['challenges','残局挑战'],['career','牌友生涯'],['options','开局准备']]) {
        menu(key);
        check(key,title);
        menu('back');
      }
      menu('resume');
      send('peekDown');
      check('peek','上一轮');
      send('peekUp');
      send('key:escape');
      check('pause','牌局暂停');
      assert(has(theme.dark?'History-night.png':'History.png'));
      menu('preferences');
      check('games','智能跟牌');
      for (const [key,title] of [['graphics','界面缩放'],['audio','音乐音量'],['controls','出牌快捷键']]) {
        menu(key);
        check(key,title);
      }
      menu('back');
      menu('history');
      check('history','出牌记录  ·  第 1 局');
    } else if (sample==='duel') {
      menu('resume');
      send('peekDown');
      check('recent','上一轮');
      assert(has('单 10') && has('单 2') && has('过'));
      send('key:prev');
      check('earlier','上一轮');
      assert(has('单 5') && has('单 9') && !has('单 10'));
      send('key:next');
      assert(has('单 10'));
      send('peekUp');
      assert(!has('上一轮') && !frame.save);
    } else if (sample==='opening' || sample==='live') {
      menu('resume');
      send('peekDown');
      if (sample==='live') {
        assert(has('上一轮') && has('本轮  ›'));
        send('key:next');
      }
      check(sample,'本轮');
      assert(has('过') && has(sample==='live'?'三张 J':'单 A'));
      assert(has(sample==='live'?'你跟牌 · 3 张':'你跟牌 · 1 张'));
      send('key:prev');
      assert(sample==='live'?has('上一轮'):has('单 5'));
      send('peekUp');
      assert(!has('本轮') && !frame.save);
    } else if (sample==='pay' || sample==='repay') {
      const pay=sample==='pay';
      const title=pay?'我进贡 3 张':'我还贡 2 张';
      const detail=pay?'给秦琼 小王 · 王羲之 对 2':'给秦琼 5 · 唐赛儿 6';
      menu('resume');
      send('frame',1500,pay?'payment':'repayment');
      assert(has(title) && has(detail));
      tap(title);
      check(pay?'pending':'returnPlan','本局进还贡');
      assert(pay ? has('待交 2 张') && has('小王') && has('对 2') : has('按选牌顺序还贡') && has('5') && has('6'));
      menu('back');
      assert(has(title) && has(detail));
      send('key:enter');
      const submitted=JSON.parse(frame.save).match;
      assert.equal(submitted.seq,match.seq+1);
      assert.deepEqual(submitted.tape.actions.at(-1),pay ? {type:'SUBMIT_TRIBUTE',cardIds:[106,48,49]} : {type:'RETURN_TRIBUTE',cardIds:[172,68]});
    } else if (sample==='paid' || sample==='exempt') {
      menu('resume');
      send('key:escape');
      menu('history');
      menu('exchange');
      if (sample==='exempt') check('waiver','吕雉抗贡 · 全桌免交');
      else {
        check('exchange','本局进还贡');
        assert(has('暗还 1 张'));
      }
      menu('back');
      assert(has('出牌记录  ·  第 2 局'));
    } else if (sample==='burn') {
      menu('resume');
      send('key:h');
      send('suspend');
      assert.deepEqual(JSON.parse(frame.save).match.selection,{seq:46,ids:[160]});
      send('wake');
      menu('back');
      send('key:enter');
      check('confirm','确认烧牌？');
      assert.ok(has('cardSJ.png'));
      menu('back');
      assert.equal(frame.save,undefined);
      send('key:enter');
      menu('playNow');
      const played=JSON.parse(frame.save).match;
      assert.equal(played.seq,47);
      assert.deepEqual(played.tape.actions.at(-1),{type:'PLAY_CARDS',cardIds:[160],asBurn:true});
    } else {
      menu('resume');
      send('tick',1000);
      const settled=JSON.parse(frame.save);
      check('reveal',end.moment.kind,1150);
      check('report','回看'+end.moment.kind,2000);
      menu('dues');
      check('dues','下局贡单');
      assert(has('我应交 3 张') && has('联邦净贡 -1'));
      menu('back');
      assert(has('回看'+end.moment.kind));
      menu('highlight');
      send('frame',500,'replay');
      const player=end.seats[end.moment.seat].nickname;
      assert(frame.ops.some(o=>o[0]===2 && o[5].startsWith('第 '+(index+1)+' /') && o[5].includes(player+' 为 秦琼 护三')), '复盘应定位到同一手');
      for (const card of end.moment.cards) assert(has('card'+card.rank+(card.suit??'')+'.png'),'关键牌未显示');
      tap('关键手');
      check('marks','关键手');
      assert(has('第 169 手') && has('第 176 手') && has('第 180 手'));
      assert.equal(frame.ops.filter(o=>o[0]===2 && o[5]==='重打').length,1);
      send('key:prev');
      send('key:r');
      assert(has('返回列表') && has('原局 · 四张9贴2') && has('card2D.png') && !frame.save);
      tap('返回列表');
      assert(has('关键手') && has('第 176 手'));
      tap('重打');
      assert(has('返回列表') && has('card2D.png') && !frame.save);
      tap('返回列表');
      send('key:enter');
      assert(frame.ops.some(o=>o[0]===2 && o[5].startsWith('第 169 /') && o[5].endsWith('秦琼 闷住 我')));
      send('frame',500,'rewind');
      tap('改第167手');
      send('frame',500,'trial');
      assert(has('返回复盘') && has('原局 · 四张9贴2') && has('出牌') && !frame.save);
      tap('返回复盘');
      assert(has('改第167手') && !frame.save);
      tap('关键手');
      tap('上一页');
      tap('第 124 手');
      assert(has('改第122手'));
      tap('关键手');
      send('key:escape');
      assert(frame.ops.some(o=>o[0]===2 && o[5].startsWith('第 124 /') && o[5].endsWith('我 开点')));
      send('key:escape');
      check('return','回看'+end.moment.kind);
      menu('review');
      for(let i=0;i<8;i++) send('key:next',55);
      assert(has('从此重打'));
      send('key:enter');
      send('key:p');
      tap('托管');
      tap('直接结算');
      for(let i=0;i<350 && frame.after;i++){
        send('tick',frame.after);
        assert(!frame.save,'重打不得覆盖存档');
      }
      check('rematch','重打对照',4000);
      assert(has('单 A') && has('过牌'));
      tap('头科');
      check('rank','牌路对照');
      assert(has('第 84 步') && has('第 73 步') && has('50 / 107') && !frame.save);
      send('key:escape');
      tap('二科');
      assert(has('第 123 步') && has('第 150 步') && has('82 / 107') && !frame.save);
      tap('返回对照');
      tap('被闷');
      assert(has('第 169 步') && has('本轮结束') && has('92 / 107'));
      tap('返回对照');
      tap('看牌路');
      check('path','牌路对照');
      assert(has('cardAS.png') && has('过牌') && has('第 9 步'));
      for (const [n,pos] of [8,13,26,35,58,63,71,75].entries()) {
        tap('开点变化');
        assert(has(pos+' / 107') && has(pos===58?'弃点':'开点') && !frame.save);
        if (n===1) {
          check('point','牌路对照');
          assert(has('吕雉') && has('对 A → 单 4') && has('改第 24 步') && !has('改第 31 步'));
        }
        if (pos===58) {
          check('forfeit','牌路对照');
          assert(has('鲁班') && has('第 102 步'));
        }
      }
      assert(!has('开点变化'));
      tap('首次分歧');
      send('key:next');
      assert(!has('第 9 步'));
      send('key:prev');
      assert(has('第 9 步'));
      tap('领牌变化');
      check('swing','牌路对照');
      assert(has('第 13 步') && has('第 15 步') && has('单 6') && has('四张 5'));
      tap('跳到走科');
      check('finish','牌路对照');
      assert(has('第 84 步') && has('第 73 步') && has('头科'));
      assert(has('改第 73 步') && has('改第 67 步'));
      for (let i=0;i<4;i++) tap('跳到走科');
      assert(has('我  被闷 · 大落') && has('第 169 步'));
      tap('首次分歧');
      assert(has('第 9 步'));
      send('key:escape');
      assert(has('重打对照'));
      send('key:enter');
      assert(has('牌路对照'));
      for (let i=0;i<3;i++) send('key:next');
      assert(has('第 13 步') && has('第 15 步'));
      tap('跳到走科');
      tap('改第 67 步');
      assert(has('过') && has('吕雉') && has('三张 9') && has('跟 3 张，或过'),frame.ops.filter(o=>o[0]===2).map(o=>o[5]).join(' '));
      send('key:p');
      tap('托管');
      tap('直接结算');
      for(let i=0;i<350 && frame.after;i++){
        send('tick',frame.after);
        assert(!frame.save,'再次重打不得覆盖存档');
      }
      check('revise','重打对照',4000);
      const heading=()=>frame.ops.find(o=>o[0]===2 && o[5].startsWith('重打  ·'))?.[5];
      const score=heading();
      assert(score?.includes('0 ∶ 1'),score);
      assert(has('上次') && has('本次') && has('三张 J') && has('过牌') && has('回到原局'));
      tap('看牌路');
      assert(has('第 67 步'));
      tap('返回对照');
      menu('revisit');
      assert(frame.ops.some(o=>o[0]===2 && o[5].startsWith('第 9 /') && o[5].includes('单 A')));
      send('key:escape');
      assert(has('回看'+end.moment.kind));
      const persisted=JSON.parse(frame.save);
      assert.deepEqual(persisted.match,settled.match);
      assert.deepEqual(persisted.career,settled.career);
      assert.equal(persisted.savedTrials[0].start,66);
      assert.equal(persisted.savedTrials[0].base.origin,8);
      menu('home');
      menu('career');
      menu('archive');
      check('saved','最近牌谱');
      tap('对照');
      check('reopened','重打对照');
      assert.equal(heading(),score,'重开后顶部比分不一致');
      assert(has('上次') && has('本次') && has('三张 J') && has('过牌') && has('回到原局'));
      tap('看牌路');
      assert(has('第 67 步'));
      send('key:escape');
      tap('返回牌谱');
      assert(has('最近牌谱'));
      menu('study-0');
      // The native replay is timed independently of the JS fixture driver.
      // Allow both to finish the background lesson generator.
      for(let i=0;i<40;i++) send('tick',16);
      check('coach','私人教练');
      assert(has('单 2') && has('过牌') && has('看推演'));
      tap('看推演');
      check('projection','两路推演');
      assert(has('第 120 步') && has('单 2') && has('过牌'));
      tap('开点变化');
      check('coachPoint','两路推演');
      assert(has('5 / 32') && has('六张 10 → 单 4') && has('开点') && !frame.save);
      tap('领牌变化');
      check('coachLead','两路推演');
      assert(has('六张 10') && has('对 9') && has('秦琼'));
      tap('跳到走科');
      check('coachFinish','两路推演');
      assert(has('二科') && has('第 132 步'),'秦琼本手应走二科');
      send('key:escape');
      assert(has('看推演') && !frame.save);
      menu('back');
      assert(has('最近牌谱'));
    }
    writeFileSync(join(dir,'events.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n');
    const timings=JSON.parse(execFileSync(join(app,'MacOS/qilu-metal'),['--bench',dir],{encoding:'utf8'}));
    assert.equal(timings.length,events.length);
    writeFileSync(join(dir,'timing.json'),JSON.stringify(timings));
    for (const [, , , , , name] of events) if (name) {
      const image=readFileSync(join(dir,'rust-'+name+'.png'));
      assert.equal(image.readUInt32BE(16),2200);
      assert.equal(image.readUInt32BE(20),1300);
      results.push({theme:theme.name,sample,name});
    }
    console.log('PASS',theme.name,sample);
  }
}
writeFileSync(join(out,'panels.json'),JSON.stringify(results,null,2));
console.log(results.length+' 张 Metal 截图');
console.log(writePanelReview(out,{metal:out,study:true,transfers:true,live:true,marks:true,rewind:true}));
