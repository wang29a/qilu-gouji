import { getPresetById } from './presets/index.js';
import type { RuleConfig } from './rules.js';
import type { SeriesMode } from './series.js';
import type { Card } from './card.js';
import type { BotLevel } from './protocol.js';
import type { BuyThreeRecord, PublicGameEvent, RoundSettlement, SeatIndex, TributeRequirement, TributeExchangeRecord } from './view.js';

export interface ReplayStep {
  seat: SeatIndex;
  kind: 'PLAY_CARDS' | 'PASS' | 'YIELD_TO_TEAM';
  cards: Card[];
  events: PublicGameEvent[];
  lead: boolean;
  auto?: boolean;
}

export interface ReplaySummary {
  matchId: string;
  room: string;
  round: number;
  rules: string;
  level?: BotLevel;
  mode?: SeriesMode;
  humans?: number;
  createdAt: number;
  count: number;
  winner?: number;
}

export interface ReplayGame {
  summary: ReplaySummary;
  rules?: RuleConfig;
  antiTribute?: SeatIndex[];
  players: { nickname: string; avatar?: number; exemptBieSan?: boolean; hand: Card[] }[];
  steps: ReplayStep[];
  settlement: RoundSettlement | null;
  buyThree: BuyThreeRecord[];
  tributes: TributeExchangeRecord[];
  partial?: boolean;
}

export type ReplayEntry = ReplaySummary & { viewer: SeatIndex };
export type ReplayView = ReplayGame & { viewer: SeatIndex };

export function teamNet(round: RoundSettlement, seat: SeatIndex) {
  return round.nextTributes.reduce((n, t) =>
    n + (t.fromSeat % 2 - t.toSeat % 2) * t.count * (seat % 2 ? -1 : 1), 0);
}

export const ACHIEVEMENTS = {
  resist: ['四王抗贡', '持至少四张王并触发抗贡'],
  comeback: ['绝地翻盘', '对方拿到头科后，我方赢下本局'],
  counter: ['反烧夺魁', '反烧成功并拿下头科'],
  opened: ['全联邦开点', '我方三人都已开点'],
  double: ['一局双闷', '一局亲手闷住至少两人'],
} as const;
export type Achievement = keyof typeof ACHIEVEMENTS;

export interface PersonalRecord extends ReplayEntry {
  rank: RoundSettlement['rankings'][number]['finishRank'];
  score: number;
  trapped: boolean | null;
  forfeited: boolean;
  failedBurns: number;
  auto: boolean | null;
  dues: { reason: TributeRequirement['reason']; delta: number }[];
  opened: boolean | null;
  burns: number;
  successes: number;
  traps: number;
  net: number;
  badges: Achievement[];
}

// Custom rooms with the same deck label can still play by different rules.
function ruleLabel(game: ReplayGame) {
  const r = game.rules;
  if (!r) return game.summary.rules;
  const base = getPresetById(r.id);
  const toggles: [string, boolean, boolean][] = [
    ['憋三', r.bieSan.enabled, base.bieSan.enabled],
    ['贴2', r.wildcard.twoAsWildcard, base.wildcard.twoAsWildcard],
    ['双大压单大', r.wildcard.doubleBeatsSingleBigJoker, base.wildcard.doubleBeatsSingleBigJoker],
    ['闷牌', r.menPai.enabled, base.menPai.enabled],
    ['五人定名次', r.endgame.playToFive, base.endgame.playToFive],
    ['烧牌', r.shaoPai.enabled, base.shaoPai.enabled],
    ['进贡', r.tribute.enabled, base.tribute.enabled],
    ['烧牌优先', r.shaoPai.burnFirst, base.shaoPai.burnFirst],
    ['联邦优先', r.shaoPai.canBurnTeammate, base.shaoPai.canBurnTeammate],
    ['首手解烧', r.shaoPai.firstHandJieShao, base.shaoPai.firstHandJieShao],
    ['反烧', r.shaoPai.allowCounterBurn, base.shaoPai.allowCounterBurn],
    ['让牌', r.endgame.allowYield, base.endgame.allowYield],
  ];
  const changes = toggles.flatMap(([label,on,standard]) => on === standard ? [] : [(on ? '开' : '关') + label]);
  return [game.summary.rules, ...changes].join(' · ');
}

export function personalRecord(game: ReplayGame, viewer: SeatIndex): PersonalRecord | null {
  const round = game.settlement;
  const me = round?.rankings.find(p => p.seat === viewer);
  if (!round || !me || game.partial) return null;
  const events = game.steps.flatMap(step => step.events);
  const starts = events.filter(e => e.type === 'BURN_STARTED' && e.burner === viewer);
  const traps = events.filter(e => e.type === 'MEN_EXECUTED' && e.bySeat === viewer).length;
  const badges: Achievement[] = [];
  if (game.antiTribute?.includes(viewer) &&
      game.players[viewer].hand.filter(c => c.rank === 'BJ' || c.rank === 'SJ').length >= 4) badges.push('resist');
  if (round.winningTeam === me.team && round.rankings.some(p => p.finishRank === 1 && p.team !== me.team)) badges.push('comeback');
  const finalBurn = starts.at(-1);
  if (me.finishRank === 1 && me.shaoCount && finalBurn?.type === 'BURN_STARTED' && finalBurn.counter) badges.push('counter');
  if (round.rankings.filter(p => p.team === me.team && p.openedPoint).length === 3) badges.push('opened');
  if (traps >= 2) badges.push('double');
  const turns = game.steps.filter(step => step.seat === viewer);
  const auto = turns.some(step => step.auto) ? true
    : turns.length && turns.every(step => step.auto === false) ? false : null;
  // A teammate's payment cancels out for the team but still counts for the player.
  const dues = round.nextTributes.flatMap(t =>
    t.toSeat === viewer || t.fromSeat === viewer
      ? [{ reason: t.reason, delta: t.toSeat === viewer ? t.count : -t.count }] : []);
  return { ...game.summary, rules: ruleLabel(game), winner: round.winningTeam, viewer, rank: me.finishRank,
    score: me.scoreDelta, dues, auto,
    trapped: game.rules?.menPai.enabled === false ? null : me.wasMened,
    forfeited: events.some(e => e.type === 'POINT_FORFEITED' && e.seat === viewer),
    failedBurns: events.filter(e => e.type === 'BURN_FAILED' && e.burner === viewer).length,
    opened: game.rules?.kaiDian.enabled === false ? null : me.openedPoint,
    burns: starts.length, successes: me.shaoCount, traps, net: teamNet(round, viewer), badges };
}
