import * as THREE from 'three';
import { MeshBuilder, rng, hashStr, pointInRing } from './meshbuilder.js';
import { getMaterial, canvasTexture } from './materials.js';
import { H } from './terrain.js';
import { keepFreeTest } from './props.js';

/**
 * Procedural trees: a recursive branch skeleton (tapered bark tubes) dressed with alpha-tested leaf-cluster
 * cards whose normals point out of the crown, so canopies shade like volumes. Each species has a few
 * variants; every placement is an instance (random yaw, scale and tint) of one variant.
 * Positions come from OSM (natural=tree, natural=tree_row) plus scatter inside parks, gardens and woods.
 */

/* ------------------------------------------------------------------ */
/* textures                                                             */
/* ------------------------------------------------------------------ */
let leafMats = null;
function leafMaterials() {
  if (leafMats) return leafMats;
  const cluster = (seed, palette, n, size) => canvasTexture(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    let s = seed;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * w * 0.42;
      const x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d * 0.92;
      const L = size * (0.7 + r() * 0.6);
      g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
      g.fillStyle = palette[Math.floor(r() * palette.length)];
      g.beginPath(); g.ellipse(0, 0, L, L * 0.42, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(30,50,20,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke();
      g.restore();
    }
  }, { mip: true });
  const frond = canvasTexture(512, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#6f7d3a'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    for (let x = 12; x < w - 8; x += 7) {
      const t = x / w, len = h * 0.48 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 6;
      for (const sgn of [-1, 1]) {
        g.strokeStyle = (x / 7) % 3 ? '#4f7a2e' : '#628d38'; g.lineWidth = 3.2;
        g.beginPath(); g.moveTo(x, h / 2); g.quadraticCurveTo(x + 10, h / 2 + sgn * len * 0.5, x + 18, h / 2 + sgn * len); g.stroke();
      }
    }
  }, { mip: true });
  const mk = (map) => new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  leafMats = {
    broad: mk(cluster(7, ['#3f6b2a', '#4e7d31', '#5d8c37', '#6c9a3f', '#466f2c', '#7aa64a'], 420, 7.5)),
    fine: mk(cluster(19, ['#4b7a30', '#5b8a36', '#6a9a40', '#3e6828', '#76a44a'], 520, 5)),
    dark: mk(cluster(31, ['#2f5a24', '#3b6a2a', '#466f2c', '#335f26', '#528036'], 460, 6.5)),
    frond: mk(frond),
  };
  return leafMats;
}

/* ------------------------------------------------------------------ */
/* geometry helpers                                                     */
/* ------------------------------------------------------------------ */
const UP = new THREE.Vector3(0, 1, 0);
function tube(mb, key, a, b, r0, r1, sides = 7) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.02) return;
  const geo = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (2 * Math.PI * r0) / 1.3, uv.getY(i) * len / 1.3);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
  const m = new THREE.Matrix4().compose(a.clone().addScaledVector(dir, 0.5), q, new THREE.Vector3(1, 1, 1));
  mb.addGeometry(key, geo, m);
}

function card(mb, key, p, size, r, centre, stretch = 1) {
  // random orientation, normal bent outwards from the crown centre
  const n = new THREE.Vector3(r() - 0.5, r() - 0.3, r() - 0.5).normalize();
  const t = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
  const bt = new THREE.Vector3().crossVectors(n, t).normalize();
  const hs = size / 2;
  const out = new THREE.Vector3().subVectors(p, centre).normalize().multiplyScalar(0.8).add(n.clone().multiplyScalar(0.2)).normalize();
  const c = (a, b) => p.clone().addScaledVector(t, a * hs * stretch).addScaledVector(bt, b * hs);
  const q = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)].map((v) => [v.x, v.y, v.z]);
  mb.quad(key, q[0], q[1], q[2], q[3], [out.x, out.y, out.z], [0, 0], [1, 0], [1, 1], [0, 1]);
}

function partGeometry(mb, key) {
  const p = mb.parts.get(key);
  if (!p) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
  g.computeBoundingSphere();
  return g;
}

/* ------------------------------------------------------------------ */
/* species                                                              */
/* ------------------------------------------------------------------ */
function broadTree(seed, { height = 11, trunk = 3.2, spread = 5.2, depth = 3, leaf = 'broad', density = 1, pit = false } = {}) {
  const r = rng(seed), mb = new MeshBuilder();
  if (pit) { // square tree pit with a cast-iron grate, flush with the pavement
    mb.polygon('pit', [[-0.75, -0.75], [0.75, -0.75], [0.75, 0.75], [-0.75, 0.75]], [], 0.045);
  }
  const tips = [], mids = [];
  const lean = new THREE.Vector3((r() - 0.5) * 0.15, 1, (r() - 0.5) * 0.15).normalize();
  const base = new THREE.Vector3(0, 0, 0), top = lean.clone().multiplyScalar(trunk);
  const trunkR = 0.12 + height * 0.022;
  tube(mb, 'wood', base.clone().setY(-0.2), top, trunkR * 1.25, trunkR, 9);
  const limbLen = spread * 0.62;
  const grow = (a, dir, len, rad, d) => {
    const b = a.clone().addScaledVector(dir, len);
    tube(mb, 'wood', a, b, rad, rad * 0.68, d > 1 ? 6 : 4);
    if (d <= 1) mids.push(a.clone().lerp(b, 0.6));
    if (d === 0) { tips.push(b); return; }
    const n = d >= 2 ? 3 + Math.floor(r() * 2) : 2 + Math.floor(r() * 2);
    const az0 = r() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const az = az0 + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.6;
      const tilt = (d >= 2 ? 0.6 : 0.45) + (r() - 0.5) * 0.35;
      const side = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
      const nd = dir.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt) * 1.25).normalize();
      nd.y = Math.max(nd.y, 0.18) + 0.08; nd.normalize();
      grow(b, nd, len * (0.62 + r() * 0.16), rad * 0.62, d - 1);
    }
  };
  const limbs = 3 + Math.floor(r() * 2), az0 = r() * Math.PI * 2;
  for (let i = 0; i < limbs; i++) {
    const az = az0 + (i / limbs) * Math.PI * 2 + (r() - 0.5) * 0.5;
    const dir = new THREE.Vector3(Math.cos(az) * 0.75, 0.75 + r() * 0.35, Math.sin(az) * 0.75).normalize();
    grow(top, dir, limbLen * (0.8 + r() * 0.3), trunkR * 0.75, depth - 1);
  }
  const centre = new THREE.Vector3(0, trunk + (height - trunk) * 0.5, 0);
  const cs = 1.15 + height * 0.06, minY = trunk + 0.7;
  for (const t of tips) for (let k = 0; k < Math.round(6 * density); k++) {
    const p = t.clone().add(new THREE.Vector3((r() - 0.5) * 1.8, (r() - 0.2) * 1.3, (r() - 0.5) * 1.8));
    if (p.y < minY) p.y = minY + r() * 0.5;
    card(mb, leaf, p, cs * (0.8 + r() * 0.5), r, centre);
  }
  for (const m of mids) if (r() < 0.45 * density && m.y > minY) card(mb, leaf, m.clone().add(new THREE.Vector3(0, 0.4, 0)), cs, r, centre);
  return mb;
}

function banyan(seed) {
  const r = rng(seed), mb = new MeshBuilder();
  const top = new THREE.Vector3(0, 2.6, 0);
  tube(mb, 'wood', new THREE.Vector3(0, -0.2, 0), top, 0.95, 0.75, 12);
  // buttress roots
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + r();
    tube(mb, 'wood', new THREE.Vector3(Math.cos(a) * 1.4, -0.1, Math.sin(a) * 1.4), new THREE.Vector3(Math.cos(a) * 0.3, 1.6, Math.sin(a) * 0.3), 0.28, 0.2, 6);
  }
  const tips = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + (r() - 0.5) * 0.4;
    const mid = new THREE.Vector3(Math.cos(a) * 3.2, 4.2 + r() * 1.2, Math.sin(a) * 3.2);
    const end = new THREE.Vector3(Math.cos(a) * (6.2 + r() * 1.5), 5.4 + r() * 2, Math.sin(a) * (6.2 + r() * 1.5));
    tube(mb, 'wood', top, mid, 0.42, 0.3, 8);
    tube(mb, 'wood', mid, end, 0.3, 0.12, 7);
    tips.push(mid, end, mid.clone().lerp(end, 0.5));
    for (let k = 0; k < 3; k++) { // aerial roots
      const p = mid.clone().lerp(end, r());
      tube(mb, 'wood', p, new THREE.Vector3(p.x + (r() - 0.5) * 0.3, 0, p.z + (r() - 0.5) * 0.3), 0.05 + r() * 0.04, 0.03, 4);
    }
  }
  const centre = new THREE.Vector3(0, 6, 0);
  for (const t of tips) for (let k = 0; k < 10; k++) {
    const p = t.clone().add(new THREE.Vector3((r() - 0.5) * 3.2, (r() - 0.1) * 2.6, (r() - 0.5) * 3.2));
    if (p.y < 3.6) p.y = 3.6 + r();
    card(mb, 'dark', p, 1.9 + r() * 0.7, r, centre);
  }
  for (let k = 0; k < 40; k++) {
    const a = r() * Math.PI * 2, d = r() * 4.5;
    card(mb, 'dark', new THREE.Vector3(Math.cos(a) * d, 7.6 + r() * 1.8, Math.sin(a) * d), 1.8, r, centre);
  }
  return mb;
}

function palm(seed) {
  const r = rng(seed), mb = new MeshBuilder();
  const H = 11 + r() * 3;
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const y0 = (H - 1.6) * (i / segs), y1 = (H - 1.6) * ((i + 1) / segs);
    const bulge = (y) => 0.3 + 0.05 * Math.sin((y / H) * Math.PI) - 0.04 * (y / H);
    tube(mb, 'palm', new THREE.Vector3(0, y0 - (i ? 0 : 0.2), 0), new THREE.Vector3(0, y1, 0), bulge(y0), bulge(y1), 10);
  }
  tube(mb, 'shaft', new THREE.Vector3(0, H - 1.6, 0), new THREE.Vector3(0, H + 0.2, 0), 0.27, 0.24, 10);
  const crown = new THREE.Vector3(0, H + 0.2, 0);
  const fronds = 13;
  for (let i = 0; i < fronds; i++) {
    const az = (i / fronds) * Math.PI * 2 + r() * 0.3;
    const up = 0.9 - (i % 3) * 0.45 + r() * 0.2;
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az));
    const L = 4.2 + r() * 0.8, N = 6;
    let prev = null;
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const p = crown.clone().addScaledVector(dir, L * t).add(new THREE.Vector3(0, L * (up * t - 0.75 * t * t), 0));
      const w = 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)) + 0.1;
      const a = p.clone().addScaledVector(side, w), b = p.clone().addScaledVector(side, -w);
      if (prev) {
        const n = new THREE.Vector3().subVectors(p, crown).normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize();
        mb.quad('frond', [prev[0].x, prev[0].y, prev[0].z], [a.x, a.y, a.z], [b.x, b.y, b.z], [prev[1].x, prev[1].y, prev[1].z],
          [n.x, n.y, n.z], [(k - 1) / N, 1], [k / N, 1], [k / N, 0], [(k - 1) / N, 0]);
      }
      prev = [a, b];
    }
  }
  return mb;
}

function topiary(seed) {
  const r = rng(seed), mb = new MeshBuilder();
  const th = 1.4 + r() * 0.5, cw = 2.6 + r() * 0.6, ch = 1.7 + r() * 0.4;
  tube(mb, 'wood', new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0, th + 0.3, 0), 0.14, 0.12, 7);
  mb.box('hedgecore', 0, th, 0, cw - 0.3, ch - 0.25, cw - 0.3);
  const centre = new THREE.Vector3(0, th + ch / 2, 0);
  const step = 0.75;
  for (let y = th + 0.2; y < th + ch; y += step) for (let a = -cw / 2; a <= cw / 2; a += step) {
    for (const [x, z] of [[a, cw / 2], [a, -cw / 2], [cw / 2, a], [-cw / 2, a]]) card(mb, 'fine', new THREE.Vector3(x, y, z), 1.0, r, centre);
  }
  for (let x = -cw / 2; x <= cw / 2; x += step) for (let z = -cw / 2; z <= cw / 2; z += step) card(mb, 'fine', new THREE.Vector3(x, th + ch, z), 1.0, r, centre);
  return mb;
}

/* ------------------------------------------------------------------ */
/* placement                                                            */
/* ------------------------------------------------------------------ */
function distToRings([x, y], rings) {
  let best = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}

export function buildVegetation(data, { quality = 'high', clearPoints = [], keepFree = null } = {}) {
  const kept = keepFreeTest(keepFree); // opt-in exclusion zones for generated / OSM trees (surveyed tree pits stay)
  const group = new THREE.Group();
  group.name = 'vegetation';
  const r = rng(hashStr(data.campus) + 99);
  const blocked = [
    ...data.buildings.map((b) => b.outer),
    ...data.areas.filter((a) => ['pitch', 'track', 'stadium', 'parking', 'water', 'swimming_pool', 'playground'].includes(a.kind)).map((a) => a.outer[0]),
  ];
  const free = (p, pad = 0) => !blocked.some((ring) => pointInRing(p, ring)) && (pad === 0 || distToRings(p, blocked) > pad);
  const roadsCar = data.roads.filter((rd) => !['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'elevator'].includes(rd.cls));
  const onRoad = (p) => roadsCar.some((rd) => {
    for (let i = 0; i < rd.pts.length - 1; i++) {
      const a = rd.pts[i], b = rd.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
      if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) < (rd.lanes || 2) * 1.4 + 0.5) return true;
    }
    return false;
  });
  const campus = data.campusRings;
  const inCampus = (p) => campus.some((ring) => pointInRing(p, ring));
  const placements = [];
  const clear = (p) => clearPoints.every((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) > 3);
  const add = (sp, p, s = 1) => {
    if (!free(p) || onRoad(p) || !clear(p) || kept(p)) return;
    // trees well outside the campus use lighter variants (fewer branches and leaf cards)
    const far = (sp === 'broad' || sp === 'street') && !inCampus(p) && distToRings(p, campus) > 90;
    placements.push({ sp: far ? sp + '_lite' : sp, p, s: s * (0.85 + r() * 0.3), yaw: r() * Math.PI * 2 });
  };

  // surveyed street trees: one tree per tree pit (臺北市人行道固定設施物_樹穴)
  const pits = (data.furniture || []).filter((f) => f.k === 'treepit').map((f) => (f.ring ? f.ring.reduce((s, p) => [s[0] + p[0] / f.ring.length, s[1] + p[1] / f.ring.length], [0, 0]) : f.p));
  for (const p of pits) if (clear(p) && !data.buildings.some((b) => pointInRing(p, b.outer))) {
    const far = !inCampus(p) && distToRings(p, campus) > 90;
    placements.push({ sp: far ? 'street_lite' : 'street', p, s: 0.85 + r() * 0.3, yaw: r() * Math.PI * 2 });
  }
  const nearPit = (p) => pits.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 6);

  // OSM tree rows (medians and campus rows; sidewalk rows already come from the pit survey)
  for (const row of data.treeRows) {
    const pts = row.pts;
    let L = 0;
    for (let i = 0; i < pts.length - 1; i++) L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const mid = pts[Math.floor(pts.length / 2)];
    const d = distToRings(mid, campus);
    const dx = pts[pts.length - 1][0] - pts[0][0], dy = pts[pts.length - 1][1] - pts[0][1];
    const northSouth = Math.abs(dy) > Math.abs(dx);
    let sp = 'broad', spacing = 7.5;
    if (data.campus === 'boai' && inCampus(mid) && L < 36 && mid[1] < 2 && mid[1] > -48 && mid[0] > -50 && mid[0] < 20) { sp = 'palm'; spacing = 6; }
    else if (data.campus === 'boai' && d < 7 && northSouth) { sp = 'topiary'; spacing = 3.4; }
    else if (inCampus(mid)) { sp = 'broad'; spacing = 7; }
    else { sp = 'street'; spacing = 7.5; }
    const n = Math.max(1, Math.round(L / spacing));
    let acc = 0, seg = 0, segStart = 0;
    for (let k = 0; k <= n; k++) {
      const target = (k / n) * L;
      while (seg < pts.length - 2 && target > segStart + Math.hypot(pts[seg + 1][0] - pts[seg][0], pts[seg + 1][1] - pts[seg][1])) {
        segStart += Math.hypot(pts[seg + 1][0] - pts[seg][0], pts[seg + 1][1] - pts[seg][1]); seg++;
      }
      const a = pts[seg], b = pts[seg + 1] || a, sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const t = Math.min(1, (target - segStart) / sl);
      const q = [a[0] + (b[0] - a[0]) * t + (r() - 0.5) * 0.6, a[1] + (b[1] - a[1]) * t + (r() - 0.5) * 0.6];
      if (sp === 'street' && nearPit(q)) continue;
      add(sp, q);
      acc++;
    }
  }
  // 博愛: the street views show a continuous belt of large trees just inside the west (重慶南路) and
  // south (愛國西路) walls that OSM does not map; plant it 4 m inside the campus edge.
  if (data.campus === 'boai') {
    for (const ring of campus) for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 10) continue;
      const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
      if (!(nx < -0.7 || ny < -0.7)) continue;
      for (let d = 4; d < L - 4; d += 7.5) {
        const p = [a[0] + (b[0] - a[0]) * (d / L) - nx * 4, a[1] + (b[1] - a[1]) * (d / L) - ny * 4];
        if (distToRings(p, blocked) > 2.5 && placements.every((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) > 4)) add('street', p, 1.05);
      }
    }
  }
  // OSM single trees
  for (const t of data.trees) add(inCampus(t.p) ? 'banyan' : 'broad', t.p, inCampus(t.p) ? 1 : 1.05);

  // scatter in green areas
  for (const a of data.areas) {
    if (!['park', 'garden', 'wood', 'grass', 'village_green'].includes(a.kind)) continue;
    const ring = a.outer[0];
    const area = Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
    const spacing = a.kind === 'wood' ? 6 : a.kind === 'garden' ? 9 : 12;
    const n = Math.min(260, Math.floor(area / (spacing * spacing)));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of ring) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    const placed = [];
    for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
      const p = [minX + r() * (maxX - minX), minY + r() * (maxY - minY)];
      if (!pointInRing(p, ring) || (a.holes || []).some((h) => pointInRing(p, h))) continue;
      if (placed.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < spacing * 0.75)) continue;
      if (distToRings(p, [ring]) < 1.5) continue;
      placed.push(p); k++;
      const roll = r();
      add(roll < 0.12 ? 'banyan' : roll < 0.3 ? 'small' : 'broad', p);
    }
  }

  // build variants and instance them
  const lm = leafMaterials();
  const woodMat = getMaterial('bark|#d9cbb8');
  const palmMat = getMaterial('palm_bark|#d8d5cc*1.25');
  const shaftMat = new THREE.MeshStandardMaterial({ color: '#7f9156', roughness: 0.7 });
  const coreMat = new THREE.MeshStandardMaterial({ color: '#2f4f22', roughness: 0.9 });
  const pitMat = new THREE.MeshStandardMaterial({ map: canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#3b3a36'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#25241f'; g.lineWidth = 4;
    for (let k = 1; k < 8; k++) { g.beginPath(); g.arc(w / 2, h / 2, k * 9, 0, Math.PI * 2); g.stroke(); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(a) * 64, h / 2 + Math.sin(a) * 64); g.stroke(); }
    g.fillStyle = '#4a3a2a'; g.beginPath(); g.arc(w / 2, h / 2, 14, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#6d6a62'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  }, { repeat: [1 / 1.5, 1 / 1.5] }), roughness: 0.8, metalness: 0.4 });
  pitMat.map.offset.set(0.5, 0.5); // pit polygon UVs run -0.75..0.75 m
  const matFor = { pit: pitMat, wood: woodMat, palm: palmMat, shaft: shaftMat, hedgecore: coreMat, broad: lm.broad, fine: lm.fine, dark: lm.dark, frond: lm.frond };
  const density = quality === 'high' ? 1 : 0.6;
  const VARIANTS = {
    broad: [0, 1, 2, 3].map((i) => broadTree(1000 + i, { height: 10 + i, trunk: 2.8 + (i % 2) * 0.8, spread: 4.8 + i * 0.5, density })),
    street: [0, 1, 2].map((i) => broadTree(1500 + i, { height: 13 + i, trunk: 4.6 + (i % 2) * 0.6, spread: 4.6 + i * 0.4, density, pit: !pits.length })),
    broad_lite: [0, 1].map((i) => broadTree(1100 + i, { height: 10.5 + i, trunk: 3.0, spread: 5.0, depth: 2, density: density * 1.6 })),
    street_lite: [0, 1].map((i) => broadTree(1600 + i, { height: 13 + i, trunk: 4.8, spread: 4.8, depth: 2, density: density * 1.6, pit: !pits.length })),
    small: [0, 1].map((i) => broadTree(2000 + i, { height: 6.5 + i, trunk: 1.9, spread: 3.2, depth: 3, leaf: 'fine', density })),
    banyan: [0, 1].map((i) => banyan(3000 + i)),
    palm: [0, 1, 2].map((i) => palm(4000 + i)),
    topiary: [0, 1].map((i) => topiary(5000 + i)),
  };
  const tint = new THREE.Color();
  for (const [sp, variants] of Object.entries(VARIANTS)) {
    const mine = placements.filter((p) => p.sp === sp);
    variants.forEach((mb, vi) => {
      const list = mine.filter((_, i) => i % variants.length === vi);
      if (!list.length) return;
      for (const key of mb.parts.keys()) {
        const geo = partGeometry(mb, key);
        const im = new THREE.InstancedMesh(geo, matFor[key], list.length);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        list.forEach((pl, i) => {
          q.setFromAxisAngle(UP, pl.yaw);
          s.setScalar(pl.s);
          m.compose(new THREE.Vector3(pl.p[0], H(pl.p[0], pl.p[1]), -pl.p[1]), q, s);
          im.setMatrixAt(i, m);
          if (['broad', 'fine', 'dark', 'frond'].includes(key)) {
            tint.setHSL(0.24 + (r() - 0.5) * 0.05, 0.25 + r() * 0.2, 0.62 + r() * 0.22);
            im.setColorAt(i, tint);
          }
        });
        im.castShadow = true;
        im.receiveShadow = true;
        im.name = `tree-${sp}-${vi}-${key}`;
        group.add(im);
      }
    });
  }
  group.userData.count = placements.length;
  return group;
}
