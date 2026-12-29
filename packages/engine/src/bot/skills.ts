import type { BotLevel } from '@gouji/shared';

// Levels add decisions, never different cards, timers, win targets or rules.
export interface BotSkills {
  readonly seekPoint: boolean;
  readonly flexibleReplies: boolean;
  readonly planBurn: boolean;
  readonly saveBigJoker: boolean;
  readonly teamwork: boolean;
  readonly teamPoints: boolean;
  readonly guardFinish: boolean;
  readonly raceForFirst: boolean;
  readonly countCards: boolean;
  readonly lookAhead: boolean;
  readonly teamEndgame: boolean;
}

const beginner: BotSkills = {
  seekPoint: false, flexibleReplies: false, planBurn: false, saveBigJoker: false,
  teamwork: false, teamPoints: false, guardFinish: false, raceForFirst: false, countCards: false, lookAhead: false, teamEndgame: false,
};
const regular = { ...beginner, seekPoint: true, flexibleReplies: true, planBurn: true, saveBigJoker: true };
// Opt in only for a local comparison build. Keep normal clients and servers in sync.
declare const __QILU_TEAM_POINTS__: boolean;
const teamPoints = typeof __QILU_TEAM_POINTS__ !== 'undefined' && __QILU_TEAM_POINTS__;
const expert = { ...regular, teamwork: true, teamPoints, guardFinish: true, raceForFirst: true };
const master = { ...expert, countCards: true, lookAhead: true, teamEndgame: true };

export const BOT_SKILLS: Readonly<Record<BotLevel, BotSkills>> = { beginner, regular, expert, master };
