// SI photo estimates, NOT measurements. See hand/REALISM.md and photo-measurements.json.
// Bought-part envelopes are proxies; no part number is legible in the photos.
export const PARTS = Object.freeze({
  standardServo_m: [0.0407,0.0429,0.0197], // TowerPro MG996R nominal envelope.
  microServo_m: [0.023,0.029,0.0122], // TowerPro SG90 nominal envelope.
  // Boards as length, thickness, width.
  unoBoard_m: [0.0686,0.0016,0.0534], // Arduino Uno Rev3 maker dimensions.
  driverBoard_m: [0.062,0.0016,0.025], // PCA9685 16-channel servo board; clone revision unknown.
  // Electronics plate and its 5 mm standoffs: tidy-layout estimates, not a measured part.
  plate_m: [0.1456,0.003,0.0564], standoff_m: 0.005,
});
export const COLOURS = Object.freeze({
  purple: '#593b6e', black: '#0f0b08', blueServo: '#121a2e',
  // Smaller accessories sampled/visually matched separately; no calibrated albedo claim.
  pcb: '#123e59', redPcb: '#71352d', metal: '#a9acb0',
  orange: '#b45b23', red: '#943026', brown: '#43271e', tendon: '#33302c',
});
export const GEOMETRY = Object.freeze({
  baseRadius_m: 0.040, baseHeight_m: 0.046, frameHeight_m: 0.111,
  shellWall_m: 0.0022, wristHeight_m: 0.166,
  palmWidth_m: 0.078, palmHeight_m: 0.081, palmDepth_m: 0.024,
  fingerWidth_m: 0.016, fingerDepth_m: 0.015, jointGap_m: 0.0016,
  fingerLengths_m: [[0.021,0.021,0.018],[0.034,0.027,0.023],
    [0.038,0.030,0.024],[0.034,0.028,0.022],[0.026,0.022,0.019]],
  // Thumb, index, middle, ring, pinky. Illustrative joint coupling, not tendon physics.
  closedJointAngles_deg: [85,85,50], wristNeutral_deg: 90,
});
export const CAMERA = Object.freeze({width_px: 640, height_px: 480, maxInferenceHz: 15});
