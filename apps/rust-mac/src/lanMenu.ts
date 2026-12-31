import { BOT_LEVEL_NAMES, RULE_PRESETS, SERIES_NAMES } from '@gouji/shared';
import { hasTributeExchange } from '@gouji/table/tributes';
import type { Board, Model } from './paint.js';

export function lanMenu(b: Board, model: Model) {
  const { ink, accent: muted, red, jade, rim, inset, self, tile } = b.panelTheme;
  const l = model.lan!,
    x = b.w / 2,
    s = l.settings;
  const rule = [
    RULE_PRESETS[s.preset].name.split('·')[0],
    s.decks + ' 副',
    SERIES_NAMES[s.series],
    BOT_LEVEL_NAMES[s.level] + ' AI',
  ].join('  ·  ');
  if (l.board && !l.interrupted) {
    const exchange = hasTributeExchange(l.board.view);
    const y = b.panel(544, exchange ? 363 : 292, '联机对局');
    b.text(rule, x, y + 114, 17, ink, 478, true);
    b.text(
      l.host ? '对局仍在继续，解散后所有人离桌' : '对局仍在继续，离桌后由 AI 接管',
      x,
      y + 161,
      18,
      muted,
      466,
    );
    if (exchange) b.button('exchange', '进还贡', x, y + 230, 424, 53, 'light');
    const buttons = y + (exchange ? 301 : 230);
    b.button('back', '继续对局', x - 111, buttons, 202, 53, 'green');
    b.button('leaveLan', l.host ? '解散牌桌' : '离开牌桌', x + 111, buttons, 202, 53, 'light');
    return;
  }
  if (l.phase === 'menu') {
    const y = b.panel(606, 428, '好友联机');
    b.text(rule, x, y + 114, 19, ink, 530, true);
    b.text('房主沿用主菜单的对局设置，空位由 AI 补齐', x, y + 149, 16, muted, 519);
    b.button('lanHost', '创建牌桌', x - 126, y + 216, 230, 64, 'green', 23);
    b.button('lanJoin', '加入牌桌', x + 126, y + 216, 230, 64, 'light', 23);
    b.text(
      l.message || '同一局域网可直连，也可自行转发 TCP 37655',
      x,
      y + 291,
      18,
      l.message ? red : ink,
      540,
      true,
    );
    b.text('只与信任的牌友联机，联机对局不写入单机存档', x, y + 322, 15, muted, 530);
    b.button('back', '返回', x, y + 375, 204, 47, 'light');
    return;
  }
  if (l.interrupted) {
    const waiting = l.phase === 'returning';
    const y = b.panel(490, 342, waiting ? '正在回桌' : '连接中断');
    b.photo('avatar'+l.settings.avatar+'.png',x-38,y+96,76,76);
    b.text('我的座位  ·  '+(l.mine+1)+' 号',x,y+196,20,ink,388,true);
    b.text(l.message || (waiting ? '正在同步牌局…' : '断线期间由 AI 代打'),x,y+230,17,muted,422);
    b.button('back','离开牌桌',waiting?x:x-101,y+288,182,51,'light',19);
    if (!waiting) b.button('rejoin','回到牌桌',x+101,y+288,182,51,'green',19);
    return;
  }
  if (l.phase === 'connecting') {
    const y = b.panel(500, 252, l.host ? '正在开房' : '正在连接');
    b.text(l.host ? '正在获取本机地址…' : l.address, x, y + 127, 20, ink, 430);
    b.button('back', '取消', x, y + 197, 198, 49, 'light');
    return;
  }
  if (l.phase === 'join') {
    const y = b.panel(626, 540, '加入牌桌');
    const digits = l.field === 'code';
    for (const [key, label, cy] of [
      ['address', '地址', 110],
      ['code', '房码', 166],
    ] as const) {
      const focus = l.field === key;
      b.text(label, x - 231, y + cy, 18, ink, 72, true);
      b.rect(x - 188, y + cy - 24, 454, 48, focus ? jade : rim, 8);
      b.rect(x - 186, y + cy - 22, 450, 44, inset, 7);
      const value = l[key];
      b.text(
        (value.length > 35 ? '…' + value.slice(-34) : value) ||
          (key === 'address' ? 'IP 或域名，默认端口 37655' : '房主提供的六位数字'),
        x + 38,
        y + cy,
        value ? 21 : 17,
        value ? ink : muted,
        431,
        focus,
      );
      b.area(key, x - 270, y + cy - 24, 536, 48);
    }
    b.text(
      l.message || '内网穿透请填外网地址和端口，如 play.example.com:12345',
      x,
      y + 215,
      16,
      l.message ? red : muted,
      547,
    );
    const letters = l.letters && !digits;
    const rows = letters
      ? ['qwertyuiop', 'asdfghjkl', 'zxcvbnm-']
      : digits
        ? ['12345', '67890']
        : ['12345', '67890', '.-:'];
    rows.forEach((row, i) =>
      [...row].forEach((k, j) => {
        const unit = letters ? 54 : 108;
        const cx = x + (j - (row.length - 1) / 2) * unit,
          cy = y + 263 + i * (digits ? 77 : 51);
        const h = digits ? 68 : 46;
        b.rect(cx - unit / 2 + 3, cy - h / 2, unit - 6, h, tile, 7);
        b.text(k, cx, cy, 23, ink, unit - 8, true);
        b.area('char-' + k, cx - unit / 2 + 2, cy - h / 2, unit - 4, h);
      }),
    );
    if (!digits) b.button('letters', letters ? '123' : 'ABC', x - 179, y + 423, 172, 45, 'light');
    else b.button('address', '修改地址', x - 179, y + 423, 172, 45, 'light');
    b.button('delete', '退格', x, y + 423, 165, 45, 'light');
    b.button('erase', '清空', x + 179, y + 423, 172, 45, 'light');
    b.button('back', '返回', x - 147, y + 485, 215, 51, 'light');
    b.button(digits ? 'connect' : 'code', digits ? '加入牌桌' : '输入房码', x + 111, y + 485, 277, 51, 'green');
    return;
  }
  const y = b.panel(610, 492, '等待牌友');
  b.text(rule, x, y + 108, 17, ink, 538, true);
  const addr = l.host ? (l.addresses[l.addressIndex] ?? '本机 IPv4 地址 + 端口 37655') : l.address;
  b.text(addr, x, y + 151, 24, jade, 510, true);
  b.text('房码  ' + l.code, x, y + 189, 22, red, 294, true);
  if (l.host && l.addresses.length > 1) b.button('switchIP', '切换网卡', x + 185, y + 187, 124, 36, 'light', 15);
  l.avatars.forEach((a, i) => {
    const cx = x + ((i % 2) - 0.5) * 262,
      cy = y + 242 + 47 * Math.floor(i / 2);
    b.rect(cx - 124, cy - 21, 248, 42, i === l.mine ? self : tile, 7);
    if (a === null && !l.host) b.area('sit-' + i, cx - 124, cy - 21, 248, 42);
    if (a !== null) b.photo('avatar' + a + '.png', cx - 116, cy - 18, 36, 36);
    b.text(
      i +
        1 +
        ' 号  ·  ' +
        (a === null ? (l.host ? '空位' : '换到这里') : i ? '牌友' + (i + 1) : '房主') +
        (i === l.mine ? '（我）' : ''),
      cx + 15,
      cy,
      17,
      i === l.mine ? jade : ink,
      190,
      true,
    );
  });
  b.text(
    l.message || (l.host ? '同列为联邦，开局时 AI 自动补位' : '同列为联邦，点空位换座，等待房主开局'),
    x,
    y + 387,
    17,
    l.message ? red : muted,
    523,
  );
  b.button('back', l.host ? '解散牌桌' : '离开牌桌', l.host ? x - 126 : x, y + 438, 225, 50, 'light');
  if (l.host) b.button('dealLan', '开始对局  ' + l.count + '/6', x + 119, y + 438, 240, 50, 'green');
}
