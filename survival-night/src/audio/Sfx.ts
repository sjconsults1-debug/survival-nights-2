/**
 * Tiny synthesised sound effects and an ambient drone, all generated with the
 * Web Audio API so the game ships without audio files. Everything is guarded
 * so headless tests (no AudioContext) simply stay silent.
 */

import { DEFAULT_SETTINGS, type Settings } from '../systems/SaveSystem';

export type SfxName = 'coin' | 'build' | 'hit' | 'door' | 'alert' | 'win' | 'lose' | 'click' | 'shield';

interface Tone {
  freq: number;
  to?: number;
  type: OscillatorType;
  duration: number;
  gain: number;
}

const TONES: Record<SfxName, Tone> = {
  coin: { freq: 880, to: 1320, type: 'triangle', duration: 0.09, gain: 0.12 },
  build: { freq: 220, to: 320, type: 'square', duration: 0.16, gain: 0.1 },
  hit: { freq: 140, to: 70, type: 'sawtooth', duration: 0.12, gain: 0.13 },
  door: { freq: 90, to: 55, type: 'square', duration: 0.2, gain: 0.16 },
  alert: { freq: 440, to: 660, type: 'triangle', duration: 0.24, gain: 0.12 },
  win: { freq: 523, to: 784, type: 'triangle', duration: 0.5, gain: 0.14 },
  lose: { freq: 220, to: 110, type: 'sawtooth', duration: 0.7, gain: 0.14 },
  click: { freq: 620, to: 620, type: 'sine', duration: 0.05, gain: 0.06 },
  shield: { freq: 320, to: 520, type: 'sine', duration: 0.3, gain: 0.1 },
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private ambient: { osc: OscillatorNode; gain: GainNode } | null = null;
  private settings: Settings = DEFAULT_SETTINGS;

  setSettings(settings: Settings): void {
    this.settings = settings;
    this.applyVolume();
  }

  /** Called from the first user gesture, as browsers require. */
  unlock(): void {
    if (this.ctx) return;
    const Ctor = typeof window !== 'undefined' ? window.AudioContext : undefined;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      this.ctx = null;
    }
  }

  private applyVolume(): void {
    if (this.ambient) {
      this.ambient.gain.gain.value = this.settings.muted ? 0 : this.settings.music * 0.05;
    }
  }

  play(name: SfxName): void {
    if (!this.ctx || this.settings.muted || this.settings.sfx <= 0) return;
    const tone = TONES[name];
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.freq, now);
    if (tone.to !== undefined && tone.to !== tone.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, tone.to), now + tone.duration);
    }
    gain.gain.setValueAtTime(tone.gain * this.settings.sfx, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.duration);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + tone.duration + 0.02);
  }

  startAmbient(): void {
    if (!this.ctx || this.ambient) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    lfo.frequency.value = 0.12;
    lfoGain.gain.value = 6;
    lfo.connect(lfoGain).connect(osc.frequency);
    gain.gain.value = this.settings.muted ? 0 : this.settings.music * 0.05;
    osc.connect(gain).connect(this.ctx.destination);
    osc.start();
    lfo.start();
    this.ambient = { osc, gain };
  }

  stopAmbient(): void {
    if (!this.ambient) return;
    try {
      this.ambient.osc.stop();
    } catch {
      /* already stopped */
    }
    this.ambient = null;
  }
}
