import {
  applyAction, canOpenPoint, chooseBotAction, isLegalViewerPlay, isPublicForcedPass,
  isPureGouji, parsePlay, projectStateForSeat, replayDecisions, type GameState,
} from '@gouji/engine';
import { teamNet, type Card, type GameAction, type ReplayView, type RoundSettlement, type SeatIndex } from '@gouji/shared';
import { compareRoutes } from './rematch.js';
import { packAction, playback, unpackAction, validLine, type SavedTrial } from './savedTrial.js';
import { suggestedPlays } from './decision.js';
import { trickCardLabel } from './tableLabels.js';

export type Decision = { state: GameState; action: GameAction; index: number };
export type StudyLog = { id: string; topics: string[] }[];

export function* webDecisions(game: ReplayView) {
  for (const d of replayDecisions(game)) {
    const step = game.steps[d.index]!;
    if (!step.auto && !step.forcedPass) yield d;
  }
}

function selected(state: GameState, a: GameAction) {
  const hand = state.seats[state.turnSubState.actor].hand;
  return a.type === 'PLAY_CARDS' ? hand.filter(c => a.cardIds.includes(c.id)) : [];
}
function label(state: GameState, action: GameAction) {
  return action.type === 'PLAY_CARDS' ? (action.asBurn ? '烧 ' : '') + trickCardLabel(selected(state, action))
    : action.type === 'YIELD_TO_TEAM' ? '让牌' : '过牌';
}

function split(hand: Card[], cards: Card[]) {
  return cards.find(c => c.weight >= 5 && c.weight <= 14 &&
    hand.some(other => other.rank === c.rank && !cards.includes(other)));
}

// Construct the question only from public events and the player's own hand.
// No other hand is read until the two continuations are simulated.
function question(d: Decision) {
  const { state:s, action } = d, turn = s.turnSubState;
  if (s.phase !== 'PLAYING' || isPublicForcedPass(s) || (turn.kind === 'LEAD' && turn.mustPlayFour)) return;
  const me = s.seats[turn.actor], hand = me.hand;
  const view = projectStateForSeat(s, turn.actor);
  const actual = label(s, action);
  let other: GameAction | undefined;
  if (view.allowedActions.includes('PASS') && action.type !== 'PASS') other = { type:'PASS' };
  else if (action.type !== 'YIELD_TO_TEAM' && view.allowedActions.includes('YIELD_TO_TEAM')) other = { type:'YIELD_TO_TEAM' };
  else for (const cards of suggestedPlays(view)) {
    const play = { type:'PLAY_CARDS' as const, cardIds:cards.map(c=>c.id), asBurn:turn.kind==='BURN_WINDOW' };
    if (label(s, play) !== actual && isLegalViewerPlay(view, cards)) { other = play; break; }
  }
  if (!other) return;
  const last = turn.kind === 'LEAD' ? null : turn.lastPlay;
  const prior = last && s.seats[last.seat];
  const context = prior && last ? prior.nickname + '出' + trickCardLabel(last.cards) + '，余' + prior.hand.length + '张' : '你领牌，手里还有' + hand.length + '张';
  const cards = selected(s,action);
  const broken = split(hand,cards);
  const point = canOpenPoint(s,me.seat);
  const body = cards.length ? parsePlay(cards,s.rules) : null;
  const danger = s.rules.bieSan.enabled && !me.exemptBieSan && s.rules.menPai.enabled &&
    s.rules.menPai.condition === 'last_three';
  const make = (topic:string, prompt:string, priority:number) => ({ ...d, topic, prompt, priority, context, actual, other:other! });
  if (turn.kind === 'BURN_WINDOW') return make('烧牌', s.rules.shaoPai.mustHangJokerEveryHand ?
    '先扣起烧用掉的王。余下各组还能挂王走完吗？' : '比较起烧和过牌，看看哪一边能接着领牌。',8);
  if (danger && prior?.hand.length === 1 && !prior.finishRank && !prior.exemptBieSan)
    return make('抓闷与救闷', prior.team===me.team ? '队友只剩一张 3。后面还有谁能压住他？' : '对手只剩一张 3。这次能抢在他走科前抓闷吗？',9);
  if (prior?.finishRank) return make('接风', '这手若全桌都过，下一位接风的是哪家？',7);
  if (broken) {
    const group = hand.filter(c=>c.rank===broken.rank);
    const left = group.filter(c=>!cards.includes(c)).length;
    const lose = point && isPureGouji(parsePlay(group,s.rules)!) && !isPureGouji(parsePlay(group.slice(0,left),s.rules)!);
    return make('拆牌', '拆开'+trickCardLabel(group)+'后还剩'+left+'张。'+(lose ? '这组牌将不够开点。' : '能否换一整组接牌，少留一手？'),8);
  }
  if (danger && hand.length <= 6)
    return make('避闷', '倒数第二手被压可能闷住 3。留哪张大牌能保护最后一组？',7);
  if (prior?.team === me.team)
    return make('联邦配合','队友还剩'+prior.hand.length+'张。接牌能帮他挡住后手，还是会抢走他的牌权？',6);
  if (last && prior && isPureGouji(last) && canOpenPoint(s,prior.seat))
    return make('开点','对手用纯够级争点。拦下这手要花几张大牌，还能再拿回牌权吗？',6);
  if (point && body && isPureGouji(body))
    return make('开点','这组纯够级有机会开点。对头还剩几张牌，能不能接住？',6);
  if (cards.some(c=>c.weight>=15)) {
    const left=hand.filter(c=>c.weight>=15 && !cards.includes(c)).length;
    return make('控制牌',(left?'这手过后，2 和王还剩 '+left+' 张。':'这手用完了 2 和王。')+'下轮还能夺回牌权吗？',5);
  }
  return make('争牌权',last ? '接牌以后打算领哪一组？先想好下一手，再决定要不要接。' : '先走难跟的小牌，还是先出长组？看对手和联邦各剩几张。',2);
}
type Question = NonNullable<ReturnType<typeof question>>;

function score(end:RoundSettlement, viewer:SeatIndex) {
  const team=end.rankings.filter(p=>p.team===viewer%2);
  return {
    win:end.winningTeam===viewer%2, ranks:team.reduce((n,p)=>n+p.finishRank,0),
    traps:team.filter(p=>p.wasMened).length, net:teamNet(end,viewer),
  };
}
type Line = ReturnType<typeof score> & { firstLead?:number; moves?:SavedTrial['line'] };

function* finish(q: Question, move:GameAction):Generator<void,Line> {
  let s = q.state;
  const viewer = s.turnSubState.actor;
  const moves:SavedTrial['line']=[];
  let firstLead: number | undefined;
  for (let i=0; i<2000 && s.phase==='PLAYING'; i++) {
    const seat = s.turnSubState.actor;
    if (i && firstLead == null && s.turnSubState.kind==='LEAD') firstLead = seat;
    const a = i===0 ? move : isPublicForcedPass(s) ? { type:'PASS' as const } : chooseBotAction(s,seat,'expert');
    s = applyAction(s,seat,a).state;
    moves.push(packAction(a));
    if (i%20===19) yield;
  }
  if (!s.settlement) throw Error('无法推演至终局');
  return {firstLead, moves, ...score(s.settlement,viewer)};
}

// Keep the public tactical explanation separate from the two simulated outcomes.
function explain(q:Question, alternative: GameAction, a:Line, b:Line) {
  const s = q.state;
  const me = s.seats[s.turnSubState.actor];
  const before = selected(s,q.action), after = selected(s,alternative);
  const point = (cards:Card[]) => cards.length && isPureGouji(parsePlay(cards,s.rules)!);
  const severed = split(me.hand,before);
  if (severed && !split(me.hand,after) && !after.some(c=>c.rank===severed.rank))
    return '换一手能保住'+trickCardLabel(me.hand.filter(c=>c.rank===severed.rank))+'，以后仍能整组打出。';
  if (canOpenPoint(s,me.seat) && !!point(before)!==!!point(after))
    return (point(before)?'原走法':'另一走法')+'能用纯够级争点，仍须赢下这轮。';
  if (a.firstLead!==b.firstLead) {
    const who = (i?:number) => {
      if (i==null) return '本局结束';
      if (i===me.seat) return '你领牌';
      const p = s.seats[i]!;
      return (p.team===me.team?'队友':'对方') + p.nickname + '领牌';
    };
    return '按原走法，下一轮'+who(a.firstLead)+'，换一手后'+who(b.firstLead)+'。';
  }
  const cost = (cards:Card[]) => cards.filter(c=>c.weight>=15).length;
  if (cost(before)!==cost(after))
    return (cost(before)>cost(after)?'另一走法':'原走法')+'能多留 '+Math.abs(cost(before)-cost(after))+' 张 2 或王，后面还有机会争牌权。';
  if (before.length!==after.length) {
    const more = before.length>after.length;
    return (more?'原走法':'另一走法')+'能多走 '+Math.abs(before.length-after.length)+' 张，推演中下一轮牌权相同。';
  }
  return '两路下一轮牌权相同，差别要看后续手牌怎么搭配。';
}

function* compare(q:Question) {
  const s = q.state;
  const master = chooseBotAction(s,s.turnSubState.actor,'master');
  const same = label(s,master) === q.actual;
  const alternative = same ? q.other : master;
  const a = yield* finish(q,q.action);
  const b = yield* finish(q,alternative);
  const delta = 100 * (Number(b.win)-Number(a.win)) + 5*(a.ranks-b.ranks) + a.traps-b.traps;
  return {
    explanation:explain(q, alternative, a, b),
    index:q.index, topic:q.topic, context:q.context, prompt:q.prompt, actual:q.actual,
    alternative:label(s,alternative), same, a, b, delta,
  };
}

export type Lesson = ReturnType<typeof compare> extends Generator<void,infer T> ? T : never;

export function lessonCards(line:Line, cards:Card[]) {
  const first=line.moves?.[0];
  if (!Array.isArray(first)) return [];
  const ids=first.slice(1);
  return cards.filter(c=>ids.includes(c.id)).sort((a,b)=>b.weight-a.weight);
}

// Never ask today's bot to reconstruct a previous lesson. Both lines
// begin at the same decision and include the passes accepted at the time.
export function lessonPath(state:GameState, lesson:Lesson) {
  const viewer=state.turnSubState.actor;
  function route(line:Line, first:string) {
    if (!validLine(line.moves) || state.phase!=='PLAYING' ||
        label(state,unpackAction(line.moves[0]!))!==first) throw Error('推演起手不符');
    const branch=playback(state,line.moves);
    const end=branch.state.settlement!;
    const result=score(end,viewer);
    if (result.win!==line.win || result.ranks!==line.ranks || result.traps!==line.traps ||
        result.net!==line.net || branch.moves.find((m,i)=>i>0 && m.lead)?.seat!==line.firstLead)
      throw Error('推演与记录不符');
    return {moves:branch.moves,end,prior:state.currentTrickLastPlay ?? state.previousTrick?.at(-1)};
  }
  const {path,change}=compareRoutes(viewer,lesson.index,route(lesson.a,lesson.actual),route(lesson.b,lesson.alternative));
  if (change?.index!==lesson.index || !path.frames.length) throw Error('推演缺少分歧');
  return {path,labels:['原走法',lesson.same?'另一走法':'大师建议'] as const};
}
export function coachLine(line: Lesson['a']) {
  return (line.win?'胜':'负')+' · 名次和 '+line.ranks+' · 被闷 '+line.traps+' · 净贡 '+(line.net>0?'+':'')+line.net;
}

export function takeaway(item:Lesson) {
  const {a,b} = item;
  if (a.win!==b.win) return b.win ? '这次推演中，换一手让联邦转败为胜。' : '这次推演中，原走法让联邦取胜。';
  if (a.ranks!==b.ranks) return (a.ranks<b.ranks?'原走法':'另一走法')+'让联邦名次和少了 '+Math.abs(a.ranks-b.ranks)+'，胜负相同。';
  if (a.traps!==b.traps) return (a.traps<b.traps?'原走法':'另一走法')+'让联邦少被闷 '+Math.abs(a.traps-b.traps)+' 人次。';
  if (a.net!==b.net) return '名次和相同，净贡相差 '+Math.abs(a.net-b.net)+' 张。';
  return '两路的胜负、名次和、被闷和净贡相同。';
}

// Yield between small batches so the native event loop can keep drawing.
// Limit continuations and diversify topics before spending time on rollouts.
export function* coachRound(source: Iterable<Decision>, history:StudyLog = []) {
  const pool: Question[] = [];
  for (const d of source) {
    const q = question(d);
    if (q) pool.push(q);
    yield;
  }
  const repeated = new Set(history.flatMap(r=>r.topics).filter(topic=>frequency(history,topic)));
  const weight = (q:Question) => q.priority + (repeated.has(q.topic) ? 5 : 0);
  pool.sort((a,b)=>weight(b)-weight(a) || a.index-b.index);
  const items: Lesson[] = [];
  const topics = new Set<string>();
  for (const q of pool) {
    if (topics.has(q.topic)) continue;
    topics.add(q.topic);
    items.push(yield* compare(q));
    if (items.length===6) break;
  }
  for (const q of pool) {
    if (items.length>=3) break;
    if (!items.some(i=>i.index===q.index)) items.push(yield* compare(q));
  }
  // Lead with win changes. Revisit recurring situations ahead of smaller differences.
  const score = (l:Lesson) => l.delta + (repeated.has(l.topic) && l.delta>=0 ? 25 : 0);
  return items.sort((a,b)=>score(b)-score(a) || Number(a.same)-Number(b.same)).slice(0,3);
}

export function rememberLessons(log:StudyLog, id:string, lessons:Lesson[]):StudyLog {
  const topics = [...new Set(lessons.filter(l=>l.delta>0).map(l=>l.topic))];
  return [{id,topics},...log.filter(r=>r.id!==id)].slice(0,20);
}

export function frequency(log:StudyLog, topic:string) {
  const count = log.filter(r=>r.topics.includes(topic)).length;
  return count>=2 ? '近 '+log.length+' 局中有 '+count+' 局可练「'+topic+'」' : '';
}

// Only keep the three best examples, even for an unbounded run. A duplicate
// settlement or a resumed report must not add a second copy of the same move.
export interface RunLesson<T> { lesson:Lesson; round:number; source:T }
export function runLessons<T>(prior:RunLesson<T>[], source:T, round:number, lessons:Lesson[]) {
  return [...prior.filter(x=>x.round!==round), ...lessons.map(lesson=>({lesson,round,source}))]
    .sort((x,y)=> y.lesson.delta-x.lesson.delta || Number(x.lesson.same)-Number(y.lesson.same) ||
      y.round-x.round || x.lesson.index-y.lesson.index).slice(0,3);
}
