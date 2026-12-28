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
  tap('resume.png');
  for (const key of ['RotateCcw.png','Images.png','History.png','LogOut.png','100%'])
    assert.ok(!f.ops.some(o => o[5] === key),key);
  tap('Pause.png');
  assert.equal(tap('+').zoom,110);
  assert.equal(tap('110%').zoom,100);
  tap('玩法说明');
  send('key:escape');
  point('牌局暂停');
  assert.equal(tap('漆案').lacquer, true);
  assert.equal(tap('素笺').paperUI, true);
  assert.equal(tap('牌桌动画').motion, false);
  assert.equal(tap('出牌速度   1×').speed, 2);
  assert.equal(tap('全部声音').muted, true);
  tap('声音设置');
  assert.equal(tap('帽').audio.hat, true);
  assert.equal(tap('双流').audio.table, true);
  assert.equal(tap('全部声音').muted, false);
  tap('完成');
  point('继续对局');
  tap('牌局记录');
  send('key:escape');
  point('牌局暂停');
  for (const title of ['明湖春晓', '泰山夜月', '崂山观海', '秋山红叶', '瑞雪山居']) {
    tap(title);
    for (const op of f.ops) if (op[0]===1) assert.ok(fs.existsSync('build/assets/'+op[5]),op[5]);
  }
  tap('继续对局');
  assert.ok(f.ops.every(o => o[5] !== '牌局暂停'));
  tap('Pause.png');
  tap('存档返回');
  tap('对局设置');
  assert.equal(tap('四副牌').settings.decks, 4);
  assert.equal(tap('大师').settings.level, 'master');
  assert.equal(tap('五局三胜').settings.series, 'best5');
  tap('完成');
  point('resume.png');
  console.log('OK', w, h);
}
