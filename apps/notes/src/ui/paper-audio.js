const MASTER_GAIN = 0.16;
const MIN_INTERVAL_MS = 35;

export const SOUND_RECIPES = Object.freeze({
  tap: {
    tone: [165, 110, 0.038, 'triangle', 0.5],
    noise: [900, 'lowpass', 0.018, 0.22]
  },
  commit: {
    tone: [95, 68, 0.13, 'sine', 0.85],
    noise: [550, 'lowpass', 0.06, 0.45]
  },
  complete: {
    tone: [180, 140, 0.03, 'triangle', 0.28],
    noise: [1150, 'bandpass', 0.075, 0.42]
  },
  page: {
    noise: [1050, 'lowpass', 0.13, 0.5]
  },
  open: {
    tone: [140, 185, 0.07, 'sine', 0.42],
    noise: [780, 'lowpass', 0.055, 0.2]
  },
  close: {
    tone: [170, 115, 0.065, 'sine', 0.4],
    noise: [450, 'lowpass', 0.04, 0.18]
  },
  toggle: {
    tone: [210, 145, 0.03, 'triangle', 0.42],
    noise: [2000, 'bandpass', 0.009, 0.16]
  },
  delete: {
    tone: [88, 62, 0.09, 'sine', 0.55],
    noise: [600, 'bandpass', 0.085, 0.38]
  },
  error: {
    tone: [112, 86, 0.065, 'triangle', 0.6],
    noise: [380, 'lowpass', 0.03, 0.2],
    repeat: 0.075
  },
  record: {
    tone: [130, 75, 0.09, 'sine', 0.7],
    noise: [1600, 'bandpass', 0.008, 0.2]
  }
});

function createNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 0.25);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.04 * white) / 1.04;
    data[i] = last * 2.8;
  }
  return buf;
}

function scheduleTone(ctx, out, spec, at) {
  const [f0, f1, dur, type, level] = spec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain);
  gain.connect(out);
  osc.start(at);
  osc.stop(at + dur + 0.01);
}

function scheduleNoise(engine, spec, at) {
  const [freq, filterType, dur, level] = spec;
  const ctx = engine.ctx;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  src.buffer = engine.noiseBuf;
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, at);
  filter.Q.value = filterType === 'bandpass' ? 1.1 : 0.7;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(engine.out);
  src.start(at);
  src.stop(at + dur + 0.01);
}

export class PaperAudioEngine {
  constructor(ctxFactory = null) {
    this.ctxFactory = ctxFactory;
    this.ctx = null;
    this.out = null;
    this.noiseBuf = null;
    this.lastPlayed = new Map();
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume?.().catch(() => {});
      }
      return;
    }
    const audioCtor =
      this.ctxFactory ||
      globalThis.AudioContext ||
      globalThis.webkitAudioContext;
    if (typeof audioCtor !== 'function') {
      return;
    }
    this.ctx = this.ctxFactory ? this.ctxFactory() : new audioCtor();
    this.out = this.ctx.createGain();
    this.out.gain.value = MASTER_GAIN;
    this.out.connect(this.ctx.destination);
    this.noiseBuf = createNoiseBuffer(this.ctx);
  }

  renderCue(recipe, at) {
    if (recipe.tone) {
      scheduleTone(this.ctx, this.out, recipe.tone, at);
    }
    if (recipe.noise) {
      scheduleNoise(this, recipe.noise, at);
    }
  }

  play(cue) {
    const recipe = SOUND_RECIPES[cue];
    const nowMs = Date.now();
    if (!recipe || nowMs - (this.lastPlayed.get(cue) || 0) < MIN_INTERVAL_MS) {
      return false;
    }
    this.lastPlayed.set(cue, nowMs);
    this.unlock();
    if (!this.ctx || this.ctx.state === 'closed') {
      return false;
    }
    const at = this.ctx.currentTime + 0.002;
    this.renderCue(recipe, at);
    if (recipe.repeat) {
      this.renderCue(recipe, at + recipe.repeat);
    }
    return true;
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend?.().catch(() => {});
    }
  }
}
