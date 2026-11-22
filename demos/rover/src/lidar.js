import config from './config.json' with { type: 'json' };

const cross = (ax, ay, bx, by) => ax * by - ay * bx;
const EPS = 1e-10; // Numerical tolerance, not a physical sensor parameter.

function segmentRange(origin, dx, dy, wall) {
  const sx = wall.x2 - wall.x1, sy = wall.y2 - wall.y1;
  const ox = wall.x1 - origin.x, oy = wall.y1 - origin.y;
  const determinant = cross(dx, dy, sx, sy);
  if (Math.abs(determinant) < EPS) {
    if (Math.abs(cross(ox, oy, dx, dy)) >= EPS) return Infinity;
    const a = ox * dx + oy * dy;
    const b = (wall.x2 - origin.x) * dx + (wall.y2 - origin.y) * dy;
    if (Math.max(a, b) < -EPS) return Infinity;
    return Math.max(0, Math.min(a, b));
  }
  const range_m = cross(ox, oy, sx, sy) / determinant;
  const along = cross(ox, oy, dx, dy) / determinant;
  return range_m >= -EPS && along >= -EPS && along <= 1 + EPS ? Math.max(0, range_m) : Infinity;
}

function rectangleRange(origin, dx, dy, rect) {
  let near = 0, far = Infinity;
  for (const [position, direction, lower, upper] of [
    [origin.x, dx, rect.x, rect.x + rect.width],
    [origin.y, dy, rect.y, rect.y + rect.height],
  ]) {
    if (Math.abs(direction) < EPS) {
      if (position < lower || position > upper) return Infinity;
      continue;
    }
    const a = (lower - position) / direction, b = (upper - position) / direction;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far + EPS) return Infinity;
  }
  return far >= 0 ? near : Infinity;
}

function circleRange(origin, dx, dy, circle) {
  const ox = origin.x - circle.x, oy = origin.y - circle.y;
  const c = ox * ox + oy * oy - circle.radius * circle.radius;
  if (c <= 0) return 0;
  const b = ox * dx + oy * dy;
  const discriminant = b * b - c;
  if (discriminant < -EPS) return Infinity;
  const near = -b - Math.sqrt(Math.max(0, discriminant));
  return near >= -EPS ? Math.max(0, near) : Infinity;
}

/** First geometric return, or max range with hit:false. Obstacles behind a hit are occluded. */
export function castRay(layout, origin, angle_rad, max_range_m = config.lidar.max_range_m) {
  if (![origin.x, origin.y, angle_rad, max_range_m].every(Number.isFinite) || !(max_range_m > 0)) {
    throw new RangeError('A finite ray and positive range are required.');
  }
  const dx = Math.cos(angle_rad), dy = Math.sin(angle_rad);
  let nearest = Infinity;
  for (const wall of layout.walls ?? []) nearest = Math.min(nearest, segmentRange(origin, dx, dy, wall));
  for (const rect of layout.rectangles ?? []) nearest = Math.min(nearest, rectangleRange(origin, dx, dy, rect));
  for (const circle of layout.circles ?? []) nearest = Math.min(nearest, circleRange(origin, dx, dy, circle));
  const hit = nearest <= max_range_m + EPS;
  return { range_m: hit ? Math.min(nearest, max_range_m) : max_range_m, hit };
}

/** Uniform noise and quantisation are demo approximations, not the manufacturer's error model. */
export function sampleRay(layout, pose, angle_rad, random01, sensor = config.lidar) {
  const ray = castRay(layout, pose, pose.yaw + angle_rad, sensor.max_range_m);
  if (ray.hit && ray.range_m < sensor.min_range_m) {
    return { angle_rad, range_m: ray.range_m, hit: false, valid: false };
  }
  if (!ray.hit) return { angle_rad, range_m: sensor.max_range_m, hit: false, valid: true };
  const noisy = ray.range_m + (2 * random01 - 1) * sensor.noise_half_width_m;
  const quantised = Math.round(noisy / sensor.range_resolution_m) * sensor.range_resolution_m;
  const range_m = Math.max(sensor.min_range_m, Math.min(sensor.max_range_m, quantised));
  return { angle_rad, range_m, hit: true, valid: true };
}

function pointSegmentDistanceSquared(point, wall) {
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1,
    ((point.x - wall.x1) * dx + (point.y - wall.y1) * dy) / lengthSquared)) : 0;
  return (point.x - wall.x1 - t * dx) ** 2 + (point.y - wall.y1 - t * dy) ** 2;
}

// A conservative circular footprint encloses the wheels and body at every yaw.
export function collides(layout, point, radius_m = config.robot.collision_radius_m) {
  if (point.x - radius_m < 0 || point.y - radius_m < 0 ||
      point.x + radius_m > layout.width_m || point.y + radius_m > layout.height_m) return true;
  const radiusSquared = radius_m * radius_m;
  for (const wall of layout.walls ?? []) if (pointSegmentDistanceSquared(point, wall) < radiusSquared) return true;
  for (const rect of layout.rectangles ?? []) {
    const closestX = Math.max(rect.x, Math.min(rect.x + rect.width, point.x));
    const closestY = Math.max(rect.y, Math.min(rect.y + rect.height, point.y));
    if ((point.x - closestX) ** 2 + (point.y - closestY) ** 2 < radiusSquared) return true;
  }
  for (const circle of layout.circles ?? []) {
    if ((point.x - circle.x) ** 2 + (point.y - circle.y) ** 2 < (radius_m + circle.radius) ** 2) return true;
  }
  return false;
}
