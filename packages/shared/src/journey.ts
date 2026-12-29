import { BOT_PROFILES, type BotLevel } from './protocol.js';
import { RULE_PRESETS } from './presets/index.js';
import type { SeriesMode } from './series.js';

interface Stop {
  place: string;
  name: string;
  story: string;
  trophy: string;
  title: string;
  preset: string;
  level: BotLevel;
  series: Exclude<SeriesMode, 'free'>;
  // Clockwise from the player. Seats 2 and 4 are allies, 3 is opposite.
  seats: [number, number, number, number, number];
}

// Stored as the number of consecutive stops cleared. Append new stops at the end.
export const JOURNEY: readonly Stop[] = [
  { place:'村头', name:'槐树下的首局', story:'石桌边还空着一个位子。先认准隔座的两位联邦，再跟对头过过招。', trophy:'槐叶', title:'村口新秀',
    preset:'fast_168', level:'beginner', series:'best3', seats:[5,4,2,1,3] },
  { place:'县城', name:'赶集擂台', story:'集市收了摊，牌桌才热闹。赢下纯够级后记得发 4，别把开点机会留到乱缠。', trophy:'铜钱', title:'赶集擂主',
    preset:'shandong_biesan', level:'regular', series:'best3', seats:[3,2,5,0,4] },
  { place:'潍坊', name:'风筝会邀请赛', story:'这场邀请赛用去 4 留 3。不能贴 2 凑数，拆对子前先看看余牌。', trophy:'纸鸢', title:'鸢都巧手',
    preset:'shandong_no4', level:'regular', series:'best3', seats:[2,1,4,5,0] },
  { place:'青岛', name:'栈桥海风杯', story:'海风吹到栈桥，{对头}已坐上对头席。这里不憋三，出清手牌就能走科。', trophy:'海螺', title:'栈桥牌手',
    preset:'qingdao_classic', level:'expert', series:'best3', seats:[4,3,0,1,2] },
  { place:'济南', name:'明湖名家赛', story:'明湖边五局三胜，先赢三局过关。小心贴 2 后留下的散牌，给收尾留一手。', trophy:'泉印', title:'泉城名手',
    preset:'jinan_tie2', level:'expert', series:'best5', seats:[0,4,1,2,5] },
  { place:'泰安', name:'泰山省赛', story:'六局比总积分，同分比胜局。队友抢到头科后，别让对面连走三家。', trophy:'岱石', title:'齐鲁冠军',
    preset:'shandong_biesan', level:'expert', series:'points6', seats:[1,0,3,5,4] },
  { place:'齐鲁', name:'名人堂决战', story:'最后一桌，{对头}坐在你的对面。这回五位牌友都是大师，胜负还得看三个人的名次。', trophy:'金章', title:'够级宗师',
    preset:'shandong_biesan', level:'master', series:'best5', seats:[3,1,2,4,0] },
];

export function journeyStop(index: number, cleared: number) {
  const stage = JOURNEY[index];
  if (!stage || !Number.isInteger(index) || index > cleared) throw Error('请先赢下前一站');
  const preset = RULE_PRESETS.findIndex(r => r.id === stage.preset);
  if (preset < 0) throw Error('本场规则不可用');
  return { ...stage, preset, rules: RULE_PRESETS[preset]! };
}

export function journeyTitle(cleared: number) {
  return JOURNEY[cleared - 1]?.title ?? '初入江湖';
}

export function journeyLineup(index: number, nickname: string, avatar?: number) {
  const seats = JOURNEY[index]!.seats;
  const reserve = BOT_PROFILES.findIndex((_, i) => !seats.includes(i));
  // A nickname collision takes precedence when two different profiles are occupied.
  const name = BOT_PROFILES.findIndex(p => p.nickname === nickname);
  const conflict = name >= 0 ? name : BOT_PROFILES.findIndex(p => p.avatar === avatar);
  return seats.map(i => i === conflict ? reserve : i);
}

export function journeyReward(index: number, won: boolean) {
  const stage = JOURNEY[index]!;
  if (!won) return '本场未晋级，可再战' + stage.place;
  return '收集「' + stage.trophy + '」 · ' + stage.title + (JOURNEY[index+1] ? ' · 下一站' + JOURNEY[index+1]!.place : ' · 全程通关');
}
