/// <reference types="vite/client" />

import type { PlayerTableView, PublicGameEvent } from '@gouji/shared';
import { turnAccent, type Accent } from '@gouji/table/impact';
import { LANDING_CONTACT, landing } from '@gouji/table/motion';
import { botVoice, cardCall, passVolume, reaction, recordedCall, voiceGap, type SpeechOptions } from '@gouji/table/speech';
import pass from '../assets/audio/pass.mp3?url';
import passTimes from '../assets/audio/pass.json';
import calls from '../assets/audio/calls.mp3?url';
import voices from '../assets/audio/voices.mp3?url';
import callTimes from '../assets/audio/calls.json';
import voiceTimes from '../assets/audio/voices.json';
import single from '../assets/audio/single.wav?url';
import group from '../assets/audio/group.wav?url';
import stack from '../assets/audio/stack.wav?url';
import deal from '../assets/audio/deal.wav?url';
import duel from '../assets/audio/duel.wav?url';
import burn from '../assets/audio/burn.wav?url';
import imprint from '../assets/audio/imprint.wav?url';
import finish from '../assets/audio/finish.wav?url';
import parry from '../assets/audio/parry.wav?url';
import win from '../assets/audio/win.wav?url';
import lake from '../assets/audio/lake.mp3?url';
import table from '../assets/audio/table.mp3?url';

const cues: Record<'calls' | 'voices', Record<string, number[]>> = { calls: callTimes, voices: voiceTimes };
const passCues: Record<string, number[][]> = passTimes;
export type MusicTrack = 'lake' | 'table';
type Effect = 'single' | 'group' | 'stack' | 'deal' | Accent | 'win';
type Clip = 'pass' | MusicTrack | Effect | keyof typeof cues;
type Play = Extract<PublicGameEvent, { type: 'CARDS_PLAYED' }>;
type SpeechLine = {
  channel: keyof typeof cues;
  kind: 'rank' | 'pass' | 'result' | 'remark';
  gain: AudioParam;
  start: number;
  end: number;
};
export type MusicScene = 'idle' | 'play' | 'duel' | 'urgent';

function instantTable() {
  return document.documentElement?.dataset.simple === 'true' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// The first card lands before the rest of a fan. Use the same flight as the table.
function cardSound(play: Play, view?: PlayerTableView) {
  const last = view?.currentTrick.lastPlay ?? view?.currentTrick.uncontestedBurn;
  const cards = last?.seat === play.seat && last.cards.length === play.count ? last.cards : undefined;
  const feel = cards && landing(cards, play.isBurn);
  const weight = feel?.weight ?? Math.min(1, (play.count - 1) / 5);
  const edition = document.documentElement?.dataset.edition;
  const impact = instantTable() ? 0 : edition === 'renew' && feel ? feel.duration * LANDING_CONTACT : play.isBurn ? 0.30 : 0.23;
  return { cards, weight, impact };
}

const mix = {
  play:   { gain: 0.16, cutoff: 4200 },
  duel:   { gain: 0.22, cutoff: 9600 },
  urgent: { gain: 0.25, cutoff: 16000 },
};

export class SoundEngine {
  private volume = { music: 100, voice: 100, effects: 100 };
  private animationRate = 1;
  setLevels(volume: typeof this.volume, animationRate: number) {
    const changed = this.volume.music !== volume.music;
    this.volume = volume;
    this.animationRate = animationRate;
    if (changed) this.updateMusic();
  }
  private ctx?: AudioContext;
  private master?: GainNode;
  private effectsBus?: GainNode;
  private scene: MusicScene = 'idle';
  private musicOff = false;
  private musicTrack: MusicTrack;
  private muted = false;
  private speech: SpeechOptions = { calls: true, voices: true, ace: '尖' };
  private speaking = new Map<AudioBufferSourceNode, SpeechLine>();
  private lastLine = -Infinity;
  private lastResult = -Infinity;
  private lastReading = new Map<string, boolean>();
  private passTakes = new Map<string, number>();
  private spoken = new Set<string>();
  private matchId?: string;
  private buffers = new Map<Clip, AudioBuffer>();
  private rawAudio = new Map<Clip, Promise<ArrayBuffer>>();
  private loadPromises = new Map<Clip, Promise<void>>();
  private loading = new Set<Clip>();
  private failed = new Set<Clip>();
  private warmed = false;
  private track?: { source: AudioBufferSourceNode; filter: BiquadFilterNode; level: GainNode; duck: GainNode };

  constructor(private readonly urls: Partial<Record<Clip, string>>) {
    this.musicTrack = urls.lake ? 'lake' : 'table';
  }

  get hasMusic() { return !!this.urls[this.musicTrack]; }

  setMusicTrack(track: MusicTrack) {
    if (!this.urls[track] || this.musicTrack === track) return;
    this.failed.delete(track);
    this.musicTrack = track;
    this.prepare();
    if (this.warmed && !this.ctx) void this.warmUp(this.musicOff);
    this.updateMusic();
  }

  // Only a user gesture can unlock Web Audio on mobile, including after a reload.
  private unlock = () => {
    if (this.muted || document.hidden) return;
    if (this.ctx?.state === 'running') return;
    if (!this.ctx) {
      const Context = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return;
      this.ctx = new Context();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    this.prepare();
  };

  private visibility = () => {
    if (document.hidden) {
      this.stopTurn();
      if (this.ctx) void this.ctx.suspend().catch(() => {});
    } else {
      if (this.ctx) {
        this.unlock();
        this.prepare();
      } else if (this.warmed) {
        void this.warmUp(this.musicOff);
      }
    }
  };

  listen(initiallyMuted: boolean) {
    this.muted = initiallyMuted;
    window.addEventListener('pointerup', this.unlock, true);
    window.addEventListener('keydown', this.unlock, true);
    document.addEventListener('visibilitychange', this.visibility);
    return () => {
      window.removeEventListener('pointerup', this.unlock, true);
      window.removeEventListener('keydown', this.unlock, true);
      document.removeEventListener('visibilitychange', this.visibility);
      this.stopTurn();
      this.setScene('idle');
    };
  }

  setMuted(value: boolean) {
    this.muted = value;
    if (value) this.stopTurn();
    if (this.master) this.master.gain.value = value ? 0 : 1;
    if (!value) {
      this.unlock();
      this.prepare();
      if (this.warmed && !this.ctx) void this.warmUp(this.musicOff);
    }
    this.updateMusic();
  }

  setScene(scene: MusicScene, musicOff = false) {
    if (scene === 'idle') {
      this.stopSpeech();
      this.failed.clear();
    }
    this.scene = scene;
    this.musicOff = musicOff;
    this.prepare();
    this.updateMusic();
  }

  private shouldLoadClip(clip: Clip) {
    if (!this.urls[clip]) return false;
    if (clip === 'calls' || clip === 'voices') return this.speech[clip];
    if (clip === 'pass') return this.speech.passes ?? (this.speech.calls || this.speech.voices);
    if (clip === 'lake' || clip === 'table') return !this.musicOff && clip === this.musicTrack;
    return this.speech.effects !== false;
  }

  private fetchRaw(clip: Clip, url: string): Promise<ArrayBuffer> {
    const existing = this.rawAudio.get(clip);
    if (existing) return existing;
    const promise = fetch(url)
      .then(response => {
        if (!response.ok) throw new Error('音频加载失败');
        return response.arrayBuffer();
      })
      .catch(err => {
        this.rawAudio.delete(clip);
        throw err;
      });
    this.rawAudio.set(clip, promise);
    return promise;
  }

  async warmUp(musicOff = false): Promise<void> {
    this.warmed = true;
    if (this.scene === 'idle') this.musicOff = musicOff;
    if (this.muted || document.hidden) return;
    const order: readonly Clip[] = [
      'deal', 'single', 'group', 'stack', 'pass', 'duel', 'burn', 'win', 'parry', 'imprint', 'finish',
      'voices', 'calls', this.musicTrack,
    ];
    const queue = order.filter(clip =>
      this.shouldLoadClip(clip) &&
      !this.failed.has(clip) &&
      !this.buffers.has(clip) &&
      !this.loading.has(clip) &&
      !this.rawAudio.has(clip)
    );
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        if (this.muted || document.hidden) return;
        const clip = queue[cursor++];
        const url = this.urls[clip];
        if (!url || this.buffers.has(clip) || this.rawAudio.has(clip)) continue;
        try {
          await this.fetchRaw(clip, url);
        } catch {
          this.failed.add(clip);
        }
      }
    };
    const workers = Math.min(2, queue.length);
    if (workers > 0) {
      await Promise.all(Array.from({ length: workers }, worker));
    }
    if (this.ctx) {
      this.prepare();
      await Promise.allSettled([...this.loadPromises.values()]);
    }
  }

  private prepare() {
    if (!this.ctx || this.muted || document.hidden) return;
    // The deal starts before the first table render. Warm up just this cue in the lobby unless warmUp() was called.
    for (const clip of ['deal', 'pass', 'single', 'group', 'stack', 'duel', 'burn', 'win', 'parry', 'imprint', 'finish', 'calls', 'voices', this.musicTrack] as const) {
      if (this.scene === 'idle' && !this.warmed && clip !== 'deal') continue;
      if (!this.shouldLoadClip(clip)) continue;
      const url = this.urls[clip];
      if (!url || this.failed.has(clip) || this.loading.has(clip) || this.buffers.has(clip)) continue;
      this.loading.add(clip);
      const task = this.load(clip, url, this.ctx);
      this.loadPromises.set(clip, task);
      void task;
    }
  }

  setSpeech(options: SpeechOptions) {
    this.speech = options;
    this.stopSpeech(line => line.kind === 'pass' ? !(options.passes ?? options[line.channel]) : !options[line.channel]);
    if (options.effects === false) this.stopEffects();
    this.prepare();
    if (this.warmed && !this.ctx) void this.warmUp(this.musicOff);
  }

  private stopEffects() {
    // Retire this bus, including sources scheduled for a future landing. A quick
    // unmute/resume gets a new bus and cannot bring an old impact back.
    if (this.effectsBus) this.effectsBus.gain.value = 0;
    this.effectsBus = undefined;
  }

  stopTurn() {
    this.stopSpeech();
    this.stopEffects();
  }

  private stopSpeech(cancel: (line: SpeechLine) => boolean = () => true, fade = false) {
    const now = this.ctx?.currentTime ?? 0;
    for (const [source, line] of this.speaking) {
      if (!cancel(line)) continue;
      if (fade && line.start <= now && line.end > now) {
        line.gain.setTargetAtTime(0, now, 0.003);
        source.stop(now + 0.015);
      } else source.stop();
      this.speaking.delete(source);
    }
    if (!this.speaking.size) this.duckSpeech(false);
  }

  // A pass can wait briefly for the rank, but cannot cancel it, even during
  // the card flight. Never build a backlog of several players saying "过".
  private nextSpeechStart(now: number, next: 'rank' | 'pass' | 'result', delay = 0.04) {
    const at = now + delay;
    let end = 0, rankEnd = 0, phraseEnd = 0, resultEnd = 0;
    for (const line of this.speaking.values()) {
      if (line.end <= now) continue;
      end = Math.max(end, line.end);
      if (line.kind === 'result') resultEnd = Math.max(resultEnd, line.end);
      if (line.kind !== 'rank') continue;
      rankEnd = Math.max(rankEnd, line.end);
      if (line.start <= now) phraseEnd = line.end;
    }
    if (end <= at) return at;
    if (next !== 'rank') {
      if (next === 'pass' && resultEnd > now) return;
      if (rankEnd > now) {
        this.stopSpeech(line => line.kind !== 'rank', true);
        if (rankEnd - now > (next === 'pass' ? 0.5 : 0.95)) return;
        return Math.max(at, rankEnd + 0.035);
      }
      if (end <= now + 0.22) return end + 0.02;
    } else if (rankEnd > now && (phraseEnd || rankEnd <= now + 0.52)) {
      // For a newer hand keep a short tail, or finish just the current
      // phrase of a long combination. The new report must stay near its play.
      const keepUntil = rankEnd <= now + 0.52 ? rankEnd : phraseEnd;
      if (keepUntil <= now + 0.52) {
        this.stopSpeech(line => line.kind !== 'rank' || line.end > keepUntil, true);
        return Math.max(at, keepUntil + 0.035);
      }
    }
    this.stopSpeech(undefined, true);
    return at;
  }

  private duckSpeech(active: boolean) {
    if (!this.track || !this.ctx) return;
    const gain = this.track.duck.gain;
    gain.cancelScheduledValues(this.ctx.currentTime);
    gain.setTargetAtTime(active ? 0.22 : 1, this.ctx.currentTime, active ? 0.03 : 0.16);
  }

  speakTurn(view: PlayerTableView, seq: number, events: readonly PublicGameEvent[], counter: boolean) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running' || this.muted || document.hidden ||
        this.scene === 'idle' || view.phase !== 'PLAYING' || view.soloPause?.paused || (view.watchSpeed ?? 1) !== 1) return;
    if (this.matchId !== view.matchId) {
      this.stopSpeech();
      this.matchId = view.matchId;
      this.spoken.clear();
      this.lastReading.clear();
      this.passTakes.clear();
      this.lastLine = this.lastResult = -Infinity;
    }
    const now = ctx.currentTime;
    let at = now;
    let queued = false;
    const queue = (kind: SpeechLine['kind'], channel: keyof typeof cues, cue: number[] | undefined, joining = false) => {
      const buffer = this.buffers.get(kind === 'pass' ? 'pass' : channel);
      if (!buffer || !cue) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = (kind === 'pass' ? passVolume(view) : channel === 'calls' ? 0.76 : 0.68) * (this.volume.voice / 100);
      source.connect(gain).connect(master);
      // Adjacent recordings each carry a short breath. Trim only the quiet
      // tail at an internal splice, leaving single ranks and final syllables intact.
      const duration = cue[1] - (joining ? 0.010 : 0);
      this.speaking.set(source, { channel, kind, gain: gain.gain, start: at, end: at + duration });
      source.onended = () => {
        if (this.speaking.delete(source) && !this.speaking.size) this.duckSpeech(false);
      };
      source.start(at, cue[0], duration);
      queued = true;
      at += duration;
    };

    const play = events.find(e => e.type === 'CARDS_PLAYED');
    const passed = events.find(e => e.type === 'PLAYER_PASSED');
    const line = this.speech.voices && this.buffers.has('voices') && reaction(view, events, seq, counter);
    const result = events.some(e => e.type === 'MEN_EXECUTED' || e.type === 'POINT_OPENED' || e.type === 'JIE_FENG' ||
      e.type === 'BURN_SUCCEEDED' || e.type === 'BURN_FAILED' || (e.type === 'PLAYER_FINISHED_RANK' && e.rank === 1));
    const canReact = line && !this.spoken.has(line.key) &&
      (result ? now - this.lastResult >= 1.5 : now - this.lastLine >= line.cooldown);

    let contact = 0;
    if (play) {
      const { cards, impact } = cardSound(play, view);
      contact = impact / this.animationRate;
      if (cards && this.speech.calls && play.seat !== view.viewerSeat && this.buffers.has('calls')) {
        at = this.nextSpeechStart(now, 'rank', contact + 0.05)!;
        const phrases = recordedCall(cardCall(cards, this.speech.ace), cues.calls);
        const first = phrases[0];
        // Rotate real takes on repeats without changing playback speed or pitch.
        if (phrases.length === 1 && cues.calls['alt ' + first]) {
          const previous = this.lastReading.get(first);
          const alternate = previous === undefined ? view.currentTrick.history.length === 1 : !previous;
          this.lastReading.set(first, alternate);
          if (alternate) phrases[0] = 'alt ' + first;
        }
        phrases.forEach((phrase, i) => queue('rank', 'calls', cues.calls[phrase], i < phrases.length - 1));
      } else {
        // A local play also supersedes any pending pass or side remark.
        this.stopSpeech(l => l.kind === 'pass' || l.kind === 'remark', true);
      }
    } else if (passed && !(canReact && result) && this.speech.passes !== false && this.buffers.has('pass')) {
      // The actual passer can differ from the new leader after a trick reset.
      const speaker = this.speech.voices ? botVoice(view, passed.seat) : undefined;
      const key = speaker === undefined ? 'narrator' : String(speaker);
      const takes = passCues[key];
      if (takes?.length && (speaker !== undefined || this.speech.calls || this.speech.passes)) {
        const start = this.nextSpeechStart(now, 'pass');
        if (start === undefined) return;
        at = start;
        const index = this.passTakes.get(key) ?? 0;
        this.passTakes.set(key, (index + 1) % takes.length);
        queue('pass', speaker === undefined ? 'calls' : 'voices', takes[index]);
      }
    }

    if (line && canReact && at - now < 1.4) {
      const gap = voiceGap(line.key, queued, result, !instantTable(), this.animationRate);
      if (queued) at += gap;
      else if (result) {
        const start = this.nextSpeechStart(now, 'result', contact + gap);
        if (start === undefined) return;
        at = start;
      } else if (this.speaking.size) return;
      else at = now + contact + gap;
      this.lastLine = at;
      if (result) this.lastResult = at;
      this.spoken.add(line.key);
      queue(result ? 'result' : 'remark', 'voices', cues.voices[line.key]);
    }
    if (queued) this.duckSpeech(true);
  }

  private async load(clip: Clip, url: string, ctx: AudioContext) {
    try {
      const raw = await this.fetchRaw(clip, url);
      const input = raw instanceof ArrayBuffer ? raw.slice(0) : raw;
      this.buffers.set(clip, await ctx.decodeAudioData(input));
      this.rawAudio.delete(clip);
      // A late download must not start music after leaving the room or muting.
      if (clip === this.musicTrack) this.updateMusic();
    } catch {
      // Retry the missing asset on the next game.
      this.rawAudio.delete(clip);
      this.failed.add(clip);
    } finally {
      this.loading.delete(clip);
      this.loadPromises.delete(clip);
    }
  }

  private updateMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const scene = this.musicOff || this.muted ? 'idle' : this.scene;
    const buffer = this.buffers.get(this.musicTrack);
    // Keep the old loop playing until its replacement has decoded.
    if (this.track && (scene === 'idle' || (buffer && buffer !== this.track.source.buffer))) {
      this.track.level.gain.setTargetAtTime(0, now, 0.06);
      this.track.source.stop(now + 0.3);
      this.track = undefined;
    }
    if (scene === 'idle' || !buffer) return;
    if (!this.track) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = -3;
      const level = ctx.createGain();
      level.gain.value = 0;
      const duck = ctx.createGain();
      source.connect(filter).connect(level).connect(duck).connect(this.master);
      this.track = { source, filter, level, duck };
      if (this.speaking.size) this.duckSpeech(true);
      source.start();
    }
    // Keep the same playhead through exchanges. Only open the filter and raise the mix.
    const { cutoff, gain } = mix[scene];
    this.track.filter.frequency.setTargetAtTime(cutoff, now, 0.28);
    this.track.level.gain.setTargetAtTime(gain * (this.volume.music / 100), now, 0.18);
  }

  playDeal() {
    this.effect('deal', 0.48);
  }

  private effect(clip: Effect, volume: number, delay = 0, softenAt?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running' || this.muted || this.speech.effects === false || document.hidden) return;
    const buffer = this.buffers.get(clip);
    if (!buffer) return;
    if (!this.effectsBus) {
      this.effectsBus = ctx.createGain();
      this.effectsBus.connect(this.master);
    }
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = buffer;
    volume *= this.volume.effects / 100;
    level.gain.value = volume;
    if (softenAt !== undefined) level.gain.setTargetAtTime(volume * 0.32, ctx.currentTime + softenAt, 0.035);
    source.connect(level).connect(this.effectsBus);
    source.start(ctx.currentTime + delay);
  }

  private playCard(count: number, { weight, impact }: ReturnType<typeof cardSound>) {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const size = count === 1 ? 'single' : weight >= 0.8 ? 'stack' : 'group';
    const clip = ([size, 'group', 'single', 'stack'] as const).find(key => this.buffers.has(key));
    if (!clip) return;
    // Align the transient, allowing for the paper rustle before contact.
    const delay = Math.max(0, impact - { single: 0.03, group: 0.04, stack: 0.07 }[clip]);
    const now = ctx.currentTime + delay;
    if (this.track && !this.speaking.size) {
      const gain = this.track.duck.gain;
      gain.cancelScheduledValues(ctx.currentTime);
      gain.setTargetAtTime(0.45, Math.max(ctx.currentTime, now - 0.04), 0.018);
      gain.setTargetAtTime(1, now + 0.14, 0.12);
    }
    this.effect(clip, 0.39 + weight * 0.23, delay);
  }

  playEvents(events: readonly PublicGameEvent[], counter: boolean, view?: PlayerTableView, before?: PlayerTableView) {
    if (this.muted || this.speech.effects === false || document.hidden || view?.soloPause?.paused) return;
    const end = events.find(e => e.type === 'ROUND_ENDED');
    if (end) {
      if (view && (view.series?.result ?? end.winningTeam) !== view.viewerSeat % 2) this.effect('stack', 0.28);
      else this.effect('win', 0.46);
      return;
    }
    if ((view?.watchSpeed ?? 1) !== 1) return;
    const play = events.find(e => e.type === 'CARDS_PLAYED');
    const sound = play && cardSound(play, view);
    if (sound) sound.impact /= this.animationRate;
    if (play && sound) this.playCard(play.count, sound);
    // Keep the initial accent and take its tail down under the caller.
    const soften = sound?.cards && play?.seat !== view?.viewerSeat && this.speech.calls && this.buffers.has('calls')
      ? sound.impact : undefined;
    const accent = turnAccent(events, sound?.impact ?? 0, counter, before, view);
    if (accent) this.effect(accent.clip, accent.gain, accent.delay, soften === undefined ? undefined : soften + 0.05);
  }
}

export const soundEngine = new SoundEngine({ lake, table, single, group, stack, deal, duel, burn, win, parry, imprint, finish, calls, voices, pass });
