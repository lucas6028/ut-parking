import * as THREE from 'three';
import { MeshBuilder, obb, pointInRing, ringArea, rng, hashStr, scale, neg, addv } from './meshbuilder.js';
import { STYLES } from './styles.js';
import { getMaterial, contextFacadeMaterial, acFrontMaterial, registerMaterial, canvasTexture } from './materials.js';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
function edgeFrame(a, b) {
  const dx = b[0] - a[0], dn = b[1] - a[1], L = Math.hypot(dx, dn);
  const t = [dx / L, dn / L], n = [dn / L, -dx / L]; // n = outward for CCW outer rings
  const T3 = [t[0], 0, -t[1]], N3 = [n[0], 0, -n[1]];
  // point at distance s along the edge, height y, depth d (d > 0 goes into the wall)
  const ep = (s, y, d = 0) => [a[0] + t[0] * s - n[0] * d, y, -(a[1] + t[1] * s - n[1] * d)];
  return { a, b, L, t, n, T3, N3, ep };
}

function rect(mb, key, E, s0, s1, y0, y1, d = 0, u0 = 0, inward = false) {
  if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) return;
  mb.quadN(key, [E.ep(s0, y0, d), E.ep(s1, y0, d), E.ep(s1, y1, d), E.ep(s0, y1, d)], inward ? neg(E.N3) : E.N3,
    [[u0 + s0, y0], [u0 + s1, y0], [u0 + s1, y1], [u0 + s0, y1]]);
}

/** Box hugging the facade: s-range, y-range, depth range d0..d1 (negative depth = in front of the wall). */
function fbox(mb, key, E, s0, s1, y0, y1, d0, d1, opts = {}) {
  if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3 || Math.abs(d1 - d0) < 1e-3) return;
  const o = E.ep(s0, y0, d1);
  // the face pressed against the wall (or glass) is never visible: drop it unless the caller needs it
  mb.obox(key, o, scale(E.T3, s1 - s0), [0, y1 - y0, 0], scale(E.N3, d1 - d0), { skip: BACK, ...opts });
}
const BACK = new Set(['nw']);

function faceNormal(a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** Window opening with reveals, glass, frame, mullions, and an outside sill. */
function opening(mb, E, s0, s1, y0, y1, S, u0, { sill = true, mullion = null, glass = null } = {}) {
  const D = S.win.depth ?? 0.2;
  const rev = S.trim;
  mb.quadN(rev, [E.ep(s0, y0, 0), E.ep(s0, y0, D), E.ep(s0, y1, D), E.ep(s0, y1, 0)], E.T3, [[0, y0], [D, y0], [D, y1], [0, y1]]);
  mb.quadN(rev, [E.ep(s1, y0, 0), E.ep(s1, y0, D), E.ep(s1, y1, D), E.ep(s1, y1, 0)], neg(E.T3), [[0, y0], [D, y0], [D, y1], [0, y1]]);
  mb.quadN(rev, [E.ep(s0, y1, 0), E.ep(s1, y1, 0), E.ep(s1, y1, D), E.ep(s0, y1, D)], [0, -1, 0], [[s0, 0], [s1, 0], [s1, D], [s0, D]]);
  if (!sill) mb.quadN(rev, [E.ep(s0, y0, 0), E.ep(s1, y0, 0), E.ep(s1, y0, D), E.ep(s0, y0, D)], [0, 1, 0], [[s0, 0], [s1, 0], [s1, D], [s0, D]]);
  // real windows are never uniform: vary the glass tint and close some blinds/curtains
  const base = glass || S.win.glass || 'glass';
  const hs = (Math.sin(E.a[0] * 12.9898 + E.a[1] * 78.233 + s0 * 3.7 + y0 * 1.3) * 43758.5453) % 1;
  const v = Math.abs(hs);
  const gk = base !== 'glass' && base !== 'glass_green' ? base : v < 0.12 ? 'blind' : v < 0.2 ? 'curtain' : v < 0.55 ? base : v < 0.8 ? base + '|' + (base === 'glass' ? '#6c8891' : '#6f978c') : base + '|' + (base === 'glass' ? '#4d626a' : '#557a71');
  rect(mb, gk, E, s0, s1, y0, y1, D, u0);
  if (S.simple) return;
  const fk = S.win.frame || 'frame', f = 0.055, fd = D - 0.07;
  fbox(mb, fk, E, s0, s1, y0, y0 + f, fd, D);
  fbox(mb, fk, E, s0, s1, y1 - f, y1, fd, D);
  fbox(mb, fk, E, s0, s0 + f, y0, y1, fd, D);
  fbox(mb, fk, E, s1 - f, s1, y0, y1, fd, D);
  const m = mullion ?? S.win.mullion;
  const w = s1 - s0, h = y1 - y0;
  const vAt = (s) => fbox(mb, fk, E, s - 0.03, s + 0.03, y0, y1, fd, D);
  if (m === 'v') vAt(s0 + w / 2);
  else if (m === 'v2') { vAt(s0 + w / 3); vAt(s0 + (2 * w) / 3); }
  else if (m === 'cross') { vAt(s0 + w / 2); fbox(mb, fk, E, s0, s1, y0 + h * 0.68 - 0.03, y0 + h * 0.68 + 0.03, fd, D); }
  else if (typeof m === 'number') {
    const n = Math.max(1, Math.round(w / m));
    for (let i = 1; i < n; i++) vAt(s0 + (w * i) / n);
    if (h > 2.2) fbox(mb, fk, E, s0, s1, y0 + h * 0.72 - 0.03, y0 + h * 0.72 + 0.03, fd, D);
  }
  if (sill) fbox(mb, S.trim, E, s0 - 0.06, s1 + 0.06, y0 - 0.06, y0 + 0.015, -0.07, D);
}

function acUnit(mb, E, s, yTop, r) {
  const w = 0.84, h = 0.58, y0 = yTop - h - 0.12;
  fbox(mb, 'acbody', E, s - w / 2, s + w / 2, y0, y0 + h, -0.34, -0.02);
  const d = -0.345;
  mb.quadN('acfront', [E.ep(s - w / 2, y0, d), E.ep(s + w / 2, y0, d), E.ep(s + w / 2, y0 + h, d), E.ep(s - w / 2, y0 + h, d)], E.N3,
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  // bracket
  fbox(mb, 'frame|#8d9093', E, s - w / 2 + 0.05, s - w / 2 + 0.09, y0 - 0.1, y0, -0.36, 0);
  fbox(mb, 'frame|#8d9093', E, s + w / 2 - 0.09, s + w / 2 - 0.05, y0 - 0.1, y0, -0.36, 0);
  if (r() < 0.5) fbox(mb, 'frame|#d9d9d4', E, s + w / 2 - 0.12, s + w / 2 - 0.08, y0 - 1.6, y0, -0.18, -0.14); // drain pipe
}

function layout(L, bay) {
  if (L < bay * 0.72) return null;
  const n = Math.max(1, Math.floor(L / bay));
  const bw = L / n;
  return { n, bw, centers: Array.from({ length: n }, (_, i) => (i + 0.5) * bw) };
}

/* ------------------------------------------------------------------ */
/* rooftop furniture                                                   */
/* ------------------------------------------------------------------ */
let signReady = false;
const tankGeo = new THREE.CylinderGeometry(0.8, 0.8, 1.9, 20);
const tankCap = new THREE.SphereGeometry(0.8, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);

function placeOnRoof(ring, box, du, dv, hw, hh) {
  // centre of a hw x hh footprint at OBB-local (du, dv); returns null if any corner leaves the roof
  const c = [box.cx + box.ux * du - box.uy * dv, box.cy + box.uy * du + box.ux * dv];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = [c[0] + box.ux * a * (hw + 0.8) - box.uy * b * (hh + 0.8), c[1] + box.uy * a * (hw + 0.8) + box.ux * b * (hh + 0.8)];
    if (!pointInRing(p, ring)) return null;
  }
  return c;
}

function roofItems(mb, b, ring, roofY, items, r) {
  const box = obb(ring);
  const yaw = box.angle;
  const at = (c) => [c[0], -c[1]];
  let stair = null;
  if (items.includes('stair')) {
    for (const du of [0, box.hw * 0.35, -box.hw * 0.35, box.hw * 0.6, -box.hw * 0.6]) {
      const c = placeOnRoof(ring, box, du, 0, 2.3, 1.8);
      if (c) { stair = { c, du }; break; }
    }
    if (stair) {
      const [x, z] = at(stair.c);
      mb.box('paint|#e7e6e1', x, roofY, z, 4.6, 3.1, 3.6, yaw);
      mb.box('paint|#d6d5cf', x, roofY + 3.1, z, 4.9, 0.18, 3.9, yaw);
      // door on one side
      const ox = Math.cos(yaw), oz = -Math.sin(yaw);
      const sx = Math.sin(yaw), sz = Math.cos(yaw);
      mb.box('frame|#6f7b80', x + sx * 1.81, roofY, z + sz * 1.81, 1.0, 2.1, 0.04, yaw);
      if (items.includes('tanks')) {
        for (const k of [-1, 1]) {
          const m = new THREE.Matrix4().makeTranslation(x + ox * k * 1.1, roofY + 3.28 + 0.95, z + oz * k * 1.1);
          mb.addGeometry('steel', tankGeo, m);
          mb.addGeometry('steel', tankCap, new THREE.Matrix4().makeTranslation(x + ox * k * 1.1, roofY + 3.28 + 1.9, z + oz * k * 1.1));
        }
      }
    }
  }
  if (items.includes('condensers')) {
    const du = stair ? (stair.du >= 0 ? -box.hw * 0.45 : box.hw * 0.45) : 0;
    const c = placeOnRoof(ring, box, du, 0, 2.6, 1.2);
    if (c) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const lu = (i - 1) * 1.6, lv = (j - 0.5) * 1.4;
        const x = c[0] + box.ux * lu - box.uy * lv, n = c[1] + box.uy * lu + box.ux * lv;
        mb.box('paint|#d8d9d6', x, roofY + 0.25, -n, 1.1, 0.85, 0.75, yaw);
        mb.box('frame|#a2a6a7', x, roofY, -n, 1.0, 0.25, 0.6, yaw);
      }
    }
  }
  if (items.includes('sign')) {
    // rooftop name board facing the longest side (as on the 行政大樓 roof)
    const c = placeOnRoof(ring, box, 0, box.hh * 0.55, 3.5, 0.3);
    if (c) {
      const key = 'sign_ut';
      if (!signReady) {
        const map = canvasTexture(1024, 160, (g, w, h) => {
          g.fillStyle = '#b3262d'; g.fillRect(0, 0, w, h);
          g.fillStyle = '#ffffff'; g.font = `bold ${h * 0.62}px "Noto Serif TC","PMingLiU","Songti TC",serif`;
          g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('臺北市立大學', w / 2, h * 0.55);
        });
        registerMaterial(key, new THREE.MeshStandardMaterial({ map, roughness: 0.5 }));
        signReady = true;
      }
      const [x, z] = at(c);
      mb.box('frame|#7e8487', x - Math.cos(yaw) * 3, roofY, z + Math.sin(yaw) * 3, 0.12, 1.4, 0.12, yaw);
      mb.box('frame|#7e8487', x + Math.cos(yaw) * 3, roofY, z - Math.sin(yaw) * 3, 0.12, 1.4, 0.12, yaw);
      mb.box(key, x, roofY + 1.4, z, 7.6, 1.2, 0.12, yaw, { unitUV: true });
    }
  }
}

/* ------------------------------------------------------------------ */
/* special roofs                                                       */
/* ------------------------------------------------------------------ */
function barrelRoof(mb, ring, y, riseM, mat) {
  const B = obb(ring);
  const R = riseM, M = 24, ribs = Math.max(2, Math.round((2 * B.hw) / 6));
  const P = (u, v, yy) => [B.cx + B.ux * u - B.uy * v, yy, -(B.cy + B.uy * u + B.ux * v)];
  const arc = (j) => { const v = -B.hh - 0.6 + ((2 * B.hh + 1.2) * j) / M; const k = v / (B.hh + 0.6); return [v, y + R * (1 - k * k)]; };
  let acc = 0;
  for (let j = 0; j < M; j++) {
    const [v0, y0] = arc(j), [v1, y1] = arc(j + 1);
    const seg = Math.hypot(v1 - v0, y1 - y0);
    const a = P(-B.hw - 0.5, v0, y0), b = P(B.hw + 0.5, v0, y0), c = P(B.hw + 0.5, v1, y1), d = P(-B.hw - 0.5, v1, y1);
    const n = faceNormal(a, b, c)[1] < 0 ? neg(faceNormal(a, b, c)) : faceNormal(a, b, c);
    mb.quadN(mat, [a, b, c, d], n, [[0, acc], [2 * B.hw + 1, acc], [2 * B.hw + 1, acc + seg], [0, acc + seg]]);
    mb.quadN(mat, [a, b, c, d], neg(n), [[0, acc], [2 * B.hw + 1, acc], [2 * B.hw + 1, acc + seg], [0, acc + seg]]);
    acc += seg;
    for (let r = 0; r <= ribs; r++) {
      const u = -B.hw + (2 * B.hw * r) / ribs;
      const p0 = P(u, v0, y0 + 0.02), p1 = P(u, v1, y1 + 0.02);
      const dir = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      mb.obox('frame|#c7ccce', [p0[0] - B.ux * 0.12, p0[1], p0[2] + B.uy * 0.12], dir, [0, 0.22, 0], [B.ux * 0.24, 0, -B.uy * 0.24]);
    }
  }
  // gable ends
  for (const su of [-1, 1]) {
    const u = su * (B.hw + 0.5);
    for (let j = 0; j < M; j++) {
      const [v0, y0] = arc(j), [v1, y1] = arc(j + 1);
      const pts = [P(u, v0, y), P(u, v1, y), P(u, v1, y1), P(u, v0, y0)];
      mb.quadN('paint|#eceeee', pts, [B.ux * su, 0, -B.uy * su], [[v0, y], [v1, y], [v1, y1], [v0, y0]]);
    }
  }
  // skylight strip along the ridge
  const ridge = arc(M / 2)[1];
  mb.obox('glass', P(-B.hw * 0.8, -1.2, ridge + 0.05), [B.ux * B.hw * 1.6, 0, -B.uy * B.hw * 1.6], [0, 0.35, 0], [-B.uy * 2.4, 0, -B.ux * 2.4]);
}

function domeRoof(mb, ring, y, riseM, mat) {
  const B = obb(ring);
  const R = riseM, NA = 48, NR = 12, e = 4; // squarish super-ellipse plan
  const pt = (th, r) => {
    const c = Math.cos(th), s = Math.sin(th);
    const sx = Math.sign(c) * Math.abs(c) ** (2 / e), sy = Math.sign(s) * Math.abs(s) ** (2 / e);
    const u = (B.hw + 0.4) * sx * r, v = (B.hh + 0.4) * sy * r;
    return [B.cx + B.ux * u - B.uy * v, y + R * Math.sqrt(Math.max(0, 1 - r * r)), -(B.cy + B.uy * u + B.ux * v)];
  };
  for (let i = 0; i < NA; i++) {
    for (let k = 0; k < NR; k++) {
      const t0 = (i / NA) * Math.PI * 2, t1 = ((i + 1) / NA) * Math.PI * 2;
      const r0 = k / NR, r1 = (k + 1) / NR;
      const a = pt(t0, r1), b = pt(t1, r1), c = pt(t1, r0), d = pt(t0, r0);
      let n = faceNormal(a, b, c);
      if (!isFinite(n[0]) || Math.abs(n[1]) < 1e-6) n = faceNormal(a, b, d);
      if (n[1] < 0) n = neg(n);
      mb.quadN(mat, [a, b, c, d], n, [[a[0], a[2]], [b[0], b[2]], [c[0], c[2]], [d[0], d[2]]]);
    }
  }
  // ring beam
  for (let i = 0; i < NA; i++) {
    const a = pt((i / NA) * Math.PI * 2, 1), b = pt(((i + 1) / NA) * Math.PI * 2, 1);
    const dir = [b[0] - a[0], 0, b[2] - a[2]];
    mb.obox('paint|#f1ebde', [a[0], y - 0.6, a[2]], dir, [0, 0.8, 0], [dir[2] * 0.06, 0, -dir[0] * 0.06]);
  }
  // radial ribs
  for (let i = 0; i < 16; i++) {
    const th = (i / 16) * Math.PI * 2;
    for (let k = 0; k < NR; k++) {
      const a = pt(th, k / NR), b = pt(th, (k + 1) / NR);
      const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const side = [-dir[2], 0, dir[0]]; const sl = Math.hypot(side[0], side[2]) || 1;
      mb.obox('frame|#c3c9ca', [a[0], a[1] + 0.03, a[2]], dir, [0, 0.18, 0], [side[0] / sl * 0.2, 0, side[2] / sl * 0.2]);
    }
  }
}

/* ------------------------------------------------------------------ */
/* detailed campus building                                            */
/* ------------------------------------------------------------------ */
/** Appends one building to a shared MeshBuilder (one draw call per material for the whole campus). Returns roof height. */
export function buildDetailed(b, roofPitches = [], mb) {
  const S = STYLES[b.style] || STYLES.plain_white;
  const r = rng(hashStr(b.id));
  if (S.special === 'green_roof') return specialGreenRoof(b, mb);
  if (S.special === 'stage') return specialStage(b, mb);

  const parapet = S.parapet ?? 1.1;
  // b.h is the highest roof point (LiDAR or survey); a vault or dome takes its rise out of the wall height
  const RB = S.roof && (S.roof.type === 'barrel' || S.roof.type === 'dome') ? obb(b.outer) : null;
  const riseM = !RB ? 0 : Math.min(S.roof.type === 'barrel' ? S.roof.rise * 2 * RB.hh : S.roof.rise * 2 * Math.min(RB.hw, RB.hh) + 2, b.h * 0.4);
  const top = b.h - riseM, roofY = top - parapet;
  const floors = riseM ? Math.max(1, Math.round(roofY / 4.4)) : Math.max(1, Math.round(b.levels || roofY / 3.4));
  const gH = Math.min(S.ground?.h ?? 4, roofY / floors * 1.35);
  const upper = floors > 1 ? (roofY - gH) / (floors - 1) : 0;
  const floorY = [0, gH];
  for (let f = 2; f <= floors; f++) floorY.push(gH + upper * (f - 1));
  floorY[floors] = roofY;
  const rings = [b.outer, ...(b.holes || []), ...(b.extraOuter || [])];
  const W = S.wall, base = S.base;

  // entrance on the longest outer edge
  let entrance = -1, best = 0;
  b.outer.forEach((p, i) => { const q = b.outer[(i + 1) % b.outer.length]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > best) { best = L; entrance = i; } });

  for (const [ri, ring] of rings.entries()) {
    let u0 = 0;
    for (let i = 0; i < ring.length; i++) {
      const E = edgeFrame(ring[i], ring[(i + 1) % ring.length]);
      if (E.L < 0.05) continue;
      const lay = layout(E.L, S.bay);
      const isEntrance = S.entrance !== false && ri === 0 && i === entrance && lay && floors > 1;

      // plinth
      if (base) fbox(mb, base.mat, E, 0, E.L, 0, base.h, -0.05, 0);
      const y0Wall = base ? base.h : 0;

      if (!lay || S.win.type === 'none') {
        rect(mb, W, E, 0, E.L, y0Wall, roofY, 0, u0);
      } else if (S.win.type === 'slit') {
        const yA = S.win.from + (base ? base.h : 0), yB = roofY - S.win.toTop;
        rect(mb, W, E, 0, E.L, y0Wall, yA, 0, u0);
        rect(mb, W, E, 0, E.L, yB, roofY, 0, u0);
        let s = 0;
        for (const c of lay.centers) {
          const w = Math.min(S.win.w, lay.bw * 0.6);
          rect(mb, W, E, s, c - w / 2, yA, yB, 0, u0);
          opening(mb, E, c - w / 2, c + w / 2, yA, yB, S, u0, { mullion: null });
          // transoms at floor lines for the tall slits
          for (let f = 1; f < floors; f++) if (floorY[f] > yA + 0.5 && floorY[f] < yB - 0.5) fbox(mb, S.win.frame, E, c - w / 2, c + w / 2, floorY[f] - 0.08, floorY[f] + 0.08, (S.win.depth ?? 0.2) - 0.08, S.win.depth ?? 0.2);
          s = c + w / 2;
        }
        rect(mb, W, E, s, E.L, yA, yB, 0, u0);
      } else {
        for (let f = 0; f < floors; f++) {
          const y0 = Math.max(floorY[f], f === 0 ? y0Wall : 0), y1 = floorY[f + 1];
          const fh = y1 - floorY[f];
          let sill = S.win.sill, wh = S.win.h;
          if (f === 0 && S.ground?.type === 'curtain') { sill = (base ? base.h : 0) + 0.05 - floorY[f]; wh = fh - sill - 0.6; }
          else if (f === 0 && base && sill < base.h + 0.15) { const d = base.h + 0.15 - sill; sill += d; wh -= d * 0.5; }
          if (sill + wh > fh - 0.3) wh = fh - sill - 0.3;
          const wy0 = floorY[f] + sill, wy1 = wy0 + wh;
          let ops = [];
          if (S.win.type === 'ribbon' || (f === 0 && S.ground?.type === 'curtain')) {
            if (E.L > 2.4) ops.push([0.5, E.L - 0.5]);
          } else {
            const w = Math.min(S.win.w, lay.bw - 0.6);
            ops = lay.centers.map((c) => [c - w / 2, c + w / 2]);
          }
          // entrance door replaces the middle opening on the ground floor
          let door = null;
          if (isEntrance && f === 0) {
            const mid = E.L / 2, dw = Math.min(3.2, E.L * 0.3);
            door = [mid - dw / 2, mid + dw / 2];
            ops = ops.filter(([a, c]) => c < door[0] - 0.4 || a > door[1] + 0.4);
            if (S.win.type === 'ribbon' || S.ground?.type === 'curtain') ops = [[0.5, door[0] - 0.6], [door[1] + 0.6, E.L - 0.5]].filter(([a, c]) => c - a > 1);
          }
          rect(mb, W, E, 0, E.L, y0, wy0, 0, u0);
          rect(mb, W, E, 0, E.L, wy1, y1, 0, u0);
          let s = 0;
          for (const [a, c] of ops) { rect(mb, W, E, s, a, wy0, wy1, 0, u0); s = c; }
          rect(mb, W, E, s, E.L, wy0, wy1, 0, u0);
          for (const [a, c] of ops) {
            opening(mb, E, a, c, wy0, wy1, S, u0, { sill: !(S.win.type === 'ribbon') });
            if (S.ac && f > 0 && S.win.type === 'punched' && r() < S.ac) acUnit(mb, E, (a + c) / 2 + (r() - 0.5) * 0.4, wy0, r);
          }
          if (door) {
            // cut the door out of the strip below the window line
            const dt = Math.min(3.0, wy1 - 0.1);
            opening(mb, E, door[0], door[1], floorY[0] + 0.02, dt, S, u0, { sill: false, mullion: 'v', glass: 'glass_dark' });
            fbox(mb, S.trim, E, door[0] - 1.0, door[1] + 1.0, dt + 0.35, dt + 0.55, -2.4, 0);
            fbox(mb, 'frame|#9ea4a6', E, door[0] - 0.9, door[0] - 0.75, 0, dt + 0.35, -2.3, -2.15);
            fbox(mb, 'frame|#9ea4a6', E, door[1] + 0.75, door[1] + 0.9, 0, dt + 0.35, -2.3, -2.15);
            fbox(mb, 'concrete_tile|#a8a59e', E, door[0] - 1.4, door[1] + 1.4, 0, 0.15, -3.0, 0); // landing
            if (b.name && b.zone === 'campus') {
              // building name plate above the canopy
              const pw = Math.min(0.9 * [...b.name].length + 0.6, door[1] - door[0] + 2.4), py = dt + 0.75;
              const mid = (door[0] + door[1]) / 2;
              mb.quadN('name:' + b.name, [E.ep(mid - pw / 2, py, -0.04), E.ep(mid + pw / 2, py, -0.04), E.ep(mid + pw / 2, py + 0.9, -0.04), E.ep(mid - pw / 2, py + 0.9, -0.04)], E.N3,
                [[0, 0], [1, 0], [1, 1], [0, 1]]);
            }
          }
          // bands
          if (S.bands && f > 0) fbox(mb, S.bands.mat, E, -0.03, E.L + 0.03, floorY[f] - 0.12, floorY[f] + Math.min(S.bands.h, sill - 0.02), -S.bands.out, 0);
          // balconies
          if (S.balcony && ri === 0 && f >= 1 && E.L >= S.balcony.minLen) {
            const B = S.balcony, yb = floorY[f];
            fbox(mb, B.mat, E, 0, E.L, yb - 0.06, yb + 0.12, -B.depth, 0);
            fbox(mb, B.mat, E, 0, E.L, yb + 0.12, yb + B.rail, -B.depth, -B.depth + 0.12, { skip: null });
            fbox(mb, B.mat, E, 0, 0.12, yb + 0.12, yb + B.rail, -B.depth, 0, { skip: null });
            fbox(mb, B.mat, E, E.L - 0.12, E.L, yb + 0.12, yb + B.rail, -B.depth, 0, { skip: null });
            fbox(mb, 'frame|#aab0b2', E, 0.12, E.L - 0.12, yb + B.rail, yb + B.rail + 0.05, -B.depth + 0.02, -B.depth + 0.1);
            if (f === floors - 1) fbox(mb, B.mat, E, 0, E.L, roofY - 0.08, roofY + 0.12, -B.depth, 0);
          }
        }
      }

      // vertical elements
      if (lay && S.pilaster) {
        const P = S.pilaster;
        for (let k = 0; k <= lay.n; k += P.every) {
          const s = k * lay.bw;
          fbox(mb, P.mat, E, Math.max(0, s - P.w / 2), Math.min(E.L, s + P.w / 2), 0, top + 0.05, -P.out, 0);
        }
      }
      if (lay && S.fins) {
        for (let k = 1; k < lay.n; k++) {
          const s = k * lay.bw;
          fbox(mb, S.fins.mat, E, s - S.fins.w / 2, s + S.fins.w / 2, base ? base.h : 0, top, -S.fins.out, 0);
        }
      }
      if (S.louvre && E.L > 3) {
        const Lv = S.louvre, yA = floorY[Lv.fromFloor] + 0.1, yB = roofY + 0.4;
        for (let s = 0.4; s < E.L - 0.3; s += Lv.spacing) fbox(mb, Lv.mat, E, s - Lv.w / 2, s + Lv.w / 2, yA, yB, -Lv.out, -0.08);
        fbox(mb, 'frame|#7d8386', E, 0.2, E.L - 0.2, yB, yB + 0.12, -Lv.out - 0.02, -0.05);
        fbox(mb, 'frame|#7d8386', E, 0.2, E.L - 0.2, yA - 0.12, yA, -Lv.out - 0.02, -0.05);
      }
      if (S.xbrace && ri === 0 && E.L >= 14 && lay) {
        const X = S.xbrace, panels = Math.max(1, Math.floor(lay.n / 2)), pw = E.L / panels;
        const rows = [];
        for (let f = 1; f + 2 <= floors; f += 2) rows.push([floorY[f], floorY[f + 2]]);
        for (const [ya, yb] of rows) {
          for (let k = 0; k < panels; k++) {
            const s0 = k * pw + 0.3, s1 = (k + 1) * pw - 0.3;
            for (const [p, q] of [[[s0, ya], [s1, yb]], [[s0, yb], [s1, ya]]]) {
              const A = E.ep(p[0], p[1], -X.out), Bp = E.ep(q[0], q[1], -X.out);
              const dir = [Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]];
              const N = E.N3, perp = [N[1] * dir[2] - N[2] * dir[1], N[2] * dir[0] - N[0] * dir[2], N[0] * dir[1] - N[1] * dir[0]];
              const v = scale(perp, X.w / (Math.hypot(...perp) || 1)); // in the facade plane, across the brace
              mb.obox(X.mat, [A[0] - v[0] / 2, A[1] - v[1] / 2, A[2] - v[2] / 2], dir, v, scale(E.N3, X.out - 0.05));
            }
          }
          fbox(mb, X.mat, E, 0, E.L, ya - X.w / 2, ya + X.w / 2, -X.out, 0);
        }
        for (let k = 0; k <= panels; k++) fbox(mb, X.mat, E, Math.max(0, k * pw - X.w / 2), Math.min(E.L, k * pw + X.w / 2), floorY[1], roofY, -X.out, 0);
      }

      // parapet + cornice + coping
      rect(mb, W, E, 0, E.L, roofY, top, 0, u0);
      rect(mb, S.trim, E, 0, E.L, roofY, top, 0.22, u0, true);
      fbox(mb, S.trim, E, -0.03, E.L + 0.03, top, top + 0.07, -0.06, 0.26, { skip: null });
      if (S.cornice) fbox(mb, S.cornice.mat, E, -S.cornice.out, E.L + S.cornice.out, top - S.cornice.h, top - S.cornice.h * 0.35, -S.cornice.out, 0);
      u0 += E.L;
    }
  }

  // roof
  const roof = S.roof || {};
  if (roof.type === 'barrel') {
    mb.polygon('roof|#9da29c', b.outer, b.holes, roofY - 0.05);
    barrelRoof(mb, b.outer, roofY, riseM, roof.mat);
  } else if (roof.type === 'dome') {
    mb.polygon('roof|#9da29c', b.outer, b.holes, roofY - 0.05);
    domeRoof(mb, b.outer, roofY, riseM, roof.mat);
  } else {
    mb.polygon(roof.mat || 'roof|#a6a8a1', b.outer, b.holes, roofY);
    for (const extra of b.extraOuter || []) mb.polygon(roof.mat || 'roof|#a6a8a1', extra, [], roofY);
    if (roof.green) {
      const c = b.c, inset = b.outer.map(([x, n]) => [c[0] + (x - c[0]) * 0.8, c[1] + (n - c[1]) * 0.8]);
      if (inset.every((p) => pointInRing(p, b.outer))) mb.polygon('grass|#b7cf9a', inset, [], roofY + 0.25);
    }
    const items = roofPitches.length ? (roof.items || []).filter((x) => x !== 'condensers') : (roof.items || []);
    roofItems(mb, b, b.outer, roofY, items, r);
  }

  return roofY;
}

function specialGreenRoof(b, mb) {
  const h = b.h;
  for (const ring of [b.outer, ...(b.holes || [])]) {
    for (let i = 0; i < ring.length; i++) {
      const E = edgeFrame(ring[i], ring[(i + 1) % ring.length]);
      if (E.L < 0.05) continue;
      rect(mb, 'concrete_tile|#b9b7af', E, 0, E.L, 0, h);
      fbox(mb, 'paint|#e9e8e3', E, -0.05, E.L + 0.05, h, h + 0.12, -0.08, 0.3);
    }
  }
  mb.polygon('grass|#c3d6a3', b.outer, b.holes, h);
  const B = obb(b.outer);
  for (const k of [-0.5, 0, 0.5]) {
    const x = B.cx + B.ux * B.hw * k, n = B.cy + B.uy * B.hw * k;
    if (pointInRing([x, n], b.outer)) {
      mb.box('glass', x, h, -n, 3.4, 0.7, 2.0, B.angle);
      mb.box('frame|#bcc3c5', x, h + 0.7, -n, 3.6, 0.08, 2.2, B.angle);
    }
  }
  return h;
}

function specialStage(b, mb) {
  const B = obb(b.outer), plat = 1.0, colH = 3.4;
  mb.polygon('concrete_tile|#c9c3b5', b.outer, [], plat);
  for (let i = 0; i < b.outer.length; i++) {
    const E = edgeFrame(b.outer[i], b.outer[(i + 1) % b.outer.length]);
    rect(mb, 'concrete_tile|#a9a398', E, 0, E.L, 0, plat);
  }
  for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = B.cx + B.ux * a * (B.hw - 0.4) - B.uy * c * (B.hh - 0.4);
    const n = B.cy + B.uy * a * (B.hw - 0.4) + B.ux * c * (B.hh - 0.4);
    mb.box('paint|#efeee9', x, plat, -n, 0.45, colH, 0.45, B.angle);
  }
  mb.box('paint|#e6e5df', B.cx, plat + colH, -B.cy, B.hw * 2 + 1.2, 0.35, B.hh * 2 + 1.0, B.angle);
  mb.box('roof|#9fa39b', B.cx, plat + colH + 0.35, -B.cy, B.hw * 2 + 1.0, 0.05, B.hh * 2 + 0.8, B.angle);
  return plat + colH + 0.4;
}

/* ------------------------------------------------------------------ */
/* context buildings: real footprints and heights, textured facades    */
/* ------------------------------------------------------------------ */
export function contextStyle(b) {
  const ty = b.type;
  if (['apartments', 'residential', 'house', 'dormitory'].includes(ty)) return 'ctx_apartment';
  if (['commercial', 'office', 'government', 'courthouse', 'retail', 'hotel'].includes(ty)) return 'ctx_office';
  if (['school', 'university', 'kindergarten', 'college', 'civic', 'public'].includes(ty)) return 'ctx_school';
  return ['ctx_school', 'ctx_apartment', 'ctx_office'][hashStr(b.id) % 3];
}

export function contextVariant(b) {
  const h = hashStr(b.id);
  const ty = b.type;
  if (b.historic) return 3;
  if (['courthouse', 'civic', 'government', 'public', 'school', 'university', 'college'].includes(ty)) return [5, 2, 0][h % 3];
  if (['commercial', 'office', 'retail', 'hotel'].includes(ty)) return [2, 4, 0][h % 3];
  if (['house', 'residential', 'apartments', 'dormitory'].includes(ty)) return [0, 1, 3, 0][h % 4];
  return [0, 1, 2, 3, 5][h % 5];
}

export function buildContext(list, mb) {
  for (const b of list) {
    mb.yOff = b.ground || 0;
    const vi = contextVariant(b);
    const fh = 3.3;
    const parapet = Math.min(1.0, b.h * 0.15), roofY = b.h - parapet, y0 = b.minH || 0;
    const r = rng(hashStr(b.id) + 3);
    const wallTint = ['#e9e6dd', '#d8cbb2', '#c9cdd1', '#b46a52', '#a9b7bf', '#efefe9'][vi];
    for (const ring of [b.outer, ...(b.holes || []), ...(b.extraOuter || [])]) {
      let u0 = r() * 3;
      for (let i = 0; i < ring.length; i++) {
        const E = edgeFrame(ring[i], ring[(i + 1) % ring.length]);
        if (E.L < 0.05) continue;
        const facade = roofY - y0 > 2.6 && E.L > 2.2 ? `ctx${vi}|${fh}` : `paint|${wallTint}`;
        rect(mb, facade, E, 0, E.L, y0, roofY, 0, u0);
        rect(mb, `paint|${wallTint}`, E, 0, E.L, roofY, b.h, 0, u0);
        if (b.h - y0 > 4) rect(mb, `paint|${wallTint}`, E, 0, E.L, roofY, b.h, 0.18, u0, true);
        u0 += E.L;
      }
    }
    mb.polygon(['roof_tile|#d4b4a0', 'roof|#b5b8b0*1.2', 'roof|#9fb3a6*1.2', 'roof|#c2c3bd*1.15'][Math.floor(r() * 4)], b.outer, b.holes, roofY);
    if (y0 > 0.1) mb.polygon(`paint|${wallTint}`, b.outer, b.holes, y0, false);
    const area = Math.abs(ringArea(b.outer));
    if (b.levels >= 4 && area > 120 && b.h > 12) roofItems(mb, b, b.outer, roofY, r() < 0.75 ? ['stair', 'tanks'] : ['stair', 'condensers'], r);
  }
}

/* ------------------------------------------------------------------ */
export function materialFor(key) {
  if (key.startsWith('ctx')) {
    const [v, fh] = key.slice(3).split('|');
    return contextFacadeMaterial(+v, +fh);
  }
  if (key === 'acfront') return acFrontMaterial();
  if (key === 'blind') return getMaterial('paint|#dcd8cc');
  if (key.startsWith('name:')) return namePlate(key.slice(5));
  if (key === 'curtain') return getMaterial('paint|#c9b79a');
  if (key === 'acbody') return getMaterial('paint|#dfe0dd');
  return getMaterial(key);
}

/** Invisible footprint prism used only for click-picking a building out of the merged meshes. */
const pickMat = new THREE.MeshBasicMaterial({ visible: false });
export function pickProxy(b, top) {
  const shape = new THREE.Shape(b.outer.map(([x, n]) => new THREE.Vector2(x, n)));
  for (const h of b.holes || []) shape.holes.push(new THREE.Path(h.map(([x, n]) => new THREE.Vector2(x, n))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1, top), bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, pickMat);
  m.userData.building = b;
  return m;
}

const plates = new Map();
function namePlate(text) {
  if (plates.has(text)) return plates.get(text);
  const n = [...text].length;
  const map = canvasTexture(160 * n + 96, 160, (g, w, h) => {
    g.fillStyle = '#f3f1ea'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#7a5a2e';
    g.font = 'bold ' + Math.round(h * 0.68) + 'px "Noto Serif TC","PMingLiU","Songti TC",serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h * 0.54);
  });
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.2 });
  plates.set(text, m);
  return m;
}
