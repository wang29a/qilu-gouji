import type { TrickPlayView } from '@gouji/shared';
import { useLayoutEffect, useRef } from 'react';

import { CardIndex } from '../Hand/CardTile.js';

interface TrickHistoryProps {
  history: readonly TrickPlayView[];
  seat: number;
}

export function TrickHistory({ history, seat }: TrickHistoryProps) {
  const list = useRef<HTMLOListElement>(null);
  const plays = history.map((play, index) => ({ play, index })).filter(entry => entry.play.seat === seat);

  // When a seat has many plays, keep its newest hand visible without scrolling the page.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [plays.length]);

  if (!plays.length) return null;
  return (
    <ol ref={list} className="seat-history" aria-label="本轮出牌">
      {plays.map(({ play, index }) => (
        <li key={play.cards[0]!.id} className="history-play"
          data-gouji={play.isGouji}>
          <span className="play-order" title={`本轮第 ${index + 1} 手`}>{index + 1}</span>
          <div className="history-cards">
            {play.cards.map(c => (
              <span key={c.id} data-rank={c.rank} data-suit={c.suit}
                className="qilu-card previous-card">
                <CardIndex card={c} />
              </span>
            ))}
            {play.isGouji && <b>{play.isBurn ? '烧' : '够'}</b>}
          </div>
        </li>
      ))}
    </ol>
  );
}
