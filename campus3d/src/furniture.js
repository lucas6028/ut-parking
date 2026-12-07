import * as THREE from 'three';
import { MeshBuilder, obb, rng, hashStr } from './meshbuilder.js';
import { getMaterial, canvasTexture } from './materials.js';
import { H } from './terrain.js';

/**
 * Street furniture at surveyed positions: 臺北市政府工務局新建工程處「臺北市人行道固定設施物」
 * (lamp posts, signal poles, traffic signs, sign boards, bus-stop signs and shelters, hydrants, utility poles,
 * bollards, post boxes, parking meters, benches, phone booths, bins, scooter parking areas, bicycle racks).
 * Each item is turned to face the nearest carriageway.
 */
const UP = new THREE.Vector3(0, 1, 0);
const CAR = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'primary_link', 'secondary_link', 'living_street']);

function nearestRoad(p, roads) {
  let best = null;
  for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 1e-3) continue;
    const t = Math.max(0, Math.min(L, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
    const q = [a[0] + (dx / L) * t, a[1] + (dy / L) * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.d) best = { d, q, dir: [dx / L, dy / L] };
  }
  return best;
}

function model(fn) { const mb = new MeshBuilder(); fn(mb); return mb; }
const cyl = (r0, r1, h, n = 10) => new THREE.CylinderGeometry(r1, r0, h, n);
const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

const MODELS = {
  // +x points at the road
  lamp: () => model((mb) => {
    mb.addGeometry('pole', cyl(0.11, 0.07, 9, 10), at(0, 4.5, 0));
    mb.addGeometry('pole', new THREE.CylinderGeometry(0.05, 0.05, 2.0, 6).rotateZ(Math.PI / 2 - 0.1), at(0.95, 8.95, 0));
    mb.box('pole', 1.9, 8.95, 0, 0.7, 0.16, 0.3);
    mb.box('lampface', 1.9, 8.9, 0, 0.62, 0.05, 0.26);
    mb.addGeometry('pole', cyl(0.2, 0.18, 0.6, 10), at(0, 0.3, 0));
  }),
  signal: () => model((mb) => {
    mb.addGeometry('yellow', cyl(0.14, 0.11, 6.4, 10), at(0, 3.2, 0));
    mb.addGeometry('yellow', new THREE.CylinderGeometry(0.08, 0.09, 7.0, 8).rotateZ(Math.PI / 2), at(3.5, 6.1, 0));
    mb.box('housing', 5.2, 5.6, 0, 1.25, 0.44, 0.3);
    mb.box('red', 4.8, 5.68, 0.16, 0.28, 0.28, 0.04);
    mb.box('housing', 5.25, 5.68, 0.16, 0.28, 0.28, 0.04);
    mb.box('green', 5.7, 5.68, 0.16, 0.28, 0.28, 0.04);
    mb.box('housing', 0.25, 2.5, 0, 0.34, 0.68, 0.26);
    mb.box('red', 0.25, 2.85, 0.14, 0.24, 0.22, 0.03);
    mb.box('green', 0.25, 2.58, 0.14, 0.24, 0.22, 0.03);
    mb.box('housing', 1.4, 4.4, 0, 0.9, 0.38, 0.12); // count-down panel
  }),
  sign: () => model((mb) => {
    mb.addGeometry('grey', cyl(0.05, 0.04, 2.9, 8), at(0, 1.45, 0));
    mb.addGeometry('signface', new THREE.CylinderGeometry(0.38, 0.38, 0.03, 20).rotateZ(Math.PI / 2), at(0, 2.75, 0));
  }),
  signboard: () => model((mb) => {
    mb.addGeometry('grey', cyl(0.05, 0.05, 2.6, 8), at(0, 1.3, -0.55));
    mb.addGeometry('grey', cyl(0.05, 0.05, 2.6, 8), at(0, 1.3, 0.55));
    mb.box('board', 0, 1.6, 0, 0.04, 0.9, 1.4);
  }),
  busstop: () => model((mb) => {
    mb.addGeometry('grey', cyl(0.06, 0.05, 2.8, 8), at(0, 1.4, 0));
    mb.box('busplate', 0, 2.1, 0, 0.05, 0.7, 0.5);
    mb.box('board', 0, 1.1, 0, 0.04, 0.8, 0.45);
  }),
  hydrant: () => model((mb) => {
    mb.addGeometry('hydrant', cyl(0.16, 0.14, 0.75, 12), at(0, 0.375, 0));
    mb.addGeometry('hydrant', new THREE.SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.75, 0));
    mb.addGeometry('hydrant', new THREE.CylinderGeometry(0.06, 0.06, 0.42, 8).rotateZ(Math.PI / 2), at(0, 0.55, 0));
    mb.addGeometry('grey', cyl(0.22, 0.22, 0.06, 12), at(0, 0.03, 0));
  }),
  utility: () => model((mb) => {
    mb.addGeometry('concrete', cyl(0.18, 0.12, 10, 10), at(0, 5, 0));
    mb.box('concrete', 0, 8.9, 0, 0.12, 0.12, 1.8);
    mb.box('grey', 0.15, 6.5, 0, 0.35, 0.8, 0.35);
  }),
  bollard: () => model((mb) => {
    mb.addGeometry('bollard', cyl(0.08, 0.07, 0.8, 10), at(0, 0.4, 0));
    mb.addGeometry('yellow', cyl(0.082, 0.082, 0.08, 10), at(0, 0.66, 0));
  }),
  postbox: () => model((mb) => {
    mb.box('postgreen', 0, 0, -0.32, 0.5, 1.05, 0.55);
    mb.box('postred', 0, 0, 0.32, 0.5, 1.05, 0.55);
    mb.box('grey', 0, 1.05, 0, 0.56, 0.06, 1.25);
  }),
  meter: () => model((mb) => {
    mb.addGeometry('grey', cyl(0.05, 0.05, 1.2, 8), at(0, 0.6, 0));
    mb.box('housing', 0, 1.2, 0, 0.22, 0.38, 0.22);
  }),
  bench: () => model((mb) => {
    mb.box('wood|#c79a6a', 0, 0.42, 0, 0.45, 0.06, 1.8);
    mb.box('wood|#c79a6a', -0.21, 0.48, 0, 0.05, 0.4, 1.8);
    for (const z of [-0.75, 0.75]) mb.box('grey', 0, 0, z, 0.42, 0.42, 0.06);
  }),
  phonebooth: () => model((mb) => {
    mb.box('grey', 0, 0, 0, 0.9, 2.3, 0.9);
    mb.box('glassp', 0.46, 0.5, 0, 0.02, 1.5, 0.75);
    mb.box('phonebar', 0, 2.3, 0, 0.95, 0.25, 0.95);
  }),
  bin: () => model((mb) => {
    mb.addGeometry('bin', cyl(0.22, 0.25, 0.9, 12), at(0, 0.45, 0));
    mb.addGeometry('grey', cyl(0.26, 0.26, 0.06, 12), at(0, 0.92, 0));
  }),
  recycle: () => model((mb) => { mb.box('bin', 0, 0, 0, 0.7, 1.1, 1.4); }),
  mirror: () => model((mb) => {
    mb.addGeometry('grey', cyl(0.05, 0.05, 2.6, 8), at(0, 1.3, 0));
    mb.addGeometry('yellow', new THREE.TorusGeometry(0.4, 0.06, 6, 20).rotateY(Math.PI / 2), at(0.05, 2.7, 0));
    mb.addGeometry('glassp', new THREE.CircleGeometry(0.4, 20).rotateY(Math.PI / 2), at(0.07, 2.7, 0));
  }),
  shelter: () => model((mb) => {
    for (const x of [-2.4, 2.4]) for (const z of [-0.7, 0.7]) mb.box('grey', x, 0, z, 0.1, 2.6, 0.1);
    mb.box('roofs', 0, 2.6, 0, 5.4, 0.14, 1.9);
    mb.box('glassp', 0, 0.2, -0.72, 4.7, 2.0, 0.03);
    mb.box('grey', 0, 0.45, -0.35, 4.0, 0.06, 0.4);
    mb.box('busplate', -2.0, 1.9, -0.7, 0.9, 0.6, 0.05);
  }),
  bikerack: () => model((mb) => {
    for (let k = -1.5; k <= 1.5; k += 0.75) mb.addGeometry('steel', new THREE.TorusGeometry(0.4, 0.025, 6, 16, Math.PI), at(0, 0.0, k));
  }),
};

let signMat = null, plateMat = null;
function materials() {
  const m = (c, r = 0.5, mt = 0.2, e = null) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mt, emissive: e || '#000000' });
  if (!signMat) {
    signMat = new THREE.MeshStandardMaterial({ roughness: 0.4, map: canvasTexture(128, 128, (g, w) => {
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d0201a'; g.lineWidth = 14; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 8, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#1b1b1b'; g.font = 'bold 48px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('40', w / 2, w / 2 + 2);
    }) });
    plateMat = new THREE.MeshStandardMaterial({ roughness: 0.4, map: canvasTexture(128, 96, (g, w, h) => {
      g.fillStyle = '#1f5fa8'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 34px "Noto Sans TC",sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('公車', w / 2, h / 2);
    }) });
  }
  return {
    pole: m('#8d9499', 0.45, 0.6), lampface: m('#fff7e2', 0.3, 0, '#5f5a4a'), yellow: m('#d9a72b', 0.5, 0.3), housing: m('#23272a', 0.6, 0.3),
    red: m('#5a1410', 0.4, 0, '#c8261a'), green: m('#0f3a24', 0.4, 0, '#1e9e57'), grey: m('#9aa1a6', 0.5, 0.5), signface: signMat,
    board: m('#1f5fa8', 0.5, 0.2), busplate: plateMat, hydrant: m('#c62a22', 0.45, 0.2), concrete: getMaterial('concrete_tile|#d9d7d0'),
    bollard: m('#7c8287', 0.5, 0.5), postgreen: m('#2f7a3f', 0.45, 0.3), postred: m('#c4302b', 0.45, 0.3), phonebar: m('#2f6db5', 0.5, 0.2),
    bin: m('#3f6f5a', 0.6, 0.2), glassp: new THREE.MeshStandardMaterial({ color: '#d4e6ec', transparent: true, opacity: 0.35, roughness: 0.05 }),
    roofs: m('#e1e4e5', 0.5, 0.2), steel: getMaterial('steel'), 'wood|#c79a6a': getMaterial('wood|#e8c49c*1.4'),
  };
}

function instance(group, mb, list, mats, name) {
  if (!list.length) return;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  for (const [key, p] of mb.parts) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
    const im = new THREE.InstancedMesh(geo, mats[key] || mats.grey, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(UP, it.yaw);
      m4.compose(new THREE.Vector3(it.p[0], H(it.p[0], it.p[1]), -it.p[1]), q, s);
      im.setMatrixAt(i, m4);
    });
    im.castShadow = true; im.receiveShadow = true; im.name = `${name}-${key}`;
    group.add(im);
  }
}

export function buildFurniture(data, scooterModel, scooterMats, carModel, carMats) {
  const group = new THREE.Group();
  group.name = 'furniture';
  const items = data.furniture || [];
  if (!items.length) return group;
  const roads = data.roads.filter((r) => CAR.has(r.cls));
  const r = rng(hashStr(data.campus) + 17);
  const mats = materials();
  const lists = {};
  for (const it of items) {
    const k = it.k;
    if (!MODELS[k] && !['scooterpark', 'carbay'].includes(k)) continue;
    const c = it.ring ? centroid(it.ring) : it.p;
    const nr = nearestRoad(c, roads);
    let yaw = 0;
    if (nr) {
      const toRoad = [nr.q[0] - c[0], nr.q[1] - c[1]];
      if (['lamp', 'signal', 'postbox', 'meter', 'phonebooth', 'mirror', 'utility'].includes(k)) yaw = Math.atan2(toRoad[1], toRoad[0]);
      else if (['sign', 'busstop', 'signboard'].includes(k)) yaw = Math.atan2(nr.dir[1], nr.dir[0]) + (r() < 0.5 ? 0 : Math.PI);
      else if (k === 'bench' || k === 'shelter' || k === 'bikerack') yaw = Math.atan2(toRoad[1], toRoad[0]) + Math.PI; // back to the kerb side
    }
    if (it.ring && (k === 'bench' || k === 'shelter')) {
      // align with the long axis of the surveyed outline, open/front side towards the carriageway
      const B = obb(it.ring);
      const toRoad = nr ? [nr.q[0] - c[0], nr.q[1] - c[1]] : [0, -1];
      if (k === 'shelter') { // model: long axis = local x, open side = local +z (map direction (sin, -cos))
        yaw = Math.atan2(B.uy, B.ux);
        if (Math.sin(yaw) * toRoad[0] - Math.cos(yaw) * toRoad[1] < 0) yaw += Math.PI;
      } else {               // bench: long axis = local z, front = local +x
        yaw = Math.atan2(B.ux, -B.uy);
        if (Math.cos(yaw) * toRoad[0] + Math.sin(yaw) * toRoad[1] < 0) yaw += Math.PI;
      }
    }
    (lists[k] = lists[k] || []).push({ p: c, yaw, ring: it.ring });
  }
  for (const [k, list] of Object.entries(lists)) if (MODELS[k]) instance(group, MODELS[k](), list, mats, k);

  // scooters in the surveyed scooter-parking areas, cars in the surveyed parking bays
  const scooters = [], cars = [];
  for (const it of lists.scooterpark || []) {
    if (!it.ring) continue;
    const B = obb(it.ring);
    const along = [B.ux, B.uy], across = [-B.uy, B.ux];
    const rows = Math.max(1, Math.floor((2 * B.hh) / 2.0));
    for (let rI = 0; rI < rows; rI++) for (let u = -B.hw + 0.45; u <= B.hw - 0.45; u += 0.82) {
      if (r() < 0.22) continue;
      const v = -B.hh + 1.0 + rI * 2.0;
      scooters.push({ p: [B.cx + along[0] * u + across[0] * v, B.cy + along[1] * u + across[1] * v], yaw: Math.atan2(across[1], across[0]) + (r() - 0.5) * 0.2 + (r() < 0.5 ? Math.PI : 0), hue: r() });
    }
  }
  for (const it of lists.carbay || []) {
    if (!it.ring) continue;
    const B = obb(it.ring);
    for (let u = -B.hw + 2.8; u <= B.hw - 2.6; u += 6) if (r() < 0.8) cars.push({ p: [B.cx + B.ux * u, B.cy + B.uy * u], yaw: B.angle, hue: r() });
  }
  if (scooters.length) instanceColored(group, scooterModel(), scooters, scooterMats, ['#f1f1ee', '#1f2326', '#9fa7ad', '#7b1e26', '#2f4f7a', '#c9b48a', '#3d5c3a'], 'scooter-surveyed');
  if (cars.length) instanceColored(group, carModel(), cars, carMats, ['#f2f2ef', '#c9ccce', '#1e2124', '#6d7378', '#2b3a55'], 'car-surveyed');

  // planters (花圃) and tree pits (樹穴) at their surveyed outlines
  const g = new MeshBuilder({ drape: true });
  for (const it of items) {
    if (!it.ring || it.ring.length < 3) continue;
    if (it.k === 'planter') {
      for (let i = 0; i < it.ring.length; i++) {
        const a = it.ring[i], b = it.ring[(i + 1) % it.ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.05) continue;
        g.box('concrete_tile|#cfcbc2', (a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2, L + 0.1, 0.42, 0.14, Math.atan2(b[1] - a[1], b[0] - a[0]));
      }
      g.polygon('litter|#9b8a72', it.ring, [], 0.36);
    } else if (it.k === 'treepit') {
      g.polygon('pitgrate', it.ring, [], 0.07);
    }
  }
  group.add(g.build((k) => (k === 'pitgrate' ? pitGrate() : getMaterial(k)), { name: 'pits-planters', castShadow: false }));
  group.userData.counts = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length]));
  return group;
}

function instanceColored(group, mb, list, mats, palette, name) {
  const cols = palette.map((c) => new THREE.Color(c));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  for (const [key, p] of mb.parts) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
    const im = new THREE.InstancedMesh(geo, mats[key] || mats.default, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(UP, it.yaw);
      m4.compose(new THREE.Vector3(it.p[0], H(it.p[0], it.p[1]), -it.p[1]), q, s);
      im.setMatrixAt(i, m4);
      if (key === 'body') im.setColorAt(i, cols[Math.floor(it.hue * cols.length)]);
    });
    im.castShadow = true; im.receiveShadow = true; im.name = `${name}-${key}`;
    group.add(im);
  }
}

let pitMat = null;
function pitGrate() {
  if (pitMat) return pitMat;
  pitMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.4, map: canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#3b3a36'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#25241f'; g.lineWidth = 4;
    for (let k = 8; k < w; k += 12) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, h); g.stroke(); }
    g.strokeStyle = '#55524a'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
  }, { repeat: [1 / 1.2, 1 / 1.2] }) });
  return pitMat;
}

function centroid(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
