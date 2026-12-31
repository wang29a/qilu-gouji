import { applyAction, isPublicForcedPass } from '@gouji/engine';
import { coachLine, lessonCards, frequency, takeaway, type Decision } from '@gouji/table/coach';
import { cards } from './reveal.js';
import { actor } from './match.js';
import type { RoundTape } from './review.js';
import type { Board, Model } from './paint.js';

export function* manualDecisions(tape:RoundTape): Generator<Decision> {
  // Old tapes have no record of who operated seat zero.
  if (!tape.manual?.length) return;
  const manual = new Set(tape.manual);
  let state = tape.start;
  for (const [index,action] of tape.actions.entries()) {
    const seat = actor(state);
    if (seat == null) throw Error('牌谱不完整');
    if (manual.has(index) && state.phase==='PLAYING' && seat===0 && !isPublicForcedPass(state))
      yield { state, action, index };
    state = applyAction(state,seat,action).state;
  }
  if (!state.settlement) throw Error('未完局');
}

export function coachPage(b:Board, m:Model) {
  const tape = m.studyArchive?.tape ?? m.match?.tape;
  const picks=m.runCoach ? m.match?.highlights : undefined;
  const items = picks && tape?.lessons!==undefined ? picks.map(p=>p.lesson) : tape?.lessons;
  const x = b.w/2, y = b.panel(632,536,m.runCoach?'全程教练':'私人教练');
  const { ink, accent: gold, jade, field } = b.panelTheme;
  const lesson = items?.[m.page];
  if (!items || !lesson) {
    const msg = items===null ? '这份牌谱无法完整还原' : !items ? '正在比较两种走法…'
      : m.runCoach ? '本次守擂没有可比较的手动决策' : !tape?.manual ? '旧牌谱没有手动记录' : '本局没有可比较的手动决策';
    b.text(msg,x,y+210,21,ink,530,true);
    b.text('托管和强制过牌不出题',x,y+254,17,gold,520);
    b.button('back','返回',x,y+449,218,50,'light');
    return;
  }
  items.forEach((l,i)=>{
    const cx = x+(i-(items.length-1)/2)*182;
    b.button('lesson-'+i,(picks?'第 '+picks[i].round+' 擂':'第 '+(l.index+1)+' 步')+' · '+l.topic,cx,y+103,175,43,i===m.page?'green':'light',16);
  });
  b.text((picks?'第 '+(lesson.index+1)+' 步 · ':'')+lesson.context,x,y+145,20,ink,542,true);
  b.text(lesson.prompt,x,y+172,18,ink,548);
  const source=picks?.[m.page]?.source.tape ?? tape;
  // Tapes begin before tribute. A received card can start in another hand.
  const deck=source?.start.seats.flatMap(p=>p.hand) ?? [];
  for (const side of [0,1]) {
    const cx=x+(side-0.5)*278, line=side?lesson.b:lesson.a;
    const first=lessonCards(line,deck);
    b.rect(cx-136,y+192,272,155,field,6);
    b.text(side ? (lesson.same?'另一走法':'大师建议') : '原走法',cx,y+207,16,gold,245);
    const label=side ? lesson.alternative : lesson.actual;
    if (first.length) {
      cards(b.ops,first,cx,y+257,51,238);
      b.text(label,cx,y+307,17,jade,252,true);
    } else b.text(label,cx,y+267,24,jade,252,true);
    b.text(coachLine(line),cx,y+331,15,ink,257);
  }
  b.text(lesson.explanation,x,y+367,16,ink,552);
  b.text(takeaway(lesson),x,y+393,17,ink,548,true);
  const note=frequency(m.study,lesson.topic) || (lesson.same?'原走法与大师一致':'');
  if(note) b.text(note,x,y+416,15,gold,535);
  b.text('按当时六家余牌，高手各接打一次。',x,y+(note?438:424),15,gold,552);
  const replay=!!(lesson.a.moves && lesson.b.moves);
  b.button('back','返回',x-(replay?187:130),y+485,replay?160:216,50,'light',18);
  if (replay) b.button('coachPath','看推演',x-10,y+485,166,50,'light',18);
  b.button('drill','重练此手',x+(replay?177:120),y+485,replay?184:240,50,'green',19);
}
