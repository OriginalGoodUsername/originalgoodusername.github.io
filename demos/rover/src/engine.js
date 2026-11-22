import config from './config.json' with { type: 'json' };
import { findLayout } from './layouts.js';
import { inverseKinematics, forwardKinematics, limitWheelSpeeds, integratePose } from './kinematics.js';
import { collides, sampleRay } from './lidar.js';
import { createGrid, clearGrid, updateRay } from './grid.js';

export { config };

export function createSimulation(layoutId = 'rooms') {
  const layout = findLayout(layoutId);
  return { layout, pose: { ...layout.start }, estimatedPose: { ...layout.start },
    wheels: [0, 0, 0, 0], scan: [], sweepAngle_rad: 0,
    grid: createGrid(layout.width_m, layout.height_m), knownCells: 0, scanCount: 0,
    elapsed_s: 0, drift: false, blocked: false, sampleCount: 0,
    _sampleElapsed_s: 0, _scanIndex: 0, _randomState: config.lidar.noise_seed };
}

export function resetMap(sim) {
  clearGrid(sim.grid);
  sim.knownCells = 0;
  sim.scan = [];
  sim.scanCount = 0;
  sim.sampleCount = 0;
  sim._scanIndex = 0;
  sim._sampleElapsed_s = 0;
  sim.sweepAngle_rad = 0;
  sim._randomState = config.lidar.noise_seed;
  // Resetting starts a fresh map at the current true pose, without teleporting the rover.
  sim.estimatedPose = { ...sim.pose };
}

export function setDrift(sim, enabled) {
  const next = Boolean(enabled);
  if (sim.drift === next) return;
  sim.drift = next;
  // Avoid mixing two pose models in one map when switching the comparison.
  resetMap(sim);
}

function random01(sim) {
  // A seeded integer generator makes the small illustrative sensor noise reproducible.
  sim._randomState = (Math.imul(1664525, sim._randomState) + 1013904223) >>> 0;
  return sim._randomState / 4294967296;
}

function measure(sim) {
  const angle_rad = -sim._scanIndex * config.lidar.angular_resolution_rad;
  const ray = sampleRay(sim.layout, sim.pose, angle_rad, random01(sim));
  // Preserve the acquisition origin for RViz-style returns while the robot moves.
  ray.origin = { ...sim.pose };
  sim.scan[sim._scanIndex] = ray;
  sim.sweepAngle_rad = angle_rad;
  if (ray.valid) updateRay(sim.grid, sim.estimatedPose,
    sim.estimatedPose.yaw + angle_rad, ray.range_m, ray.hit);
  sim._scanIndex++;
  sim.sampleCount++;
  if (sim._scanIndex === config.lidar.samples_per_scan) {
    sim._scanIndex = 0;
    sim.scanCount++;
  }
}

/** Advance by at most the generated catch-up budget. There is no wall-clock dependency. */
export function stepSimulation(sim, command = {}, dt_s) {
  if (!Number.isFinite(dt_s) || dt_s < 0) throw new RangeError('Finite nonnegative timestep required.');
  if (dt_s === 0) return sim;
  const axis = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
  const requested = {
    vx_m_s: axis(command.forward) * config.robot.max_forward_m_s,
    vy_m_s: axis(command.left) * config.robot.max_left_m_s,
    yaw_rad_s: axis(command.turn) * config.robot.max_turn_rad_s,
  };
  sim.wheels = limitWheelSpeeds(inverseKinematics(requested));
  const odometryVelocity = forwardKinematics(sim.wheels);
  const truthVelocity = sim.drift
    ? forwardKinematics(sim.wheels.map((speed, i) => speed * config.robot.slip_factors[i]))
    : odometryVelocity;
  sim.blocked = false;
  let remaining_s = Math.min(dt_s, config.timing.frame_catchup_s);
  const samplePeriod_s = 1 / config.lidar.sample_hz;
  // Sensor events split the integration, so each ray uses its acquisition pose.
  // The same bounded steps prevent tunnelling through thin walls at the demo's speeds.
  while (remaining_s > 1e-12) {
    const slice_s = Math.min(remaining_s, samplePeriod_s - sim._sampleElapsed_s);
    const candidate = integratePose(sim.pose, truthVelocity, slice_s);
    if (collides(sim.layout, candidate)) {
      sim.blocked = true;
      // Circular footprint permits in-place turning while translation is blocked.
      sim.pose = { ...sim.pose, yaw: candidate.yaw };
    } else sim.pose = candidate;
    sim.estimatedPose = sim.drift
      ? integratePose(sim.estimatedPose, odometryVelocity, slice_s)
      : { ...sim.pose };
    sim.elapsed_s += slice_s;
    sim._sampleElapsed_s += slice_s;
    remaining_s -= slice_s;
    if (sim._sampleElapsed_s >= samplePeriod_s - 1e-12) {
      sim._sampleElapsed_s = 0;
      measure(sim);
    }
  }
  sim.knownCells = sim.grid.knownCells;
  return sim;
}
