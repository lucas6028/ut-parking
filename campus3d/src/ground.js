import * as THREE from 'three';
import { MeshBuilder, obb, pointInRing, rng, hashStr, ringArea } from './meshbuilder.js';
import { getMaterial, canvasTexture, latticeMaterial, chainLinkMaterial, registerMaterial } from './materials.js';
import { baseballFrame } from './props.js';
import { H } from './terrain.js';

/* Height stack (metres) so coplanar layers never fight */
// draped layers are interpolated over different triangles, so they need clear vertical separation
const Y = { base: 0, campus: 0.05, park: 0.12, parking: 0.09, road: 0.08, junction: 0.085, mark: 0.13, track: 0.16, pitch: 0.22, lines: 0.24, path: 0.14 };
const CAR_ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'primary_link', 'secondary_link', 'tertiary_link']);
const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'primary_link', 'secondary_link']);

export function roadWidth(r) {
  if (r.width) return r.width;
  if (r.cls === 'service') return r.service === 'parking_aisle' ? 5.5 : r.service === 'driveway' ? 3.5 : 4.5;
  if (!CAR_ROADS.has(r.cls)) return 2.2;
  const lanes = r.lanes || ({ primary: 4, secondary: 4, tertiary: 2, residential: 2, unclassified: 2, living_street: 1 }[r.cls] ?? 2);
  const lw = { primary: 3.4, secondary: 3.3, tertiary: 3.2 }[r.cls] ?? 3.0;
  let w = lanes * lw;
  if (MAJOR.has(r.cls)) w += 2.4; // kerbside scooter / parking lane
  return w;
}

/* ------------------------------------------------------------------ */
/* polyline helpers                                                    */
/* ------------------------------------------------------------------ */
function offsetLine(pts, off) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let n1 = null, n2 = null;
    if (i > 0) { const dx = p[0] - a[0], dy = p[1] - a[1], L = Math.hypot(dx, dy) || 1; n1 = [-dy / L, dx / L]; }
    if (i < pts.length - 1) { const dx = b[0] - p[0], dy = b[1] - p[1], L = Math.hypot(dx, dy) || 1; n2 = [-dy / L, dx / L]; }
    let n = n1 && n2 ? [n1[0] + n2[0], n1[1] + n2[1]] : (n1 || n2);
    const nl = Math.hypot(n[0], n[1]) || 1;
    n = [n[0] / nl, n[1] / nl];
    let m = 1;
    if (n1 && n2) { const c = n[0] * n1[0] + n[1] * n1[1]; m = Math.min(2.5, 1 / Math.max(0.2, c)); }
    out.push([p[0] + n[0] * off * m, p[1] + n[1] * off * m]);
  }
  return out;
}

/** Ribbon between two offsets of a polyline, UVs = world metres. */
function densify(pts, step = 5) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / step);
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

function ribbon(mb, key, ptsIn, offA, offB, y) {
  const pts = mb.drape ? densify(ptsIn) : ptsIn;
  const A = offsetLine(pts, offA), B = offsetLine(pts, offB);
  for (let i = 0; i < pts.length - 1; i++) {
    const q = [[A[i][0], y, -A[i][1]], [A[i + 1][0], y, -A[i + 1][1]], [B[i + 1][0], y, -B[i + 1][1]], [B[i][0], y, -B[i][1]]];
    mb.quadN(key, q, [0, 1, 0], q.map((p) => [p[0], -p[2]]));
  }
}

/** Walk a polyline and call fn(segStart, segEnd, dir, normal) for sub-intervals [d0, d1] in metres. */
function walk(pts) {
  const segs = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    segs.push({ a, b, L, d0: acc, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
    acc += L;
  }
  return { segs, total: acc };
}

function pointAt(w, d) {
  for (const s of w.segs) if (d <= s.d0 + s.L + 1e-6) {
    const t = Math.max(0, d - s.d0);
    return { p: [s.a[0] + s.dir[0] * t, s.a[1] + s.dir[1] * t], dir: s.dir };
  }
  const s = w.segs[w.segs.length - 1];
  return { p: s.b, dir: s.dir };
}

/** Thin painted stripe from distance d0 to d1 along the line at lateral offset `off`. */
function stripe(mb, key, w, d0, d1, off, width, y) {
  const step = 3;
  let prev = null;
  for (let d = d0; d <= d1 + 1e-6; d = Math.min(d1, d + step)) {
    const { p, dir } = pointAt(w, d);
    const n = [-dir[1], dir[0]];
    const c = [p[0] + n[0] * off, p[1] + n[1] * off];
    const L = [c[0] + n[0] * width / 2, c[1] + n[1] * width / 2], R = [c[0] - n[0] * width / 2, c[1] - n[1] * width / 2];
    if (prev) {
      const q = [[prev[0][0], y, -prev[0][1]], [L[0], y, -L[1]], [R[0], y, -R[1]], [prev[1][0], y, -prev[1][1]]];
      mb.quadN(key, q, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    prev = [L, R];
    if (d >= d1) break;
  }
}

/* ------------------------------------------------------------------ */
/* court / track markings                                              */
/* ------------------------------------------------------------------ */
function markingPlane(group, B, y, texture, padding = 0, drape = true) {
  const w = 2 * (B.hw + padding), d = 2 * (B.hh + padding);
  const geo = new THREE.PlaneGeometry(w, d, Math.max(1, Math.ceil(w / 5)), Math.max(1, Math.ceil(d / 5)));
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(B.angle);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { // follow the terrain under the court
    const x = pos.getX(i) + B.cx, z = pos.getZ(i) - B.cy;
    pos.setY(i, drape ? H(x, -z) : 0);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(B.cx, y, -B.cy);
  m.receiveShadow = true;
  m.renderOrder = 2;
  group.add(m);
  return m;
}

function courtTexture(sport, B) {
  const ppm = 24, W = Math.min(2048, Math.ceil(2 * B.hw * ppm)), H = Math.min(2048, Math.ceil(2 * B.hh * ppm));
  const sx = W / (2 * B.hw), sy = H / (2 * B.hh);
  return canvasTexture(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(250,250,245,0.95)';
    g.lineWidth = 0.08 * sx;
    const cx = W / 2, cy = H / 2;
    const L = 2 * B.hw, Wd = 2 * B.hh; // metres
    const R = (x, y, w, h) => g.strokeRect(cx + x * sx, cy + y * sy, w * sx, h * sy);
    const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(cx + x0 * sx, cy + y0 * sy); g.lineTo(cx + x1 * sx, cy + y1 * sy); g.stroke(); };
    const circ = (x, y, r, a0 = 0, a1 = Math.PI * 2) => { g.beginPath(); g.ellipse(cx + x * sx, cy + y * sy, r * sx, r * sy, 0, a0, a1); g.stroke(); };
    if (sport === 'tennis') {
      const cl = Math.min(23.77, L - 2), cw = Math.min(10.97, Wd - 1), sw = cw * (8.23 / 10.97);
      R(-cl / 2, -cw / 2, cl, cw); line(-cl / 2, -sw / 2, cl / 2, -sw / 2); line(-cl / 2, sw / 2, cl / 2, sw / 2);
      const sl = cl * (6.4 / 23.77); line(-sl, -sw / 2, -sl, sw / 2); line(sl, -sw / 2, sl, sw / 2); line(-sl, 0, sl, 0);
      g.setLineDash([0.15 * sx, 0.1 * sx]); line(0, -cw / 2 - 0.4, 0, cw / 2 + 0.4); g.setLineDash([]);
    } else if (sport === 'soccer' || sport === 'multi' && L > 40) {
      const fl = L - 2, fw = Wd - 2;
      R(-fl / 2, -fw / 2, fl, fw); line(0, -fw / 2, 0, fw / 2); circ(0, 0, Math.min(9.15, fw * 0.2));
      const pa = Math.min(16.5, fl * 0.16), pw = Math.min(40.3, fw * 0.6), ga = Math.min(5.5, fl * 0.055), gw = Math.min(18.3, fw * 0.28);
      for (const s of [-1, 1]) {
        R(s < 0 ? -fl / 2 : fl / 2 - pa, -pw / 2, pa, pw);
        R(s < 0 ? -fl / 2 : fl / 2 - ga, -gw / 2, ga, gw);
        circ(s * (fl / 2 - pa * 0.67), 0, 0.15);
      }
    } else { // basketball and generic multi courts
      const cl = Math.min(28, L - 1.2), cw = Math.min(15, Wd - 1.2);
      R(-cl / 2, -cw / 2, cl, cw); line(0, -cw / 2, 0, cw / 2); circ(0, 0, 1.8);
      for (const s of [-1, 1]) {
        const bx = s * (cl / 2 - 1.575);
        const kL = Math.min(5.8, cl * 0.21), kW = 4.9 * (cw / 15);
        R(s < 0 ? -cl / 2 : cl / 2 - kL, -kW / 2, kL, kW);
        circ(s * (cl / 2 - kL), 0, 1.8 * (cw / 15));
        const r3 = 6.75 * (cw / 15);
        g.beginPath();
        g.ellipse(cx + bx * sx, cy, r3 * sx, r3 * sy, 0, s < 0 ? -Math.PI / 2 : Math.PI / 2, s < 0 ? Math.PI / 2 : Math.PI * 1.5);
        g.stroke();
      }
    }
  }, { mip: true });
}

function trackLinesTexture(track, B) {
  const ppm = 10, W = Math.min(4096, Math.ceil(2 * B.hw * ppm) + 20), H = Math.min(4096, Math.ceil(2 * B.hh * ppm) + 20);
  const sx = (W - 20) / (2 * B.hw), sy = (H - 20) / (2 * B.hh);
  const toPx = ([x, n]) => {
    const dx = x - B.cx, dn = n - B.cy;
    const u = dx * B.ux + dn * B.uy, v = -dx * B.uy + dn * B.ux;
    return [W / 2 + u * sx, H / 2 - v * sy];
  };
  const inner = track.holes[0];
  const outer = track.outer[0];
  // lane count from the band width (1.22 m lanes)
  let band = Infinity;
  for (const p of outer) for (const q of inner) band = Math.min(band, Math.hypot(p[0] - q[0], p[1] - q[1]));
  const lanes = Math.max(4, Math.min(9, Math.floor((band - 0.3) / 1.22)));
  return canvasTexture(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    const path = (ring) => { g.beginPath(); ring.forEach((p, i) => { const [x, y] = toPx(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
    g.save();
    path(outer); g.clip();
    g.lineJoin = 'round';
    for (let k = lanes; k >= 1; k--) {
      path(inner);
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2 * k * 1.22 * sx + 0.05 * sx * 2; g.stroke();
      path(inner);
      g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2 * k * 1.22 * sx - 0.05 * sx * 2; g.stroke();
      g.globalCompositeOperation = 'source-over';
    }
    path(inner); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 0.1 * sx; g.stroke();
    g.restore();
  });
}

/* ------------------------------------------------------------------ */
/* equipment                                                            */
/* ------------------------------------------------------------------ */
function hoops(mb, B, y) {
  for (const s of [-1, 1]) {
    const bx = s * (Math.min(28, 2 * B.hw - 1.2) / 2 + 0.6);
    const x = B.cx + B.ux * bx, n = B.cy + B.uy * bx;
    const yaw = B.angle;
    mb.box('frame|#1f5f8f', x, y, -n, 0.18, 3.2, 0.18, yaw);
    const fx = B.cx + B.ux * (bx - s * 1.2), fn = B.cy + B.uy * (bx - s * 1.2);
    mb.box('frame|#1f5f8f', (x + fx) / 2, y + 3.05, -(n + fn) / 2, 1.3, 0.12, 0.12, yaw);
    mb.box('paint|#f4f4f2', fx, y + 2.9, -fn, 0.05, 1.05, 1.8, yaw);
    const rx = B.cx + B.ux * (bx - s * 1.45), rn = B.cy + B.uy * (bx - s * 1.45);
    mb.addGeometry('frame|#e2582b', new THREE.TorusGeometry(0.23, 0.012, 6, 20).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(rx, y + 3.05, -rn));
  }
}

function tennisNet(mb, B, y) {
  const half = Math.min(10.97, 2 * B.hh - 1) / 2 + 0.9;
  for (const s of [-1, 1]) {
    const x = B.cx - B.uy * s * half, n = B.cy + B.ux * s * half;
    mb.box('frame|#2d4f3c', x, y, -n, 0.1, 1.07, 0.1, B.angle);
  }
  const p0 = [B.cx + B.uy * half, B.cy - B.ux * half], p1 = [B.cx - B.uy * half, B.cy + B.ux * half];
  const q = [[p0[0], y + 0.05, -p0[1]], [p1[0], y + 0.05, -p1[1]], [p1[0], y + 0.95, -p1[1]], [p0[0], y + 0.95, -p0[1]]];
  mb.quadN('chainlink', q, [B.ux, 0, -B.uy], [[0, 0], [2 * half, 0], [2 * half, 0.9], [0, 0.9]]);
  mb.quadN('paint|#f4f4f2', [q[3], q[2], [q[2][0], y + 1.0, q[2][2]], [q[3][0], y + 1.0, q[3][2]]], [B.ux, 0, -B.uy], [[0, 0], [1, 0], [1, 1], [0, 1]]);
}

function goals(mb, B, y) {
  const fl = 2 * B.hw - 2;
  for (const s of [-1, 1]) {
    const gx = s * (fl / 2), gw = Math.min(7.32, (2 * B.hh) * 0.12) / 2;
    for (const t of [-1, 1]) {
      const x = B.cx + B.ux * gx - B.uy * t * gw, n = B.cy + B.uy * gx + B.ux * t * gw;
      mb.box('paint|#f6f6f4', x, y, -n, 0.12, 2.44, 0.12, B.angle);
    }
    const x = B.cx + B.ux * gx, n = B.cy + B.uy * gx;
    mb.box('paint|#f6f6f4', x, y + 2.38, -n, 0.12, 0.12, gw * 2 + 0.12, B.angle);
  }
}

function fenceAround(mb, ring, y, h) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) continue;
    const q = [[a[0], y, -a[1]], [b[0], y, -b[1]], [b[0], y + h, -b[1]], [a[0], y + h, -a[1]]];
    const n = [(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L];
    mb.quadN('chainlink', q, n, [[0, 0], [L, 0], [L, h], [0, h]]);
    const steps = Math.max(1, Math.round(L / 3));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, x = a[0] + (b[0] - a[0]) * t, nn = a[1] + (b[1] - a[1]) * t;
      mb.box('frame|#5c6b66', x, y, -nn, 0.07, h, 0.07);
    }
    const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
    mb.box('frame|#5c6b66', (a[0] + b[0]) / 2, y + h - 0.05, -(a[1] + b[1]) / 2, L, 0.05, 0.05, yaw);
  }
}

/* ------------------------------------------------------------------ */
/* main entry                                                           */
/* ------------------------------------------------------------------ */
export function buildGround(data, buildingRoofs) {
  const group = new THREE.Group();
  group.name = 'ground';
  const mb = new MeshBuilder({ drape: true });
  const flat = new MeshBuilder(); // rooftop courts: absolute heights
  const [x0, n0, x1, n1] = data.extent;
  const isBoai = data.campus === 'boai';

  // base: city pavement inside the scene box, dull ground beyond it (fades into fog)
  mb.polygon('pavers|#e2e2de', [[x0, n0], [x1, n0], [x1, n1], [x0, n1]], [], Y.base);
  // beyond the scene box: a skirt that keeps the edge heights out to the horizon (no cliffs where the DEM rises)
  const far = 2600, ring = [];
  const per = (a, b, k) => { for (let i = 0; i < k; i++) ring.push([a[0] + ((b[0] - a[0]) * i) / k, a[1] + ((b[1] - a[1]) * i) / k]); };
  per([x0, n0], [x1, n0], 40); per([x1, n0], [x1, n1], 40); per([x1, n1], [x0, n1], 40); per([x0, n1], [x0, n0], 40);
  const cx = (x0 + x1) / 2, cn = (n0 + n1) / 2;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ha = H(a[0], a[1]) - 0.05, hb = H(b[0], b[1]) - 0.05;
    const out = (p) => { const dx = p[0] - cx, dn = p[1] - cn, L = Math.hypot(dx, dn); return [cx + (dx / L) * far, cn + (dn / L) * far]; };
    const A = out(a), B = out(b);
    flat.quadN('paint|#a3a8a0', [[a[0], ha, -a[1]], [b[0], hb, -b[1]], [B[0], hb, -B[1]], [A[0], ha, -A[1]]], [0, 1, 0], [[a[0], a[1]], [b[0], b[1]], [B[0], B[1]], [A[0], A[1]]]);
  }

  // campus grounds: plaza paving
  for (const ring of data.campusRings) mb.polygon('plaza|#f0ece4', ring, [], Y.campus);

  // areas
  const pitches = [], tracks = [];
  for (const a of data.areas) {
    const ring = a.outer[0];
    if (!ring || ring.length < 3) continue;
    const roof = buildingRoofs.find((r) => pointInRing(centroid(ring), r.ring) && r.zone === 'campus');
    if (a.kind === 'pitch' && roof) { pitches.push({ a, y: roof.roofY + 0.06, roof: true }); continue; }
    switch (a.kind) {
      case 'grass': case 'park': case 'garden': case 'village_green': case 'meadow':
        mb.polygon(a.kind === 'garden' ? 'grass|#bdd1a6' : 'grass|#bdd1a6', ring, a.holes, Y.park); break;
      case 'wood': case 'scrub':
        mb.polygon('litter|#b9a98c', ring, a.holes, Y.park); break;
      case 'parking':
        mb.polygon('asphalt|#c9c9c6', ring, a.holes, Y.parking); break;
      case 'motorcycle_parking': case 'bicycle_parking':
        mb.polygon('asphalt|#bdbcb8', ring, a.holes, Y.parking + 0.002); break;
      case 'water': case 'swimming_pool': case 'fountain':
        mb.polygon(a.kind === 'swimming_pool' ? 'water|#3d93b5' : 'water|#4f7473', ring, a.holes, Y.park + 0.004); break;
      case 'playground':
        mb.polygon('rubber|#a8826c', ring, a.holes, Y.park + 0.05); break;
      case 'track':
        if (a.holes.length) tracks.push(a);
        break;
      case 'pitch': pitches.push({ a, y: Y.pitch }); break;
      case 'stadium':
        mb.polygon('plaza|#e4e1da', ring, a.holes, Y.campus + 0.004); break;
      default: break;
    }
  }

  for (const t of tracks) {
    const ring = t.outer[0];
    mb.polygon('track|#ffd8cc*1.1', ring, t.holes, Y.track);
    mb.polygon('grass|#bdd1a6', t.holes[0], [], Y.track - 0.004);
    const B = obb(ring);
    markingPlane(group, B, Y.track + 0.006, trackLinesTexture(t, B), 0);
  }

  const surface = { basketball: 'paint|#3c7f72', tennis: 'paint|#3f6f9d', multi: 'paint|#4a8069', soccer: 'grass|#bdd1a6', roller_skating: 'paint|#8c8f93', baseball: 'grass|#bdd1a6' };
  for (const { a, y, roof } of pitches) {
    const ring = a.outer[0];
    const B = obb(ring);
    const sport = a.sport || 'multi';
    const pm = roof ? flat : mb;
    if (sport === 'baseball') {
      baseballField(mb, a, y);
      continue;
    }
    if (a.surface === 'grass' || a.surface === 'artificial_turf') {
      mb.polygon('grass|#bdd1a6', ring, a.holes, y);
      if (B.hw * 2 > 40) markingPlane(group, B, y + 0.004, courtTexture('soccer', B));
      continue;
    }
    pm.polygon(surface[sport] || 'paint|#6f8f7a', ring, a.holes, y);
    if (B.hw * 2 > 8 && B.hh * 2 > 6) {
      markingPlane(group, B, y + 0.004, courtTexture(sport === 'multi' && B.hw * 2 > 40 ? 'soccer' : sport, B), 0, !roof);
      if (sport === 'basketball' || (sport === 'multi' && B.hw * 2 <= 40)) hoops(pm, B, y);
      if (sport === 'tennis') tennisNet(pm, B, y);
      if (sport === 'soccer') goals(pm, B, y);
    }
    if (roof) fenceAround(flat, ring, y, 3.2);
  }

  // roads
  buildRoads(mb, data, isBoai);

  // barriers
  for (const b of data.barriers) {
    const near = isBoai && b.kind === 'wall' && meanDist(b.pts, data.campusRings) < 4;
    if (near) latticeWall(mb, b.pts);
    else if (b.kind === 'wall' || b.kind === 'retaining_wall') plainWall(mb, b.pts, b.h || 2.0);
    else if (b.kind === 'fence') fenceLine(mb, b.pts, b.h || 2.0);
    else if (b.kind === 'hedge') hedgeLine(mb, b.pts);
  }

  const matFn = (k) => {
    if (k === 'chainlink') return chainLinkMaterial();
    if (k === 'lattice') return latticeMaterial();
    return getMaterial(k);
  };
  group.add(mb.build(matFn, { castShadow: true, receiveShadow: true }));
  group.add(flat.build(matFn, { castShadow: true, receiveShadow: true }));
  // ground layers should not cast shadows onto themselves
  group.traverse((o) => { if (o.isMesh && /^(pavers|plaza|grass|asphalt|track|litter|water|paint\|#8f948a|rubber)/.test(o.name)) o.castShadow = false; });
  return group;
}

/* baseball diamond from the field fan (home plate = right-angled apex) */
function baseballField(mb, a, y) {
  const ring = a.outer[0];
  mb.polygon('grass|#bdd1a6', ring, a.holes, y);
  const F = baseballFrame(a);
  if (!F) return;
  const { p: H, u1, u2, b } = F;
  const at = (s1, s2) => [H[0] + u1[0] * s1 + u2[0] * s2, H[1] + u1[1] * s1 + u2[1] * s2];
  const mound = [H[0] + b[0] * 18.44, H[1] + b[1] * 18.44];
  const dirt = [H];
  const a1 = Math.atan2(u1[1], u1[0]), a2 = Math.atan2(u2[1], u2[0]);
  const da = Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1));
  for (let k = 0; k <= 24; k++) {
    const ang = a1 + (da * k) / 24;
    dirt.push([mound[0] + Math.cos(ang) * 29, mound[1] + Math.sin(ang) * 29]);
  }
  mb.polygon('paint|#b98a5e', ccw(dirt), [], y + 0.05);
  mb.polygon('grass|#bdd1a6', ccw([at(3.6, 3.6), at(24.2, 3.6), at(24.2, 24.2), at(3.6, 24.2)]), [], y + 0.09);
  const circle = (c, r) => ccw(Array.from({ length: 20 }, (_, k) => [c[0] + Math.cos((k / 20) * Math.PI * 2) * r, c[1] + Math.sin((k / 20) * Math.PI * 2) * r]));
  mb.polygon('paint|#b98a5e', circle(mound, 2.75), [], y + 0.13);
  mb.polygon('paint|#b98a5e', circle(H, 4), [], y + 0.13);
  for (const base of [at(27.43, 0), at(27.43, 27.43), at(0, 27.43)]) mb.polygon('paint|#f4f4f0', circle(base, 0.3), [], y + 0.16);
  for (const [u, L] of [[u1, F.l1], [u2, F.l2]]) {
    const n = [-u[1], u[0]];
    const q = [[H[0] - n[0] * 0.05, H[1] - n[1] * 0.05], [H[0] + u[0] * L - n[0] * 0.05, H[1] + u[1] * L - n[1] * 0.05], [H[0] + u[0] * L + n[0] * 0.05, H[1] + u[1] * L + n[1] * 0.05], [H[0] + n[0] * 0.05, H[1] + n[1] * 0.05]];
    mb.polygon('paint|#f4f4f0', ccw(q), [], y + 0.16);
  }
}

function ccw(r) { return ringArea(r) < 0 ? r.slice().reverse() : r; }

function centroid(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }

function meanDist(pts, rings) {
  let s = 0;
  for (const p of pts) {
    let best = Infinity;
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
    s += best;
  }
  return s / pts.length;
}

/* ------------------------------------------------------------------ */
/* roads: asphalt ribbons, junction fills, kerbs, markings, crossings  */
/* ------------------------------------------------------------------ */
function buildRoads(mb, data, isBoai) {
  const roads = data.roads.filter((r) => CAR_ROADS.has(r.cls) && !r.bridge);
  const paths = data.roads.filter((r) => ['footway', 'path', 'pedestrian', 'cycleway', 'steps'].includes(r.cls));
  // node valence: where ways share an end/inner vertex
  const key = (p) => `${Math.round(p[0] * 2)}_${Math.round(p[1] * 2)}`;
  const nodeUse = new Map();
  for (const r of roads) {
    const w = roadWidth(r);
    r.pts.forEach((p, i) => {
      const k = key(p);
      const e = nodeUse.get(k) || { p, n: 0, w: 0 };
      e.n += (i === 0 || i === r.pts.length - 1) ? 1 : 2;
      e.w = Math.max(e.w, w);
      nodeUse.set(k, e);
    });
  }
  const junctions = [...nodeUse.values()].filter((e) => e.n >= 3);
  const nearJunction = (p, extra) => junctions.some((j) => Math.hypot(p[0] - j.p[0], p[1] - j.p[1]) < j.w / 2 + extra);

  for (const p of paths) {
    if (p.cls === 'steps') continue;
    ribbon(mb, 'pavers|#e6e4df', p.pts, 1.1, -1.1, Y.path);
  }
  for (const r of roads) {
    const w = roadWidth(r);
    ribbon(mb, 'asphalt|#9c9c99', r.pts, w / 2, -w / 2, Y.road);
  }
  for (const j of junctions) {
    const ring = [];
    for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; ring.push([j.p[0] + Math.cos(a) * j.w * 0.5, j.p[1] + Math.sin(a) * j.w * 0.5]); }
    mb.polygon('asphalt|#9c9c99', ring, [], Y.junction);
  }

  // kerbs and markings
  for (const r of roads) {
    const w = roadWidth(r);
    const W = walk(r.pts);
    if (W.total < 2) continue;
    const major = MAJOR.has(r.cls);
    const kerbKey = isBoai && major ? 'paint|#b9443a' : 'concrete_tile|#d6d4ce';
    // split the line into runs that stay clear of junctions
    const runs = [];
    let cur = null;
    for (let d = 0; d <= W.total; d += 1) {
      const { p } = pointAt(W, d);
      const ok = !nearJunction(p, 1.5);
      if (ok && !cur) cur = [d, d];
      if (ok && cur) cur[1] = d;
      if (!ok && cur) { runs.push(cur); cur = null; }
    }
    if (cur) runs.push(cur);
    for (const [d0, d1] of runs) {
      if (d1 - d0 < 1.5) continue;
      if (r.cls !== 'service') {
        for (const s of [1, -1]) {
          kerb(mb, kerbKey, W, d0, d1, s * (w / 2 + 0.1));
        }
      }
      if (r.cls === 'service') continue;
      const lanes = r.lanes || 2;
      const twoWay = r.oneway !== 'yes' && r.oneway !== '-1';
      const lanesW = w - (major ? 2.4 : 0);
      if (twoWay && lanes >= 2) {
        stripe(mb, 'paint|#e8b923', W, d0, d1, 0.11, 0.1, Y.mark);
        stripe(mb, 'paint|#e8b923', W, d0, d1, -0.11, 0.1, Y.mark);
      }
      // lane dividers (dashed white)
      const perDir = twoWay ? Math.max(1, Math.floor(lanes / 2)) : lanes;
      const lw = lanesW / lanes;
      const dashes = (off) => { for (let d = d0 + 1; d < d1 - 1; d += 10) stripe(mb, 'paint|#f2f2ee', W, d, Math.min(d + 4, d1 - 1), off, 0.12, Y.mark); };
      if (twoWay) {
        for (let k = 1; k < perDir; k++) { dashes(k * lw); dashes(-k * lw); }
      } else {
        for (let k = 1; k < lanes; k++) dashes(-lanesW / 2 + k * lw + (major ? 1.2 : 0));
      }
      if (major) { // solid edge line marking the kerbside lane
        stripe(mb, 'paint|#f2f2ee', W, d0, d1, w / 2 - 2.0, 0.12, Y.mark);
        stripe(mb, 'paint|#f2f2ee', W, d0, d1, -(w / 2 - 2.0), 0.12, Y.mark);
      }
    }
  }

  // zebra crossings at OSM crossing nodes
  for (const c of data.points) {
    if (c.kind !== 'crossing' && c.kind !== 'traffic_signals') continue;
    if (c.kind === 'traffic_signals') continue;
    let best = null;
    for (const r of roads) {
      if (r.cls === 'service') continue;
      const W = walk(r.pts);
      for (const s of W.segs) {
        const t = Math.max(0, Math.min(s.L, (c.p[0] - s.a[0]) * s.dir[0] + (c.p[1] - s.a[1]) * s.dir[1]));
        const q = [s.a[0] + s.dir[0] * t, s.a[1] + s.dir[1] * t];
        const d = Math.hypot(c.p[0] - q[0], c.p[1] - q[1]);
        if (d < 1.5 && (!best || d < best.d)) best = { d, q, dir: s.dir, w: roadWidth(r) };
      }
    }
    if (!best) continue;
    const { q, dir, w } = best;
    const n = [-dir[1], dir[0]];
    for (let o = -w / 2 + 0.5; o <= w / 2 - 0.4; o += 0.9) {
      const cx = q[0] + n[0] * o, cy = q[1] + n[1] * o;
      const pts = [[-1.5, -0.22], [1.5, -0.22], [1.5, 0.22], [-1.5, 0.22]].map(([a, b]) => [cx + dir[0] * a + n[0] * b, cy + dir[1] * a + n[1] * b]);
      const q3 = pts.map((p) => [p[0], Y.mark + 0.002, -p[1]]);
      mb.quadN('paint|#f4f4f0', q3, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }
}

function kerb(mb, key, W, d0, d1, off) {
  const step = 2;
  let prev = null;
  for (let d = d0; d <= d1 + 1e-6; d = Math.min(d1, d + step)) {
    const { p, dir } = pointAt(W, d);
    const n = [-dir[1], dir[0]];
    const c = [p[0] + n[0] * off, p[1] + n[1] * off];
    if (prev) {
      const a = prev, b = c;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > 0.05) {
        const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
        mb.box(key, (a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2, L + 0.02, 0.24, 0.2, yaw);
      }
    }
    prev = c;
    if (d >= d1) break;
  }
}

/* ------------------------------------------------------------------ */
/* barriers                                                             */
/* ------------------------------------------------------------------ */
function eachSegment(pts, fn) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > 0.05) fn(a, b, L, Math.atan2(b[1] - a[1], b[0] - a[0]));
  }
}

/** 博愛 perimeter: low base, white posts every ~2.4 m, open lattice panels. */
function latticeWall(mb, pts) {
  eachSegment(pts, (a, b, L, yaw) => {
    const mx = (a[0] + b[0]) / 2, mn = (a[1] + b[1]) / 2;
    mb.box('paint|#efefea', mx, 0, -mn, L, 0.3, 0.32, yaw);
    mb.box('paint|#f4f4f0', mx, 1.42, -mn, L, 0.12, 0.26, yaw);
    const n = Math.max(1, Math.round(L / 2.4));
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      mb.box('paint|#f6f6f2', x, 0, -y, 0.3, 1.62, 0.3, yaw);
    }
    const q = [[a[0], 0.3, -a[1]], [b[0], 0.3, -b[1]], [b[0], 1.42, -b[1]], [a[0], 1.42, -a[1]]];
    const nrm = [(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L];
    mb.quadN('lattice', q, nrm, [[0, 0], [L / 2.4, 0], [L / 2.4, 1], [0, 1]]);
  });
}

function plainWall(mb, pts, h) {
  eachSegment(pts, (a, b, L, yaw) => {
    mb.box('plaster|#d9d6ce', (a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2, L + 0.2, h, 0.22, yaw);
    mb.box('paint|#c9c6be', (a[0] + b[0]) / 2, h, -(a[1] + b[1]) / 2, L + 0.24, 0.08, 0.3, yaw);
  });
}

function fenceLine(mb, pts, h) {
  eachSegment(pts, (a, b, L, yaw) => {
    const q = [[a[0], 0.1, -a[1]], [b[0], 0.1, -b[1]], [b[0], h, -b[1]], [a[0], h, -a[1]]];
    mb.quadN('chainlink', q, [(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L], [[0, 0], [L, 0], [L, h], [0, h]]);
    const n = Math.max(1, Math.round(L / 3));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      mb.box('frame|#5f6b67', a[0] + (b[0] - a[0]) * t, 0, -(a[1] + (b[1] - a[1]) * t), 0.06, h, 0.06, yaw);
    }
  });
}

function hedgeLine(mb, pts) {
  eachSegment(pts, (a, b, L, yaw) => {
    mb.box('grass|#7fa865', (a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2, L + 0.3, 1.1, 0.9, yaw);
  });
}
