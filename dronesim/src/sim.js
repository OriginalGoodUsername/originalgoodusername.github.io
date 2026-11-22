import { physical as p, createState, step } from './physics.js';
import { createController, updateController } from './controller.js';
import { createStickState, updateSticks } from './sticks.js';
import { assistPilot, obstacleContact } from './assistance.js';
import config from '../config/world.json' with { type: 'json' };
import { createWorld } from './world.js';
import { createHUD } from './hud.js';

const KEYS = new Set(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft',
  'ArrowRight','Enter','Backspace','KeyR','KeyC','Escape']);

/** Load through mountFlightSim. */
export async function createFlightSim(stage, options = {}) {
  const settings = { mode: 'showcase', heroMode: false, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    onState() {}, ...options };
  const world = await createWorld(stage, settings);
  const syncTheme = () => {
    const theme = 'dark';
    stage.dataset.simTheme = theme; world.setTheme(theme);
  };
  
  
  syncTheme();
  const gl = world.renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  let mode = settings.mode, disposed = false, visible = false, frame = 0, last = null;
  let accumulator = 0, telemetryTime = 0, crashTime = 0, state, controller, sticks;
  let arm = false, armBlocked = false, lastPad = null, gamepadLost = false, gamepadName = '';
  let outputs = [0,0,0,0], frameCount = 0;
  const frameIntervalsMs = [], renderTimesMs = [], keys = new Set();
  const abort = new AbortController(), oldIndex = stage.getAttribute('tabindex');
  stage.classList.add('flight-stage'); stage.tabIndex = 0;
  stage.dataset.hero = String(settings.heroMode);
  const focus = () => stage.focus({ preventScroll: true });
  const hud = createHUD(stage, { onFly: fly, onStop: showcase, onArm: () => { focus(); armBlocked = false; arm = true; },
    onDisarm: disarm, onReset: reset, onCamera: cycleCamera, heroMode: settings.heroMode });
  const paused = () => disposed || !visible || document.hidden;
  function initialize(autostart = mode === 'showcase') {
    const height = settings.heroMode ? config.hero_hover_height_m : config.hover_height_m;
    state = createState(autostart && settings.heroMode ? { position: [0, 0, height],
      rotorSpeeds: Array(4).fill(Math.sqrt(p.mass_kg * p.gravity_m_s2 / (4 * p.thrust_coefficient_n_s2))) } : {});
    controller = createController(state, { armed: autostart });
    if (autostart) controller.heightTarget = height;
    sticks = createStickState({ altitudeHold: true });
    keys.clear(); arm = false; armBlocked = false; crashTime = 0; gamepadLost = false; lastPad = null;
    outputs = [0,0,0,0]; accumulator = 0; last = null; hud.resetTouch();
  }
  function getState() {
    return { armed: controller.armed, height: state.position[2], speed: Math.hypot(...state.velocity),
      position: [...state.position], attitude: [...state.attitude], motorOutputs: [...outputs],
      crashed: state.crashed, mode, altitudeHold: controller.mode === 'altitude', gamepadLost,
      gamepadName, paused: paused(), camera: world.getCamera(), modelKind: world.modelKind };
  }
  const event = (name, detail) => stage.dispatchEvent(new CustomEvent(`sim:${name}`, { detail, bubbles: true }));
  function emit() {
    const s = getState();
    for (const key of ['armed','height','crashed','mode','paused','camera']) stage.dataset[key] = String(s[key]);
    hud.update(s); settings.onState(s); event('state', s);
  }
  function disarm() {
    keys.clear(); arm = false; armBlocked = true; hud.resetTouch();
    outputs = updateController(controller, state,
      updateSticks(sticks, { throttle: 0, disarm: true }, p.dt_s), p.dt_s);
    emit();
  }
  function readPilot() {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter(pad => pad?.connected);
    const pad = pads.find(pad => pad.mapping === 'standard');
    gamepadName = pad?.id || (pads[0] ? `${pads[0].id} (standard mapping needed)` : '');
    if (mode === 'showcase') return assistPilot(state, { roll:0,pitch:0,yaw:0,throttle:0.5,
      armed:controller.armed, altitudeHold:true }, true);
    if (lastPad !== null && (!pad || pad.index !== lastPad)) { gamepadLost = true; disarm(); }
    lastPad = pad?.index ?? null;
    const touch = hud.getTouch();
    const raw = pad ? { yaw:pad.axes[0] ?? 0, throttle:(1-(pad.axes[1] ?? 0))/2,
      roll:pad.axes[2] ?? 0,pitch:-(pad.axes[3] ?? 0),arm:!!pad.buttons[5]?.pressed,
      disarm:!!pad.buttons[4]?.pressed,altHoldToggle:!!pad.buttons[7]?.pressed } : {
      roll:Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft')),
      pitch:Number(keys.has('ArrowUp'))-Number(keys.has('ArrowDown')),
      yaw:Number(keys.has('KeyD'))-Number(keys.has('KeyA')),
      throttle:keys.has('KeyS') ? 0 : keys.has('KeyW') ? 1 : controller.armed ? 0.5 : 0,
      ...(touch.active ? touch : {}), arm, disarm:false };
    if (armBlocked) { if (!raw.arm) armBlocked = false; raw.arm = false; }
    if (raw.arm && !raw.disarm && raw.throttle < 0.05) gamepadLost = false;
    raw.connected = !gamepadLost; arm = false;
    return assistPilot(state, updateSticks(sticks, raw, p.dt_s));
  }
  function draw(dt = 0) {
    const before = performance.now();
    world.render(state, dt, { mode, reducedMotion:settings.reducedMotion, camera:world.getCamera() });
    renderTimesMs.push(performance.now() - before); if (renderTimesMs.length > 600) renderTimesMs.shift();
    frameCount++; stage.dataset.ready = 'true';
    if (frameCount === 1) event('ready', getState());
  }
  function fail() { dispose(); stage.dataset.ready = 'false'; event('failure', { reason: 'render' }); options.onFailure?.(); }
  function tick(now) {
    frame = 0; if (paused()) return;
    const elapsed = last === null ? 0 : (now-last)/1000;
    if (last !== null) { frameIntervalsMs.push(now-last); if (frameIntervalsMs.length > 600) frameIntervalsMs.shift(); }
    last = now; accumulator += Math.min(elapsed, config.frame_catchup_s);
    while (accumulator >= p.dt_s) {
      if (state.crashed) {
        crashTime += p.dt_s;
        if (crashTime >= config.crash_notice_s) { initialize(false); armBlocked = true; }
      } else {
        outputs = updateController(controller, state, readPilot(), p.dt_s);
        step(state, outputs, p.dt_s);
        if (obstacleContact(state, world.obstacles)) { state.crashed = true; state.crashReason = 'World contact'; }
        if (state.crashed) disarm();
      }
      accumulator = Math.max(0, accumulator-p.dt_s); telemetryTime += p.dt_s;
    }
    try { draw(elapsed); } catch { fail(); return; }
    if (telemetryTime >= config.telemetry_period_s) { telemetryTime = 0; emit(); }
    frame = requestAnimationFrame(tick);
  }
  function resume() {
    if (paused() || frame) return;
    last = null; accumulator = 0; emit(); frame = requestAnimationFrame(tick);
  }
  function pause() {
    cancelAnimationFrame(frame); frame = 0; last = null; accumulator = 0;
    if (mode === 'fly') disarm(); else emit();
  }
  function reset() { if (disposed) return; focus(); initialize(); emit(); }
  function fly() {
    if (disposed || mode === 'fly') return;
    focus(); mode = 'fly'; world.setCamera('chase'); initialize(); emit(); event('modechange', getState());
  }
  function showcase() {
    if (disposed) return;
    mode = 'showcase'; world.setCamera('orbit'); initialize(); emit(); event('modechange', getState()); stage.blur();
  }
  function cycleCamera() { if (!disposed) { world.cycleCamera(); emit(); } }
  const active = () => mode === 'fly' && !paused() && stage.contains(document.activeElement);
  stage.addEventListener('keydown', event => {
    if (!active() || !KEYS.has(event.code)) return;
    if (event.code === 'Enter' && event.target.closest('button')) return;
    event.preventDefault(); if (event.repeat) return;
    keys.add(event.code);
    if (event.code === 'Enter') { armBlocked = false; arm = true; }
    if (event.code === 'Backspace') disarm();
    if (event.code === 'KeyR') reset();
    if (event.code === 'KeyC') cycleCamera();
    if (event.code === 'Escape') showcase();
  }, { signal:abort.signal });
  window.addEventListener('keyup', event => {
    if (active() && KEYS.has(event.code) && !(event.code === 'Enter' && event.target.closest('button')))
      event.preventDefault();
    keys.delete(event.code);
  }, { signal:abort.signal });
  stage.addEventListener('focusout', event => {
    if (mode === 'fly' && !stage.contains(event.relatedTarget)) disarm();
  }, { signal:abort.signal });
  window.addEventListener('blur', () => { if (mode === 'fly') disarm(); }, { signal:abort.signal });
  window.addEventListener('gamepaddisconnected', () => {
    if (mode === 'fly' && lastPad !== null) { gamepadLost = true; disarm(); }
  }, { signal:abort.signal });
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume(), { signal:abort.signal });
  world.canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); fail(); }, { signal:abort.signal });
  const intersection = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting; if (visible) resume(); else pause();
  });
  const resize = new ResizeObserver(() => { if (!disposed) world.resize(); });
  function dispose() {
    if (disposed) return; disposed = true; cancelAnimationFrame(frame); abort.abort();
    intersection.disconnect(); resize.disconnect(); hud.dispose(); world.dispose();
    if (oldIndex === null) stage.removeAttribute('tabindex'); else stage.setAttribute('tabindex', oldIndex);
    stage.dataset.ready = 'false';
  }
  initialize(); world.setCamera(mode === 'showcase' ? 'orbit' : 'chase'); emit();
  intersection.observe(stage); resize.observe(stage);
  return { fly, showcase, reset, dispose, cycleCamera, getState,
    getDiagnostics: () => ({ theme:stage.dataset.simTheme, worldTheme:world.getTheme(), cameraPose:world.getCameraPose(), framing:world.getFraming(), frameCount,
      frameIntervalsMs:[...frameIntervalsMs], renderTimesMs:[...renderTimesMs],
      pixelRatio:world.renderer.getPixelRatio(), renderer:rendererName,
      drawCalls:world.renderer.info.render.calls, triangles:world.renderer.info.render.triangles }) };
}
