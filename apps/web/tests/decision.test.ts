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
  expect(selectionIssue(ask, kings.slice(0, 2))).toBe('还差 1 张');
  expect(selectionIssue(ask, [...kings, joker])).toBe('多选 1 张');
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

it('非法或张数不符的选牌绝不会被 isGuaranteedTopPlay 误判为铁牌', async () => {
  const { applyAction, chooseBotAction, createMatchState, isGuaranteedTopPlay, projectStateForSeat } = await import('@gouji/engine');
  const { BOT_PROFILES, PRESET_SHANDONG_BIESAN } = await import('@gouji/shared');
  const seats = BOT_PROFILES.map(({ nickname }, seat) => ({
    nickname,
    seat,
    playerId: String(seat),
    isBot: seat !== 0,
  })) as Parameters<typeof createMatchState>[0]['seats'];

  let checkedInvalid = 0;
  for (let seed = 1; seed <= 10; seed++) {
    let { state } = createMatchState({ matchId: `iron-sweep-${seed}`, seats, rules: PRESET_SHANDONG_BIESAN, seed });
    for (let step = 0; step < 120 && state.phase === 'PLAYING'; step++) {
      const actor = state.turnSubState.actor;
      if (actor === 0) {
        const view = projectStateForSeat(state, 0);
        if (view.allowedActions.includes('PLAY_CARDS') || view.allowedActions.includes('BURN_PLAY')) {
          for (const rank of ['BJ', 'SJ', '2', 'A', 'K', 'Q', '4', '3'] as const) {
            const group = view.myHand.filter((c) => c.rank === rank);
            if (!group.length) continue;
            const single = [group[0]!];
            if (selectionIssue(view, single)) {
              checkedInvalid++;
              expect(isGuaranteedTopPlay(view, single)).toBe(false);
            }
          }
        }
      }
      state = applyAction(state, actor, chooseBotAction(state, actor)).state;
    }
  }
  expect(checkedInvalid).toBeGreaterThan(20);
});
