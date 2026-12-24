import { ALL_RANKS_ASC, type Card, type PlayerTableView, type PublicGameEvent, type SeatIndex } from '@gouji/shared';

export interface SpeechOptions {
  calls: boolean;
  voices: boolean;
  ace: '尖' | '帽';
}

// Count actual ranks, even if a joker or 2 substitutes for another card.
export function cardCall(cards: readonly Pick<Card, 'rank'>[], ace: SpeechOptions['ace']): string[] {
  const words: string[] = [];
  const hasBase = cards.some(c => c.rank !== 'SJ' && c.rank !== 'BJ');
  for (const rank of ALL_RANKS_ASC) {
    const n = cards.filter(c => c.rank === rank).length;
    if (!n) continue;
    if (rank === '2' && words.length) {
      words.push('attach');
      if (n === 2) {
        words.push('twos');
        continue;
      }
    }
    if ((rank === 'SJ' || rank === 'BJ') && hasBase) {
      if (n > 1) words.push(rank + n);
      else words.push('hang', rank);
      continue;
    }
    if (n > 1) words.push(n === 2 ? 'pair' : 'n' + n);
    words.push(rank === 'A' && ace === '帽' ? 'hat' : rank);
  }
  return words;
}

const cast = ['青岛老炮', '济南快手', '泰山稳哥', '烟台大姐', '威海小王', '淄博牌神'];

export function botVoice(view: PlayerTableView, seat: SeatIndex) {
  const player = view.seats[seat];
  if (!player.isBot) return;
  const index = cast.indexOf(player.nickname.replace(/\(AI\)$/, ''));
  return index < 0 ? seat : index;
}

export function reaction(view: PlayerTableView, events: readonly PublicGameEvent[], seq: number, counter: boolean) {
  function line(seat: SeatIndex, cue: string, cooldown = 3) {
    const voice = botVoice(view, seat);
    if (voice !== undefined) return { key: voice + '-' + cue, cooldown };
  }

  // Several outcomes can coincide. Select at most one speaker.
  const men = events.find(e => e.type === 'MEN_EXECUTED');
  if (men) return line(men.victim, 'trapped') ?? line(men.bySeat, 'trap');
  const burn = events.find(e => e.type === 'BURN_SUCCEEDED' || e.type === 'BURN_FAILED' || e.type === 'BURN_STARTED');
  if (burn) return line(burn.burner, burn.type === 'BURN_SUCCEEDED' ? 'success' : burn.type === 'BURN_FAILED' ? 'fail' : 'burn');
  const finish = events.find(e => e.type === 'PLAYER_FINISHED_RANK');
  if (finish?.rank === 1) return line(finish.seat, 'head');
  const open = events.find(e => e.type === 'POINT_OPENED');
  if (open) return line(open.seat, 'open');
  const duel = events.find(e => e.type === 'GOUJI_TRIGGERED');
  if (duel) return line(duel.attacker, counter ? 'counter' : 'duel', 8);
  const wind = events.find(e => e.type === 'JIE_FENG');
  if (wind) return line(wind.seat, 'wind', 8);
  const play = events.find(e => e.type === 'CARDS_PLAYED');
  if (play && seq === 1) return line(play.seat, 'lead');
}

// Match a complete line first, then the longest available phrase (e.g. 对八 + 挂大王).
// An unusual count can still fall back to its individual words.
export function recordedCall(words: string[], timings: Record<string, number[]>): string[] {
  const phrases: string[] = [];
  for (let start = 0; start < words.length;) {
    let end = words.length;
    while (end > start + 1 && !timings[words.slice(start, end).join(' ')]) end--;
    phrases.push(words.slice(start, end).join(' '));
    start = end;
  }
  return phrases;
}
