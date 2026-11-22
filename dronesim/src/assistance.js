import config from '../config/world.json' with { type: 'json' };
import { physical as p } from './physics.js';
import { control } from './controller.js';
import { clamp, eulerFromQuaternion } from './math.js';

// Browser assistance changes commanded attitude, never position or velocity.
export function assistPilot(state, pilot, showcase = false) {
  const [x, y] = state.position, [vx, vy] = state.velocity;
  const radius = Math.hypot(x, y);
  const blend = showcase ? 1 : clamp((radius - config.return_start_m) / config.return_blend_m, 0, 1);
  if (!blend) return pilot;
  const phase = state.time * config.drift_frequency_rad_s;
  const tx = showcase ? config.drift_radius_m * Math.sin(phase) : 0;
  const ty = showcase ? config.drift_radius_m * Math.sin(phase * 0.7) : 0;
  const gain = showcase ? config.position_gain_s_inv2 : config.return_gain_s_inv2;
  const ax = (tx - x) * gain - vx * config.velocity_gain_s_inv;
  const ay = (ty - y) * gain - vy * config.velocity_gain_s_inv;
  const yaw = eulerFromQuaternion(state.attitude)[2], co = Math.cos(yaw), si = Math.sin(yaw);
  const angle = acceleration => clamp(Math.atan2(acceleration, p.gravity_m_s2) / control.angle_limit_rad,
    -config.assist_limit_fraction, config.assist_limit_fraction);
  const roll = angle(ax * si - ay * co), pitch = angle(ax * co + ay * si);
  return { ...pilot, roll: pilot.roll * (1 - blend) + roll * blend,
    pitch: pilot.pitch * (1 - blend) + pitch * blend };
}

// Conservative sphere against the primitive world. Ground uses engine foot contacts.
export function obstacleContact(state, obstacles) {
  const radius = Math.max(...p.motor_positions_m.map(v => Math.hypot(v[0], v[1])));
  return obstacles.some(o => {
    const d = state.position.map((v, i) => v - o.center[i]);
    if (o.kind === 'cylinder') {
      return Math.hypot(Math.max(0, Math.hypot(d[0], d[1]) - o.radius_m),
        Math.max(0, Math.abs(d[2]) - o.height_m / 2)) < radius;
    }
    return Math.hypot(...d.map((v, i) => Math.max(0, Math.abs(v) - o.size[i] / 2))) < radius;
  });
}
