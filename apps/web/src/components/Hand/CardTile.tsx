import { RANK_DISPLAY, type Card } from '@gouji/shared';
import { memo } from 'react';

import { SuitMark } from './SuitMark.js';

interface CardTileProps {
  card: Card;
  selected?: boolean;
  mini?: boolean;
  large?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export const CardIndex = memo(function CardIndex({ card }: { card: Card }) {
  return (
    <span className="card-index">
      {card.suit ? (
        <>
          <span>{RANK_DISPLAY[card.rank]}</span>
          <SuitMark suit={card.suit} />
        </>
      ) : <b className="joker-mark">{RANK_DISPLAY[card.rank]}</b>}
    </span>
  );
}, (a, b) => a.card.rank === b.card.rank && a.card.suit === b.card.suit);

export function CardTile({ card, selected = false, mini = false, large = false, disabled, onClick }: CardTileProps) {
  const { suit, rank } = card;
  const index = <CardIndex card={card} />;
  if (mini) {
    return (
      <div className="qilu-card illustrated" data-rank={rank} data-suit={suit}>
        {index}
        {suit && rank !== 'J' && rank !== 'Q' && rank !== 'K' && (
          <span className="center-suit" aria-hidden="true">
            <SuitMark suit={suit} />
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      data-rank={rank}
      data-suit={suit}
      className={`qilu-card relative flex w-10 select-none rounded-lg border sm:w-12 ${
        large
          ? 'illustrated'
          : `small-face transition-transform duration-150 ${selected ? '-translate-y-1.5 ring-2 ring-amber-400' : 'hover:-translate-y-1'}`
      }`}
    >
      {index}
    </button>
  );
}
