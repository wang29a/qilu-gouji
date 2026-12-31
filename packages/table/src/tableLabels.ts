import { canForfeitPoint, canOpenPoint, isPureGouji, parsePlay } from '@gouji/engine';
import { ALL_RANKS_ASC, RANK_DISPLAY, type Card, type PlayerTableView, type PublicSeatState, type Rank, type RuleConfig } from '@gouji/shared';

const countNames = ['', '单', '对', '三张', '四张', '五张', '六张', '七张', '八张', '九张', '十张'];

// Read the natural rank first, even when a joker or a 2 sorts ahead of it.
export function trickCardLabel(cards: readonly Card[]): string {
  const counts = new Map<Rank, number>();
  for (const { rank } of cards) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  let label = '';
  let hasJoker = false;
  for (const rank of ALL_RANKS_ASC) {
    const n = counts.get(rank);
    if (!n) continue;
    const joker = rank === 'SJ' || rank === 'BJ';
    if (label) label += joker && !hasJoker ? '挂' : rank === '2' ? '贴' : '、';
    const prefix = n === 1 && (joker || counts.size > 1) ? '' : countNames[n] ?? n + '张';
    label += prefix + (prefix && !joker && counts.size === 1 ? ' ' : '') + RANK_DISPLAY[rank];
    hasJoker ||= joker;
  }
  return label;
}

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

// The final prompt and its commit button should name the same action.
export function playActionLabel(view: PlayerTableView, cards: readonly Card[]) {
  if (view.turnSubState.mustPlayFour) return '开点';
  if (cards.some(c => c.rank === '4') && canForfeitPoint(view, view.viewerSeat)) return '弃点';
  return burnActionLabel(view) ?? (view.turnSubState.mustHangJoker ? '挂王出牌' : '出牌');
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
  return `${trickCardLabel(cards)} 够级`;
}

// Only the player who can still change this decision needs the reminder.
export function selectionLabel(cards: readonly Card[], view: PlayerTableView): string | null {
  const play = parsePlay(cards, view.rules);
  if (play && view.allowedActions.includes('BURN_PLAY') && view.rules.shaoPai.mustHangJokerEveryHand) {
    const rest = view.myHand.filter(c => !cards.some(p => p.id === c.id));
    const jokers = rest.filter(c => c.rank === 'SJ' || c.rank === 'BJ');
    if (jokers.length) return jokers.length === 1 ? (jokers[0].rank === 'SJ' ? '留小王' : '留大王') : '留王×' + jokers.length;
    if (rest.some(c => c.rank !== '3')) return '未留王';
  }
  if (play?.baseRank === '4' && canForfeitPoint(view, view.viewerSeat)) {
    const cost = view.rules.kaiDian.unopenedPenaltyTribute;
    return view.rules.tribute.enabled && cost > 0 ? `点贡×${cost}` : null;
  }
  if (!play?.isGouji) return null;
  const competing = view.phase === 'PLAYING' && view.allowedActions.includes('PLAY_CARDS') &&
    !view.turnSubState.mustPlayFour && canOpenPoint(view, view.viewerSeat);
  return competing && !isPureGouji(play) ? '够级 · 不开点' : '够级';
}

// Names and counts here must be public. The actor can be a spectator’s opponent,
// and an uncontested burn remains visible while its owner leads again.
export function turnCue(view: PlayerTableView) {
  const { actor, kind, mustHangJoker, mustPlayFour } = view.turnSubState;
  if (view.phase !== 'PLAYING' || view.soloPause?.paused || actor === null) return;
  const seat = view.seats[actor];
  const mine = actor === view.viewerSeat;
  const name = mine ? '你' : tableName(seat);
  const last = kind !== 'LEAD' && view.currentTrick.lastPlay;
  const count = last ? last.totalCount : 0;
  const burn = burnActionLabel(view);
  const action = kind === 'BURN_WINDOW' ? (burn === '反烧' ? '可反烧' : burn === '联邦烧牌' ? '可联邦烧牌' : '可烧牌')
    : kind === 'GOUJI_OPPONENT' ? (burn === '解烧' ? '可解烧' : '应战')
    : kind === 'GOUJI_YIELDED' ? '接牌'
    : kind === 'LEAD' ? (mustPlayFour ? '发 4 开点' : mustHangJoker ? '领牌需挂王' : '领牌')
    : '跟牌';
  const phase = kind === 'BURN_WINDOW' ? '问烧' : kind === 'GOUJI_OPPONENT' ? '对头交锋'
    : kind === 'GOUJI_YIELDED' ? '联邦接牌' : view.luanChanActive ? '乱缠' : '';
  const task = mine && seat.trustee ? '已托管' : action;
  return { phase, name, mine, task, count, text: name + task + (count ? ' · ' + count + ' 张' : '') };
}

export function idleSelectionPrompt(view: PlayerTableView): string | null {
  if (view.soloPause?.paused) return null;
  const allowed = new Set(view.allowedActions);
  if (!allowed.size) return null;
  if (view.phase === 'TRIBUTING' && allowed.has('SUBMIT_TRIBUTE')) return '请选进贡牌';
  if (view.phase === 'RETURNING_TRIB' && allowed.has('RETURN_TRIBUTE')) return '请选还贡牌';
  if (view.phase !== 'PLAYING') return null;
  if (view.turnSubState.mustPlayFour && allowed.has('PLAY_CARDS')) return '请发 4 开点';
  const needed = view.currentTrick.lastPlay?.totalCount ?? 0;
  if (allowed.has('BURN_PLAY')) {
    const label = burnActionLabel(view) ?? '烧牌';
    return needed ? `可${label} · 选 ${needed} 张` : `可${label}`;
  }
  if (view.turnSubState.mustHangJoker && allowed.has('PLAY_CARDS')) return '领牌需挂王';
  if (allowed.has('PLAY_CARDS') && view.turnSubState.kind === 'LEAD') return '你领牌';
  if (allowed.has('YIELD_TO_TEAM') && needed > 0) return `应战 ${needed} 张，可让牌`;
  if (allowed.has('PLAY_CARDS') && view.turnSubState.kind !== 'LEAD' && needed > 0) {
    return allowed.has('PASS') ? `跟 ${needed} 张，或过` : `跟 ${needed} 张`;
  }
  return null;
}

// Show the decision in the existing hand toolbar, including on phones where
// the header has no space for the turn guide. Never infer a hidden hand.
export function handPrompt(view: PlayerTableView, cards: Card[]) {
  if (view.soloPause?.paused) return null;
  if (view.allowedActions.includes('SUBMIT_TRIBUTE') || view.allowedActions.includes('RETURN_TRIBUTE')) {
    const giving = view.allowedActions.includes('SUBMIT_TRIBUTE');
    const count = view.pendingTributes.reduce((n, t) => n + (giving
      ? t.fromSeat === view.viewerSeat ? t.count - t.submittedCount : 0
      : t.toSeat === view.viewerSeat ? t.count - t.returnedCount : 0), 0);
    return `${giving ? '进贡' : '还贡'} ${cards.length}/${count} 张`;
  }
  if (view.phase !== 'PLAYING') return null;
  if (!cards.length || (view.turnSubState.mustPlayFour && view.turnSubState.actor === view.viewerSeat)) {
    return idleSelectionPrompt(view);
  }
  const label = selectionLabel(cards, view);
  if (label && label !== '够级') return label;
  const ranks = trickCardLabel(cards);
  const summary = ranks.length > 10 ? `已选 ${cards.length} 张` : ranks;
  return label ? `${summary} · ${label}` : summary;
}
