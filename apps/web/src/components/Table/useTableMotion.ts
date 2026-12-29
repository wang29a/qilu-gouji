import { useGameStore } from '../../store/useGameStore.js';
import type { PlayerTableView } from '@gouji/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { lookupPlayedHandOrigin, type CardPoint } from './handMotionOrigin.js';

function elementCenter(el: Element): CardPoint {
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function unwrapAngle(next: number, prev: number | null): number {
  if (prev === null) return next;
  let adjusted = next;
  while (adjusted - prev > Math.PI) adjusted -= Math.PI * 2;
  while (adjusted - prev < -Math.PI) adjusted += Math.PI * 2;
  return adjusted;
}

// Continuous ballistic arc with a single deceleration curve and subtle multi-card fan spread.
function flyCards(origin: CardPoint, row: HTMLElement, target: DOMRect) {
  const x = origin.x - target.left - target.width / 2;
  const y = origin.y - target.top - target.height / 2;
  const burn = row.dataset.play === 'burn';
  const tilt = Math.sign(x) * (burn ? 12 : 5.5);
  const lift = Math.min(target.height * 0.28, 30);
  const duration = burn ? 460 : 350;
  const pose = (t: number, z: number, pitch: number, scale: number) =>
    `perspective(860px) translate3d(${x * t}px, ${y * t - z}px, 0) rotateZ(${tilt * t}deg) rotateX(${pitch}deg) scale(${scale})`;

  const flight = row.animate(
    [
      { transform: pose(1, 0, 18, 0.56), opacity: 0 },
      { transform: pose(0.62, lift * 0.85, 10, 0.88), opacity: 1, offset: 0.18 },
      { transform: pose(0.10, lift * 0.28, -2, burn ? 1.055 : 1.018), opacity: 1, offset: 0.58 },
      { transform: 'perspective(860px) translate3d(0px, 0px, 0px) rotateZ(0deg) rotateX(0deg) scale(1)', opacity: 1 },
    ],
    { id: 'card-flight', duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
  );

  const fan: Animation[] = [];
  const count = Math.min(row.children.length, 8);
  if (count > 1) {
    for (let i = 1; i < count; i++) {
      const card = row.children[i] as HTMLElement | undefined;
      if (!card?.animate) continue;
      const spread = (i - (count - 1) / 2) * 1.1;
      const shift = -Math.min(i, 4) * 6;
      fan.push(
        card.animate(
          [
            { transform: `translate3d(${shift}px, 0, 0) rotate(${spread}deg)` },
            { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
          ],
          {
            id: 'card-fan',
            duration: 280,
            delay: 35 + i * 14,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          }
        )
      );
    }
  }

  for (const animation of [flight, ...fan]) animation.playbackRate = useGameStore.getState().preferences.animationRate;
  return { flight, fan };
}

export function useTableMotion(view: PlayerTableView, seq: number, motion: boolean) {
  const table = useRef<HTMLElement>(null);
  const { matchId, phase, turnSubState: { actor } } = view;
  const paused = !!view.soloPause?.paused;
  const fast = (view.watchSpeed ?? 1) !== 1;
  const [releasing, setReleasing] = useState(false);
  const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
  const owner = last?.seat;
  const cardId = last?.cards[0]?.id;
  const previous = useRef({ matchId, actor, seq, cardId });
  const prevAngle = useRef<number | null>(null);

  const aimArrowNow = (felt: HTMLElement) => {
    const arrow = felt.querySelector<SVGSVGElement>('.play-owner svg');
    const seat = felt.querySelector<HTMLElement>('.player-seat[data-played=true]');
    const portrait = seat?.querySelector<HTMLElement>('.avatar');
    if (!arrow || !portrait) {
      prevAngle.current = null;
      return;
    }
    const from = arrow.getBoundingClientRect();
    const to = portrait.getBoundingClientRect();
    const dx = to.left + to.width / 2 - from.left - from.width / 2;
    const dy = to.top + to.height / 2 - from.top - from.height / 2;
    const next = unwrapAngle(Math.atan2(dx, -dy), prevAngle.current);
    prevAngle.current = next;
    arrow.style.rotate = `${next}rad`;
    if (arrow.dataset.ready !== 'true') {
      arrow.dataset.ready = 'true';
    }
  };

  // Single persistent ResizeObserver for the lifetime of the table; avoids per-move teardown thrash.
  useLayoutEffect(() => {
    const felt = table.current;
    if (!felt) return;
    let first = true;
    const resize = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      aimArrowNow(felt);
    });
    resize.observe(felt);
    const onSeatEnd = (e: TransitionEvent) => {
      if (e.propertyName === 'translate' && (e.target as HTMLElement | null)?.classList.contains('player-seat')) {
        aimArrowNow(felt);
      }
    };
    felt.addEventListener('transitionend', onSeatEnd);
    return () => {
      resize.disconnect();
      felt.removeEventListener('transitionend', onSeatEnd);
    };
  }, []);

  useLayoutEffect(() => {
    setReleasing(false);
    const before = previous.current;
    previous.current = { matchId, actor, seq, cardId };

    const felt = table.current;
    if (!felt) return;

    // Batch all geometry reads BEFORE any style/animation writes to avoid forced synchronous layouts.
    const arrow = felt.querySelector<SVGSVGElement>('.play-owner svg');
    const playedSeatEl = felt.querySelector<HTMLElement>('.player-seat[data-played=true]');
    const playedPortrait = playedSeatEl?.querySelector<HTMLElement>('.avatar');
    const arrowRect = arrow && playedPortrait ? arrow.getBoundingClientRect() : null;
    const portraitRect = arrow && playedPortrait ? playedPortrait.getBoundingClientRect() : null;

    const canAnimate =
      motion &&
      before.matchId === matchId &&
      before.seq + 1 === seq &&
      before.actor !== null &&
      phase === 'PLAYING' &&
      !paused &&
      !fast &&
      !document.hidden &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const played = owner !== undefined && cardId !== before.cardId;
    const moveSeat = played ? owner : before.actor;
    const offset = moveSeat !== null ? (moveSeat - view.viewerSeat + 6) % 6 : -1;
    const source = offset >= 0 ? felt.querySelector<HTMLElement>(`[data-seat="${offset}"]`) : null;
    const row = canAnimate && played && source ? felt.querySelector<HTMLElement>('.trick-cards') : null;
    const rowRect = row ? row.getBoundingClientRect() : null;

    let originPoint: CardPoint | null = null;
    if (canAnimate && played && source && row && rowRect) {
      if (moveSeat === view.viewerSeat && last) {
        originPoint = lookupPlayedHandOrigin(matchId, last.cards.map(c => c.id));
        if (!originPoint) {
          const rack = felt.closest('.table-layout')?.querySelector('.hand-rack');
          if (rack) originPoint = elementCenter(rack);
        }
      }
      if (!originPoint) {
        const avatar = source.querySelector<HTMLElement>('.avatar');
        originPoint = elementCenter(avatar?.offsetWidth ? avatar : source);
      }
    }

    // Now perform writes: first aim the colophon arrow, then start Web Animations.
    if (arrow && arrowRect && portraitRect) {
      const dx = portraitRect.left + portraitRect.width / 2 - arrowRect.left - arrowRect.width / 2;
      const dy = portraitRect.top + portraitRect.height / 2 - arrowRect.top - arrowRect.height / 2;
      const next = unwrapAngle(Math.atan2(dx, -dy), prevAngle.current);
      prevAngle.current = next;
      arrow.style.rotate = `${next}rad`;
      if (arrow.dataset.ready !== 'true') {
        arrow.dataset.ready = 'true';
      }
    } else if (!arrow) {
      prevAngle.current = null;
    }

    if (!canAnimate || !source) return;

    if (played && row && rowRect && originPoint) {
      const { flight, fan } = flyCards(originPoint, row, rowRect);
      // Keep the spotlight on the hand in flight. A faster subsequent
      // action supersedes this animation without delaying any game input.
      setReleasing(true);
      flight.onfinish = () => setReleasing(false);
      return () => {
        flight.cancel();
        for (const anim of fan) anim.cancel();
      };
    } else if (!played && actor !== before.actor) {
      const pass = source.querySelector('.pass-mark')?.animate(
        [
          { transform: 'translate3d(0, 7px, 0) scale(0.88)', opacity: 0, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          { transform: 'translate3d(0, -2px, 0) scale(1.03)', opacity: 1, offset: 0.24, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' },
          { transform: 'translate3d(0, -3px, 0) scale(1)', opacity: 1, offset: 0.72, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
          { transform: 'translate3d(0, -9px, 0) scale(0.97)', opacity: 0 },
        ],
        { id: 'pass-mark', duration: 600 / useGameStore.getState().preferences.animationRate }
      );
      return () => pass?.cancel();
    }
  }, [matchId, phase, actor, owner, view.viewerSeat, seq, cardId, paused, fast, motion]);

  return { table, releasing };
}
