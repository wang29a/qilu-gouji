// pnpm exec tsx packages/engine/scripts/firstPlace.ts master 500 895911
// Add "full" to test teamPoints until settlement with the same seat-zero
// challenger. It uses only its own cards and public actions.
import { PRESET_SHANDONG_BIESAN as rules } from '@gouji/shared';
import {
  applyAction, canOpenPoint, chooseWithSkills, createMatchState, groupHandByRank,
  isPublicForcedPass, isPureGouji, mulberry32, parsePlay, type CreateMatchParams,
} from '../src/index.js';
import { BOT_SKILLS } from '../src/bot/skills.js';

const [, , level = 'master', count = '500', base = '895911', duration = 'first'] = process.argv;
if (duration !== 'first' && duration !== 'full') throw Error('expected first or full');
const full = duration === 'full';
if (level !== 'master' && level !== 'expert') throw Error('expected expert or master');
const deals = Number(count), seedBase = Number(base);
if (!Number.isSafeInteger(deals) || deals < 1 || !Number.isSafeInteger(seedBase)) throw Error('invalid count or seed');
const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
  seat, playerId: String(seat), nickname: String(seat), isBot: seat !== 0,
})) as CreateMatchParams['seats'];
const current = { ...BOT_SKILLS[level], teamPoints: full };
const baseline = { ...current, teamPoints: false, raceForFirst: full };
for (const mode of full ? ['probeVsBaseline', 'probeVsCurrent'] : ['baseline', 'probeVsBaseline', 'probeVsCurrent']) {
  const table = mode === 'probeVsCurrent' ? current : baseline;
  const wins = [0, 0, 0, 0, 0, 0];
  let canCounter = 0, passed = 0, teamWins = 0, points = 0;
  for (let i = 0; i < deals; i++) {
    const seed = Math.floor(mulberry32(seedBase + i)() * 1e9);
    let { state } = createMatchState({ matchId: String(seed), seats, seed, rules });
    // A trapped player may be eliminated in sixth place before anyone goes out.
    for (let step = 0; full ? !state.settlement : !state.seats.some(p => p.finishRank === 1); step++) {
      if (step >= 2000 || state.phase !== 'PLAYING') throw Error(String(seed));
      const sub = state.turnSubState;
      const seat = sub.actor;
      const hand = state.seats[seat].hand;
      const forced = isPublicForcedPass(state);
      let action = forced ? { type: 'PASS' as const } : chooseWithSkills(state, seat, seat === 0 ? baseline : table);
      // Also prefer an intact natural opening over a cheaper ordinary reply.
      if (full && !forced && seat === 0 && sub.kind === 'NORMAL_CLOCKWISE' &&
          !sub.lastPlay.isGouji && canOpenPoint(state, seat) && state.seats[sub.lastPlay.seat].team !== state.seats[seat].team) {
        const group = [...groupHandByRank(hand).values()].find(cards =>
          cards.length === sub.lastPlay.totalCount && cards[0]!.weight > sub.lastPlay.cards[0]!.weight &&
          isPureGouji(parsePlay(cards, rules)!));
        if (group) action = { type: 'PLAY_CARDS', cardIds: group.map(c => c.id) };
      }
      if (!forced && seat === 0 && mode !== 'baseline' && action.type === 'PASS' &&
          sub.kind === 'NORMAL_CLOCKWISE' && sub.lastPlay.totalCount === 1 &&
          state.seats[sub.lastPlay.seat].team !== state.seats[seat].team &&
          sub.lastPlay.cards[0]!.weight < 15 && hand.filter(c => c.weight >= 15).length >= 2) {
        const two = hand.find(c => c.rank === '2');
        if (two) action = { type: 'PLAY_CARDS', cardIds: [two.id] };
      }
      // In this preset either joker beats a single 2, with the 3 reserved.
      if (!forced && sub.kind === 'GOUJI_OPPONENT' && sub.lastPlay.seat === 0 &&
          sub.lastPlay.totalCount === 1 && sub.lastPlay.baseRank === '2' && hand.some(c => c.weight > 15)) {
        canCounter++;
        if (action.type === 'PASS') passed++;
      }
      state = applyAction(state, seat, action).state;
    }
    wins[state.seats.find(p => p.finishRank === 1)!.seat]++;
    teamWins += Number(state.settlement?.winningTeam === state.seats[0].team);
    points += Number(state.seats[0].openedPoint);
  }
  console.log(JSON.stringify({ level, deals, seedBase, mode, wins, canCounter, passed, ...(full && { teamWins, points }) }));
}
