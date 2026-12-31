import { createMatchState, isPublicForcedPass, projectStateForSeat, type CreateMatchParams } from '@gouji/engine';
import {
  ALL_RANKS_ASC,
  AVATAR_COUNT,
  type Card,
  type TrickPlayView,
  BOT_LEVELS,
  BOT_PROFILES,
  GameActionSchema,
  RULE_PRESETS,
  SERIES_MODES,
  botLineup,
  mergeRuleConfig,
  newSeries,
  type GameAction,
  type PlayerTableView,
  type PublicGameEvent,
  type SeatIndex,
  type SeriesScore,
  type TeamIndex,
} from '@gouji/shared';
import { actor, advance, delay, type Match, type Settings } from './match.js';

export type Command =
  | { op: 'host' | 'close' | 'rejoin' }
  | { op: 'join'; address: string; code: string; avatar: number }
  | { op: 'send' | 'reject'; id: number; data: unknown };

type Snapshot = {
  view: PlayerTableView;
  avatars: number[];
  series: SeriesScore;
  actor: SeatIndex | null;
  events: PublicGameEvent[];
  seq: number;
  sound: string;
  // Connected guests with the ready control, in the viewer's coordinates.
  guests?: { seat: SeatIndex; ready: boolean }[];
};

export function endpoint(text: string) {
  const parts = text.trim().toLowerCase().split(':');
  const [host, port = '37655'] = parts;
  if (parts.length > 2 || !/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) return;
  if (!host || host.length > 253 || host.split('.').some((s) => !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s)))
    return;
  if (/^[0-9.]+$/.test(host) && (host.split('.').length !== 4 || host.split('.').some((s) => +s > 255))) return;
  return host + ':' + Number(port);
}

// Native layout, animation and follow hints all use seat zero for the viewer.
// Rotate only the masked projection, including team totals and event anchors.
function snapshot(match: Match, me: SeatIndex, events: PublicGameEvent[], sound: string): Snapshot {
  const relative = (s: number) => ((s + 6 - me) % 6) as SeatIndex;
  const nullable = (s: SeatIndex | null) => (s === null ? null : relative(s));
  const team = (n: TeamIndex) => (n ^ me % 2) as TeamIndex;
  const rotate = <T>(list: T[]) => list.slice(me).concat(list.slice(0, me));
  const pair = <T extends { fromSeat: SeatIndex; toSeat: SeatIndex }>(p: T) => ({
    ...p,
    fromSeat: relative(p.fromSeat),
    toSeat: relative(p.toSeat),
  });
  const seated = <T extends { seat: SeatIndex }>(p: T) => ({ ...p, seat: relative(p.seat) });
  const played = (p:TrickPlayView) => ({ ...seated(p), ...(p.replies && {replies:p.replies.map(seated)}) });
  const player = <T extends { seat: SeatIndex; team: TeamIndex }>(p: T) => ({ ...seated(p), team: team(p.team) });
  const v = projectStateForSeat(match.state, me);
  const turn = actor(match.state);
  if (turn !== me || isPublicForcedPass(match.state)) v.allowedActions = [];
  const t = v.currentTrick,
    sub = v.turnSubState,
    end = v.settlement;
  v.viewerSeat = 0;
  v.seats = rotate(v.seats).map(player);
  v.turnSubState = { ...sub, actor: nullable(sub.actor), attacker: nullable(sub.attacker) };
  if (v.previousTrick) v.previousTrick = v.previousTrick.map(played);
  if (v.moment) v.moment = seated(v.moment);
  v.currentTrick = {
    leader: nullable(t.leader),
    lastPlay: t.lastPlay && played(t.lastPlay),
    uncontestedBurn: t.uncontestedBurn && played(t.uncontestedBurn),
    history: t.history.map(played),
    ...(t.repliesByPlay && {repliesByPlay:t.repliesByPlay.map(row=>row.map(seated))}),
  };
  if (v.antiTribute) v.antiTribute = v.antiTribute.map(relative);
  v.pendingTributes = v.pendingTributes.map(pair);
  v.tributeRecords = v.tributeRecords.map(pair);
  v.buyThreeRecords = v.buyThreeRecords.map((p) => ({
    ...p,
    buyer: relative(p.buyer),
    seller: nullable(p.seller),
  }));
  if (end)
    v.settlement = {
      ...end,
      winningTeam: team(end.winningTeam),
      rankings: end.rankings.map(player),
      nextTributes: end.nextTributes.map(pair),
    };
  const s = match.series;
  const series: SeriesScore =
    me % 2 === 0
      ? s
      : {
          ...s,
          wins: [s.wins[1], s.wins[0]],
          points: [s.points[1], s.points[0]],
          netA: -s.netA,
          lastWinner: s.lastWinner === null ? null : team(s.lastWinner),
          result: typeof s.result === 'number' ? team(s.result) : s.result,
        };
  if (v.settlement) sound = (series.result ?? v.settlement.winningTeam) === 0 ? 'win' : 'stack';
  const local = events.map((e) => {
    if ('seat' in e) return seated(e);
    switch (e.type) {
      case 'TRIBUTE_EXCHANGED':
        return pair(e);
      case 'GOUJI_TRIGGERED':
        return { ...e, attacker: relative(e.attacker), defender: relative(e.defender) };
      case 'BURN_STARTED':
      case 'BURN_SUCCEEDED':
        return { ...e, burner: relative(e.burner), target: relative(e.target) };
      case 'BURN_FAILED':
        return { ...e, burner: relative(e.burner) };
      case 'BURN_BROKEN':
        return { ...e, burner: relative(e.burner), bySeat: relative(e.bySeat) };
      case 'MEN_EXECUTED':
        return { ...e, victim: relative(e.victim), bySeat: relative(e.bySeat) };
      case 'ANTI_TRIBUTE_TRIGGERED':
        return { ...e, seats: e.seats.map(relative) };
      case 'BUY_THREE_SUMMARY':
        return { ...e, records: v.buyThreeRecords };
      case 'ROUND_ENDED':
        return { ...e, winningTeam: team(e.winningTeam) };
      default:
        return e;
    }
  });
  return {
    view: v,
    actor: nullable(turn),
    avatars: rotate(match.avatars),
    seq: match.seq,
    sound,
    events: local,
    series,
  };
}

const avatar = (n: number) => Number.isInteger(n) && n >= 0 && n < AVATAR_COUNT;
const seat = (n: number) => Number.isInteger(n) && n >= 0 && n < 6;
export class Lan {
  phase: 'menu' | 'join' | 'connecting' | 'waiting' | 'playing' | 'offline' | 'returning' = 'menu';
  address = '';
  code = '';
  field: 'address' | 'code' = 'address';
  letters = false;
  addresses: string[] = [];
  addressIndex = 0;
  message = '';
  host = false;
  mine = 0;
  avatars: (number | null)[] = Array(6).fill(null);
  board?: Snapshot;
  out: Command[] = [];
  private ids = [0, -1, -1, -1, -1, -1];
  private tickets = new Map<string, SeatIndex>();
  private prepared = new Set<SeatIndex>();
  private canReturn = false;
  private match?: Match;
  private roundId = 0;
  private pending = false;

  settings: Settings;
  constructor(private readonly local: Settings) {
    this.settings = { ...local };
  }

  get count() {
    return this.avatars.filter((a) => a !== null).length;
  }
  get auto() {
    return !!this.board?.view.seats[0].trustee;
  }
  get interrupted() {
    return this.phase==='offline' || this.phase==='returning';
  }
  private guests() {
    return [...this.tickets.values()].filter(i=>this.ids[i]!>0).sort((a,b)=>a-b);
  }

  button(key: string) {
    this.message = '';
    if (key === 'rejoin' && this.phase === 'offline') {
      this.phase = 'returning';
      this.out.push({ op: 'rejoin' });
    } else if (key === 'lanHost' && this.phase === 'menu') {
      this.host = true;
      this.phase = 'connecting';
      this.out.push({ op: 'host' });
    } else if (key === 'lanJoin' && this.phase === 'menu') {
      this.phase = 'join';
      this.field = 'address';
    } else if (this.phase === 'join') {
      if (key === 'connect') {
        const address = endpoint(this.address);
        if (!address) this.message = '请输入有效的 IP 或域名，可在冒号后加端口';
        else if (!/^\d{6}$/.test(this.code)) this.message = '请输入六位房码';
        else {
          this.phase = 'connecting';
          this.out.push({ op: 'join', address, code: this.code, avatar: this.settings.avatar });
        }
      } else if (key === 'address' || key === 'code') {
        this.field = key;
        this.letters = false;
      } else if (key === 'letters') this.letters = !this.letters;
      else if (key === 'delete') this[this.field] = this[this.field].slice(0, -1);
      else if (key === 'erase') this[this.field] = '';
      else if (this.field === 'address' && /^[a-z0-9.:-]$/.test(key) && this.address.length < 259)
        this.address += key;
      else if (this.field === 'code' && /^[0-9]$/.test(key) && this.code.length < 6) this.code += key;
    } else if (this.phase === 'waiting' && !this.host && key.startsWith('sit-')) {
      const target = Number(key.slice(4));
      if (seat(target) && this.avatars[target] === null)
        this.out.push({ op: 'send', id: 0, data: { sit: target } });
    } else if (key === 'switchIP' && this.addresses.length)
      this.addressIndex = (this.addressIndex + 1) % this.addresses.length;
    else if (key === 'dealLan' && this.host && (this.phase === 'waiting' || this.match?.state.settlement))
      this.start();
    else if (key === 'readyLan' && !this.host && this.board?.view.settlement) {
      const me = this.board.guests?.find(g=>g.seat===0);
      if (me) this.out.push({op:'send',id:0,data:{match:this.board.view.matchId,ready:!me.ready}});
    } else if (key === 'auto' && this.board && !this.board.view.settlement) {
      if (this.match) {
        this.match.state.seats[0].trustee = !this.auto;
        this.sync();
      } else this.out.push({ op: 'send', id: 0, data: { auto: !this.auto, match: this.board.view.matchId } });
    }
  }

  private start() {
    if (this.count < 2) {
      this.message = '等待至少一位牌友加入';
      return;
    }
    if (this.match && this.guests().some(i=>!this.prepared.has(i))) return;
    this.prepared.clear();
    const prev = this.match?.series.result === null ? this.match : undefined;
    const settings = this.settings;
    // Tributes and the players' voices belong to the same people throughout
    // the room. A temporarily absent player also keeps their original portrait.
    const table = this.match;
    const lineup = table ? [] : botLineup(this.avatars.map(avatar=>({avatar,nickname:null})),Math.random);
    const players = table
      ? table.state.seats.map((p,i)=>({nickname:p.nickname,avatar:table.avatars[i]!}))
      : this.avatars.map((a, i) =>
          a === null ? BOT_PROFILES[lineup.shift()!]! : { nickname: i ? '牌友' + (i + 1) : '房主', avatar: a },
        );
    const seats = players.map(({ nickname }, i) => ({
      seat: i,
      playerId: 'lan' + i,
      nickname,
      isBot: this.ids[i] < 0,
      connected: this.ids[i] >= 0 || table?.state.seats[i]?.connected !== false,
    })) as CreateMatchParams['seats'];
    const { state } = createMatchState({
      matchId: 'lan-' + ++this.roundId,
      seed: Math.floor(Math.random() * 1e9),
      seats,
      rules: mergeRuleConfig(RULE_PRESETS[settings.preset], { deckCount: settings.decks }),
      previousTributes: prev?.state.settlement?.nextTributes,
      roundNumber: (prev?.state.roundNumber ?? 0) + 1,
    });
    for (const p of state.seats) if (!p.connected) p.trustee = true;
    this.phase = 'playing';
    this.match = {
      state,
      series: prev?.series ?? newSeries(settings.series),
      settings,
      avatars: players.map((p) => p.avatar),
      seq: 0,
      log: [],
    };
    this.sync([], 'deal');
  }
  private sync(events: PublicGameEvent[] = [], sound = '') {
    const match = this.match;
    const guests = this.guests();
    const project = (me: SeatIndex) => {
      const b = snapshot(match!, me, events, sound);
      if (b.view.settlement && guests.length)
        b.guests = guests.map(i=>({seat:((i+6-me)%6) as SeatIndex,ready:this.prepared.has(i)}));
      return b;
    };
    if (match) this.board = project(0);
    this.ids.forEach((id, i) => {
      if (id <= 0) return;
      const data = match
        ? { board: project(i as SeatIndex) }
        : { mine: i, avatars: this.avatars, settings: this.settings, canReturn: guests.includes(i as SeatIndex) };
      this.out.push({ op: 'send', id, data });
    });
  }
  private move(sender: SeatIndex, action?: GameAction) {
    const events: PublicGameEvent[] = [];
    const sound = advance(this.match!, action, events, sender);
    this.sync(events, sound);
  }
  play(action: GameAction) {
    if (this.interrupted) return;
    if (this.host) this.move(0, action);
    else if (this.board && !this.pending) {
      this.pending = true;
      this.out.push({ op: 'send', id: 0, data: { match: this.board.view.matchId, seq: this.board.seq, action } });
    }
  }
  after(speed: number) {
    if (!this.match) return 0;
    const s = this.match.state,
      a = actor(s);
    if (a === null || (!s.seats[a].isBot && !s.seats[a].trustee && !isPublicForcedPass(s))) return 0;
    return delay(this.match, true, speed, 1, true);
  }
  tick() {
    if (this.after(1)) this.move(0);
  }

  // Host commands are bound to authenticated connections, never to a submitted seat.
  receive(raw: string) {
    const { kind, id, addresses, code, avatar: portrait, data, message, ticket, returning } = JSON.parse(raw);
    if (!this.host && (kind === 'left' || kind === 'error') &&
        (this.phase === 'returning' || (this.canReturn && this.phase === 'playing'))) {
      this.phase = 'offline';
      // Keep the last masked table under the reconnect dialog. Never send
      // input against that view or replay an unacknowledged move.
      this.pending = false;
      this.message = kind === 'error' ? '连接失败，请稍后再试' : '';
      return;
    }
    if (kind === 'error') return this.fail(message);
    if (kind === 'hosting') {
      this.phase = 'waiting';
      this.addresses = addresses;
      this.code = code;
      this.avatars[0] = this.settings.avatar;
      return;
    }
    if (!this.host) {
      if (kind === 'left') return this.fail('房主已离开或连接中断');
      if (kind !== 'packet') return;
      if (data.error) return this.fail(String(data.error).slice(0, 40));
      if (data.notice) {
        this.pending = false;
        this.message = String(data.notice).slice(0, 40);
        return;
      }
      if (data.board && (this.phase === 'waiting' || this.phase === 'playing' || this.phase === 'returning')) {
        const b: Snapshot = data.board;
        if (!validSnapshot(b)) return this.fail('收到异常牌局，已断开');
        this.pending = false;
        b.view.rules = mergeRuleConfig(RULE_PRESETS[this.settings.preset], { deckCount: this.settings.decks });
        this.phase = 'playing';
        this.board = b;
        this.message = '';
      } else if (
        !this.board &&
        seat(data.mine) &&
        data.mine > 0 &&
        Array.isArray(data.avatars) &&
        data.avatars.length === 6 &&
        data.avatars.every((a: number | null) => a === null || avatar(a)) &&
        data.settings &&
        Number.isInteger(data.settings.preset) &&
        RULE_PRESETS[data.settings.preset] &&
        [4, 6].includes(data.settings.decks) &&
        BOT_LEVELS.includes(data.settings.level) &&
        SERIES_MODES.includes(data.settings.series)
      ) {
        this.mine = data.mine;
        this.canReturn = data.canReturn === true;
        this.avatars = data.avatars;
        this.settings = { ...data.settings, avatar: this.local.avatar };
        this.message = '';
        this.phase = 'waiting';
      } else this.fail('牌桌版本不匹配');
      return;
    }
    if (kind === 'joined') {
      const modern = typeof ticket === 'string' && /^[0-9a-f]{32}$/.test(ticket);
      const reserved = modern ? this.tickets.get(ticket) : undefined;
      if (returning === true) {
        if (reserved === undefined || !this.match) {
          this.out.push({op:'reject',id,data:{error:'原牌桌已结束或座位已失效'}});
          return;
        }
        // The old connection can outlive a Wi-Fi interruption. Replace it
        // before broadcasting. Its delayed "left" must not remove this seat.
        const old = this.ids[reserved]!;
        if (old > 0) this.out.push({op:'reject',id:old,data:{error:'已从原座位回桌'}});
        this.ids[reserved] = id;
        this.avatars[reserved] = this.match.avatars[reserved]!;
        this.prepared.delete(reserved);
        const p = this.match.state.seats[reserved];
        p.connected = true;
        p.isBot = p.trustee = false;
        this.message = p.nickname+' 已回桌';
        this.sync();
        return;
      }
      const i = this.ids.indexOf(-1);
      if (this.match || i < 0 || !avatar(portrait) || reserved !== undefined) {
        this.out.push({ op: 'reject', id, data: { error: this.match ? '本桌已经开局' : '座位已满或版本不匹配' } });
        return;
      }
      this.ids[i] = id;
      if (modern) this.tickets.set(ticket,i as SeatIndex);
      this.avatars[i] = portrait;
      this.message = '';
      this.sync();
      return;
    }
    const i = this.ids.indexOf(id);
    if (i < 1) return;
    if (kind === 'left') {
      this.ids[i] = -1;
      this.prepared.delete(i as SeatIndex);
      this.avatars[i] = null;
      if (this.match) {
        this.match.state.seats[i].connected = false;
        this.match.state.seats[i].isBot = true;
        this.match.state.seats[i].trustee = true;
        this.message = '牌友' + (i + 1) + ' 已离开，AI 接管';
      } else for (const [token,seat] of this.tickets) if (seat===i) this.tickets.delete(token);
      this.sync();
    } else if (kind === 'packet' && !this.match && seat(data.sit)) {
      const target = data.sit;
      if (this.ids[target] !== -1) {
        this.out.push({ op: 'send', id, data: { notice: '座位已被其他牌友选走' } });
        return;
      }
      this.ids[target] = id;
      for (const [token,seat] of this.tickets) if (seat===i) this.tickets.set(token,target);
      this.avatars[target] = this.avatars[i];
      this.ids[i] = -1;
      this.avatars[i] = null;
      this.sync();
    } else if (kind === 'packet' && this.match) {
      try {
        const match = this.match;
        if (typeof data.ready === 'boolean') {
          if (data.match !== match.state.matchId || !match.state.settlement || !this.guests().includes(i as SeatIndex)) return;
          if (data.ready) this.prepared.add(i as SeatIndex);
          else this.prepared.delete(i as SeatIndex);
          this.message = '';
          this.sync();
          return;
        }
        if (data.match !== match.state.matchId || match.state.settlement) throw Error('本局已结束');
        if (typeof data.auto === 'boolean') {
          match.state.seats[i].trustee = data.auto;
          this.sync();
        } else {
          const action = GameActionSchema.safeParse(data.action);
          if (data.seq !== match.seq || !action.success || match.state.seats[i].trustee)
            throw Error('请检查当前轮次');
          this.move(i as SeatIndex, action.data);
        }
      } catch (e) {
        this.out.push({ op: 'send', id, data: { notice: e instanceof Error ? e.message : '出牌失败' } });
      }
    }
  }
  fail(message: string) {
    this.out.push({ op: 'close' });
    this.phase = !this.host && this.phase === 'connecting' ? 'join' : 'menu';
    this.settings = { ...this.local };
    this.pending = false;
    this.message = message;
    this.host = false;
    this.match = undefined;
    this.ids = [0,-1,-1,-1,-1,-1];
    this.tickets.clear();
    this.prepared.clear();
    this.canReturn = false;
    this.board = undefined;
    this.avatars.fill(null);
    this.code = '';
    this.mine = 0;
  }
}

function cards(list: Card[]) {
  return (
    Array.isArray(list) &&
    list.length <= 324 &&
    list.every(
      (c) =>
        c &&
        Number.isInteger(c.id) &&
        c.id >= 0 &&
        c.id < 324 &&
        ALL_RANKS_ASC.includes(c.rank) &&
        [null, 'H', 'S', 'C', 'D'].includes(c.suit),
    )
  );
}
function replies(row:NonNullable<TrickPlayView['replies']>) {
  return Array.isArray(row) && row.length<=7 &&
    row.every(r=>r && seat(r.seat) && (r.kind==='PASS'||r.kind==='YIELD_TO_TEAM'));
}
function trick(t: Pick<TrickPlayView, 'seat' | 'cards' | 'replies'>) {
  return t && seat(t.seat) && cards(t.cards) && t.cards.length > 0 &&
    (t.replies === undefined || replies(t.replies));
}
function validSnapshot(b: Snapshot) {
  const v = b.view;
  const end = v?.settlement,
    t = v?.currentTrick;
  const scores = (n: number[]) => Array.isArray(n) && n.length === 2 && n.every(Number.isSafeInteger);
  return (
    v &&
    v.viewerSeat === 0 &&
    (b.guests === undefined || (end && Array.isArray(b.guests) && b.guests.length<=5 &&
      b.guests.every(g=>g && seat(g.seat) && typeof g.ready==='boolean') &&
      new Set(b.guests.map(g=>g.seat)).size===b.guests.length)) &&
    !v.spectatorHands &&
    typeof v.matchId === 'string' &&
    /^lan-\d+$/.test(v.matchId) &&
    ['TRIBUTING', 'RETURNING_TRIB', 'PLAYING', 'ROUND_END'].includes(v.phase) &&
    (end === null ||
      (end &&
        [0, 1].includes(end.winningTeam) &&
        Array.isArray(end.rankings) &&
        end.rankings.length === 6 &&
        end.rankings.every((p) => seat(p.seat) && [0, 1].includes(p.team) && typeof p.nickname === 'string') &&
        end.rankings.filter((p) => p.team === 0).length === 3)) &&
    (b.actor === null || seat(b.actor)) &&
    Number.isSafeInteger(b.seq) &&
    Array.isArray(b.avatars) &&
    b.avatars.length === 6 &&
    b.avatars.every(avatar) &&
    Array.isArray(v.seats) &&
    v.seats.length === 6 &&
    v.seats.every(
      (p, i) =>
        p.seat === i &&
        typeof p.nickname === 'string' &&
        p.nickname.length <= 24 &&
        typeof p.playerId === 'string' &&
        cards(p.lastPlayedCards) &&
        (p.lastActionLabel === null || typeof p.lastActionLabel === 'string'),
    ) &&
    Array.isArray(b.events) &&
    b.events.every((e) => e && typeof e.type === 'string') &&
    cards(v.myHand) &&
    (v.antiTribute === undefined || (Array.isArray(v.antiTribute) && v.antiTribute.length<=6 && v.antiTribute.every(seat))) &&
    (v.tributeShortfall === undefined || (Number.isSafeInteger(v.tributeShortfall) && v.tributeShortfall>0)) &&
    Array.isArray(v.pendingTributes) &&
    v.pendingTributes.every((p) => seat(p.fromSeat) && seat(p.toSeat)) &&
    t &&
    (!t.lastPlay || trick(t.lastPlay)) &&
    (!t.uncontestedBurn || trick(t.uncontestedBurn)) &&
    Array.isArray(v.allowedActions) &&
    (v.previousTrick === undefined || (Array.isArray(v.previousTrick) &&
      v.previousTrick.length <= 324 && v.previousTrick.every(trick))) &&
    (v.moment === undefined || (end && v.moment && trick(v.moment) &&
      ['护三','闷牌','烧成','反烧','头科'].includes(v.moment.kind))) &&
    Array.isArray(t.history) && t.history.length<=324 &&
    t.history.every(trick) &&
    (t.repliesByPlay===undefined || (Array.isArray(t.repliesByPlay) &&
      t.repliesByPlay.length===t.history.length && t.repliesByPlay.every(replies))) &&
    b.series &&
    scores(b.series.wins) &&
    scores(b.series.points) &&
    SERIES_MODES.includes(b.series.mode) &&
    !!v.turnSubState &&
    !!v.rules
  );
}
