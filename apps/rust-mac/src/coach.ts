import { applyAction, isPublicForcedPass } from '@gouji/engine';
import { coachLine, frequency, takeaway, type Decision } from '@gouji/table/coach';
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
  const x = b.w/2, y = b.panel(632,516,m.runCoach?'全程教练':'私人教练');
  const ink='153C38', gold='815F32', jade='146352';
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
    b.button('lesson-'+i,(picks?'第 '+picks[i].round+' 擂':'第 '+(l.index+1)+' 步')+' · '+l.topic,cx,y+112,175,43,i===m.page?'green':'light',16);
  });
  b.text((picks?'第 '+(lesson.index+1)+' 步 · ':'')+lesson.context,x,y+164,20,ink,542,true);
  b.text(lesson.prompt,x,y+198,18,ink,548);
  for (const side of [0,1]) {
    const cx=x+(side-0.5)*278;
    b.rect(cx-136,y+223,272,89,'EAE3C9',6);
    b.text(side ? (lesson.same?'另一走法':'大师建议') : '原走法',cx,y+243,15,gold,245);
    b.text(side ? lesson.alternative : lesson.actual,cx,y+266,19,jade,252,true);
    b.text(coachLine(side ? lesson.b : lesson.a),cx,y+294,15,ink,257);
  }
  b.text(lesson.explanation,x,y+332,16,ink,552);
  b.text(takeaway(lesson),x,y+359,17,ink,548,true);
  b.text(frequency(m.study,lesson.topic) || (lesson.same?'原走法与大师一致':'重练时回到出牌前，原战绩不变'),x,y+384,15,gold,535);
  b.text('沿用当时六家余牌，高手各接打一次。结果只代表本次推演。',x,y+409,15,gold,552);
  b.button('back','返回',x-133,y+460,220,48,'light',18);
  b.button('drill','重练此手',x+117,y+460,250,48,'green',19);
}
