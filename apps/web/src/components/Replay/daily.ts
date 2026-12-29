import { solvedPuzzles } from '@gouji/table/puzzles';
export { nextUnsolved, themes, puzzles, makePuzzle, makeDaily, dayNumber, outcome, type Daily, type Goal } from '@gouji/table/puzzles';

export function readSolvedPuzzles(playerId: string | null): Set<number> {
  if (!playerId) return new Set();
  try {
    const raw = localStorage.getItem('gouji_puzzles_' + playerId);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(solvedPuzzles(parsed));
  } catch {
    return new Set();
  }
}

export function markPuzzleSolved(playerId: string | null, index: number): Set<number> {
  const next = readSolvedPuzzles(playerId);
  next.add(index);
  if (playerId) {
    try {
      localStorage.setItem('gouji_puzzles_' + playerId, JSON.stringify([...next].sort((a, b) => a - b)));
    } catch { /* ignore storage quota errors */ }
  }
  return next;
}
