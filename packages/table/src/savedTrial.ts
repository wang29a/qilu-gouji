import { isPublicForcedPass, restoreDecision, type GameState } from '@gouji/engine';
import type { GameAction, ReplayStep, ReplayView, SeatIndex } from '@gouji/shared';
import { recordStep, type Branch } from './puzzles.js';
import { trialReplay } from './rematch.js';

// Store accepted moves only. Never duplicate the six hands, a bot policy,
// or a settlement. Reopening still requires access to the original round.
type Move = 0 | 1 | [2 | 3 | 4 | 5, ...number[]];
export interface SavedTrial {
  v: 1;
  matchId: string;
  viewer: SeatIndex;
  start: number;
  line: Move[];
  base?: { origin:number; line:Move[] };
}
export function packAction(action:GameAction):Move {
  switch(action.type) {
    case 'PASS': return 0;
    case 'YIELD_TO_TEAM': return 1;
    case 'PLAY_CARDS': return [action.asBurn?3:2,...action.cardIds];
    case 'SUBMIT_TRIBUTE': return [4,...action.cardIds];
    case 'RETURN_TRIBUTE': return [5,...action.cardIds];
  }
}
function packStep(step:ReplayStep):Move {
  if (step.kind==='PASS') return 0;
  if (step.kind==='YIELD_TO_TEAM') return 1;
  return [step.events.some(e=>e.type==='BURN_STARTED')?3:2,...step.cards.map(c=>c.id)];
}
export function unpackAction(move:Move):GameAction {
  if (move===0) return {type:'PASS'};
  if (move===1) return {type:'YIELD_TO_TEAM'};
  const [code,...cardIds]=move;
  if (code===4) return {type:'SUBMIT_TRIBUTE',cardIds};
  if (code===5) return {type:'RETURN_TRIBUTE',cardIds};
  return {type:'PLAY_CARDS',cardIds,asBurn:code===3};
}
export function validLine(raw:unknown): raw is Move[] {
  return Array.isArray(raw) && raw.length>0 && raw.length<=4096 && raw.every(move =>
    move===0 || move===1 || (Array.isArray(move) && move.length>=2 && move.length<=325 &&
    [2,3,4,5].includes(move[0]) && move.slice(1).every(id=>Number.isInteger(id)&&id>=0&&id<324)));
}
export function isSavedTrial(raw:unknown):raw is SavedTrial {
  const r=raw as SavedTrial;
  return r?.v===1 && typeof r.matchId==='string' && Number.isInteger(r.viewer) && r.viewer>=0 && r.viewer<6 &&
    Number.isInteger(r.start) && r.start>=0 && r.start<=4096 && validLine(r.line) &&
    (r.base===undefined || (!!r.base && Number.isInteger(r.base.origin) && r.base.origin>=0 &&
     r.base.origin<=r.start && validLine(r.base.line) && r.start-r.base.origin<r.base.line.length));
}

export type TrialReference = { game:ReplayView; origin:number };
export function saveTrial(game:ReplayView, start:number, branch:Branch, reference?:TrialReference):SavedTrial {
  return {v:1,matchId:game.summary.matchId,viewer:game.viewer,start,line:branch.moves.map(packStep),
    ...(reference && {base:{origin:reference.origin,line:reference.game.steps.slice(reference.origin).map(packStep)}})};
}
export function playback(initial:GameState,line:Move[]):Branch {
  let state=initial;
  const moves:ReplayStep[]=[];
  for (const move of line) {
    if (state.phase!=='PLAYING') throw Error('练习牌谱提前结束');
    const next=recordStep(state,unpackAction(move));
    moves.push(next.step);
    state=next.state;
  }
  if (!state.settlement) throw Error('练习牌谱缺少结算');
  return {state,moves};
}
export function reopenTrial(game:ReplayView,saved:SavedTrial) {
  if (!isSavedTrial(saved) || saved.matchId!==game.summary.matchId || saved.viewer!==game.viewer)
    throw Error('练习与原局不符');
  const {base,start}=saved;
  let reference:TrialReference|undefined;
  if (base) {
    const previous=playback(restoreDecision(game,base.origin),base.line);
    reference={origin:base.origin,game:trialReplay(game,base.origin,previous.moves,previous.state.settlement!)};
  }
  const state=restoreDecision(reference?.game ?? game,start);
  if (isPublicForcedPass(state)) throw Error('不能从自动过牌重打');
  return {reference,branch:playback(state,saved.line)};
}
