/** tx_gamepad.ino:56-61,92-110 with C++ truncation and float32 scaling. */
import { F } from './firmware.js';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function stickToSpeed(byte, invert=false) {
  const d = clamp(Math.trunc(byte),0,255)-F.STICK_CENTER;
  if (Math.abs(d)<F.STICK_DEADZONE) return 0;
  const speed = Math.trunc(d*F.pwm_max/F.STICK_CENTER)*(invert?-1:1);
  return clamp(speed,-F.pwm_max,F.pwm_max);
}
export function createTransmitter() {return {mode:0,lastButtons:0};}
export function transmit(tx, {lx=127, ly=127, buttons=0, present=true}={}) {
  if ((buttons&F.BTN_LT) && !(tx.lastButtons&F.BTN_LT)) tx.mode=0;
  if ((buttons&F.BTN_RT) && !(tx.lastButtons&F.BTN_RT)) tx.mode=1;
  tx.lastButtons=buttons;
  const scale=Math.fround(buttons&F.BTN_RB?F.turbo_scale:buttons&F.BTN_LB?F.slow_scale:F.normal_scale);
  const scaled=n=>Math.trunc(Math.fround(n*scale)) || 0;
  return {drive:present?scaled(stickToSpeed(ly,true)):0, turn:present?scaled(stickToSpeed(lx)):0,mode:tx.mode};
}
// Browser adapter: normalized axes become DirectInput bytes, preserving exact center.
// Standard gamepad indices: LB 4, RB 5, LT 6, RT 7. Unmapped devices are not guessed.
export function axisByte(axis=0) {
  if (!Number.isFinite(axis)) axis=0;
  axis=clamp(axis,-1,1);
  return Math.round(F.STICK_CENTER+axis*(axis<0?F.STICK_CENTER:255-F.STICK_CENTER));
}
export function browserReport({x=0,y=0,slow=false,turbo=false,manual=false,auto=false}={}) {
  return {lx:axisByte(x),ly:axisByte(y),buttons:(slow?F.BTN_LB:0)|(turbo?F.BTN_RB:0)|(manual?F.BTN_LT:0)|(auto?F.BTN_RT:0)};
}
