// Freeze the old engine before editing (from the project root):
// pnpm exec esbuild packages/engine/src/index.ts --bundle --platform=node --format=esm --outfile=/tmp/old.mjs
// pnpm exec tsx packages/engine/scripts/paired.ts /tmp/old.mjs master 150 538648204 0
// Append "probe" to compare the same aggressive seat against five old vs five new bots.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules, type SeatIndex } from '@gouji/shared';
import { applyAction, canOpenPoint, chooseBotAction, createMatchState, groupHandByRank, isPublicForcedPass,
  isPureGouji, mulberry32, parsePlay, type CreateMatchParams, type GameState } from '../src/index.js';

const [, , file, level, count, base, offset = '0', mode = 'team'] = process.argv;
const n = Number(count), seedBase = Number(base), start = Number(offset);
if (!file || (level !== 'expert' && level !== 'master') || !Number.isSafeInteger(n) || n < 1 ||
    !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(seedBase) ||
    !['team', 'probe'].includes(mode)) throw Error('expected baseline.mjs level count seedBase [offset] [team|probe]');
const { chooseBotAction: previous } = await import(pathToFileURL(resolve(file)).href) as typeof import('../src/index.js');
const probe = mode === 'probe';

// Keep seat zero on the frozen policy, then prefer intact openings and
// contest an otherwise passed small single with a spare 2.
function aggressive(s: GameState) {
  const action = previous(s, 0, level as 'expert' | 'master');
  const sub = s.turnSubState;
  if (sub.kind !== 'NORMAL_CLOCKWISE' || s.seats[sub.lastPlay.seat].team === s.seats[0].team) return action;
  const hand = s.seats[0].hand;
  if (!sub.lastPlay.isGouji && canOpenPoint(s, 0)) {
    const group = [...groupHandByRank(hand).values()].find(g => g.length === sub.lastPlay.totalCount &&
      g[0]!.weight > sub.lastPlay.cards[0]!.weight && isPureGouji(parsePlay(g, rules)!));
    if (group) return { type: 'PLAY_CARDS' as const, cardIds: group.map(c => c.id) };
  }
  if (action.type === 'PASS' && sub.lastPlay.totalCount === 1 && sub.lastPlay.cards[0]!.weight < 15 &&
      hand.filter(c => c.weight >= 15).length > 1) {
    const two = hand.find(c => c.rank === '2');
    if (two) return { type: 'PLAY_CARDS' as const, cardIds: [two.id] };
  }
  return action;
}

const report = { wins: [0, 0], first: [0, 0], trapped: [0, 0], opened: [0, 0], shutOut: [0, 0], sweeps: [0, 0] };
for (let i = start; i < start + n; i++) {
  const seed = Math.floor(mulberry32(seedBase + i)() * 1e9);
  const profiles = botLineup([], mulberry32(seed ^ 0x51494c55));
  const seats = profiles.map((id, seat) => ({
    seat, playerId: 'local' + seat, nickname: BOT_PROFILES[id]!.nickname, isBot: !probe || seat !== 0,
  })) as CreateMatchParams['seats'];
  let wins = 0;
  for (const team of [0, 1]) {
    let { state } = createMatchState({ matchId: String(seed), seed, seats, rules, firstLeadSeat: i % 6 as SeatIndex });
    const opened = [0, 0];
    for (let step = 0; !state.settlement; step++) {
      if (step >= 2000 || state.phase !== 'PLAYING') throw Error(String(seed));
      const seat = state.turnSubState.actor;
      const choose = (probe ? team === 0 : state.seats[seat].team === team) ? chooseBotAction : previous;
      const action = isPublicForcedPass(state) ? { type: 'PASS' as const } :
        probe && seat === 0 ? aggressive(state) : choose(state, seat, level);
      const next = applyAction(state, seat, action);
      for (const e of next.events) if (e.type === 'POINT_OPENED') {
        const side = Number(state.seats[e.seat].team !== team);
        if (++opened[side] === 3 && !opened[1 - side] && !probe) report.shutOut[1 - side]++;
      }
      state = next.state;
    }
    const side = Number(state.settlement.winningTeam !== team);
    if (!probe || state.settlement.winningTeam === 0) report.wins[probe ? team : side]++;
    wins += Number(side === 0);
    for (const p of state.settlement.rankings) {
      if (probe && p.seat !== 0) continue;
      const j = probe ? team : Number(p.team !== team);
      report.first[j] += Number(p.finishRank === 1);
      report.trapped[j] += Number(p.wasMened);
      report.opened[j] += Number(p.openedPoint);
    }
  }
  if (wins !== 1) report.sweeps[Number(!wins)]++;
}
const { first, wins, trapped, opened } = report;
console.log(JSON.stringify({ level, mode, n, seedBase, start,
  order: probe ? ['seat0VsNew', 'seat0VsOld'] : ['new', 'old'],
  ...(probe ? { first, wins, trapped, opened } : report) }));
