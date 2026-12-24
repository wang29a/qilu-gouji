import { divergence } from '../src/components/Replay/practice.js';
import type { ReplayStep, SeatIndex } from '@gouji/shared';
import { expect, it } from 'vitest';
import { createFullFourDecks } from '@gouji/engine';
import type { ReplayView } from '@gouji/shared';
import { describeCards, frame, highlight, relation } from '../src/components/Replay/review.js';

it('rebuilds hands and status on random jumps, including identical cards from separate decks', () => {
  const deck = createFullFourDecks();
  const a = deck[53], b = deck[107];
  const game = {
    players: [{ hand: [a, b] }, { hand: [] }],
    steps: [
      { seat: 0, cards: [b], events: [{ type: 'POINT_OPENED', seat: 0 }] },
      { seat: 1, cards: [], events: [] },
      { seat: 0, cards: [a], events: [{ type: 'PLAYER_FINISHED_RANK', seat: 0, rank: 1 }] },
    ],
  } as ReplayView;
  expect(frame(game, 3).ranks.get(0)).toBe('头科');
  expect(frame(game, 2).lastPlay).toBe(game.steps[0]);
  expect(frame(game, 1).hands[0]).toEqual([a]);
  expect(frame(game, 1).opened.has(0)).toBe(true);
  expect(frame(game, 0).opened.size).toBe(0);
  const forfeit = { type: 'POINT_FORFEITED', seat: 1 } as const;
  game.steps[1].events.push(forfeit);
  expect(highlight(forfeit, ['我','下家'])).toBe('下家 发 4 弃点');
  expect(frame(game, 2).forfeited.has(1)).toBe(true);
  expect(frame(game, 1).forfeited.has(1)).toBe(false);
  expect(describeCards(frame(game, 0).hands[0])).toBe('大王×2');
  expect(relation(1,4)).toBe('对头');
  expect(highlight({type:'MEN_EXECUTED', victim:0, bySeat:1}, ['我','对头'])).toBe('对头 闷住 我');
});

it('复盘区分抢烧、反烧和解烧', () => {
  const names = ['甲','乙','丙','丁'];
  expect(highlight({type:'BURN_STARTED',burner:0,target:1},names)).toBe('甲 抢烧 乙');
  expect(highlight({type:'BURN_STARTED',burner:1,target:0,counter:true},names)).toBe('乙 反烧 甲');
  expect(highlight({type:'BURN_BROKEN',burner:0,bySeat:3},names)).toBe('丁 解烧');
});

it('compares the first different lead even when passes shift the move numbers', () => {
  const move = (seat: SeatIndex, lead = false): ReplayStep => ({seat, kind:lead?'PLAY_CARDS':'PASS', lead, cards:[],events:[]});
  const original = [move(0),move(1),move(2,true),move(3),move(4,true)];
  const changed = [move(0,true),move(2,true),move(3,true)];
  expect(divergence(original,changed)).toEqual({index:0,leads:[4,2]});
  expect(divergence(original,original)).toBeNull();
  expect(divergence(original,changed.slice(0,2))).toEqual({index:0,leads:[4,-1]});
});
