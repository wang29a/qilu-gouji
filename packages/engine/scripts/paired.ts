// Freeze the old engine before editing (from the project root):
// pnpm exec esbuild packages/engine/src/index.ts --bundle --platform=node --format=esm --outfile=/tmp/old.mjs
// pnpm exec tsx packages/engine/scripts/paired.ts /tmp/old.mjs master 150 538648204 0
// Append "probe" to compare the same aggressive seat against five old vs five new bots.
// Append "rivals" to vary only the three opponents, keeping both allies fixed.
// Append "allies" to vary only the two partners, keeping all three opponents fixed.
// Append "series" to compare two six-round tables, carrying their own tribute debts.
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOT_PROFILES, botLineup, PRESET_SHANDONG_BIESAN as rules, type SeatIndex, type GameAction } from '@gouji/shared';
import { applyAction, chooseBotAction, createMatchState, isPublicForcedPass,
  mulberry32, type CreateMatchParams } from '../src/index.js';
import { aggressive, moveCode } from './probe.js';

const [, , file, level, count, base, offset = '0', mode = 'team', output, snapshot] = process.argv;
const n = Number(count), seedBase = Number(base), start = Number(offset);
if (!file || (level !== 'expert' && level !== 'master') || !Number.isSafeInteger(n) || n < 1 ||
    !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(seedBase) ||
    !['team', 'probe', 'rivals', 'allies', 'series'].includes(mode)) throw Error('expected baseline.mjs level count seedBase [offset] [team|probe|rivals|allies|series] [pairs.jsonl]');
const { chooseBotAction: previous } = await import(pathToFileURL(resolve(file)).href) as typeof import('../src/index.js');
const candidateEngine = snapshot ? await import(pathToFileURL(resolve(snapshot)).href) : undefined;
const current: typeof chooseBotAction = candidateEngine?.chooseBotAction ?? chooseBotAction;
const startGame: typeof createMatchState = candidateEngine?.createMatchState ?? createMatchState;
const probe = mode === 'probe' || mode === 'allies' || mode === 'rivals';
const compare = probe && (mode !== 'probe' || !!output);
const included = (side: number) => mode === 'rivals' ? side === 1 : mode === 'allies' ? side === 0 : true;
const changed = { wins:[0,0], first:[0,0], moves:0 };
type Result = { won: boolean; rank: number; mened: boolean; opened: boolean };
const rounds = mode === 'series' ? 6 : 1;
const tributePaid = [0, 0];
const seriesWins = [0, 0];
let seriesDraws = 0;

const report = { wins: [0, 0], first: [0, 0], trapped: [0, 0], opened: [0, 0], shutOut: [0, 0], sweeps: [0, 0] };
for (let i = start; i < start + n; i++) {
  const random = mulberry32(seedBase + i);
  const seeds = Array.from({length: rounds}, () => Math.floor(random() * 1e9));
  const seed = seeds[0]!;
  const profiles = botLineup([], mulberry32(seed ^ 0x51494c55));
  const seats = profiles.map((id, seat) => ({
    seat, playerId: 'local' + seat, nickname: BOT_PROFILES[id]!.nickname, isBot: !probe || seat !== 0,
  })) as CreateMatchParams['seats'];
  let wins = 0;
  const series: unknown[][] = [];
  const pair: Result[] = [];
  const teams: { rankSum:number; points:number; trapped:number; swept:boolean }[] = [];
  const trace: string[] = [];
  const games: {team:number; actions:GameAction[]; winner:number; ranks:number[]; traps:(number|null)[]}[] = [];
  let split: {step:number; seat:number; next:string; old:string} | undefined;
  for (const team of [0, 1]) {
    let tableWins = 0;
    const history: unknown[] = [];
    let previousTributes: CreateMatchParams['previousTributes'];
    for (const [round, deal] of seeds.entries()) {
      let { state } = startGame({
        matchId: String(deal), seed: deal, seats, rules, roundNumber: round + 1, previousTributes,
        firstLeadSeat: round === 0 ? i % 6 as SeatIndex : undefined,
      });
      // Preserve both accepted histories. A repeated deal can change who
      // receives tribute even when the same team wins both times.
      const actions: GameAction[] | undefined = mode==='team' && output ? [] : undefined;
      const opened = [0, 0];
      let swept = false;
      let step = 0;
      for (; !state.settlement; step++) {
        const seat = state.phase === 'TRIBUTING'
          ? state.pendingTributes.find(t => t.submittedCards.length < t.count)?.fromSeat
          : state.phase === 'RETURNING_TRIB'
            ? state.pendingTributes.find(t => t.returnedCards.length < t.count)?.toSeat
            : state.phase === 'PLAYING' ? state.turnSubState.actor : null;
        if (step >= 2000 || seat == null) throw Error(`seed ${seed} round ${round + 1} phase ${state.phase}`);
        const side = state.seats[seat].team;
        const candidate = probe ? team === 0 && included(side) : side === team;
        const choose = candidate ? current : previous;
        const action = state.phase === 'PLAYING' && isPublicForcedPass(state) ? { type: 'PASS' as const } :
          probe && seat === 0 ? aggressive(state, previous, level) : choose(state, seat, level);
        if (compare && !split) {
          const code = moveCode(action);
          if (team===0) trace.push(code);
          else if (trace[step] !== code) {
            if (seat===0 || !included(side) || trace[step]===undefined) throw Error('固定座位先发生分歧 '+deal+' '+step);
            split={step:step+1,seat,next:trace[step],old:code};
          }
        }
        actions?.push(action);
        const next = applyAction(state, seat, action);
        for (const e of next.events) if (e.type === 'POINT_OPENED') {
          const side = probe ? state.seats[e.seat].team : Number(state.seats[e.seat].team !== team);
          if (++opened[side] === 3 && !opened[1 - side]) {
            if (!probe) report.shutOut[1 - side]++;
            else if (side === 1) swept = true;
          }
        }
        state = next.state;
      }
      if (actions) games.push({team,actions,winner:state.settlement.winningTeam,
        ranks:state.seats.map(p=>p.finishRank!),traps:state.seats.map(p=>p.wasMenedBy)});
      const side = Number(state.settlement.winningTeam !== team);
      if (!probe || state.settlement.winningTeam === 0) report.wins[probe ? team : side]++;
      tableWins += Number(side === 0);
      if (compare) {
        const ours = state.settlement.rankings.filter(p=>p.team===0);
        teams.push({ rankSum:ours.reduce((n,p)=>n+p.finishRank,0), points:ours.filter(p=>p.openedPoint).length,
          trapped:ours.filter(p=>p.wasMened).length, swept });
        if (team===1 && !split && (trace.length!==step || JSON.stringify(teams[0])!==JSON.stringify(teams[1])))
          throw Error('相同出牌的步数或结算不同 '+deal);
      }
      for (const p of state.settlement.rankings) {
        if (probe && p.seat !== 0) continue;
        if (compare) pair.push({won:state.settlement.winningTeam===0,rank:p.finishRank,mened:p.wasMened,opened:p.openedPoint});
        const j = probe ? team : Number(p.team !== team);
        report.first[j] += Number(p.finishRank === 1);
        report.trapped[j] += Number(p.wasMened);
        report.opened[j] += Number(p.openedPoint);
      }
      if (rounds > 1 && output) {
        // Keep absolute seat numbers. Swapping identical policies must
        // reproduce the entire match, including its own tribute history.
        history.push({seed:deal, lead:state.firstLeadSeat, winner:state.settlement.winningTeam,
          seats:state.settlement.rankings.map(p=>({seat:p.seat,rank:p.finishRank,opened:p.openedPoint,
            trapped:p.wasMened,paid:state.tributeRecords.filter(t=>t.fromSeat===p.seat)
              .reduce((n,t)=>n+t.tributeCards.length,0)}))});
      }
      previousTributes = state.settlement.nextTributes;
      for (const t of state.tributeRecords) {
        tributePaid[Number(state.seats[t.fromSeat].team !== team)] += t.tributeCards.length;
      }
    }
    wins += tableWins;
    if (rounds > 1) {
      if (output) series.push(history);
      if (tableWins * 2 === rounds) seriesDraws++;
      else seriesWins[Number(tableWins * 2 < rounds)]++;
    }
  }
  if (compare) {
    const [a,b]=pair;
    if (!a || !b) throw Error('missing paired result');
    if (split) changed.moves++;
    if (a.won!==b.won) changed.wins[Number(!a.won)]++;
    if ((a.rank===1)!==(b.rank===1)) changed.first[Number(a.rank!==1)]++;
    if (output) appendFileSync(output,JSON.stringify({i,seed,lead:i%6,profiles,pair,teams,split})+'\n');
  }
  if (games.length && output) appendFileSync(output,JSON.stringify({i,seed,lead:i%6,profiles,games})+'\n');
  if (rounds > 1 && output) appendFileSync(output,JSON.stringify({i,profiles,series})+'\n');
  if (!probe && rounds === 1 && wins !== 1) report.sweeps[Number(!wins)]++;
}
const { first, wins, trapped, opened } = report;
console.log(JSON.stringify({ level, mode, n, seedBase, start,
  ...(rounds > 1 ? { rounds, tributePaid, seriesWins, seriesDraws } : {}),
  ...(compare ? {changed} : {}),
  order: probe ? ['seat0VsNew', 'seat0VsOld'] : ['new', 'old'],
  ...(probe ? { first, wins, trapped, opened } : rounds > 1 ? { ...report, sweeps: undefined } : report) }));
