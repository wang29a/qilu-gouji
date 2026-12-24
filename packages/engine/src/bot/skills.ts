import type { BotLevel } from '@gouji/shared';

// Levels add decisions, never different cards, timers, win targets or rules.
export interface BotSkills {
  readonly seekPoint: boolean;
  readonly flexibleReplies: boolean;
  readonly planBurn: boolean;
  readonly saveBigJoker: boolean;
  readonly teamwork: boolean;
  readonly guardFinish: boolean;
  readonly countCards: boolean;
  readonly lookAhead: boolean;
}

const beginner: BotSkills = {
  seekPoint: false, flexibleReplies: false, planBurn: false, saveBigJoker: false,
  teamwork: false, guardFinish: false, countCards: false, lookAhead: false,
};
const regular = { ...beginner, seekPoint: true, flexibleReplies: true, planBurn: true, saveBigJoker: true };
const expert = { ...regular, teamwork: true, guardFinish: true };
const master = { ...expert, countCards: true, lookAhead: true };

export const BOT_SKILLS: Readonly<Record<BotLevel, BotSkills>> = { beginner, regular, expert, master };
