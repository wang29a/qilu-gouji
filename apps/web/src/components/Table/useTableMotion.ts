import type { PlayerTableView } from '@gouji/shared';
import { useLayoutEffect, useRef, useState } from 'react';

// Use the actual seat and card positions so the flight also works on narrow tables.
function flyCards(source: HTMLElement, row: HTMLElement) {
  const origin = source.getBoundingClientRect();
  const target = row.getBoundingClientRect();
  const x = origin.left + origin.width / 2 - target.left - target.width / 2;
  const y = origin.top + origin.height / 2 - target.top - target.height / 2;
  const tilt = Math.sign(x) * 10;
  const duration = 560;

  // Move the entire hand together so its indices stay aligned in flight.
  row.animate([
    { transform: `translate(${x}px, ${y}px) rotate(${tilt}deg) scale(.55)`, opacity: 0 },
    { opacity: 1, offset: .17 },
    { transform: `translate(${x * .35}px, ${y * .35 - 16}px) rotate(${tilt * .4}deg) scale(1.08)`, offset: .52 },
    { transform: 'translateY(2px) scale(.97)', offset: .85 },
    { transform: 'none', opacity: 1 },
  ], {
    id: 'card-flight',
    duration,
    easing: 'cubic-bezier(.22,.62,.35,1)',
  });
  return duration;
}

export function useTableMotion(view: PlayerTableView, seq: number) {
  const table = useRef<HTMLElement>(null);
  const { matchId, phase, turnSubState: { actor } } = view;
  const paused = !!view.soloPause?.paused;
  const [releasing, setReleasing] = useState(false);
  const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
  const owner = last?.seat;
  const cardId = last?.cards[0]?.id;
  const previous = useRef({ matchId, actor, seq, cardId });

  useLayoutEffect(() => {
    setReleasing(false);
    const before = previous.current;
    previous.current = { matchId, actor, seq, cardId };

    // A same-sequence sync (e.g. toggling trustee) is not a new move.
    if (!table.current || before.matchId !== matchId || before.seq + 1 !== seq ||
        before.actor === null || phase !== 'PLAYING' || paused || document.hidden ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // The new actor may be responding to someone else, or passing on the same hand.
    const played = owner !== undefined && cardId !== before.cardId;
    const seat = played ? owner : before.actor;
    const offset = (seat - view.viewerSeat + 6) % 6;
    const source = table.current.querySelector<HTMLElement>(`[data-seat="${offset}"]`);
    if (!source) return;

    if (played) {
      const row = table.current.querySelector<HTMLElement>('.trick-cards');
      const avatar = source.querySelector<HTMLElement>('.avatar');
      if (!row) return;
      const flightMs = flyCards(avatar?.offsetWidth ? avatar : source, row);
      // Keep the spotlight on the hand in flight. A faster subsequent
      // action supersedes this animation without delaying any game input.
      setReleasing(true);
      const timer = window.setTimeout(() => setReleasing(false), flightMs);
      return () => window.clearTimeout(timer);
    } else if (actor !== before.actor) {
      source.querySelector('.pass-mark')?.animate([
        { transform: 'translateY(6px) scale(.7)', opacity: 0 },
        { transform: 'translateY(-3px) scale(1.1)', opacity: 1, offset: .18 },
        { transform: 'translateY(-2px)', opacity: 1, offset: .7 },
        { transform: 'translateY(-10px)', opacity: 0 },
      ], { id: 'pass-mark', duration: 840, easing: 'ease-out' });
    }
  }, [matchId, phase, actor, owner, view.viewerSeat, seq, cardId, paused]);

  return { table, releasing };
}
