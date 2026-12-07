import * as THREE from 'three';
import { MeshBuilder, obb } from './meshbuilder.js';
import { getMaterial } from './materials.js';
import { minUnder } from './terrain.js';

/**
 * Neighbouring landmarks whose shape a plain extrusion would misrepresent.
 * Footprints are OSM; heights and forms are visual estimates (labelled as such in the info panel).
 */
export const LANDMARKS = {
  '衛星接收塔': { h: 35, src: 'osm:height (radar tower)' },
  '臺北府城南門': { h: 15.5, src: 'est from photos (stone base + double-eave pavilion)' },
};

export function buildLandmark(b) {
  const mb = new MeshBuilder();
  mb.yOff = minUnder(b.outer);
  let roofY = b.h;
  if (b.name === '衛星接收塔') roofY = radarTower(mb, b);
  else if (b.name === '臺北府城南門') roofY = cityGate(mb, b);
  const g = mb.build((k) => getMaterial(k), { name: b.id });
  g.userData = { building: b, roofY };
  return g;
}

function wallsOf(mb, key, ring, y0, y1) {
  let u = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (L < 0.01) continue;
    const n = [(c[1] - a[1]) / L, 0, (c[0] - a[0]) / L];
    mb.quadN(key, [[a[0], y0, -a[1]], [c[0], y0, -c[1]], [c[0], y1, -c[1]], [a[0], y1, -a[1]]], n, [[u, y0], [u + L, y0], [u + L, y1], [u, y1]]);
    u += L;
  }
}

function radarTower(mb, b) {
  const shaftTop = b.h - 7;
  wallsOf(mb, 'paint|#e9ebea', b.outer, 0, shaftTop);
  mb.polygon('roof|#b9bbb6*1.2', b.outer, [], shaftTop);
  const B = obb(b.outer);
  const r = Math.max(B.hw, B.hh);
  // equipment deck and a white radome
  mb.addGeometry('paint|#d9dcdc', new THREE.CylinderGeometry(r + 0.6, r + 0.6, 0.5, 24), new THREE.Matrix4().makeTranslation(B.cx, shaftTop + 0.25, -B.cy));
  mb.addGeometry('paint|#f4f5f4', new THREE.SphereGeometry(r * 0.95, 32, 20), new THREE.Matrix4().makeTranslation(B.cx, shaftTop + 0.5 + r * 0.75, -B.cy));
  // narrow window slits up the shaft
  for (let y = 4; y < shaftTop - 3; y += 3.4) mb.box('glass_dark', B.cx, y, -(B.cy - B.hh - 0.02), 0.6, 1.6, 0.06, B.angle);
  return shaftTop;
}

function cityGate(mb, b) {
  const B = obb(b.outer);
  const P = (u, v) => [B.cx + B.ux * u - B.uy * v, B.cy + B.uy * u + B.ux * v];
  const rect = (hw, hh) => [P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh)];
  const baseH = 6.2, hw = Math.min(B.hw, 14), hh = Math.min(B.hh, 9);
  const base = rect(hw, hh);
  wallsOf(mb, 'concrete_tile|#a39d90', base, 0, baseH);
  mb.polygon('concrete_tile|#b3ad9f', base, [], baseH);
  // crenellated parapet on the base
  for (let k = -hw + 0.6; k < hw; k += 1.6) for (const s of [-1, 1]) {
    const p = P(k, s * (hh - 0.3));
    mb.box('concrete_tile|#a39d90', p[0], baseH, -p[1], 0.9, 0.9, 0.5, B.angle);
  }
  // arched passage: dark opening on both long faces
  for (const s of [-1, 1]) {
    const a = P(-2.4, s * (hh + 0.02)), c = P(2.4, s * (hh + 0.02));
    const n = [-B.uy * s, 0, -B.ux * s];
    mb.quadN('paint|#2a2622', [[a[0], 0, -a[1]], [c[0], 0, -c[1]], [c[0], 3.6, -c[1]], [a[0], 3.6, -a[1]]], n, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    for (let k = 0; k < 10; k++) {
      const t0 = (k / 10) * Math.PI, t1 = ((k + 1) / 10) * Math.PI;
      const q0 = P(-2.4 * Math.cos(t0), s * (hh + 0.02)), q1 = P(-2.4 * Math.cos(t1), s * (hh + 0.02));
      const m = P(0, s * (hh + 0.02));
      mb.quadN('paint|#2a2622', [[q0[0], 3.6, -q0[1]], [q1[0], 3.6, -q1[1]], [q1[0], 3.6 + 2.0 * Math.sin(t1), -q1[1]], [q0[0], 3.6 + 2.0 * Math.sin(t0), -q0[1]]], n, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      void m;
    }
  }
  // pavilion: red columns, walls, double-eave hip roof with glazed tiles
  const ph = 3.6, pw = hw - 3.2, pd = hh - 2.6;
  const y0 = baseH;
  wallsOf(mb, 'paint|#a8352a', rect(pw - 0.6, pd - 0.6), y0, y0 + ph);
  for (let k = -pw; k <= pw + 0.01; k += (2 * pw) / 6) for (const s of [-1, 1]) {
    const p = P(k, s * pd);
    mb.addGeometry('paint|#b23a2c', new THREE.CylinderGeometry(0.28, 0.3, ph * 2 + 1.4, 12), new THREE.Matrix4().makeTranslation(p[0], y0 + ph + 0.7, -p[1]));
  }
  hipRoof(mb, B, P, pw + 2.0, pd + 2.0, pw - 0.4, pd - 0.4, y0 + ph + 0.2, y0 + ph + 1.6);
  wallsOf(mb, 'paint|#a8352a', rect(pw - 1.4, pd - 1.4), y0 + ph + 1.6, y0 + ph * 2 + 1.0);
  hipRoof(mb, B, P, pw + 1.4, pd + 1.4, 1.2, 0.01, y0 + ph * 2 + 1.0, y0 + ph * 2 + 3.6);
  const ridge = P(0, 0);
  mb.box('paint|#9c6a2a', ridge[0], y0 + ph * 2 + 3.55, -ridge[1], 2.8, 0.45, 0.4, B.angle);
  return y0 + ph * 2 + 4;
}

/** Truncated hip roof from an outer eave rectangle (hw0 x hh0 at y0) to an inner ridge rectangle (hw1 x hh1 at y1). */
function hipRoof(mb, B, P, hw0, hh0, hw1, hh1, y0, y1) {
  const o = [P(-hw0, -hh0), P(hw0, -hh0), P(hw0, hh0), P(-hw0, hh0)];
  const i = [P(-hw1, -hh1), P(hw1, -hh1), P(hw1, hh1), P(-hw1, hh1)];
  for (let k = 0; k < 4; k++) {
    const a = o[k], c = o[(k + 1) % 4], d = i[(k + 1) % 4], e = i[k];
    const q = [[a[0], y0, -a[1]], [c[0], y0, -c[1]], [d[0], y1, -d[1]], [e[0], y1, -e[1]]];
    const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n); n = n.map((v) => v / l); if (n[1] < 0) n = n.map((v) => -v);
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    mb.quadN('clay_roof|#f2c27a', q, n, [[0, 0], [L, 0], [L, 3], [0, 3]]);
    mb.quadN('paint|#7c3a26', q, n.map((v) => -v), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  if (hh1 > 0.05) mb.polygon('clay_roof|#f2c27a', [i[0], i[1], i[2], i[3]].map((p) => [p[0], p[1]]), [], y1);
}
