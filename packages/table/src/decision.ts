import {
  canBeat, canForfeitPoint, findBeatingPlays, findLeadPlays, hasOpeningGroup,
  parsePlay, passesPostPlayChecks, returnableCards, suggestedTribute, validateBieSanPlay,
} from '@gouji/engine';
import type { Card, PlayerTableView } from '@gouji/shared';

function constraints(view: PlayerTableView) {
  return {
    fourLocked: view.fourLocked,
    exemptBieSan: view.seats[view.viewerSeat].exemptBieSan,
    mustHangJoker: view.turnSubState.mustHangJoker,
    reserveOneJokerForNextHand: view.allowedActions.includes('BURN_PLAY') &&
      view.rules.shaoPai.mustHangJokerEveryHand,
  };
}

// Check only a pending local play. The server still validates every submitted action.
// A protected burn shown on the table is not a target for the next lead.
export function selectionIssue(view: PlayerTableView, cards: Card[]) {
  const { myHand, rules, turnSubState: turn, allowedActions } = view;
  if (!cards.length || view.phase !== 'PLAYING' ||
    !(allowedActions.includes('PLAY_CARDS') || allowedActions.includes('BURN_PLAY'))) return;
  const opts = constraints(view);
  const four = cards.some(c => c.rank === '4');
  if (turn.mustPlayFour || (four && canForfeitPoint(view,view.viewerSeat))) {
    if (cards.some(c => c.rank !== '4') || cards.length !== myHand.filter(c => c.rank === '4').length)
      return '出齐 4';
  } else if (four && opts.fourLocked) return '4 已锁';
  const last = turn.kind === 'LEAD' ? null : view.currentTrick.lastPlay;
  if (last && cards.length !== last.totalCount) {
    return cards.length < last.totalCount
      ? `还差 ${last.totalCount - cards.length} 张`
      : `多选 ${cards.length - last.totalCount} 张`;
  }
  const play = parsePlay(cards,rules);
  if (!play) return '牌型不符';
  if (!validateBieSanPlay(myHand,cards,rules,opts.exemptBieSan)) return '须憋三';
  if (last) {
    const previous = parsePlay(last.cards,rules);
    if (previous && !canBeat(previous,play,rules)) return '压不住';
  }
  if (!passesPostPlayChecks(myHand,cards,rules,opts)) {
    if (opts.mustHangJoker) return '需挂王';
    if (opts.reserveOneJokerForNextHand) return '需留王';
  }
}

// The search is a set of suggestions, never a whitelist for manual selections.
export function suggestedPlays(view: PlayerTableView) {
  const { myHand, rules, turnSubState: turn, allowedActions } = view;
  if (view.phase !== 'PLAYING' || turn.mustPlayFour ||
    !(allowedActions.includes('PLAY_CARDS') || allowedActions.includes('BURN_PLAY'))) return [];
  const opts = constraints(view);
  if (turn.kind === 'LEAD') {
    return findLeadPlays(myHand,rules,{
      ...opts, fourLocked:opts.fourLocked ||
        (canForfeitPoint(view,view.viewerSeat) && hasOpeningGroup(myHand,rules)),
    });
  }
  const last = view.currentTrick.lastPlay;
  const prev = last && parsePlay(last.cards,rules);
  return prev ? findBeatingPlays(myHand,prev,rules,opts) : [];
}

export function nextSuggestion(plays: Card[][], selected: Card[]) {
  if (!plays.length) return;
  const ids = new Set(selected.map(card => card.id));
  const index = plays.findIndex(play => play.length === ids.size && play.every(card => ids.has(card.id)));
  return plays[(index + 1) % plays.length];
}

export function returnCountFor(view: PlayerTableView) {
  return view.pendingTributes.reduce((n, t) =>
    t.toSeat === view.viewerSeat ? n + t.count - t.returnedCount : n, 0);
}

// Returning the same cards in a different order may pay different people.
export function sameSelection(view: PlayerTableView, current: readonly number[], next: readonly number[]) {
  return current.length===next.length && next.every((id,i)=>
    view.phase==='RETURNING_TRIB'?current[i]===id:current.includes(id));
}

// Keyboard and touch must cycle through the same legal candidates.
export function hintCards(view: PlayerTableView, selected: Card[], plays?: Card[][]) {
  if (view.allowedActions.includes('SUBMIT_TRIBUTE')) return suggestedTribute(view);
  if (view.allowedActions.includes('RETURN_TRIBUTE')) {
    const me = view.seats[view.viewerSeat];
    return returnableCards(view.myHand, view.rules, me.exemptBieSan).slice(0, returnCountFor(view));
  }
  return nextSuggestion(plays ?? suggestedPlays(view), selected);
}
