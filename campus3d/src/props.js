import * as THREE from 'three';
import { MeshBuilder, rng, hashStr, pointInRing, obb } from './meshbuilder.js';
import { getMaterial, canvasTexture } from './materials.js';
import { roadWidth } from './ground.js';
import { H } from './terrain.js';
import { buildFurniture } from './furniture.js';
import { aisleStalls, segDist } from './parking.js';

/**
 * Street furniture and vehicles, all instanced: parked cars on kerbside lanes, scooter rows, street lamps,
 * traffic signals at OSM signal nodes, bus shelters at OSM bus stops, plus campus-specific structures
 * (the tile-roofed walkway behind the 博愛 perimeter wall, the 天母 baseball stadium stands and floodlights).
 * Vehicles and lamps are illustrative placements; signal, bus-stop and stadium positions come from OSM.
 */

const UP = new THREE.Vector3(0, 1, 0);
const STALL_DEPTH = 5.0;
const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link']);

/* ------------------------------------------------------------------ */
/* models                                                               */
/* ------------------------------------------------------------------ */
function extrudeProfile(points, depth, bevel = 0.06) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0.02, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 2 });
  g.translate(0, 0, -depth / 2);
  return g;
}

export function carModel() {
  // side profile (x = length, y = height), sedan-ish proportions for a 4.6 m car
  const body = extrudeProfile([[-2.3, 0.28], [2.3, 0.28], [2.32, 0.62], [2.05, 0.78], [0.95, 0.86], [0.35, 1.36], [-1.15, 1.38], [-1.95, 0.92], [-2.3, 0.84]], 1.62, 0.07);
  const glass = extrudeProfile([[0.86, 0.88], [0.33, 1.33], [-1.13, 1.35], [-1.86, 0.91]], 1.8, 0.01);
  const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10).rotateX(Math.PI / 2);
  const mb = new MeshBuilder();
  mb.addGeometry('body', body, new THREE.Matrix4());
  mb.addGeometry('glass', glass, new THREE.Matrix4());
  for (const [x, z] of [[1.45, 0.78], [1.45, -0.78], [-1.45, 0.78], [-1.45, -0.78]]) mb.addGeometry('tyre', wheel, new THREE.Matrix4().makeTranslation(x, 0.32, z));
  mb.box('light', 2.33, 0.62, 0.62, 0.05, 0.12, 0.3); mb.box('light', 2.33, 0.62, -0.62, 0.05, 0.12, 0.3);
  mb.box('tail', -2.32, 0.7, 0.6, 0.05, 0.12, 0.34); mb.box('tail', -2.32, 0.7, -0.6, 0.05, 0.12, 0.34);
  mb.box('trim', 2.35, 0.3, 0, 0.12, 0.22, 1.5); mb.box('trim', -2.35, 0.3, 0, 0.12, 0.22, 1.5);
  return mb;
}

export function scooterModel() {
  const mb = new MeshBuilder();
  const body = extrudeProfile([[-0.75, 0.32], [0.45, 0.32], [0.62, 0.95], [0.5, 1.0], [0.3, 0.45], [-0.2, 0.45], [-0.3, 0.72], [-0.85, 0.72], [-0.95, 0.5]], 0.36, 0.05);
  mb.addGeometry('body', body, new THREE.Matrix4());
  const seat = extrudeProfile([[-0.85, 0.72], [-0.25, 0.72], [-0.2, 0.82], [-0.82, 0.84]], 0.3, 0.03);
  mb.addGeometry('seat', seat, new THREE.Matrix4());
  const wheel = new THREE.CylinderGeometry(0.24, 0.24, 0.11, 8).rotateX(Math.PI / 2);
  mb.addGeometry('tyre', wheel, new THREE.Matrix4().makeTranslation(0.62, 0.24, 0));
  mb.addGeometry('tyre', wheel, new THREE.Matrix4().makeTranslation(-0.66, 0.24, 0));
  mb.box('trim', 0.56, 0.95, 0, 0.05, 0.32, 0.05);
  mb.box('trim', 0.56, 1.25, 0, 0.06, 0.04, 0.68);
  mb.box('light', 0.63, 0.9, 0, 0.04, 0.1, 0.18);
  return mb;
}

function lampModel() {
  const mb = new MeshBuilder();
  mb.addGeometry('pole', new THREE.CylinderGeometry(0.07, 0.11, 8.5, 8), new THREE.Matrix4().makeTranslation(0, 4.25, 0));
  const arm = new THREE.CylinderGeometry(0.045, 0.05, 1.8, 6).rotateZ(Math.PI / 2 - 0.12);
  mb.addGeometry('pole', arm, new THREE.Matrix4().makeTranslation(0.85, 8.45, 0));
  mb.box('pole', 1.75, 8.42, 0, 0.62, 0.14, 0.28);
  mb.box('lamp', 1.75, 8.37, 0, 0.56, 0.05, 0.24);
  mb.addGeometry('pole', new THREE.CylinderGeometry(0.16, 0.18, 0.5, 8), new THREE.Matrix4().makeTranslation(0, 0.25, 0));
  return mb;
}

function signalModel() {
  const mb = new MeshBuilder();
  mb.addGeometry('pole', new THREE.CylinderGeometry(0.1, 0.13, 6.2, 8), new THREE.Matrix4().makeTranslation(0, 3.1, 0));
  const arm = new THREE.CylinderGeometry(0.07, 0.08, 6.0, 6).rotateZ(Math.PI / 2);
  mb.addGeometry('pole', arm, new THREE.Matrix4().makeTranslation(3.0, 5.9, 0));
  mb.box('housing', 4.6, 5.45, 0, 1.2, 0.42, 0.28);
  for (const [i, k] of [[0, 'red'], [1, 'amber'], [2, 'green']]) mb.box(k, 4.2 + i * 0.4, 5.53, 0.14, 0.26, 0.26, 0.04);
  // pedestrian head on the pole
  mb.box('housing', 0, 2.6, 0.2, 0.32, 0.62, 0.22);
  mb.box('red', 0, 2.95, 0.31, 0.22, 0.2, 0.03);
  mb.box('green', 0, 2.68, 0.31, 0.22, 0.2, 0.03);
  return mb;
}

function shelterModel() {
  const mb = new MeshBuilder();
  for (const x of [-2.2, 2.2]) for (const z of [-0.6, 0.6]) mb.box('pole', x, 0, z, 0.1, 2.6, 0.1);
  mb.box('roofs', 0, 2.6, 0, 5.0, 0.12, 1.7);
  mb.box('glassp', 0, 0.25, -0.62, 4.3, 1.9, 0.03);
  mb.box('pole', 0, 0.42, -0.25, 3.8, 0.05, 0.45);
  mb.box('sign', 2.55, 0, 0.75, 0.08, 3.0, 0.08);
  mb.box('signp', 2.55, 2.4, 0.75, 0.5, 0.6, 0.05);
  return mb;
}

/* ------------------------------------------------------------------ */
/* placement helpers                                                    */
/* ------------------------------------------------------------------ */
function along(pts, spacing, fn) {
  let carry = spacing / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-3) continue;
    const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    let d = carry;
    while (d < L) { fn([a[0] + dir[0] * d, a[1] + dir[1] * d], dir); d += spacing; }
    carry = d - L;
  }
}

function instanceAll(group, mb, placements, mats, colorFor = null, name = '') {
  if (!placements.length) return;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  for (const [key, p] of mb.parts) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
    const im = new THREE.InstancedMesh(geo, mats[key] || mats.default, placements.length);
    placements.forEach((pl, i) => {
      q.setFromAxisAngle(UP, pl.yaw);
      m.compose(new THREE.Vector3(pl.p[0], (pl.y || 0) + H(pl.p[0], pl.p[1]), -pl.p[1]), q, s);
      im.setMatrixAt(i, m);
      if (colorFor && key === 'body') im.setColorAt(i, colorFor(pl));
    });
    im.castShadow = true; im.receiveShadow = true; im.name = `${name}-${key}`;
    group.add(im);
  }
}

/** Opt-in exclusion zones { circles:[{c,r}], paths:[{pts,halfWidth}] } -> predicate p => true when p must stay empty. */
export function keepFreeTest(kf) {
  if (!kf) return () => false;
  const circles = kf.circles || [], paths = kf.paths || [];
  return (p) => circles.some((q) => Math.hypot(q.c[0] - p[0], q.c[1] - p[1]) < q.r)
    || paths.some((q) => q.pts.some((b, i) => i > 0 && segDist(p, q.pts[i - 1], b) < q.halfWidth));
}

/* ------------------------------------------------------------------ */
/* options (all off by default): keepFree, stallsFollowAisles, skipGateNear — see world.js */
export function buildProps(data, { mainSpot = [0, 0], title = '臺北市立大學', keepFree = null, stallsFollowAisles = false, skipGateNear = null } = {}) {
  const group = new THREE.Group();
  group.name = 'props';
  const r = rng(hashStr(data.campus) + 7);
  const roads = data.roads.filter((x) => MAJOR.has(x.cls) || x.cls === 'residential' || x.cls === 'unclassified');
  const blocked = data.buildings.map((b) => b.outer);
  const crossings = data.points.filter((p) => p.kind === 'crossing' || p.kind === 'traffic_signals' || p.kind === 'bus_stop');
  const nearPoint = (p, d) => crossings.some((c) => Math.hypot(c.p[0] - p[0], c.p[1] - p[1]) < d);
  const ends = new Map();
  for (const rd of data.roads) for (const p of [rd.pts[0], rd.pts[rd.pts.length - 1]]) { const k = `${Math.round(p[0])}_${Math.round(p[1])}`; ends.set(k, (ends.get(k) || 0) + 1); }
  const junctionPts = [...ends.entries()].filter(([, n]) => n >= 2).map(([k]) => k.split('_').map(Number));
  const nearJunction = (p, d) => junctionPts.some((j) => Math.hypot(j[0] - p[0], j[1] - p[1]) < d);
  const campusDist = (p) => Math.min(...data.campusRings.map((ring) => ring.reduce((m, q) => Math.min(m, Math.hypot(q[0] - p[0], q[1] - p[1])), Infinity)));

  const surveyed = new Set((data.furniture || []).map((f) => f.k));
  // parked cars along the kerbside lane of major roads near the campus
  const cars = [], lamps = [], scooters = [];
  for (const rd of roads) {
    const w = roadWidth(rd);
    const major = MAJOR.has(rd.cls);
    along(rd.pts, 6.2, (p, dir) => {
      if (campusDist(p) > 170 || nearJunction(p, w / 2 + 9) || nearPoint(p, 9)) return;
      const n = [-dir[1], dir[0]];
      for (const side of rd.oneway === 'yes' ? [-1] : [1, -1]) {
        if (!major || r() > 0.55) continue;
        const off = side * (w / 2 - 1.15);
        const c = [p[0] + n[0] * off, p[1] + n[1] * off];
        cars.push({ p: c, yaw: Math.atan2(dir[1], dir[0]) + (side > 0 ? Math.PI : 0), hue: r() });
      }
    });
    if (major && !surveyed.has('lamp')) along(rd.pts, 26, (p, dir) => {
      if (nearJunction(p, w / 2 + 4)) return;
      const n = [-dir[1], dir[0]];
      for (const side of [1, -1]) {
        const off = side * (w / 2 + 0.9);
        const c = [p[0] + n[0] * off, p[1] + n[1] * off];
        if (blocked.some((ring) => pointInRing(c, ring))) continue;
        lamps.push({ p: c, yaw: Math.atan2(dir[1], dir[0]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) });
      }
    });
  }
  // scooter rows: motorcycle parking areas (OSM) and the kerb in front of the campus walls
  for (const a of data.areas) {
    if (a.kind !== 'motorcycle_parking') continue;
    const ring = a.outer[0];
    let best = null;
    for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!best || L > best.L) best = { p, q, L }; }
    const dir = [(best.q[0] - best.p[0]) / best.L, (best.q[1] - best.p[1]) / best.L];
    const n = [-dir[1], dir[0]];
    for (let row = 0; row < 3; row++) for (let d = 0.6; d < best.L - 0.4; d += 0.85) {
      const c = [best.p[0] + dir[0] * d + n[0] * (1.1 + row * 2.2), best.p[1] + dir[1] * d + n[1] * (1.1 + row * 2.2)];
      if (!pointInRing(c, ring) || r() < 0.25) continue;
      scooters.push({ p: c, yaw: Math.atan2(n[1], n[0]) + (r() - 0.5) * 0.15, hue: r() });
    }
  }
  // surface car parks (OSM amenity=parking): stall rows along the lot's long axis, ~70 % occupied
  const stallMb = new MeshBuilder({ drape: true });
  for (const a of data.areas) {
    if (a.kind !== 'parking') continue;
    const ring = a.outer[0];
    const B = obb(ring);
    if (B.hw < 6 || B.hh < 4) continue;
    if (stallsFollowAisles) {
      const aisles = data.roads.filter((rd) => rd.service === 'parking_aisle' && rd.pts.some((p) => pointInRing(p, ring)));
      if (aisles.length) {
        const bands = data.roads.filter((rd) => rd.cls === 'service' && rd.service !== 'parking_aisle' && rd.pts.some((p) => pointInRing(p, ring))).map((rd) => ({ pts: rd.pts, width: roadWidth(rd) }));
        const holes = data.buildings.map((b) => b.outer);
        for (const st of aisleStalls(ring, aisles.map((rd) => rd.pts), { bands, holes })) {
          const e = [(st.corners[0][0] + st.corners[1][0]) / 2, (st.corners[0][1] + st.corners[1][1]) / 2];
          stallMb.box('paint|#f2f2ee', e[0], 0.1, -e[1], STALL_DEPTH, 0.008, 0.1, st.yaw);
          if (r() < 0.7) cars.push({ p: st.c, yaw: st.yaw + (r() - 0.5) * 0.06, hue: r() });
        }
        continue;
      }
    }
    const yaw = Math.atan2(B.uy, B.ux);
    // module: 5 m stall + 5.5 m aisle + 5 m stall, repeated across the short axis
    for (let v = -B.hh + 2.6; v < B.hh - 2.4; v += 15.5) {
      for (const [row, dirSign] of [[v, 1], [v + 10.5, -1]]) {
        if (row > B.hh - 2.4) continue;
        for (let u = -B.hw + 1.4; u < B.hw - 1.2; u += 2.5) {
          const c = [B.cx + B.ux * u - B.uy * row, B.cy + B.uy * u + B.ux * row];
          if (!pointInRing(c, ring) || data.buildings.some((b) => pointInRing(c, b.outer))) continue;
          // stall divider line
          const l0 = [c[0] - B.ux * 1.25 - B.uy * 2.5, c[1] - B.uy * 1.25 + B.ux * 2.5], l1 = [c[0] - B.ux * 1.25 + B.uy * 2.5, c[1] - B.uy * 1.25 - B.ux * 2.5];
          stallMb.box('paint|#f2f2ee', (l0[0] + l1[0]) / 2, 0.1, -(l0[1] + l1[1]) / 2, 0.1, 0.008, 5, yaw);
          if (r() < 0.7) cars.push({ p: c, yaw: yaw + Math.PI / 2 * dirSign + (r() - 0.5) * 0.06, hue: r() });
        }
      }
    }
  }
  group.add(stallMb.build((k) => getMaterial(k), { name: 'stalls', castShadow: false }));

  const signals = [];
  for (const s of surveyed.has('signal') ? [] : data.points.filter((p) => p.kind === 'traffic_signals')) {
    // pole on the nearest kerb corner, arm reaching over the carriageway
    let best = null;
    for (const rd of roads) for (let i = 0; i < rd.pts.length - 1; i++) {
      const a = rd.pts[i], b = rd.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-3) continue;
      const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const t = Math.max(0, Math.min(L, (s.p[0] - a[0]) * dir[0] + (s.p[1] - a[1]) * dir[1]));
      const d = Math.hypot(s.p[0] - a[0] - dir[0] * t, s.p[1] - a[1] - dir[1] * t);
      if (!best || d < best.d) best = { d, dir, w: roadWidth(rd) };
    }
    if (!best || best.d > 25) continue;
    const n = [-best.dir[1], best.dir[0]];
    for (const side of [1, -1]) {
      const c = [s.p[0] + n[0] * side * (best.w / 2 + 1.2) - best.dir[0] * side * (best.w / 2 + 2), s.p[1] + n[1] * side * (best.w / 2 + 1.2) - best.dir[1] * side * (best.w / 2 + 2)];
      if (blocked.some((ring) => pointInRing(c, ring))) continue;
      signals.push({ p: c, yaw: Math.atan2(-n[1] * side, -n[0] * side) });
    }
  }
  const shelters = [];
  for (const s of surveyed.has('shelter') ? [] : data.points.filter((p) => p.kind === 'bus_stop')) {
    let best = null;
    for (const rd of roads) for (let i = 0; i < rd.pts.length - 1; i++) {
      const a = rd.pts[i], b = rd.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-3) continue;
      const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const t = Math.max(0, Math.min(L, (s.p[0] - a[0]) * dir[0] + (s.p[1] - a[1]) * dir[1]));
      const q = [a[0] + dir[0] * t, a[1] + dir[1] * t];
      const d = Math.hypot(s.p[0] - q[0], s.p[1] - q[1]);
      if (!best || d < best.d) best = { d, q, dir, w: roadWidth(rd), sgn: Math.sign((s.p[0] - q[0]) * -dir[1] + (s.p[1] - q[1]) * dir[0]) || 1 };
    }
    if (!best || best.d > 30) continue;
    const n = [-best.dir[1], best.dir[0]];
    const c = [best.q[0] + n[0] * best.sgn * (best.w / 2 + 1.8), best.q[1] + n[1] * best.sgn * (best.w / 2 + 1.8)];
    if (blocked.some((ring) => pointInRing(c, ring))) continue;
    shelters.push({ p: c, yaw: Math.atan2(best.dir[1], best.dir[0]) + (best.sgn > 0 ? Math.PI : 0) });
  }

  if (keepFree) {
    const kept = keepFreeTest(keepFree);
    for (const list of [cars, lamps, scooters, signals, shelters]) {
      const k = list.filter((o) => !kept(o.p));
      list.length = 0; list.push(...k);
    }
  }

  const paint = (c, rough = 0.4, metal = 0.3) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
  const carPalette = ['#f2f2ef', '#f2f2ef', '#c9ccce', '#c9ccce', '#1e2124', '#1e2124', '#6d7378', '#2b3a55', '#8a1f24', '#d9d4c7'].map((c) => new THREE.Color(c));
  instanceAll(group, carModel(), cars, {
    body: paint('#ffffff', 0.32, 0.55), glass: getMaterial('glass_dark'), tyre: paint('#1d1d1d', 0.9, 0), light: paint('#f4f1e6', 0.2, 0.1),
    tail: paint('#9b1c1c', 0.3, 0.1), trim: paint('#2a2c2e', 0.6, 0.2), default: paint('#888'),
  }, (pl) => carPalette[Math.floor(pl.hue * carPalette.length)], 'car');
  const scootPalette = ['#f1f1ee', '#1f2326', '#9fa7ad', '#7b1e26', '#2f4f7a', '#c9b48a', '#3d5c3a'].map((c) => new THREE.Color(c));
  instanceAll(group, scooterModel(), scooters, {
    body: paint('#ffffff', 0.35, 0.3), seat: paint('#1b1b1b', 0.7, 0), tyre: paint('#1d1d1d', 0.9, 0), trim: paint('#3b3e40', 0.4, 0.6), light: paint('#f4f1e6', 0.2, 0.1), default: paint('#888'),
  }, (pl) => scootPalette[Math.floor(pl.hue * scootPalette.length)], 'scooter');
  instanceAll(group, lampModel(), lamps, { pole: paint('#8b9195', 0.45, 0.6), lamp: new THREE.MeshStandardMaterial({ color: '#fff7e0', emissive: '#6b6450', roughness: 0.3 }), default: paint('#888') }, null, 'lamp');
  instanceAll(group, signalModel(), signals, {
    pole: paint('#d6a62c', 0.5, 0.4), housing: paint('#25292c', 0.6, 0.3),
    red: new THREE.MeshStandardMaterial({ color: '#5a1410', emissive: '#d0281c', emissiveIntensity: 0.6 }),
    amber: new THREE.MeshStandardMaterial({ color: '#4d3a10', roughness: 0.4 }),
    green: new THREE.MeshStandardMaterial({ color: '#103a24', roughness: 0.4 }), default: paint('#888'),
  }, null, 'signal');
  instanceAll(group, shelterModel(), shelters, {
    pole: paint('#59636a', 0.4, 0.6), roofs: paint('#e4e7e8', 0.5, 0.2), glassp: new THREE.MeshStandardMaterial({ color: '#cfe3ea', transparent: true, opacity: 0.35, roughness: 0.05 }),
    sign: paint('#59636a', 0.4, 0.6), signp: paint('#1c64a8', 0.4, 0.1), default: paint('#888'),
  }, null, 'shelter');

  group.add(campusFurniture(data, mainSpot, title, { keepFree, skipGateNear }));
  group.add(buildFurniture(data, scooterModel, {
    body: paint('#ffffff', 0.35, 0.3), seat: paint('#1b1b1b', 0.7, 0), tyre: paint('#1d1d1d', 0.9, 0), trim: paint('#3b3e40', 0.4, 0.6), light: paint('#f4f1e6', 0.2, 0.1), default: paint('#888'),
  }, carModel, {
    body: paint('#ffffff', 0.32, 0.55), glass: getMaterial('glass_dark'), tyre: paint('#1d1d1d', 0.9, 0), light: paint('#f4f1e6', 0.2, 0.1),
    tail: paint('#9b1c1c', 0.3, 0.1), trim: paint('#2a2c2e', 0.6, 0.2), default: paint('#888'),
  }));
  if (data.campus === 'boai') group.add(boaiWalkway(data));
  if (data.campus === 'tianmu') group.add(tianmuStadium(data));
  group.userData.counts = { cars: cars.length, scooters: scooters.length, lamps: lamps.length, signals: signals.length, shelters: shelters.length };
  return group;
}

/* ------------------------------------------------------------------ */
/* 博愛: covered walkway with a clay-tile roof just inside the 愛國西路 wall */
function boaiWalkway(data) {
  const mb = new MeshBuilder({ drape: true });
  const ring = data.campusRings[0];
  // the south edge: the ring edge whose outward normal points most to the south
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 20) continue;
    const ny = -(b[0] - a[0]) / L;
    if (!best || ny < best.ny) best = { a, b, L, ny };
  }
  if (!best) return new THREE.Group();
  const dir = [(best.b[0] - best.a[0]) / best.L, (best.b[1] - best.a[1]) / best.L];
  const inward = [-dir[1], dir[0]];
  const yaw = Math.atan2(dir[1], dir[0]);
  const start = best.L * 0.42, end = best.L * 0.86, depth = 3.2, off = 3.6;
  for (let d = start; d <= end; d += 3.0) {
    for (const k of [0, 1]) {
      const o = off + k * depth;
      const p = [best.a[0] + dir[0] * d + inward[0] * o, best.a[1] + dir[1] * d + inward[1] * o];
      mb.box('paint|#f3f2ee', p[0], 0, -p[1], 0.24, 2.7, 0.24, yaw);
    }
  }
  const mid = (start + end) / 2, len = end - start + 0.6;
  const c = [best.a[0] + dir[0] * mid + inward[0] * (off + depth / 2), best.a[1] + dir[1] * mid + inward[1] * (off + depth / 2)];
  mb.box('paint|#efeee9', c[0], 2.7, -c[1], len, 0.22, depth + 0.4, yaw);
  // pitched clay-tile roof as two slopes
  const half = (depth + 1.4) / 2, rise = 0.75;
  for (const s of [1, -1]) {
    const e0 = [c[0] + inward[0] * s * half, c[1] + inward[1] * s * half];
    const pa = [c[0] - dir[0] * len / 2, c[1] - dir[1] * len / 2], pb = [c[0] + dir[0] * len / 2, c[1] + dir[1] * len / 2];
    const ea = [e0[0] - dir[0] * len / 2, e0[1] - dir[1] * len / 2], eb = [e0[0] + dir[0] * len / 2, e0[1] + dir[1] * len / 2];
    const q = [[pa[0], 2.92 + rise, -pa[1]], [pb[0], 2.92 + rise, -pb[1]], [eb[0], 2.85, -eb[1]], [ea[0], 2.85, -ea[1]]];
    const nrm = new THREE.Vector3(inward[0] * s, 1.6, -inward[1] * s).normalize();
    mb.quadN('clay_roof|#e9b48f', q, [nrm.x, nrm.y, nrm.z], [[0, 0], [len, 0], [len, half], [0, half]]);
    mb.quadN('paint|#d8d6cf', q, [-nrm.x, -nrm.y, -nrm.z], [[0, 0], [len, 0], [len, half], [0, half]]);
  }
  return mb.build((k) => getMaterial(k), { name: 'walkway' });
}

/* 天母棒球場: the OSM baseball pitch gives the field fan; home plate is its right-angled apex.
   Built from that geometry: stepped seating bowl along both foul lines and behind home plate, a roof canopy,
   the outfield wall, scoreboard and floodlight towers (positions are typical for the layout, not surveyed). */
export function baseballFrame(field) {
  // home plate = the outline vertex farthest from the field centroid (apex of the fan, often a rounded corner);
  // foul lines = directions to the outline 40 m along the boundary on either side of it
  const ring = field.outer[0], n = ring.length;
  const c = ring.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]);
  let hi = 0;
  ring.forEach((p, i) => { if (Math.hypot(p[0] - c[0], p[1] - c[1]) > Math.hypot(ring[hi][0] - c[0], ring[hi][1] - c[1])) hi = i; });
  const H = ring[hi];
  const along = (step) => {
    let acc = 0, i = hi;
    for (let k = 0; k < n; k++) {
      const j = (i + step + n) % n;
      acc += Math.hypot(ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]);
      i = j;
      if (acc >= 40) break;
    }
    const d = [ring[i][0] - H[0], ring[i][1] - H[1]], L = Math.hypot(...d);
    return [d[0] / L, d[1] / L];
  };
  const u1 = along(1), u2 = along(-1);
  const reach = (u) => {
    let L = 0;
    for (const q of ring) {
      const dx = q[0] - H[0], dy = q[1] - H[1], t = dx * u[0] + dy * u[1], off = Math.abs(-dx * u[1] + dy * u[0]);
      if (off < 6 && t > L) L = t;
    }
    return L;
  };
  const bb = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(...bb);
  let R = 0;
  for (const q of ring) R = Math.max(R, Math.hypot(q[0] - H[0], q[1] - H[1]));
  // nudge home plate a few metres into the field from the rounded backstop corner
  const Hin = [H[0] + (bb[0] / bl) * 4, H[1] + (bb[1] / bl) * 4];
  return { p: Hin, u1, u2, b: [bb[0] / bl, bb[1] / bl], l1: reach(u1) - 4, l2: reach(u2) - 4, R: R - 4 };
}

function tianmuStadium(data) {
  const mb = new MeshBuilder({ drape: true });
  const field = data.areas.find((a) => a.kind === 'pitch' && a.sport === 'baseball');
  if (!field) return new THREE.Group();
  const F = baseballFrame(field);
  if (!F) return new THREE.Group();
  const { p: H, u1, u2, b } = F;
  // seating path: far end of foul line 1 -> arc behind home -> far end of foul line 2 (outward side)
  const away = (u) => { const o = [-u[1], u[0]]; return (o[0] * b[0] + o[1] * b[1]) > 0 ? [-o[0], -o[1]] : o; };
  const n1 = away(u1), n2 = away(u2);
  const path = [];
  const L1 = Math.min(F.l1, 105), L2 = Math.min(F.l2, 105);
  for (let d = L1; d >= 8; d -= 6) path.push({ p: [H[0] + u1[0] * d, H[1] + u1[1] * d], n: n1 });
  const a0 = Math.atan2(n1[1], n1[0]);
  const a1 = Math.atan2(n2[1], n2[0]);
  const mid = Math.atan2(-b[1], -b[0]);
  const norm = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  let da = norm(a1 - a0);
  if (Math.abs(norm(a0 + da / 2 - mid)) > Math.PI / 2) da = da > 0 ? da - Math.PI * 2 : da + Math.PI * 2;
  for (let k = 1; k < 12; k++) {
    const a = a0 + (da * k) / 12;
    const n = [Math.cos(a), Math.sin(a)];
    path.push({ p: [H[0] - b[0] * 6 + n[0] * 6, H[1] - b[1] * 6 + n[1] * 6], n });
  }
  for (let d = 8; d <= L2; d += 6) path.push({ p: [H[0] + u2[0] * d, H[1] + u2[1] * d], n: n2 });

  const rows = 24, rowD = 0.82, rowH = 0.4, base = 9;
  const P3 = (pt, o, y, n) => [pt[0] + n[0] * o, y, -(pt[1] + n[1] * o)];
  for (let k = 0; k < rows; k++) {
    const o0 = base + k * rowD, o1 = o0 + rowD, y = 1.2 + k * rowH;
    const seat = k % 8 < 4 ? 'paint|#2f6f9f' : 'paint|#2d8a63';
    for (let i = 0; i < path.length - 1; i++) {
      const A = path[i], B = path[i + 1];
      const nf = [-(A.n[0] + B.n[0]) / 2, 0, (A.n[1] + B.n[1]) / 2];
      mb.quadN('concrete_tile|#c9c8c3', [P3(A.p, o0, y, A.n), P3(B.p, o0, y, B.n), P3(B.p, o1, y, B.n), P3(A.p, o1, y, A.n)], [0, 1, 0], [[0, 0], [6, 0], [6, rowD], [0, rowD]]);
      mb.quadN('concrete_tile|#b9b8b2', [P3(A.p, o0, y - rowH, A.n), P3(B.p, o0, y - rowH, B.n), P3(B.p, o0, y, B.n), P3(A.p, o0, y, A.n)], nf, [[0, 0], [6, 0], [6, rowH], [0, rowH]]);
      mb.quadN(seat, [P3(A.p, o0 + 0.15, y + 0.42, A.n), P3(B.p, o0 + 0.15, y + 0.42, B.n), P3(B.p, o0 + 0.5, y + 0.42, B.n), P3(A.p, o0 + 0.5, y + 0.42, A.n)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      mb.quadN(seat, [P3(A.p, o0 + 0.5, y, A.n), P3(B.p, o0 + 0.5, y, B.n), P3(B.p, o0 + 0.5, y + 0.85, B.n), P3(A.p, o0 + 0.5, y + 0.85, A.n)], nf, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }
  const oBack = base + rows * rowD, yTop = 1.2 + rows * rowH;
  for (let i = 0; i < path.length - 1; i++) {
    const A = path[i], B = path[i + 1];
    const nb = [(A.n[0] + B.n[0]) / 2, 0, -(A.n[1] + B.n[1]) / 2];
    mb.quadN('paint|#e6e8e8', [P3(A.p, oBack, 0, A.n), P3(B.p, oBack, 0, B.n), P3(B.p, oBack, yTop + 1.2, B.n), P3(A.p, oBack, yTop + 1.2, A.n)], nb, [[0, 0], [6, 0], [6, yTop], [0, yTop]]);
    mb.quadN('paint|#2f5f4a', [P3(A.p, base, 0, A.n), P3(B.p, base, 0, B.n), P3(B.p, base, 1.25, B.n), P3(A.p, base, 1.25, A.n)], [-nb[0], 0, -nb[2]], [[0, 0], [6, 0], [6, 1.2], [0, 1.2]]);
    if (i > 3 && i < path.length - 5) {
      const yr = yTop + 6.5;
      mb.quadN('paint|#f2f3f3', [P3(A.p, oBack - 14, yr - 1.2, A.n), P3(B.p, oBack - 14, yr - 1.2, B.n), P3(B.p, oBack + 0.5, yr, B.n), P3(A.p, oBack + 0.5, yr, A.n)], [0, 1, 0], [[0, 0], [6, 0], [6, 14], [0, 14]]);
      mb.quadN('paint|#d7dadb', [P3(A.p, oBack - 14, yr - 1.25, A.n), P3(B.p, oBack - 14, yr - 1.25, B.n), P3(B.p, oBack + 0.5, yr - 0.05, B.n), P3(A.p, oBack + 0.5, yr - 0.05, A.n)], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      if (i % 2 === 0) { const c = P3(A.p, oBack - 0.3, 0, A.n); mb.box('frame|#c9ced1', c[0], yTop, c[2], 0.5, 6.6, 0.5); }
    }
  }
  // outfield wall along the field boundary away from home plate
  const ring = field.outer[0];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    const ma = Math.hypot(a[0] - H[0], a[1] - H[1]), mc = Math.hypot(c[0] - H[0], c[1] - H[1]);
    if (Math.min(ma, mc) < F.R * 0.75) continue;
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    mb.box('paint|#2c5a46', (a[0] + c[0]) / 2, 0, -(a[1] + c[1]) / 2, L + 0.2, 3.2, 0.4, Math.atan2(c[1] - a[1], c[0] - a[0]));
  }
  // scoreboard behind centre field
  const sb = [H[0] + b[0] * (F.R + 14), H[1] + b[1] * (F.R + 14)];
  const yawSb = Math.atan2(b[1], b[0]) + Math.PI / 2;
  mb.box('frame|#8d969b', sb[0] - Math.cos(yawSb) * 9, 0, -(sb[1] - Math.sin(yawSb) * 9), 1.2, 10, 1.2, yawSb);
  mb.box('frame|#8d969b', sb[0] + Math.cos(yawSb) * 9, 0, -(sb[1] + Math.sin(yawSb) * 9), 1.2, 10, 1.2, yawSb);
  mb.box('paint|#23292d', sb[0], 10, -sb[1], 30, 11, 1.4, yawSb);
  mb.box('glass_dark', sb[0] - b[0] * 0.75, 11, -(sb[1] - b[1] * 0.75), 27, 8.6, 0.05, yawSb);
  // floodlight towers
  const towers = [[u1, n1, 62, 24], [u1, n1, 112, 26], [u2, n2, 62, 24], [u2, n2, 112, 26]];
  const ctr = [H[0] + b[0] * F.R * 0.5, H[1] + b[1] * F.R * 0.5];
  for (const [dir, nrm, d, side] of towers) {
    const tp = [H[0] + dir[0] * d + nrm[0] * side, H[1] + dir[1] * d + nrm[1] * side];
    mb.addGeometry('frame|#b9bec2', new THREE.CylinderGeometry(0.45, 0.9, 42, 10), new THREE.Matrix4().makeTranslation(tp[0], 21, -tp[1]));
    const yaw = Math.atan2(ctr[1] - tp[1], ctr[0] - tp[0]) + Math.PI / 2;
    mb.box('paint|#3a4247', tp[0], 41, -tp[1], 8, 4.5, 0.7, yaw);
    mb.box('lampface', tp[0] + Math.cos(yaw - Math.PI / 2) * 0.4, 41.3, -(tp[1] + Math.sin(yaw - Math.PI / 2) * 0.4), 7.4, 3.8, 0.05, yaw);
  }
  return mb.build((k) => (k === 'lampface' ? new THREE.MeshStandardMaterial({ color: '#f4f2e8', emissive: '#9a978a', roughness: 0.3 }) : getMaterial(k)), { name: 'stadium' });
}

/* ------------------------------------------------------------------ */
/* campus gates (where driveways cross the campus boundary), path lamps, flagpoles */
function segX(p1, p2, p3, p4) {
  const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
  const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { p: [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])], edge: [p3, p4] } : null;
}

let signMat = null, flagMat = null;
function campusSign(title) {
  if (signMat) return signMat;
  const map = canvasTexture(1024, 256, (g, w, h) => {
    g.fillStyle = '#d9d4ca'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.06)'; for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 2, h);
    g.fillStyle = '#8a1c22'; g.font = 'bold ' + Math.round(h * 0.5) + 'px "Noto Serif TC","PMingLiU","Songti TC",serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(title, w / 2, h * 0.52);
  });
  signMat = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
  return signMat;
}

function rocFlag() {
  if (flagMat) return flagMat;
  const map = canvasTexture(384, 256, (g, w, h) => {
    g.fillStyle = '#fe0000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#000095'; g.fillRect(0, 0, w / 2, h / 2);
    const cx = w / 4, cy = h / 4, R = (h / 4) * 0.75;
    g.fillStyle = '#ffffff'; g.beginPath();
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2 - Math.PI / 2, r = k % 2 ? R * 0.53 : R; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    g.closePath(); g.fill();
    g.fillStyle = '#000095'; g.beginPath(); g.arc(cx, cy, R * 0.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx, cy, R * 0.43, 0, Math.PI * 2); g.fill();
  });
  flagMat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.8 });
  return flagMat;
}

function campusFurniture(data, mainSpot, title, { keepFree = null, skipGateNear = null } = {}) {
  const skipGate = (g) => !!skipGateNear && skipGateNear.some((q) => Math.hypot(g.c[0] - q[0], g.c[1] - q[1]) < 15);
  const mb = new MeshBuilder({ drape: true });
  const group = new THREE.Group();
  const roadsIn = data.roads.filter((r) => ['service', 'residential', 'unclassified', 'tertiary'].includes(r.cls));
  // gates
  const hits = [];
  for (const ring of data.campusRings) for (const rd of roadsIn) for (let i = 0; i < rd.pts.length - 1; i++) for (let j = 0; j < ring.length; j++) {
    const x = segX(rd.pts[i], rd.pts[i + 1], ring[j], ring[(j + 1) % ring.length]);
    if (x) hits.push({ ...x, w: roadWidth(rd) });
  }
  const gates = [];
  for (const h of hits) {
    const g = gates.find((q) => Math.hypot(q.p[0] - h.p[0], q.p[1] - h.p[1]) < 14);
    if (g) { g.pts.push(h.p); g.w = Math.max(g.w, h.w); } else gates.push({ p: h.p, pts: [h.p], edge: h.edge, w: h.w });
  }
  let main = null;
  for (const g of gates) {
    const c = g.pts.reduce((s, p) => [s[0] + p[0] / g.pts.length, s[1] + p[1] / g.pts.length], [0, 0]);
    const [a, b] = g.edge, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    let span = 0;
    for (const p of g.pts) span = Math.max(span, Math.abs((p[0] - c[0]) * t[0] + (p[1] - c[1]) * t[1]));
    const half = span + g.w / 2 + 1.2;
    g.c = c; g.t = t; g.half = half;
    const yaw = Math.atan2(t[1], t[0]);
    if (!skipGate(g)) for (const s of [-1, 1]) {
      const p = [c[0] + t[0] * s * half, c[1] + t[1] * s * half];
      mb.box('concrete_tile|#cdc6b8', p[0], 0, -p[1], 1.0, 2.7, 1.0, yaw);
      mb.box('paint|#e8e4dc', p[0], 2.7, -p[1], 1.2, 0.18, 1.2, yaw);
      mb.box('frame|#4d5357', p[0], 2.88, -p[1], 0.35, 0.35, 0.35, yaw);
    }
    // sliding-gate rail and an open gate leaf parked along the wall
    const leaf = [c[0] + t[0] * (half + 3.2), c[1] + t[1] * (half + 3.2)];
    if (!skipGate(g)) mb.box('frame|#6c7276', c[0], 0, -c[1], half * 2, 0.04, 0.12, yaw);
    if (!skipGate(g)) for (let k = -2.6; k <= 2.6; k += 0.22) mb.box('frame|#3f4549', leaf[0] + t[0] * k, 0.1, -(leaf[1] + t[1] * k), 0.05, 1.6, 0.05, yaw);
    if (!skipGate(g)) mb.box('frame|#3f4549', leaf[0], 1.6, -leaf[1], 5.4, 0.08, 0.08, yaw);
    if (!skipGate(g)) mb.box('frame|#3f4549', leaf[0], 0.12, -leaf[1], 5.4, 0.08, 0.08, yaw);
    if (!main || Math.hypot(c[0] - mainSpot[0], c[1] - mainSpot[1]) < Math.hypot(main.c[0] - mainSpot[0], main.c[1] - mainSpot[1])) main = g;
  }
  if (main && !skipGate(main)) {
    // name wall beside the main gate, lettering facing the street
    const { c, t, half } = main;
    const n = [-t[1], t[0]];
    const inward = data.campusRings.some((ring) => pointInRing([c[0] + n[0] * 3, c[1] + n[1] * 3], ring)) ? 1 : -1;
    const wc = [c[0] - t[0] * (half + 4.6) + n[0] * inward * 1.6, c[1] - t[1] * (half + 4.6) + n[1] * inward * 1.6]; // just inside the perimeter wall
    const yaw = Math.atan2(t[1], t[0]);
    mb.box('concrete_tile|#cfc8ba', wc[0], 0, -wc[1], 7.2, 2.3, 0.6, yaw);
    mb.box('paint|#e6e1d7', wc[0], 2.3, -wc[1], 7.4, 0.15, 0.7, yaw);
    const face = [wc[0] - n[0] * inward * 0.32, wc[1] - n[1] * inward * 0.32];
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 1.65), campusSign(title));
    const gy = H(face[0], face[1]);
    sign.position.set(face[0], gy + 1.3, -face[1]);
    sign.lookAt(face[0] - n[0] * inward * 5, gy + 1.3, -(face[1] - n[1] * inward * 5));
    group.add(sign);
  }
  // garden lamps along campus driveways and paths
  const lamps = [];
  const inCampus = (p) => data.campusRings.some((ring) => pointInRing(p, ring));
  const blocked = data.buildings.map((b) => b.outer);
  for (const rd of data.roads) {
    if (!['service', 'footway', 'path', 'pedestrian'].includes(rd.cls)) continue;
    along(rd.pts, 18, (p, dir) => {
      const q = [p[0] - dir[1] * 1.6, p[1] + dir[0] * 1.6];
      if (!inCampus(q) || blocked.some((r) => pointInRing(q, r))) return;
      if (lamps.some((l) => Math.hypot(l.p[0] - q[0], l.p[1] - q[1]) < 10)) return;
      lamps.push({ p: q, yaw: 0 });
    });
  }
  if (keepFree) { const kept = keepFreeTest(keepFree); for (let i = lamps.length - 1; i >= 0; i--) if (kept(lamps[i].p)) lamps.splice(i, 1); }
  const lm = new MeshBuilder();
  lm.addGeometry('pole', new THREE.CylinderGeometry(0.06, 0.08, 4.2, 8), new THREE.Matrix4().makeTranslation(0, 2.1, 0));
  lm.addGeometry('lamp', new THREE.CylinderGeometry(0.22, 0.16, 0.5, 10), new THREE.Matrix4().makeTranslation(0, 4.35, 0));
  lm.addGeometry('pole', new THREE.ConeGeometry(0.32, 0.22, 10), new THREE.Matrix4().makeTranslation(0, 4.7, 0));
  instanceAll(group, lm, lamps, {
    pole: new THREE.MeshStandardMaterial({ color: '#3b4146', roughness: 0.5, metalness: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fbf6e6', emissive: '#5c5748', roughness: 0.3 }),
    default: new THREE.MeshStandardMaterial(),
  }, null, 'gardenlamp');
  // flagpoles in front of the assembly stage, facing the sports field
  const stage = data.buildings.find((b) => b.name === '司令台');
  const track = data.areas.find((a) => a.kind === 'track' && data.campusRings.some((ring) => pointInRing(a.outer[0][0], ring)));
  if (stage && track) {
    const sc = stage.c;
    const tc = track.outer[0].reduce((s, p) => [s[0] + p[0] / track.outer[0].length, s[1] + p[1] / track.outer[0].length], [0, 0]);
    const d = [tc[0] - sc[0], tc[1] - sc[1]], dl = Math.hypot(d[0], d[1]), u = [d[0] / dl, d[1] / dl], side = [-u[1], u[0]];
    for (const k of [-3, 0, 3]) {
      const p = [sc[0] + u[0] * 6 + side[0] * k, sc[1] + u[1] * 6 + side[1] * k];
      const h = k === 0 ? 12 : 10;
      mb.addGeometry('steel', new THREE.CylinderGeometry(0.06, 0.11, h, 10), new THREE.Matrix4().makeTranslation(p[0], h / 2, -p[1]));
      mb.addGeometry('steel', new THREE.SphereGeometry(0.13, 10, 8), new THREE.Matrix4().makeTranslation(p[0], h + 0.1, -p[1]));
      mb.addGeometry('concrete_tile|#b9b4a9', new THREE.CylinderGeometry(0.7, 0.8, 0.35, 16), new THREE.Matrix4().makeTranslation(p[0], 0.17, -p[1]));
      if (k === 0) {
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6, 8, 1), rocFlag());
        const pos = flag.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) + 1.2) * 2.2) * 0.12 * ((pos.getX(i) + 1.2) / 2.4));
        flag.geometry.computeVertexNormals();
        flag.geometry.translate(1.2, 0, 0);
        flag.position.set(p[0], H(p[0], p[1]) + h - 1.0, -p[1]);
        flag.rotation.y = Math.atan2(side[1], side[0]);
        flag.castShadow = true;
        group.add(flag);
      }
    }
  }
  group.add(mb.build((k) => getMaterial(k), { name: 'campus-furniture' }));
  return group;
}
