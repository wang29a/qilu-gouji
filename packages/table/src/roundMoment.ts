import type { GameAction, ReplayStep, ReplayView, RoundMoment, RuleConfig, SeatIndex } from '@gouji/shared';
import { coveredSeat, replayPositions } from '@gouji/engine';
import { canRevise } from './rematch.js';
import { trickCardLabel } from './tableLabels.js';

// Native actions also contain tribute transfers. Web steps start after them.
// The same physical cards identify the play in either recording, even if
// another deck supplies the same rank and suit later in this round.
export function momentIndex(steps: readonly (GameAction | ReplayStep)[], moment?: RoundMoment) {
  if (!moment?.cards?.length) return;
  const wanted = new Set(moment.cards.map(c => c.id));
  if (wanted.size !== moment.cards.length) return;
  let found: number | undefined;
  for (const [index, step] of steps.entries()) {
    let ids: number[];
    if ('kind' in step) {
      if (step.kind !== 'PLAY_CARDS' || step.seat !== moment.seat) continue;
      ids = step.cards.map(c => c.id);
    } else {
      if (step.type !== 'PLAY_CARDS') continue;
      ids = step.cardIds;
    }
    if (ids.length !== wanted.size || !ids.every(id => wanted.has(id)) || new Set(ids).size !== wanted.size) continue;
    if (found !== undefined) return; // Ambiguous or damaged recording.
    found = index;
  }
  return found;
}

export const marksPerPage = 5;
export type KeyHand = {
  index: number;
  kind: RoundMoment['kind'] | '接风' | '开点' | '解烧' | '烧牌';
  seat: SeatIndex;
  other?: SeatIndex;
  play: string;
};

// The cards are already visible in the centre of the table.
export function keyCaption(mark: KeyHand, name: (seat:SeatIndex)=>string) {
  const who = name(mark.seat);
  if (mark.other!=null) {
    const other = name(mark.other);
    switch (mark.kind) {
      case '闷牌': return who+' 闷住 '+other;
      case '护三': return who+' 为 '+other+' 护三';
      case '反烧': return who+' 反烧 '+other;
      case '烧牌': return who+' 抢烧 '+other;
    }
  }
  return who+' '+mark.kind;
}

// One stop per physical play. Keep the recap's priorities when a single
// action has multiple consequences (e.g. a successful burn and first place).
const priority: KeyHand['kind'][] = ['护三','闷牌','烧成','反烧','解烧','头科','接风','开点','烧牌'];
export type RecordedHand = Pick<ReplayStep,'seat'|'cards'|'lead'|'events'> & {
  index: number;
  cover?: SeatIndex;
  revisable?: boolean; // Only the viewer, evaluated before applying the move.
};

// Some presets assess one or both bottom seats only after sorting the
// final ranks. The last player may even be one of those victims.
export function isPlayTrap(rules: RuleConfig | undefined, events: ReplayStep['events']) {
  return rules ? rules.menPai.condition === 'last_three' : !events.some(e => e.type === 'ROUND_ENDED');
}

export function keyHands(steps: readonly RecordedHand[], rules?: RuleConfig) {
  return keyReview(steps,rules).marks;
}

// Public stops are identical for every viewer. Trial starts are private to
// this seat and use the same absolute numbering as the recording.
export function keyReview(steps: readonly RecordedHand[], rules?: RuleConfig) {
  const marks = new Map<number, KeyHand>();
  const rewinds = new Map<number, number>();
  let last: RecordedHand | undefined;
  let wind: SeatIndex | undefined;
  let choice: number | undefined;
  let previous: number | undefined;
  const mark = (step: RecordedHand | undefined, kind: KeyHand['kind'], seat: SeatIndex, other?: SeatIndex) => {
    if (!step?.cards.length || step.seat !== seat) return;
    const existing = marks.get(step.index);
    if (existing && priority.indexOf(existing.kind) <= priority.indexOf(kind)) return;
    marks.set(step.index, { index: step.index, seat, kind, other, play: trickCardLabel(step.cards) });
    // Wind and a compulsory four are settled by winning the preceding
    // trick. A point awarded on a later pass still includes that reply.
    const carry = kind==='接风' || (kind==='开点' && step.lead && step.cards.every(c=>c.rank==='4'));
    const start = choice ?? (carry ? previous : undefined);
    if (start === undefined) rewinds.delete(step.index);
    else rewinds.set(step.index,start);
  };
  for (const step of steps) {
    if (step.lead) {
      previous = choice;
      choice = undefined;
    }
    if (step.revisable) choice = step.index;
    if (step.cards.length) {
      // The last pass awards the wind. Show the recipient's first lead.
      if (step.lead && wind === step.seat) mark(step,'接风',wind,last?.seat);
      wind = undefined;
      if (step.cover !== undefined) mark(step,'护三',step.seat,step.cover);
      last = step;
    }
    for (const e of step.events) {
      switch (e.type) {
        case 'JIE_FENG': wind = e.seat; break;
        // With no compulsory four the award can come several passes later.
        case 'POINT_OPENED': mark(last,'开点',e.seat); break;
        case 'MEN_EXECUTED':
          if (isPlayTrap(rules,step.events)) mark(step,'闷牌',e.bySeat,e.victim);
          break;
        case 'BURN_STARTED': mark(step,e.counter?'反烧':'烧牌',e.burner,e.target); break;
        case 'BURN_SUCCEEDED': mark(step,'烧成',e.burner,e.target); break;
        case 'BURN_BROKEN': mark(step,'解烧',e.bySeat,e.burner); break;
        case 'PLAYER_FINISHED_RANK': if (e.rank === 1) mark(step,'头科',e.seat); break;
      }
    }
  }
  return {marks:[...marks.values()],rewinds};
}

export function replayKeyHands(game: ReplayView) {
  return replayKeyReview(game).marks;
}

export function replayKeyReview(game: ReplayView) {
  if (game.partial || !game.settlement) return keyReview([]);
  const steps: RecordedHand[] = game.steps.map(({seat,lead,cards,events},index) => ({ index,seat,lead,cards,events }));
  if (game.rules) {
    try {
      for (const { index, state, action } of replayPositions(game)) {
        const step = steps[index]!;
        if (step.seat===game.viewer && !game.steps[index]!.forcedPass)
          step.revisable = canRevise(state,action);
        if (step.cards.length) step.cover = coveredSeat(state,step.seat,step.cards.length);
      }
    } catch {
      // Incompatible older rules: rely solely on recorded public events.
      for (const step of steps) {
        delete step.cover;
        delete step.revisable;
      }
    }
  }
  return keyReview(steps,game.rules);
}

export function keyPage(marks: readonly KeyHand[], index: number) {
  const next = marks.findIndex(m => m.index >= index);
  return Math.floor(Math.max(0,next < 0 ? marks.length-1 : next)/marksPerPage);
}
