import { BOT_PROFILES, botProfileIndex } from '@gouji/shared';

export { botProfileIndex } from '@gouji/shared';
const styles = {
  唐赛儿: { trait: '爽快', cues: ['burn', 'success'] },
  李清照: { trait: '沉静', cues: ['wind', 'open'] },
  秦琼:   { trait: '豪迈', cues: ['duel', 'counter'] },
  吕雉:   { trait: '果断', cues: ['trap', 'head'] },
  王羲之: { trait: '洒脱', cues: ['lead', 'wind'] },
  鲁班:   { trait: '机巧', cues: ['counter', 'trap'] },
} as const satisfies Record<typeof BOT_PROFILES[number]['nickname'], { trait: string; cues: readonly string[] }>;

export function personality(player: { nickname: string | null; isBot: boolean; playerId?: string | null }) {
  const idx = botProfileIndex(player);
  if (idx !== undefined) {
    const name = BOT_PROFILES[idx]!.nickname;
    return styles[name];
  }
}
export type Trait = typeof styles[keyof typeof styles]['trait'];
