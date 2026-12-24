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
import table from '../assets/audio/table.mp3?url';

const cues: Record<'calls' | 'voices', Record<string, number[]>> = { calls: callTimes, voices: voiceTimes };
const passCues: Record<string, number[][]> = passTimes;
type Clip = 'pass' | 'table' | 'single' | 'group' | 'stack' | keyof typeof cues;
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
  private muted = false;
  private speech: SpeechOptions = { calls: true, voices: true, ace: '尖' };
  private speaking = new Map<AudioBufferSourceNode, keyof typeof cues>();
  private speechEnd = 0;
  private lastLine = -Infinity;
  private lastReading = new Map<string, boolean>();
  private passTakes = new Map<string, number>();
  private spoken = new Set<string>();
  private matchId?: string;
  private buffers = new Map<Clip, AudioBuffer>();
  private loading = new Set<Clip>();
  private failed = new Set<Clip>();
  private track?: { source: AudioBufferSourceNode; filter: BiquadFilterNode; level: GainNode; duck: GainNode };

  constructor(private readonly urls: Partial<Record<Clip, string>>) {}

  get hasMusic() { return !!this.urls.table; }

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
    } else if (this.ctx) {
      this.unlock();
      this.prepare();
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

  private prepare() {
    if (!this.ctx || this.scene === 'idle' || this.muted || document.hidden) return;
    for (const clip of ['pass', 'single', 'group', 'stack', 'calls', 'voices', 'table'] as const) {
      if ((clip === 'calls' || clip === 'voices') && !this.speech[clip]) continue;
      if (clip === 'pass' && !this.speech.calls && !this.speech.voices) continue;
      const url = this.urls[clip];
      if (!url || this.failed.has(clip) || this.loading.has(clip) || this.buffers.has(clip) || (clip === 'table' && this.musicOff)) continue;
      this.loading.add(clip);
      void this.load(clip, url, this.ctx);
    }
  }

  setSpeech(options: SpeechOptions) {
    this.speech = options;
    for (const channel of ['calls', 'voices'] as const) {
      if (!options[channel]) this.stopSpeech(channel);
    }
    this.prepare();
  }

  private stopSpeech(channel?: keyof typeof cues) {
    for (const [source, kind] of this.speaking) {
      if (channel && channel !== kind) continue;
      source.stop();
      this.speaking.delete(source);
    }
    if (!this.speaking.size) this.duckSpeech(false);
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
    // Leave the initial snap of the cards clear of the first syllable.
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
      this.speaking.set(source, kind);
      source.onended = () => {
        if (this.speaking.delete(source) && !this.speaking.size) this.duckSpeech(false);
      };
      source.start(at, cue[0], cue[1]);
      queued = true;
      at += cue[1];
      this.speechEnd = at;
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
        at = now + 0.04;
        if (this.speaking.size && this.speechEnd > at) {
          if (this.speechEnd <= now + 0.25) at = this.speechEnd + 0.02;
          else this.stopSpeech();
        }
        queue(speaker === undefined ? 'calls' : 'voices', takes[index], 'pass');
      }
    }

    const play = events.find(e => e.type === 'CARDS_PLAYED');
    const last = view.currentTrick.lastPlay ?? view.currentTrick.uncontestedBurn;
    if (play && this.speech.calls && play.seat !== view.viewerSeat && last?.seat === play.seat &&
        last.cards.length === play.count && this.buffers.has('calls')) {
      // Let the previous line finish if it fits before the next call.
      if (this.speechEnd > at) this.stopSpeech();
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
      for (const phrase of phrases) {
        if (phrase.startsWith('attach') || phrase.startsWith('hang') || /^(SJ|BJ)\d/.test(phrase)) at += 0.045;
        queue('calls', cues.calls[phrase]);
      }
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
      const response = await fetch(url);
      if (!response.ok) throw new Error('音频加载失败');
      this.buffers.set(clip, await ctx.decodeAudioData(await response.arrayBuffer()));
      // A late download must not start music after leaving the room or muting.
      if (clip === 'table') this.updateMusic();
    } catch {
      // Retry the missing asset on the next game.
      this.failed.add(clip);
    } finally {
      this.loading.delete(clip);
    }
  }

  private updateMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    if (this.scene === 'idle' || this.musicOff || this.muted) {
      if (this.track) {
        this.track.level.gain.setTargetAtTime(0, now, 0.06);
        this.track.source.stop(now + 0.3);
        this.track = undefined;
      }
      return;
    }
    const buffer = this.buffers.get('table');
    if (!buffer) return;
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
    const { cutoff, gain } = mix[this.scene];
    this.track.filter.frequency.setTargetAtTime(cutoff, now, 0.28);
    this.track.level.gain.setTargetAtTime(gain, now, 0.18);
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.08, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || document.hidden || ctx.state !== 'running') return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration);
  }

  private playCard(count: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const size = count === 1 ? 'single' : count < 5 ? 'group' : 'stack';
    const buffer = this.buffers.get(size) ?? this.buffers.get('group') ?? this.buffers.get('single') ?? this.buffers.get('stack');
    if (!buffer) return;
    // Match the first landing in the 420ms card flight, without delaying reduced motion.
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.22;
    const now = ctx.currentTime + delay;
    if (this.track && !this.speaking.size) {
      const gain = this.track.duck.gain;
      gain.cancelScheduledValues(ctx.currentTime);
      gain.setTargetAtTime(0.45, Math.max(ctx.currentTime, now - 0.04), 0.018);
      gain.setTargetAtTime(1, now + 0.14, 0.12);
    }
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = buffer;
    level.gain.value = 0.48;
    source.connect(level).connect(this.master);
    source.start(now);
  }

  playEvents(events: readonly PublicGameEvent[], counter: boolean) {
    if (this.muted || document.hidden) return;
    const play = events.find(e => e.type === 'CARDS_PLAYED');
    if (play) this.playCard(play.count);
    // A burn may also trigger a duel. Play only the most important accent.
    if (events.some(e => e.type === 'ROUND_ENDED')) this.playWin();
    else if (events.some(e => e.type === 'BURN_STARTED')) this.playBurn();
    else if (events.some(e => e.type === 'GOUJI_TRIGGERED')) this.playGouji(counter);
  }

  private playGouji(counter: boolean) {
    this.tone(146.83, 0.23, 'sine', 0.12);
    this.tone(counter ? 587.33 : 440, 0.22, 'triangle', 0.08, 0.34);
    this.tone(counter ? 880 : 659.25, 0.38, 'sine', 0.09, counter ? 0.47 : 0.59);
  }

  private playBurn() {
    this.tone(180, 0.18, 'sawtooth', 0.09, 0);
    this.tone(360, 0.22, 'sawtooth', 0.08, 0.08);
    this.tone(540, 0.26, 'triangle', 0.1, 0.16);
  }

  private playWin() {
    this.tone(523.25, 0.14, 'triangle', 0.1, 0);
    this.tone(659.25, 0.14, 'triangle', 0.1, 0.12);
    this.tone(783.99, 0.25, 'triangle', 0.12, 0.24);
  }
}

export const soundEngine = new SoundEngine({ table, single, group, stack, calls, voices, pass });
