import { momentIndex } from '@gouji/table/roundMoment';
import { changeLabel, choiceAt, nextFinish, nextPoint, routeCaption } from '@gouji/table/rematch';
import { lanterns } from './arena.js';
import { arenaSummary, arenaBout, arenaNames, JOURNEY, journeyReward, ACHIEVEMENTS, ACHIEVEMENT_GROUPS, BOT_LEVEL_NAMES, RANK_LABELS, SERIES_NAMES, type Achievement } from '@gouji/shared';
import { ACHIEVEMENT_SEAL_GLYPHS } from '@gouji/table/career';
import type { Board, Model } from './paint.js';
import { tier } from './career.js';
import { pigment } from './panelTheme.js';
import { cards } from './reveal.js';
import { practiceBack } from './keyHands.js';

const { cream } = pigment;
const seals = ACHIEVEMENT_GROUPS.flatMap(group => group.keys);

function imprint(b: Board, id: Achievement, x: number, y: number, size: number, earned: boolean) {
  const { tile, border, unearned } = b.panelTheme;
  const fill = earned ? pigment.seal : tile;
  const line = earned ? 'FFDCA3' : border;
  const l = x - size / 2, t = y - size / 2;
  b.rect(l, t, size, size, fill, 4);
  b.rect(l+2, t+2, size-4, size-4, line, 3);
  b.rect(l+3, t+3, size-6, size-6, fill, 2);
  b.text(ACHIEVEMENT_SEAL_GLYPHS[id], x, y, size * 0.67, earned ? cream : unearned, size-6, true);
}

export function careerPage(b: Board, m: Model) {
  const { ink, jade, red, accent: bronze, rim, gold, field, inset } = b.panelTheme;
  const x = b.w / 2, c = m.career;
  if (m.sheet === 'archive') {
    const height = 174 + m.recent.length*56;
    const y = b.panel(618, height, '最近牌谱');
    const compact=!!m.savedTrials?.length;
    m.recent.forEach((r,i) => {
      const cy = y + 115 + 56*i, color = r.won ? jade : red;
      if (i) b.rect(x-264,cy-28,528,1,rim);
      b.rect(x-260,cy-18,36,36,r.won ? pigment.jade : pigment.seal,5);
      b.text(r.won ? '胜' : '负',x-242,cy,20,cream,32,true);
      b.text(r.tape.start.rules.name.split('·')[0],x-156,cy,18,ink,116,true);
      b.text(BOT_LEVEL_NAMES[r.settings.level],x-(compact?71:62),cy,16,bronze,54);
      b.text('第 '+r.tape.start.roundNumber+' 局',x+(compact?0:19),cy,16,bronze,compact?77:95);
      b.text(RANK_LABELS[r.rank],x+(compact?65:109),cy,18,ink,compact?50:64,true);
      b.text((r.score > 0 ? '+' : '')+r.score,x+(compact?114:184),cy,19,color,compact?44:74,true);
      b.area('round-'+i,x-269,cy-26,compact?405:474,52);
      if (m.savedTrials?.some(t=>t.matchId===r.tape.start.matchId))
        b.button('compare-'+i,'对照',x+171,cy,60,41,'light',15);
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
        b.rect(cx-64, cy-40, 128, 80, gold, 8);
        b.rect(cx-63, cy-39, 126, 78, inset, 7);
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
  b.rect(x-144, y+145, 395, 6, rim, 3);
  const fraction = t.nextAt ? (t.exp-t.floor)/(t.nextAt-t.floor) : 1;
  if (fraction) b.rect(x-144, y+145, 395*fraction, 6, jade, 3);
  b.text('阅历  '+t.exp+(t.nextAt ? ' / '+t.nextAt : ''), x-78, y+172, 15, ink, 158);
  b.text('最高连胜  '+c.best+' 局', x+185, y+172, 15, ink, 149);
  const fields = [
    ['对局', c.count], ['联邦胜率', c.count ? Math.round(c.wins*100/c.count)+'%' : '—'],
    ['头科', c.places[0]], ['烧成', c.successes], ['抓闷', c.traps],
  ];
  b.rect(x-265, y+201, 530, 87, field, 6);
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

export function pathReport(b: Board, model: Model, frame: number) {
  const {path:{frames,swing},labels}=model.coachPath ?? model.rematch!;
  const { ledger, ink, accent, field, rim, muted } = b.panelTheme;
  const { state, avatars } = model.coachPath ?? model.match!;
  const pin = model.coachPath ? undefined : model.rematch?.pin;
  const x = b.w/2, y = (b.h-510)/2;
  b.photo(ledger,x-313,y,626,510);
  b.photo('stroke.png',x-148,y+18,296,60);
  b.text(model.coachPath?'两路推演':'牌路对照',x,y+47,28,cream,204,true);
  b.button('pathStart','首次分歧',x-213,y+47,124,48,frame===0?'green':'light',18);
  if (swing!==undefined) b.button('pathSwing','领牌变化',x+213,y+47,124,48,frame===swing?'green':'light',18);
  frames[frame]!.forEach((move,i)=>{
    const cx = x+(i-.5)*284;
    const ended = typeof move === 'string';
    b.rect(cx-136,y+91,272,306,field,6);
    b.rect(cx-136,y+91,272,42,pigment.jade,5);
    b.text(labels[i],cx-78,y+112,19,cream,100,true);
    const choice=model.coachPath?undefined:choiceAt(frames,frame,i===0?0:1);
    if (choice!==undefined) b.button(i===0?'pathLeft':'pathRight',changeLabel(choice),cx,y+372,186,40,'light',17);
    if (ended) {
      b.text(move,cx,y+241,21,muted,231);
      return;
    }
    const { seat, passed } = move;
    b.text('第 '+(move.index+1)+' 步',cx+66,y+112,17,cream,112);
    b.photo('avatar'+avatars[seat]+'.png',cx-100,y+142,40,40);
    b.text(seat===0?'我':state.seats[seat].nickname,cx,y+162,20,ink,108,true);
    const ownPoint=move.point?.seat===seat ? move.point.kind : undefined;
    if (move.lead || ownPoint) {
      b.rect(cx+63,y+147,56,30,ownPoint==='弃点'?'44535A':ownPoint?pigment.seal:pigment.jade,3);
      b.text(ownPoint ?? '领牌',cx+91,y+162,16,cream,50,true);
    }
    if (move.cards.length) {
      cards(b.ops,move.cards,cx,y+241,76,246);
      if (!move.finishes.length) b.text(routeCaption(move),cx,y+310,19,ink,244,true);
    } else {
      b.text(move.label,cx,y+241,32,muted,218,true);
    }
    const n = move.finishes.length;
    if (move.point && !ownPoint) {
      const id=move.point.seat;
      const name=id===0?'我':state.seats[id].nickname;
      b.text(name+' · '+move.point.kind,cx,y+(n?278:310),18,b.panelTheme.red,244,true);
    }
    move.finishes.forEach(({seat:id,rank,trapped},j)=>{
      const width = 252/n;
      const center = cx+(j-(n-1)/2)*width;
      if (pin?.frame===frame && pin.side===i && pin.seat===id) {
        const span=Math.min(width-6,n===1?120:76);
        b.rect(center-span/2,y+321,span,3,accent,1);
      }
      if (n===1 && id===move.seat && !trapped) {
        b.rect(cx-66,y+310,36,1,rim);
        b.rect(cx+30,y+310,36,1,rim);
        b.text(RANK_LABELS[rank],cx,y+310,20,b.panelTheme.jade,58,true);
        return;
      }
      const title = (trapped ? n===1?'被闷 · ':'闷' : '') + RANK_LABELS[rank];
      const text = n===1 ? (id===0?'我':state.seats[id].nickname)+'  '+title : title;
      const span = Math.min(width-6, 36+text.length*17);
      b.photo('avatar'+avatars[id]+'.png',center-span/2,y+298,24,24);
      b.text(text,center+16,y+310,17,trapped?b.panelTheme.red:b.panelTheme.jade,span-31,true);
    });
    if (passed.length) {
      b.rect(cx-122,y+324,244,1,rim);
      b.text('过',cx-102,y+338,17,accent,36,true);
      const step = Math.min(39,193/passed.length);
      passed.forEach((s,j)=>b.photo('avatar'+avatars[s]+'.png',cx+17+(j-(passed.length-1)*.5)*step-12,y+326,24,24));
    }
  });
  const points=nextPoint(frames,-1)!==undefined;
  b.text((frame+1)+' / '+frames.length,x-(points?233:224),y+419,16,accent,points?90:104);
  const left=x-(points?174:156), width=points?210:300, step=width/Math.max(1,frames.length-1);
  b.rect(left,y+415,width,4,rim,2);
  if (frame) b.rect(left,y+415,frame*step,4,b.panelTheme.jade,2);
  if (swing!==undefined) b.rect(left+step*swing-2,y+408,4,18,b.panelTheme.red,2);
  b.rect(left+step*frame-8,y+409,16,16,b.panelTheme.jade,8);
  b.area('pathSeek',left,y+399,width,35);
  if (nextPoint(frames,frame)!==undefined) b.button('pathPoint','开点变化',x+105,y+414,100,34,'light',17);
  if (nextFinish(frames,frame)!==undefined) b.button('pathFinish','跳到走科',x+219,y+414,110,34,'light',17);
  if (frame>0) b.button('pathPrev','上一步',x-187,y+459,166,54,'light',18);
  b.button('pathClose',model.coachPath?'返回教练':'返回对照',x,y+459,170,54,'green',18);
  if (frame+1<frames.length) b.button('pathNext','下一步',x+187,y+459,166,54,'light',18);
}

function rematchReport(b: Board, model: Model) {
  if (model.rematch!.frame!==undefined) return pathReport(b,model,model.rematch!.frame);
  const { ledger, ink, accent, rim, field, self, jade, red } = b.panelTheme;
  const { change, changedLeader, sides } = model.rematch!;
  const match = model.match!;
  const name = (seat: number) => seat === 0 ? '我' : match.state.seats[seat].nickname;
  const x = b.w/2, y = (b.h-510)/2;
  b.photo(ledger,x-313,y,626,510);
  b.photo('stroke.png',x-148,y+18,296,60);
  b.text('重打对照',x,y+47,28,cream,204,true);
  if (change) b.button('pathOpen','看牌路',x-213,y+47,124,48,'light',19);
  else b.text('第 '+match.state.roundNumber+' 局',x-212,y+47,18,accent,120,true);
  b.text('不计入生涯',x+207,y+47,16,accent,127);
  b.text(change ? '第 '+(change.index+1)+' 步  ·  '+name(change.seat)+'的选择' : '两条走法一致',
    x,y+91,19,ink,528,true);
  sides.forEach((side,i) => {
    const cx = x+(i-0.5)*284, color = side.won ? jade : red;
    b.rect(cx-136,y+112,272,43,side.won ? pigment.jade : pigment.umber,5);
    b.text(model.rematch!.labels[i],cx-89,y+133,19,cream,68,true);
    b.text(side.won ? '联邦胜' : '联邦负',cx+71,y+133,20,cream,101,true);
    b.rect(cx-136,y+159,272,44,field,5);
    b.text(side.action,cx,y+181,21,ink,252,true);
    side.ranks.forEach((r,j) => {
      const cy = y+227+43*j;
      if (!j) b.rect(cx-136,cy-20,272,40,self,5);
      else b.rect(cx-129,cy-22,258,1,rim);
      b.photo('avatar'+match.avatars[r.seat]+'.png',cx-125,cy-17,34,34);
      b.text(name(r.seat),cx-45,cy,17,ink,82,true);
      if (r.wasMened) b.text('被闷',cx+25,cy,15,red,46);
      b.text(RANK_LABELS[r.finishRank],cx+81,cy,18,color,56,true);
      if (r.stop) {
        b.text('›',cx+119,cy-1,23,accent,16);
        b.area('pathRank-'+i+'-'+r.seat,cx-136,cy-21,272,42);
      }
    });
    b.rect(cx-134,y+337,268,1,rim);
    const net = match.state.rules.tribute.enabled ? '     净贡 '+(side.net>0?'+':'')+side.net : '';
    b.text('名次和 '+side.sum+net,cx,y+361,18,ink,255,true);
    if (changedLeader) b.text(side.lead ? '第 '+(side.lead.index+1)+' 步 · '+name(side.lead.seat)+'领牌' : '本局已结束',
      cx,y+397,16,accent,258);
  });
  if (!changedLeader && change) b.text('后续领牌顺序相同',x,y+397,16,accent,380);
  b.button('endReview',model.returnMark ? practiceBack(model) : model.fromCoach ? '返回教练' : model.archived ? '返回牌谱' : '原战报',x-187,y+453,166,54,'light',18);
  b.button('revisit',model.rematch!.origin===undefined?'回看原手':'回到原局',x,y+453,170,54,'light',18);
  b.button('again','再试一次',x+187,y+453,170,54,'green',18);
}

export function roundReport(b: Board, model: Model) {
  if (model.practice && model.rematch) return rematchReport(b,model);
  const { ledger, ink, accent: bronze, rim, field, self, jade, red } = b.panelTheme;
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
  b.photo(ledger,x-313,y,626,height);
  b.photo('stroke.png',x-148,y+18,296,60);
  b.text(title,x,y+47,29,cream,211,true);
  b.text('第 '+end.roundNumber+(arena?' 擂':' 局'),x-210,y+47,18,bronze,126,true);
  b.text(arena ? arenaNames[arena.mode] : series.result === null ? SERIES_NAMES[series.mode] : '本局'+winner+'胜',x+210,y+47,17,bronze,130,true);
  teams.forEach((rows,i) => {
    const cx = x+(i-0.5)*284, color = i ? pigment.umber : pigment.jade;
    b.rect(cx-136,y+80,272,34,color,5);
    b.text(i ? '对方' : '我方',cx-91,y+97,17,cream,76,true);
    b.text('名次和  '+sums[i],cx,y+97,15,cream,105);
    b.text('得分',cx+99,y+97,15,cream,56);
    rows.forEach((r,j) => {
      const cy = y+144+54*j;
      if (r.seat === 0) b.rect(cx-136,cy-25,272,50,self,5);
      if (j) b.rect(cx-130,cy-27,260,1,rim);
      b.text(RANK_LABELS[r.finishRank],cx-104,cy,18,i ? red : jade,57,true);
      b.photo('avatar'+(lan ?? m).avatars[r.seat]+'.png',cx-73,cy-19,38,38);
      const notes = [r.openedPoint ? '开点' : '',r.wasMened ? '被闷' : '',r.shaoCount ? '烧成'+r.shaoCount : ''].filter(Boolean);
      b.text(r.nickname,cx+20,cy-(notes.length ? 10 : 0),18,ink,102,true);
      b.text(notes.join(' · '),cx+20,cy+12,14,bronze,109);
      b.text((r.scoreDelta>0 ? '+' : '')+r.scoreDelta,cx+99,cy,19,ink,56,true);
    });
  });
  b.rect(x-276,y+282,552,1,rim);
  const moment = !lan && !model.practice && m.tape && momentIndex(m.tape.actions, m.state.moment) !== undefined
    ? m.state.moment : undefined;
  const tribute = (lan ? lan.view : m.state).rules.tribute.enabled;
  const dues = !model.practice && tribute && end.nextTributes.length>0;
  const showHands = !lan && !model.practice && !model.challenge && !model.cursor;
  let right = 276;
  if (moment) {
    const mw = showHands && dues ? 118 : 134;
    b.button('highlight','回看'+moment.kind,x+right-mw/2,y+305,mw,39,'light',17);
    right -= mw + 6;
  }
  if (dues) {
    const dw = showHands && moment ? 72 : 84;
    b.button('dues','贡单',x+right-dw/2,y+305,dw,39,'light',17);
    right -= dw + 6;
  }
  if (showHands) {
    const hw = moment && dues ? 96 : 104;
    b.button('hands','六家手牌',x+right-hw/2,y+305,hw,39,'light',17);
    right -= hw + 8;
  }
  const width = Math.max(160, 276 + right);
  const compactStats = moment && dues && showHands;
  const stats = compactStats
    ? '胜局 '+series.wins.join('∶')+'  积分 '+series.points.join('∶')+(tribute ? '  净贡 '+(series.netA > 0 ? '+' : '')+series.netA : '')
    : '胜局 '+series.wins.join(' ∶ ')+'    积分 '+series.points.join(' ∶ ')+(tribute ? '    累计净贡 '+(series.netA > 0 ? '+' : '')+series.netA : '');
  b.text(stats,x-276+width/2,y+306,compactStats?15:16,bronze,width);
  if (lan && model.lan) {
    const host = model.lan.host;
    const guests = lan.guests ?? [];
    const me = guests.find(g=>g.seat===0);
    const waiting = guests.filter(g=>!g.ready).length;
    if (guests.length) {
      const w = Math.min(164,550/guests.length);
      guests.forEach(({seat,ready},i)=>{
        const cx = x+(i-(guests.length-1)/2)*w;
        b.rect(cx-w/2+3,y+332,w-6,59,ready?self:field,4);
        b.photo('avatar'+lan.avatars[seat]+'.png',cx-44,y+344,35,35);
        b.text(seat===0?'我':lan.view.seats[seat].nickname,cx+19,y+350,16,ink,57,true);
        b.text(ready?'已准备':'未准备',cx+19,y+373,15,ready?jade:bronze,59,true);
      });
    } else b.text(host ? (model.lan.count<2 ? '等待牌友回桌' : '牌友已入席') : '等待房主发牌',x,y+361,18,ink,535);
    const deal = host && model.lan.count>=2;
    b.button('leaveLan',host?'解散牌桌':'离开牌桌',deal||me?x-119:x,y+430,210,52,'light');
    if (deal && waiting) b.text('等 '+waiting+' 人准备',x+119,y+430,19,bronze,208,true);
    else if (deal) b.button('dealLan',series.result===null?'下一局':'再来一场',x+119,y+430,210,52,'green');
    else if (me) b.button('readyLan',me.ready?'取消准备':'准备',x+119,y+430,210,52,me.ready?'light':'green');
    return;
  }
  if (model.practice) {
    b.text('重打不计入生涯',x,y+361,18,ink,535);
    b.button('endReview',model.archived ? '返回牌谱' : '返回原战报',x,y+430,260,52,'green');
    return;
  }
  if (arena) {
    const end=!arena.lights;
    b.rect(x-276,y+326,552,70,field,6);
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
  b.rect(x-276,y+330,552,61+extraRow,field,6);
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
