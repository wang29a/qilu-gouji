// pnpm exec tsx packages/engine/scripts/compareLevels.ts
import { PRESET_SHANDONG_BIESAN as rules, type BotLevel } from '@gouji/shared';
import { applyAction, chooseBotAction, createMatchState, type SeatInput } from '../src/index.js';

const seats = ([0, 1, 2, 3, 4, 5] as const).map(seat => ({
  seat, playerId: String(seat), nickname: String(seat), isBot: true,
})) as [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];

function compare(level: BotLevel, opponent: BotLevel, deals = 250) {
  let wins = 0, first = 0, bottomTwo = 0, trapped = 0;
  for (let i = 0; i < deals; i++) {
    const seed = 721932 + i * 173;
    for (const team of [0, 1] as const) {
      let { state } = createMatchState({ matchId: String(seed), seed, seats, rules });
      let moves = 0;
      while (state.phase === 'PLAYING' && ++moves <= 2000) {
        const seat = state.turnSubState.actor;
        const difficulty = state.seats[seat].team === team ? level : opponent;
        state = applyAction(state, seat, chooseBotAction(state, seat, difficulty)).state;
      }
      if (!state.settlement) throw new Error('未结算的牌局 ' + seed);
      if (state.settlement.winningTeam === team) wins++;
      for (const p of state.settlement.rankings) {
        if (p.team !== team) continue;
        if (p.finishRank === 1) first++;
        if (p.finishRank >= 5) bottomTwo++;
        if (p.wasMened) trapped++;
      }
    }
  }
  console.log({ level, opponent, games: deals * 2, wins, first, bottomTwo, trapped });
}

compare('regular', 'beginner');
compare('expert', 'regular');
compare('master', 'expert');
compare('master', 'regular');
