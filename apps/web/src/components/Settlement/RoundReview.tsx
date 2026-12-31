import { Coach, useCoach } from '../Replay/Coach.js';
import { Dialog } from '../Dialog.js';
import { useEffect, useState } from 'react';
import { personalRecord, type ReplayView, type RoundMoment } from '@gouji/shared';
import { useGameStore } from '../../store/useGameStore.js';
import { keyMoment, myKeyDecision } from '../Replay/review.js';
import { ReplayDialog } from '../Replay/ReplayDialog.js';

export function useRoundReview(match: string, ended: boolean, shown?: RoundMoment) {
  const token = useGameStore(s => s.token);
  const [game, setGame] = useState<ReplayView>();
  const [open, setOpen] = useState<{ match: string; index: number; practice?: number; backLabel?: string }>();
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
  const coach = useCoach(current,true);
  const [coaching,setCoaching] = useState<string>();
  const moment = current && keyMoment(current, shown);
  // Keep the independent manual decision when the featured trick was all AI.
  const decision = current && moment ? myKeyDecision(current, moment) ?? (shown && myKeyDecision(current)) : undefined;
  const badges = current ? personalRecord(current, current.viewer)?.badges ?? [] : [];
  return {
    show: (index = 0) => setOpen({ match, index }),
    tryDecision: (stepIndex: number) => setOpen({ match, index: stepIndex, practice: stepIndex, backLabel: '返回战报' }),
    coach: current?.rules && current.settlement && !current.partial ? {
      open: () => setCoaching(match), count: coach?.lessons?.length,
    } : undefined,
    moment,
    decision,
    badges,
    dialog: coaching===match && current ? <Dialog label="私人教练" onClose={()=>setCoaching(undefined)}>
      <div className="review-shell"><Coach game={current} report={coach} back={()=>setCoaching(undefined)}/></div>
    </Dialog> : open?.match === match && <ReplayDialog matchId={match} initial={open.index}
      practice={open.practice} practiceBackLabel={open.backLabel} loaded={current} close={() => setOpen(undefined)} />,
  };
}
