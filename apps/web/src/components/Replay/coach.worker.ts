import { coachRound, webDecisions, type StudyLog } from '@gouji/table/coach';
import type { ReplayView } from '@gouji/shared';

self.onmessage = ({ data }: MessageEvent<{ game:ReplayView; log:StudyLog }>) => {
  try {
    const run = coachRound(webDecisions(data.game),data.log);
    for (;;) {
      const step = run.next();
      if (step.done) { self.postMessage(step.value); break; }
    }
  } catch { self.postMessage(null); }
};
