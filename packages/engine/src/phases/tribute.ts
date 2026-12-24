import {
  sortCardsDesc,
  sortCardsAsc,
  type RuleConfig,
  type BuyThreeRecord,
  type Card,
  type PublicGameEvent,
  type PlayerTableView,
  type Rank,
  type SeatIndex,
  type TributeRequirement,
} from '@gouji/shared';
import { dealSixHands } from '../deck.js';
import { checkSeatAntiTribute } from '../gouji.js';
import { cloneState, opponentOf, teamOf, type GameState, type PendingTributeState } from '../state.js';

function getBuyCandidateSeats(buyer: SeatIndex, order: ('opponent' | 'teammate' | 'clockwise')[]): SeatIndex[] {
  const result: SeatIndex[] = [];
  const add = (s: SeatIndex) => {
    if (s !== buyer && !result.includes(s)) result.push(s);
  };

  for (const mode of order) {
    if (mode === 'opponent') {
      add(opponentOf(buyer));
    } else if (mode === 'teammate') {
      for (let i = 1; i < 6; i++) {
        const s = ((buyer + i) % 6) as SeatIndex;
        if (teamOf(s) === teamOf(buyer)) add(s);
      }
    } else if (mode === 'clockwise') {
      for (let i = 1; i < 6; i++) {
        add(((buyer + i) % 6) as SeatIndex);
      }
    }
  }
  return result;
}

export function resolveBuyThree(inputState: GameState): {
  state: GameState;
  events: PublicGameEvent[];
} {
  let state = cloneState(inputState);
  const events: PublicGameEvent[] = [];

  if (!state.rules.bieSan.enabled || !state.rules.bieSan.autoBuyThree) {
    return { state, events };
  }

  let attempts = 0;
  while (attempts < 5) {
    const records: BuyThreeRecord[] = [];
    let needsRedeal = false;

    for (let s = 0; s < 6; s++) {
      const seat = s as SeatIndex;
      const buyer = state.seats[seat];
      const hasThree = buyer.hand.some((c) => c.rank === '3');
      if (hasThree) continue;

      // In the six-three variant, allies give a spare three for free. Swap
      // back the smallest ordinary card so all six hands stay equal in size.
      if (state.rules.bieSan.sixThrees) {
        const ally = state.seats.find(s => s.team === buyer.team && s.hand.filter(c => c.rank === '3').length > 1);
        const spare = ally?.hand.find(c => c.rank === '3');
        const low = sortCardsAsc(buyer.hand).find(c => c.rank !== '4' && !isTributeRank(c.rank));
        if (ally && spare && low) {
          ally.hand = sortCardsDesc([...ally.hand.filter(c => c.id !== spare.id), low]);
          buyer.hand = sortCardsDesc([...buyer.hand.filter(c => c.id !== low.id), spare]);
          records.push({ buyer: seat, seller: ally.seat, paidCard: null, receivedThree: spare, exempted: false });
          continue;
        }
      }

      // 买三只认一张钱（2）。大小王可进贡，不能代付。
      const paidCard = buyer.hand.find(c => c.rank === '2');

      if (!paidCard) {
        if (state.rules.bieSan.sixThrees) {
          needsRedeal = true;
          break;
        }
        buyer.exemptBieSan = true;
        records.push({
          buyer: seat,
          seller: null,
          paidCard: null,
          receivedThree: null,
          exempted: true,
        });
        continue;
      }

      const candidates = getBuyCandidateSeats(seat, state.rules.bieSan.buyTargetOrder);
      let sellerSeat: SeatIndex | null = null;
      let threeCard: Card | undefined;

      for (const cSeat of candidates) {
        const candidate = state.seats[cSeat];
        const threes = candidate.hand.filter((c) => c.rank === '3');
        if (threes.length >= 2) {
          sellerSeat = cSeat;
          threeCard = threes[0];
          break;
        }
      }

      if (sellerSeat === null || !threeCard) {
        if (state.rules.bieSan.sixThrees || (state.rules.bieSan.noThreeFallback === 'redealt' && attempts < 4)) {
          needsRedeal = true;
          break;
        }
        buyer.exemptBieSan = true;
        records.push({
          buyer: seat,
          seller: null,
          paidCard: null,
          receivedThree: null,
          exempted: true,
        });
        continue;
      }

      // Execute swap
      const seller = state.seats[sellerSeat];
      buyer.hand = sortCardsDesc([
        ...buyer.hand.filter((c) => c.id !== paidCard.id),
        threeCard,
      ]);
      seller.hand = sortCardsDesc([
        ...seller.hand.filter((c) => c.id !== threeCard!.id),
        paidCard,
      ]);

      records.push({
        buyer: seat,
        seller: sellerSeat,
        paidCard,
        receivedThree: threeCard,
        exempted: false,
      });
    }

    if (needsRedeal) {
      attempts++;
      state.seed += 1;
      const hands = dealSixHands(state.rules, state.seed, attempts >= 4);
      for (let s = 0; s < 6; s++) {
        state.seats[s].hand = hands[s];
        state.seats[s].exemptBieSan = false;
      }
      continue;
    }

    state.buyThreeRecords = records;
    if (records.length > 0) {
      events.push({ type: 'BUY_THREE_SUMMARY', records });
    }
    break;
  }

  return { state, events };
}

const priority: Record<TributeRequirement['reason'], number> = { DIAN:0, SHAO:1, MEN:2, LUO:3 };

export function tributeOrder(a: TributeRequirement, b: TributeRequirement): number {
  return priority[a.reason] - priority[b.reason];
}

export function isTributeRank(rank: Rank): boolean {
  return rank === 'BJ' || rank === 'SJ' || rank === '2';
}

export function tributePayment(hand: readonly Card[], count: number): Card[] {
  return sortCardsDesc(hand.filter(c => isTributeRank(c.rank))).slice(0, count);
}

export function suggestedTribute(view: PlayerTableView): Card[] {
  const count = view.pendingTributes.reduce((n, t) =>
    t.fromSeat === view.viewerSeat ? n + t.count - t.submittedCount : n, 0);
  return tributePayment(view.myHand, count);
}

export function initTributePhase(
  inputState: GameState,
  rawTributes: TributeRequirement[]
): { state: GameState; events: PublicGameEvent[] } {
  const state = cloneState(inputState);
  const events: PublicGameEvent[] = [];
  const valid = state.rules.tribute.enabled
    ? rawTributes.filter(t => t.fromSeat !== t.toSeat && t.count > 0).sort(tributeOrder)
    : [];

  // Only the hand *after* buying threes funds these obligations. Each payer
  // has a separate budget. Incoming tributes never replenish that budget.
  const payers = new Set(valid.map(t => t.fromSeat));
  const antiSeats = [...payers].filter(s => checkSeatAntiTribute(state.seats[s].hand, state.rules));
  const pending: PendingTributeState[] = [];
  if (antiSeats.length) {
    state.firstLeadSeat = antiSeats[0]!;
    events.push({ type: 'ANTI_TRIBUTE_TRIGGERED', seats: antiSeats });
  } else {
    const left = state.seats.map(s => s.hand.filter(c => isTributeRank(c.rank)).length);
    for (const t of valid) {
      const count = Math.min(t.count, left[t.fromSeat]!);
      if (!count) continue;
      left[t.fromSeat] -= count;
      pending.push({ ...t, count, submittedCards: [], returnedCards: [] });
    }
  }

  state.pendingTributes = pending;
  state.phase = pending.length ? 'TRIBUTING' : 'PLAYING';
  state.turnSubState = { kind: 'LEAD', actor: state.firstLeadSeat, mustHangJoker: false };
  return { state, events };
}

export function applySubmitTribute(
  inputState: GameState,
  seat: SeatIndex,
  cardIds: number[]
): { state: GameState; events: PublicGameEvent[] } {
  if (inputState.phase !== 'TRIBUTING') {
    throw new Error('当前不在进贡阶段');
  }

  const state = cloneState(inputState);
  const events: PublicGameEvent[] = [];
  const player = state.seats[seat];

  const myPending = state.pendingTributes.filter(
    (t) => t.fromSeat === seat && t.submittedCards.length < t.count
  );
  if (myPending.length === 0) {
    throw new Error('你当前无需进贡');
  }

  const neededTotal = myPending.reduce((acc, t) => acc + (t.count - t.submittedCards.length), 0);
  if (cardIds.length !== neededTotal) {
    throw new Error(`需要进贡 ${neededTotal} 张牌`);
  }

  const uniqueIds = new Set(cardIds);
  if (uniqueIds.size !== cardIds.length) {
    throw new Error('进贡牌不能重复');
  }

  const handMap = new Map(player.hand.map((c) => [c.id, c]));
  const selected: Card[] = [];
  for (const id of cardIds) {
    const c = handMap.get(id);
    if (!c) throw new Error('手牌中不包含选中的牌');
    selected.push(c);
  }

  // Compare the entire rank multiset. Checking only the cutoff allows
  // paying two twos while keeping a joker. Equal suits/copies are fungible.
  const required = tributePayment(player.hand, neededTotal);
  const payment = sortCardsDesc(selected);
  if (required.length !== neededTotal || payment.some((card, i) => card.rank !== required[i]!.rank)) {
    throw new Error('进贡只收大王、小王和 2，须从最大牌开始交');
  }

  // Keep submitted cards in escrow. A receiver may still owe another player.
  player.hand = sortCardsDesc(player.hand.filter((c) => !uniqueIds.has(c.id)));
  let offset = 0;
  for (const item of myPending) {
    const take = item.count - item.submittedCards.length;
    const chunk = payment.slice(offset, offset + take);
    offset += take;
    item.submittedCards.push(...chunk);
  }

  const allSubmitted = state.pendingTributes.every((t) => t.submittedCards.length === t.count);
  if (allSubmitted) {
    for (const item of state.pendingTributes) {
      const receiver = state.seats[item.toSeat];
      receiver.hand = sortCardsDesc([...receiver.hand, ...item.submittedCards]);
    }
    state.phase = 'RETURNING_TRIB';
  }

  return { state, events };
}

export function returnableCards(hand: Card[], rules: RuleConfig, exempt: boolean): Card[] {
  let keepThree = rules.bieSan.sixThrees || (rules.bieSan.enabled && !exempt);
  return sortCardsAsc(hand).filter(c => {
    if (c.rank === '4' && rules.deckMode === 'single4') return false;
    if (keepThree && c.rank === '3') {
      keepThree = false;
      return false;
    }
    return true;
  });
}

export function applyReturnTribute(
  inputState: GameState,
  seat: SeatIndex,
  cardIds: number[]
): { state: GameState; events: PublicGameEvent[] } {
  if (inputState.phase !== 'RETURNING_TRIB') {
    throw new Error('当前不在还贡阶段');
  }

  const state = cloneState(inputState);
  const events: PublicGameEvent[] = [];
  const player = state.seats[seat];

  const myPending = state.pendingTributes.filter(
    (t) => t.toSeat === seat && t.returnedCards.length < t.count
  );
  if (myPending.length === 0) {
    throw new Error('你当前无需还贡');
  }

  const neededTotal = myPending.reduce((acc, t) => acc + (t.count - t.returnedCards.length), 0);
  if (cardIds.length !== neededTotal) {
    throw new Error(`需要还贡 ${neededTotal} 张牌`);
  }

  const uniqueIds = new Set(cardIds);
  if (uniqueIds.size !== cardIds.length) {
    throw new Error('还贡牌不能重复');
  }

  const handMap = new Map(player.hand.map((c) => [c.id, c]));
  const selected: Card[] = [];
  for (const id of cardIds) {
    const c = handMap.get(id);
    if (!c) throw new Error('手牌中不包含选中的牌');
    selected.push(c);
  }

  if (state.rules.deckMode === 'single4' && selected.some(c => c.rank === '4')) {
    throw new Error('每人一张 4，不能用 4 还贡');
  }

  // If bieSan is enabled and player is not exempt, ensure player still keeps at least one 3
  const remaining = player.hand.filter((c) => !uniqueIds.has(c.id));
  if (state.rules.bieSan.sixThrees || (state.rules.bieSan.enabled && !player.exemptBieSan)) {
    if (!remaining.some((c) => c.rank === '3')) {
      throw new Error('还贡后手中必须至少保留一张 3');
    }
  }

  player.hand = sortCardsDesc(remaining);
  let offset = 0;
  for (const item of myPending) {
    const take = item.count - item.returnedCards.length;
    const chunk = selected.slice(offset, offset + take);
    offset += take;
    item.returnedCards.push(...chunk);
  }

  if (state.pendingTributes.some(t => t.returnedCards.length < t.count)) return { state, events };
  // Settle returns in debt order too, independent of arrival order.
  for (const item of state.pendingTributes) {
    const giver = state.seats[item.fromSeat];
    giver.hand = sortCardsDesc([...giver.hand, ...item.returnedCards]);

    state.tributeRecords.push({
      fromSeat: item.fromSeat,
      toSeat: item.toSeat,
      reason: item.reason,
      tributeCards: item.submittedCards,
      returnCards: item.returnedCards,
    });
    events.push({
      type: 'TRIBUTE_EXCHANGED',
      fromSeat: item.fromSeat,
      toSeat: item.toSeat,
      count: item.count,
    });
  }

  state.pendingTributes = [];
  state.phase = 'PLAYING';
  state.turnSubState = {
    kind: 'LEAD',
    actor: state.firstLeadSeat,
    mustHangJoker: false,
  };

  return { state, events };
}
