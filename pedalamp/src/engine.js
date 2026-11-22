import { DERIVED } from './derived.js';
import { MODEL, NOTES, clippingCurve, pedalParameters, dbToGain, masterDb, clamp } from './dsp.js';

const smooth = (ctx, param, value) => { param.cancelScheduledValues(ctx.currentTime); param.setTargetAtTime(value, ctx.currentTime, 0.012); };
const gain = (ctx, value = 1) => { const node = ctx.createGain(); node.gain.value = value; return node; };
const filter = (ctx, type, frequency, q = Math.SQRT1_2) => {
  const node = ctx.createBiquadFilter(); node.type = type; node.frequency.value = frequency; node.Q.value = q; return node;
};
const shape = (ctx, kind) => { const node = ctx.createWaveShaper(); node.curve = clippingCurve(kind); node.oversample = '4x'; return node; };
const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); };

function makePedal(ctx, id) {
  const input = gain(ctx), dry = gain(ctx), wet = gain(ctx, 0), output = gain(ctx), level = gain(ctx, 0.65);
  chain(input, dry, output); chain(level, wet, output);
  const lowcut = filter(ctx, 'highpass', DERIVED[id].inputHighpassHz);
  const drive = gain(ctx); chain(input, lowcut);
  const gainHighpass = id === 'ds1' ? filter(ctx, 'highpass', DERIVED.ds1.gainHighpassHz) : null;
  if (gainHighpass) chain(lowcut, gainHighpass, drive); else lowcut.connect(drive);
  let low, high, lowMix, highMix, secondDrive;
  if (id === 'lpb') { chain(drive, filter(ctx, 'highpass', DERIVED.lpb.outputHighpassHz), level); level.gain.value = 1; }
  else {
    const clip = shape(ctx, id), dc = filter(ctx, 'highpass', 20);
    chain(drive, clip, dc);
    if (id === 'ds1') lowcut.connect(clip); // Unity path plus the frequency-dependent feedback gain.
    let tail = dc;
    if (id === 'muff') {
      secondDrive = gain(ctx);
      const interstage = filter(ctx, 'lowpass', MODEL.stageLowpassHz), secondClip = shape(ctx, 'muff');
      chain(dc, interstage, secondDrive, secondClip); tail = secondClip;
    }
    low = filter(ctx, 'lowpass', DERIVED[id].toneLowpassHz);
    high = filter(ctx, 'highpass', DERIVED[id].toneHighpassHz);
    lowMix = gain(ctx, 0.5); highMix = gain(ctx, 0.5);
    if (id === 'muff') {
      const scoop = filter(ctx, 'peaking', MODEL.muffScoopHz, 0.8); scoop.gain.value = MODEL.muffScoopDb;
      chain(tail, low, lowMix, scoop, level); chain(tail, high, highMix, scoop);
    } else { chain(tail, low, lowMix, level); chain(tail, high, highMix, level); }
  }
  return { input, output, enabled: false,
    setEnabled(enabled) { this.enabled = enabled; smooth(ctx, dry.gain, enabled ? 0 : 1); smooth(ctx, wet.gain, enabled ? 1 : 0); },
    set(values) {
      const params = pedalParameters(id, values); smooth(ctx, drive.gain, params.gain - (gainHighpass ? 1 : 0));
      if (gainHighpass) smooth(ctx, gainHighpass.frequency, params.gainHighpassHz);
      if (secondDrive) smooth(ctx, secondDrive.gain, params.gain);
      if (lowMix) { smooth(ctx, lowMix.gain, params.tone[0]); smooth(ctx, highMix.gain, params.tone[1] * (DERIVED[id].toneHighpassGain || 1)); smooth(ctx, level.gain, params.level); }
    },
  };
}

export async function createEngine(ctx, onFeedback = () => {}, onFailure = () => {}) {
  await ctx.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url));
  if (ctx.state === 'closed') throw new Error('Audio was stopped');
  const input = gain(ctx), inputMeter = ctx.createAnalyser(); inputMeter.fftSize = 2048;
  const synth = new AudioWorkletNode(ctx, 'amp-pluck', { numberOfInputs: 0, outputChannelCount: [1] });
  const safety = new AudioWorkletNode(ctx, 'amp-safety', { numberOfInputs: 2, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
  const pedals = Object.fromEntries(['ds1', 'muff', 'lpb'].map(id => [id, makePedal(ctx, id)]));
  const preamp = gain(ctx, 2.2), ampClip = shape(ctx, 'amp');
  const bass = filter(ctx, 'lowshelf', MODEL.bassHz), mid = filter(ctx, 'peaking', MODEL.midHz, 0.8), treble = filter(ctx, 'highshelf', MODEL.trebleHz);
  const cabHP = filter(ctx, 'highpass', MODEL.cabinetHighpassHz), cabLP = filter(ctx, 'lowpass', MODEL.cabinetLowpassHz), cabLP2 = filter(ctx, 'lowpass', MODEL.cabinetLowpassHz);
  const master = gain(ctx, dbToGain(masterDb(MODEL.masterDefault))), muteGate = gain(ctx);
  const outputMeter = ctx.createAnalyser(); outputMeter.fftSize = 4096; outputMeter.smoothingTimeConstant = 0;
  chain(synth, input, inputMeter, pedals.ds1.input);
  chain(pedals.ds1.output, pedals.muff.input); chain(pedals.muff.output, pedals.lpb.input);
  chain(pedals.lpb.output, preamp, ampClip, bass, mid, treble, cabHP, cabLP, cabLP2, master, safety, muteGate, outputMeter, ctx.destination);
  const controls = { ds1: { dist: 0.45, tone: 0.50, level: 0.65 }, muff: { sustain: 0.48, tone: 0.50, volume: 0.60 }, lpb: { volume: 0.50 } };
  for (const id of Object.keys(pedals)) pedals[id].set(controls[id]);
  let stream = null, source = null, splitter = null, channelGain = null, closed = false, request = 0, muted = false;
  let metrics = { outputRms: 0, outputPeak: 0, liveRms: 0, limiterGain: 1, ducked: false };
  let channel = 0, selectedDevice = '', inputSettings = {};
  const fail = () => { if (!closed) onFailure('Audio processing stopped. Press Start to try again.'); };
  const contextChanged = () => { if (!closed && ctx.state !== 'running') fail(); };
  synth.addEventListener('processorerror', fail);
  safety.addEventListener('processorerror', fail);
  ctx.addEventListener('statechange', contextChanged);
  safety.port.onmessage = ({ data }) => {
    if (closed) return;
    if (data.type === 'feedback') { metrics.ducked = true; onFeedback(); }
    if (data.type === 'meter') metrics = data;
  };
  function disconnectInput() {
    request++;
    if (stream) for (const track of stream.getTracks()) track.stop();
    source?.disconnect(); splitter?.disconnect(); channelGain?.disconnect();
    stream = source = splitter = channelGain = null;
    inputSettings = {}; selectedDevice = '';
    safety.port.postMessage({ type: 'live', value: false });
  }
  function connectChannel() {
    splitter.disconnect(); channelGain.disconnect();
    splitter.connect(channelGain, Math.min(channel, (inputSettings.channelCount || 1) - 1));
    channelGain.connect(input); channelGain.connect(safety, 0, 1);
  }
  return {
    controls,
    setPedal(id, key, value) { controls[id][key] = clamp(value); pedals[id].set(controls[id]); },
    enable(id, value) { pedals[id].setEnabled(value); },
    setAmp(key, value) {
      value = clamp(value);
      if (key === 'master') smooth(ctx, master.gain, dbToGain(masterDb(value)));
      else if (key === 'preamp') smooth(ctx, preamp.gain, 1 + 5 * value);
      else smooth(ctx, ({ bass, mid, treble })[key].gain, (value - 0.5) * 24);
    },
    mute(value) {
      muted = value;
      muteGate.gain.cancelScheduledValues(ctx.currentTime);
      muteGate.gain.setValueAtTime(value ? 0 : 1, ctx.currentTime);
      safety.port.postMessage({ type: 'mute', value });
    },
    resetFeedback() { metrics.ducked = false; safety.port.postMessage({ type: 'reset' }); },
    pluck(index) { synth.port.postMessage({ type: 'notes', notes: [{ midi: NOTES[index], time: ctx.currentTime }] }); },
    riff() {
      synth.port.postMessage({ type: 'clear' });
      const phrase = [0, 2, 3, 2, 1, 0, 4, 2, 0];
      synth.port.postMessage({ type: 'notes', notes: phrase.map((note, i) => ({ midi: NOTES[note], time: ctx.currentTime + i * 0.23 })) });
    },
    async plug(deviceId = '') {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Audio input needs HTTPS or localhost and a browser with microphone access.');
      disconnectInput();
      const ticket = request;
      let next;
      try {
      next = await navigator.mediaDevices.getUserMedia({ video: false, audio: {
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        latency: { ideal: 0 }, channelCount: { ideal: 2 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      } });
      if (closed || ticket !== request) { next.getTracks().forEach(track => track.stop()); return null; }
      stream = next; selectedDevice = deviceId;
      const track = stream.getAudioTracks()[0]; inputSettings = track.getSettings();
      track.addEventListener('ended', () => { if (!closed && stream === next) disconnectInput(); });
      source = ctx.createMediaStreamSource(stream); splitter = ctx.createChannelSplitter(2); channelGain = gain(ctx);
      source.connect(splitter); connectChannel(); safety.port.postMessage({ type: 'live', value: true });
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (closed || ticket !== request) return null;
      return devices.filter(device => device.kind === 'audioinput');
      } catch (error) {
        next?.getTracks().forEach(track => track.stop());
        if (ticket === request && !closed) disconnectInput();
        throw error;
      }
    },
    unplug: disconnectInput,
    setChannel(value) { channel = value; if (splitter) connectChannel(); },
    diagnostics(includeSpectrum = false) {
      const data = new Float32Array(inputMeter.fftSize); inputMeter.getFloatTimeDomainData(data);
      const inputRms = Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
      const bins = new Float32Array(outputMeter.frequencyBinCount);
      if (includeSpectrum) outputMeter.getFloatFrequencyData(bins);
      return { ...metrics, inputRms, muted, live: !!stream, contextState: ctx.state, sampleRate: ctx.sampleRate,
        baseLatency: Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : null,
        outputLatency: Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : null,
        inputLatency: inputSettings.latency ?? null, inputSettings, selectedDevice,
        pedals: Object.fromEntries(Object.entries(pedals).map(([id, pedal]) => [id, pedal.enabled])),
        ...(includeSpectrum ? { spectrum: Array.from(bins, x => Number.isFinite(x) ? x : -160) } : {}),
      };
    },
    async dispose() {
      if (closed) return; closed = true; disconnectInput();
      synth.removeEventListener('processorerror', fail); safety.removeEventListener('processorerror', fail);
      ctx.removeEventListener('statechange', contextChanged);
      muteGate.gain.value = 0; synth.port.postMessage({ type: 'clear' }); safety.port.onmessage = null;
      synth.disconnect(); safety.disconnect(); synth.port.close(); safety.port.close();
      if (ctx.state !== 'closed') await ctx.close();
    },
  };
}
