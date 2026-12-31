import { BOT_LEVEL_NAMES, BOT_PROFILES, JOURNEY, SERIES_NAMES, journeyLineup, journeyStop, journeyTitle } from '@gouji/shared';
import type { Board, Model } from './paint.js';
import { pigment } from './panelTheme.js';

export function journeyPage(b: Board, m: Model) {
  const { ink, accent: bronze, selected: active, selectedInk, tile } = b.panelTheme;
  const x = b.w/2, y = b.panel(632, 520, '山东够级江湖');
  const stage = journeyStop(m.page,JOURNEY.length);
  const saved = m.journeyMatch;
  const locked = m.page > m.cleared;
  const resume = saved && saved.series.result === null;
  const here = resume && saved.stage === m.page;
  b.text(journeyTitle(m.cleared)+'    ·    已收集 '+m.cleared+' / '+JOURNEY.length,x,y+103,17,bronze,510);
  JOURNEY.forEach((stop, i) => {
    const cx = x+(i-3)*79, selected = i === m.page;
    b.rect(cx-36,y+128,72,71,selected ? active : i<m.cleared ? pigment.seal : tile,5);
    b.text(stop.place,cx,y+150,20,selected ? selectedInk : i<m.cleared ? pigment.cream : ink,68,true);
    const label = resume && saved.stage === i ? '进行中' : i<m.cleared ? stop.trophy : i===m.cleared ? '应战' : '待解锁';
    b.text(label,cx,y+179,15,selected ? selectedInk : i<m.cleared ? pigment.cream : bronze,68);
    b.area('stop-'+i,cx-36,y+128,72,71);
  });
  b.text('第 '+(m.page+1)+' 站   ·   '+stage.name,x,y+231,23,ink,530,true);
  b.text(stage.rules.name+'    ·    '+BOT_LEVEL_NAMES[stage.level]+'    ·    '+SERIES_NAMES[stage.series],x,y+263,17,bronze,550);
  const lineup = journeyLineup(m.page, '我', here ? saved.avatars[0] : m.settings.avatar);
  const lines = stage.story.replace('{对头}', BOT_PROFILES[lineup[2]].nickname).split('。').filter(Boolean);
  lines.forEach((line,i) => b.text(line+'。',x,y+296+i*23,16,ink,548));
  [1,3,2].forEach((pos,i) => {
    const profile = BOT_PROFILES[lineup[pos]];
    const cx = x+(i-1)*178;
    b.photo('avatar'+profile.avatar+'.png',cx-72,y+346,48,48);
    b.text(pos===2?'对头':'联邦',cx+28,y+356,15,bronze,100);
    b.text(profile.nickname,cx+28,y+381,19,ink,103,true);
  });
  const message = here ? '胜局 '+saved.series.wins.join(' ∶ ')+'    第 '+saved.state.roundNumber+' 局'
    : resume ? '请先打完'+JOURNEY[saved.stage!]!.place+'的比赛' : locked ? '赢下前一站后解锁' : '赢下整场，收集「'+stage.trophy+'」';
  b.text(message,x,y+422,17,bronze,546);
  const canPlay = !locked && (!resume || here);
  b.button('back','返回',canPlay ? x-133 : x,y+468,220,48,'light',18);
  if (canPlay) b.button('enterStage',here ? '继续比赛' : m.page<m.cleared ? '重访此站' : '登台应战',x+118,y+468,254,48,'green',20);
}
