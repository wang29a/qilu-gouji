import { marksPerPage } from '@gouji/table/roundMoment';
import { pigment } from './panelTheme.js';
import type { Board, Model } from './paint.js';

export function practiceBack(model: Model) {
  if (model.returnPath) return '返回牌路';
  return model.returnMark?.row!=null ? '返回列表' : model.returnMark ? '返回复盘' : '退出重打';
}

export function keyHandsPage(b: Board, m: Model) {
  const { ink, jade, muted, accent, field, self, rim } = b.panelTheme;
  const { marks, index, rewinds } = m.cursor!;
  const { avatars, state } = m.match!;
  const page = m.keyPage ?? 0;
  const pages = Math.ceil(marks.length / marksPerPage);
  const x = b.w / 2, y = b.panel(620,514,'关键手');
  const name = (seat: number) => seat === 0 ? '我' : state.seats[seat].nickname;
  marks.slice(page*marksPerPage,(page+1)*marksPerPage).forEach((hand,i) => {
    const cy = y+123+i*66;
    const active = index === hand.index;
    b.rect(x-277,cy-30,554,60,active ? self : field,4);
    if (m.markFocus === hand.index) b.rect(x-275,cy+27,550,3,accent,1);
    if (active) b.rect(x-277,cy-26,4,52,jade,2);
    b.text('第 '+(hand.index+1)+' 手',x-233,cy,17,active ? jade : muted,80,active);
    b.photo('avatar'+avatars[hand.seat]+'.png',x-189,cy-22,44,44);
    b.text(name(hand.seat),x-106,cy,19,ink,72,true);
    b.text(hand.play,x-6,cy,17,accent,122,true);
    b.rect(x+60,cy-16,56,32,pigment.umber,3);
    b.text(hand.kind,x+88,cy,17,pigment.cream,51,true);
    if (hand.other !== undefined) b.text(name(hand.other),x+153,cy,16,ink,65,true);
    const editable=rewinds.has(hand.index);
    b.area('mark-'+hand.index,x-277,cy-30,editable?465:554,60);
    if (editable) b.button('tryKey-'+hand.index,'重打',x+231,cy,76,48,'gold',18);
    else b.text('›',x+256,cy-1,23,accent,16);
  });
  b.rect(x-275,y+423,550,1,rim);
  if (pages>1) {
    if (page>0) b.button('prevMarks','上一页',x-219,y+461,112,48,'light',18);
    b.text((page+1)+' / '+pages,x-110,y+461,18,muted,82,true);
    if (page+1<pages) b.button('nextMarks','下一页',x,y+461,112,48,'light',18);
  }
  b.button('back','返回',pages>1 ? x+198 : x,y+461,152,48,'green',19);
}
