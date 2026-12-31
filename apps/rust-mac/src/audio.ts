import type { PlayerTableView, PublicGameEvent, SeriesScore } from '@gouji/shared';
import { turnAccents } from '@gouji/table/impact';
import { botVoice, cardCall, passVolume, reaction, recordedCall, voiceGap } from '@gouji/table/speech';
import { landing, LANDING_CONTACT } from '@gouji/table/motion';
import { luanChanMode } from './luanChan.js';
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

// Each replacement is one 24 kHz mono timeline. Null keeps the playing
// buffer. An empty array retires it. Slot zero is the table, 1 and 2
// alternate whole rank calls, and 3 is a pass or a character line.
export type Part = [clip: string, sample: number, volume: number, trim: number];
export type AudioTracks = (Part[] | null)[];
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
  private rankStarts = [-Infinity, -Infinity];
  private rankEnds = [-Infinity, -Infinity];
  private remarkStart = -Infinity;
  private remarkEnd = -Infinity;
  private important = false;
  private lastPassAt = -Infinity;
  private passesOnPile = 0;
  private lastPileKey = '';
  tracks?: AudioTracks;
  private id = '';
  private luanChanPlayed = false;
  clear() {
    this.rankStarts.fill(-Infinity);
    this.rankEnds.fill(-Infinity);
    this.remarkStart = this.remarkEnd = -Infinity;
    this.important = false;
    this.lastPassAt = -Infinity;
    this.passesOnPile = 0;
    this.lastPileKey = '';
    this.tracks = undefined;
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
    const restart = v.matchId !== this.id;
    if (restart) {
      this.sequence.clear();
      this.spoken.clear();
      this.id = v.matchId;
      this.luanChanPlayed = false;
      this.lastLine = this.lastResult = -Infinity;
    }
    this.tracks = undefined;
    if (restart || dealing || v.settlement || accelerated || v.phase !== 'PLAYING') {
      // A human can finish the game mid-word. Let an already audible
      // short tail finish under the result sound, never start a late call.
      const finish = v.settlement && !restart && !dealing && !accelerated && pref.calls
        ? this.rankEnds.findIndex((end, i) => this.rankStarts[i] < now && end > now && end <= now + 450)
        : -1;
      this.clear();
      this.tracks = [[], [], [], []];
      if (finish >= 0) this.tracks[1 + finish] = null;
    }
    const update = (slot: number, parts: Part[]) => {
      (this.tracks ??= [null, null, null, null])[slot] = parts;
    };
    const add = (slot: number, part: Part) => {
      mix.push(part);
      if (!this.tracks?.[slot]) update(slot, []);
      this.tracks![slot]!.push(part);
    };
    const effect = (name: string, gain: number, delay = 0) => {
      if (pref.effects) add(0, [name, samples(delay), gain, 0]);
    };
    if (dealing) {
      effect('deal', 0.48);
      return mix;
    }
    if (v.settlement) {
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
        e.type === 'BURN_BROKEN' ||
        (e.type === 'PLAYER_FINISHED_RANK' && e.rank === 1)
    );
    const line = pref.voices && reaction(v, events, seq, counter);
    const react =
      line &&
      !this.spoken.has(line.key) &&
      now >= (result ? this.lastResult + 1500 : Math.max(this.lastLine + line.cooldown * 1000, this.lastResult + 2200));
    let at = 0;
    let impact = 0;
    const gap = 70; // ms of breathing room between speakers
    const rankEnd = () => Math.max(...this.rankEnds);
    const stopRemark = () => {
      update(3, []);
      this.remarkStart = this.remarkEnd = -Infinity;
      this.important = false;
    };
    const pile = v.currentTrick.lastPlay ?? v.currentTrick.uncontestedBurn;
    const pileKey = pile ? `${pile.seat}:${pile.cards[0]?.id ?? ''}:${pile.cards.length}` : '';
    if (play || pileKey !== this.lastPileKey) {
      this.passesOnPile = 0;
      this.lastPileKey = pileKey;
    }
    if (play) {
      // Never start stale banter over a newer play. A short line that
      // has already begun can finish while the next hand lands.
      if (this.remarkStart > now && !this.important) stopRemark();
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
        const contact = impact * 1000 + 50;
        // Allow a short tail without making a queue. During a network
        // burst discard superseded long calls before the latest rank.
        const deadline = now + Math.max(520, contact);
        for (const [i, end] of this.rankEnds.entries()) {
          if (end + gap > deadline) {
            update(1 + i, []);
            this.rankEnds[i] = -Infinity;
          }
        }
        if (this.remarkEnd + gap > deadline) stopRemark();
        const slot = this.rankEnds[0] <= this.rankEnds[1] ? 0 : 1;
        at = samples(Math.max(contact, Math.max(rankEnd(), this.remarkEnd) + gap - now) / 1000);
        this.rankStarts[slot] = now + at / 24;
        phrases.forEach((phrase, i) => {
          if (!times[phrase]) return;
          const trim = i + 1 < phrases.length ? 240 : 0;
          add(1 + slot, ['call' + words.indexOf(phrase), at, 0.76, trim]);
          at += samples(times[phrase][1]) - trim;
        });
        this.rankEnds[slot] = now + at / 24;
      }
    }
    const accents = turnAccents(events, impact, counter, before, v);
    for (const accent of accents) effect(accent.clip, accent.gain, accent.delay);
    const luanChanStarted =
      !this.luanChanPlayed &&
      luanChanMode(v) !== undefined &&
      events.some((e) => e.type === 'LUAN_CHAN_STARTED') &&
      (!before || (!before.luanChanActive && before.matchId === v.matchId));
    if (luanChanStarted) {
      this.luanChanPlayed = true;
      const hasFinish = events.some((e) => e.type === 'PLAYER_FINISHED_RANK');
      const base = motion ? impact + (hasFinish ? 0.095 : 0.07) : 0;
      effect('duel', hasFinish ? 0.20 : 0.24, base);
      effect('imprint', hasFinish ? 0.22 : 0.26, base + 0.135);
    }
    if (!play && pass && !accents.length && !(react && result) && pref.passes) {
      // Suppress robotic back-to-back "过" chatter on an unchanged pile or rapid cadence.
      if (this.passesOnPile >= 2 || now < this.lastPassAt + 650) return mix;
      const key = String((pref.voices ? botVoice(v, pass.seat) : undefined) ?? 'narrator');
      const available = takes[key] ?? takes.narrator;
      const n = this.sequence.get(key + '-pass') ?? 0;
      const take = available[n % available.length];
      if (now < this.remarkEnd || rankEnd() > now + 500) return mix;
      this.sequence.set(key + '-pass', n + 1);
      const delay = Math.max(0, rankEnd() + gap - now);
      add(3, ['pass' + allPass.indexOf(take), samples(delay / 1000), passVolume(v), 0]);
      this.passesOnPile++;
      this.lastPassAt = now + delay;
      this.remarkStart = now + delay;
      this.remarkEnd = this.remarkStart + take[1] * 1000;
      this.important = false;
      return mix;
    }
    if (line && react && at < samples(1.4) && (at || result || now >= Math.max(rankEnd(), this.remarkEnd))) {
      const idx = lines.indexOf(line.key);
      if (idx >= 0) {
        at += samples((at ? 0 : impact) + voiceGap(line.key, !!at, result, motion, animationRate));
        at = Math.max(at, Math.ceil((rankEnd() + gap - now) * 24));
        if (at > samples(1.6) || (this.remarkEnd > now && (!result || this.important))) return mix;
        add(3, ['voice' + idx, at, 0.68, 0]);
        this.spoken.add(line.key);
        this.lastLine = now + at / 24;
        if (result) this.lastResult = this.lastLine;
        this.remarkStart = this.lastLine;
        this.remarkEnd = this.lastLine + voices[line.key as keyof typeof voices][1] * 1000;
        this.important = result;
      }
    }
    return mix;
  }
}
