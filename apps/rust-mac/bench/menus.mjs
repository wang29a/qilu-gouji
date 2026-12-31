import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync('build/assets/game.js', 'utf8');
const fixture = fs.readFileSync('build/six.json', 'utf8');
for (const [w, h] of [[820, 510], [1100, 650], [1440, 900]]) {
  const game = vm.runInNewContext(code + ';Qilu');
  let now = 1000;
  let f;
  const send = (type, x = 0, y = 0) => {
    const args = [type, w, h, x, y, type === 'load' ? fixture : '', [0, 0, 0, 0], now += 500, 1, false];
    f = JSON.parse(game.dispatch(JSON.stringify(args)));
  };
  function point(text) {
    const op = f.ops.findLast(o => o[5] === text);
    assert.ok(op, text);
    const k = op[0] === 1 ? 0.5 : 0;
    const x = (op[1] + k * op[3]) * f.scale, y = (op[2] + k * op[4]) * f.scale;
    assert.ok(x > 0 && x < w && y > 0 && y < h);
    return [x, y];
  }
  function tap(text) {
    send('frame');
    const pos = point(text);
    send('hover', ...pos);
    send('down', ...pos);
    send('up', ...pos);
    return f.save && JSON.parse(f.save);
  }
  send('load');
  tap('设置');
  point('游戏设置');
  tap('画面');
  assert.equal(tap('30').preferences.fps,30);
  assert.equal(tap('垂直同步').preferences.vsync,false);
  assert.equal(tap('1024×640').preferences.resolution,0);
  assert.equal(tap('全屏模式').preferences.fullscreen,true);
  assert.equal(tap('全屏模式').preferences.fullscreen,false);
  assert.equal(tap('泰山月夜').scene, 1);
  point('ledger-night.png');
  point('gold-button.png');
  tap('素笺');
  point('ledger.png');
  tap('随景');
  point('ledger-night.png');
  assert.equal(tap('明湖春晓').scene, 0);
  assert.equal(tap('夜色').paperUI, 'ink');
  point('ledger-night.png');
  tap('随景');
  point('ledger.png');
  tap('声音');
  const slider = point('音乐音量');
  send('down',w/2,slider[1]);
  send('drag',w/2+60*f.scale,slider[1]);
  send('up',w/2+60*f.scale,slider[1]);
  assert.equal(JSON.parse(f.save).preferences.volume.music,64);
  tap('操作');
  assert.equal(tap('出牌快捷键').preferences.enterPlay,false);
  tap('H');
  send('key:g');
  point('G 已用于「选够级牌」');
  send('key:k');
  assert.equal(JSON.parse(f.save).preferences.keys.hint,'k');
  tap('游戏');
  assert.equal(tap('1.5×').preferences.animationRate,1.5);
  tap('恢复默认');
  tap('取消');
  tap('恢复默认');
  const reset = tap('确认恢复');
  assert.equal(reset.preferences.volume.music,100);
  assert.equal(reset.preferences.keys.hint,'h');
  assert.equal(reset.preferences.fps,60);
  assert.equal(reset.preferences.animationRate,1);
  assert.deepEqual(reset.match,JSON.parse(fixture).match);
  for (const [name, key] of [['智能跟牌','smartFollow'], ['出牌二次确认','confirmPlay'], ['开局发牌动画','openingDeal']]) {
    if (key === 'confirmPlay') tap(name);
    const save = tap(name);
    assert.equal(save.preferences[key], false);
    assert.deepEqual(save.match, JSON.parse(fixture).match);
    if (key !== 'confirmPlay') assert.equal(tap(name).preferences[key], true);
  }
  tap('玩法说明');
  send('key:escape');
  point('智能跟牌');
  tap('完成');
  tap('退出');
  point('退出游戏？');
  tap('取消');
  assert.ok(!f.requestExit);
  tap('resume.png');
  for (const key of ['RotateCcw.png','Images.png','History.png','LogOut.png','100%'])
    assert.ok(!f.ops.some(o => o[5] === key),key);
  tap('Pause.png');
  tap('设置');
  tap('画面');
  assert.equal(tap('+').zoom,110);
  assert.equal(tap('110%').zoom,100);
  point('游戏设置');
  assert.equal(tap('漆案').lacquer, true);
  assert.equal(tap('素笺').paperUI, true);
  tap('游戏');
  assert.equal(tap('牌桌动画').motion, false);
  assert.equal(tap('舒缓').speed, 0.75);
  assert.equal(tap('轻快').speed, 2);
  tap('声音');
  assert.equal(tap('全部声音').muted, true);
  assert.equal(tap('读作帽').audio.hat, true);
  assert.equal(tap('双流').audio.table, true);
  assert.equal(tap('全部声音').muted, false);
  point('游戏设置');
  send('key:escape');
  point('继续对局');
  tap('牌局记录');
  send('key:escape');
  point('牌局暂停');
  tap('设置');
  tap('画面');
  for (const title of ['泰山月夜', '崂山听涛', '泰山秋色', '泉城初雪','明湖春晓']) {
    tap(title);
    for (const op of f.ops) if (op[0]===1) assert.ok(fs.existsSync('build/assets/'+op[5]),op[5]);
  }
  tap('完成');
  tap('继续对局');
  assert.ok(f.ops.every(o => o[5] !== '牌局暂停'));
  tap('Pause.png');
  tap('存档返回');
  tap('另开新局');
  tap('山东竞技·单3单4');
  point('选择玩法');
  const changed = tap('青岛传统·原味联邦版');
  assert.equal(changed.settings.preset,1);
  assert.equal(changed.match.settings.preset, 0);
  point('开局准备');
  assert.equal(tap('四副牌').settings.decks, 4);
  assert.equal(tap('大师').settings.level, 'master');
  assert.equal(tap('五局三胜').settings.series, 'best5');
  tap('开始比赛');
  point('确认重开');
  send('key:enter');
  point('开局准备');
  tap('返回');
  point('resume.png');
  send('key:next');
  send('key:enter');
  point('开局准备');
  send('key:escape');
  send('key:enter');
  point('Pause.png');
  send('key:escape');
  point('牌局暂停');
  send('key:enter');
  point('Pause.png');
  tap('Pause.png');
  tap('存档返回');
  tap('退出');
  tap('退出游戏');
  assert.equal(f.requestExit, true);
  console.log('OK', w, h);
}

// A new installation should support starting, pausing, saving, and
// continuing entirely from the keyboard, including after an app restart.
{
  let game, frame, save = '', now = 0;
  function send(type) {
    if (type === 'load') game = vm.runInNewContext(code + ';Qilu');
    const args = [type, 1100, 650, 0, 0, type === 'load' ? save : '', [0,0,0,0], now += 500, 1, false];
    frame = JSON.parse(game.dispatch(JSON.stringify(args)));
    if (frame.save) save = frame.save;
  }
  function expectPage(text) {
    assert.ok(frame.ops.some(op => op[5] === text), text);
  }
  send('load');
  expectPage('quick.png');
  send('key:next');
  send('key:enter');
  expectPage('开局准备');
  send('key:enter');
  expectPage('Pause.png');
  const savedMatch = JSON.parse(save).match;
  send('key:escape');
  expectPage('牌局暂停');
  send('key:prev');
  send('key:enter');
  expectPage('resume.png');
  send('load');
  send('key:enter');
  expectPage('Pause.png');
  assert.deepEqual(JSON.parse(save).match,savedMatch);
  console.log('OK fresh profile, keyboard start, pause, save and restart');
}

// Exercise the packaged opening positions through ordinary controls. Do not
// inject a solution or expose the player's real checkpoint to the test.
{
  const game = vm.runInNewContext(code + ';Qilu');
  let frame, now = 0, saved;
  function send(type) {
    const args = [type,1100,650,0,0,type==='load' ? fixture : '',[0,0,0,0],now+=1800,1,false];
    frame = JSON.parse(game.dispatch(JSON.stringify(args)));
    if (frame.save) saved = JSON.parse(frame.save);
  }
  const visible = label => frame.ops.some(o => o[0] === 2 && o[5] === label);
  send('load');
  send('key:menu-challenges');
  send('key:menu-puzzle-0');
  send('key:enter');
  for (let i=0; i<35; i++) {
    for (let n=0; n<45 && !visible('破局') && !visible('未破局'); n++) {
      if (frame.after) send('tick');
      else {
        if (visible('提示')) send('key:h');
        send(visible('过牌') ? 'key:p' : 'key:enter');
      }
    }
    assert.ok(visible('破局'), '未能破局 '+(i+1));
    assert.deepEqual(saved.solved,Array.from({length:i+1},(_,n)=>n));
    assert.deepEqual(saved.match,JSON.parse(fixture).match);
    if (i<34) send('key:enter');
  }
  assert.ok(!visible('下一关'));
  console.log('OK all 35 packaged challenges and unchanged primary match');
}
