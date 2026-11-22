/** Port of pinned rx_robot.ino:91-184,271-275. Source map: ../SOURCES.md.
 * Firmware distances deliberately stay in cm and clocks in uint32 milliseconds.
 * Motors here are logical wheel PWM before the left wiring reversal (RX:216-220).
 */
import config from './config.json' with { type: 'json' };
export const F = config.firmware;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const pwm = n => clamp(n, -F.pwm_max, F.pwm_max);
const age = (now, then) => (now - then) >>> 0;
export function readToF(range_mm, status = 0, present = true) {
  return !present || status === 4 || range_mm >= 8190 ? -1 : range_mm / 10;
}
export function createReceiver() {
  return {state:'cruise', start_ms:0, turnDir:1, smoothL:F.far_cm, smoothR:F.far_cm,
    last_rx_ms:0, packet:{drive:0,turn:0,mode:0}, left:0, right:0, action:'manual'};
}
export function receive(receiver, packet, now_ms) {
  receiver.packet = {...packet}; receiver.last_rx_ms = now_ms >>> 0;
}
export function manualMix(drive, turn) { return {left:pwm(drive+turn), right:pwm(drive-turn)}; }
export function avoidDrive(r, left_cm, right_cm, now_ms) {
  r.smoothL = F.smooth_old*r.smoothL + F.smooth_new*(left_cm < 0 ? F.far_cm : left_cm);
  r.smoothR = F.smooth_old*r.smoothR + F.smooth_new*(right_cm < 0 ? F.far_cm : right_cm);
  const dmin = Math.min(r.smoothL, r.smoothR);
  switch (r.state) {
    case 'cruise': {
      if (dmin < F.NEAR) {
        r.turnDir = r.smoothL >= r.smoothR ? -1 : 1;
        r.state='backup'; r.start_ms=now_ms; r.left=r.right=-F.BACK_SPD; r.action='backup';
        break;
      }
      let base = F.CRUISE_SPD;
      if (dmin < F.FAR) base = F.MIN_SPD + Math.trunc((F.CRUISE_SPD-F.MIN_SPD)*(dmin-F.NEAR)/(F.FAR-F.NEAR));
      base = clamp(base, F.MIN_SPD, F.CRUISE_SPD);
      const steer = clamp(Math.trunc(r.smoothR-r.smoothL)*F.steer_gain, -F.steer_limit, F.steer_limit);
      r.left=pwm(base+steer); r.right=pwm(base-steer);
      r.action=steer>0?'steer-right':steer<0?'steer-left':dmin<F.FAR?'slow':'cruise';
      break;
    }
    case 'backup':
      r.left=r.right=-F.BACK_SPD; r.action='backup';
      if (age(now_ms,r.start_ms) >= F.BACKUP_MS) {r.state='turn';r.start_ms=now_ms;}
      break;
    case 'turn':
      r.right=r.turnDir>0?-F.TURN_SPD:F.TURN_SPD; r.left=-r.right;
      r.action=r.turnDir>0?'turn-right':'turn-left';
      if (age(now_ms,r.start_ms)>=F.TURN_MIN_MS && dmin>F.FAR) r.state='cruise';
      else if (age(now_ms,r.start_ms)>=F.TURN_MAX_MS) {r.state='backup';r.start_ms=now_ms;}
      break;
  }
  return r;
}
export function stepReceiver(r, {left_cm, right_cm}, now_ms) {
  now_ms >>>= 0;
  if (age(now_ms,r.last_rx_ms)>F.LINK_TIMEOUT_MS) {r.left=r.right=0;r.action='no-link';return r;}
  if (r.packet.mode===0) {Object.assign(r,manualMix(r.packet.drive,r.packet.turn));r.action='manual';return r;}
  return avoidDrive(r,left_cm,right_cm,now_ms);
}
