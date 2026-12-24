import { ALL_RANKS_DESC, type Card, type Rank } from '@gouji/shared';
import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { CardTile } from './CardTile.js';

export function groupCards(hand: Card[]) {
  const map = new Map<Rank, Card[]>();
  for (const c of hand) {
    const list = map.get(c.rank);
    if (list) list.push(c);
    else map.set(c.rank, [c]);
  }
  return ALL_RANKS_DESC.map((rank) => ({
    rank,
    cards: map.get(rank) ?? [],
  })).filter((col) => col.cards.length > 0);
}

// Keep ranks together and balance whole groups across at most three rows.
function splitHand<T extends { cards: Card[] }>(columns: T[], count: number, portrait: boolean, capacity: number) {
  return splitRows(columns, Math.min(columns.length, portrait ? 3 : 2, Math.ceil(count / capacity)));
}

function splitRows<T extends { cards: Card[] }>(columns: T[], lines: number): T[][] {
  const count = columns.reduce((sum, col) => sum + col.cards.length, 0);
  if (lines <= 1) return [columns];
  let split = 1;
  let left = 0;
  let best = Infinity;
  for (let i = 0; i <= columns.length - lines; i++) {
    left += columns[i]!.cards.length;
    const distance = Math.abs(count / lines - left);
    if (distance < best) {
      best = distance;
      split = i + 1;
    }
  }
  const rest = columns.slice(split);
  return [columns.slice(0, split), ...splitRows(rest, lines - 1)];
}

// Use the densest row to keep all corners and steps uniform within a hand.
export function arrangeHand<T extends { cards: Card[] }>(
  columns: T[], count: number, portrait: boolean, large: boolean, capacity = portrait ? 12 : 17
) {
  const rankExtra = 0.32;
  const rows = large ? splitHand(columns, count, portrait, capacity) : [];
  const slots = rows.map(groups => groups.reduce((total, group) => total + group.cards.length + rankExtra, 0));
  const rackStyle = large ? {
    '--extra': rankExtra,
    '--max-slots': Math.max(1, ...slots),
  } as CSSProperties : undefined;
  return { rows, rackStyle };
}

export function RankCards({ cards, large, disabled, selected, onPick }: {
  cards: Card[]; large: boolean; disabled: boolean; selected?: Set<number>; onPick?: (card: Card) => void;
}) {
  return (
    <div className="rank-cards flex flex-col items-center">
      {cards.map((card, idx) => (
        <div key={card.id} data-card={card.id} style={{ zIndex: idx + 1 }}>
          <CardTile card={card} large={large} disabled={disabled} selected={selected?.has(card.id)}
            onClick={onPick && (() => onPick(card))} />
        </div>
      ))}
    </div>
  );
}

export function SpectatorHand({ cards, selected, onPick }: {
  cards: Card[]; selected?: Set<number>; onPick?: (card: Card) => void;
}) {
  const rack = useRef<HTMLDivElement>(null);
  const spacing = selected ? 26 : 17;
  const [capacity, setCapacity] = useState(17);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCapacity(Math.max(8, Math.floor(entry.contentRect.width / spacing)));
    });
    observer.observe(rack.current!);
    return () => observer.disconnect();
  }, [spacing]);
  const { rows, rackStyle } = arrangeHand(groupCards(cards), cards.length, true, true, capacity);
  return (
    <div ref={rack} className="watch-cards" style={rackStyle}>
      {rows.map((groups, i) => (
        <div className="hand-row" key={i}>
          {groups.map(({ rank, cards }) => (
            <div key={rank} className="hand-column shrink-0 flex flex-col" data-rank={rank}>
              <RankCards cards={cards} large disabled={!onPick} selected={selected} onPick={onPick} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
