import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';

// Both hosts play the same actions. Start from an actual deal so no private
// hand needs to be checked in or injected into the live table.
export async function panelSample() {
  const { actor, viewFor, advance, deal } = await tsImport('../../rust-mac/src/match.ts',import.meta.url);
  const { applyAction, isPublicForcedPass } = await tsImport('../../../packages/engine/src/index.ts',import.meta.url);
  const { ReplayRecorder } = await tsImport('../../server/src/room/ReplayRecorder.ts',import.meta.url);
  const { coverRound } = await tsImport('../../rust-mac/tests/cover.ts',import.meta.url);
  const { paymentCheckpoint,returnCheckpoint } = await tsImport('../../rust-mac/tests/tributeCases.ts',import.meta.url);
  const { burnCheckpoint, longExchange, liveExchange } = await tsImport('../../rust-mac/tests/interruption.ts',import.meta.url);
  const duel=longExchange();
  const live=liveExchange(),opening=liveExchange(true);
  const burn = burnCheckpoint().match;
  const { hand, last, match } = coverRound();
  const { settings } = match;
  const exempt=deal(settings,match,8);
  assert.ok(exempt.state.antiTribute?.length);
  const paying=paymentCheckpoint(match);
  const returning=returnCheckpoint();
  assert.equal(actor(paying.state),0);
  assert.equal(paying.state.phase,'TRIBUTING');
  const paid=structuredClone(paying);
  while(paid.state.phase!=='PLAYING' && paid.seq<20) advance(paid);
  assert.equal(paid.state.tributeRecords.length,5);
  assert.notEqual(actor(last.state),0);
  const end = { ...viewFor(match),series:match.series };
  assert.equal(end.moment?.kind,'护三','固定牌例已变化，请复查本轮演出');
  assert.ok(!viewFor(hand).moment && !viewFor(last).moment, '不得提前展示结算信息');

  let game;
  const { avatars } = match;
  let state = match.tape.start;
  const seats = state.seats.map((s,i) => ({ ...s, avatar:avatars[i] }));
  const recorder = new ReplayRecorder({saveReplay(data) { game = { ...data,viewer:0 }; }},'明湖',settings.level,seats,settings.series);
  for (const action of match.tape.actions) {
    const seat = actor(state);
    const step = applyAction(state,seat,action);
    recorder.record(state,seat,action,step.events,isPublicForcedPass(state));
    state = step.state;
  }
  recorder.close(state);
  assert.deepEqual(game.settlement,end.settlement);
  const ids = end.moment.cards.map(c=>c.id).sort();
  const index = game.steps.findIndex(step=>step.seat === end.moment.seat && step.kind === 'PLAY_CARDS'
    && JSON.stringify(step.cards.map(c=>c.id).sort()) === JSON.stringify(ids));
  assert.ok(index >= 0);
  return { hand, last, burn, duel, long:viewFor(duel), live,opening,current:viewFor(live),first:viewFor(opening),
    paying, paid, returning, repayment:viewFor(returning),
    exempt, exemption:viewFor(exempt), receipt:viewFor(paid), payment:viewFor(paying), prompt:viewFor(burn), game, index, avatars, peek:viewFor(hand), before:viewFor(last), end };
}

export const panelThemes = [
  {name:'day', scene:'minghu', paper:'scene', dark:false},
  {name:'night', scene:'taishan', paper:'scene', dark:true},
  {name:'xuan', scene:'taishan', paper:'xuan', dark:false},
  {name:'ink', scene:'minghu', paper:'ink', dark:true},
];

// Evaluated in the page for buttons with opaque fills.
export function buttonContrast(buttons) {
  function light(color) {
    const rgb=color.match(/[\d.]+/g).slice(0,3).map(v=>+v/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  }
  return buttons.map(b=>{
    const {color,backgroundColor}=getComputedStyle(b);
    const a=light(color), c=light(backgroundColor);
    return (Math.max(a,c)+.05)/(Math.min(a,c)+.05);
  });
}
