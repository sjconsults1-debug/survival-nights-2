/**
 * Tiny WebAudio synth — no audio files, everything is generated.
 * Sounds are deliberately short and throttled so combat does not turn into noise.
 */

import type { SfxName } from '../game/types';

interface Voice {
  freq: number;
  to?: number;
  type: OscillatorType;
  dur: number;
  gain: number;
  attack?: number;
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lastPlayed: Partial<Record<SfxName, number>> = {};
  muted = false;

  constructor(muted = false) {
    this.muted = muted;
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.42;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
  }

  play(name: SfxName, gainScale = 1): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.master) return;
    const now = performance.now();
    const minGap: Partial<Record<SfxName, number>> = {
      shoot: 55,
      hit: 45,
      doorHit: 220,
      coin: 260,
      zap: 70,
      cryo: 70,
      cannon: 90,
    };
    const gap = minGap[name] ?? 30;
    if (this.lastPlayed[name] && now - (this.lastPlayed[name] as number) < gap) return;
    this.lastPlayed[name] = now;

    const t = this.ctx.currentTime;
    const voice = (v: Voice): void => {
      if (!this.ctx || !this.master) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq, t);
      if (v.to && v.to !== v.freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, v.to), t + v.dur);
      const peak = Math.max(0.0001, v.gain * gainScale);
      const attack = v.attack ?? 0.005;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + v.dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + v.dur + 0.02);
    };

    const noise = (dur: number, gain: number, freq: number, q = 1): void => {
      if (!this.ctx || !this.master) return;
      const length = Math.ceil(this.ctx.sampleRate * dur);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      filter.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.value = gain * gainScale;
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start(t);
    };

    switch (name) {
      case 'click':
        voice({ freq: 520, to: 380, type: 'square', dur: 0.06, gain: 0.05 });
        break;
      case 'build':
        voice({ freq: 240, to: 380, type: 'triangle', dur: 0.12, gain: 0.12 });
        voice({ freq: 380, to: 520, type: 'triangle', dur: 0.1, gain: 0.07 });
        noise(0.09, 0.05, 900);
        break;
      case 'coin':
        voice({ freq: 980, type: 'sine', dur: 0.07, gain: 0.08 });
        voice({ freq: 1420, type: 'sine', dur: 0.1, gain: 0.05 });
        break;
      case 'shoot':
        noise(0.05, 0.1, 2200, 2);
        voice({ freq: 320, to: 160, type: 'square', dur: 0.05, gain: 0.045 });
        break;
      case 'cannon':
        noise(0.22, 0.16, 420, 0.8);
        voice({ freq: 140, to: 45, type: 'sine', dur: 0.28, gain: 0.2 });
        break;
      case 'zap':
        noise(0.1, 0.1, 3200, 3);
        voice({ freq: 900, to: 220, type: 'sawtooth', dur: 0.12, gain: 0.06 });
        break;
      case 'cryo':
        noise(0.12, 0.07, 4200, 2);
        voice({ freq: 1300, to: 700, type: 'sine', dur: 0.13, gain: 0.05 });
        break;
      case 'hit':
        noise(0.06, 0.1, 800, 1.2);
        voice({ freq: 180, to: 90, type: 'square', dur: 0.06, gain: 0.05 });
        break;
      case 'doorHit':
        noise(0.16, 0.14, 220, 0.7);
        voice({ freq: 95, to: 45, type: 'sine', dur: 0.22, gain: 0.22 });
        break;
      case 'waveStart':
        voice({ freq: 220, type: 'sawtooth', dur: 0.5, gain: 0.09 });
        voice({ freq: 277, type: 'sawtooth', dur: 0.55, gain: 0.07 });
        voice({ freq: 330, type: 'sawtooth', dur: 0.6, gain: 0.06 });
        noise(0.4, 0.06, 300);
        break;
      case 'waveClear':
        voice({ freq: 523, type: 'triangle', dur: 0.14, gain: 0.1 });
        voice({ freq: 659, type: 'triangle', dur: 0.14, gain: 0.09 });
        voice({ freq: 784, type: 'triangle', dur: 0.22, gain: 0.09 });
        break;
      case 'levelUp':
        voice({ freq: 660, type: 'square', dur: 0.1, gain: 0.06 });
        voice({ freq: 880, type: 'square', dur: 0.1, gain: 0.055 });
        voice({ freq: 1180, type: 'square', dur: 0.16, gain: 0.05 });
        break;
      case 'lose':
        voice({ freq: 220, to: 70, type: 'sawtooth', dur: 0.9, gain: 0.16 });
        voice({ freq: 160, to: 50, type: 'square', dur: 1.1, gain: 0.08 });
        noise(0.6, 0.09, 180);
        break;
      case 'alarm':
        voice({ freq: 740, type: 'square', dur: 0.12, gain: 0.07 });
        voice({ freq: 560, type: 'square', dur: 0.16, gain: 0.06 });
        break;
    }
  }
}
