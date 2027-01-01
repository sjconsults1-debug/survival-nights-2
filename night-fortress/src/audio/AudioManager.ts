/**
 * All sound is synthesised with the Web Audio API: a low wind drone, a sparse
 * creak generator, footsteps and UI chimes. No audio files, no network calls.
 * The context only starts after a user gesture, as browsers require.
 */

import { GAME_CONFIG } from '../config/gameConfig';

type Ctx = AudioContext;

export class AudioManager {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private creakTimer: number | null = null;
  private started = false;
  private muted = false;

  get isRunning(): boolean {
    return this.started && !this.muted;
  }

  async start(): Promise<void> {
    if (this.started) {
      await this.ctx?.resume().catch(() => undefined);
      return;
    }
    const AudioCtor =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    try {
      const ctx = new AudioCtor();
      await ctx.resume().catch(() => undefined);
      this.ctx = ctx;
      const master = ctx.createGain();
      master.gain.value = GAME_CONFIG.audio.masterVolume;
      master.connect(ctx.destination);
      this.master = master;
      this.started = true;
      this.startDrone();
      this.scheduleCreak();
    } catch {
      this.ctx = null;
    }
  }

  private startDrone(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.0;
    droneGain.connect(master);
    droneGain.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 3);
    this.droneGain = droneGain;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 2.5;
    filter.connect(droneGain);

    for (const [freq, detune, gain] of [
      [55, -6, 0.5],
      [82.5, 4, 0.28],
      [110, 9, 0.16],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(filter);
      osc.start();
    }

    // Slow swell so the pad breathes instead of sitting flat.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();

    // Wind hiss.
    const noiseBuffer = this.makeNoiseBuffer(2, 'pink');
    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 480;
      noiseFilter.Q.value = 0.7;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.05;
      noise.connect(noiseFilter).connect(noiseGain).connect(master);
      noise.start();
    }
  }

  private makeNoiseBuffer(seconds: number, kind: 'white' | 'pink'): AudioBuffer | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === 'white') {
        data[i] = white * 0.6;
      } else {
        last = last * 0.96 + white * 0.14;
        data[i] = last;
      }
    }
    return buffer;
  }

  private scheduleCreak(): void {
    if (this.creakTimer !== null) window.clearTimeout(this.creakTimer);
    const delay = 6000 + Math.random() * 12000;
    this.creakTimer = window.setTimeout(() => {
      this.creak();
      this.scheduleCreak();
    }, delay);
  }

  private creak(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const start = 180 + Math.random() * 220;
    osc.frequency.setValueAtTime(start, now);
    osc.frequency.exponentialRampToValueAtTime(start * (0.5 + Math.random() * 0.4), now + 1.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 700;
    filter.Q.value = 4;
    osc.connect(filter).connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + 1.8);
  }

  /** Short footstep thud, triggered on the walk cycle. */
  footstep(running = false): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    const buffer = this.makeNoiseBuffer(0.12, 'white');
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = running ? 900 : 620;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    src.connect(filter).connect(gain).connect(master);
    src.start(now);
  }

  /** Soft two-note chime for interactions. */
  chime(kind: 'claim' | 'deny' | 'jump' = 'claim'): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.muted) return;
    const now = ctx.currentTime;
    const notes = kind === 'claim' ? [523.25, 783.99] : kind === 'jump' ? [392] : [220, 174.61];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const start = now + index * 0.09;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(gain).connect(master);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : GAME_CONFIG.audio.masterVolume, this.ctx.currentTime, 0.1);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  dispose(): void {
    if (this.creakTimer !== null) window.clearTimeout(this.creakTimer);
    this.creakTimer = null;
    this.droneGain?.disconnect();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
    this.started = false;
  }
}
