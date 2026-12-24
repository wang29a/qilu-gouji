import { useEffect, useState } from 'react';
import type { ReplayView } from '@gouji/shared';
import { useGameStore } from '../../store/useGameStore.js';
import { keyMoment } from '../Replay/review.js';
import { ReplayDialog } from '../Replay/ReplayDialog.js';

export function useRoundReview(match: string, ended: boolean) {
  const token = useGameStore(s => s.token);
  const [game, setGame] = useState<ReplayView>();
  const [open, setOpen] = useState<{ match: string; index: number }>();
  useEffect(() => {
    setGame(undefined);
    setOpen(undefined);
    if (!ended || !token) return;
    const controller = new AbortController();
    fetch('/api/replays?matchId=' + encodeURIComponent(match), {
      headers: { Authorization: 'Bearer ' + token }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const data: ReplayView = await response.json();
      if (!controller.signal.aborted && data.summary.matchId === match) setGame(data);
    }).catch(() => { /* The normal replay entry can still retry. */ });
    return () => controller.abort();
  }, [match, token, ended]);
  const current = game?.summary.matchId === match ? game : undefined;
  const moment = current && keyMoment(current);
  return {
    show: (index = 0) => setOpen({ match, index }),
    moment,
    dialog: open?.match === match && <ReplayDialog matchId={match} initial={open.index}
      loaded={current} close={() => setOpen(undefined)} />,
  };
}
