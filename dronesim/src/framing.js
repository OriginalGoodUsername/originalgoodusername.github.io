// Renderer-frame perspective fit.
export function fitOrbitDistance(points, target, direction, fovRad, aspect, margin, bottomMargin, width) {
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const horizontal = Math.hypot(direction[0], direction[2]);
  const right = [direction[2] / horizontal, 0, -direction[0] / horizontal];
  const up = [direction[1] * right[2], horizontal, -direction[1] * right[0]];
  const tanVertical = Math.tan(fovRad / 2), tanHorizontal = tanVertical * aspect;
  const rows = points.map(point => {
    const relative = point.map((value, i) => value - target[i]);
    return [dot(relative, right) / tanHorizontal, dot(relative, up) / tanVertical, dot(relative, direction)];
  });
  let low = Math.max(...rows.map(([, y, z]) => z + Math.abs(y) / (1 - (y < 0 ? bottomMargin : margin))));
  let high = Math.max(low, ...rows.map(([x, , z]) => z + Math.abs(x) / (width ?? 1 - margin)));
  if (width === undefined) return high;
  // Solve the combined projected width.
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2, xs = rows.map(([x, , z]) => x / (mid - z));
    if (Math.max(...xs) - Math.min(...xs) > 2 * width) low = mid; else high = mid;
  }
  return high;
}
