// src/client/src/audio.ts
//
// Procedural background soundtrack via the Web Audio API — no external audio
// files to license or load. A low detuned drone + slow filter sweep for the
// "cold lab" bed, a sparse pulse, and a tension layer whose volume/pulse
// speed scale with how close/aware ARIA is (driven by GameScene).

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private tensionGain!: GainNode;
  private started = false;
  private musicOn = true;
  private pulseInterval = 2200;
  private pulseTO: ReturnType<typeof setTimeout> | null = null;

  ensureStarted(): void {
    if (this.started) return;
    this.started = true;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.musicOn ? 0.5 : 0;
    this.master.connect(ctx.destination);

    // low drone pad through a slowly sweeping lowpass filter
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    filter.connect(this.master);

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.32;
    droneGain.connect(filter);

    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 55; // A1
    const o2 = ctx.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.value = 55 * 1.006; // slight detune for width
    o1.connect(droneGain);
    o2.connect(droneGain);
    o1.start();
    o2.start();

    // slow LFO sweeping the filter cutoff so the drone breathes
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 130;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    // tension layer: thin, higher oscillator, silent until danger raises it
    this.tensionGain = ctx.createGain();
    this.tensionGain.gain.value = 0;
    this.tensionGain.connect(this.master);
    const t1 = ctx.createOscillator();
    t1.type = 'sawtooth';
    t1.frequency.value = 220;
    t1.connect(this.tensionGain);
    t1.start();

    this.schedulePulse();
  }

  private schedulePulse(): void {
    if (this.pulseTO) clearTimeout(this.pulseTO);
    this.pulseTO = setTimeout(() => {
      this.blip();
      this.schedulePulse();
    }, this.pulseInterval);
  }

  private blip(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    g.connect(this.master);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 110;
    o.connect(g);
    o.start(now);
    o.stop(now + 0.55);
  }

  /** level: 0 (calm) .. 1 (max danger) — raises tension volume, speeds the pulse */
  setTension(level: number): void {
    if (!this.ctx) return;
    const clamped = Math.max(0, Math.min(1, level));
    const now = this.ctx.currentTime;
    this.tensionGain.gain.cancelScheduledValues(now);
    this.tensionGain.gain.linearRampToValueAtTime(clamped * 0.16, now + 0.6);
    this.pulseInterval = Math.max(420, 2200 - clamped * 1750);
  }

  toggle(): boolean {
    this.musicOn = !this.musicOn;
    if (this.ctx) {
      this.master.gain.linearRampToValueAtTime(this.musicOn ? 0.5 : 0, this.ctx.currentTime + 0.3);
    }
    return this.musicOn;
  }
}

export const audio = new AudioEngine();

export function updateMuteButtons(on: boolean): void {
  document.querySelectorAll('.mute-btn').forEach((b) => {
    b.textContent = on ? '🔊' : '🔇';
  });
}