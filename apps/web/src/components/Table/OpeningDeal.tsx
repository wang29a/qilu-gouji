import { useGameStore } from '../../store/useGameStore.js';
import { useLayoutEffect, useRef, useState } from 'react';

function center(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

const travelMs = 460;
const landMs = 240;
const sweepMs = 940;

export function OpeningDeal({ matchId }: { matchId: string }) {
  const active = useGameStore(s => s.preferences.openingDeal && s.dealMatchId === matchId);
  return active ? <DealAnimation key={matchId} /> : null;
}

function DealAnimation() {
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
        { transform: `translate3d(0, ${i}px, 0) rotate(${i * 2 - 5}deg) scale(.85)`, opacity: 0 },
        { transform: `translate3d(${dx * .14}px, ${dy * .14 - 8}px, 0) rotate(${tilt * .45}deg) scale(1)`, opacity: 1, offset: .14 },
        { transform: `translate3d(${dx * .82}px, ${dy * .80 - 6}px, 0) rotate(${tilt * .8}deg) scale(${i ? .62 : .93})`, opacity: .92, offset: .68 },
        { transform: `translate3d(${dx}px, ${dy}px, 0) rotate(0deg) scale(${i ? .44 : .88})`, opacity: 0 },
      ], { id: 'deal-back', duration: travelMs, delay: i * 22, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    });

    // DOM order follows the rows of the sorted hand. Reserve every slot up
    // front and cap the sweep at under one second even with six decks.
    rack.classList.add('dealing');
    const stepMs = Math.min(28, sweepMs / Math.max(1, cards.length - 1));
    const spread = cards.map((card, i) => card.animate([
      { transform: 'translate3d(34%, -22%, 0) rotate(7deg) scale(.88)', opacity: 0, visibility: 'hidden' },
      { opacity: 1, visibility: 'visible', offset: .24 },
      { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 1, visibility: 'visible' },
    ], {
      id: 'deal-hand', delay: travelMs - 110 + i * stepMs, duration: landMs,
      easing: 'cubic-bezier(0.18, 0.89, 0.32, 1)', fill: 'backwards',
    }));

    for (const animation of [...flights, ...spread]) animation.playbackRate = useGameStore.getState().preferences.animationRate;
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
