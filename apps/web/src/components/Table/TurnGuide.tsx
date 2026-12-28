import type { PlayerTableView } from '@gouji/shared';
import { turnCue } from '@gouji/table/tableLabels';

export function TurnGuide({ view, event }: {
  view: PlayerTableView;
  event?: { text: string; tone: string };
}) {
  const cue = turnCue(view);
  const notice = !view.soloPause?.paused ? event : undefined;
  // HexTableHUD already announces turn changes. Only events need a second live region.
  return <div className="turn-guide" data-mine={cue?.mine}>
    {cue && <div className="turn-line" aria-hidden="true" title={cue.text}>
      {cue.phase && <strong>{cue.phase}</strong>}
      <span className="turn-who">{cue.name}</span>
      <span>{cue.task}</span>
      {cue.count > 0 && <span className="turn-count">{cue.count} 张</span>}
    </div>}
    <div className="event-line" role="status" data-tone={notice?.tone} title={notice?.text}>{notice?.text}</div>
  </div>;
}
