// SI lengths and degrees. Photo-based model estimates, not hardware measurements.
// Source and modelling scope: ../SOURCES.md.
export const GEOMETRY = Object.freeze({
  shoulderHeight_m: 0.13, upperArm_m: 0.17, forearm_m: 0.125, tool_m: 0.150,
  baseRadius_m: 0.082, baseHeight_m: 0.085, plateThickness_m: 0.018,
  upperWidth_m: 0.076, forearmWidth_m: 0.075, maxJawGap_m: 0.055,
});
// Nominal standard-size envelope, not identification of the photographed servo.
// Manufacturer and pixel measurements: ../REALISM.md, ../out/photo-measurements.json.
export const APPEARANCE = Object.freeze({
  blue_srgb: '#1b77bd', black_srgb: '#0c0d0d',
  servoLength_m: 0.0407, servoWidth_m: 0.0197, servoDepth_m: 0.0429,
  nemaFace_m: 0.0423, nemaLength_m: 0.048, shaftDiameter_m: 0.005,
  edgeChamfer_m: 0.0012, upperHalfSpan_m: 0.052, forearmHalfSpan_m: 0.040,
});
export const SERVO_COMMAND_LIMITS_DEG = Object.freeze([0, 180]);
// Public calibration.json m and b; arm.py:87-89 clamps raw servo commands.
export const CALIBRATION = Object.freeze({
  shoulder: { m: -1, b: 180 }, elbow: { m: 1, b: 90 }, wrist: { m: -1, b: 90 },
});
function commandBounds({ m, b }) {
  return SERVO_COMMAND_LIMITS_DEG.map(command => (command - b) / m).sort((a, c) => a - c);
}
// Uncalibrated visual mappings. Full 0..180 servo travel maps to signed roll
// and a 0..90 model opening angle for the paired jaws. Not hardware commands.
export const ESTIMATED_SERVO_MAP = Object.freeze({
  roll: { m: 1, b: 90 }, grip: { m: 2, b: 0 },
});
export const JOINTS = Object.freeze([
  { key: 'base', label: 'Base', limits_deg: [-120, 120] }, // control3d.py:60 UI bounds, not measured stops
  { key: 'shoulder', label: 'Shoulder', limits_deg: commandBounds(CALIBRATION.shoulder) },
  { key: 'elbow', label: 'Elbow', limits_deg: commandBounds(CALIBRATION.elbow) },
  { key: 'wrist', label: 'Wrist pitch', limits_deg: commandBounds(CALIBRATION.wrist) },
  { key: 'roll', label: 'Wrist roll', limits_deg: commandBounds(ESTIMATED_SERVO_MAP.roll) },
  { key: 'grip', label: 'Grip', limits_deg: commandBounds(ESTIMATED_SERVO_MAP.grip) },
]);
export const HOME_DEG = Object.freeze([0, 75, -65, -25, 0, 35]);
// arm.py:27-28 and 156-166: linear joint interpolation, 40 steps * 0.02 s.
export const MOVE_DURATION_S = 40 * 0.02;
export const TOLERANCE_M = 0.001;
export const MAX_REACH_M = GEOMETRY.upperArm_m + GEOMETRY.forearm_m + GEOMETRY.tool_m;
