import { isSavedTrial, packAction, unpackAction, type SavedTrial } from '@gouji/table/savedTrial';
import { canRevise, compareRoutes, trialChoice, type Route } from '@gouji/table/rematch';
import { keyCaption, keyReview, momentIndex, type KeyHand, type RecordedHand } from '@gouji/table/roundMoment';
import { applyAction, coveredSeat, projectStateForSeat, isPublicForcedPass, type GameState } from '@gouji/engine';
import { BOT_LEVELS, scoreRound, type GameAction, type SeriesScore, type RoundMoment, type PlayerTableView, type PlayerFinishRank } from '@gouji/shared';
import { actor, type Match } from './match.js';
import { trickCardLabel } from '@gouji/table/tableLabels';

// A round records accepted actions, not regenerated bot choices. The starting
// state already includes the deal and buy-three operations. The tape also
// covers tribute and automatic passes.
export interface RoundTape {
  manual?: number[];
  lessons?: import('@gouji/table/coach').Lesson[] | null;
  start: GameState;
  series: SeriesScore;
  actions: GameAction[];
}
export interface Cursor {
  index: number;
  count: number;
  description: string;
  retry: boolean;
  practiceAt?: number;
  frame?: PlayerTableView;
  marks: readonly KeyHand[];
  rewinds: ReadonlyMap<number,number>;
  highlight?: { index: number; kind: RoundMoment['kind'] };
}

export type ArchivedRound = Pick<Match, 'settings' | 'avatars'> & {
  tape: RoundTape;
  rank: PlayerFinishRank;
  moment?: RoundMoment;
  won: boolean;
  score: number;
};

const capacity = 6;
export function recentRounds(raw: unknown, match?: Match): ArchivedRound[] {
  const rounds: ArchivedRound[] = Array.isArray(raw) ? raw.filter(r =>
    r?.tape?.start?.seats?.length === 6 && typeof r.tape.start.matchId === 'string' &&
    Array.isArray(r.tape.actions) && r.tape.actions.length && r.tape.series?.wins?.length === 2 &&
    r.avatars?.length === 6 && BOT_LEVELS.includes(r.settings?.level) &&
    Number.isInteger(r.rank) && r.rank >= 1 && r.rank <= 6 && Number.isFinite(r.score)
  ) : [];
  const me = match?.state.settlement?.rankings.find(p => p.seat === 0);
  if (me && match?.tape?.actions.length) {
    const { settings, avatars, tape } = match;
    const old = rounds.findIndex(r => r.tape.start.matchId === match.state.matchId);
    if (old >= 0) rounds.splice(old, 1);
    rounds.unshift({ settings, avatars, tape, moment: match.state.moment, rank: me.finishRank, won: match.state.settlement!.winningTeam === 0, score: me.scoreDelta });
  }
  return rounds.slice(0, capacity);
}

// Rebuild each continuation from accepted actions, including implicit
// passes. No policy is run here: archived games may predate today's AI.
function route(start: GameState, actions: GameAction[]) {
  let state = start;
  const moves: Route['moves'] = [];
  for (const action of actions) {
    const seat = actor(state);
    if (seat === null) throw Error('牌谱提前结束');
    if (isPublicForcedPass(state) && action.type!=='PASS') throw Error('自动过牌不符');
    const cards = 'cardIds' in action ? state.seats[seat].hand.filter(c => action.cardIds.includes(c.id)) : [];
    const next = applyAction(state, seat, action);
    moves.push({ seat, kind: action.type, cards, events: next.events, burn: action.type === 'PLAY_CARDS' && action.asBurn,
      revisable: seat === 0 && canRevise(state,action),
      lead: state.phase === 'PLAYING' && state.turnSubState.kind === 'LEAD' });
    state = next.state;
  }
  if (!state.settlement) throw Error('牌谱缺少结算');
  return { moves, end: state.settlement, state, prior:start.currentTrickLastPlay ?? start.previousTrick?.at(-1) };
}

export function recentTrials(raw:unknown, recent:ArchivedRound[]):SavedTrial[] {
  if (!Array.isArray(raw)) return [];
  const kept:SavedTrial[]=[];
  for (const {tape} of recent) {
    const item=raw.slice(0,capacity).find(t=>t?.matchId===tape.start.matchId);
    if (isSavedTrial(item) && item.viewer===0 && (item.base?.origin ?? item.start)<tape.actions.length)
      kept.push(item);
  }
  return kept;
}

export class Review {
  pending?: SavedTrial;
  private cache = new Map<number, GameState>();
  private tape: RoundTape;
  readonly highlight?: Cursor['highlight'];
  readonly marks: KeyHand[];
  readonly rewinds: ReadonlyMap<number,number>;
  private source: Pick<Match, 'settings' | 'avatars'>;
  constructor(readonly original?: Match, readonly archived?: ArchivedRound) {
    const source = archived ?? original;
    if ((!archived && !original?.state.settlement) || !source?.tape?.actions.length) throw Error('这局没有完整牌谱');
    this.source = source;
    this.tape = source.tape;
    this.cache.set(0, this.tape.start);
    const moment = archived ? archived.moment : original?.state.moment;
    const index = momentIndex(this.tape.actions, moment);
    if (moment && index !== undefined) this.highlight = { index, kind: moment.kind };
    const steps: RecordedHand[] = [];
    const end = this.position(this.tape.actions.length, steps);
    if (!end.settlement) throw Error('牌谱缺少结算');
    const review = keyReview(steps,this.tape.start.rules);
    this.marks = review.marks;
    this.rewinds = review.rewinds;
  }
  private position(target: number, steps?: RecordedHand[]) {
    let start = target;
    while (start > 0 && !this.cache.has(start)) start--;
    let state = this.cache.get(start)!;
    for (let i = start; i < target; i++) {
      const seat = actor(state);
      if (seat === null) throw Error('这局牌谱不完整');
      const move = this.tape.actions[i];
      const next = applyAction(state, seat, move);
      if (steps && state.phase === 'PLAYING') {
        const cards = move.type === 'PLAY_CARDS' ? state.seats[seat].hand.filter(c => move.cardIds.includes(c.id)) : [];
        steps.push({ index:i, seat, cards, events:next.events, lead:state.turnSubState.kind === 'LEAD',
          revisable:seat===0 && canRevise(state,move),
          cover:cards.length ? coveredSeat(state,seat,cards.length) : undefined });
      }
      state = next.state;
      if ((i + 1) % 16 === 0) this.cache.set(i + 1, state);
    }
    return state;
  }
  seek(index: number) {
    const { actions, series } = this.tape;
    index = Math.max(0, Math.min(actions.length - 1, index));
    const state = this.position(index);
    const seat = actor(state);
    if (seat === null) throw Error('无法还原此手');
    const move = actions[index];
    const player = state.seats[seat];
    const cards = 'cardIds' in move ? player.hand.filter((c) => move.cardIds.includes(c.id)) : [];
    const action =
      move.type === 'PASS'
        ? '过'
        : move.type === 'YIELD_TO_TEAM'
          ? '让牌'
          : move.type === 'SUBMIT_TRIBUTE'
            ? '进贡'
            : move.type === 'RETURN_TRIBUTE'
              ? '还贡'
              : move.asBurn
                ? '烧牌'
                : '出';
    const marked = this.marks.find(m=>m.index===index);
    const description = marked ? keyCaption(marked,s=>s===0?'我':state.seats[s].nickname)
      : player.nickname + ' ' + action + ' ' + (cards.length ? trickCardLabel(cards) : '');
    const retry = seat === 0 && !isPublicForcedPass(state);
    const cursor: Cursor = {
      index,
      count: actions.length,
      description,
      marks: this.marks,
      rewinds: this.rewinds,
      highlight: this.highlight,
      retry,
      practiceAt: marked ? this.rewinds.get(index) : retry ? index : undefined,
    };
    // The scrubber shows the result of this action. The original state below
    // stays immediately before it so retry can still make a different move.
    if (state.phase === 'PLAYING') {
      const after = applyAction(state, seat, move).state;
      const frame = projectStateForSeat(after, 0);
      // Winning a trick can synchronously clear the table. Hold its last
      // play on this frame until the recorded next lead replaces it.
      if (!frame.currentTrick.lastPlay && after.previousTrick?.length) {
        frame.currentTrick = {
          leader: after.previousTrick[0].seat, history: after.previousTrick,
          lastPlay: after.previousTrick.at(-1)!,
        };
      }
      cursor.frame = frame;
    }
    const match: Match = {
      avatars: this.source.avatars,
      settings: this.source.settings,
      state,
      series,
      seq: index,
      previous: actions[index - 1]?.type,
      log: [],
      tape: undefined,
      facts: undefined,
      reward: undefined,
    };
    return { match, cursor };
  }
  private branch?: {
    index:number; tape:RoundTape; previous:Match['previous']; reference:GameAction[];
    origin?:number; prefix:GameAction[]; original?:Route;
  };
  // A revision starts a fresh tape. Keep just the completed branch until
  // that revision either settles or the player returns to the comparison.
  currentTrial() {
    if (!this.branch) throw Error('没有可重打的牌局');
    return this.branch;
  }
  restoreTrial(branch:ReturnType<Review['currentTrial']>) {
    this.branch=branch;
  }
  retry(index: number) {
    const { match, cursor } = this.seek(index);
    if (!cursor.retry) throw Error('这一步无法重打');
    return this.begin(index,match.state,match.previous,this.tape.actions.slice(index));
  }
  private begin(index:number, state:GameState, previous:Match['previous'], reference:GameAction[], origin?:number, prefix:GameAction[]=[]):Match {
    const {settings,avatars}=this.source;
    const series=this.tape.series;
    const tape:RoundTape={start:state,series,actions:[]};
    this.branch={index,tape,reference,previous,origin,prefix};
    const first=reference[0];
    const label=first && state.phase==='PLAYING' ? trialChoice({
      kind:first.type,seat:0,lead:state.turnSubState.kind==='LEAD',
      cards:first.type==='PLAY_CARDS' ? state.seats[0].hand.filter(c=>first.cardIds.includes(c.id)) : [],
      burn:first.type==='PLAY_CARDS' && first.asBurn,
    },origin!==undefined) : undefined;
    return {avatars,settings,series,state,tape,previous,seq:index,log:[],trusteeLevel:settings.level,trialChoice:label};
  }
  again() {
    const b=this.branch;
    if (!b) throw Error('没有可重打的牌局');
    return this.begin(b.index,b.tape.start,b.previous,b.reference,b.origin,b.prefix);
  }
  // Replay only the chosen column's accepted prefix. The new branch keeps
  // its remaining moves as the reference, not a chain of older practice games.
  revise(side:0|1, index:number) {
    const b=this.branch;
    if(!b) throw Error('没有可重打的牌局');
    const actions=side===0?b.reference:b.tape.actions;
    const offset=index-b.index;
    if(!Number.isInteger(offset) || offset<0 || offset>=actions.length) throw Error('这一步无法重打');
    let state=b.tape.start;
    for(let i=0;i<offset;i++) {
      const seat=actor(state);
      if(seat===null) throw Error('牌谱提前结束');
      state=applyAction(state,seat,actions[i]).state;
    }
    if(actor(state)!==0 || !canRevise(state,actions[offset])) throw Error('这一步无法重打');
    return this.begin(index,state,actions[offset-1]?.type ?? b.previous,actions.slice(offset),
      b.origin ?? (side===1?b.index:undefined),
      b.origin!==undefined || side===1 ? b.prefix.concat(actions.slice(0,offset)) : []);
  }
  remember() {
    const b=this.branch;
    if (!b) return;
    this.pending={v:1,matchId:this.tape.start.matchId,viewer:0,start:b.index,line:b.tape.actions.map(packAction),
      ...(b.origin!==undefined && {base:{origin:b.origin,line:b.prefix.concat(b.reference).map(packAction)}})};
  }
  reopen(saved:SavedTrial) {
    if (!isSavedTrial(saved) || saved.viewer!==0 || saved.matchId!==this.tape.start.matchId)
      throw Error('练习与原局不符');
    const {base,start}=saved;
    const first=base?.origin ?? start;
    if (first>=this.tape.actions.length) throw Error('找不到重打起点');
    let match=this.retry(first);
    if (base) {
      match.tape!.actions=base.line.map(unpackAction);
      match=this.revise(1,start);
    }
    const b=this.branch!;
    const actions=saved.line.map(unpackAction);
    const left=route(b.tape.start,b.reference);
    const right=route(b.tape.start,actions);
    b.tape.actions=actions;
    b.original=left;
    match.state=right.state;
    match.series=scoreRound(match.series,right.end);
    match.seq+=actions.length;
    match.previous=actions.at(-1)!.type;
    const rematch=compareRoutes(0,start,left,right,b.origin);
    return {match,rematch};
  }
  comparison() {
    const branch = this.branch;
    if (!branch) return;
    const { index, tape } = branch;
    branch.original ??= route(tape.start, branch.reference);
    return compareRoutes(0, index, branch.original, route(tape.start, tape.actions),branch.origin);
  }
  nextDecision(from: number) {
    const total = this.tape.actions.length;
    for (let i = 1; i <= total; i++) {
      const index = (from + i) % total;
      const s = this.position(index);
      if (actor(s) === 0 && !isPublicForcedPass(s)) return this.seek(index);
    }
    throw Error('这局没有可重打的决定');
  }
}
