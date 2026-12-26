export interface CardPoint {
  x: number;
  y: number;
}

interface SavedHandCenters {
  matchId: string;
  width: number;
  height: number;
  rects: Map<number, CardPoint>;
}

let saved: SavedHandCenters | null = null;

export function saveHandCardCenters(matchId: string, rects: Map<number, CardPoint>) {
  const width = typeof window !== 'undefined' ? window.innerWidth : 0;
  const height = typeof window !== 'undefined' ? window.innerHeight : 0;
  saved = { matchId, width, height, rects };
}

export function lookupPlayedHandOrigin(matchId: string, cardIds: readonly number[]): CardPoint | null {
  if (!saved || saved.matchId !== matchId || !cardIds.length) return null;
  if (typeof window !== 'undefined' && (saved.width !== window.innerWidth || saved.height !== window.innerHeight)) {
    return null;
  }
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (const id of cardIds) {
    const pt = saved.rects.get(id);
    if (pt) {
      sumX += pt.x;
      sumY += pt.y;
      count++;
    }
  }
  return count > 0 ? { x: sumX / count, y: sumY / count } : null;
}

export function resetHandCardCenters() {
  saved = null;
}
