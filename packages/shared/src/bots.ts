import { BOT_PROFILES } from './protocol.js';

export type BotStyle = (typeof BOT_PROFILES)[number]['style'];
type Player = { isBot: boolean; playerId?: string | null; nickname: string | null };

const BOT_ID_PROFILE_RE = /^bot_.*_(\d+)$/;

export function botProfileIndex(player: Player): number | undefined {
  if (!player.isBot) return undefined;
  if (player.playerId) {
    const match = BOT_ID_PROFILE_RE.exec(player.playerId);
    if (match) {
      const idx = Number(match[1]);
      if (idx >= 0 && idx < BOT_PROFILES.length) return idx;
    }
  }
  const idx = BOT_PROFILES.findIndex(bot => bot.nickname === player.nickname);
  return idx >= 0 ? idx : undefined;
}

export function botProfile(player: Player) {
  const index = botProfileIndex(player);
  return index === undefined ? undefined : BOT_PROFILES[index];
}

// Shuffle once when filling seats. Keep each bot's identity, portrait and voice together.
export function botLineup(taken: readonly { nickname: string | null; avatar?: number | null }[], random: () => number, start = 0) {
  const profiles = BOT_PROFILES.map((_, i) => (i + start) % BOT_PROFILES.length)
    .filter(i => !taken.some(s => s.nickname === BOT_PROFILES[i]!.nickname));
  for (let i = 0; i < profiles.length - 1; ++i) {
    const j = i + Math.floor(random() * (profiles.length - i));
    [profiles[i], profiles[j]] = [profiles[j]!, profiles[i]!];
  }
  // Prefer free portraits. When humans take both a bot name and a different
  // bot portrait, the server can still allocate a fallback avatar.
  const occupied = (i: number) => taken.some(s => s.avatar === BOT_PROFILES[i]!.avatar);
  return [...profiles.filter(i => !occupied(i)), ...profiles.filter(occupied)];
}
