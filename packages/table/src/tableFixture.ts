import { applyAction, createMatchState, type SeatInput } from '@gouji/engine';
import { BOT_PROFILES, mergeRuleConfig, PRESET_SHANDONG_BIESAN as baseRules, type SeatIndex } from '@gouji/shared';

// Shared deterministic hand for browser and offline host parity checks.
// Only imported from the web preview and the native test suite.
export function tableFixture(six: boolean) {
  const rules = six ? mergeRuleConfig(baseRules, { deckCount: 6 }) : baseRules;
  const seats = BOT_PROFILES.map(({ nickname }, i) => ({
    seat: i as SeatIndex,
    playerId: String(i),
    nickname,
    isBot: i !== 0,
  })) as [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];

  let { state } = createMatchState({
    matchId: 'exp-hand',
    rules,
    seats,
    seed: 146090,
    ...(six && { firstLeadSeat: 0 }),
  });

  for (const rank of six ? [] : ['5', '8', '10', 'J']) {
    const seat = state.turnSubState.actor;
    const cardIds = state.seats[seat].hand
      .filter((c) => c.rank === rank)
      .slice(0, 3)
      .map((c) => c.id);
    state = applyAction(state, seat, { type: 'PLAY_CARDS', cardIds }).state;
  }

  return { state, rules };
}
