import { PluckedString, FeedbackDetector, PeakLimiter, MODEL, dbToGain } from './dsp.js';

class PluckProcessor extends AudioWorkletProcessor {
  constructor() {
    super(); this.voices = []; this.queue = []; this.seed = 1;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'clear') { this.voices = []; this.queue = []; }
      if (data.type === 'notes') this.queue.push(...data.notes);
      this.queue.sort((a, b) => a.time - b.time);
    };
  }
  process(_inputs, outputs) {
    const output = outputs[0][0];
    for (let i = 0; i < output.length; i++) {
      while (this.queue.length && this.queue[0].time <= currentTime + i / sampleRate) {
        const note = this.queue.shift();
        this.voices.push(new PluckedString(sampleRate, note.midi, this.seed++));
        if (this.voices.length > 6) this.voices.shift();
      }
      let value = 0;
      for (const voice of this.voices) value += voice.next();
      output[i] = value;
    }
    this.voices = this.voices.filter(voice => voice.age < voice.duration);
    return true;
  }
}
class SafetyProcessor extends AudioWorkletProcessor {
  constructor() {
    super(); this.limiter = new PeakLimiter(sampleRate); this.detector = new FeedbackDetector(sampleRate);
    this.window = new Float32Array(2048); this.offset = 0; this.live = false; this.muted = false;
    this.ducked = false; this.frames = 0; this.peak = 0; this.energy = 0; this.inputEnergy = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'live') { this.live = data.value; this.detector.reset(); this.offset = 0; }
      if (data.type === 'mute') this.muted = data.value;
      if (data.type === 'reset') { this.detector.reset(); this.ducked = false; this.offset = 0; }
    };
  }
  process(inputs, outputs) {
    const signal = inputs[0][0], raw = inputs[1][0], output = outputs[0][0];
    for (let i = 0; i < output.length; i++) {
      const input = raw?.[i] || 0;
      if (this.live) {
        this.window[this.offset++] = input;
        if (this.offset === this.window.length) {
          this.offset = 0;
          if (this.detector.inspect(this.window) && !this.ducked) {
            this.ducked = true; this.port.postMessage({ type: 'feedback' });
          }
        }
      }
      const limited = this.limiter.next((signal?.[i] || 0) * (this.ducked ? dbToGain(MODEL.duckDb) : 1));
      const value = this.muted ? 0 : limited;
      output[i] = value;
      this.peak = Math.max(this.peak, Math.abs(value)); this.energy += value * value;
      this.inputEnergy += input * input; this.frames++;
    }
    if (this.frames >= sampleRate / 12) {
      this.port.postMessage({ type: 'meter', outputRms: Math.sqrt(this.energy / this.frames), outputPeak: this.peak,
        liveRms: Math.sqrt(this.inputEnergy / this.frames), limiterGain: this.limiter.gain, ducked: this.ducked });
      this.frames = 0; this.peak = 0; this.energy = 0; this.inputEnergy = 0;
    }
    return true;
  }
}
registerProcessor('amp-pluck', PluckProcessor);
registerProcessor('amp-safety', SafetyProcessor);
