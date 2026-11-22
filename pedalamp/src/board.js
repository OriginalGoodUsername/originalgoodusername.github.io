import { NOTE_KEYS, NOTE_NAMES, masterDb } from './dsp.js';

const knobSvg = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle class="amp-knob-ring" cx="32" cy="32" r="29"/><circle class="amp-knob-cap" cx="32" cy="32" r="23"/><path class="amp-knob-pointer" d="M32 16V7"/></svg>';
function knob(name, key, value, pedal = '') {
  return `<label class="amp-control"><span>${name}</span><span role="slider" tabindex="0" aria-label="${pedal ? `${pedal} ` : 'Amp '}${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(value * 100)}" data-control="${key}" class="amp-knob" style="--amp-angle:${-135 + value * 270}deg">${knobSvg}</span><output>${key === 'master' ? `${masterDb(value).toFixed(0)} dB` : Math.round(value * 100)}</output></label>`;
}
function pedal(id, title, subtitle, knobs) {
  return `<section class="amp-pedal amp-${id}" data-pedal="${id}" aria-label="${title}">
    <span class="amp-screw amp-screw-a" aria-hidden="true"></span><span class="amp-screw amp-screw-b" aria-hidden="true"></span>
    <div class="amp-pedal-knobs">${knobs.map(([name, key, value]) => knob(name, key, value, title)).join('')}</div>
    <div class="amp-pedal-name"><h3>${title}</h3><span>${subtitle}</span></div>
    <button type="button" class="amp-footswitch" data-action="footswitch" aria-label="Turn on ${title}" aria-pressed="false"><span class="amp-led" aria-hidden="true"></span><svg viewBox="0 0 72 54" aria-hidden="true"><path d="M26 5h20l10 15v14L46 49H26L16 34V20Z"/><circle cx="36" cy="27" r="17"/><circle cx="36" cy="27" r="12"/></svg><span class="amp-switch-state">Bypassed</span></button>
  </section>`;
}

export function renderBoard(container, engine, stop, reducedMotion) {
  container.innerHTML = `<div class="amp-board" tabindex="-1">
    <header class="amp-heading"><div><h2>Plug in &amp; play.</h2><p>A sound model of my three pedal builds.</p></div><div class="amp-session"><button type="button" data-action="mute" aria-pressed="false" class="amp-mute">Mute</button><button type="button" data-action="stop">Stop</button></div></header>
    <p class="amp-safety-note"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v-3a8 8 0 0 1 16 0v3M4 13H2v7h5v-7Zm16 0h2v7h-5v-7Z"/></svg>Use headphones. Laptop speakers and a microphone will feed back.</p>
    <div class="amp-source-row"><div class="amp-source-play"><button type="button" data-action="riff" class="amp-primary">▶ Play a riff</button><span>or play a note</span><div class="amp-notes">${NOTE_NAMES.map((name, i) => `<button type="button" data-note="${i}" aria-label="Play ${name}, key ${NOTE_KEYS[i].toUpperCase()}"><span>${NOTE_KEYS[i].toUpperCase()}</span><small>${name}</small></button>`).join('')}</div></div><div class="amp-live-input"><button type="button" data-action="plug">Plug in</button><button type="button" data-action="unplug" hidden>Disconnect</button><label>Input<select data-input="device" aria-label="Audio input" disabled><option value="">Choose after Plug in</option></select></label><label>Channel<select data-input="channel" aria-label="Input channel"><option value="0">1 / left</option><option value="1">2 / right</option></select></label></div></div>
    <div class="amp-monitor"><div class="amp-level"><span>Input</span><meter data-meter="input" aria-label="Input level" min="0" max="1" value="0"></meter></div><p class="amp-status" role="status" data-status>Ready. Try the riff or connect an audio interface.</p><div class="amp-level"><span>Output</span><meter data-meter="output" aria-label="Output level" min="0" max="1" value="0"></meter></div></div>
    <div class="amp-feedback" role="alert" hidden>Feedback suspected. Output reduced. Check your headphones and input.<button type="button" data-action="reset-feedback">Reset protection</button></div>
    <div class="amp-pedalboard"><div class="amp-cable" aria-hidden="true"></div>${pedal('ds1', 'DS-1 build', 'Distortion', [['Dist', 'dist', .45], ['Tone', 'tone', .5], ['Level', 'level', .65]])}${pedal('muff', 'Big Muff Pi build', 'Fuzz', [['Sustain', 'sustain', .48], ['Tone', 'tone', .5], ['Volume', 'volume', .6]])}${pedal('lpb', 'LPB-1 build', 'Boost', [['Volume', 'volume', .5]])}</div>
    <section class="amp-amplifier" aria-label="Amplifier"><div class="amp-amp-label"><h3>The amp</h3><p>Preamp → EQ → cabinet</p></div><div class="amp-amp-knobs">${[['Preamp','preamp',.24],['Bass','bass',.5],['Mid','mid',.5],['Treble','treble',.5],['Master','master',.45]].map(args=>knob(...args)).join('')}</div><div class="amp-grille" aria-hidden="true"></div></section>
    <footer class="amp-footer"><p data-latency></p><p>Audio stays on your device. Nothing is recorded or sent.</p><details><summary>About this sound model</summary><p>The filters use values from my pedal schematics. The clipping, added fuzz scoop and amp voicing are estimates, not recordings or measured replicas. Output starts low and has a limiter. Feedback detection can miss feedback or mistake a held note for it.</p><p>Use an instrument input on a USB audio interface. A laptop headset socket is usually not a guitar input. Browser latency includes more than the values shown here. Escape or Stop releases the input.</p></details></footer>
  </div>`;
  const root = container.querySelector('.amp-board');
  const controller = new AbortController(), signal = controller.signal;
  const on = (element, event, handler, options = {}) => element.addEventListener(event, handler, { ...options, signal });
  let disposed = false, muted = false, interval;
  const status = text => { if (!disposed) root.querySelector('[data-status]').textContent = text; };
  const latency = value => value === null ? 'not reported' : `${(value * 1000).toFixed(1)} ms`;
  const update = () => {
    if (disposed) return;
    const d = engine.diagnostics();
    root.querySelector('[data-meter=input]').value = Math.min(1, d.inputRms * 4);
    root.querySelector('[data-meter=output]').value = Math.min(1, d.outputRms * 8);
    root.querySelector('[data-latency]').textContent = `Browser-reported latency · base ${latency(d.baseLatency)} · output ${latency(d.outputLatency)} · input ${latency(d.inputLatency)}. Not round-trip latency.`;
    root.querySelector('.amp-feedback').hidden = !d.ducked;
    if (!d.live && !root.querySelector('[data-action=unplug]').hidden) setLive(false);
  };
  function setLive(live) {
    root.querySelector('[data-action=plug]').textContent = live ? 'Change input' : 'Plug in';
    root.querySelector('[data-action=unplug]').hidden = !live;
    root.querySelector('[data-input=device]').disabled = !live;
  }
  async function plug(id = '') {
    const button = root.querySelector('[data-action=plug]'); button.disabled = true;
    status('Waiting for audio input permission…');
    try {
      const devices = await engine.plug(id);
      if (disposed || !devices) return;
      const picker = root.querySelector('[data-input=device]'); picker.replaceChildren();
      devices.forEach((device, i) => picker.add(new Option(device.label || `Audio input ${i + 1}`, device.deviceId)));
      const settings = engine.diagnostics().inputSettings;
      picker.value = settings.deviceId || id || devices[0]?.deviceId || '';
      setLive(true);
      const processing = ['echoCancellation','noiseSuppression','autoGainControl'].some(key => settings[key] === true);
      status(processing ? 'Input connected. This device kept audio processing on.' : 'Input connected. Start with your interface gain low.');
    } catch (error) {
      if (!disposed) { setLive(false); status(error.name === 'NotAllowedError' ? 'Input permission was denied. You can still play the riff.' : error.name === 'NotFoundError' ? 'No audio input found. Connect an interface or play the riff.' : `Input unavailable. ${error.message}`); }
    } finally { if (!disposed) button.disabled = false; }
  }
  on(root.querySelector('[data-action=stop]'), 'click', () => stop('Stopped. Your audio input has been released.'));
  on(root.querySelector('[data-action=mute]'), 'click', event => {
    muted = !muted; engine.mute(muted); event.currentTarget.setAttribute('aria-pressed', String(muted));
    event.currentTarget.textContent = muted ? 'Unmute' : 'Mute'; status(muted ? 'Muted.' : 'Output on.');
  });
  on(root.querySelector('[data-action=riff]'), 'click', () => { engine.riff(); status('Playing the built-in plucked string. Try a footswitch.'); });
  on(root.querySelector('[data-action=plug]'), 'click', () => plug(root.querySelector('[data-input=device]').value));
  on(root.querySelector('[data-action=unplug]'), 'click', () => { engine.unplug(); setLive(false); status('Input disconnected. The plucked string is still available.'); });
  on(root.querySelector('[data-action=reset-feedback]'), 'click', () => { engine.resetFeedback(); update(); status('Protection reset. Keep your headphones connected.'); });
  on(root.querySelector('[data-input=device]'), 'change', event => plug(event.target.value));
  on(root.querySelector('[data-input=channel]'), 'change', event => engine.setChannel(Number(event.target.value)));
  root.querySelectorAll('[data-note]').forEach(button => on(button, 'click', () => engine.pluck(Number(button.dataset.note))));
  root.querySelectorAll('[data-action=footswitch]').forEach(button => on(button, 'click', () => {
    const pedal = button.closest('[data-pedal]'), enabled = button.getAttribute('aria-pressed') !== 'true';
    engine.enable(pedal.dataset.pedal, enabled); button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', `Turn ${enabled ? 'off' : 'on'} ${pedal.querySelector('h3').textContent}`);
    button.querySelector('.amp-switch-state').textContent = enabled ? 'On' : 'Bypassed'; pedal.classList.toggle('amp-on', enabled);
  }));
  root.querySelectorAll('.amp-knob').forEach(element => {
    let value = Number(element.getAttribute('aria-valuenow')) / 100, drag = null;
    const change = next => {
      value = Math.max(0, Math.min(1, next)); const percent = Math.round(value * 100), key = element.dataset.control;
      element.setAttribute('aria-valuenow', String(percent)); element.style.setProperty('--amp-angle', `${-135 + value * 270}deg`);
      const label = key === 'master' ? `${masterDb(value).toFixed(0)} dB` : `${percent}`;
      element.setAttribute('aria-valuetext', label); element.parentElement.querySelector('output').textContent = label;
      const pedal = element.closest('[data-pedal]');
      if (pedal) engine.setPedal(pedal.dataset.pedal, key, value); else engine.setAmp(key, value);
    };
    on(element, 'pointerdown', event => {
      if (event.button !== 0) return; element.focus({ preventScroll: true });
      drag = { y: event.clientY, value, id: event.pointerId }; element.setPointerCapture(event.pointerId); event.preventDefault();
    });
    on(element, 'pointermove', event => { if (drag) change(drag.value + (drag.y - event.clientY) / 160); });
    on(element, 'pointerup', () => { drag = null; }); on(element, 'pointercancel', () => { drag = null; });
    on(element, 'wheel', event => {
      if (document.activeElement !== element) return;
      event.preventDefault(); change(value - Math.sign(event.deltaY) * .02);
    }, { passive: false });
    on(element, 'keydown', event => {
      const steps = { ArrowUp: .01, ArrowRight: .01, ArrowDown: -.01, ArrowLeft: -.01, PageUp: .1, PageDown: -.1 };
      if (event.key in steps) { event.preventDefault(); change(value + steps[event.key] * (event.shiftKey ? 5 : 1)); }
      if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); change(event.key === 'Home' ? 0 : 1); }
    });
  });
  on(root, 'keydown', event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.target.closest('select, input, [role=slider]')) return;
    const note = NOTE_KEYS.indexOf(event.key.toLowerCase());
    if (note >= 0) { event.preventDefault(); engine.pluck(note); }
  });
  interval = setInterval(update, reducedMotion ? 250 : 100); update(); root.focus({ preventScroll: true });
  return { dispose() { disposed = true; clearInterval(interval); controller.abort(); }, status };
}
