import { saveTrial, type SavedTrial, type TrialReference } from '@gouji/table/savedTrial';
import type { Branch } from '@gouji/table/puzzles';
import { teamNet, type ReplayView } from '@gouji/shared';
export { advance, type Branch } from '@gouji/table/puzzles';

import { divergence, actionLabel } from '@gouji/table/rematch';
export { divergence };

export type PracticeRecord = {
  id: string; matchId: string; step: number; won: boolean; net: number; at: number; saved?:SavedTrial; label?:string;
};
function key(player: string) { return 'gouji_practice_' + player; }
export function practices(player: string): PracticeRecord[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(player)) ?? '[]');
    return Array.isArray(rows) ? rows.slice(0,50).filter(r=>typeof r?.id==='string' &&
      typeof r.matchId==='string' && Number.isInteger(r.step) && r.step>0 && typeof r.won==='boolean' &&
      Number.isFinite(r.net) && Number.isFinite(r.at)) : [];
  } catch { return []; }
}
export function rememberPractice(player: string, game: ReplayView, step: number, branch: Branch, reference?:TrialReference) {
  const {state}=branch;
  if (!state.settlement) return;
  const before=(reference?.game ?? game).steps.slice(step);
  const diff=divergence(before,branch.moves);
  const label=diff ? actionLabel(before[diff.index])+' → '+actionLabel(branch.moves[diff.index]) : '走法一致';
  const at = Date.now();
  const row: PracticeRecord = { id: game.summary.matchId + '-' + at, matchId: game.summary.matchId,
    step: step + 1, label, saved:saveTrial(game,step,branch,reference), won: state.settlement.winningTeam === game.viewer % 2,
    net: teamNet(state.settlement, game.viewer), at };
  try { localStorage.setItem(key(player), JSON.stringify([row, ...practices(player)].slice(0, 50))); }
  catch { return '浏览器无法保存本次练习记录'; }
}

// Keep all 50 attempts on disk. Only collapse runs with the very same
// accepted cards and reference, never two moves with similar-looking ranks.
export function practiceGroups(rows:PracticeRecord[]) {
  const groups:{row:PracticeRecord; count:number}[]=[];
  let previous:string|undefined;
  for (const row of rows) {
    const key=row.saved && JSON.stringify([row.saved,row.won,row.net]);
    if (key && key===previous) groups.at(-1)!.count++;
    else groups.push({row,count:1});
    previous=key;
  }
  return groups;
}
