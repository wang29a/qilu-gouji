import { describe, expect, it } from 'vitest';
import { analyzeMasterDecision } from '../src/components/Replay/advisor.js';
import { makePuzzle, outcome, puzzles } from '../src/components/Replay/daily.js';
import { advance, type Branch } from '../src/components/Replay/practice.js';

describe('大师参谋战术拆解与 35 关全通关验证', () => {
  it('在真实残局决策点输出推荐动作与具体战术依据', () => {
    const safeIdx = puzzles.findIndex(([goal]) => goal === 'safe');
    const burnIdx = puzzles.findIndex(([goal]) => goal === 'burn');
    expect(safeIdx).toBeGreaterThanOrEqual(0);
    expect(burnIdx).toBeGreaterThanOrEqual(0);

    const safePuzzle = makePuzzle(safeIdx);
    const safeAdvice = analyzeMasterDecision(safePuzzle.opening, safePuzzle.game.viewer, safePuzzle, []);
    expect(safeAdvice).not.toBeNull();
    expect(safeAdvice!.action.type).toBe('PLAY_CARDS');
    expect(safeAdvice!.isIronPlay).toBe(true);
    expect(safeAdvice!.reason).toContain('铁牌');

    const burnPuzzle = makePuzzle(burnIdx);
    const burnAdvice = analyzeMasterDecision(burnPuzzle.opening, burnPuzzle.game.viewer, burnPuzzle, []);
    expect(burnAdvice).not.toBeNull();
    expect(burnAdvice!.label.length).toBeGreaterThan(0);
    expect(burnAdvice!.reason.length).toBeGreaterThan(4);
  });

  it.each([4, 35])('第 %i 关最后一手纯 3 只解释当前收尾，不再要求留王或下轮出 3', (num) => {
    const d = makePuzzle(num - 1);
    let branch: Branch = { state: d.opening, moves: [] };
    for (let k = 0; k < 32 && outcome(d, branch) === undefined; k++) {
      const actor = branch.state.turnSubState.actor;
      const advice = actor === d.game.viewer
        ? analyzeMasterDecision(branch.state, actor, d, branch.moves)
        : undefined;
      const hand = branch.state.seats[actor].hand;
      if (advice && hand.length === 1 && hand[0]!.rank === '3') {
        expect(advice.cardIds).toEqual([hand[0]!.id]);
        expect(advice.reason).toContain('走科');
        expect(advice.reason).not.toMatch(/下一手|留王|手留/);
        if (num === 35) {
          expect(advice.reason).toContain('不挂王');
          expect(advice.reason).toContain('烧牌成功');
        }
        expect(outcome(d, advance(d.game, branch, advice.action))).toBe(true);
        return;
      }
      branch = advance(d.game, branch, advice?.action);
    }
    throw Error('未观察到最后一手纯 3');
  });

  it('全部 35 道残局（含 12/17/19/23/24 关）全程跟随参谋建议均可 100% 达成目标', () => {
    for (let i = 0; i < puzzles.length; i++) {
      const d = makePuzzle(i);
      let branch: Branch = { state: d.opening, moves: [] };
      for (let k = 0; k < 32 && outcome(d, branch) === undefined && !branch.state.settlement; k++) {
        const actor = branch.state.turnSubState.actor;
        const advice =
          actor === d.game.viewer
            ? analyzeMasterDecision(branch.state, actor, d, branch.moves)
            : undefined;
        branch = advance(d.game, branch, advice?.action);
      }
      expect(outcome(d, branch), `第 ${i + 1} 关 (${d.goal}) 跟随参谋建议未达目标`).toBe(true);
    }

    // Verify 3-arg call (without priorMoves) also solves the 5 previously failing drills
    for (const num of [12, 17, 19, 23, 24]) {
      const d = makePuzzle(num - 1);
      let branch: Branch = { state: d.opening, moves: [] };
      for (let k = 0; k < 32 && outcome(d, branch) === undefined && !branch.state.settlement; k++) {
        const actor = branch.state.turnSubState.actor;
        const advice =
          actor === d.game.viewer
            ? analyzeMasterDecision(branch.state, actor, d)
            : undefined;
        branch = advance(d.game, branch, advice?.action);
      }
      expect(outcome(d, branch), `第 ${num} 关 (${d.goal}) 三参调用未达目标`).toBe(true);
    }
  });
});
