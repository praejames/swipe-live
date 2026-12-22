/* ==========================================================================
   Swipe Live — Emotion-Driven Offline Sound Effects Engine (Web Audio API)
   Zero external MP3 files required — works 100% offline!
   ========================================================================== */

class SwipeSFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  ready() {
    if (this.muted) return false;
    this.unlock();
    return Boolean(this.ctx);
  }

  tone(freq, start, duration, type = 'sine', gain = 0.16, slideTo = null) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + start + duration);
    }
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(ctx.currentTime + start);
    osc.stop(ctx.currentTime + start + duration + 0.02);
  }

  noise(duration, filterFreq = 1200, gain = 0.12) {
    const ctx = this.ctx;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(filterFreq * 0.4, ctx.currentTime + duration);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start();
    src.stop(ctx.currentTime + duration + 0.02);
  }

  whoosh() {
    if (!this.ready()) return;
    this.noise(0.14, 1800, 0.14);
  }

  correct() {
    if (!this.ready()) return;
    this.tone(523.25, 0, 0.14, 'triangle', 0.18);
    this.tone(659.25, 0.065, 0.16, 'triangle', 0.18);
    this.tone(783.99, 0.13, 0.30, 'sine', 0.22);
  }

  wrong() {
    if (!this.ready()) return;
    this.tone(240, 0, 0.18, 'sawtooth', 0.08, 175);
    this.tone(185, 0.11, 0.24, 'triangle', 0.14, 130);
  }

  later() {
    if (!this.ready()) return;
    this.tone(360, 0, 0.13, 'sine', 0.14, 620);
    this.tone(540, 0.09, 0.16, 'triangle', 0.11, 700);
  }

  trash() {
    if (!this.ready()) return;
    this.noise(0.18, 900, 0.18);
    this.tone(180, 0, 0.16, 'sine', 0.12, 90);
  }

  tick(urgent = false) {
    if (!this.ready()) return;
    this.tone(urgent ? 980 : 620, 0, 0.045, 'square', urgent ? 0.06 : 0.028);
  }

  handoff() {
    if (!this.ready()) return;
    this.tone(440, 0, 0.16, 'sine', 0.14);
    this.tone(587.33, 0.12, 0.28, 'sine', 0.16);
  }

  flipReady() {
    if (!this.ready()) return;
    this.noise(0.08, 2200, 0.12);
    this.tone(493.88, 0.02, 0.1, 'triangle', 0.12);
  }

  startGame() {
    if (!this.ready()) return;
    this.tone(392, 0, 0.14, 'triangle', 0.18);
    this.tone(523.25, 0.10, 0.14, 'triangle', 0.18);
    this.tone(659.25, 0.20, 0.16, 'triangle', 0.18);
    this.tone(783.99, 0.30, 0.38, 'sine', 0.22);
  }

  rankMove() {
    if (!this.ready()) return;
    this.tone(520 + Math.random() * 140, 0, 0.08, 'triangle', 0.10);
  }

  drumroll(durationMs = 1500) {
    if (!this.ready()) return;
    const steps = Math.floor(durationMs / 65);
    for (let i = 0; i < steps; i += 1) {
      const t = i * 0.065;
      const intensity = 0.03 + (i / steps) * 0.11;
      this.tone(110 + (i % 2) * 18, t, 0.055, 'triangle', intensity, 85);
    }
  }

  fanfare() {
    if (!this.ready()) return;
    this.tone(523.25, 0, 0.22, 'triangle', 0.18);
    this.tone(659.25, 0.11, 0.22, 'triangle', 0.18);
    this.tone(783.99, 0.22, 0.24, 'triangle', 0.19);
    this.tone(1046.5, 0.35, 0.72, 'triangle', 0.24);
    this.tone(523.25, 0.35, 0.72, 'sine', 0.16);
    this.tone(783.99, 0.35, 0.72, 'sine', 0.14);
  }

  playByName(name) {
    if (typeof this[name] === 'function') this[name]();
  }
}

window.swipeSFX = new SwipeSFX();
