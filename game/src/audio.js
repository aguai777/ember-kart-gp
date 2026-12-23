// audio.js — tiny WebAudio synth: engine hum tied to speed, countdown
// beeps, pickup chime, boost whoosh, spin thud. No audio files, and it
// only starts after the player's first click or keypress.
'use strict';

EK.Sfx = {
  ctx: null, engineOsc: null, engineGain: null, muted: false,

  ensure() {
    if (this.ctx || typeof window.AudioContext === 'undefined') return;
    const ctx = new window.AudioContext();
    this.ctx = ctx;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 720;
    this.engineOsc.connect(filter).connect(this.engineGain).connect(ctx.destination);
    this.engineOsc.start();
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.engineGain) this.engineGain.gain.value = 0;
    return this.muted;
  },

  engine(speedRatio, live) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const freq = 55 + Math.abs(speedRatio) * 165;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineGain.gain.setTargetAtTime(live ? 0.028 : 0, t, 0.08);
  },

  tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(vol || 0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  },

  beep(final) { this.tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.05); },
  pickup() { this.tone(660, 0.12, 'sine', 0.07, 990); },
  itemReady() { this.tone(880, 0.14, 'triangle', 0.08, 1320); },
  boost() { this.tone(220, 0.45, 'sawtooth', 0.05, 880); },
  hit() { this.tone(180, 0.35, 'square', 0.07, 60); },
  lap() { this.tone(784, 0.16, 'triangle', 0.08); setTimeout(() => this.tone(1046, 0.22, 'triangle', 0.08), 130); },
  finish() {
    [523, 659, 784, 1046].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.3, 'triangle', 0.09), i * 150));
  }
};
