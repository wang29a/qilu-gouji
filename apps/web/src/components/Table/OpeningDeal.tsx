import { useLayoutEffect, useRef, useState } from 'react';

function center(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

const travelMs = 450;
const landMs = 180;
const sweepMs = 1000;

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
    const cards = Array.from(rack.querySelectorAll('[data-card]'));
    if (!cards.length) return;
    const firstCard = center(cards[0]!);
    const seats = Array.from(deck.children, (back, i) => {
      const target = layout.querySelector(`[data-seat="${i}"] .avatar`);
      return { back, ...(i && target ? center(target) : firstCard) };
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

    // DOM order follows the rows of the sorted hand. Reserve every slot up
    // front and cap the sweep at one second even with six decks.
    rack.classList.add('dealing');
    const stepMs = Math.min(30, sweepMs / Math.max(1, cards.length - 1));
    const spread = cards.map((card, i) => card.animate([
      { transform: 'translate(40%, -30%) rotate(9deg) scale(.86)', opacity: 0, visibility: 'hidden' },
      { opacity: 1, visibility: 'visible', offset: .32 },
      { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1, visibility: 'visible' },
    ], {
      id: 'deal-hand', delay: travelMs - 90 + i * stepMs, duration: landMs,
      easing: 'cubic-bezier(.22,.65,.32,1)', fill: 'backwards',
    }));

    const finish = () => setDone(true);
    const controller = new AbortController();
    const options = { signal: controller.signal };
    spread[spread.length - 1]!.onfinish = finish;
    window.addEventListener('pointerdown', finish, { ...options, capture: true });
    window.addEventListener('keydown', finish, options);
    window.addEventListener('resize', finish, options);
    document.addEventListener('visibilitychange', finish, options);
    motion.addEventListener('change', finish, options);
    return () => {
      controller.abort();
      for (const animation of [...flights, ...spread]) animation.cancel();
      rack.classList.remove('dealing');
    };
  }, [done]);

  return done ? null : (
    <div ref={layer} className="opening-deal" aria-hidden="true">
      {Array.from({ length: 6 }, (_, seat) => <span key={seat} />)}
    </div>
  );
}
