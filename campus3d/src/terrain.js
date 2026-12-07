/**
 * Ground height from the 20 m national DEM (resampled to 10 m by tools/elevation.py), in metres relative to
 * the campus-centre ground level. H(x, n) is used by every builder that touches the ground.
 */
let T = null;
export function setTerrain(t) { T = t || null; }
export function H(x, n) {
  if (!T) return 0;
  const { x0, n0, step, cols, rows, h } = T;
  let fx = (x - x0) / step, fy = (n - n0) / step;
  fx = Math.max(0, Math.min(cols - 1.001, fx));
  fy = Math.max(0, Math.min(rows - 1.001, fy));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  const a = h[j * cols + i], b = h[j * cols + i + 1], c = h[(j + 1) * cols + i], d = h[(j + 1) * cols + i + 1];
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}
/** Lowest ground under a ring (sampled at its vertices and centre). */
export function minUnder(ring) {
  let m = Infinity, cx = 0, cy = 0;
  for (const [x, n] of ring) { m = Math.min(m, H(x, n)); cx += x; cy += n; }
  return Math.min(m, H(cx / ring.length, cy / ring.length));
}
