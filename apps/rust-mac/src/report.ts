import { lanterns } from './arena.js';
import { arenaSummary, arenaBout, arenaNames, JOURNEY, journeyReward, ACHIEVEMENTS, ACHIEVEMENT_GROUPS, BOT_LEVEL_NAMES, RANK_LABELS, SERIES_NAMES, type Achievement } from '@gouji/shared';
import { ACHIEVEMENT_SEAL_GLYPHS } from '@gouji/table/career';
import type { Board, Model } from './paint.js';
import { tier } from './career.js';

const ink = '143C37', jade = '146352', red = 'A43624', bronze = '815329';
const rim = 'D9BF8F', cream = 'FFF3D4', pale = 'F5E9CF';
const seals = ACHIEVEMENT_GROUPS.flatMap(group => group.keys);

function imprint(b: Board, id: Achievement, x: number, y: number, size: number, earned: boolean) {
  const fill = earned ? red : 'E2D6BE';
  const line = earned ? 'FFDCA3' : 'AF9B78';
  const l = x - size / 2, t = y - size / 2;
  b.rect(l, t, size, size, fill, 4);
  b.rect(l+2, t+2, size-4, size-4, line, 3);
  b.rect(l+3, t+3, size-6, size-6, fill, 2);
  b.text(ACHIEVEMENT_SEAL_GLYPHS[id], x, y, size * 0.67, earned ? cream : '74654D', size-6, true);
}

export function careerPage(b: Board, m: Model) {
  const x = b.w / 2, c = m.career;
  if (m.sheet === 'archive') {
    const height = 174 + m.recent.length*56;
    const y = b.panel(618, height, '最近牌谱');
    m.recent.forEach((r,i) => {
      const cy = y + 115 + 56*i, color = r.won ? jade : red;
      if (i) b.rect(x-264,cy-28,528,1,rim);
      b.rect(x-260,cy-18,36,36,color,5);
      b.text(r.won ? '胜' : '负',x-242,cy,20,cream,32,true);
      b.text(r.tape.start.rules.name.split('·')[0],x-156,cy,18,ink,116,true);
      b.text(BOT_LEVEL_NAMES[r.settings.level],x-62,cy,16,bronze,58);
      b.text('第 '+r.tape.start.roundNumber+' 局',x+19,cy,16,bronze,95);
      b.text(RANK_LABELS[r.rank],x+109,cy,18,ink,64,true);
      b.text((r.score > 0 ? '+' : '')+r.score,x+184,cy,19,color,74,true);
      b.area('round-'+i,x-269,cy-26,474,52);
      b.button('study-'+i,'教练',x+240,cy,59,41,'light',15);
    });
    b.button('back','返回',x,y+height-55,218,50,'green');
    return;
  }
  if (m.sheet === 'seals') {
    const y = b.panel(618, 490, '齐鲁印谱');
    const selected = seals[m.page] ?? seals[0];
    seals.forEach((id, i) => {
      const cx = x + (i % 4 - 1.5) * 135, cy = y + 130 + 85 * Math.floor(i / 4);
      const owned = c.badges.includes(id);
      if (selected === id) {
        b.rect(cx-64, cy-40, 128, 80, 'BF9557', 8);
        b.rect(cx-63, cy-39, 126, 78, 'FFF4D9', 7);
      }
      imprint(b, id, cx, cy-12, 40, owned);
      b.text(ACHIEVEMENTS[id][0], cx, cy+24, 16, owned ? red : ink, 124, true);
      b.area('seal-'+i, cx-64, cy-40, 128, 80);
    });
    b.rect(x-260, y+350, 520, 1, rim);
    b.text(ACHIEVEMENTS[selected][1], x, y+386, 18, ink, 537);
    b.button('back', '返回', x, y+436, 210, 49, 'green');
    return;
  }

  const y = b.panel(618, 484, '牌友生涯');
  const t = tier(c);
  b.photo('avatar'+m.settings.avatar+'.png', x-255, y+98, 82, 82);
  b.text(t.title, x-82, y+116, 26, ink, 151, true);
  if (t.nextTitle) b.text(t.nextTitle, x+202, y+120, 17, bronze, 112, true);
  b.rect(x-144, y+145, 395, 6, 'DFCEAB', 3);
  const fraction = t.nextAt ? (t.exp-t.floor)/(t.nextAt-t.floor) : 1;
  if (fraction) b.rect(x-144, y+145, 395*fraction, 6, jade, 3);
  b.text('阅历  '+t.exp+(t.nextAt ? ' / '+t.nextAt : ''), x-78, y+172, 15, ink, 158);
  b.text('最高连胜  '+c.best+' 局', x+185, y+172, 15, ink, 149);
  const fields = [
    ['对局', c.count], ['联邦胜率', c.count ? Math.round(c.wins*100/c.count)+'%' : '—'],
    ['头科', c.places[0]], ['烧成', c.successes], ['抓闷', c.traps],
  ];
  b.rect(x-265, y+201, 530, 87, 'E9E3CB', 6);
  fields.forEach(([label, value], i) => {
    const cx = x+(i-2)*106;
    if (i) b.rect(cx-53, y+221, 1, 47, rim);
    b.text(String(value), cx, y+231, 26, jade, 98, true);
    b.text(String(label), cx, y+265, 16, ink, 98);
  });
  b.text('齐鲁印谱   '+c.badges.length+' / '+seals.length, x-175, y+320, 19, ink, 190, true);
  b.text('›', x+243, y+317, 27, bronze, 32);
  b.area('seals', x-268, y+299, 536, 44);
  seals.forEach((id,i) => {
    const cx = x+(i-5.5)*44;
    imprint(b, id, cx, y+365, 36, c.badges.includes(id));
    b.area('seal-'+i,cx-22,y+343,44,44);
  });
  if (m.recent.length) b.button('archive','最近牌谱',x-139,y+428,234,50,'light');
  else if (m.match) b.button('history','牌局记录',x-139,y+428,234,50,'light');
  b.button('back','返回',m.match || m.recent.length ? x+123 : x,y+428, m.match || m.recent.length ? 262 : 222,50,'green');
}

export function roundReport(b: Board, model: Model) {
  const m = model.match!, lan = model.lan?.board;
  const end = (lan ? lan.view.settlement : m.state.settlement)!, series = lan ? lan.series : m.series;
  const reward = lan ? undefined : m.reward, earned = reward?.earned ?? [];
  const extraRow = !model.practice && earned.length > 5 ? 49 : 0;
  const height = 488 + extraRow;
  const x = b.w/2, y = (b.h-height)/2;
  const teams = [0,1].map(team => end.rankings.filter(p => p.team === team).sort((a,b) => a.finishRank-b.finishRank));
  const sums = teams.map(rows => rows.reduce((sum,p) => sum+p.finishRank,0));
  const winner = end.winningTeam === 0 ? '我方' : '对方';
  const outcome = sums[end.winningTeam] === 6 ? '包揽前三'
    : teams[end.winningTeam][0].finishRank !== 1 ? '逆转' : '胜出';
  const arena = !lan && !model.practice ? m.arena : undefined;
  const title = arena?.lights===0 ? '守擂落败' : series.result === null ? winner + outcome
    : series.result === 'draw' ? '比赛平局' : series.result === 0 ? '比赛获胜' : '比赛失利';
  b.photo('ledger.png',x-313,y,626,height);
  b.photo('stroke.png',x-148,y+18,296,60);
  b.text(title,x,y+47,29,cream,211,true);
  b.text('第 '+end.roundNumber+(arena?' 擂':' 局'),x-210,y+47,18,bronze,126,true);
  b.text(arena ? arenaNames[arena.mode] : series.result === null ? SERIES_NAMES[series.mode] : '本局'+winner+'胜',x+210,y+47,17,bronze,130,true);
  teams.forEach((rows,i) => {
    const cx = x+(i-0.5)*284, color = i ? '893B30' : jade;
    b.rect(cx-136,y+80,272,34,color,5);
    b.text(i ? '对方' : '我方',cx-91,y+97,17,cream,76,true);
    b.text('名次和  '+sums[i],cx,y+97,15,cream,105);
    b.text('得分',cx+99,y+97,15,cream,56);
    rows.forEach((r,j) => {
      const cy = y+144+54*j;
      if (r.seat === 0) b.rect(cx-136,cy-25,272,50,'D5E5D1',5);
      if (j) b.rect(cx-130,cy-27,260,1,rim);
      b.text(RANK_LABELS[r.finishRank],cx-104,cy,18,color,57,true);
      b.photo('avatar'+(lan ?? m).avatars[r.seat]+'.png',cx-73,cy-19,38,38);
      const notes = [r.openedPoint ? '开点' : '',r.wasMened ? '被闷' : '',r.shaoCount ? '烧成'+r.shaoCount : ''].filter(Boolean);
      b.text(r.nickname,cx+20,cy-(notes.length ? 10 : 0),18,ink,102,true);
      b.text(notes.join(' · '),cx+20,cy+12,14,bronze,109);
      b.text((r.scoreDelta>0 ? '+' : '')+r.scoreDelta,cx+99,cy,19,ink,56,true);
    });
  });
  b.rect(x-276,y+282,552,1,rim);
  b.text('胜局 '+series.wins.join(' ∶ ')+'    积分 '+series.points.join(' ∶ ')+
    ((lan ? lan.view : m.state).rules.tribute.enabled ? '    我方净贡 '+(series.netA > 0 ? '+' : '')+series.netA : ''),x,y+306,16,bronze,556);
  if (lan && model.lan) {
    const host = model.lan.host;
    b.text(host ? (model.lan.message || '联机对局  ·  由房主开始下一局') : '等待房主发牌',x,y+361,18,ink,535);
    b.button('leaveLan',host?'解散牌桌':'离开牌桌',host?x-119:x,y+430,210,52,'light');
    if (host && model.lan.count >= 2) b.button('dealLan',series.result===null?'下一局':'再来一场',x+119,y+430,210,52,'green');
    return;
  }
  if (model.practice) {
    b.text('重打不计入生涯',x,y+361,18,ink,535);
    b.button('endReview',model.archived ? '返回牌谱' : '返回原战报',x,y+430,260,52,'green');
    return;
  }
  if (arena) {
    const end=!arena.lights;
    b.rect(x-276,y+326,552,70,'F1E6CC',6);
    if (end) {
      const lines=arenaSummary(arena);
      b.text(lines[0]+'  ·  '+lines[1],x,y+346,16,ink,532,true);
      b.text('末擂对头 '+(arena.rival ?? m.state.seats[3].nickname)+' · 对方首位走科 '+arena.victor+' · '+lines[2],x,y+375,16,bronze,532);
    } else {
      lanterns(b,x-192,y+359,arena.lights);
      b.text(arena.message+(arena.shield&&!arena.message.includes('护灯符')?' · 有护灯符':''),x+71,y+346,17,ink,382,true);
      b.text(arenaBout(arena.played+1)+(arena.pending?' · 待领奖':''),x+71,y+373,16,bronze,382);
    }
    b.button('home','主菜单',x-221,y+437,109,50,'light',17);
    b.button('review','本局复盘',x-91,y+437,127,50,'light',17);
    b.button('coach','私人教练',x+46,y+437,128,50,'light',17);
    b.button(end?'runCoach':arena.pending?'prizes':'next',end?'全程教练':arena.pending?'选择奖励':'下一擂',x+201,y+437,151,50,'green',18);
    return;
  }
  const t = tier(model.career);
  b.rect(x-276,y+330,552,61+extraRow,pale,6);
  const line = m.stage != null ? (series.result === null ? JOURNEY[m.stage].name : journeyReward(m.stage,series.result===0)) : reward ? (reward.promoted ? '晋升 · '+t.title+'    ' : '')+'阅历 +'+reward.gain : '牌友生涯';
  b.text(line,extraRow ? x : x-137,y+360,17,ink,264,true);
  b.area('career',x-276,y+330,earned.length && !extraRow ? 276 : 552,extraRow ? 55 : 61);
  if (earned.length) {
    const cy = y+360+extraRow;
    const step = Math.min(60,(extraRow ? 512 : 240)/earned.length);
    const mid = extraRow ? x-16 : x+120;
    const start = b.ops.length;
    earned.forEach((id,i) => {
      const cx = earned.length === 1 ? x+30 : mid + (i-(earned.length-1)/2)*step;
      imprint(b,id,cx,cy,Math.min(38,step-8),true);
      const left = i === 0 ? (extraRow ? x-276 : x) : cx-step/2;
      const right = i === earned.length-1 ? x+276 : cx+step/2;
      b.area('seal-'+seals.indexOf(id),left,cy-24,right-left,48);
    });
    b.newSeal = { start, count: b.ops.length - start };
    if (earned.length === 1) b.text(ACHIEVEMENTS[earned[0]][0],x+143,cy,17,red,184,true);
  } else {
    if (t.nextAt) {
      b.rect(x+8,y+357,124,6,rim,3);
      const width = 124 * (t.exp-t.floor)/(t.nextAt-t.floor);
      if (width > 0) b.rect(x+8,y+357,width,6,jade,3);
      b.text(t.nextTitle!,x+186,y+360,16,bronze,98,true);
    } else b.text(t.title,x+118,y+360,16,bronze,244);
  }
  b.text('›',x+257,y+358+extraRow,26,bronze,22);
  const actionsY = y+432+extraRow;
  b.button('home','主菜单',x-234,actionsY,86,51,'light',17);
  b.button('history','记录',x-152,actionsY,66,51,'light',17);
  if (m.tape?.actions.length) {
    b.button('review','逐手复盘',x-60,actionsY,105,51,'light',17);
    b.button('coach','私人教练',x+50,actionsY,102,51,'light',17);
  }
  const next = series.result === null;
  if (!next && m.stage != null) b.button('route','江湖赛程',x+191,actionsY,166,51,'green',20);
  else b.button(next?'next':'start',next?'下一局':'再来一场',x+191,actionsY,166,51,'green',20);
}
