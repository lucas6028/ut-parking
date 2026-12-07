import * as THREE from 'three';
import { H } from './terrain.js';

/**
 * Collects triangles per material key and turns them into one merged mesh per key.
 * All UVs are in metres unless a face asks for unit UVs, so tiled PBR textures keep real scale.
 * Coordinates: x = east, y = up, z = south (2D map point [x, n] -> 3D [x, y, -n]).
 */
export class MeshBuilder {
  constructor({ drape = false } = {}) {
    this.parts = new Map();
    this.drape = drape;  // add terrain height per vertex (ground-hugging layers)
    this.yOff = 0;       // constant lift (a building sits on the lowest ground under its footprint)
  }

  _push(p, x, y, z) {
    p.pos.push(x, y + this.yOff + (this.drape ? H(x, -z) : 0), z);
  }

  _p(key) {
    let p = this.parts.get(key);
    if (!p) { p = { pos: [], nor: [], uv: [] }; this.parts.set(key, p); }
    return p;
  }

  /** Quad a-b-c-d counter-clockwise seen from the front; n = outward normal; uv per corner. */
  quad(key, a, b, c, d, n, ua, ub, uc, ud) {
    const p = this._p(key);
    for (const v of [a, b, c, a, c, d]) this._push(p, v[0], v[1], v[2]);
    for (let i = 0; i < 6; i++) p.nor.push(n[0], n[1], n[2]);
    p.uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud);
  }

  /** Quad from 4 corners in perimeter order; winding is fixed automatically to face normal n. */
  quadN(key, pts, n, uvs) {
    const [a, b, c] = pts;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0) this.quad(key, pts[0], pts[1], pts[2], pts[3], n, uvs[0], uvs[1], uvs[2], uvs[3]);
    else this.quad(key, pts[0], pts[3], pts[2], pts[1], n, uvs[0], uvs[3], uvs[2], uvs[1]);
  }

  /** Append a (possibly indexed) BufferGeometry transformed by a Matrix4. */
  addGeometry(key, geometry, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const p = this._p(key);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      this._push(p, v.x, v.y, v.z); p.nor.push(n.x, n.y, n.z);
      if (uv) p.uv.push(uv.getX(i), uv.getY(i)); else p.uv.push(0, 0);
    }
  }

  tri(key, a, b, c, n, ua, ub, uc) {
    const p = this._p(key);
    for (const v of [a, b, c]) this._push(p, v[0], v[1], v[2]);
    for (let i = 0; i < 3; i++) p.nor.push(n[0], n[1], n[2]);
    p.uv.push(...ua, ...ub, ...uc);
  }

  /**
   * Oriented box from corner o spanned by edge vectors u, v, w (right-handed: u x v = w direction).
   * unitUV: every face gets 0..1 UVs (for decals like AC grilles); otherwise metres.
   * skip: set of face names to omit ('px','nx','py','ny','pz','nz' relative to u,v,w).
   */
  obox(key, o, u, v, w, { unitUV = false, skip = null } = {}) {
    const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (cr[0] * w[0] + cr[1] * w[1] + cr[2] * w[2] < 0) { o = addv(o, w); w = neg(w); } // keep (u, v, w) right-handed
    const add = (x, y) => [o[0] + x[0] + y[0], o[1] + x[1] + y[1], o[2] + x[2] + y[2]];
    const z = [0, 0, 0];
    const lu = len(u), lv = len(v), lw = len(w);
    const nu = scale(u, 1 / lu), nv = scale(v, 1 / lv), nw = scale(w, 1 / lw);
    const faces = [
      // name, origin offset, span1, span2, normal, lengths
      ['nw', z, v, u, neg(nw), lv, lu],
      ['pw', w, u, v, nw, lu, lv],
      ['nv', z, u, w, neg(nv), lu, lw],
      ['pv', v, w, u, nv, lw, lu],
      ['nu', z, w, v, neg(nu), lw, lv],
      ['pu', u, v, w, nu, lv, lw],
    ];
    for (const [name, off, s1, s2, n, l1, l2] of faces) {
      if (skip && skip.has(name)) continue;
      const b0 = add(off, z), b1 = add(off, s1), b2 = add(off, addv(s1, s2)), b3 = add(off, s2);
      const fix = (pt) => [pt[0], pt[1], pt[2]];
      const U = unitUV ? [1, 1] : [l1, l2];
      this.quad(key, fix(b0), fix(b1), fix(b2), fix(b3), n, [0, 0], [U[0], 0], [U[0], U[1]], [0, U[1]]);
    }
  }

  /** Axis-aligned-in-plan box centred at (cx, *, cz), bottom at y0, rotated by yaw about Y. */
  box(key, cx, y0, cz, sx, sy, sz, yaw = 0, opts) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const u = [sx * c, 0, -sx * s];
    const w = [sz * s, 0, sz * c];
    const o = [cx - u[0] / 2 - w[0] / 2, y0, cz - u[2] / 2 - w[2] / 2];
    this.obox(key, o, u, [0, sy, 0], w, opts);
  }

  /** Horizontal polygon (2D map rings, CCW outer) at height y, facing up (or down). UV = world metres. */
  polygon(key, outer, holes = [], y = 0, up = true) {
    const contour = outer.map(([x, n]) => new THREE.Vector2(x, n));
    const hs = holes.map((h) => h.map(([x, n]) => new THREE.Vector2(x, n)));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, hs); } catch (e) { return; }
    const all = contour.concat(...hs);
    const p = this._p(key);
    const nrm = up ? [0, 1, 0] : [0, -1, 0];
    const maxEdge = this.drape ? 5 : Infinity;
    const emit = (a, b, c, depth) => {
      // draped layers: split long triangles so the surface follows the terrain
      const lab = Math.hypot(a.x - b.x, a.y - b.y), lbc = Math.hypot(b.x - c.x, b.y - c.y), lca = Math.hypot(c.x - a.x, c.y - a.y);
      const L = Math.max(lab, lbc, lca);
      if (L > maxEdge && depth < 24) {
        const mid = (u, v) => new THREE.Vector2((u.x + v.x) / 2, (u.y + v.y) / 2);
        if (L === lab) { const m = mid(a, b); emit(a, m, c, depth + 1); emit(m, b, c, depth + 1); }
        else if (L === lbc) { const m = mid(b, c); emit(a, b, m, depth + 1); emit(a, m, c, depth + 1); }
        else { const m = mid(c, a); emit(a, b, m, depth + 1); emit(m, b, c, depth + 1); }
        return;
      }
      for (const v of [a, b, c]) {
        this._push(p, v.x, y, -v.y);
        p.nor.push(...nrm);
        p.uv.push(v.x, v.y);
      }
    };
    for (const t of tris) {
      let [i0, i1, i2] = t;
      const a = all[i0], b = all[i1], c = all[i2];
      // 3D is (x, y, -north); the triangle faces +y when its map-plane winding is CCW
      const ccw = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) > 0;
      if (ccw !== up) [i1, i2] = [i2, i1];
      emit(all[i0], all[i1], all[i2], 0);
    }
  }

  /** Vertical wall quad along 2D segment a->b (outward normal on the right of travel for CCW rings). */
  wall(key, a, b, y0, y1, { u0 = 0, offset = 0, flip = false } = {}) {
    const dx = b[0] - a[0], dn = b[1] - a[1];
    const L = Math.hypot(dx, dn);
    if (L < 1e-4) return;
    const nx = dn / L, nn = -dx / L; // right-hand normal in map coords
    const ox = nx * offset, on = nn * offset;
    const A = [a[0] + ox, a[1] + on], B = [b[0] + ox, b[1] + on];
    let n3 = [nx, 0, -nn];
    let p0 = [A[0], y0, -A[1]], p1 = [B[0], y0, -B[1]], p2 = [B[0], y1, -B[1]], p3 = [A[0], y1, -A[1]];
    if (flip) { n3 = neg(n3); [p0, p1, p2, p3] = [p1, p0, p3, p2]; }
    this.quad(key, p0, p1, p2, p3, n3, [u0, y0], [u0 + L, y0], [u0 + L, y1], [u0, y1]);
  }

  /** Make a THREE.Group with one mesh per material key. materials: key -> THREE.Material */
  build(materials, { castShadow = true, receiveShadow = true, name = '' } = {}) {
    const g = new THREE.Group();
    g.name = name;
    for (const [key, p] of this.parts) {
      if (!p.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
      if (this.drape) geo.computeVertexNormals(); // faces tilt with the terrain
      geo.computeBoundingSphere();
      const mat = materials(key);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadow && !mat.userData.noShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.name = key;
      g.add(mesh);
    }
    return g;
  }

  triangleCount() {
    let n = 0;
    for (const p of this.parts.values()) n += p.pos.length / 9;
    return n;
  }
}

export const len = (v) => Math.hypot(v[0], v[1], v[2]);
export const scale = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
export const neg = (v) => [-v[0], -v[1], -v[2]];
export const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Signed area of a 2D ring (positive = CCW). */
export function ringArea(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function pointInRing([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Oriented bounding box of a ring by testing each edge direction. Returns {cx, cy, ux, uy, hw, hh, angle}. */
export function obb(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-3 || (L < 1 && best)) continue; // tiny edges only matter for tiny outlines
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of ring) {
      const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) {
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      best = { area, ux, uy, hw: (maxU - minU) / 2, hh: (maxV - minV) / 2, cx: cu * ux - cv * uy, cy: cu * uy + cv * ux };
    }
  }
  if (best.hw < best.hh) { // make u the long axis
    best = { ...best, ux: -best.uy, uy: best.ux, hw: best.hh, hh: best.hw };
  }
  best.angle = Math.atan2(best.uy, best.ux);
  return best;
}

/** Deterministic PRNG so the scene is identical on every load. */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
