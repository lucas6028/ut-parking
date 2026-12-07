/**
 * Stall layout for surface car parks whose aisles are mapped in OSM (highway=service + service=parking_aisle).
 * Pure geometry in local metres [x east, n north]; no three.js, so the visitor page and node tests can import it.
 *
 * Stalls are perpendicular to each straight aisle segment, on both sides, 2.5 m wide and 5 m deep, starting 4 m
 * from the segment start and repeating every 2.5 m. The real stall lines are not in OSM, so this layout is
 * illustrative; it only guarantees that stalls sit beside the mapped aisles instead of on top of them.
 */
export const STALL_W = 2.5;
export const STALL_D = 5.0;
export const AISLE_W = 5.5;
export const END_GAP = 4.0;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

export function pointInRing([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Distance from point p to segment a-b. */
export function segDist(p, a, b) {
  const ab = sub(b, a), L2 = dot(ab, ab);
  const t = L2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t);
}

/** Corners of a stall centred on c whose depth runs along heading yaw (radians, atan2 in the x-n plane). */
export function stallCorners(c, yaw, w = STALL_W, d = STALL_D) {
  const u = [Math.cos(yaw), Math.sin(yaw)], v = [-u[1], u[0]];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + u[0] * i * d / 2 + v[0] * j * w / 2, c[1] + u[1] * i * d / 2 + v[1] * j * w / 2]);
}

/**
 * Stalls along one straight aisle segment a→b. side +1 = left of the direction of travel, -1 = right.
 * yaw points from the aisle into the stall, i.e. the car's heading when parked nose-in.
 */
export function stallsAlong(a, b, sides = [1, -1]) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 2 * END_GAP) return [];
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const left = [-u[1], u[0]];
  const off = AISLE_W / 2 + STALL_D / 2;
  const out = [];
  for (let k = 0, t = END_GAP; t <= L - END_GAP + 1e-6; k++, t += STALL_W) {
    for (const s of sides) {
      const c = [a[0] + u[0] * t + left[0] * off * s, a[1] + u[1] * t + left[1] * off * s];
      const yaw = Math.atan2(left[1] * s, left[0] * s);
      out.push({ c, yaw, k, side: s, corners: stallCorners(c, yaw) });
    }
  }
  return out;
}

/** Separating-axis test for two convex quads. */
function quadsOverlap(A, B) {
  for (const poly of [A, B]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const axis = [-(q[1] - p[1]), q[0] - p[0]];
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const r of A) { const d = dot(r, axis); a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const r of B) { const d = dot(r, axis); b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
    }
  }
  return true;
}

/**
 * All stalls for one lot.
 *  lotRing   outer ring of the amenity=parking area
 *  aisles    polylines of the parking_aisle ways inside it
 *  bands     [{ pts, width }] other roads (e.g. the entrance driveway) that stalls must stay clear of
 *  holes     rings stalls must not touch (buildings)
 * Stalls must lie fully inside the lot, keep clear of every aisle and band, and not overlap each other
 * (earlier aisles win).
 */
export function aisleStalls(lotRing, aisles, { bands = [], holes = [] } = {}) {
  const segs = [];
  for (const pts of aisles) for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
  const accepted = [];
  for (const [a, b] of segs) {
    for (const st of stallsAlong(a, b)) {
      if (!st.corners.every((p) => pointInRing(p, lotRing))) continue;
      const probe = [...st.corners, st.c];
      // clear of every aisle band (its own aisle included: the stall's inner edge sits exactly on the band edge)
      if (segs.some(([p, q]) => probe.some((r) => segDist(r, p, q) < AISLE_W / 2 - 0.05))) continue;
      if (bands.some((bd) => bd.pts.slice(1).some((q, i) => probe.some((r) => segDist(r, bd.pts[i], q) < bd.width / 2)))) continue;
      if (holes.some((ring) => probe.some((r) => pointInRing(r, ring)))) continue;
      if (accepted.some((o) => Math.hypot(o.c[0] - st.c[0], o.c[1] - st.c[1]) < STALL_D + STALL_W && quadsOverlap(o.corners, st.corners))) continue;
      accepted.push(st);
    }
  }
  return accepted;
}
