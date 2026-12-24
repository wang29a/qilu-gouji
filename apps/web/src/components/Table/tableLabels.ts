import { canForfeitPoint, canOpenPoint, isPureGouji, parsePlay } from '@gouji/engine';
import type { Card, PlayerTableView, PublicSeatState, RuleConfig } from '@gouji/shared';

export function burnActionLabel(view: PlayerTableView) {
  const { actor, kind } = view.turnSubState;
  const last = view.currentTrick.lastPlay;
  if (!last || actor === null) return;
  const owner = view.seats[last.seat]!;
  if (kind === 'BURN_WINDOW') {
    if (owner.burningActive) return '反烧';
    return owner.team === view.seats[actor]!.team ? '联邦烧牌' : '烧牌';
  }
  if (kind === 'GOUJI_OPPONENT' && owner.burningActive) return '解烧';
}

export function tableName(seat: PublicSeatState): string {
  return seat.isBot ? seat.nickname.replace(/\(AI\)$/, '') : seat.nickname;
}

export function showPointLabels(view: PlayerTableView): boolean {
  return view.rules.kaiDian.enabled && view.seats.some(s => !s.openedPoint);
}

export function goujiLabel(cards: readonly Card[], rules: RuleConfig): string | null {
  const play = parsePlay(cards, rules);
  if (!play?.isGouji) return null;
  if (play.hasJoker) return play.isPureJoker ? '纯王够级' : '挂王够级';
  if (play.twoCount) return play.baseRank === '2' ? '纯 2 够级' : '贴 2 够级';
  return `${play.baseRank} × ${play.baseCount} 够级`;
}

// Only the player who can still change this decision needs the reminder.
export function selectionLabel(cards: readonly Card[], view: PlayerTableView): string | null {
  const play = parsePlay(cards, view.rules);
  if (play?.baseRank === '4' && canForfeitPoint(view, view.viewerSeat)) {
    const cost = view.rules.kaiDian.unopenedPenaltyTribute;
    return view.rules.tribute.enabled && cost > 0 ? `点贡×${cost}` : null;
  }
  if (!play?.isGouji) return null;
  const competing = view.phase === 'PLAYING' && view.allowedActions.includes('PLAY_CARDS') &&
    !view.turnSubState.mustPlayFour && canOpenPoint(view, view.viewerSeat);
  return competing && !isPureGouji(play) ? '够级 · 不开点' : '够级';
}
