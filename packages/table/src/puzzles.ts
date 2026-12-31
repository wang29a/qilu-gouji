import { applyAction, chooseBotAction, createMatchState, isPublicForcedPass, type GameState, type SeatInput } from '@gouji/engine';
import { BOT_PROFILES, PRESET_SHANDONG_BIESAN, type GameAction, type ReplayStep, type ReplayView } from '@gouji/shared';

export interface Branch {
  state: GameState;
  moves: ReplayStep[];
}

type DrillTable = Pick<ReplayView, 'viewer'> & { summary: Pick<ReplayView['summary'], 'level'> };

export function advance(game: DrillTable, branch: Branch, input?: GameAction): Branch {
  const { state, moves } = branch;
  const { actor } = state.turnSubState;
  if (input && actor !== game.viewer) throw Error('请等待其他牌友出牌');
  // A live room and the native host both pass before consulting the AI.
  // Otherwise it can choose to yield here and change who leads next.
  const forcedPass = isPublicForcedPass(state);
  if (forcedPass && input && input.type !== 'PASS') throw Error('此手自动过牌');
  const action = input ?? (forcedPass ? {type:'PASS' as const} : chooseBotAction(state, actor, game.summary.level));
  const next = recordStep(state, action, forcedPass);
  return {state: next.state, moves: [...moves, next.step]};
}

export function recordStep(state:GameState, action:GameAction, forcedPass=isPublicForcedPass(state)): {state:GameState; step:ReplayStep} {
  const { actor, kind } = state.turnSubState;
  if (forcedPass && action.type !== 'PASS') throw Error('此手自动过牌');
  if (action.type === 'RETURN_TRIBUTE' || action.type === 'SUBMIT_TRIBUTE') throw Error('练习只支持打牌阶段');
  const result = applyAction(state, actor, action);
  const cards = action.type === 'PLAY_CARDS' ? state.seats[actor].hand.filter(c => action.cardIds.includes(c.id)) : [];
  return { state: result.state, step: {
    seat: actor, lead: kind === 'LEAD', kind: action.type, cards, events: result.events,
    ...(forcedPass && {forcedPass: true as const}),
  } };
}

export const themes = {
  point: ['抢开点', '抢下牌权，再发 4 开点', '先找达标的纯牌。挂王或贴 2 即使抢到牌权也不能开点。'],
  wind: ['接风', '一张不出，接联邦的风', '联邦走完后，若全桌都过，下一位在场的联邦直接领牌。'],
  cut: ['截风', '截住对方的风，拿到领牌权', '对手出了最后一张 3。试试用单 2 收牌，也可以考虑王。'],
  assist: ['送队友走科', '让联邦接牌，下一轮出 3 走科', '看队友还有多少牌，先扣掉最后的 3，再选合适张数的小牌。'],
  safe: ['避闷走科', '保住牌权，下一手出 3 走科', '本桌单大王挂牌封顶，把 3 以外的牌一次带走，避免只剩 3 被闷。'],
  burn: ['烧牌夺势', '烧牌后挂王领牌，直至烧成', '烧牌后除最后一手纯 3 外，每手领牌都须挂王，切勿断王烧漏。'],
} as const;
export type Goal = keyof typeof themes;
type Example = readonly [Goal, number, number];

// Original, public exercises. Only the synthetic deal and the decision offset
// are pinned. No saved room, account, private replay or benchmark input.
export const puzzles: readonly Example[] = [
  ['point',920021,154], ['wind',920002,164], ['assist',920060,161], ['safe',920006,191],
  ['cut',921055,198], ['point',920028,150], ['assist',920063,144], ['safe',920017,177],
  ['point',920033,115], ['wind',920004,157], ['safe',920023,197], ['assist',920100,125],
  ['cut',921075,213], ['assist',920179,175], ['point',920036,159], ['safe',920026,200],
  ['wind',920015,174], ['safe',920064,177], ['assist',920212,138], ['point',920042,85],
  ['cut',921085,156], ['point',920044,114], ['safe',920072,168], ['assist',920222,181],
  ['wind',920024,184], ['assist',920253,142], ['point',920048,81], ['safe',920089,185],
  ['burn',930006,69], ['burn',930012,158], ['burn',930030,147], ['burn',930037,107],
  ['burn',930040,152], ['burn',930042,150], ['burn',930053,107],
];

export function solvedPuzzles(raw: unknown): number[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(i => Number.isInteger(i) && i >= 0 && i < puzzles.length))] : [];
}

export function nextUnsolved(from: number, completed: readonly number[] | ReadonlySet<number>) {
  const done = new Set(completed);
  for (let offset = 1; offset < puzzles.length; offset++) {
    const index = (from + offset) % puzzles.length;
    if (!done.has(index)) return index;
  }
  return undefined;
}

export function dayNumber(now = Date.now()) {
  return Math.floor((now + 8 * 3600000) / 86400000);
}

const dailyCache = new Map<number, { goal: Goal; game: ReplayView; opening: Branch['state'] }>();

function buildPuzzleTemplate(idx: number) {
  let template = dailyCache.get(idx);
  if (!template) {
    const [goal, seed, count] = puzzles[idx]!;
    const players = BOT_PROFILES.map(({nickname,avatar}) => ({nickname, avatar, hand: []}));
    const rules = PRESET_SHANDONG_BIESAN;
    const matchId = 'daily-' + idx;
    const seats = players.map((p,i) => ({ seat:i, nickname:p.nickname, playerId:String(i), isBot:true })) as
      [SeatInput,SeatInput,SeatInput,SeatInput,SeatInput,SeatInput];
    const {state} = createMatchState({matchId, seats, rules, seed});
    // The exercise offset and solution both depend on the original bot policy.
    state.neutralBots = true;
    const game: ReplayView = {
      summary: { matchId, room: '每日残局', level:'regular', count, round:1, createdAt:0, rules:rules.name },
      rules, viewer:0, settlement:null, players, steps:[], buyThree:[], tributes:[],
    };
    let branch: Branch = {state, moves:[]};
    for (let i = 0; i < count; i++) {
      if (branch.state.phase !== 'PLAYING') throw new Error('每日残局推演提前结束');
      branch = advance(game, branch);
    }
    game.steps = branch.moves;
    game.viewer = branch.state.turnSubState.actor;
    branch.state.seats[game.viewer].isBot = false;
    template = { goal, game, opening: branch.state };
    dailyCache.set(idx, template);
  }
  return template;
}

export function makePuzzle(index: number) {
  const idx = ((index % puzzles.length) + puzzles.length) % puzzles.length;
  const template = buildPuzzleTemplate(idx);
  const game = structuredClone(template.game);
  const opening = structuredClone(template.opening);
  const matchId = 'puzzle-' + idx;
  game.summary.matchId = matchId;
  game.summary.room = `残局专修 #${idx + 1}`;
  opening.matchId = matchId;
  return { goal: template.goal, day: idx, index: idx, game, opening };
}

export function makeDaily(day: number) {
  const idx = ((day % puzzles.length) + puzzles.length) % puzzles.length;
  const template = buildPuzzleTemplate(idx);
  const game = structuredClone(template.game);
  const opening = structuredClone(template.opening);
  const matchId = 'daily-' + day;
  game.summary.matchId = matchId;
  opening.matchId = matchId;
  return { goal: template.goal, day, index: idx, game, opening };
}
export type Daily = ReturnType<typeof makeDaily>;

// Stop at the objective. Never match an answer against a list of card IDs.
export function outcome({goal,game}: { goal: Goal; game: Pick<ReplayView, 'viewer'> }, {state,moves}: Branch): boolean | undefined {
  if (!moves.length) return;
  const me = game.viewer;
  const next = state.turnSubState;
  const ended = !!state.settlement;
  if (goal === 'burn') {
    const startedBurn = moves[0]!.events.some(e => e.type === 'BURN_STARTED' && e.burner === me);
    if (!startedBurn) return false;
    if (moves.some(m => m.events.some(e =>
      (e.type === 'BURN_FAILED' || e.type === 'BURN_BROKEN') && e.burner === me))) return false;
    if (moves.some(m => m.events.some(e => e.type === 'BURN_SUCCEEDED' && e.burner === me))) return true;
    if (ended) return false;
    return;
  }
  if (goal === 'point') {
    if (state.seats[me].openedPoint) return true;
    if (ended || (next.kind === 'LEAD' && !(next.actor === me && next.mustPlayFour))) return false;
    return;
  }
  if (goal === 'wind' || goal === 'cut') {
    if (goal === 'wind' && moves.some(m => m.seat === me && m.cards.length)) return false;
    if (ended) return false;
    if (next.kind === 'LEAD') return next.actor === me && (goal === 'cut' ||
      moves.some(m => m.events.some(e => e.type === 'JIE_FENG' && e.seat === me)));
    return;
  }
  const follow = moves.slice(1).find(m => m.lead);
  if (follow) {
    const finished = follow.events.some(e => e.type === 'PLAYER_FINISHED_RANK' && e.seat === follow.seat);
    return finished && follow.cards.some(c => c.rank === '3') &&
      (goal === 'safe' ? follow.seat === me : follow.seat !== me && follow.seat % 2 === me % 2 &&
        moves[0]!.cards.length > 0 && moves.some(m => !m.lead && m.seat === follow.seat && m.cards.length));
  }
  if (ended) return false;
  if (next.kind === 'LEAD' && (goal === 'safe' ? next.actor !== me :
      next.actor === me || next.actor%2 !== me%2)) return false;
  return;
}
