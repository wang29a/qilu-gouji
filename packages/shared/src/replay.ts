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
  forcedPass?: true;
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
  tributeShortfall?: number;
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
  sweep: ['三户头二三', '我方联邦包揽头科、二科、三科完胜'],
  blaze: ['烈火夺魁', '本局亲手烧成并拿下头科'],
  rescue: ['临危解烧', '亲手解掉敌方烧牌并助我方获胜'],
  windwin: ['乘风接势', '本局触发接风并最终赢下牌局'],
  purethree: ['憋三定鼎', '憋三局不靠免憋，最后一手纯 3 夺得头科'],
  harvest: ['满载纳贡', '单局个人净收贡牌达 3 张及以上'],
  masterwin: ['力克大师', '大师 AI 局全程手动夺得头科并获胜'],
} as const;
export type Achievement = keyof typeof ACHIEVEMENTS;

export const ACHIEVEMENT_GROUPS: ReadonlyArray<{
  id: 'blade' | 'alliance' | 'feat' | 'master';
  label: string;
  keys: readonly Achievement[];
}> = [
  { id: 'blade', label: '锋芒 · 烧闷', keys: ['counter', 'blaze', 'double'] },
  { id: 'alliance', label: '联邦 · 协同', keys: ['sweep', 'opened', 'rescue', 'windwin'] },
  { id: 'feat', label: '奇局 · 绝境', keys: ['resist', 'comeback', 'purethree'] },
  { id: 'master', label: '宗师 · 完胜', keys: ['harvest', 'masterwin'] },
];

export const COURT_PORTRAIT_KEYS = [
  'J:S', 'J:H', 'J:C', 'J:D',
  'Q:S', 'Q:H', 'Q:C', 'Q:D',
  'K:S', 'K:H', 'K:C', 'K:D',
] as const;

export function courtBitForCard(rank: Card['rank'], suit: Card['suit']): number {
  if (!suit) return 0;
  const idx = (COURT_PORTRAIT_KEYS as readonly string[]).indexOf(`${rank}:${suit}`);
  return idx >= 0 ? 1 << idx : 0;
}

export const PERSONAL_RECORD_VERSION = 3;

export interface PersonalRecord extends ReplayEntry {
  v?: number;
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
  courtMask?: number;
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

// Live single-player games accumulate just these facts. Web records derive
// them from full replays. Both award the same seals at settlement.
export interface RoundFacts {
  fourJokers: boolean;
  counter: boolean;
  traps: number;
  rescue: boolean;
  wind: boolean;
  pureThree: boolean;
  manualMaster: boolean;
}

export function roundBadges(round: RoundSettlement, viewer: SeatIndex, facts: RoundFacts): Achievement[] {
  const me = round.rankings.find(p => p.seat === viewer)!;
  const myTeamWon = round.winningTeam === me.team;
  const team = round.rankings.filter(p => p.team === me.team);
  const net = round.nextTributes.reduce((sum, t) =>
    sum + (t.toSeat === viewer ? t.count : t.fromSeat === viewer ? -t.count : 0), 0);
  const badges: Achievement[] = [];
  if (facts.fourJokers) badges.push('resist');
  if (myTeamWon && round.rankings.some(p => p.finishRank === 1 && p.team !== me.team)) badges.push('comeback');
  if (me.finishRank === 1 && me.shaoCount && facts.counter) badges.push('counter');
  if (team.filter(p => p.openedPoint).length === 3) badges.push('opened');
  if (facts.traps >= 2) badges.push('double');
  if (team.length === 3 && team.every(p => p.finishRank <= 3)) badges.push('sweep');
  if (me.finishRank === 1 && me.shaoCount > 0) badges.push('blaze');
  if (myTeamWon && facts.rescue) badges.push('rescue');
  if (myTeamWon && facts.wind) badges.push('windwin');
  if (me.finishRank === 1 && facts.pureThree) badges.push('purethree');
  if (net >= 3) badges.push('harvest');
  if (facts.manualMaster && me.finishRank === 1 && myTeamWon) badges.push('masterwin');
  return badges;
}

export function personalRecord(game: ReplayGame, viewer: SeatIndex): PersonalRecord | null {
  const round = game.settlement;
  const me = round?.rankings.find(p => p.seat === viewer);
  if (!round || !me || game.partial) return null;
  const events = game.steps.flatMap(step => step.events);
  const starts = events.filter(e => e.type === 'BURN_STARTED' && e.burner === viewer);
  const traps = events.filter(e => e.type === 'MEN_EXECUTED' && e.bySeat === viewer).length;
  const turns = game.steps.filter(step => step.seat === viewer);
  const auto = turns.some(step => step.auto) ? true
    : turns.length && turns.every(step => step.auto === false) ? false : null;
  // A teammate's payment cancels out for the team but still counts for the player.
  const dues = round.nextTributes.flatMap(t =>
    t.toSeat === viewer || t.fromSeat === viewer
      ? [{ reason: t.reason, delta: t.toSeat === viewer ? t.count : -t.count }] : []);
  const myPlays = turns.filter(step => step.cards.length > 0);
  const lastMyPlay = myPlays.at(-1);

  const finalBurn = starts.at(-1);
  const badges = roundBadges(round, viewer, {
    fourJokers: !!game.antiTribute?.includes(viewer) &&
      game.players[viewer].hand.filter(c => c.rank === 'BJ' || c.rank === 'SJ').length >= 4,
    counter: finalBurn?.type === 'BURN_STARTED' && !!finalBurn.counter,
    traps,
    rescue: events.some(e => e.type === 'BURN_BROKEN' && e.bySeat === viewer),
    wind: events.some(e => e.type === 'JIE_FENG' && e.seat === viewer),
    pureThree: game.rules?.bieSan.enabled !== false && !game.players[viewer]?.exemptBieSan &&
      !!lastMyPlay && lastMyPlay.cards.every(c => c.rank === '3'),
    manualMaster: game.summary.level === 'master' && auto === false,
  });

  let courtMask = 0;
  if (round.winningTeam === me.team) {
    for (const step of myPlays) {
      for (const c of step.cards) {
        courtMask |= courtBitForCard(c.rank, c.suit);
      }
    }
  }

  return { ...game.summary, v: PERSONAL_RECORD_VERSION, rules: ruleLabel(game), winner: round.winningTeam, viewer, rank: me.finishRank,
    score: me.scoreDelta, dues, auto,
    trapped: game.rules?.menPai.enabled === false ? null : me.wasMened,
    forfeited: events.some(e => e.type === 'POINT_FORFEITED' && e.seat === viewer),
    failedBurns: events.filter(e => e.type === 'BURN_FAILED' && e.burner === viewer).length,
    opened: game.rules?.kaiDian.enabled === false ? null : me.openedPoint,
    burns: starts.length, successes: me.shaoCount, traps, net: teamNet(round, viewer), badges, courtMask };
}
