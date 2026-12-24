import { applyAction, createDeckForMode, createMatchState, type SeatInput } from '@gouji/engine';
import { mergeRuleConfig, PRESET_SHANDONG_BIESAN, type SeatIndex } from '@gouji/shared';

// Only used by large.html and tests. Advance through real engine decisions, never
// mock the active player, the legal buttons, or the result of the three aces.
export function burnStory(branch: 'success' | 'broken' | 'failed' | 'counter') {
  const seats = ['我','辛弃疾','秦琼','吕雉','王羲之','鲁班'].map((nickname,i) =>
    ({ seat: i as SeatIndex, playerId: String(i), nickname, isBot: i !== 0 })) as
      [SeatInput, SeatInput, SeatInput, SeatInput, SeatInput, SeatInput];
  const counter = branch === 'counter';
  const rules = mergeRuleConfig(PRESET_SHANDONG_BIESAN, { shaoPai: { firstHandJieShao: branch !== 'failed', allowCounterBurn:counter } });
  let { state } = createMatchState({ matchId:'ink-story', firstLeadSeat:4, rules, seats, seed:146090 });
  const deck = createDeckForMode('full_216');
  const hands = ['K K K 7 SJ 3','9 8 3','5 6 3','A A A 8 BJ 3','J J J 8 9 3','Q Q Q 8 9 3'];
  if (counter) {
    hands[3] = '8 9 3';
    hands[5] = 'Q Q Q A A A 8 BJ 3';
  }
  hands.forEach((hand,i) => {
    state.seats[i].openedPoint = true;
    state.seats[i].hand = hand.split(' ').map(rank => {
      const pos = deck.findIndex(card => card.rank === rank);
      if (pos < 0) throw Error('缺少 ' + rank);
      return deck.splice(pos,1)[0];
    });
  });
  const finish = counter ? ['过','A A A'] : branch === 'success' ? ['过','7 SJ','3'] : ['A A A'];
  return ['J J J','Q Q Q','过','K K K',...finish].map((hand,i) => {
    const actor = state.turnSubState.actor;
    const remaining = [...state.seats[actor].hand];
    const result = applyAction(state, actor, hand === '过' ? { type:'PASS' } : {
      type:'PLAY_CARDS', asBurn:i === 3 || (counter && i === 5),
      cardIds:hand.split(' ').map(rank => {
        const pos = remaining.findIndex(c => c.rank === rank);
        if (pos < 0) throw Error('当前座位缺少 ' + rank);
        return remaining.splice(pos,1)[0].id;
      }),
    });
    state = result.state;
    return result;
  });
}
