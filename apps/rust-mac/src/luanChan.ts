import type { PlayerTableView } from '@gouji/shared';

export type LuanChanMode = 3 | 4;

export interface LuanChanBanner {
  x: number;
  y: number;
  w: number;
  h: number;
  mode: LuanChanMode;
  landscapeStart?: number;
  gapLeft: number;
  gapRight: number;
  topLimit: number;
  bottomLimit: number;
  opIndex?: number;
}

export function luanChanMode(v: PlayerTableView | undefined): LuanChanMode | undefined {
  if (!v || v.phase !== 'PLAYING' || !v.luanChanActive || v.settlement) return undefined;
  const trigger = v.rules.endgame.luanChanTrigger;
  return trigger === 4 || trigger === 3 ? trigger : undefined;
}

export function luanChanBannerFile(mode: LuanChanMode, night: boolean): string {
  return `luanchan-${mode}-${night ? 'night' : 'day'}.png`;
}

export function luanChanBannerRect(opts: {
  w: number;
  topBar: number;
  toolbarH: number;
  leftEnd: number;
  rightStart: number;
  seat3Top: number;
  seat3CueTop?: number;
  compact: boolean;
  portrait: boolean;
  mode: LuanChanMode;
}): LuanChanBanner | undefined {
  const { w, topBar, toolbarH, leftEnd, rightStart, seat3Top, seat3CueTop, compact, portrait, mode } = opts;
  const gapLeft = leftEnd + 8;
  const gapRight = rightStart - 8;
  const gapW = gapRight - gapLeft;
  if (gapW < 68) return undefined;

  const topLimit = compact ? 1 : 2;
  const bottomLimit = (seat3CueTop !== undefined ? Math.min(seat3Top, seat3CueTop) : seat3Top) - 2;
  const availH = bottomLimit - topLimit;
  if (availH < 18) return undefined;

  const aspect = 150 / 36;
  const prefH = compact ? 26 : portrait ? 28 : 36;
  let bh = Math.min(prefH, availH);
  let bw = Math.min(150, gapW, Math.round(bh * aspect));
  bh = Math.min(bh, Math.max(18, Math.round(bw / aspect)));
  if (bw < 68 || bh < 18) return undefined;

  const cx = Math.max(gapLeft + bw / 2, Math.min(gapRight - bw / 2, w / 2));
  const y = Math.max(topLimit, Math.min(bottomLimit - bh, topBar + toolbarH / 2 - bh / 2));
  return {
    x: cx - bw / 2,
    y,
    w: bw,
    h: bh,
    mode,
    gapLeft,
    gapRight,
    topLimit,
    bottomLimit,
  };
}
