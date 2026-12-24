import { expect, it } from 'vitest';
import { applyAction, projectStateForSeat } from '@gouji/engine';
import { turnCue } from '../src/components/Table/tableLabels.js';
import { nextSuggestion, selectionIssue, suggestedPlays } from '../src/components/ActionBar/decision.js';
import { burnStory } from '../src/preview/story.js';

const story = burnStory('success').map(({ state }) => projectStateForSeat(state, 0, null));

it('对头过牌后桌心仍归鲁班，只有行动提示转到问烧者', () => {
  expect(turnCue(story[1])?.text).toBe('秦琼应战 · 3 张');
  expect(turnCue(story[2])?.text).toBe('你可烧牌 · 3 张');
  expect(story[2].currentTrick.lastPlay).toEqual(story[1].currentTrick.lastPlay);
  expect(turnCue(story[3])?.text).toBe('吕雉可解烧 · 3 张');
  const counter = projectStateForSeat(burnStory('counter')[4].state, 0, null);
  expect(turnCue(counter)?.text).toBe('鲁班可反烧 · 3 张');
  expect(turnCue({ ...counter, soloPause: { paused:true, remainingMs:1500 } })).toBeUndefined();
});

it('烧牌要压过且留王，挂王续烧后允许三收尾', () => {
  const [ask, , lead, finish] = story.slice(2);
  const kings = ask.myHand.filter(c => c.rank === 'K');
  const joker = ask.myHand.find(c => c.rank === 'SJ')!;
  expect(selectionIssue(ask, kings.slice(0, 2))).toBe('需 3 张');
  expect(selectionIssue(ask, [...kings.slice(0, 2), joker])).toBe('需留王');
  expect(selectionIssue(ask, kings)).toBeUndefined();
  expect(turnCue(lead)?.text).toBe('你领牌需挂王');
  expect(selectionIssue(lead, lead.myHand.filter(c => c.rank === '7'))).toBe('需挂王');
  expect(selectionIssue(lead, lead.myHand.filter(c => c.rank !== '3'))).toBeUndefined();
  expect(turnCue(finish)?.text).toBe('你领牌');
  expect(selectionIssue(finish, finish.myHand)).toBeUndefined();
});

it('提示按牌的标识循环，无行动权时不代选', () => {
  expect(suggestedPlays(story[1])).toEqual([]);
  expect(nextSuggestion([], [])).toBeUndefined();
  const choices = suggestedPlays(story[4]);
  expect(choices.length).toBeGreaterThan(1);
  expect(nextSuggestion(choices, [])).toEqual(choices[0]);
  expect(nextSuggestion(choices, choices[0].slice().reverse())).toEqual(choices[1]);
  expect(nextSuggestion(choices, choices.at(-1)!)).toEqual(choices[0]);
});

it.each(['success','failed','counter','broken'] as const)('牌例 %s 中每种非空选牌都与引擎判定一致', branch => {
  for (const { state } of burnStory(branch)) {
    const actor = state.turnSubState.actor;
    const view = projectStateForSeat(state, actor, null);
    for (const cards of suggestedPlays(view)) expect(selectionIssue(view, cards)).toBeUndefined();
    for (let mask = 1; mask < 2 ** view.myHand.length; mask++) {
      const cards = view.myHand.filter((_, i) => mask & (1 << i));
      const play = () => applyAction(state, actor, {
        type: 'PLAY_CARDS', asBurn: view.allowedActions.includes('BURN_PLAY'), cardIds: cards.map(c => c.id),
      });
      if (selectionIssue(view, cards)) expect(play).toThrow();
      else expect(play).not.toThrow();
    }
  }
});
