/// <reference types="vite/client" />

import type { PlayerTableView, PublicGameEvent } from '@gouji/shared';
import { botVoice, cardCall, reaction, recordedCall, type SpeechOptions } from './speech.js';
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
import win from '../assets/audio/win.wav?url';
import lake from '../assets/audio/lake.mp3?url';
import table from '../assets/audio/table.mp3?url';

const cues: Record<'calls' | 'voices', Record<string, number[]>> = { calls: callTimes, voices: voiceTimes };
const passCues: Record<string, number[][]> = passTimes;
export type MusicTrack = 'lake' | 'table';
type Effect = 'single' | 'group' | 'stack' | 'deal' | 'duel' | 'burn' | 'win';
type Clip = 'pass' | MusicTrack | Effect | keyof typeof cues;
export type MusicScene = 'idle' | 'play' | 'duel' | 'urgent';

const mix = {
  play:   { gain: 0.16, cutoff: 4200 },
  duel:   { gain: 0.22, cutoff: 9600 },
  urgent: { gain: 0.25, cutoff: 16000 },
};

export class SoundEngine {
  private ctx?: AudioContext;
  private master?: GainNode;
  private scene: MusicScene = 'idle';
  private musicOff = false;
  private musicTrack: MusicTrack;
  private muted = false;
  private speech: SpeechOptions = { calls: true, voices: true, ace: '尖' };
  private speaking = new Map<AudioBufferSourceNode, {
    channel: keyof typeof cues; clip: Clip; gain: AudioParam; start: number; end: number;
  }>();
  private lastLine = -Infinity;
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
      this.stopSpeech();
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
      this.setScene('idle');
    };
  }

  setMuted(value: boolean) {
    this.muted = value;
    if (value) this.stopSpeech();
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
    if ((clip === 'calls' || clip === 'voices') && !this.speech[clip]) return false;
    if (clip === 'pass' && !this.speech.calls && !this.speech.voices) return false;
    if (clip === this.musicTrack && this.musicOff) return false;
    return !!this.urls[clip];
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
      'deal', 'single', 'group', 'stack', 'pass', 'duel', 'burn', 'win',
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
    for (const clip of ['deal', 'pass', 'single', 'group', 'stack', 'duel', 'burn', 'win', 'calls', 'voices', this.musicTrack] as const) {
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
    for (const channel of ['calls', 'voices'] as const) {
      if (!options[channel]) this.stopSpeech(channel);
    }
    this.prepare();
    if (this.warmed && !this.ctx) void this.warmUp(this.musicOff);
  }

  private stopSpeech(channel?: keyof typeof cues, mode: 'immediate' | 'fade' | 'keepCall' = 'immediate') {
    const now = this.ctx?.currentTime ?? 0;
    for (const [source, line] of this.speaking) {
      if (channel && channel !== line.channel) continue;
      if (mode === 'keepCall' && line.clip === 'calls') continue;
      if (mode !== 'immediate' && line.start <= now && line.end > now) {
        line.gain.setTargetAtTime(0, now, 0.003);
        source.stop(now + 0.015);
      } else source.stop();
      this.speaking.delete(source);
    }
    if (!this.speaking.size) this.duckSpeech(false);
  }

  // Finish a rank already being spoken, but discard queued chatter or
  // passes (including the narrator's pass on the calls channel).
  private nextSpeechStart(now: number, next: 'play' | 'pass') {
    const passing = next === 'pass';
    // Leave the initial snap of the cards clear of the first syllable.
    const at = now + (passing ? 0.04 : 0.28);
    let end = 0, callEnd = 0, reading = false;
    for (const line of this.speaking.values()) {
      end = Math.max(end, line.end);
      if (line.clip !== 'calls') continue;
      callEnd = Math.max(callEnd, line.end);
      if (line.start <= now && now < line.end) reading = true;
    }
    if (end <= at) return at;
    if (reading && callEnd <= now + (passing ? 0.8 : 0.48)) {
      this.stopSpeech(undefined, 'keepCall');
      return Math.max(at, callEnd + 0.035);
    }
    if (passing && end <= now + 0.25) return end + 0.02;
    this.stopSpeech(undefined, 'fade');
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
        this.scene === 'idle' || view.phase !== 'PLAYING' || view.soloPause?.paused) return;
    if (this.matchId !== view.matchId) {
      this.matchId = view.matchId;
      this.spoken.clear();
      this.lastReading.clear();
      this.passTakes.clear();
      this.lastLine = -Infinity;
    }
    const now = ctx.currentTime;
    let at = now + 0.28;
    let queued = false;
    const queue = (kind: keyof typeof cues, cue: number[] | undefined, clip: Clip = kind) => {
      const buffer = this.buffers.get(clip);
      if (!buffer || !cue) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = kind === 'calls' ? 0.76 : 0.68;
      source.connect(gain).connect(master);
      this.speaking.set(source, { channel: kind, clip, gain: gain.gain, start: at, end: at + cue[1] });
      source.onended = () => {
        if (this.speaking.delete(source) && !this.speaking.size) this.duckSpeech(false);
      };
      source.start(at, cue[0], cue[1]);
      queued = true;
      at += cue[1];
    };

    // Passes are moves, not one-off reactions. Use the actual passer even when
    // the last pass cleared the trick and awarded the lead to another seat.
    const passed = events.find(e => e.type === 'PLAYER_PASSED');
    if (passed && this.buffers.has('pass')) {
      const speaker = this.speech.voices ? botVoice(view, passed.seat) : undefined;
      const key = speaker === undefined ? 'narrator' : String(speaker);
      const takes = passCues[key];
      if (takes?.length && (speaker !== undefined || this.speech.calls)) {
        const index = this.passTakes.get(key) ?? 0;
        this.passTakes.set(key, (index + 1) % takes.length);
        at = this.nextSpeechStart(now, 'pass');
        queue(speaker === undefined ? 'calls' : 'voices', takes[index], 'pass');
      }
    }

    const play = events.find(e => e.type === 'CARDS_PLAYED');
    const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
    if (play && this.speech.calls && play.seat !== view.viewerSeat && last?.seat === play.seat &&
        last.cards.length === play.count && this.buffers.has('calls')) {
      // Let the previous line finish if it fits before the next call.
      at = this.nextSpeechStart(now, 'play');
      const words = cardCall(last.cards, this.speech.ace);
      const phrases = recordedCall(words, cues.calls);
      const first = phrases[0];
      // Use a fuller reading on the lead, a short reply when following.
      // Rotate real takes on repeats without changing playback speed or pitch.
      if (phrases.length === 1 && cues.calls['alt ' + first]) {
        const previous = this.lastReading.get(first);
        const alternate = previous === undefined ? view.currentTrick.history.length === 1 : !previous;
        this.lastReading.set(first, alternate);
        if (alternate) phrases[0] = 'alt ' + first;
      }
      // The cuts already include the breath between phrases. Schedule on
      // the same audio clock without inserting a second gap for attachments.
      for (const phrase of phrases) queue('calls', cues.calls[phrase]);
    } else if (this.speaking.size && !queued) return;

    const line = this.speech.voices && this.buffers.has('voices') && reaction(view, events, seq, counter);
    if (line && !this.spoken.has(line.key) && now - this.lastLine >= line.cooldown && at - now < 1.4) {
      if (this.speaking.size) at += 0.14;
      this.lastLine = at;
      this.spoken.add(line.key);
      queue('voices', cues.voices[line.key]);
    }
    if (this.speaking.size) this.duckSpeech(true);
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
    this.track.level.gain.setTargetAtTime(gain, now, 0.18);
  }

  playDeal() {
    this.effect('deal', 0.48);
  }

  private effect(clip: Effect, volume: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running' || this.muted || document.hidden) return;
    const buffer = this.buffers.get(clip);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = buffer;
    level.gain.value = volume;
    source.connect(level).connect(this.master);
    source.start(ctx.currentTime + delay);
  }

  private playCard(count: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const size = count === 1 ? 'single' : count < 5 ? 'group' : 'stack';
    const clip = ([size, 'group', 'single', 'stack'] as const).find(key => this.buffers.has(key));
    if (!clip) return;
    // Match the first landing in the 420ms card flight, without delaying reduced motion.
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.22;
    const now = ctx.currentTime + delay;
    if (this.track && !this.speaking.size) {
      const gain = this.track.duck.gain;
      gain.cancelScheduledValues(ctx.currentTime);
      gain.setTargetAtTime(0.45, Math.max(ctx.currentTime, now - 0.04), 0.018);
      gain.setTargetAtTime(1, now + 0.14, 0.12);
    }
    this.effect(clip, 0.48, delay);
  }

  playEvents(events: readonly PublicGameEvent[], counter: boolean) {
    if (this.muted || document.hidden) return;
    const play = events.find(e => e.type === 'CARDS_PLAYED');
    if (play) this.playCard(play.count);
    // A burn may also trigger a duel. Play only the most important accent.
    if (events.some(e => e.type === 'ROUND_ENDED')) this.effect('win', 0.46);
    else if (events.some(e => e.type === 'BURN_STARTED')) this.effect('burn', 0.23);
    else if (events.some(e => e.type === 'GOUJI_TRIGGERED')) this.effect('duel', counter ? 0.46 : 0.34);
  }
}

export const soundEngine = new SoundEngine({ lake, table, single, group, stack, deal, duel, burn, win, calls, voices, pass });
