import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { createMatchState, createDeckForMode, projectStateForSeat } from '@gouji/engine';
import { mergeRuleConfig, PRESET_JINAN_TIE2, PRESET_SHANDONG_BIESAN } from '@gouji/shared';
import { ActionBar } from '../src/components/ActionBar/ActionBar.js';
import { analyzeMasterDecision } from '../src/components/Replay/advisor.js';
import { RulesPage } from '../src/components/Rules/RulesPage.js';

const store = { selectedCardIds: [] as number[], connected: true, actionState: 'ready' };
vi.mock('../src/store/useGameStore.js', () => ({
  useGameStore: (select?: (state: typeof store) => unknown) => select ? select(store) : store,
}));
const seats = ([0,1,2,3,4,5] as const).map(seat => ({
  seat, nickname: String(seat), playerId: String(seat), isBot: seat !== 0,
})) as Parameters<typeof createMatchState>[0]['seats'];

it('还贡按钮只拦截还光所有 3 的组合', () => {
  const rules = PRESET_JINAN_TIE2;
  const { state } = createMatchState({ matchId:'return', seed:12, rules, seats });
  const view = projectStateForSeat(state,0);
  const deck = createDeckForMode(rules);
  const threes = deck.filter(c => c.rank === '3').slice(0,2);
  const low = deck.find(c => c.rank === '5')!;
  view.myHand = [...threes, low];
  view.phase = 'RETURNING_TRIB';
  view.allowedActions = ['RETURN_TRIBUTE'];
  view.pendingTributes = [{fromSeat:1,toSeat:0,count:2,reason:'LUO',submittedCount:2,returnedCount:0}];
  store.selectedCardIds = threes.map(c => c.id);
  expect(renderToStaticMarkup(<ActionBar view={view} />)).toMatch(/<button[^>]*disabled[^>]*>须保留一张 3/);
  store.selectedCardIds = [threes[1]!.id, low.id];
  expect(renderToStaticMarkup(<ActionBar view={view} />)).toMatch(/<button(?![^>]*disabled)[^>]*>确认还贡 2 张/);
});

it('规则页按当前房规说明买三、接风和开点', () => {
  const rules = mergeRuleConfig(PRESET_JINAN_TIE2, {
    kaiDian:{enabled:false}, bieSan:{autoBuyThree:false}, endgame:{jieFengMode:'opponent'},
  });
  const html = renderToStaticMarkup(<RulesPage current={rules} />);
  expect(html).toContain('本房不自动买三');
  expect(html).toContain('对头优先');
  expect(html).not.toMatch(/发 4 开点|已开点的旁家|未开点的人判闷/);
});

it('参谋明确提醒主动发 4 的弃点后果', () => {
  const rules = PRESET_SHANDONG_BIESAN;
  const { state } = createMatchState({ matchId:'four', seed:12, firstLeadSeat:0, rules, seats });
  state.seats[0].hand = state.seats[0].hand.filter(c => c.rank === '3' || c.rank === '4');
  const advice = analyzeMasterDecision(state,0)!;
  expect(advice.cardIds).toEqual([state.seats[0].hand.find(c => c.rank === '4')!.id]);
  expect(advice.reason).toContain('弃点');
});
