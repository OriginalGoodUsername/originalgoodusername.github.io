import config from './config.json' with { type: 'json' };

// WPILib inverse matrix, cited in ../SOURCES.md. x forward, y left, yaw CCW.
// Wheel order FL, FR, RL, RR. Angular wheel commands are in rad/s.
export function inverseKinematics({ vx_m_s = 0, vy_m_s = 0, yaw_rad_s = 0 }, robot = config.robot) {
  if (![vx_m_s, vy_m_s, yaw_rad_s].every(Number.isFinite)) throw new TypeError('Finite chassis velocities required.');
  const k_m = robot.half_wheelbase_m + robot.half_track_m;
  const r_m = robot.wheel_radius_m;
  if (!(k_m > 0 && r_m > 0)) throw new RangeError('Positive wheel geometry required.');
  return [
    (vx_m_s - vy_m_s - k_m * yaw_rad_s) / r_m,
    (vx_m_s + vy_m_s + k_m * yaw_rad_s) / r_m,
    (vx_m_s + vy_m_s - k_m * yaw_rad_s) / r_m,
    (vx_m_s - vy_m_s + k_m * yaw_rad_s) / r_m,
  ];
}

export function forwardKinematics(wheels, robot = config.robot) {
  if (wheels.length !== 4 || !wheels.every(Number.isFinite)) throw new TypeError('Four finite wheel speeds required.');
  const [fl, fr, rl, rr] = wheels;
  const k_m = robot.half_wheelbase_m + robot.half_track_m;
  const r_m = robot.wheel_radius_m;
  if (!(k_m > 0 && r_m > 0)) throw new RangeError('Positive wheel geometry required.');
  return {
    vx_m_s: r_m * (fl + fr + rl + rr) / 4,
    vy_m_s: r_m * (-fl + fr + rl - rr) / 4,
    yaw_rad_s: r_m * (-fl + fr - rl + rr) / (4 * k_m),
  };
}

export function limitWheelSpeeds(wheels, maximum_rad_s = config.robot.max_wheel_rad_s) {
  if (!(maximum_rad_s > 0) || !Number.isFinite(maximum_rad_s)) throw new RangeError('Positive wheel limit required.');
  if (wheels.length !== 4 || !wheels.every(Number.isFinite)) throw new TypeError('Four finite wheel speeds required.');
  const peak = Math.max(maximum_rad_s, ...wheels.map(Math.abs));
  return wheels.map(speed => speed * maximum_rad_s / peak);
}

export const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// Exact planar rigid-body integration for constant body velocity over dt_s.
// The small-angle forms avoid cancellation without adding a physical parameter.
export function integratePose(pose, { vx_m_s, vy_m_s, yaw_rad_s }, dt_s) {
  if (!(dt_s >= 0) || !Number.isFinite(dt_s)) throw new RangeError('Finite nonnegative timestep required.');
  const theta = yaw_rad_s * dt_s;
  const sinc = Math.abs(theta) < 1e-6 ? 1 - theta * theta / 6 : Math.sin(theta) / theta;
  const cosc = Math.abs(theta) < 1e-6 ? theta / 2 - theta ** 3 / 24 : (1 - Math.cos(theta)) / theta;
  const localX = dt_s * (sinc * vx_m_s - cosc * vy_m_s);
  const localY = dt_s * (cosc * vx_m_s + sinc * vy_m_s);
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  return { x: pose.x + c * localX - s * localY,
    y: pose.y + s * localX + c * localY,
    yaw: wrapAngle(pose.yaw + theta) };
}
