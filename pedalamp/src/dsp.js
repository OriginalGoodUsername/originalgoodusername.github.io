import { DERIVED } from './derived.js';

// Audio model choices, not measured hardware properties. See REVIEW_ME.md.
export const MODEL = Object.freeze({
  ceilingDb: -15, masterMinDb: -50, masterMaxDb: -10, masterDefault: 0.45,
  dsPositive: 0.50, dsNegative: 0.42, muffThreshold: 0.50,
  muffGainMin: 3, muffGainMax: 22, stageLowpassHz: 6500, muffScoopHz: 750, muffScoopDb: -6,
  bassHz: 120, midHz: 750, trebleHz: 2800, cabinetHighpassHz: 65,
  cabinetLowpassHz: 4800, feedbackRms: 0.04, feedbackConcentration: 0.80,
  feedbackSeconds: 0.70, overloadRms: 0.85, overloadSeconds: 0.18,
  duckDb: -34, limiterReleaseSeconds: 0.08,
});
export const NOTES = [52, 55, 57, 59, 62, 64, 67];
export const NOTE_NAMES = ['E3', 'G3', 'A3', 'B3', 'D4', 'E4', 'G4'];
export const NOTE_KEYS = 'asdfghj';
export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, Number.isFinite(x) ? x : lo));
export const dbToGain = db => 10 ** (db / 20);
export const midiHz = midi => 440 * 2 ** ((midi - 69) / 12);
export const mixTone = value => [1 - clamp(value), clamp(value)];
export const logMap = (value, low, high) => low * (high / low) ** clamp(value);
export const masterDb = value => MODEL.masterMinDb + clamp(value) * (MODEL.masterMaxDb - MODEL.masterMinDb);
export function pedalParameters(id, values) {
  if (id === 'ds1') {
    const position = clamp(values.dist), ground = DERIVED.ds1.gainGroundOhm + DERIVED.ds1.gainPotOhm * (1 - position);
    return { gain: 1 + DERIVED.ds1.gainPotOhm * position / ground,
      gainHighpassHz: DERIVED.ds1.gainHighpassHz * DERIVED.ds1.gainGroundOhm / ground,
      tone: mixTone(values.tone), level: clamp(values.level) };
  }
  if (id === 'muff') return { gain: logMap(values.sustain, MODEL.muffGainMin, MODEL.muffGainMax), tone: mixTone(values.tone), level: clamp(values.volume) };
  if (id === 'lpb') return { gain: DERIVED.lpb.maxGain * clamp(values.volume) ** 2 };
  throw new Error(`Unknown pedal ${id}`);
}
export function clippingCurve(kind, size = 8193) {
  if (!Number.isInteger(size) || size < 3 || size % 2 === 0) throw new Error('Use an odd curve length');
  if (!['ds1', 'muff', 'amp'].includes(kind)) throw new Error('Unknown curve');
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = i * 2 / (size - 1) - 1;
    const threshold = kind === 'ds1' ? (x >= 0 ? MODEL.dsPositive : MODEL.dsNegative) : kind === 'muff' ? MODEL.muffThreshold : 1;
    curve[i] = threshold * Math.tanh(x / threshold);
  }
  return curve;
}

// Deterministic Karplus-Strong: a short noise burst recirculates through a lossy average.
export class PluckedString {
  constructor(sampleRate, midi, seed = 1) {
    const frequency = midiHz(clamp(midi, 36, 84));
    this.ring = new Float32Array(Math.max(2, Math.round(sampleRate / frequency - 0.5)));
    this.index = 0;
    this.age = 0;
    this.duration = Math.floor(sampleRate * 3);
    this.attackSamples = Math.max(1, Math.floor(sampleRate * 0.004));
    let state = seed >>> 0 || 1;
    let mean = 0;
    for (let i = 0; i < this.ring.length; i++) {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      this.ring[i] = (state >>> 0) / 2 ** 32 * 2 - 1;
      mean += this.ring[i];
    }
    mean /= this.ring.length;
    for (let i = 0; i < this.ring.length; i++) this.ring[i] -= mean;
  }
  next() {
    if (this.age >= this.duration) return 0;
    const next = (this.index + 1) % this.ring.length;
    const value = this.ring[this.index];
    this.ring[this.index] = 0.995 * (value + this.ring[next]) / 2;
    this.index = next;
    const envelope = Math.min(1, this.age / this.attackSamples, (this.duration - this.age) / this.attackSamples);
    this.age++;
    return value * 0.28 * envelope;
  }
}

// Windowed radix-2 FFT. Used only for feedback classification, never saved or sent.
export function spectrum(samples) {
  const n = samples.length;
  if (!n || (n & (n - 1))) throw new Error('FFT size must be a power of two');
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = samples[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let width = 2; width <= n; width *= 2) {
    for (let base = 0; base < n; base += width) {
      for (let k = 0; k < width / 2; k++) {
        const a = -2 * Math.PI * k / width, c = Math.cos(a), s = Math.sin(a);
        const p = base + k, q = p + width / 2;
        const tr = c * re[q] - s * im[q], ti = s * re[q] + c * im[q];
        re[q] = re[p] - tr; im[q] = im[p] - ti;
        re[p] += tr; im[p] += ti;
      }
    }
  }
  return Float64Array.from({ length: n / 2 }, (_, i) => re[i] ** 2 + im[i] ** 2);
}
export class FeedbackDetector {
  constructor(sampleRate) { this.sampleRate = sampleRate; this.reset(); }
  reset() { this.tonalSeconds = 0; this.overloadSeconds = 0; this.lastHz = 0; this.tripped = false; }
  inspect(samples) {
    if (this.tripped) return true;
    const duration = samples.length / this.sampleRate;
    const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
    this.overloadSeconds = rms > MODEL.overloadRms ? this.overloadSeconds + duration : 0;
    const power = spectrum(samples);
    let peak = 1, total = 0;
    for (let i = 1; i < power.length; i++) { total += power[i]; if (power[i] > power[peak]) peak = i; }
    const hz = peak * this.sampleRate / samples.length;
    const concentration = (power[peak - 1] + power[peak] + (power[peak + 1] || 0)) / Math.max(total, 1e-20);
    const steady = Math.abs(hz - this.lastHz) < Math.max(30, hz * 0.04);
    this.tonalSeconds = rms > MODEL.feedbackRms && hz > 140 && concentration > MODEL.feedbackConcentration
      ? (steady ? this.tonalSeconds + duration : duration) : 0;
    this.lastHz = hz;
    this.tripped = this.tonalSeconds >= MODEL.feedbackSeconds || this.overloadSeconds >= MODEL.overloadSeconds;
    return this.tripped;
  }
}
export class PeakLimiter {
  constructor(sampleRate) {
    this.ceiling = dbToGain(MODEL.ceilingDb);
    this.release = Math.exp(-1 / (sampleRate * MODEL.limiterReleaseSeconds));
    this.gain = 1;
  }
  next(value) {
    if (!Number.isFinite(value)) return 0;
    const target = Math.min(1, this.ceiling / Math.max(Math.abs(value), 1e-20));
    this.gain = target < this.gain ? target : this.release * this.gain + (1 - this.release) * target;
    return clamp(value * this.gain, -this.ceiling, this.ceiling);
  }
}
