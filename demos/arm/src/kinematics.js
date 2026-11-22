// Pure position kinematics. Standard analytical pitch sweep + bounded CCD refinement.
// This is NOT a port of Vraj's missing kinematics.py. Angles follow calibrate.py:30-39.
import { GEOMETRY as G, JOINTS, HOME_DEG, MAX_REACH_M, TOLERANCE_M } from './parameters.js';
export const rad = deg => deg * Math.PI / 180;
export const deg = radians => radians * 180 / Math.PI;
export const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lengths = [G.upperArm_m, G.forearm_m, G.tool_m];
const bounds = JOINTS.slice(1, 4).map(j => j.limits_deg.map(rad));

export function clampPose(pose = HOME_DEG) {
  return JOINTS.map((j, i) => clamp(Number.isFinite(pose[i]) ? pose[i] : HOME_DEG[i], ...j.limits_deg));
}

export function forward(pose) {
  const q = clampPose(pose), yaw = rad(q[0]);
  const points = [[0, 0, 0], [0, 0, G.shoulderHeight_m]];
  let reach_m = 0, height_m = G.shoulderHeight_m, pitch_rad = 0;
  for (let i = 0; i < 3; i++) {
    pitch_rad += rad(q[i + 1]);
    reach_m += lengths[i] * Math.cos(pitch_rad);
    height_m += lengths[i] * Math.sin(pitch_rad);
    points.push([reach_m * Math.cos(yaw), reach_m * Math.sin(yaw), height_m]);
  }
  return { points, position: points[4], pitch_deg: deg(pitch_rad), roll_deg: q[4],
    jawGap_m: G.maxJawGap_m * q[5] / JOINTS[5].limits_deg[1] };
}

function planar(q) {
  const points = [[0, 0]];
  let pitch = 0;
  for (let i = 0; i < 3; i++) {
    pitch += q[i];
    const p = points[i];
    points.push([p[0] + lengths[i] * Math.cos(pitch), p[1] + lengths[i] * Math.sin(pitch)]);
  }
  return points;
}
const error2 = (q, target) => {
  const p = planar(q)[3];
  return (p[0] - target[0]) ** 2 + (p[1] - target[1]) ** 2;
};

// Exact single-joint minimisation with hard bounds, repeated from several seeds.
function refine(seed, target) {
  const q = seed.slice();
  for (let pass = 0; pass < 100; pass++) {
    const before = error2(q, target);
    if (before < 1e-14) break;
    for (let j = 2; j >= 0; j--) {
      const pts = planar(q), pivot = pts[j], end = pts[3];
      const a = Math.atan2(end[1] - pivot[1], end[0] - pivot[0]);
      const b = Math.atan2(target[1] - pivot[1], target[0] - pivot[0]);
      let best = q[j], cost = error2(q, target);
      const original = q[j];
      for (const turns of [-1, 0, 1]) {
        q[j] = clamp(original + b - a + turns * 2 * Math.PI, ...bounds[j]);
        const e = error2(q, target);
        if (e < cost) { cost = e; best = q[j]; }
      }
      q[j] = best;
    }
    if (before - error2(q, target) < 1e-15) break;
  }
  return q;
}

export function inverse(target_m, previous_deg = HOME_DEG) {
  const previous = clampPose(previous_deg);
  if (!Array.isArray(target_m) || target_m.length !== 3 || !target_m.every(Number.isFinite)) {
    return { angles_deg: previous, position: forward(previous).position, reachable: false,
      error_m: null, reason: 'Enter three finite coordinates.' };
  }
  const yaw = deg(Math.atan2(target_m[1], target_m[0]));
  const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
  const baseAngles = [...new Set([yaw, wrap(yaw + 180), ...JOINTS[0].limits_deg, previous[0]]
    .map(a => clamp(a, ...JOINTS[0].limits_deg)))];
  let best = previous, cost = distance(forward(best).position, target_m);
  let motion = Infinity;
  for (const base of baseAngles) {
    const t = [target_m[0] * Math.cos(rad(base)) + target_m[1] * Math.sin(rad(base)),
      target_m[2] - G.shoulderHeight_m];
    const seeds = [previous.slice(1, 4).map(rad)];
    // At each tool pitch, reduce to a two-link triangle and try both elbow branches.
    for (let pitch_deg = -180; pitch_deg <= 360; pitch_deg += 5) {
      const pitch = rad(pitch_deg);
      const x = t[0] - G.tool_m * Math.cos(pitch), z = t[1] - G.tool_m * Math.sin(pitch);
      const c = clamp((x*x + z*z - G.upperArm_m**2 - G.forearm_m**2) /
        (2 * G.upperArm_m * G.forearm_m), -1, 1);
      for (const sign of [-1, 1]) {
        const elbow = sign * Math.acos(c);
        const shoulder = Math.atan2(z, x) - Math.atan2(G.forearm_m * Math.sin(elbow),
          G.upperArm_m + G.forearm_m * Math.cos(elbow));
        for (const turns of [0, 1]) {
          const s = shoulder + turns * Math.PI * 2;
          seeds.push([s, elbow, pitch - s - elbow].map((v, i) => clamp(v, ...bounds[i])));
        }
      }
    }
    // Keep distinct low-error seeds, plus corners to escape stationary straight poses.
    seeds.sort((a, b) => error2(a, t) - error2(b, t));
    const chosen = [];
    for (const s of seeds) {
      if (!chosen.some(q => q.every((v, i) => Math.abs(v - s[i]) < 0.05))) chosen.push(s);
      if (chosen.length === 10) break;
    }
    for (const s of bounds[0]) for (const e of bounds[1]) for (const w of bounds[2]) chosen.push([s,e,w]);
    for (const seed of chosen) {
      const q = refine(seed, t);
      const pose = clampPose([base, ...q.map(deg), previous[4], previous[5]]);
      const error = distance(forward(pose).position, target_m);
      const travel = pose.reduce((sum, a, i) => sum + (a - previous[i])**2, 0);
      if (error < cost - 1e-7 || (error < 0.00005 && cost < 0.00005 && travel < motion)) {
        best = pose; cost = error; motion = travel;
      }
    }
  }
  const reachable = cost <= TOLERANCE_M;
  const outside = distance(target_m, [0, 0, G.shoulderHeight_m]) > MAX_REACH_M + TOLERANCE_M;
  return { angles_deg: best, position: forward(best).position, reachable, error_m: cost,
    reason: reachable ? 'Target reached.' : outside ? 'Beyond reach. Nearest pose found.' : 'Joint limit. Nearest pose found.' };
}

// Linear joint-space interpolation from arm.py:156-166, with a clamped time fraction.
export function interpolate(start, end, fraction) {
  const a = clampPose(start), b = clampPose(end), t = clamp(Number.isFinite(fraction) ? fraction : 0, 0, 1);
  return a.map((v, i) => v + (b[i] - v) * t);
}
