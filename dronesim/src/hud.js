import { clamp, eulerFromQuaternion } from './math.js';

// Touch input stays normalized until sticks.js applies transmitter shaping.
export function createHUD(stage, callbacks = {}) {
  const abort = new AbortController();
  const coarse = matchMedia('(pointer: coarse)');
  let current = { mode: 'showcase', armed: false };
  const held = { left: null, right: null };
  const touch = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  const root = document.createElement('div');
  root.className = 'sim-hud';
  root.innerHTML = `
    <div class="sim-readout" aria-live="off">
      <span class="sim-flight-state">Disarmed</span>
      <span class="sim-height">0.00 m</span><span class="sim-speed">0.00 m/s</span>
      <span class="sim-flight-mode">Altitude hold</span>
    </div>
    <div class="sim-actions" aria-label="Flight controls">
      ${Object.entries({fly:'Fly it',stop:'Stop',arm:'Arm',disarm:'Disarm',reset:'Reset',camera:'Camera: orbit'})
        .map(([action,label]) => `<button type="button" data-action="${action}">${label}</button>`).join('')}
    </div>
    <aside class="sim-controls" aria-label="Pilot controls" hidden>
      <p class="sim-honesty">A simplified model of my F450 for this site. It is not my flight firmware.</p>
      <div class="sim-keyboard-guide">
        <p><kbd>Enter</kbd> arm at low throttle / <kbd>Backspace</kbd> disarm</p>
        <p><kbd>W S</kbd> climb / descend / <kbd>A D</kbd> turn</p>
        <p><kbd>Arrows</kbd> tilt / <kbd>C</kbd> camera / <kbd>Esc</kbd> stop</p>
        <p>Release the sticks to level and hold height.</p>
      </div>
      <p class="sim-touch-guide">Pull the left stick down to arm. Centre it, then push up to climb.</p>
      <p class="sim-gamepad">Gamepad: connect a controller</p>
      <p class="sim-gamepad-guide" hidden>Left: throttle / yaw. Right: pitch / roll.<br>Low throttle + RB: arm. LB: disarm. RT: altitude hold.</p>
    </aside>
    <div class="sim-instruments" aria-label="Attitude and motor outputs">
      <div class="sim-horizon" role="img" aria-label="Artificial horizon">
        <div class="sim-horizon-plane"></div><span class="sim-horizon-cross"></span>
      </div>
      <div class="sim-motors" aria-label="Motor outputs">
        ${[1, 2, 3, 4].map(i => `<div class="sim-motor"><span>${i}</span><div><i></i></div></div>`).join('')}
      </div>
    </div>
    <div class="sim-touch" hidden>${Object.entries({left:'Throttle / yaw',right:'Pitch / roll'})
      .map(([side,label]) => `<div class="sim-stick-wrap"><span>${label}</span><div class="sim-stick" data-stick="${side}" role="group" aria-label="${label}"><i></i></div></div>`).join('')}</div>
    <span class="sim-crash" role="status" hidden>Crashed</span>`;
  stage.appendChild(root);
  const find = (selector) => root.querySelector(selector);
  const buttons = Object.fromEntries([...root.querySelectorAll('[data-action]')]
    .map(button => [button.dataset.action, button]));
  const controls = find('.sim-controls');
  const stickArea = find('.sim-touch');
  const horizon = find('.sim-horizon');
  const horizonPlane = find('.sim-horizon-plane');
  const motorBars = [...root.querySelectorAll('.sim-motor i')];

  for (const [action, button] of Object.entries(buttons)) {
    button.addEventListener('click', () => {
      callbacks[`on${action[0].toUpperCase()}${action.slice(1)}`]?.();
    }, { signal: abort.signal });
  }

  function paintStick(side) {
    const stick = find(`[data-stick="${side}"]`);
    const x = side === 'left' ? touch.yaw : touch.roll;
    const y = side === 'left' ? 1 - 2 * touch.throttle : -touch.pitch;
    stick.firstElementChild.style.transform = `translate(${x * 33}px, ${y * 33}px)`;
  }

  function release(side) {
    held[side] = null;
    if (side === 'left') { touch.yaw = 0; touch.throttle = current.armed ? 0.5 : 0; }
    else { touch.roll = 0; touch.pitch = 0; }
    paintStick(side);
  }

  for (const side of ['left', 'right']) {
    const stick = find(`[data-stick="${side}"]`);
    function move(event) {
      if (held[side] !== event.pointerId) return;
      const rect = stick.getBoundingClientRect();
      const radius = rect.width * 0.38;
      const x = clamp((event.clientX - rect.left - rect.width / 2) / radius, -1, 1);
      const y = clamp((event.clientY - rect.top - rect.height / 2) / radius, -1, 1);
      if (side === 'left') { touch.yaw = x; touch.throttle = (1 - y) / 2; }
      else { touch.roll = x; touch.pitch = -y; }
      paintStick(side);
    }
    stick.addEventListener('pointerdown', event => {
      if (current.mode !== 'fly' || held[side] !== null) return;
      event.preventDefault();
      event.stopPropagation();
      held[side] = event.pointerId;
      stick.setPointerCapture(event.pointerId);
      move(event);
    }, { signal: abort.signal });
    stick.addEventListener('pointermove', move, { signal: abort.signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      stick.addEventListener(type, event => { if (held[side] === event.pointerId) release(side); }, { signal: abort.signal });
  }

  function resetTouch() {
    for (const side of ['left', 'right']) {
      const stick = find(`[data-stick="${side}"]`);
      if (held[side] !== null && stick.hasPointerCapture(held[side])) stick.releasePointerCapture(held[side]);
      release(side);
    }
  }

  function update(telemetry) {
    const priorArmed = current.armed;
    current = telemetry;
    const fly = telemetry.mode === 'fly';
    if (!fly || telemetry.paused) resetTouch();
    else if (priorArmed !== telemetry.armed && held.left === null) release('left');
    root.dataset.mode = telemetry.mode;
    buttons.fly.hidden = fly;
    buttons.stop.hidden = !fly;
    buttons.arm.hidden = !fly || telemetry.armed;
    buttons.disarm.hidden = !fly || !telemetry.armed;
    buttons.reset.hidden = !fly;
    buttons.camera.hidden = Boolean(callbacks.heroMode) && !fly;
    find('.sim-readout').hidden = Boolean(callbacks.heroMode) && !fly;
    find('.sim-instruments').hidden = Boolean(callbacks.heroMode) && !fly;
    buttons.camera.textContent = `Camera: ${telemetry.camera || 'orbit'}`;
    controls.hidden = !fly;
    stickArea.hidden = !fly || !coarse.matches;
    find('.sim-flight-state').textContent = telemetry.armed ? 'Armed' : 'Disarmed';
    find('.sim-height').textContent = `${telemetry.height.toFixed(2)} m`;
    find('.sim-speed').textContent = `${telemetry.speed.toFixed(2)} m/s`;
    find('.sim-flight-mode').textContent = telemetry.paused ? 'Paused' : !telemetry.armed ? 'Ready to arm' : telemetry.altitudeHold ? 'Altitude hold' : 'Manual throttle';
    find('.sim-gamepad').textContent = telemetry.gamepadName ? `Gamepad: ${telemetry.gamepadName}` : 'Gamepad: connect a controller';
    find('.sim-gamepad-guide').hidden = !telemetry.gamepadName;
    find('.sim-crash').hidden = !telemetry.crashed;
    const [roll, pitch] = eulerFromQuaternion(telemetry.attitude);
    horizonPlane.style.transform = `translateY(${clamp(pitch, -1, 1) * 30}px) rotate(${-roll}rad)`;
    horizon.setAttribute('aria-label', `Roll ${(roll * 180 / Math.PI).toFixed(0)} degrees, pitch ${(pitch * 180 / Math.PI).toFixed(0)} degrees`);
    telemetry.motorOutputs.forEach((value, index) => {
      motorBars[index].style.transform = `scaleY(${clamp(value, 0, 1)})`;
      motorBars[index].parentElement.setAttribute('aria-label', `Motor ${index + 1}: ${(value * 100).toFixed(0)} percent`);
    });
  }
  resetTouch();
  return {
    update,
    getTouch: () => ({ ...touch, active: current.mode === 'fly' && (coarse.matches || held.left !== null || held.right !== null) }),
    resetTouch,
    dispose() { resetTouch(); abort.abort(); root.remove(); },
  };
}
