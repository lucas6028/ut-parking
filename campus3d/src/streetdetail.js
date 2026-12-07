import * as THREE from 'three';
import { MeshBuilder, pointInRing } from './meshbuilder.js';
import { getMaterial, canvasTexture } from './materials.js';
import { roadWidth } from './ground.js';
import { H } from './terrain.js';

/**
 * Taipei street details:
 *  - blue street-name signs at junction corners (names from OSM),
 *  - car stop lines and scooter waiting boxes (機車停等區) before zebra crossings near signalised junctions.
 */
const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link']);
const signMats = new Map();

function nameSign(name) {
  if (signMats.has(name)) return signMats.get(name);
  const map = canvasTexture(512, 160, (g, w, h) => {
    g.fillStyle = '#1d4f91'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold ' + Math.round(h * 0.42) + 'px "Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif';
    g.fillText(name, w / 2, h * 0.42);
    g.font = Math.round(h * 0.16) + 'px Arial, sans-serif';
    g.fillText(romanise(name), w / 2, h * 0.76);
  });
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.45, metalness: 0.1 });
  signMats.set(name, m);
  return m;
}

// minimal Hanyu-pinyin style names for the streets in the two scenes (others fall back to blank)
const ROMAN = {
  '愛國西路': 'Aiguo W. Rd.', '重慶南路一段': 'Sec. 1, Chongqing S. Rd.', '重慶南路二段': 'Sec. 2, Chongqing S. Rd.',
  '公園路': 'Gongyuan Rd.', '博愛路': 'Bo’ai Rd.', '中山南路': 'Zhongshan S. Rd.', '貴陽街一段': 'Sec. 1, Guiyang St.',
  '寶慶路': 'Baoqing Rd.', '延平南路': 'Yanping S. Rd.', '南海路': 'Nanhai Rd.', '凱達格蘭大道': 'Ketagalan Blvd.',
  '忠誠路二段': 'Sec. 2, Zhongcheng Rd.', '士東路': 'Shidong Rd.', '東山路': 'Dongshan Rd.', '天母東路': 'Tianmu E. Rd.',
  '忠誠路二段207巷': 'Ln. 207, Sec. 2, Zhongcheng Rd.', '士東路299巷': 'Ln. 299, Shidong Rd.', '中山北路七段': 'Sec. 7, Zhongshan N. Rd.',
};
function romanise(n) { return ROMAN[n] || ''; }

function walkSegments(pts) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > 1e-3) out.push({ a, b, L, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
  }
  return out;
}

export function buildStreetDetail(data) {
  const group = new THREE.Group();
  group.name = 'street-detail';
  const mb = new MeshBuilder({ drape: true });
  const roads = data.roads.filter((r) => MAJOR.has(r.cls) || r.cls === 'residential' || r.cls === 'unclassified');
  const buildings = data.buildings.map((b) => b.outer);
  const campusDist = (p) => Math.min(...data.campusRings.map((ring) => ring.reduce((m, q) => Math.min(m, Math.hypot(q[0] - p[0], q[1] - p[1])), Infinity)));

  // junctions: shared vertices between differently named roads
  const nodes = new Map();
  for (const r of roads) {
    if (!r.name) continue;
    r.pts.forEach((p, i) => {
      const k = `${Math.round(p[0])}_${Math.round(p[1])}`;
      const e = nodes.get(k) || { p, roads: new Map() };
      const nb = r.pts[i + 1] || r.pts[i - 1];
      const dir = i + 1 < r.pts.length ? [nb[0] - p[0], nb[1] - p[1]] : [p[0] - nb[0], p[1] - nb[1]];
      const L = Math.hypot(dir[0], dir[1]) || 1;
      if (!e.roads.has(r.name)) e.roads.set(r.name, { dir: [dir[0] / L, dir[1] / L], w: roadWidth(r) });
      nodes.set(k, e);
    });
  }
  const placed = [];
  for (const j of nodes.values()) {
    if (j.roads.size < 2 || campusDist(j.p) > 160) continue;
    if (placed.some((q) => Math.hypot(q[0] - j.p[0], q[1] - j.p[1]) < 25)) continue;
    placed.push(j.p);
    const list = [...j.roads.entries()];
    const wMax = Math.max(...list.map(([, v]) => v.w));
    // one pole on a corner, carrying a sign for each street, each sign parallel to its street
    const [, r0] = list[0];
    const n0 = [-r0.dir[1], r0.dir[0]];
    const corner = [j.p[0] + n0[0] * (r0.w / 2 + 1.4) + r0.dir[0] * (wMax / 2 + 2.5), j.p[1] + n0[1] * (r0.w / 2 + 1.4) + r0.dir[1] * (wMax / 2 + 2.5)];
    if (buildings.some((ring) => pointInRing(corner, ring))) continue;
    mb.addGeometry('frame|#7c858b', new THREE.CylinderGeometry(0.06, 0.07, 4.2, 8), new THREE.Matrix4().makeTranslation(corner[0], 2.1, -corner[1]));
    list.slice(0, 2).forEach(([name, rd], k) => {
      const yaw = Math.atan2(rd.dir[1], rd.dir[0]);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.04), nameSign(name));
      sign.position.set(corner[0], H(corner[0], corner[1]) + 3.55 + k * 0.6, -corner[1]);
      sign.rotation.y = yaw;
      sign.castShadow = true;
      group.add(sign);
    });
  }

  // stop lines + scooter waiting boxes before crossings that sit near signals
  const signals = data.points.filter((p) => p.kind === 'traffic_signals');
  for (const c of data.points) {
    if (c.kind !== 'crossing' || !signals.some((s) => Math.hypot(s.p[0] - c.p[0], s.p[1] - c.p[1]) < 30)) continue;
    let best = null;
    for (const r of roads) for (const s of walkSegments(r.pts)) {
      const t = Math.max(0, Math.min(s.L, (c.p[0] - s.a[0]) * s.dir[0] + (c.p[1] - s.a[1]) * s.dir[1]));
      const q = [s.a[0] + s.dir[0] * t, s.a[1] + s.dir[1] * t];
      const d = Math.hypot(c.p[0] - q[0], c.p[1] - q[1]);
      if (d < 1.5 && (!best || d < best.d)) best = { d, q, dir: s.dir, w: roadWidth(r), oneway: r.oneway === 'yes', major: MAJOR.has(r.cls) };
    }
    if (!best || !best.major) continue;
    const { q, dir, w } = best;
    const n = [-dir[1], dir[0]];
    const sides = best.oneway ? [[-1, -w / 2, w / 2]] : [[-1, -w / 2, 0], [1, 0, w / 2]];
    for (const [sgn, l0, l1] of sides) {
      // traffic on the right: vehicles travelling +dir use the -n half and stop before the zebra
      const along = (a) => -sgn * a;
      const P = (a, l) => [q[0] + dir[0] * along(a) + n[0] * l, q[1] + dir[1] * along(a) + n[1] * l];
      const stripe = (a0, a1, la, lb) => {
        const pts = [P(a0, la), P(a1, la), P(a1, lb), P(a0, lb)].map((p) => [p[0], 0.145, -p[1]]);
        mb.quadN('paint|#f4f4f0', pts, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      };
      const inner = sgn < 0 ? l1 - 0.3 : l0 + 0.3, outer = sgn < 0 ? l0 + 0.4 : l1 - 0.4;
      const lo = Math.min(inner, outer), hi = Math.max(inner, outer);
      stripe(7.4, 7.8, lo, hi);              // car stop line
      stripe(2.6, 2.75, lo, hi);             // front of the scooter box
      stripe(2.6, 7.4, lo, lo + 0.15);       // box sides
      stripe(2.6, 7.4, hi - 0.15, hi);
      // scooter pictogram (simplified) in the box
      const m = P(5.0, (lo + hi) / 2);
      const yaw = Math.atan2(dir[1] * -sgn, dir[0] * -sgn);
      mb.box('paint|#f4f4f0', m[0], 0.14, -m[1], 1.2, 0.012, 0.18, yaw);
      for (const k of [-0.55, 0.55]) {
        const wpt = [m[0] + Math.cos(yaw) * k, m[1] + Math.sin(yaw) * k];
        const ring = Array.from({ length: 12 }, (_, i) => [wpt[0] + Math.cos((i / 12) * Math.PI * 2) * 0.28, wpt[1] + Math.sin((i / 12) * Math.PI * 2) * 0.28]);
        const hole = Array.from({ length: 12 }, (_, i) => [wpt[0] + Math.cos((-i / 12) * Math.PI * 2) * 0.18, wpt[1] + Math.sin((-i / 12) * Math.PI * 2) * 0.18]);
        mb.polygon('paint|#f4f4f0', ring, [hole], 0.15);
      }
    }
  }
  group.add(mb.build((k) => getMaterial(k), { name: 'street-marks', castShadow: true }));
  return group;
}
