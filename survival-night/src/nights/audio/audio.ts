/**
 * Procedural audio: music and effects are synthesised with WebAudio, so the game
 * ships no sound files and works offline.
 *
 * The engine keeps separate music and SFX gains (the settings screen drives
 * them), never creates an AudioContext before a user gesture, and caps voices so
 * a busy wave cannot pile up thousands of nodes.
 */

export type SfxName =
  | 'ui'
  | 'shoot-pistol'
  | 'shoot-smg'
  | 'shoot-shotgun'
  | 'shoot-rifle'
  | 'shoot-flamer'
  | 'shoot-turret'
  | 'reload'
  | 'empty'
  | 'hit'
  | 'kill'
  | 'hurt'
  | 'pickup'
  | 'coin'
  | 'build'
  | 'base-hit'
  | 'night'
  | 'day'
  | 'wave'
  | 'death'
  | 'victory'
  | 'heal'
  | 'boss';

const MAX_VOICES = 26;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private nextBar = 0;
  private bar = 0;
  private voices = 0;
  private mode: 'menu' | 'lone' | 'zombie' | 'guard' = 'menu';
  private playing = false;

  musicVolume = 0.5;
  sfxVolume = 0.7;
  muted = false;

  /** Must be called from a user gesture (click/tap/keydown). */
  resume(): void {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ensure(): void {
    if (this.ctx) return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(ctx.destination);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicVolume * 0.35;
    this.musicGain.connect(this.master);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.master);

    // One second of white noise, reused by every percussive effect.
    const frames = Math.floor(ctx.sampleRate);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
  }

  setMusicVolume(value: number): void {
    this.musicVolume = Math.max(0, Math.min(1, value));
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicVolume * 0.35, this.ctx.currentTime, 0.05);
    }
  }

  setSfxVolume(value: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, value));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
    }
  }

  // ------------------------------------------------------------------- music

  /** Starts (or switches) the ambient score for a mode. */
  startMusic(mode: 'menu' | 'lone' | 'zombie' | 'guard'): void {
    this.ensure();
    if (!this.ctx) return;
    if (this.playing && this.mode === mode) return;
    this.mode = mode;
    this.playing = true;
    this.bar = 0;
    this.nextBar = this.ctx.currentTime + 0.1;
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 250);
    this.scheduleMusic();
  }

  stopMusic(): void {
    this.playing = false;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  /** Slow minor progression: menu is sparse, combat adds a heartbeat pulse. */
  private scheduleMusic(): void {
    const ctx = this.ctx;
    const out = this.musicGain;
    if (!ctx || !out || !this.playing) return;
    const barLength = this.mode === 'menu' ? 5.6 : 4.0;
    while (this.nextBar < ctx.currentTime + barLength * 2) {
      const roots =
        this.mode === 'menu'
          ? [55.0, 49.0, 43.65, 49.0]
          : this.mode === 'zombie'
            ? [49.0, 58.27, 43.65, 55.0]
            : [55.0, 43.65, 49.0, 41.2];
      const root = roots[this.bar % roots.length];
      const start = this.nextBar;
      // Detuned pad, two voices a fifth apart.
      this.pad(root, start, barLength * 0.98, out);
      this.pad(root * 1.5, start + 0.08, barLength * 0.9, out, 0.55);
      if (this.mode !== 'menu') {
        this.pad(root * 2, start + barLength / 2, barLength * 0.45, out, 0.3);
      }
      // Pulse: soft kick on each beat, doubles during night modes.
      const beats = this.mode === 'menu' ? 2 : 4;
      for (let i = 0; i < beats; i++) {
        this.thump(start + (i * barLength) / beats, this.mode === 'menu' ? 0.11 : 0.16, out);
      }
      // A distant bell motif every other bar.
      if (this.bar % 2 === 1) {
        const notes = [root * 4, root * 5, root * 6, root * 5];
        notes.forEach((freq, i) => this.bell(start + 0.5 + i * 0.62, freq, out));
      }
      this.bar += 1;
      this.nextBar += barLength;
    }
  }

  private pad(freq: number, start: number, length: number, out: GainNode, level = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 780;
    filter.Q.value = 0.7;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.16 * level, start + Math.min(1.2, length * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    for (const detune of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(gain);
      osc.start(start);
      osc.stop(start + length + 0.1);
    }
    gain.connect(filter);
    filter.connect(out);
  }

  private thump(start: number, level: number, out: GainNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, start);
    osc.frequency.exponentialRampToValueAtTime(44, start + 0.16);
    gain.gain.setValueAtTime(level, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    osc.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(start + 0.25);
  }

  private bell(start: number, freq: number, out: GainNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.055, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
    osc.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(start + 1.2);
  }

  // --------------------------------------------------------------------- sfx

  private budget(): boolean {
    if (this.voices > MAX_VOICES) return false;
    this.voices += 1;
    window.setTimeout(() => {
      this.voices = Math.max(0, this.voices - 1);
    }, 400);
    return true;
  }

  private noiseBurst(at: number, duration: number, freq: number, q: number, level: number, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx;
    const out = this.sfxGain;
    if (!ctx || !out || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(at);
    src.stop(at + duration + 0.02);
  }

  private tone(at: number, freq: number, duration: number, level: number, type: OscillatorType = 'sine', slideTo?: number): void {
    const ctx = this.ctx;
    const out = this.sfxGain;
    if (!ctx || !out) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.02, duration * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain);
    gain.connect(out);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  /** Plays one effect. Unknown names are ignored so callers can stay loose. */
  play(name: SfxName): void {
    this.ensure();
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    if (!this.budget()) return;
    const at = ctx.currentTime + 0.005;
    switch (name) {
      case 'ui':
        this.tone(at, 660, 0.07, 0.09, 'square');
        break;
      case 'shoot-pistol':
        this.noiseBurst(at, 0.12, 1300, 0.9, 0.5);
        this.tone(at, 190, 0.1, 0.22, 'square', 70);
        break;
      case 'shoot-smg':
        this.noiseBurst(at, 0.08, 1900, 0.8, 0.34);
        this.tone(at, 240, 0.06, 0.16, 'square', 90);
        break;
      case 'shoot-shotgun':
        this.noiseBurst(at, 0.26, 760, 0.7, 0.62);
        this.tone(at, 120, 0.22, 0.3, 'sawtooth', 45);
        break;
      case 'shoot-rifle':
        this.noiseBurst(at, 0.18, 1500, 1.1, 0.55);
        this.tone(at, 160, 0.16, 0.26, 'square', 55);
        break;
      case 'shoot-flamer':
        this.noiseBurst(at, 0.22, 480, 0.5, 0.3, 'lowpass');
        break;
      case 'shoot-turret':
        this.noiseBurst(at, 0.06, 2600, 1.2, 0.2);
        this.tone(at, 420, 0.05, 0.1, 'square', 200);
        break;
      case 'reload':
        this.noiseBurst(at, 0.05, 2200, 1.4, 0.22);
        this.noiseBurst(at + 0.12, 0.05, 1500, 1.4, 0.2);
        break;
      case 'empty':
        this.tone(at, 900, 0.04, 0.08, 'square');
        break;
      case 'hit':
        this.noiseBurst(at, 0.07, 900, 1.1, 0.24, 'lowpass');
        this.tone(at, 320, 0.05, 0.1, 'triangle', 180);
        break;
      case 'kill':
        this.noiseBurst(at, 0.22, 420, 0.6, 0.3, 'lowpass');
        this.tone(at, 180, 0.2, 0.14, 'sawtooth', 60);
        break;
      case 'hurt':
        this.tone(at, 300, 0.2, 0.24, 'sawtooth', 110);
        this.noiseBurst(at, 0.14, 700, 0.8, 0.2, 'lowpass');
        break;
      case 'heal':
        this.tone(at, 520, 0.14, 0.14, 'sine', 880);
        this.tone(at + 0.12, 780, 0.16, 0.12, 'sine', 1180);
        break;
      case 'pickup':
        this.tone(at, 620, 0.08, 0.14, 'triangle', 940);
        break;
      case 'coin':
        this.tone(at, 1180, 0.06, 0.12, 'triangle');
        this.tone(at + 0.06, 1560, 0.09, 0.1, 'triangle');
        break;
      case 'build':
        this.noiseBurst(at, 0.16, 340, 0.8, 0.32, 'lowpass');
        this.tone(at, 150, 0.18, 0.2, 'square', 90);
        break;
      case 'base-hit':
        this.tone(at, 90, 0.3, 0.34, 'sawtooth', 40);
        this.noiseBurst(at, 0.24, 260, 0.6, 0.3, 'lowpass');
        break;
      case 'night':
        this.tone(at, 220, 1.1, 0.2, 'sine', 82);
        this.noiseBurst(at, 0.9, 500, 0.4, 0.16, 'lowpass');
        break;
      case 'day':
        this.tone(at, 330, 0.9, 0.16, 'sine', 660);
        break;
      case 'wave':
        this.tone(at, 132, 0.7, 0.24, 'sawtooth', 176);
        this.noiseBurst(at, 0.5, 300, 0.5, 0.16, 'lowpass');
        break;
      case 'boss':
        this.tone(at, 70, 1.4, 0.34, 'sawtooth', 46);
        this.noiseBurst(at, 1.1, 220, 0.5, 0.24, 'lowpass');
        break;
      case 'death':
        this.tone(at, 260, 1.3, 0.3, 'sawtooth', 60);
        break;
      case 'victory':
        [523, 659, 784, 1046].forEach((freq, i) => this.tone(at + i * 0.16, freq, 0.5, 0.2, 'triangle'));
        break;
      default:
        break;
    }
  }

  /** Footstep, throttled by the caller (movement loop). */
  footstep(): void {
    this.ensure();
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    this.noiseBurst(ctx.currentTime, 0.05, 600 + Math.random() * 250, 1.6, 0.08, 'bandpass');
  }
}
