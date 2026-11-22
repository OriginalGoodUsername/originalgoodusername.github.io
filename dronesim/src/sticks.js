// Port: de74498e143b21478ce9762bd50826d4a153d273, references/transmitter/tx_s3_espfc.ino.
// Source lines and adapter differences: TRANSMITTER.md.

export const TX = Object.freeze({
  center: 127, deadzone: 8, // lines 63-68 and 79-84
  rollPitchRate: 0.6, rollPitchExpo: 0.55, // lines 40-41
  yawRate: 0.8, yawExpo: 0.45, // lines 42-43
  throttleExpo: 0.5, throttleSlew: 8, // lines 51-52
  sendPeriod_s: 0.020, // line 126
  armThreshold: 1050, recenterThreshold: 40, // lines 118 and 129
  armMask: 0x02, disarmMask: 0x01, altitudeHoldMask: 0x08, // lines 31-33
});

const f = Math.fround;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function byte(v) {
  if (!Number.isInteger(v) || v < 0 || v > 255) throw new RangeError('HID axes must be bytes');
  return v;
}

// Match ESP32 float precision, integer truncation and 127/128 asymmetry.
function normalizedByte(v) {
  byte(v);
  if (Math.abs(v - TX.center) < TX.deadzone) return 0;
  return v > TX.center ? f((v - TX.center) / (255 - TX.center)) : f(-(TX.center - v) / TX.center);
}

export function applyExpo(x, expo) { // lines 75-76
  x = f(x); expo = f(expo);
  return f(x * f(f(1 - expo) + f(f(expo * x) * x)));
}

export function mapAxis(v, inverted = false, rate = TX.rollPitchRate, expo = TX.rollPitchExpo) {
  const x = f(applyExpo(normalizedByte(v), expo) * f(rate));
  let out = 1500 + Math.trunc(f(x * 500)); // lines 69-70
  if (inverted) out = 3000 - out;
  return clamp(out, 1000, 2000);
}

export function mapThrottleCentered(v) { // lines 79-87, thrUpIsLow=true
  const x = applyExpo(-normalizedByte(v), TX.throttleExpo);
  return clamp(1500 + Math.trunc(f(x * 500)), 1000, 2000);
}

export function axisToByte(value) {
  const v = clamp(value, -1, 1);
  return Math.round(TX.center + v * (v >= 0 ? 128 : 127));
}

export function createStickState({ altitudeHold = false } = {}) {
  // Firmware startup, lines 59-61; AUX starts off.
  return { armed: false, altitudeHold: false, altitudeRecenter: false,
    lastButtons: 0, elapsed_s: 0, throttleCommand: 1000, defaultAltitudeHold: altitudeHold,
    channels: [1500, 1500, 1000, 1500, 1000, 1500, 1000, 1500] };
}

// Raw HID indices: LX=0, LY=1, RX=2, RY=3, buttons=5 (lines 25-33).
export function updateReport(state, report, connected, dt_s) {
  if (!Number.isFinite(dt_s) || dt_s < 0) throw new RangeError('dt_s must be finite and nonnegative');
  const roll = mapAxis(report[2]);
  const pitch = mapAxis(report[3], true); // invPitch=true, line 36
  const yaw = mapAxis(report[0], false, TX.yawRate, TX.yawExpo);
  const throttleRaw = mapThrottleCentered(report[1]);
  const buttons = byte(report[5]);
  const armEdge = Boolean((buttons & TX.armMask) && !(state.lastButtons & TX.armMask));
  const stop = Boolean(buttons & TX.disarmMask) || !connected;
  const armAccepted = armEdge && throttleRaw < TX.armThreshold && !stop;
  // Lines 118-123: stop > arm; disconnect > both.
  if (armEdge && throttleRaw < TX.armThreshold) state.armed = true;
  if (buttons & TX.disarmMask) state.armed = false;
  if ((buttons & TX.altitudeHoldMask) && !(state.lastButtons & TX.altitudeHoldMask)) {
    state.altitudeHold = !state.altitudeHold;
    if (state.altitudeHold) state.altitudeRecenter = true;
  }
  state.lastButtons = buttons;
  if (!connected) state.armed = false;
  if (!state.armed) state.altitudeHold = false;

  state.elapsed_s += dt_s;
  // 50 Hz simulation clock; stalled MCU loops are not modelled.
  while (state.elapsed_s + Number.EPSILON >= TX.sendPeriod_s) {
    state.elapsed_s = Math.max(0, state.elapsed_s - TX.sendPeriod_s);
    if (state.altitudeRecenter && Math.abs(throttleRaw - 1500) < TX.recenterThreshold) {
      state.altitudeRecenter = false;
    }
    const target = !state.armed ? 1000 : state.altitudeHold && state.altitudeRecenter ? 1500 : throttleRaw;
    const difference = target - state.throttleCommand;
    state.throttleCommand += Math.abs(difference) <= TX.throttleSlew
      ? difference : Math.sign(difference) * TX.throttleSlew;
    state.channels = [roll, pitch, state.throttleCommand, yaw,
      state.armed ? 2000 : 1000, 1500, state.altitudeHold ? 2000 : 1000, 1500];
  }
  return {
    roll: (state.channels[0] - 1500) / 500,
    pitch: (state.channels[1] - 1500) / 500,
    yaw: (state.channels[3] - 1500) / 500,
    throttle: (state.throttleCommand - 1000) / 1000,
    rawThrottle: (throttleRaw - 1000) / 1000,
    armed: state.armed, armRequested: armAccepted, disarmRequested: stop,
    altitudeHold: state.altitudeHold, channels: state.channels.slice(),
  };
}

// Right roll/yaw, forward pitch, upward throttle; quantize to eight-bit HID.
export function updateSticks(state, raw = {}, dt_s = TX.sendPeriod_s) {
  const values = [raw.roll ?? 0, raw.pitch ?? 0, raw.yaw ?? 0, raw.throttle ?? 0.5];
  const valid = values.every(Number.isFinite);
  const [roll, pitch, yaw, throttle] = valid ? values : [0, 0, 0, 0];
  let buttons = (raw.arm ? TX.armMask : 0) | (raw.disarm ? TX.disarmMask : 0)
    | (raw.altHoldToggle ? TX.altitudeHoldMask : 0);
  // Sim altitude default uses an RT edge. Raw HID retains manual startup.
  const throttleByte = axisToByte(1 - 2 * clamp(throttle, 0, 1));
  if (state.defaultAltitudeHold && !state.armed && raw.arm && !raw.disarm
      && !(state.lastButtons & TX.armMask) && !(state.lastButtons & TX.altitudeHoldMask)
      && valid && raw.connected !== false && mapThrottleCentered(throttleByte) < TX.armThreshold) {
    buttons |= TX.altitudeHoldMask;
  }
  return updateReport(state, [axisToByte(yaw), throttleByte,
    axisToByte(roll), axisToByte(-pitch), 8, buttons, 8, 255],
  valid && raw.connected !== false, dt_s);
}
