import { isTributeRank } from '@gouji/engine';
import type { Card, PlayerTableView, Rank } from '@gouji/shared';
import { quickFollows } from './quickFollow.js';
import { groupCards } from './groups.js';

// The Pixi and native racks must agree about the hittable cards, including
// during tribute. Dimming a rank never locks a legal manual wildcard play.
export function handPresentation(view: PlayerTableView, columns: { rank: Rank; cards: Card[] }[]) {
  const responses = quickFollows(view, columns);
  const following =
    !!view.currentTrick.lastPlay?.totalCount &&
    (view.allowedActions.includes('PLAY_CARDS') || view.allowedActions.includes('BURN_PLAY'));
  const returning = view.phase === 'RETURNING_TRIB';
  const paying = view.phase === 'TRIBUTING';
  function forColumn(col: { rank: Rank; cards: Card[] }) {
    const locked =
      (paying && !isTributeRank(col.rank)) ||
      (col.rank === '4' && (view.fourLocked || (returning && view.rules.deckMode === 'single4'))) ||
      (returning &&
        col.rank === '3' &&
        col.cards.length === 1 &&
        (view.rules.bieSan.sixThrees || (view.rules.bieSan.enabled && !view.seats[view.viewerSeat].exemptBieSan)));
    const playable = !following || responses.has(col.rank);
    const boost = following && playable && !locked ? 4.5 : 0;
    return { locked, playable, boost, tint: locked ? 0x9aa29e : !playable ? 0xc2c6be : 0xffffff };
  }
  return { responses, following, forColumn };
}

export const handLift = (lift: number, selected: boolean, boost: number) =>
  selected ? lift + (boost > 0 ? 2 : 0) : boost;

export const cardCenter = (start: number, length: number) => Math.round((start + length * 0.5) * 2) / 2;

// Accept a whole selection or fall back to the normal turn defaults. Never
// replace missing physical cards with other copies of the same rank.
export function restoredHandIds(view: PlayerTableView, seq: number, saved?: { seq: number; ids: number[] }) {
  if (!saved || saved.seq !== seq || view.settlement || view.turnSubState.mustPlayFour ||
      !Array.isArray(saved.ids) || !saved.ids.length || saved.ids.length > view.myHand.length ||
      new Set(saved.ids).size !== saved.ids.length) return;
  const columns = groupCards(view.myHand);
  const style = handPresentation(view, columns);
  const free = new Set(columns.flatMap(c => style.forColumn(c).locked ? [] : c.cards.map(card => card.id)));
  if (saved.ids.every(id => free.has(id))) return saved.ids;
}
