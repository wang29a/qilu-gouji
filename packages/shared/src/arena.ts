import { BOT_PROFILES, BOT_LEVEL_NAMES, type BotLevel } from './protocol.js';
import type { RoundSettlement } from './view.js';

export type ArenaMode = 'endless' | 'daily';
export type ArenaPrize = { kind:'lamp' | 'shield' } | { kind:'partner'; profile:number };
export type ArenaRecords = Record<string,number>;
export const arenaNames = { endless:'齐鲁守擂', daily:'每日同牌挑战' };

export interface Arena {
  mode: ArenaMode;
  day: string;
  previousBest: number;
  played: number;
  wins: number;
  streak: number;
  longest: number;
  firsts: number;
  burns: number;
  lights: number;
  shield: boolean;
  pending: boolean;
  message: string;
  victor?: string;
  rival?: string;
  // Chosen for one deal. The opposing team still has the same seats.
  partner?: number;
  // Only supplied on the web after the run ends.
  replays?: string[];
}

export function arenaDay(now = Date.now()) {
  return new Date(now + 8*3600000).toISOString().slice(0,10);
}
export function arenaKey(mode:ArenaMode, day:string) {
  return mode === 'daily' ? day : 'endless';
}
export function newArena(mode:ArenaMode, day=arenaDay(), previousBest=0):Arena {
  return {mode,day,previousBest,played:0,wins:0,streak:0,longest:0,firsts:0,burns:0,
    lights:3,shield:false,pending:false,message:''};
}

// Independent per-round streams. Never depend on the wall clock,
// the player's name, avatar or choices once a daily run has begun.
function draw(day:string, round:number, stream:number) {
  let n = (Number(day.replace(/-/g,'')) ^ Math.imul(round,0x9e3779b1) ^ Math.imul(stream,0x85ebca77)) >>> 0;
  n = Math.imul(n ^ n>>>16,0x7feb352d);
  n = Math.imul(n ^ n>>>15,0x846ca68b);
  return (n ^ n>>>16) >>> 0;
}
export function dailySeed(day:string, round:number) { return draw(day,round,1) % 1000000000; }
export function arenaLevel(round:number):BotLevel {
  return round >= 20 ? 'master' : round >= 10 ? 'expert' : round >= 5 ? 'regular' : 'beginner';
}
// Enemy seats 1, 3 and 5. The central player faces the human.
const squads = [
  {name:'强攻', seats:[0,2,3]}, // 唐赛儿、秦琼、吕雉
  {name:'控牌', seats:[4,1,5]}, // 王羲之、李清照、鲁班
  {name:'抓闷', seats:[3,5,4]}, // 吕雉、鲁班、王羲之
] as const;
function squad(round:number) {
  return round>0 && round%5===0 ? squads[(round/5-1)%squads.length] : undefined;
}
export function captain(round:number) { return squad(round)?.seats[1]; }
export function arenaBout(round:number) {
  const id = captain(round);
  return '第 '+round+' 擂 · '+BOT_LEVEL_NAMES[arenaLevel(round)]+(id==null?'':' · '+BOT_PROFILES[id]!.nickname+'·'+squad(round)!.name);
}
export function arenaLineup(a:Arena, seed:number) {
  const round = a.played+1;
  const slots = BOT_PROFILES.map((_,i)=>i);
  for (let i=slots.length-1;i>0;i--) {
    const j = (draw(a.day,round,i+2) ^ (a.mode==='daily'?0:seed)) >>> 0;
    const k = j%(i+1);
    [slots[i],slots[k]]=[slots[k]!,slots[i]!];
  }
  const place = (index:number, profile?:number) => {
    if (profile==null) return;
    const at=slots.indexOf(profile);
    if (at<0) throw Error('牌友不存在');
    [slots[index],slots[at]]=[slots[at]!,slots[index]!];
  };
  squad(round)?.seats.forEach((profile,i)=>place(i*2,profile));
  if (a.mode==='endless') place(1,a.partner);
  return slots.slice(0,5);
}

export function finishArenaRound(a:Arena, s:RoundSettlement) {
  if (a.lights<=0 || a.pending || s.roundNumber!==a.played+1) throw Error('守擂局次不匹配');
  const me=s.rankings.find(p=>p.seat===0)!;
  const won = s.winningTeam===0;
  const next:Arena = {...a,played:s.roundNumber,partner:undefined,streak:won?a.streak+1:0,
    wins:a.wins+Number(won),firsts:a.firsts+Number(me.finishRank===1),burns:a.burns+me.shaoCount};
  next.longest=Math.max(a.longest,next.streak);
  if (won) {
    next.message='守擂成功';
    if (next.wins%5===0) {
      next.message += a.lights<3?' · 五胜补一灯':' · 五胜灯已满';
      next.lights=Math.min(3,a.lights+1);
    }
  } else if (a.shield) {
    next.shield=false;
    next.message='护灯符已抵消本次熄灯';
  } else {
    next.lights--;
    next.message='失守 · 熄一灯';
  }
  if (!next.lights) {
    const rivals=s.rankings.filter(p=>p.team===1).sort((p,q)=>p.finishRank-q.finishRank);
    next.victor=rivals[0]!.nickname;
    next.rival=rivals.find(p=>p.seat===3)!.nickname;
    next.message='三灯尽灭 · 末擂对头 '+next.rival+' · 对方首位走科 '+next.victor;
  } else if (next.played%5===0) {
    if (a.mode==='daily') {
      next.message += next.shield?' · 保留护灯符':' · 获得护灯符';
      next.shield=true;
    } else next.pending=true;
  }
  return next;
}

export function continueArena(a:Arena, prize?:ArenaPrize):Arena {
  if (!a.lights) throw Error('本次守擂已结束');
  if (!a.pending) {
    if (prize) throw Error('当前不能领取奖励');
    return a;
  }
  if (!prize || a.mode!=='endless') throw Error('请先选择守擂奖励');
  const next={...a,pending:false};
  if (prize.kind==='lamp' && a.lights<3) next.lights++;
  else if (prize.kind==='shield' && !a.shield) next.shield=true;
  else if (prize.kind==='partner' && Number.isInteger(prize.profile) && BOT_PROFILES[prize.profile]) next.partner=prize.profile;
  else throw Error('奖励不可用');
  return next;
}

export function arenaTitle(wins:number) {
  return wins>=30?'齐鲁牌王':wins>=20?'泰山擂主':wins>=10?'一方名手':wins>=5?'街巷擂主':'初试身手';
}
export function arenaSummary(a:Arena) {
  const delta=a.played-a.previousBest;
  return [a.wins+' 胜 '+(a.played-a.wins)+' 负 · 最长 '+a.longest+' 连胜',
    '头科 '+a.firsts+' 次 · 烧成 '+a.burns+' 次 · '+arenaTitle(a.wins),
    (a.mode==='daily'?'当日':'个人')+(delta>0?(a.previousBest?'纪录提高 '+delta+' 擂':'首个纪录 '+a.played+' 擂'):'最佳 '+a.previousBest+' 擂')];
}
export function arenaHud(a:Arena,round:number) {
  const id=captain(round);
  return (id==null?(a.mode==='daily'?'同牌':'守擂'):BOT_PROFILES[id]!.nickname)+' '+round+'擂 · '+a.lights+'灯'+(a.shield?' · 护':'');
}
