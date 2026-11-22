import config from './config.json' with { type: 'json' };

export function createGrid(width_m, height_m, resolution_m = config.grid.resolution_m) {
  if (![width_m, height_m, resolution_m].every(value => Number.isFinite(value) && value > 0)) {
    throw new RangeError('Positive finite map dimensions are required.');
  }
  const width = Math.ceil(width_m / resolution_m), height = Math.ceil(height_m / resolution_m);
  const logOdds = new Float32Array(width * height);
  logOdds.fill(config.grid.prior_log_odds);
  return { width, height, resolution_m, logOdds, seen: new Uint8Array(width * height), knownCells: 0 };
}

export function clearGrid(grid) {
  grid.logOdds.fill(config.grid.prior_log_odds);
  grid.seen.fill(0);
  grid.knownCells = 0;
}

export function cellIndex(grid, x_m, y_m) {
  const x = Math.floor(x_m / grid.resolution_m), y = Math.floor(y_m / grid.resolution_m);
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height ? y * grid.width + x : -1;
}

export function updateCell(grid, x, y, occupied, settings = config.grid) {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return;
  const index = y * grid.width + x;
  if (!grid.seen[index]) { grid.seen[index] = 1; grid.knownCells++; }
  const evidence = occupied ? settings.hit_log_odds : settings.miss_log_odds;
  grid.logOdds[index] = Math.max(settings.min_log_odds, Math.min(settings.max_log_odds,
    grid.logOdds[index] + evidence));
}

export function occupancy(grid, index) {
  if (index < 0 || index >= grid.logOdds.length || !grid.seen[index]) return null;
  return 1 / (1 + Math.exp(-grid.logOdds[index]));
}

/** Log-odds inverse sensor update, cited to Thrun section 2 in ../SOURCES.md.
 * Clip before DDA traversal. A clipped far endpoint is never made occupied.
 */
export function updateRay(grid, origin, angle_rad, range_m, hit, settings = config.grid) {
  if (!(range_m > 0) || ![origin.x, origin.y, angle_rad, range_m].every(Number.isFinite)) return;
  const dx = Math.cos(angle_rad) * range_m, dy = Math.sin(angle_rad) * range_m;
  const ex = origin.x + dx, ey = origin.y + dy;
  const xmax = grid.width * grid.resolution_m, ymax = grid.height * grid.resolution_m;
  const endpointInside = ex >= 0 && ey >= 0 && ex < xmax && ey < ymax;
  let enter = 0, leave = 1;
  for (const [start, delta, maximum] of [[origin.x, dx, xmax], [origin.y, dy, ymax]]) {
    if (Math.abs(delta) < 1e-12) {
      if (start < 0 || start >= maximum) return;
      continue;
    }
    const first = -start / delta, second = (maximum - start) / delta;
    enter = Math.max(enter, Math.min(first, second));
    leave = Math.min(leave, Math.max(first, second));
    if (enter > leave) return;
  }
  const res = grid.resolution_m;
  // Clamp the exact upper edge into the final cell for clear-ray traversal only.
  const column = value => Math.max(0, Math.min(grid.width - 1, Math.floor(value / res)));
  const row = value => Math.max(0, Math.min(grid.height - 1, Math.floor(value / res)));
  const ax = origin.x + enter * dx, ay = origin.y + enter * dy;
  let x = column(ax), y = row(ay);
  const endX = column(origin.x + leave * dx), endY = row(origin.y + leave * dy);
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  const deltaX = Math.abs(dx) > 1e-12 ? res / Math.abs(dx) : Infinity;
  const deltaY = Math.abs(dy) > 1e-12 ? res / Math.abs(dy) : Infinity;
  let nextX = Number.isFinite(deltaX) ? ((x + (stepX > 0 ? 1 : 0)) * res - origin.x) / dx : Infinity;
  let nextY = Number.isFinite(deltaY) ? ((y + (stepY > 0 ? 1 : 0)) * res - origin.y) / dy : Infinity;
  // Each step crosses a row or column; this bound also protects malformed input.
  for (let remaining = grid.width + grid.height + 1; remaining > 0; remaining--) {
    const terminal = x === endX && y === endY;
    updateCell(grid, x, y, Boolean(terminal && hit && endpointInside), settings);
    if (terminal) break;
    if (Math.abs(nextX - nextY) < 1e-12) {
      x += stepX; y += stepY; nextX += deltaX; nextY += deltaY;
    } else if (nextX < nextY) { x += stepX; nextX += deltaX; }
    else { y += stepY; nextY += deltaY; }
    if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) break;
  }
}
