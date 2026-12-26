import { applyAction, chooseBotAction, type GameState } from '@gouji/engine';
import { teamNet, type GameAction, type ReplayStep, type ReplayView } from '@gouji/shared';

export interface Branch {
  state: GameState;
  moves: ReplayStep[];
}

export function advance(game: ReplayView, branch: Branch, input?: GameAction): Branch {
  const { state, moves } = branch;
  const { actor, kind } = state.turnSubState;
  if (input && actor !== game.viewer) throw Error('请等待其他牌友出牌');
  const action = input ?? chooseBotAction(state, actor, game.summary.level);
  if (action.type === 'RETURN_TRIBUTE' || action.type === 'SUBMIT_TRIBUTE') throw Error('练习只支持打牌阶段');
  const result = applyAction(state, actor, action);
  const cards = action.type === 'PLAY_CARDS' ? state.seats[actor].hand.filter(c => action.cardIds.includes(c.id)) : [];
  return { state: result.state, moves: [...moves, {
    seat: actor, lead: kind === 'LEAD', kind: action.type, cards, events: result.events,
  }] };
}

export function divergence(original: ReplayStep[], practice: ReplayStep[]) {
  const key = (s: ReplayStep) => [
    s.seat,
    s.kind,
    s.events.some(e => e.type === 'BURN_STARTED') ? 'burn' : '',
    ...s.cards.map(c => c.rank).sort(),
  ].join('/');
  const i = practice.findIndex((s,n) => !original[n] || key(s) !== key(original[n]));
  if (i < 0) return null;
  // Align tricks, not step numbers: a pass or a burn can change the number of responses.
  const leads = [original, practice].map(steps => steps.flatMap((s,n) => n > i && s.lead ? [n] : []));
  let n = 0;
  while (leads[0][n] != null && original[leads[0][n]].seat === practice[leads[1][n]]?.seat) n++;
  return { index: i, leads: leads.map(list => list[n] ?? -1) };
}

export type PracticeRecord = {
  id: string; matchId: string; step: number; won: boolean; net: number; at: number;
};
function key(player: string) { return 'gouji_practice_' + player; }
export function practices(player: string): PracticeRecord[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(player)) ?? '[]');
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}
export function rememberPractice(player: string, game: ReplayView, step: number, state: GameState) {
  if (!state.settlement) return;
  const at = Date.now();
  const row: PracticeRecord = { id: game.summary.matchId + '-' + at, matchId: game.summary.matchId,
    step: step + 1, won: state.settlement.winningTeam === game.viewer % 2,
    net: teamNet(state.settlement, game.viewer), at };
  try { localStorage.setItem(key(player), JSON.stringify([row, ...practices(player)].slice(0, 50))); }
  catch { return '浏览器无法保存本次练习记录'; }
}
