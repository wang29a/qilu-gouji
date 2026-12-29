import type { PlayerTableView, PublicGameEvent, SeriesScore } from '@gouji/shared';
import { turnAccent } from '@gouji/table/impact';
import { botVoice, cardCall, reaction, recordedCall } from '@gouji/table/speech';
import { landing, LANDING_CONTACT } from '@gouji/table/motion';
import calls from '../../web/src/assets/audio/calls.json';
import passes from '../../web/src/assets/audio/pass.json';
import voices from '../../web/src/assets/audio/voices.json';

export const audioDefaults = {
  calls: true,
  passes: true,
  voices: true,
  effects: true,
  music: true,
  hat: false,
  table: false,
};
export type Preferences = typeof audioDefaults;
export function preferences(raw?: Partial<Preferences>) {
  const opts = { ...audioDefaults };
  for (const key of Object.keys(opts) as (keyof Preferences)[])
    if (typeof raw?.[key] === 'boolean') opts[key] = raw[key]!;
  return opts;
}

// One mono 24 kHz PCM timeline per action. Hosts combine these clips on
// their game worker, never scheduling successive words on UI timeouts.
export type Part = [clip: string, sample: number, volume: number, trim: number];
const times: Record<string, number[]> = calls;
const words = Object.keys(calls);
const lines = Object.keys(voices);
const takes: Record<string, number[][]> = passes;
const allPass = Object.values(takes).flat();
const samples = (s: number) => Math.round(s * 24000);
export class AudioDirector {
  private sequence = new Map<string, number>();
  private spoken = new Set<string>();
  private lastLine = -Infinity;
  private lastResult = -Infinity;
  private speechEnd = -Infinity;
  private id = '';
  clear() {
    this.speechEnd = -Infinity;
  }
  plan(
    v: PlayerTableView,
    events: PublicGameEvent[],
    seq: number,
    now: number,
    pref: Preferences,
    motion: boolean,
    dealing = false,
    accelerated = false,
    counter = false,
    animationRate = 1,
    mobile = false,
    seriesResult: SeriesScore['result'] = null,
    before?: PlayerTableView
  ): Part[] {
    const mix: Part[] = [];
    if (v.matchId !== this.id) {
      this.sequence.clear();
      this.spoken.clear();
      this.id = v.matchId;
      this.lastLine = this.lastResult = this.speechEnd = -Infinity;
    }
    const effect = (name: string, gain: number, delay = 0) => {
      if (pref.effects) mix.push([name, samples(delay), gain, 0]);
    };
    if (dealing) {
      this.clear();
      effect('deal', 0.48);
      return mix;
    }
    if (v.settlement) {
      this.clear();
      if ((seriesResult ?? v.settlement.winningTeam) === v.viewerSeat % 2) effect('win', 0.46);
      else effect('stack', 0.28);
      return mix;
    }
    if (accelerated || v.phase !== 'PLAYING') return mix;
    const play = events.find((e) => e.type === 'CARDS_PLAYED');
    const pass = events.find((e) => e.type === 'PLAYER_PASSED');
    const result = events.some(
      (e) =>
        e.type === 'MEN_EXECUTED' ||
        e.type === 'POINT_OPENED' ||
        e.type === 'JIE_FENG' ||
        e.type === 'BURN_SUCCEEDED' ||
        e.type === 'BURN_FAILED' ||
        (e.type === 'PLAYER_FINISHED_RANK' && e.rank === 1)
    );
    const line = pref.voices && reaction(v, events, seq, counter);
    const react =
      line &&
      !this.spoken.has(line.key) &&
      now >= (result ? this.lastResult + 1500 : this.lastLine + line.cooldown * 1000);
    let at = 0;
    let impact = 0;
    if (play) {
      const last = v.currentTrick.lastPlay ?? v.currentTrick.uncontestedBurn;
      const cards = last?.seat === play.seat && last.cards.length === play.count ? last.cards : undefined;
      const feel = cards && landing(cards, play.isBurn, mobile);
      impact = motion ? (feel ? feel.duration * LANDING_CONTACT : play.isBurn ? 0.3 : 0.23) / animationRate : 0;
      const weight = feel?.weight ?? Math.min(1, (play.count - 1) / 5);
      const clip = play.count === 1 ? 'single' : weight >= 0.8 ? 'stack' : 'group';
      effect(clip, 0.39 + weight * 0.23, Math.max(0, impact - { single: 0.03, group: 0.04, stack: 0.07 }[clip]));
      if (pref.calls && play.seat !== v.viewerSeat && cards) {
        const phrases = recordedCall(cardCall(cards, pref.hat ? '帽' : '尖'), times);
        const first = phrases[0];
        if (phrases.length === 1 && times['alt ' + first]) {
          const n = this.sequence.get(first) ?? (v.currentTrick.history.length === 1 ? 1 : 0);
          if (n % 2) phrases[0] = 'alt ' + first;
          this.sequence.set(first, n + 1);
        }
        at = samples(impact + 0.05);
        phrases.forEach((phrase, i) => {
          if (!times[phrase]) return;
          const trim = i + 1 < phrases.length ? 240 : 0;
          mix.push(['call' + words.indexOf(phrase), at, 0.76, trim]);
          at += samples(times[phrase][1]) - trim;
        });
      }
    }
    const accent = turnAccent(events, impact, counter, before, v);
    if (accent) effect(accent.clip, accent.gain, accent.delay);
    if (!play && pass && !accent && !(react && result) && pref.passes) {
      const key = String((pref.voices ? botVoice(v, pass.seat) : undefined) ?? 'narrator');
      const available = takes[key] ?? takes.narrator;
      const n = this.sequence.get(key + '-pass') ?? 0;
      const take = available[n % available.length];
      if (now < this.speechEnd) return mix;
      this.sequence.set(key + '-pass', n + 1);
      mix.push(['pass' + allPass.indexOf(take), 0, 0.59, 0]);
      at = samples(take[1]);
    }
    if (line && react && at < samples(1.4) && (at || result || now >= this.speechEnd)) {
      const idx = lines.indexOf(line.key);
      if (idx >= 0) {
        at += samples(at ? 0.14 : impact + (result ? 0.05 : 0.10));
        mix.push(['voice' + idx, at, 0.68, 0]);
        this.spoken.add(line.key);
        this.lastLine = now + at / 24;
        if (result) this.lastResult = this.lastLine;
        at += samples(voices[line.key as keyof typeof voices][1]);
      }
    }
    if (at) this.speechEnd = now + at / 24;
    return mix;
  }
}
