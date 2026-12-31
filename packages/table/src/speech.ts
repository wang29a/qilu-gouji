import { windArrival } from './portrait.js';
import { successivePasses } from '@gouji/engine';
import { botProfileIndex, personality } from './personality.js';
import { ALL_RANKS_ASC, type Card, type PlayerTableView, type PublicGameEvent, type SeatIndex } from '@gouji/shared';

export interface SpeechOptions {
  calls: boolean;
  voices: boolean;
  passes?: boolean;
  effects?: boolean;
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

export function botVoice(view: PlayerTableView, seat: SeatIndex) {
  const player = view.seats[seat];
  if (!player.isBot) return;
  return botProfileIndex(player) ?? seat;
}

// Keep each voice audible, easing back repeated passes on an unchanged pile.
export function passVolume(view: PlayerTableView) {
  const n = successivePasses(view);
  return n >= 3 ? 0.38 : n === 2 ? 0.46 : 0.59;
}

// Let the wind reach the receiver before they answer. Other replies
// leave the short breath at the end of the card call intact.
export function voiceGap(key: string, afterCall: boolean, result: boolean, motion: boolean, rate: number) {
  if (key.endsWith('-wind') && motion) return windArrival / rate;
  if (afterCall) return result ? 0.22 : 0.16;
  return result ? 0.05 : 0.11;
}

export function reaction(view: PlayerTableView, events: readonly PublicGameEvent[], seq: number, counter: boolean) {
  function preferred(seat: SeatIndex, cue: string) {
    return personality(view.seats[seat])?.cues.some(c => c === cue);
  }
  function line(seat: SeatIndex, cue: string, cooldown = 3) {
    const voice = botVoice(view, seat);
    if (voice === undefined) return;
    const style = personality(view.seats[seat]);
    // Spotlight characteristic moments. Give ordinary remarks more room.
    if (preferred(seat, cue)) cooldown = 3;
    else if (style && (cue === 'duel' || cue === 'counter' || cue === 'wind')) {
      cooldown = style.trait === '沉静' ? 16 : 10;
    } else if (style) cooldown = 5;
    return { key: voice + '-' + cue, cooldown };
  }

  // Several outcomes can coincide. Select at most one speaker.
  const men = events.find(e => e.type === 'MEN_EXECUTED');
  if (men && preferred(men.bySeat, 'trap')) return line(men.bySeat, 'trap');
  if (men) return line(men.victim, 'trapped') ?? line(men.bySeat, 'trap');
  const burn = events.find(e => e.type === 'BURN_SUCCEEDED' || e.type === 'BURN_FAILED');
  if (burn) return line(burn.burner, burn.type === 'BURN_SUCCEEDED' ? 'success' : 'fail');
  const finish = events.find(e => e.type === 'PLAYER_FINISHED_RANK');
  if (finish?.rank === 1) return line(finish.seat, 'head');
  const open = events.find(e => e.type === 'POINT_OPENED');
  if (open) return line(open.seat, 'open');
  const wind = events.find(e => e.type === 'JIE_FENG');
  if (wind) return line(wind.seat, 'wind', 8);
  const start = events.find(e => e.type === 'BURN_STARTED');
  if (start) return line(start.burner, start.counter ? 'counter' : 'burn');
  const broken = events.find(e => e.type === 'BURN_BROKEN');
  if (broken) return line(broken.bySeat, 'counter', 6);
  const duel = events.find(e => e.type === 'GOUJI_TRIGGERED');
  // Counter lines refer to burning back. An ordinary reply to the
  // opposite seat should leave room for the card call.
  if (duel) return counter ? undefined : line(duel.attacker, 'duel', 8);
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
