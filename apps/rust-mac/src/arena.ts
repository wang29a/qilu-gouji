import { arenaDay, arenaKey, arenaBout, BOT_PROFILES } from '@gouji/shared';
import type { Board, Model } from './paint.js';
import { pigment } from './panelTheme.js';

export function lanterns(b:Board,x:number,y:number,n:number) {
  const { rim, tile, off } = b.panelTheme;
  for (let i=0;i<3;i++) {
    const cx=x+(i-1)*44, lit=i<n;
    b.rect(cx-9,y-16,18,32,lit?'AE782D':rim,2);
    b.rect(cx-2,y+16,4,6,lit?pigment.seal:rim,1);
    b.rect(cx-17,y-13,34,26,lit?pigment.seal:tile,12);
    b.rect(cx-10,y-12,20,24,lit?'CE4423':off,10);
    b.rect(cx-4,y-10,8,20,lit?'EE8C3D':rim,4);
  }
}
export function arenaPage(b:Board,m:Model) {
  const { ink, accent: bronze, rim, field, tile, muted } = b.panelTheme;
  const x=b.w/2, day=arenaDay();
  if (m.sheet==='arenaReplace') {
    const y=b.panel(570,327,'开启今日挑战');
    b.text('上一份每日同牌还在进行中。',x,y+119,20,ink,492);
    b.text('确认更换将覆盖旧挑战，已完成的战绩保留。',x,y+158,17,bronze,490);
    b.button('back','返回',x-123,y+244,216,50,'light');
    b.button('replaceDaily','更换挑战',x+123,y+244,216,50,'green');
    return;
  }
  if (m.sheet==='prize' || m.sheet==='partner') {
    const a=m.match!.arena!;
    const choose=m.sheet==='partner', y=b.panel(626,487,choose?'点将助阵':'守擂有赏');
    b.text(choose?'选一位牌友做下一擂的联邦，坐在你的隔座。':'守过第 '+a.played+' 擂，选一项奖励并进入下一擂。',x,y+110,18,bronze,541);
    if (choose) {
      BOT_PROFILES.forEach((p,i)=>{
        const cx=x+(i%3-1)*172, cy=y+200+118*Math.floor(i/3);
        b.rect(cx-79,cy-52,158,104,tile,7);
        b.photo('avatar'+p.avatar+'.png',cx-29,cy-43,58,58);
        b.text(p.nickname,cx,cy+31,19,ink,134,true);
        b.area('ally-'+i,cx-79,cy-52,158,104);
      });
    } else {
      const prizes:[string,string,string,boolean][]=[
        ['lamp','再点一灯',a.lights===3?'三灯已满':'恢复一盏红灯',a.lights<3],
        ['shield','护灯符',a.shield?'已持有':'抵消下一次熄灯',!a.shield],
        ['partner','点将助阵','指定下一擂的联邦',true],
      ];
      prizes.forEach(([key,name,desc,ok],i)=>{
        const cy=y+183+76*i;
        b.rect(x-244,cy-30,488,60,ok?tile:field,6);
        b.text(name,x-143,cy,21,ok?ink:muted,170,true);
        b.text(desc,x+59,cy,17,bronze,234);
        if (ok) { b.text('›',x+211,cy,24,ink,26); b.area(key,x-244,cy-30,488,60); }
      });
    }
    b.button('back',choose?'重新选奖':'返回战报',x,y+424,242,48,'light');
    return;
  }
  const daily=m.arenaMode==='daily', y=b.panel(636,530,'齐鲁守擂');
  const saved=m.arenas[m.arenaMode], a=saved?.arena;
  const old=daily && a && a.day!==day;
  const active=!!a?.lights;
  const resume=active && !old;
  const round=resume?saved!.state.roundNumber:1;
  b.button('endless','无尽守擂',x-134,y+114,253,48,daily?'light':'green',19);
  b.button('daily','每日同牌挑战',x+134,y+114,253,48,daily?'green':'light',19);
  b.text(arenaBout(round),x-87,y+180,22,ink,352,true);
  lanterns(b,x+180,y+179,resume?a!.lights:3);
  const best=m.arenaRecords[arenaKey(m.arenaMode,day)] ?? 0;
  b.text((daily?day+' 北京时间 · 当日':'个人历史')+'最佳 '+best+' 擂   ·   山东竞技 单 3 单 4',x,y+220,17,bronze,565);
  b.rect(x-263,y+245,526,1,rim);
  const lines=[
    '负一局熄一灯，每五胜补一灯。三灯尽灭结算，进还贡逐局继承。',
    '每五擂名家领擂。第五擂升熟手，第十擂升高手，第二十擂升大师。',
    daily?'零点换牌。初始牌序与阵容相同，实战手牌受进还贡影响。':'每过五擂，选补灯、护灯符或指定一位联邦。',
    daily?'每过五擂自动领一张护灯符，最多一张。重试保留当日最佳。':'护灯符抵一次熄灯，点将仅下一擂生效。'
  ];
  lines.forEach((line,i)=>b.text(line,x,y+273+i*29,17,ink,557));
  b.text(resume?a!.wins+' 胜 '+(a!.played-a!.wins)+' 负'+(a!.shield?' · 有护灯符':'')+(a!.pending?' · 待领奖':''):
    old && active?'上次挑战 '+a!.day+' · 第 '+saved!.state.roundNumber+' 擂':'秦琼、李清照、鲁班轮流领擂',x,y+403,17,bronze,538,true);
  const extra=saved && (!active || old);
  b.button('back','返回',x-(extra?203:139),y+466,extra?132:222,50,'light',18);
  if (extra) b.button('lastArena',active?'续上次':'上次战报',x-42,y+466,160,50,'light',18);
  b.button('enterArena',resume?'继续守擂':daily?'挑战今日牌局':'登擂迎战',x+(extra?163:126),y+466,extra?209:251,50,'green',18);
}
