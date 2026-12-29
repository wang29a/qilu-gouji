// Usage: pnpm exec tsx packages/engine/scripts/balance.ts master expert 300
// Omit the second level with "self" for independent self-play. A fourth
// argument disables one capability on the first team for an ablation.
// Use +teamPoints to enable the experimental strategy on the second team.
// +styles assigns shuffled profiles to the first team. The other team stays neutral.
import { BOT_LEVELS, BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules, type BotLevel, type SeatIndex } from '@gouji/shared';
import { applyAction, canOpenPoint, createMatchState, isPureGouji, mulberry32, type SeatInput } from '../src/index.js';
import { chooseBotAction, chooseWithSkills } from '../src/bot/heuristicBot.js';
import { BOT_SKILLS, type BotSkills } from '../src/bot/skills.js';

const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
  seat, playerId: String(seat), nickname: String(seat), isBot: true,
})) as [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
// Optional seed base makes the same indexed deals available in all modes.
// Example: balance.ts master expert 600 - 2000 124529
const [, , name = 'regular', against = 'self', n, remove = '-', offset = '0', seedBase] = process.argv;
function level(id: string): BotLevel {
  const found = BOT_LEVELS.find(x => x === id);
  if (!found) throw Error(id);
  return found;
}
const self = against === 'self';
const left = BOT_SKILLS[level(name)];
const opponent = self ? left : BOT_SKILLS[level(against)];
const styled = remove === '+styles';
if (styled && (self || against !== name)) throw Error('use two identical levels for +styles');
const trial = remove === '+teamPoints';
if (trial && (self || !opponent.teamwork || left.teamPoints)) throw Error(remove);
const right = trial ? { ...opponent, teamPoints: true } : opponent;
if (!styled && !trial && remove !== '-' && (self || !Object.hasOwn(left, remove) || !left[remove as keyof BotSkills])) throw Error(remove);
const challenger = styled || trial || remove === '-' ? left : { ...left, [remove]: false };
const deals = Number(n ?? (self ? 1200 : 300));
const begin = Number(offset);
if (!Number.isSafeInteger(deals) || deals < 1 || !Number.isSafeInteger(begin) || begin < 0) throw Error('invalid count');
const rand = mulberry32(self ? 6920371 : 25121971);
if (seedBase !== undefined && !Number.isSafeInteger(Number(seedBase))) throw Error('invalid seed base');
if (seedBase === undefined) for (let i = 0; i < begin; i++) rand();
const totals = { wins: 0, openerWins: 0, sweeps: 0, swept: 0, first: 0, bottom: 0, points: 0,
  opponentPoints: 0, firstTwo: 0, opponentFirstTwo: 0, firstThree: 0, opponentFirstThree: 0,
  challenges: 0, answered: 0, opponentChallenges: 0, opponentAnswered: 0,
  lostWithFirst: 0, wonWithoutFirst: 0, opponentTrapped: 0,
  netTributes: { DIAN: 0, SHAO: 0, MEN: 0, LUO: 0 },
  trapped: 0, successfulBurns: 0, burnDebts: 0, quiet: 0, pressed: 0, expensive: 0, allyBurnBroken: 0 };
for (let i = begin; i < begin + deals; i++) {
  const seed = Math.floor((seedBase === undefined ? rand() : mulberry32(Number(seedBase) + i)()) * 1e9);
  const firstLeadSeat = (i % 6) as SeatIndex;
  const lineup = styled ? botLineup([], mulberry32(seed ^ 0x51494c55)) : undefined;
  const players = lineup ? seats.map(s => ({
    ...s, nickname: BOT_PROFILES[lineup[s.seat]!]!.nickname,
  })) as typeof seats : seats;
  let wins = 0;
  // For self-play play each deal ONCE, counting actual Team A wins, not
  // counting a replay of the same game for the opposite side as a new result.
  for (const team of self ? [0] : [0, 1]) {
    let { state } = createMatchState({ matchId: String(seed), seed, firstLeadSeat, seats: players, rules });
    const opened = [0, 0];
    let steps = 0;
    while (state.phase === 'PLAYING' && ++steps <= 2000) {
      const sub = state.turnSubState;
      const seat = sub.actor;
      const me = state.seats[seat];
      const action = styled && me.team === team ? chooseBotAction(state, seat, level(name)) :
        chooseWithSkills(state, seat, me.team === team ? challenger : right);
      const next = applyAction(state, seat, action);
      // Count a 0–2 or 0–3 start once, even if the trailing team catches up.
      for (const e of next.events) if (e.type === 'POINT_OPENED') {
        const side = state.seats[e.seat].team;
        opened[side]++;
        if (opened[1 - side] === 0) {
          if (opened[side] === 2) totals[side === team ? 'firstTwo' : 'opponentFirstTwo']++;
          if (opened[side] === 3) totals[side === team ? 'firstThree' : 'opponentFirstThree']++;
        }
      }
      if (sub.kind === 'GOUJI_OPPONENT' && isPureGouji(sub.lastPlay) && canOpenPoint(state, sub.lastPlay.seat)) {
        totals[me.team === team ? 'challenges' : 'opponentChallenges']++;
        if (action.type === 'PLAY_CARDS') totals[me.team === team ? 'answered' : 'opponentAnswered']++;
      }
      if ((self || me.team === team) && sub.kind !== 'LEAD' && sub.kind !== 'BURN_WINDOW') {
        const last = state.seats[sub.lastPlay.seat];
        if (last.team === me.team && last.burningActive && action.type === 'PLAY_CARDS') totals.allyBurnBroken++;
        // Exclude contested openings, burns, interception after a finish and endgame threats.
        if (last.team !== me.team && !last.burningActive && last.finishRank === null &&
            me.hand.length > 6 && last.hand.length > 4 &&
            !(isPureGouji(sub.lastPlay) && canOpenPoint(state, last.seat))) {
          totals.quiet++;
          if (action.type === 'PLAY_CARDS') {
            totals.pressed++;
            if (next.state.seats[seat].lastPlayedCards.some(c => c.weight >= 15)) totals.expensive++;
          }
        }
      }
      state = next.state;
    }
    if (!state.settlement) throw Error(String(seed));
    const won = state.settlement.winningTeam === team;
    const tookFirst = state.settlement.rankings.some(p => p.team === team && p.finishRank === 1);
    wins += Number(won);
    totals.lostWithFirst += Number(tookFirst && !won);
    totals.wonWithoutFirst += Number(!tookFirst && won);
    // Assessments before next round's anti-tribute check. Within-team
    // transfers have no effect on either team's balance.
    for (const item of state.settlement.nextTributes) {
      if (state.seats[item.toSeat].team === team) totals.netTributes[item.reason] += item.count;
      if (state.seats[item.fromSeat].team === team) totals.netTributes[item.reason] -= item.count;
    }
    totals.openerWins += Number(state.settlement.winningTeam === firstLeadSeat % 2);
    for (const p of state.settlement.rankings) {
      if (p.team !== team) {
        totals.opponentPoints += Number(p.openedPoint);
        totals.opponentTrapped += Number(p.wasMened);
        continue;
      }
      totals.first += Number(p.finishRank === 1);
      totals.bottom += Number(p.finishRank >= 5);
      totals.trapped += Number(p.wasMened);
      totals.points += Number(p.openedPoint);
      totals.successfulBurns += p.shaoCount;
      totals.burnDebts += p.wasBurnedCount;
    }
  }
  totals.wins += wins;
  if (!self && wins === 2) totals.sweeps++;
  if (!self && wins === 0) totals.swept++;
}
console.log(JSON.stringify({name, against, remove, begin, deals, ...totals}));
