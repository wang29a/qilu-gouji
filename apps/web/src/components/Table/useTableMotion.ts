import type { PlayerTableView } from '@gouji/shared';
import { useLayoutEffect, useRef, useState } from 'react';

// Use the actual seat and card positions so the flight also works on narrow tables.
function flyCards(source: HTMLElement, row: HTMLElement) {
  const origin = source.getBoundingClientRect();
  const target = row.getBoundingClientRect();
  const x = origin.left + origin.width / 2 - target.left - target.width / 2;
  const y = origin.top + origin.height / 2 - target.top - target.height / 2;
  const burn = row.dataset.play === 'burn';
  const tilt = Math.sign(x) * (burn ? 13 : 6);
  const lift = Math.min(target.height * .28, 30);
  const duration = burn ? 480 : 360;
  const pose = (t: number, z: number, pitch: number, scale: number) =>
    `perspective(820px) translate(${x*t}px,${y*t-z}px) rotateZ(${tilt*t}deg) rotateX(${pitch}deg) scale(${scale})`;

  // A quick release, a rising arc, then a short landing. The brush starts at
  // 150 ms and reaches the centre as the burn comes down. Never delay input.
  return row.animate([
    { transform:pose(1, 0, 24, .48), opacity:0, easing:'ease-out' },
    { transform:pose(.48, lift, 12, .92), opacity:1, offset:.3 },
    { transform:pose(.07, lift*.35, -4, burn ? 1.09 : 1.025), offset:.62, easing:'ease-out' },
    { transform:pose(0, -1, 0, .984), offset:.82 },
    { transform:'none', opacity:1 },
  ], { id:'card-flight', duration });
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

  // The badge may sit below or next to the cards. Aim from the arrow itself,
  // even with reduced motion, after a pass, or when the table is resized.
  useLayoutEffect(() => {
    const felt = table.current;
    const arrow = felt?.querySelector<SVGSVGElement>('.play-owner svg');
    const seat = felt?.querySelector<HTMLElement>('.player-seat[data-played=true]');
    const portrait = seat?.querySelector<HTMLElement>('.avatar');
    if (!felt || !arrow || !seat || !portrait) return;

    const aim = () => {
      const from = arrow.getBoundingClientRect();
      const to = portrait.getBoundingClientRect();
      const dx = to.left + to.width / 2 - from.left - from.width / 2;
      const dy = to.top + to.height / 2 - from.top - from.height / 2;
      arrow.style.rotate = `${Math.atan2(dx, -dy)}rad`;
    };
    aim();
    const resize = new ResizeObserver(aim);
    resize.observe(felt);
    resize.observe(portrait);
    felt.querySelectorAll('.trick, .play-owner, .seat-place').forEach(el => resize.observe(el));
    seat.addEventListener('transitionend', aim);
    return () => {
      resize.disconnect();
      seat.removeEventListener('transitionend', aim);
    };
  }, [owner, view.viewerSeat, phase, cardId]);

  useLayoutEffect(() => {
    setReleasing(false);
    const before = previous.current;
    previous.current = { matchId, actor, seq, cardId };

    // A same-sequence sync (e.g. toggling trustee) is not a new move.
    if (!motion || !table.current || before.matchId !== matchId || before.seq + 1 !== seq ||
        before.actor === null || phase !== 'PLAYING' || paused || fast || document.hidden ||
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
      const flight = flyCards(avatar?.offsetWidth ? avatar : source, row);
      // Keep the spotlight on the hand in flight. A faster subsequent
      // action supersedes this animation without delaying any game input.
      setReleasing(true);
      flight.onfinish = () => setReleasing(false);
      return () => flight.cancel();
    } else if (actor !== before.actor) {
      const pass = source.querySelector('.pass-mark')?.animate([
        { transform: 'translateY(6px) scale(.7)', opacity: 0 },
        { transform: 'translateY(-3px) scale(1.1)', opacity: 1, offset: .18 },
        { transform: 'translateY(-2px)', opacity: 1, offset: .7 },
        { transform: 'translateY(-10px)', opacity: 0 },
      ], { id: 'pass-mark', duration: 520, easing: 'ease-out' });
      return () => pass?.cancel();
    }
  }, [matchId, phase, actor, owner, view.viewerSeat, seq, cardId, paused, fast, motion]);

  return { table, releasing };
}
