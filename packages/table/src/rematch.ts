import { isLegalViewerPlay, isPublicForcedPass, projectStateForSeat, replayDecisions, type GameState } from '@gouji/engine';
import { teamNet, type GameAction, type PlayerFinishRank, type ReplayStep, type ReplayView, type RoundSettlement, type SeatIndex } from '@gouji/shared';
import { suggestedPlays } from './decision.js';
import { trickCardLabel } from './tableLabels.js';

// Native tapes also cover the exchanges before the first trick. A web
// ReplayStep satisfies this shape directly. Never compare deck copies.
export interface RecordedMove extends Pick<ReplayStep, 'seat'|'lead'|'cards'> {
  kind: GameAction['type'];
  events?: ReplayStep['events'];
  burn?: boolean;
  revisable?: boolean;
}

// A pass may have been voluntary even when the engine couldn't rule it
// mandatory from public counts. Offer a restart only with an alternative.
export function canRevise(state:GameState, action:GameAction) {
  if (state.phase!=='PLAYING' || isPublicForcedPass(state)) return false;
  const sub=state.turnSubState;
  const view=projectStateForSeat(state,sub.actor);
  if (action.type!=='PASS' && view.allowedActions.includes('PASS')) return true;
  if (view.allowedActions.includes('YIELD_TO_TEAM')) return true;
  if (sub.kind==='LEAD' && sub.mustPlayFour) return false;
  const plays=suggestedPlays(view);
  if (sub.kind==='LEAD') {
    // Suggestions normally preserve a group. A single from it is also
    // a choice, even when the only other card is the reserved three.
    plays.push(...view.myHand.map(card=>[card]),view.myHand.filter(c=>c.rank==='4'));
  }
  const ranks=action.type==='PLAY_CARDS'
    ? view.myHand.filter(c=>action.cardIds.includes(c.id)).map(c=>c.rank).sort().join('/') : '';
  return plays.some(cards=>cards.map(c=>c.rank).sort().join('/')!==ranks && isLegalViewerPlay(view,cards));
}

// Web replays start after tribute. Keep indices absolute until slicing;
// repeated trials use their own accepted prefix, not the old step numbers.
export function replayRoute(game:ReplayView, start:number): Route {
  if (!game.settlement) throw Error('牌谱缺少结算');
  const moves:RecordedMove[]=game.steps.slice(start);
  for (const {index,state,action} of replayDecisions(game)) {
    if (index>=start && !game.steps[index]!.forcedPass && canRevise(state,action))
      moves[index-start]={...moves[index-start]!,revisable:true};
  }
  return {moves,end:game.settlement,prior:game.steps.slice(0,start).findLast(step=>step.cards.length>0)};
}

export function trialReplay(game:ReplayView, start:number, moves:ReplayStep[], end:RoundSettlement):ReplayView {
  return {...game,steps:[...game.steps.slice(0,start),...moves],settlement:end};
}

function burned(s: RecordedMove) {
  return s.burn ?? s.events?.some(e => e.type === 'BURN_STARTED') ?? false;
}

function key(s: RecordedMove) {
  return [s.seat, s.kind, burned(s), ...s.cards.map(c => c.rank).sort()].join('/');
}

export function divergence(original: RecordedMove[], practice: RecordedMove[]) {
  let index = 0;
  while (index < original.length && index < practice.length && key(original[index]!) === key(practice[index]!)) index++;
  if (index === original.length && index === practice.length) return null;
  // Compare leaders trick by trick. Passing or burning can change the
  // number of replies before the same player next has the lead.
  const leaders = (moves: RecordedMove[]) => moves.flatMap((s,i) =>
    i > index && s.lead ? [{ seat:s.seat, index:i }] : []);
  const before = leaders(original), after = leaders(practice);
  let n = 0;
  while (n < before.length && before[n]?.seat === after[n]?.seat) n++;
  return { index, leads: [before[n]?.index ?? -1, after[n]?.index ?? -1] };
}

export function actionLabel(step?: RecordedMove) {
  if (!step) return '已结算';
  if (step.kind === 'PASS') return '过牌';
  if (step.kind === 'YIELD_TO_TEAM') return '让牌';
  const prefix = step.kind === 'SUBMIT_TRIBUTE' ? '进贡 ' : step.kind === 'RETURN_TRIBUTE' ? '还贡 ' : burned(step) ? '烧 ' : '';
  return prefix + trickCardLabel(step.cards);
}

export function trialChoice(step: RecordedMove, repeated: boolean) {
  return (repeated ? '上次' : '原局')+' · '+actionLabel(step);
}

export interface Route {
  moves: RecordedMove[];
  end: RoundSettlement;
  // The first decision may already be a reply to a public play.
  prior?: Pick<RecordedMove,'seat'|'cards'>;
}

export interface RoutePlay {
  index: number;
  seat: SeatIndex;
  lead: boolean;
  label: string;
  cards: RecordedMove['cards'];
  passed: SeatIndex[];
  finishes: { seat: SeatIndex; rank: PlayerFinishRank; trapped: boolean }[];
  point?: { seat: SeatIndex; kind: '开点'|'弃点'; via?: string; choice?: number };
  choice?: number;
}
type RouteCell = RoutePlay | '本轮结束' | '本局结束';

export interface FinishLink {
  side: number;
  seat: SeatIndex;
  frame: number;
}

// A pass can settle a trick. Keep its ranks with the visible play even
// when several players finish at once. Old records may have no events.
export function nextFinish(frames: [RouteCell,RouteCell][], current: number) {
  for (let i = current + 1; i < frames.length; i++) {
    if (frames[i]!.some(cell => typeof cell !== 'string' && cell.finishes.length)) return i;
  }
}

export function nextPoint(frames: [RouteCell,RouteCell][], current: number) {
  for (let i = current+1; i < frames.length; i++) {
    if (frames[i]!.some(cell => typeof cell !== 'string' && cell.point)) return i;
  }
}

export function routeCaption(move:RoutePlay) {
  return move.point?.via ? move.point.via+' → '+move.label : move.label;
}

// The columns may be several turns apart. An ended trick or round keeps
// its own last decision; never borrow a step from the other timeline.
export function choiceAt(frames: [RouteCell,RouteCell][], current:number, side:0|1) {
  for(let i=current;i>=0;i--) {
    const cell=frames[i]?.[side];
    // A pass over a just-played four is displayed on the same card,
    // but changing that pass cannot prevent a point already confirmed.
    if(i===current && cell && typeof cell!=='string' && cell.point) return cell.point.choice;
    if(cell && typeof cell!=='string' && cell.choice!==undefined) return cell.choice;
  }
}

export function changeLabel(index:number) {
  return '改第 '+(index+1)+' 步';
}

// Keep the first differing choice even if it was a pass. Subsequent
// passes belong to the preceding choice, never to the next leader.
function tricks({moves,prior}: Route, from: number, start: number) {
  const rounds: RoutePlay[][] = [];
  let choice:number|undefined;
  for(let i=0;i<from;i++) {
    const move=moves[i]!;
    if(move.revisable) choice=start+i;
    if(move.kind==='PLAY_CARDS') prior=move;
  }
  for (let i = from; i < moves.length; i++) {
    const move = moves[i]!;
    if (i === from || move.lead) rounds.push([]);
    const round = rounds.at(-1)!;
    if(move.revisable) choice=start+i;
    if (move.kind === 'PASS' && round.length) {
      round.at(-1)!.passed.push(move.seat);
    } else {
      round.push({ index:start+i, seat:move.seat, lead:move.lead, label:actionLabel(move),
        cards:move.cards, passed:[], finishes:[] });
    }
    if (choice!==undefined) round.at(-1)!.choice=choice;
    for (const event of move.events ?? []) {
      // Attribute a point to its winner even when the action is another
      // player's pass. A compulsory four confirms the previous trick.
      if (event.type==='POINT_OPENED' || event.type==='POINT_FORFEITED') {
        const opened=event.type==='POINT_OPENED';
        const four=move.lead && move.cards.length && move.cards.every(c=>c.rank==='4');
        const via=opened && four && prior?.seat===event.seat ? trickCardLabel(prior.cards) : undefined;
        round.at(-1)!.point={seat:event.seat,kind:opened?'开点':'弃点',via,choice};
      }
      if (event.type !== 'PLAYER_FINISHED_RANK') continue;
      const trapped = move.events!.some(e => e.type === 'MEN_EXECUTED' && e.victim === event.seat);
      round.at(-1)!.finishes.push({ seat:event.seat, rank:event.rank, trapped });
    }
    if (move.kind==='PLAY_CARDS') prior=move;
  }
  return rounds;
}

// A trick can end sooner on either side. Never compare the next lead
// with someone still replying to the preceding trick.
function playThrough(original: Route, practice: Route, start: number, diff: ReturnType<typeof divergence>) {
  const frames: [RouteCell,RouteCell][] = [];
  let swing: number | undefined;
  if (diff) {
    const a = tricks(original,diff.index,start), b = tricks(practice,diff.index,start);
    for (let r=0; r<Math.max(a.length,b.length); r++) {
      const left=a[r], right=b[r];
      if (r && swing===undefined && left?.[0]?.seat !== right?.[0]?.seat) swing=frames.length;
      for (let i=0; i<Math.max(left?.length ?? 0,right?.length ?? 0); i++) {
        frames.push([
          left?.[i] ?? (r+1<a.length ? '本轮结束' : '本局结束'),
          right?.[i] ?? (r+1<b.length ? '本轮结束' : '本局结束'),
        ]);
      }
    }
  }
  return { frames, swing };
}

export function compareRoutes(viewer: SeatIndex, start: number, original: Route, practice: Route, origin?:number) {
  const diff = divergence(original.moves, practice.moves);
  const path = playThrough(original,practice,start,diff);
  const turn = diff && (original.moves[diff.index] ?? practice.moves[diff.index]);
  const changedLeader = !!diff?.leads.some(i => i >= 0);
  // Keep each teammate in the same row even if the order of finish changes.
  const members = [0,2,4].map(offset => (viewer + offset) % 6 as SeatIndex);
  function column({ moves, end }: Route, side: number) {
    // Resolve only actual finish events after the divergence. A pass can
    // award a rank to someone other than the player shown on the card.
    const ranks = members.map(seat => {
      const rank = end.rankings.find(p => p.seat === seat)!;
      const frame = path.frames.findIndex(pair => {
        const move = pair[side]!;
        return typeof move !== 'string' && move.finishes.some(f => f.seat===seat && f.rank===rank.finishRank);
      });
      const stop: FinishLink | undefined = frame<0 ? undefined : {side,seat,frame};
      return {...rank,stop};
    });
    const lead = diff?.leads[side] ?? -1;
    return {
      won: end.winningTeam === viewer % 2, net: teamNet(end, viewer),
      sum: ranks.reduce((n,p) => n + p.finishRank, 0), ranks,
      action: actionLabel(moves[diff?.index ?? 0]),
      lead: lead >= 0 ? { seat: moves[lead]!.seat, index: start + lead } : undefined,
    };
  }
  return {
    start, origin, labels:origin===undefined ? ['原局','重打'] as const : ['上次','本次'] as const,
    change: diff && turn ? { seat: turn.seat, index: start + diff.index } : undefined,
    changedLeader, sides: [column(original,0), column(practice,1)] as const,
    path,
  };
}

export type Rematch = ReturnType<typeof compareRoutes>;
