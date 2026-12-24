import { expect, it } from 'vitest';
import { projectStateForSeat } from '@gouji/engine';
import type { ReplayView } from '@gouji/shared';
import { burnStory } from '../src/preview/story.js';
import { marksFor, seatInk } from '../src/components/Table/ink.js';
import { selectionLabel } from '../src/components/Table/tableLabels.js';
import { portraitIndex, portraits } from '../src/components/Hand/court.js';
import { keyMoment } from '../src/components/Replay/review.js';

it('对头过后仍署名出 Q 的鲁班，问烧时只对能行动者提示留王', () => {
  const [,duel,ask,start] = burnStory('success');
  expect(duel.state.turnSubState).toMatchObject({ kind:'GOUJI_OPPONENT', actor:2 });
  const view = projectStateForSeat(ask.state,0,null);
  expect(view.turnSubState).toMatchObject({ kind:'BURN_WINDOW', actor:0 });
  expect(view.currentTrick.lastPlay?.seat).toBe(5);
  expect(view.currentTrick.lastPlay?.cards.map(c => c.rank)).toEqual(['Q','Q','Q']);
  expect(ask.events.flatMap(marksFor)).toEqual([]);
  const kings = view.myHand.filter(c => c.rank === 'K');
  expect(selectionLabel(kings,view)).toBe('留小王');
  expect(selectionLabel(kings,projectStateForSeat(ask.state,2,null))).not.toBe('留小王');
  expect(start.events.flatMap(marksFor)).toEqual([{ seat:0, kind:'start' }]);
  expect(start.state.turnSubState.actor).toBe(3);
});

it('同一组三张 A 按规则分别标记解烧者或烧漏者', () => {
  const answer = (branch:'broken'|'failed') => burnStory(branch)[4].events.flatMap(marksFor);
  expect(answer('broken')).toEqual([{ seat:3, kind:'broken' }]);
  expect(answer('failed')).toEqual([{ seat:0, kind:'fail' }]);
});

it('头科与烧成合并，反烧、开点与抓闷各有其人', () => {
  const end = burnStory('success')[6];
  expect(seatInk(end.events.flatMap(marksFor),0)).toEqual({ main:'head',seal:'burn' });
  expect(marksFor({type:'MEN_EXECUTED',bySeat:2,victim:3})).toEqual([{seat:2,kind:'trap'},{seat:3,kind:'trapped'}]);
  expect(marksFor({type:'BURN_STARTED',counter:true,burner:4,target:5})).toEqual([{seat:4,kind:'counter'}]);
  expect(marksFor({type:'POINT_OPENED',seat:2})).toEqual([{seat:2,kind:'point'}]);
});

it('战报只把已确认的烧成追溯到起烧那手，旧谱和解烧不合成获胜叙述', () => {
  const frames = burnStory('success');
  const game = {
    viewer:0, players:frames[0].state.seats.map(p => ({nickname:p.nickname})),
    settlement:{ rankings:[{seat:0,finishRank:1}] },
    steps:frames.map(({events,state},i) => ({
      seat: i === 0 ? 4 : frames[i-1].state.turnSubState.actor, events,
      cards:events.some(e => e.type === 'CARDS_PLAYED') ? projectStateForSeat(state,0,null).currentTrick.lastPlay?.cards ?? [] : [],
    })),
  } as ReplayView;
  expect(keyMoment(game)).toMatchObject({index:4,text:'我用K×3烧鲁班，烧成夺头科'});
  expect(keyMoment({...game,partial:true})).toBeUndefined();
  expect(keyMoment({...game,steps:game.steps.slice(0,4)})).toBeUndefined();
  game.steps[4].events = burnStory('broken')[4].events;
  expect(keyMoment({...game,steps:game.steps.slice(0,5)})).toMatchObject({index:5,text:'吕雉 解烧'});
});

it('十二张人物牌都能定位，明湖亭 Q 显示李清照', () => {
  expect(new Set(portraits.map(p => p.rank + p.suit)).size).toBe(12);
  const cards = projectStateForSeat(burnStory('success')[1].state,0,null).currentTrick.lastPlay!.cards;
  expect(portraits[portraitIndex(cards.filter(c => c.suit === 'C'))].name).toBe('李清照');
});

it('反烧等鲁班出牌后才落印，行动权随即交给秦琼', () => {
  const frames = burnStory('counter');
  const ask = frames[4];
  expect(ask.state.turnSubState).toMatchObject({ kind:'BURN_WINDOW', actor:5 });
  expect(ask.events.flatMap(marksFor)).toEqual([]);
  const reply = frames[5];
  expect(reply.events).toContainEqual({ type:'BURN_STARTED', burner:5, target:0, counter:true });
  expect(reply.events.flatMap(marksFor)).toEqual([{ seat:5, kind:'counter' }]);
  expect(reply.state.turnSubState).toMatchObject({ kind:'GOUJI_OPPONENT', actor:2 });
  expect(reply.state.seats[0].burningActive).toBe(false);
});
