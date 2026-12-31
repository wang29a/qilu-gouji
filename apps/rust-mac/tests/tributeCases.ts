import { actor, advance, deal, defaults, type Match } from '../src/match.js';

// Play out a complete first round, then stop before the player hands
// back a card each to Qin Qiong and Tang Sai'er. No synthetic debts.
export function returnCheckpoint() {
  const first=deal(defaults,undefined,42);
  while (!first.state.settlement && first.seq<1200) advance(first);
  const next=deal(first.settings,first,1);
  while (next.seq<12 && (next.state.phase==='TRIBUTING' ||
    (next.state.phase==='RETURNING_TRIB' && actor(next.state)!==0))) advance(next);
  if(next.state.phase!=='RETURNING_TRIB' || actor(next.state)!==0) throw Error('未进入多家还贡');
  return next;
}

export function paymentCheckpoint(first:Match) {
  const next=deal(first.settings,first,94);
  advance(next);
  if(next.state.phase!=='TRIBUTING' || actor(next.state)!==0) throw Error('未进入多家进贡');
  return next;
}
