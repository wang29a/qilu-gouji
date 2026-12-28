import { BOT_PROFILES, newSeries } from '@gouji/shared';
import { tableFixture } from '../../web/src/experimental/tableFixture.js';
import { defaults, type Match } from '../src/match.js';

export function fixtureSave(six = false, scene = 0) {
  const { state } = tableFixture(six);
  const settings = { ...defaults, decks: six ? (6 as const) : (4 as const) };
  const match: Match = {
    state,
    settings,
    series: newSeries('free'),
    avatars: BOT_PROFILES.map((p, i) => (i === 0 ? 0 : p.avatar)),
    seq: 4,
    log: [],
  };
  return JSON.stringify({ version: 1, match, settings, scene, muted: false, motion: true, speed: 1 });
}
