import { useLayoutEffect, useRef, useState } from 'react';

function center(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

const travelMs = 510;
const spreadMs = 410;

export function OpeningDeal() {
  const layer = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);

  useLayoutEffect(() => {
    const deck = layer.current;
    const layout = deck?.closest('.table-layout');
    const rack = layout?.querySelector('.hand-rack');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!deck || !layout || !rack || !deck.animate || motion.matches || document.hidden) return;

    // Read the final layout once. Only backs fly to the other seats.
    const origin = center(deck);
    const hand = center(rack);
    const cards = Array.from(rack.querySelectorAll('[data-card]'), card => ({ card, ...center(card) }));
    if (!cards.length) return;
    const seats = Array.from(deck.children, (back, i) => {
      const target = layout.querySelector(`[data-seat="${i}"] .avatar`);
      return { back, ...(i && target ? center(target) : hand) };
    });
    const flights = seats.map(({ back, x, y }, i) => {
      const dx = x - origin.x;
      const dy = y - origin.y;
      const tilt = Math.sign(dx) * 14;
      return back.animate([
        { transform: `translateY(${i}px) rotate(${i * 2 - 5}deg) scale(.83)`, opacity: 0 },
        { transform: 'translateY(0) rotate(0deg) scale(1)', opacity: 1, offset: .19 },
        { transform: `translate(${dx * .58}px, ${dy * .52 - 12}px) rotate(${tilt}deg) scale(.95)`, opacity: 1, offset: .60 },
        { transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(${i ? .42 : .86})`, opacity: 0 },
      ], { id: 'deal-back', duration: travelMs, delay: i * 19, easing: 'ease-in-out' });
    });

    // Every face is already mounted. Spread the entire hand on the same frame,
    // independently of deck count, without moving the selectable buttons in layout.
    const spread = cards.map(({ card, x, y }) => card.animate([
      { transform: `translate(${hand.x - x}px, ${hand.y - y}px) scale(.75)`, opacity: 0 },
      { opacity: 1, offset: .16 },
      { transform: `translate(${(hand.x - x) * .36}px, ${(hand.y - y) * .45 - 6}px) scale(.95)`, offset: .5 },
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    ], {
      id: 'deal-hand', delay: travelMs - 100, duration: spreadMs,
      easing: 'cubic-bezier(.26,.66,.32,1)', fill: 'backwards',
    }));

    const finish = () => setDone(true);
    const controller = new AbortController();
    const options = { signal: controller.signal };
    spread[0]!.onfinish = finish;
    window.addEventListener('pointerdown', finish, { ...options, capture: true });
    window.addEventListener('keydown', finish, options);
    window.addEventListener('resize', finish, options);
    document.addEventListener('visibilitychange', finish, options);
    motion.addEventListener('change', finish, options);
    return () => {
      controller.abort();
      for (const animation of [...flights, ...spread]) animation.cancel();
    };
  }, [done]);

  return done ? null : (
    <div ref={layer} className="opening-deal" aria-hidden="true">
      {Array.from({ length: 6 }, (_, seat) => <span key={seat} />)}
    </div>
  );
}
