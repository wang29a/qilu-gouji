import { restoredHandIds } from '@gouji/table/handPresentation';
import { viewFor, type Match } from './match.js';
import type { Model } from './paint.js';

type Slot = 'ordinary' | 'journey' | 'daily' | 'endless';
type Draft = { matchId: string; seq: number; ids: number[] };

function slot(match: Match): Slot {
  return match.arena?.mode ?? (match.stage != null ? 'journey' : 'ordinary');
}

// Keep a completed selection separate from the accepted game and its backup.
// A crash may leave an older file beside a newer full save. Never apply it
// to another checkpoint or restore an action, confirmation or partial swipe.
export class HandDrafts {
  private revision = 0;
  private slots: Partial<Record<Slot, Draft>> = {};

  load(model: Model, revision: number, raw?: string) {
    this.slots = {};
    this.revision = Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
    if (!raw || raw.length > 8192) return;
    try {
      const data = JSON.parse(raw);
      if (data?.version !== 1 || data.revision !== this.revision) return;
      for (const match of [model.match, model.journeyMatch, model.arenas.daily, model.arenas.endless]) {
        if (!match || match.state.settlement) continue;
        const key = slot(match);
        const draft = data.slots?.[key];
        if (!draft || draft.matchId !== match.state.matchId || draft.seq !== match.seq ||
            !Array.isArray(draft.ids)) continue;
        const view = viewFor(match);
        if (view.turnSubState.mustPlayFour) continue;
        const ids = draft.ids.length ? restoredHandIds(view, match.seq, draft) : [];
        if (!ids) continue;
        this.slots[key] = { matchId: match.state.matchId, seq: match.seq, ids };
        setSelection(match, ids);
      }
    } catch { /* A damaged draft cannot invalidate the game. */ }
  }

  record(match: Match, ids: number[]) {
    this.slots[slot(match)] = { matchId: match.state.matchId, seq: match.seq, ids };
    return JSON.stringify({ version: 1, revision: this.revision, slots: this.slots });
  }

  pending(match: Match) {
    const draft = this.slots[slot(match)];
    return draft?.matchId === match.state.matchId && draft.seq === match.seq;
  }

  checkpoint() {
    this.slots = {};
    return ++this.revision;
  }
}

export function setSelection(match: Match, ids: number[]) {
  // Tribute turns suggest cards automatically. Remember an explicit clear
  // so reopening the game does not silently select them again.
  if (ids.length || match.state.phase === 'TRIBUTING' || match.state.phase === 'RETURNING_TRIB')
    match.selection = { seq: match.seq, ids };
  else delete match.selection;
}
