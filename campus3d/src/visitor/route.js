/**
 * The 天母 visitor arrival route: 忠誠路二段 (northbound) → right into 207巷 → right into the car-park
 * driveway → barrier gate → one stall in the campus car park.
 *
 * Pure geometry in local metres [x east, n north] (same frame as public/data/tianmu.json); no three.js and no
 * fetch, so the application page can import the step list without loading the 3D scene.
 *
 * Sources:
 *  - road centrelines: OSM ways w35837759 (忠誠路二段 east carriageway, oneway northbound, 4 lanes),
 *    w135884375 (忠誠路二段207巷), w824880498 (driveway), w1229700632 (parking aisle loop); signals at the
 *    207巷 junction: OSM traffic_signals nodes on both carriageways;
 *  - entrance: the school's「天母校區交通路線及位置圖」(請從忠誠路2段207巷進入) and Google Street View
 *    (2025-03) at the driveway, which shows an entry lane and an exit lane split by an island with barrier arms.
 * Lane offsets, the gate layout and the chosen stall are estimates.
 */
import { stallsAlong } from '../parking.js';

const ZHONGCHENG_NB = [[-250.03, 35.6], [-223.45, 73.16], [-189.49, 122.59], [-164.66, 161.79], [-158.96, 171.21], [-154.7, 179.64]];
const LANE_207 = [[-154.7, 179.64], [-144.82, 175.67], [-138.43, 173.53], [-17.94, 173.02]];
const DRIVEWAY = [[-17.94, 173.02], [-17.74, 164.98], [-17.64, 162.09], [-17.55, 151.22]];
const WEST_AISLE = [[-17.55, 151.22], [-17.29, 101.56]];

/** Driving-line offsets to the right of each centreline (m). */
const OFF = { zhongcheng: 3.6, lane207: 1.5, entry: 1.9 };
const TARGET_K = 4; // fifth stall from the north end of the west aisle, east side

/** Barrier gate layout (estimated by eye from Street View 2025-03; positions in local metres). */
export const GATE = {
  roadId: 'w824880498',
  roadWidth: 7.0,            // entry lane + island + exit lane (OSM has no width; default would be 4.5 m)
  islandX: -17.6,            // driveway centreline
  islandN: [156.5, 163.3],   // island from just inside the footway to ~7 m into the site
  islandW: 1.0,
  entryLaneX: -19.5,         // southbound (into the site), west of the island
  exitLaneX: -15.7,          // northbound (out), east of the island
  entryArmN: 158.0,          // entry arm pivots on the island and spans the entry lane to the west
  exitArmN: 160.5,           // exit arm spans the exit lane to the east
  armLen: 2.9,
  stopN: 161.5,              // car centre while waiting: front bumper ~1.2 m before the entry arm
  crossingN: 164.98,         // OSM footway crossing over the driveway
  gymEastX: -23.1,           // 體育館 east wall (OSM w262941451)
};

export const ENTRANCE = {
  name: '忠誠路二段 207 巷停車場入口',
  where: '體育館東側',
  sources: [
    '學校「天母校區交通路線及位置圖」：請從忠誠路 2 段 207 巷進入',
    'Google 街景（2025 年 3 月）：入口有進、出兩條車道與柵欄',
  ],
};

/* ------------------------------------------------------------------ */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const norm = (v) => { const L = Math.hypot(v[0], v[1]); return [v[0] / L, v[1] / L]; };
const rightN = (a, b) => { const d = norm(sub(b, a)); return [d[1], -d[0]]; };

/** Offset a polyline to the right of travel by off metres (mitred joints). */
function offsetLine(pts, off) {
  return pts.map((p, i) => {
    const n1 = i > 0 ? rightN(pts[i - 1], p) : null;
    const n2 = i < pts.length - 1 ? rightN(p, pts[i + 1]) : null;
    if (n1 && n2) {
      const m = norm([n1[0] + n2[0], n1[1] + n2[1]]);
      const k = off / Math.max(0.3, m[0] * n1[0] + m[1] * n1[1]);
      return [p[0] + m[0] * k, p[1] + m[1] * k];
    }
    const nn = n1 || n2;
    return [p[0] + nn[0] * off, p[1] + nn[1] * off];
  });
}

/** Intersection of the infinite lines a1-a2 and b1-b2. */
function intersect(a1, a2, b1, b2) {
  const d1 = sub(a2, a1), d2 = sub(b2, b1);
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b1[0] - a1[0]) * d2[1] - (b1[1] - a1[1]) * d2[0]) / den;
  return [a1[0] + d1[0] * t, a1[1] + d1[1] * t];
}

/** Join two driving lines at the crossing point of the last segment of a and the first segment of b. */
function joinAtCorner(a, b) {
  const x = intersect(a[a.length - 2], a[a.length - 1], b[0], b[1]);
  return [...a.slice(0, -1), x, ...b.slice(1)];
}

function pointAlong(pts, t) {
  for (let i = 0; i < pts.length - 1; i++) {
    const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (t <= L || i === pts.length - 2) {
      const f = t / L;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    }
    t -= L;
  }
  return pts[pts.length - 1];
}

/**
 * Round every interior vertex with a circular arc. radius(i) gives the wanted radius at vertex i; when two
 * neighbouring arcs need more than the segment between them, both are shrunk in proportion.
 * Returns dense samples every ds metres with the vertex index each arc belongs to.
 */
function filletAndSample(pts, radius, ds = 0.5) {
  const N = pts.length;
  const dir = [], len = [];
  for (let i = 0; i < N - 1; i++) { const d = sub(pts[i + 1], pts[i]); len.push(Math.hypot(d[0], d[1])); dir.push(norm(d)); }
  const theta = new Array(N).fill(0), T = new Array(N).fill(0);
  for (let i = 1; i < N - 1; i++) {
    const c = Math.max(-1, Math.min(1, dir[i - 1][0] * dir[i][0] + dir[i - 1][1] * dir[i][1]));
    theta[i] = Math.acos(c);
    T[i] = theta[i] > 1e-4 ? radius(i) * Math.tan(theta[i] / 2) : 0;
  }
  for (let i = 0; i < N - 1; i++) {
    const need = T[i] + T[i + 1];
    if (need > len[i] * 0.98) { const f = (len[i] * 0.98) / need; T[i] *= f; T[i + 1] *= f; }
  }
  // build a list of pieces: straight (a→b) or arc (centre, r, a0, sweep)
  const pieces = [];
  let cur = pts[0];
  for (let i = 1; i < N; i++) {
    const inDir = dir[i - 1];
    const p = pts[i];
    const enter = [p[0] - inDir[0] * T[i], p[1] - inDir[1] * T[i]];
    pieces.push({ kind: 'line', a: cur, b: enter, vertex: -1 });
    if (i < N - 1 && T[i] > 1e-6) {
      const outDir = dir[i];
      const exit = [p[0] + outDir[0] * T[i], p[1] + outDir[1] * T[i]];
      const r = T[i] / Math.tan(theta[i] / 2);
      const turn = Math.sign(inDir[0] * outDir[1] - inDir[1] * outDir[0]); // +1 left, -1 right
      const nrm = [-inDir[1] * turn, inDir[0] * turn];
      const centre = [enter[0] + nrm[0] * r, enter[1] + nrm[1] * r];
      const a0 = Math.atan2(enter[1] - centre[1], enter[0] - centre[0]);
      pieces.push({ kind: 'arc', centre, r, a0, sweep: theta[i] * turn, vertex: i, a: enter, b: exit });
      cur = exit;
    } else cur = enter;
  }
  const samples = [];
  let s = 0;
  const push = (x, n, yaw, vertex) => {
    const last = samples[samples.length - 1];
    if (last) {
      const d = Math.hypot(x - last.x, n - last.n);
      if (d < 1e-6) return;
      s += d;
    }
    samples.push({ s, x, n, yaw, vertex });
  };
  for (const pc of pieces) {
    if (pc.kind === 'line') {
      const d = sub(pc.b, pc.a), L = Math.hypot(d[0], d[1]);
      if (L < 1e-6) continue;
      const yaw = Math.atan2(d[1], d[0]);
      const steps = Math.max(1, Math.ceil(L / ds));
      for (let k = samples.length ? 1 : 0; k <= steps; k++) push(pc.a[0] + (d[0] * k) / steps, pc.a[1] + (d[1] * k) / steps, yaw, -1);
    } else {
      const L = Math.abs(pc.sweep) * pc.r;
      const steps = Math.max(2, Math.ceil(L / ds));
      for (let k = 1; k <= steps; k++) {
        const a = pc.a0 + (pc.sweep * k) / steps;
        const x = pc.centre[0] + Math.cos(a) * pc.r, n = pc.centre[1] + Math.sin(a) * pc.r;
        push(x, n, a + Math.sign(pc.sweep) * Math.PI / 2, pc.vertex);
      }
    }
  }
  return samples;
}

/* ------------------------------------------------------------------ */
let cached = null;

/**
 * The arrival route as dense samples {s, x, n, yaw, v, t} (s = metres along the route, yaw = heading as
 * atan2 in the x-n plane, v = preview speed in m/s, t = seconds from the start, not counting the gate wait).
 */
export function buildRoute() {
  if (cached) return cached;
  // target stall: from the same generator the scene uses for this car park
  const stall = stallsAlong(WEST_AISLE[0], WEST_AISLE[1], [1]).find((st) => st.k === TARGET_K);
  const tK = 4 + 2.5 * TARGET_K;
  const aisleAtStall = pointAlong(WEST_AISLE, tK);
  const aisleMerge = pointAlong(WEST_AISLE, 6);

  const legA = offsetLine(ZHONGCHENG_NB, OFF.zhongcheng);
  const legB = offsetLine(LANE_207, OFF.lane207);
  const legC = offsetLine(DRIVEWAY, OFF.entry);
  let line = joinAtCorner(legA, legB);
  const cornerJunction = legA.length - 1;            // index of the 207巷 turn vertex
  line = joinAtCorner(line, legC);
  const cornerDriveway = legA.length + legB.length - 2;
  line = [...line, aisleMerge, aisleAtStall, stall.c];
  const cornerStall = line.length - 2;

  const R = (i) => (i === cornerJunction ? 8 : i === cornerDriveway ? 4.5 : i === cornerStall ? 4.6 : i >= cornerDriveway ? 6 : 15);
  const samples = filletAndSample(line, R);

  const arcRange = (vi) => {
    const idx = samples.map((p, i) => (p.vertex === vi ? i : -1)).filter((i) => i >= 0);
    return [samples[idx[0]].s, samples[idx[idx.length - 1]].s];
  };
  const arcJ = arcRange(cornerJunction), arcD = arcRange(cornerDriveway), arcS = arcRange(cornerStall);
  const iGate = samples.findIndex((p) => p.s > arcD[1] && p.n <= GATE.stopN);
  const sGate = samples[iGate].s;

  // speed profile: limits per stretch, then accel/decel passes
  const L = samples[samples.length - 1].s;
  const vmax = (p) => {
    if (p.s <= arcJ[1] + 2 && p.s >= arcJ[0] - 2) return 5;
    if (p.s < arcJ[0]) return 12;
    if (p.s < arcD[0] - 2) return 7;
    if (p.s <= arcD[1]) return 2.8;
    if (p.s <= sGate) return 2.5;
    if (p.s >= arcS[0] - 1) return 1.6;
    return 3;
  };
  const ACC = 1.8, DEC = 2.2;
  const v = samples.map(vmax);
  v[0] = 8; v[iGate] = 0; v[v.length - 1] = 0;
  for (let i = 1; i < v.length; i++) {
    const ds = samples[i].s - samples[i - 1].s;
    v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * ACC * ds));
  }
  for (let i = v.length - 2; i >= 0; i--) {
    const ds = samples[i + 1].s - samples[i].s;
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * DEC * ds));
  }
  let t = 0;
  samples.forEach((p, i) => {
    if (i) t += (p.s - samples[i - 1].s) / Math.max(0.4, (v[i] + v[i - 1]) / 2);
    p.v = v[i];
    p.t = t;
  });

  cached = {
    samples,
    length: L,
    duration: t,
    sGate,
    tGate: samples[iGate].t,
    arcs: { junction: arcJ, driveway: arcD, stall: arcS },
    target: { c: stall.c, yaw: stall.yaw, corners: stall.corners },
    steps: [
      { id: 'approach', s0: 0 },
      { id: 'turn207', s0: Math.max(0, arcJ[0] - 35) },
      { id: 'lane207', s0: arcJ[1] + 8 },
      { id: 'gate', s0: arcD[0] - 25 },
      { id: 'park', s0: sGate + 0.5 },
    ],
  };
  return cached;
}

/** Index of the last sample at or before s. */
function indexAt(samples, key, value) {
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (samples[mid][key] <= value) lo = mid; else hi = mid - 1; }
  return lo;
}

/** Interpolated position and heading at distance s along the route. */
export function poseAt(route, s) {
  const S = route.samples;
  s = Math.max(0, Math.min(route.length, s));
  const i = indexAt(S, 's', s), j = Math.min(S.length - 1, i + 1);
  const f = S[j].s > S[i].s ? (s - S[i].s) / (S[j].s - S[i].s) : 0;
  let dy = S[j].yaw - S[i].yaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  return { s, x: S[i].x + (S[j].x - S[i].x) * f, n: S[i].n + (S[j].n - S[i].n) * f, yaw: S[i].yaw + dy * f };
}

/** Distance along the route reached after t seconds of driving (gate wait excluded). */
export function sAtTime(route, t) {
  const S = route.samples;
  t = Math.max(0, Math.min(route.duration, t));
  const i = indexAt(S, 't', t), j = Math.min(S.length - 1, i + 1);
  const f = S[j].t > S[i].t ? (t - S[i].t) / (S[j].t - S[i].t) : 0;
  return S[i].s + (S[j].s - S[i].s) * f;
}

/** Driving time at distance s. */
export function timeAt(route, s) {
  const S = route.samples;
  const i = indexAt(S, 's', s), j = Math.min(S.length - 1, i + 1);
  const f = S[j].s > S[i].s ? (s - S[i].s) / (S[j].s - S[i].s) : 0;
  return S[i].t + (S[j].t - S[i].t) * f;
}

const round = (x, k) => Math.round(x / k) * k;

/** Turn-by-turn text for the arrival guide (the same five stretches the 3D preview plays). */
export const ROUTE_STEPS = (() => {
  const r = buildRoute();
  const midJ = (r.arcs.junction[0] + r.arcs.junction[1]) / 2;
  const midD = (r.arcs.driveway[0] + r.arcs.driveway[1]) / 2;
  const toTurn = round(midJ, 10), along207 = round(midD - midJ, 10), inside = round(r.length - r.sGate, 5);
  return [
    { id: 'approach', title: '沿忠誠路二段往北行駛', detail: `往天母東路方向，靠最右側車道，約 ${toTurn} 公尺後右轉。`, distM: toTurn },
    { id: 'turn207', title: '右轉忠誠路二段 207 巷', detail: '路口設有紅綠燈。', distM: null },
    { id: 'lane207', title: `沿 207 巷直行約 ${along207} 公尺`, detail: '停車場入口在右側，位於體育館東側。', distM: along207 },
    { id: 'gate', title: '右轉進入停車場入口', detail: '走右側入口車道，在柵欄前停車；系統辨識車牌並比對建檔資料後，柵欄自動開啟。', distM: null },
    { id: 'park', title: '進入停車場，停入停車格', detail: `柵欄後約 ${inside} 公尺。依校內標示行駛，停放於停車格線內；圖中的停車位置只是示意。`, distM: inside },
  ];
})();
