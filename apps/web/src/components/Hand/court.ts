import type { Card, Suit } from '@gouji/shared';

export const places: Record<Suit, string> = { S:'泰山日出', H:'菏泽牡丹', C:'明湖亭', D:'潍坊纸鸢' };
interface Portrait {
  name: string;
  era: string;
  suit: Suit;
  rank: 'J' | 'Q' | 'K';
  note: string;
  source: string;
  work?: string;
}
export const portraits: Portrait[] = [
  { name:'辛弃疾', era:'南宋 · 济南历城', suit:'S', rank:'J',
    note:'一身戎装，身后露出箭羽。词人辛弃疾号稼轩，青年时曾参加抗金义军。', source:'https://shandong-chorography.org/database/f063/section/29/article/143/' },
  { name:'王羲之', era:'东晋 · 琅琊临沂', suit:'H', rank:'J',
    note:'黑巾、素袍和一支大笔。王羲之以书法闻名，《兰亭集序》是他的代表作。', source:'https://lsj.linyi.gov.cn/zjly/lsmr.htm' },
  { name:'秦琼', era:'隋唐 · 齐州历城', suit:'C', rank:'J',
    note:'金盔上挑着红缨，肩后露出双锏。秦琼字叔宝，位列凌烟阁二十四功臣。', source:'https://shandong-chorography.org/database/f063/section/27/article/39/' },
  { name:'戚继光', era:'明代 · 登州卫', suit:'D', rank:'J',
    note:'一身绯色官袍，胸前绣着猛虎。戚继光曾在山东沿海备倭，后率军转战东南。', source:'https://shandong-chorography.org/database/c6a/section/1/article/874/' },
  { name:'孟母', era:'战国 · 邹地', suit:'S', rank:'Q',
    note:'画中人手持织物。孟母三迁讲择邻，断机教子讲坚持，两则故事都与孟子的成长有关。', source:'https://zgjnds.jining.gov.cn/art/2025/3/15/art_62661_2657029.html' },
  { name:'吕雉', era:'汉初 · 单父', suit:'H', rank:'Q',
    note:'金冠垂珠，朱衣绣凤。吕雉是汉高祖刘邦的皇后，曾以皇太后身份临朝。', source:'https://shandong-chorography.org/database/f063/section/26/article/33/' },
  { name:'李清照', era:'宋代 · 济南章丘', suit:'C', rank:'Q',
    note:'常记溪亭日暮，沉醉不知归路。', work:'《如梦令》', source:'https://shandong-chorography.org/database/f063/section/29/article/48/' },
  { name:'唐赛儿', era:'明代 · 蒲台', suit:'D', rank:'Q',
    note:'红巾束发，长剑在肩。唐赛儿曾在山东青州一带领导起义。', source:'https://shandong-chorography.org/database/bd/section/1/article/721/' },
  { name:'孔子', era:'春秋 · 鲁国曲阜', suit:'S', rank:'K',
    note:'手捧一卷竹简。孔子名丘，字仲尼，弟子和再传弟子将他的言行辑录于《论语》。', source:'https://shandong-chorography.org/database/f063/section/33/article/3/' },
  { name:'诸葛亮', era:'三国 · 琅琊阳都', suit:'H', rank:'K',
    note:'羽扇轻摇，衣上是流云。诸葛亮字孔明，曾任蜀汉丞相，著有《出师表》。', source:'https://www.linyi.gov.cn/info/1036/52358.htm' },
  { name:'齐桓公', era:'春秋 · 齐国临淄', suit:'C', rank:'K',
    note:'冕旒与玄衣取意于国君身份。齐桓公名小白，任用管仲改革齐国。', source:'https://shandong-chorography.org/database/f063/section/26/article/113/' },
  { name:'鲁班', era:'春秋战国之际 · 鲁国', suit:'D', rank:'K',
    note:'木尺在手，木笔插在头巾旁。鲁班又称公输班，被木匠尊为祖师。', source:'https://luban.tengzhou.gov.cn/news/82.html' },
];

export function portraitIndex(cards: Card[]) {
  for (const c of cards) {
    const index = portraits.findIndex(p => p.rank === c.rank && p.suit === c.suit);
    if (index >= 0) return index;
  }
  return 6;
}
