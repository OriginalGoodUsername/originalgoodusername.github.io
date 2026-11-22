// Port of Vraj Patel's src/main.py at 80f30f31ec63007c7914e50a3d9050ce8e832071.
// Exact source locations and browser-only safeguards are in ../SOURCES.md.
// Angles are servo command degrees, not measured joint angles.
export const OPEN_ANGLES = Object.freeze([90, 0, 0, 180, 180, 90]);
export const CLOSED_ANGLES = Object.freeze([90, 180, 180, 0, 0, 0]);
export const CHANNELS = Object.freeze(['Wrist', 'Pinky', 'Ring', 'Middle', 'Index', 'Thumb']
  .map((name, channel) => Object.freeze({name, channel, min_deg: 0, max_deg: 180,
    open_deg: OPEN_ANGLES[channel], closed_deg: CLOSED_ANGLES[channel]})));
export const SMOOTH = 0.15;
export const MAX_STEP_DEG = 12;
export const SNAP_THRESHOLD_DEG = 10;
export const HOLD_FRAMES = 15;
export const LANDMARK_SMOOTH = 0.55;
export const HAND_CONNECTIONS = Object.freeze([
  [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],
  [0,9],[9,10],[10,11],[11,12],[0,13],[13,14],[14,15],[15,16],
  [0,17],[17,18],[18,19],[19,20],[5,9],[9,13],[13,17]
].map(Object.freeze));

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (a, b) => ((a.x-b.x)**2 + (a.y-b.y)**2)**0.5;

export function validLandmarks(landmarks) {
  return Array.isArray(landmarks) && landmarks.length === 21 && landmarks.every(
    p => p && Number.isFinite(p.x) && Number.isFinite(p.y));
}

export function clampServo(angles) {
  // Bad detector or UI input must never leak NaN into model rotations.
  return CHANNELS.map(({channel, min_deg, max_deg, open_deg}) =>
    clamp(Number.isFinite(angles?.[channel]) ? angles[channel] : open_deg, min_deg, max_deg));
}

export function landmarksToServo(landmarks) {
  if (!validLandmarks(landmarks)) throw new TypeError('Expected 21 finite normalized XY landmarks');
  const wrist = landmarks[0];
  function fingerCurl(tip, mcp) {
    const mcpDistance = distance(landmarks[mcp], wrist);
    if (mcpDistance < 0.01) return 0;
    const ratio = distance(landmarks[tip], wrist) / mcpDistance;
    const raw = clamp((2.5-ratio)/2, 0, 1);
    return clamp((raw-0.39)/0.44, 0, 1);
  }
  function thumbAbduction() {
    const index = landmarks[5], pinky = landmarks[17], thumb = landmarks[4];
    const palmSize = distance(wrist, landmarks[9]);
    if (palmSize < 0.001) return 0;
    const kx = pinky.x-index.x, ky = pinky.y-index.y;
    const thumbSign = kx*(thumb.y-index.y)-ky*(thumb.x-index.x);
    const wristSign = kx*(wrist.y-index.y)-ky*(wrist.x-index.x);
    if ((thumbSign > 0) !== (wristSign > 0)) return 1;
    return clamp((0.46-distance(thumb,index)/palmSize)/0.10, 0, 1);
  }
  const lerp = (curl, channel) => Math.trunc(OPEN_ANGLES[channel] +
    curl*(CLOSED_ANGLES[channel]-OPEN_ANGLES[channel]));
  return clampServo([
    clamp(Math.trunc(90-(wrist.x-0.5)*180), 0, 180),
    lerp(fingerCurl(20,17),1), lerp(fingerCurl(16,13),2),
    lerp(fingerCurl(12,9),3), lerp(fingerCurl(8,5),4), lerp(thumbAbduction(),5)
  ]);
}

export function smoothServo(previous, target) {
  const before = clampServo(previous), goal = clampServo(target);
  return before.map((value, i) => {
    const next = SMOOTH*goal[i] + (1-SMOOTH)*value;
    let result = value + clamp(next-value, -MAX_STEP_DEG, MAX_STEP_DEG);
    // These snaps follow the rate limit in the source, so a snapped step may
    // exceed MAX_STEP_DEG. Preserve that order and integer truncation.
    if (result <= SNAP_THRESHOLD_DEG) result = 0;
    else if (result >= 180-SNAP_THRESHOLD_DEG) result = 180;
    return Math.trunc(result);
  });
}

export function servoToCurl(angles) {
  const bounded = clampServo(angles);
  return CHANNELS.slice(1).map(({channel,open_deg,closed_deg}) =>
    clamp((bounded[channel]-open_deg)/(closed_deg-open_deg), 0, 1));
}

export function smoothLandmarks(previous, landmarks) {
  if (!validLandmarks(landmarks)) return null;
  if (!validLandmarks(previous)) return landmarks.map(({x,y}) => ({x,y}));
  return landmarks.map(({x,y}, i) => ({
    x: LANDMARK_SMOOTH*x + (1-LANDMARK_SMOOTH)*previous[i].x,
    y: LANDMARK_SMOOTH*y + (1-LANDMARK_SMOOTH)*previous[i].y
  }));
}

export function createTrackingState(angles = OPEN_ANGLES) {
  const values = clampServo(angles);
  return {angles: values, lastValid: [...values], framesNoHand: 0, landmarks: null};
}

export function stepTracking(state, landmarks) {
  // One call per processed camera frame, matching the source's frame-based rules.
  if (validLandmarks(landmarks)) {
    const angles = smoothServo(state.angles, landmarksToServo(landmarks));
    return {angles, lastValid: [...angles], framesNoHand: 0,
      landmarks: smoothLandmarks(state.landmarks, landmarks)};
  }
  const framesNoHand = state.framesNoHand+1;
  const holding = framesNoHand <= HOLD_FRAMES;
  return {angles: holding ? [...state.lastValid] : clampServo(state.angles).map((value,i) =>
    Math.trunc(0.1*OPEN_ANGLES[i]+0.9*value)), lastValid: [...state.lastValid], framesNoHand,
    landmarks: holding ? state.landmarks : null};
}
