'use strict';
/* ============================================================================================
   Drive-through application page: the form is filled in while a car drives into the 博愛 campus.
   Native scrolling only: later steps are not in the document until the current step is complete,
   so the page simply ends at the barrier. Scroll position → distance along an SVG path → car.
   ============================================================================================ */
const $ = (s, r = document) => r.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobileMQ = matchMedia('(max-width: 820px)');
const touchMQ = matchMedia('(hover: none) and (pointer: coarse)');   // used by touch: a focused field brings up the on-screen keyboard

/* ---------- world geometry: real 博愛 campus layout from OpenStreetMap ----------
   Source data is in metres (x east, y north). World units = metres × U, with y flipped so north is up on screen. */
const B = window.BOAI, U = 12;
const W = ([x, y]) => [x * U, -y * U];
// The route follows OSM's mapped driveways: 愛國西路 frontage road (one-way, westbound) → main gate in-lane →
// junction in front of 行政大樓 → east driveway to the mapped parking entrance beside 公誠樓.
const R_SHARED = [[78, -114.6], [-6, -104], [-15.5, -101.5], [-18, -91], [-16.2, -82], [-19, -76], [-18, -67], [-15, -48]];
const R_APPLY = [[12, -51], [22, -53], [34, -54], [43, -55], [47, -56], [91, -61], [93, -62], [104, -63], [107.2, -62.7], [108.3, -61.6], [108.3, -60.5]];   // stops just short of the mapped parking entrance at (108.5, -56.4)
const R_SEARCH = [[-40, -45.1]];
function roundedPath(ptsM, radM = 5) {
  const p = ptsM.map(W), r0 = radM * U; let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), r = Math.min(r0, la / 2, lc / 2);
    d += ` L${(b[0] - (b[0] - a[0]) / la * r).toFixed(1)} ${(b[1] - (b[1] - a[1]) / la * r).toFixed(1)} Q${b[0].toFixed(1)} ${b[1].toFixed(1)} ${(b[0] + (c[0] - b[0]) / lc * r).toFixed(1)} ${(b[1] + (c[1] - b[1]) / lc * r).toFixed(1)}`;
  }
  const e = p[p.length - 1]; return d + ` L${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
}
const D_APPLY = roundedPath([...R_SHARED, ...R_APPLY]), D_SEARCH = roundedPath([...R_SHARED, ...R_SEARCH]);

const NS = 'http://www.w3.org/2000/svg';
function S(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const world = $('#world');
const paths = { apply: S('path', { d: D_APPLY, fill: 'none' }), search: S('path', { d: D_SEARCH, fill: 'none' }) };
const defs = S('defs', {}, $('#scene')); defs.append(paths.apply, paths.search);
const total = { apply: paths.apply.getTotalLength(), search: paths.search.getTotalLength() };
// distance along a route at the point nearest to a map position (metres)
function lenAt(key, m) { const [x, y] = W(m); let best = 0, bd = Infinity; for (let l = 0; l <= total[key]; l += 2) { const p = paths[key].getPointAtLength(l), q = (p.x - x) ** 2 + (p.y - y) ** 2; if (q < bd) { bd = q; best = l; } } return best; }
const STN = { hero: lenAt('apply', [62, -112.6]), login: lenAt('apply', [-17.1, -95.2]), choose: lenAt('apply', [-18, -67]),
  unit: lenAt('apply', [10, -50.8]), event: lenAt('apply', [45, -55.6]), guests: lenAt('apply', [72, -58.8]), confirm: lenAt('apply', [97, -62.4]) };
const FORK_LEN = lenAt('apply', [-16.2, -56]);   // both routes are identical up to here (just before the junction corner)
let barrierEl, carEl;
const TREES = [];                             // [x, y, crown radius] in metres, shared by the map and the first-person view
const BARRIER = W([-21.2, -90.6]);               // barrier position is illustrative; OSM does not map it. Pivot on the island; the arm closes the whole 8.4 m of road up to the east kerb
const BARRIER_OUT = W([-22.75, -90.6]);          // main gate, way out: pivot on the same island, the arm closes the 8.2 m of road on its other side (also illustrative)
const BARRIER2 = W([111.2, -56.4]);              // second barrier, level with the mapped parking entrance (also illustrative)
let barrier2El;
// Car park entrance where the application route ends, in metres. OSM maps only a point here (amenity=parking_entrance:
// the way into an underground or multi-storey car park), so the ramp, its walls and its canopy are illustrative.
// x0–x1: ramp lane; top: where it starts to drop (north of the barrier); mouth–end: the part under the canopy.
// The strip between 公誠樓 and the campus wall narrows from 7 m at the barrier to 5.6 m by the canopy's far end (the
// building's east wall runs 7° east of north), so the ramp is one 4 m lane against the campus wall and stops short
// enough to leave at least half a metre of paving between it and the building all the way along.
const GARAGE = { x0: 106.5, x1: 110.5, top: -55.2, mouth: -47, end: -43, h: 3.6, road: 108.3 };   // road: centre line of the driveway that arrives here

(function buildWorld() {
  const g = (parent = world) => S('g', {}, parent);
  const rect = (p, x, y, w, h, fill, rx = 0, extra = {}) => S('rect', { x, y, width: w, height: h, fill, rx, ...extra }, p);
  const poly = (pts) => pts.map(W).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const ground = g(), areas = g(), roads = g(), marks = g(), traffic = g(), walls = g(), shadows = g(), bld = g(), trees = g(), nightShade = g(), nightGlow = g(), labels = g(), signs = g();
  nightShade.setAttribute('class', 'night-only'); nightGlow.setAttribute('class', 'night-only');
  const rLit = rng(3); let litWins = '';
  const r = rng(11);
  const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
  const inside = ([x, y], o) => { let c = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [xi, yi] = o[i], [xj, yj] = o[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const area2 = (o) => { let a = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += o[j][0] * o[i][1] - o[i][0] * o[j][1]; return a; };   // > 0: counter-clockwise (y is north)
  const edgeDist = ([x, y], o) => { let m = Infinity; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, ay] = o[j], [bx, by] = o[i], vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1))); m = Math.min(m, Math.hypot(x - ax - t * vx, y - ay - t * vy)); } return m; };
  // the route in metres, sampled every metre: used to keep generated cars off it and tall roofs from leaning over it
  const routeM = []; for (const k of ['apply', 'search']) for (let l = 0; l <= total[k]; l += U) { const p = paths[k].getPointAtLength(l); routeM.push([p.x / U, -p.y / U]); }
  const nearRoute = (p, d) => routeM.some(([x, y]) => (x - p[0]) ** 2 + (y - p[1]) ** 2 < d * d);
  // oriented box of a (roughly rectangular) outline: centre, unit axis along its longest edge, half-sizes
  const obb = (o) => { let best = 0, ux = 1, uy = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const dx = o[i][0] - o[j][0], dy = o[i][1] - o[j][1], L = Math.hypot(dx, dy); if (L > best) { best = L; ux = dx / L; uy = dy / L; } }
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity; for (const [x, y] of o) { const a = x * ux + y * uy, b = -x * uy + y * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2; return { ux, uy, ha: (a1 - a0) / 2, hb: (b1 - b0) / 2, at: (a, b) => [(ca + a) * ux - (cb + b) * uy, (ca + a) * uy + (cb + b) * ux] }; };

  // fills with a little texture, so large surfaces do not read as flat plastic
  const defs = S('defs', {}, world);
  const pattern = (id, size, build) => { const p = S('pattern', { id, width: size, height: size, patternUnits: 'userSpaceOnUse' }, defs); build(p, size); };
  pattern('pave', 4 * U, (p, s) => { rect(p, 0, 0, s, s, '#f0ecdf'); S('path', { d: `M0 0H${s}M0 ${s / 2}H${s}M0 0V${s / 2}M${s / 2} ${s / 2}V${s}`, stroke: 'rgba(90,80,60,.07)', 'stroke-width': 1.2, fill: 'none' }, p); });
  pattern('lawn', 3 * U, (p, s) => { rect(p, 0, 0, s, s, '#c3dcae'); rect(p, 0, 0, s / 2, s, '#bbd6a5'); });
  pattern('block', 6 * U, (p, s) => { rect(p, 0, 0, s, s, '#dfdbd0'); S('path', { d: `M0 0H${s}M0 0V${s}`, stroke: 'rgba(80,75,60,.05)', 'stroke-width': 1.5, fill: 'none' }, p); });
  // vehicles, drawn once each at true size (nose up, 12 units = 1 m) and reused; body paint comes from each use's `color`
  const GLASS = '#27333f';
  const vehicle = (id, w, l, { hood = 0.24, trunk = 0.16, ws = 0.13, rs = 0.1, rx = 7, extra = null } = {}) => {
    const s = S('g', { id }, defs), hw = w / 2, hl = l / 2, y0 = -hl + l * hood, y1 = hl - l * trunk, gw = hw - 2.2;
    rect(s, -hw + 2, -hl + 3, w, l, 'rgba(0,0,0,.2)', rx);
    S('path', { d: [-1, 1].map((sx) => [-hl + l * 0.2, hl - l * 0.26].map((y) => `M${sx * (hw - 1.6) - 1.7} ${y}h3.4v${l * 0.15}h-3.4z`).join('')).join(''), fill: '#1f2327' }, s);
    S('path', { d: `M${-hw + rx * 0.6} ${-hl}Q0 ${-hl - 2.2} ${hw - rx * 0.6} ${-hl}Q${hw} ${-hl + 1.5} ${hw} ${-hl + rx}V${hl - rx * 0.8}Q${hw} ${hl} ${hw - rx * 0.7} ${hl}H${-hw + rx * 0.7}Q${-hw} ${hl} ${-hw} ${hl - rx * 0.8}V${-hl + rx}Q${-hw} ${-hl + 1.5} ${-hw + rx * 0.6} ${-hl}Z`, fill: 'currentColor', stroke: 'rgba(0,0,0,.28)', 'stroke-width': 0.8 }, s);
    S('path', { d: `M${-gw} ${y0}Q0 ${y0 - 3.2} ${gw} ${y0}L${gw - 1.2} ${y0 + l * ws}H${-gw + 1.2}Z M${-gw + 1.2} ${y1 - l * rs}H${gw - 1.2}L${gw} ${y1}Q0 ${y1 + 2.4} ${-gw} ${y1}Z M${-gw - 0.9} ${y0 + l * ws + 0.6}h1.5V${y1 - l * rs - 0.6}h-1.5Z M${gw - 0.6} ${y0 + l * ws + 0.6}h1.5V${y1 - l * rs - 0.6}h-1.5Z`, fill: GLASS }, s);
    rect(s, -gw + 1.6, y0 + l * ws + 0.4, 2 * gw - 3.2, y1 - l * rs - y0 - l * ws - 0.8, 'rgba(255,255,255,.16)', 1.5);
    S('path', { d: `M${-hw + 1.6} ${-hl + 0.9}h4.6v1.9h-4.6zM${hw - 6.2} ${-hl + 0.9}h4.6v1.9h-4.6z`, fill: '#fff4c2' }, s);
    S('path', { d: `M${-hw + 1.6} ${hl - 2.5}h4.6v1.7h-4.6zM${hw - 6.2} ${hl - 2.5}h4.6v1.7h-4.6z`, fill: '#a3261c' }, s);
    if (extra) extra(s, hw, hl);
  };
  vehicle('v-sedan', 21.6, 54);
  vehicle('v-hatch', 20.8, 47, { hood: 0.26, trunk: 0.07, rs: 0.09 });
  vehicle('v-suv', 23, 57, { hood: 0.25, trunk: 0.08, rx: 6, extra: (s, hw, hl) => S('path', { d: `M${-hw + 4} ${-hl + 22}V${hl - 9}M${hw - 4} ${-hl + 22}V${hl - 9}`, stroke: 'rgba(0,0,0,.3)', 'stroke-width': 1.1, fill: 'none' }, s) });
  vehicle('v-taxi', 21.6, 54, { extra: (s) => rect(s, -3.6, -1.5, 7.2, 3, '#fff', 1, { stroke: 'rgba(0,0,0,.35)', 'stroke-width': 0.6 }) });
  vehicle('v-van', 24, 62, { hood: 0.13, trunk: 0.03, ws: 0.1, rs: 0.0, rx: 5, extra: (s, hw, hl) => rect(s, -hw + 3, -hl + 18, 2 * hw - 6, 2 * hl - 22, 'rgba(255,255,255,.2)', 2, { stroke: 'rgba(0,0,0,.14)', 'stroke-width': 0.7 }) });
  { const s = S('g', { id: 'v-bus' }, defs), hw = 15, hl = 70;                         // 2.5 m × 11.7 m city bus
    rect(s, -hw + 3, -hl + 4, 30, 140, 'rgba(0,0,0,.2)', 6); rect(s, -hw, -hl, 30, 140, 'currentColor', 6, { stroke: 'rgba(0,0,0,.3)', 'stroke-width': 0.8 });
    rect(s, -hw + 2, -hl + 2, 26, 9, GLASS, 3); rect(s, -hw + 3, -hl + 16, 24, 118, 'rgba(255,255,255,.2)', 3);
    for (const y of [-34, 4, 42]) rect(s, -7, y, 14, 16, '#d7dce0', 2, { stroke: 'rgba(0,0,0,.2)', 'stroke-width': 0.7 });
    S('path', { d: `M${-hw + 2} ${hl - 3}h6v1.8h-6zM${hw - 8} ${hl - 3}h6v1.8h-6z`, fill: '#a3261c' }, s); }
  { const s = S('g', { id: 'v-scooter' }, defs);                                       // scooter with rider, about 0.7 m × 1.8 m
    S('ellipse', { cx: 1.5, cy: 2, rx: 4.4, ry: 10.5, fill: 'rgba(0,0,0,.2)' }, s); rect(s, -1.4, -10.8, 2.8, 21.6, '#1f2327', 1.4);
    S('ellipse', { cx: 0, cy: 2.5, rx: 3.6, ry: 7, fill: 'currentColor', stroke: 'rgba(0,0,0,.3)', 'stroke-width': 0.6 }, s);
    rect(s, -4.6, -7.6, 9.2, 1.7, '#2a2f35', 0.8); S('circle', { cx: 0, cy: -1.2, r: 3.1, fill: '#f3f1ea', stroke: 'rgba(0,0,0,.35)', 'stroke-width': 0.6 }, s); }
  { const s = S('g', { id: 'v-scooter-p' }, defs);                                     // parked scooter, no rider
    S('ellipse', { cx: 1.5, cy: 2, rx: 4, ry: 10, fill: 'rgba(0,0,0,.18)' }, s); rect(s, -1.4, -10.8, 2.8, 21.6, '#1f2327', 1.4);
    S('ellipse', { cx: 0, cy: 2.5, rx: 3.4, ry: 6.6, fill: 'currentColor', stroke: 'rgba(0,0,0,.3)', 'stroke-width': 0.6 }, s); rect(s, -1.8, -0.5, 3.6, 6, 'rgba(20,24,28,.75)', 1.4); rect(s, -4.4, -7.6, 8.8, 1.6, '#2a2f35', 0.8); }
  // what is actually on Taipei streets: mostly white, silver, grey and black, a few colours, yellow taxis, many scooters
  const PAINT = ['#f1efe9', '#f1efe9', '#f1efe9', '#c9cdd1', '#c9cdd1', '#8d9299', '#3a3f46', '#2b2f35', '#2b2f35', '#5f7fa3', '#9a3b33', '#7b8c7a', '#d8cbb0'];
  const SCOOT = ['#2b2f35', '#f1efe9', '#c9cdd1', '#b9443a', '#5f7fa3', '#e0b040', '#3f6d5c'], BUS = ['#3f8f6e', '#4a7fb5', '#d98a3a', '#e9e6dc'];
  const pick = (a) => a[Math.floor(r() * a.length)];
  // other vehicles are pulled 40% toward grey, so the visitor's car is the one saturated thing on the road
  const mute = (hex) => '#' + [1, 3, 5].map((i, k) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.6 + [0xb4, 0xb8, 0xbb][k] * 0.4).toString(16).padStart(2, '0')).join('');
  const CARS = ['v-sedan', 'v-sedan', 'v-sedan', 'v-hatch', 'v-hatch', 'v-suv', 'v-suv', 'v-van'];
  const LEN = { 'v-bus': 11.7, 'v-van': 5.2, 'v-scooter': 1.8 };
  const place = (id, [x, y], headingDeg, parent = traffic, colour = id === 'v-taxi' ? '#f2c230' : id === 'v-bus' ? pick(BUS) : id.startsWith('v-scooter') ? pick(SCOOT) : id === 'v-van' ? pick(['#f1efe9', '#f1efe9', '#c9cdd1', '#5f7fa3']) : pick(PAINT)) => {
    const [X, Y] = W([x, y]); S('use', { href: '#' + id, transform: `translate(${X.toFixed(1)} ${Y.toFixed(1)}) rotate(${headingDeg.toFixed(1)})`, color: mute(colour) }, parent); };
  const placeCar = (c, deg, parent) => place(pick(CARS), c, deg, parent);

  rect(ground, -6000, -6000, 12000, 12000, 'url(#block)');
  S('path', { d: poly(B.ring) + 'Z', fill: 'url(#pave)' }, ground);

  // land use
  const AREA = { grass: 'url(#lawn)', park: 'url(#lawn)', garden: '#bcd8a6', wood: '#a9cc94', parking: '#8f949b', motorcycle_parking: '#b9bcc1', swimming_pool: '#8fc7e8' };
  const PITCH = { tennis: '#7fb7a4', basketball: '#d9a273', soccer: '#9ccf8a', multi: '#b7c98a' };
  const areaPath = (a, dyM = 0) => a.o.concat(a.h).map((o) => poly(o.map(([x, y]) => [x, y + dyM])) + 'Z').join('');
  B.areas.filter((a) => AREA[a.k]).forEach((a) => S('path', { d: areaPath(a), fill: AREA[a.k], 'fill-rule': 'evenodd', stroke: a.k === 'parking' || a.k === 'motorcycle_parking' ? 'rgba(255,255,255,.5)' : 'rgba(90,130,80,.35)', 'stroke-width': 2 }, areas));
  B.areas.filter((a) => a.k === 'track').forEach((a) => { const d = areaPath(a); S('path', { d, fill: '#c9684d', 'fill-rule': 'evenodd' }, areas); S('path', { d, fill: 'none', stroke: 'rgba(255,255,255,.75)', 'stroke-width': 1.6 }, areas); });
  // court markings from the outline's own box: border, halfway line, centre circle (tennis gets a net and service lines)
  const drawPitch = (a, parent, dyM = 0) => {
    const o = a.o[0].map(([x, y]) => [x, y + dyM]), bx = obb(o), q = (pts) => pts.map(([s, t]) => bx.at(s, t));
    S('path', { d: poly(o) + 'Z', fill: PITCH[a.s] || '#a8cf95' }, parent);
    if (o.length > 8 || bx.hb < 3) return;
    const A = bx.ha - 0.7, Bh = bx.hb - 0.7, line = { fill: 'none', stroke: 'rgba(255,255,255,.85)', 'stroke-width': 1.4 };
    let d = poly(q([[-A, -Bh], [A, -Bh], [A, Bh], [-A, Bh]])) + 'Z' + poly(q([[0, -Bh], [0, Bh]]));
    if (a.s === 'tennis') d += poly(q([[-A, -Bh * 0.75], [A, -Bh * 0.75]])) + poly(q([[-A, Bh * 0.75], [A, Bh * 0.75]])) + poly(q([[-A * 0.54, -Bh * 0.75], [-A * 0.54, Bh * 0.75]])) + poly(q([[A * 0.54, -Bh * 0.75], [A * 0.54, Bh * 0.75]])) + poly(q([[-A * 0.54, 0], [A * 0.54, 0]]));
    S('path', { d, ...line }, parent);
    if (a.s !== 'tennis') { const [cx, cy] = W(bx.at(0, 0)); S('circle', { cx, cy, r: Math.min(1.8, Bh * 0.45) * U, ...line }, parent); }
    if (a.s === 'basketball') for (const sgn of [-1, 1]) { const [cx, cy] = W(bx.at(sgn * A, 0)); S('circle', { cx, cy, r: Math.min(3.2, Bh * 0.7) * U, ...line, 'stroke-dasharray': '0' }, parent); }
  };
  const roofOf = (a) => { const c = a.o[0].reduce((s, p) => [s[0] + p[0] / a.o[0].length, s[1] + p[1] / a.o[0].length], [0, 0]); return B.buildings.find((b) => inside(c, b.o)); };
  const roofPitches = new Map();
  B.areas.filter((a) => a.k === 'pitch').forEach((a) => { const b = roofOf(a); if (b) roofPitches.set(b, [...(roofPitches.get(b) || []), a]); else drawPitch(a, areas); });
  // parking lots: stall lines and a believable scatter of parked cars
  B.areas.filter((a) => a.k === 'parking').forEach((a) => {
    const o = a.o[0], bx = obb(o); let d = '';
    for (let row = -bx.hb + 2.6; row <= bx.hb - 2.5; row += 11.2) for (const side of [0, 5.6]) for (let s = -bx.ha + 1.4; s <= bx.ha - 1.3; s += 2.6) {
      const c = bx.at(s, row + side); if (!inside(c, o) || edgeDist(c, o) < 1.6) continue;
      d += poly([bx.at(s - 1.3, row + side - 2.5), bx.at(s - 1.3, row + side + 2.5)]);
      if (r() < 0.72) placeCar(c, Math.atan2(-bx.uy, bx.ux) * 180 / Math.PI + (side ? 180 : 0), areas);
    }
    if (d) S('path', { d, fill: 'none', stroke: 'rgba(255,255,255,.7)', 'stroke-width': 1.2 }, areas);
  });

  B.areas.filter((a) => a.k === 'motorcycle_parking').forEach((a) => { const o = a.o[0], bx = obb(o), deg = Math.atan2(-bx.uy, bx.ux) * 180 / Math.PI;
    for (let row = -bx.hb + 1.3; row <= bx.hb - 1.2; row += 2.6) for (let s = -bx.ha + 0.7; s <= bx.ha - 0.6; s += 0.85) { const c = bx.at(s, row); if (inside(c, o) && edgeDist(c, o) > 0.5 && r() < 0.8) place('v-scooter-p', c, deg + (r() < 0.5 ? 0 : 180) + (r() - 0.5) * 14, areas); } });

  // paths for walking first, then carriageways: pavement band, kerb, asphalt
  const WALK = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway']);
  const widthM = (rd) => rd.c === 'service' ? (rd.s ? 4.6 : 5.4) : rd.c === 'residential' ? 6 : (rd.l || 2) * 3.2;   // OSM has no widths: lanes × 3.2 m, driveways ≈ 5 m
  const stroke = (d, colour, w, parent = roads, extra = {}) => S('path', { d, fill: 'none', stroke: colour, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...extra }, parent);
  B.roads.filter((rd) => WALK.has(rd.c)).forEach((rd) => stroke(poly(rd.p), rd.c === 'steps' ? '#e6dfcf' : '#f7f3e8', 2.2 * U, areas, rd.c === 'steps' ? { 'stroke-dasharray': '3 3', 'stroke-linecap': 'butt' } : {}));
  const drive = B.roads.filter((rd) => !WALK.has(rd.c)), street = drive.filter((rd) => rd.c !== 'service');
  street.forEach((rd) => stroke(poly(rd.p), '#ebe6d9', (widthM(rd) + 6.4) * U));
  drive.forEach((rd) => stroke(poly(rd.p), '#f6f3ea', (widthM(rd) + 1.2) * U));
  [D_APPLY, D_SEARCH].forEach((d) => stroke(d, '#f6f3ea', 6.6 * U));
  drive.forEach((rd) => stroke(poly(rd.p), '#565c63', widthM(rd) * U));
  [D_APPLY, D_SEARCH].forEach((d) => stroke(d, '#565c63', 5.4 * U));

  // car park entrance: the driveway is squared off into a level apron at the barrier, then a ramp drops north between
  // two retaining walls and goes under a canopy (the canopy itself is drawn with the buildings, further down)
  const quadM = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) + 'Z';
  { const { x0, x1, top, mouth, end } = GARAGE, cx = (x0 + x1) / 2, gar = g(marks), put = (d, attrs) => S('path', { d, ...attrs }, gar); gar.setAttribute('id', 'garage');
    const lg = S('linearGradient', { id: 'ramp-grad', gradientUnits: 'userSpaceOnUse', x1: 0, y1: -top * U, x2: 0, y2: -end * U }, defs);
    [[0, '#565c63'], [0.3, '#484d54'], [0.65, '#2b2f34'], [1, '#131517']].forEach(([offset, c]) => S('stop', { offset, 'stop-color': c }, lg));
    // apron: as wide as the driveway (5.4 m, 0.6 m kerbs) where the car waits, narrowing to the ramp over its last 2.5 m
    const taper = (hw, ex) => poly([[GARAGE.road - hw, top - 5.3], [GARAGE.road + hw, top - 5.3], [GARAGE.road + hw, top - 2.5], [x1 + ex, top], [x0 - ex, top], [GARAGE.road - hw, top - 2.5]]) + 'Z';
    put(taper(3.3, 0.35), { fill: '#f6f3ea' }); put(taper(2.7, 0), { fill: '#565c63' });
    put(quadM(x0 - 0.35, top, x1 + 0.35, end), { fill: '#e4e0d4', stroke: 'rgba(60,55,45,.3)', 'stroke-width': 1 });   // retaining walls
    put(quadM(x0, top, x1, end), { fill: 'url(#ramp-grad)', id: 'garage-ramp' });                            // the ramp gets darker as it drops
    let grooves = ''; for (let y = top + 0.6; y < mouth; y += 0.6) grooves += poly([[x0 + 0.4, y], [x1 - 0.4, y]]);
    put(grooves, { fill: 'none', stroke: 'rgba(255,255,255,.1)', 'stroke-width': 1 });                      // anti-slip grooves
    put(poly([[x0 + 0.2, top], [x0 + 0.2, mouth]]) + poly([[x1 - 0.2, top], [x1 - 0.2, mouth]]), { fill: 'none', stroke: 'rgba(233,200,74,.8)', 'stroke-width': 0.12 * U });
    put(poly([[cx - 0.18, top + 1], [cx - 0.18, top + 2.6], [cx - 0.6, top + 2.6], [cx, top + 3.9], [cx + 0.6, top + 2.6], [cx + 0.18, top + 2.6], [cx + 0.18, top + 1]]) + 'Z', { fill: 'rgba(255,255,255,.78)' });
    put(poly([[x0, top], [x0 + 1.7, mouth], [x0, mouth]]) + 'Z', { fill: 'rgba(0,0,0,.22)' });            // the west wall's shadow widens with the depth
    put(quadM(x0, mouth - 1.4, x1, mouth), { fill: 'rgba(0,0,0,.3)' });                                     // the canopy's shadow
    // plate reader on the driver's side, just before the barrier
    const [px, py] = W([GARAGE.road - 3, top - 3]); rect(gar, px - 2, py - 3.5, 6, 10, 'rgba(0,0,0,.2)', 1.5); rect(gar, px - 3, py - 5, 6, 10, '#f2c230', 1.5, { stroke: 'rgba(0,0,0,.4)', 'stroke-width': 0.8 }); rect(gar, px - 1.6, py - 3.6, 3.2, 3, '#27333f', 0.6); }

  // lane lines: dashed white between lanes, solid double yellow down the middle of two-way streets
  const offset = (p, dM) => p.map(([x, y], i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [x - (b[1] - a[1]) / L * dM, y + (b[0] - a[0]) / L * dM]; });
  street.forEach((rd) => { const n = rd.l || 2; if (n < 2) return;
    for (let j = 1; j < n; j++) { const off = (j - n / 2) * 3.2, mid = !rd.o && j === n / 2;
      if (mid) for (const e of [-0.14, 0.14]) stroke(poly(offset(rd.p, off + e)), '#e9c84a', 0.12 * U, marks, { 'stroke-linecap': 'butt' });
      else stroke(poly(offset(rd.p, off)), 'rgba(255,255,255,.8)', 0.13 * U, marks, { 'stroke-dasharray': `${3 * U} ${4 * U}`, 'stroke-linecap': 'butt' }); } });
  // zebra crossings where OSM maps one, laid square across the nearest carriageway
  B.points.filter((p) => p.k === 'crossing').forEach((p) => { let best = null;
    for (const rd of street) for (let i = 1; i < rd.p.length; i++) { const a = rd.p[i - 1], b = rd.p[i], dd = edgeDist(p.p, [a, b]); if (dd < 2.5 && (!best || dd < best.dd)) best = { dd, rd, a, b }; }
    if (!best) return; const L = Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1]) || 1, nx = -(best.b[1] - best.a[1]) / L, ny = (best.b[0] - best.a[0]) / L, hw = widthM(best.rd) / 2 - 0.3;
    stroke(poly([[p.p[0] - nx * hw, p.p[1] - ny * hw], [p.p[0] + nx * hw, p.p[1] + ny * hw]]), 'rgba(255,255,255,.88)', 3 * U, marks, { 'stroke-dasharray': `${0.45 * U} ${0.5 * U}`, 'stroke-linecap': 'butt' }); });
  // traffic for scale: vehicles keep right and in lane, buses and scooters use the kerb lane, nothing sits on the visitor's route
  street.forEach((rd) => { const n = rd.l || 2, lanes = rd.o ? n : Math.max(1, n / 2); let carry = 6 + r() * 18;
    for (let i = 1; i < rd.p.length; i++) { const a = rd.p[i - 1], b = rd.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (; carry < L;) { const fwd = rd.o || r() < 0.5, roll = r();
        const id = roll < 0.3 ? 'v-scooter' : roll < 0.34 && lanes >= 2 ? 'v-bus' : roll < 0.44 ? 'v-taxi' : pick(CARS), kerb = id === 'v-scooter' || id === 'v-bus';
        const j = kerb ? lanes - 1 : Math.floor(r() * lanes), side = id === 'v-scooter' ? 0.95 : 0;       // scooters ride near the kerb
        // lane index counts outward from the centre line (two-way) or from the left edge (one-way); the right is the travel side
        const off = rd.o ? -((j + 0.5) - n / 2) * 3.2 - side : (fwd ? -1 : 1) * ((j + 0.5) * 3.2 + side), c = [a[0] + ux * carry - uy * off, a[1] + uy * carry + ux * off];
        if (Math.abs(c[0]) < 330 && Math.abs(c[1]) < 290 && !nearRoute(c, id === 'v-bus' ? 20 : 12)) place(id, c, Math.atan2(ux, uy) * 180 / Math.PI + (fwd ? 0 : 180));
        carry += (LEN[id] || 4.6) + (id === 'v-scooter' ? 2 + r() * 9 : 9 + r() * 30); }
      carry -= L; } });
  const roadName = (m, deg, txt) => { const [x, y] = W(m); S('text', { x, y, transform: `rotate(${deg} ${x} ${y})`, 'text-anchor': 'middle', 'font-size': 30, 'letter-spacing': 6, fill: 'rgba(255,255,255,.7)' }, traffic).textContent = txt; };
  roadName([30, -145], 6.7, '愛國西路'); roadName([-124.6, 20], -84.5, '重慶南路一段'); roadName([125.2, 0], -88, '公園路');

  B.walls.forEach((w) => { stroke(poly(w), 'rgba(40,30,20,.18)', 0.7 * U, walls, { transform: 'translate(3 4)' }); stroke(poly(w), '#b9836a', 0.7 * U, walls); stroke(poly(w), '#d6a58e', 0.22 * U, walls); });

  // buildings in plan-oblique: the footprint stays on the ground, the roof is drawn LEAN × height further north and the
  // south-facing walls between them carry one row of windows per storey. Heights are real (lidar / OSM levels); windows,
  // roof plant and colours are illustrative.
  const LEAN = 0.2;
  const tones = ['#d3cec6', '#c9cdd2', '#d8cdc0', '#ccd1c9', '#d5cfd6', '#dcc4b2'], campusTones = ['#d9c7b8', '#b7cbdc', '#e3d3a4', '#c8d6c0', '#d6c4d4', '#e0c3a6'];
  let ci = 0;
  const SHORT = { '臺北市立大學圖書館': '圖書館' };
  // Roofs drawn as they are rather than generically, by building name. Each returns where its name label goes.
  // roofKit gives a roof its own ruler: x metres east of the outline's west side, y metres south of its north side, on
  // the outline's own axes. wM × dM is the size the layout was measured at; positions stretch to the outline, (dx, dy) do not.
  const roofKit = (b, s, tone, wM, dM) => {
    const bx = obb(b.o), ew = Math.abs(bx.ux) >= Math.abs(bx.uy), k = (ew ? bx.ux : -bx.uy) < 0 ? -1 : 1, E = ew ? [k * bx.ux, k * bx.uy] : [-k * bx.uy, k * bx.ux], So = [E[1], -E[0]];
    const a = b.o.map((q) => q[0] * E[0] + q[1] * E[1]), c = b.o.map((q) => q[0] * So[0] + q[1] * So[1]), a0 = Math.min(...a), c0 = Math.min(...c), kx = (Math.max(...a) - a0) / wM, ky = (Math.max(...c) - c0) / dM;
    const pt = (x, y, dx = 0, dy = 0) => { const u = a0 + x * kx + dx, v = c0 + y * ky + dy; return [u * E[0] + v * So[0], u * E[1] + v * So[1] + s]; };
    const quad = (x0, y0, x1, y1, f = pt) => poly([f(x0, y0), f(x1, y0), f(x1, y1), f(x0, y1)]) + 'Z', put = (d, attrs) => S('path', { d, ...attrs }, bld);
    const SHADOW = { fill: 'rgba(30,40,35,.2)', transform: 'translate(2 3)' }, WHITE = { stroke: 'rgba(255,255,255,.5)', 'stroke-width': 1 };
    const raised = (q, fill, edge = WHITE) => { put(quad(...q), SHADOW); put(quad(...q), { fill, ...edge }); };
    const lines = (x0, y0, x1, y1, stepX, stepY) => { let d = ''; if (stepX) for (let x = x0 + stepX; x < x1 - 0.01; x += stepX) d += poly([pt(x, y0), pt(x, y1)]); if (stepY) for (let y = y0 + stepY; y < y1 - 0.01; y += stepY) d += poly([pt(x0, y), pt(x1, y)]); return d; };
    return { pt, quad, put, raised, lines, SHADOW, WHITE, tone };
  };
  // 公誠樓, read off the NLSC 2024 aerial photo (looked at for reference; nothing is copied from it): a green-netted cage on
  // the west wing, a strip of cooling plant, then the fenced blue tennis deck with two courts and a stair head in each
  // corner. x is metres east of the west wall, y metres south of the north wall, as measured on the photo (65.8 m × 37.8 m).
  // The surveyed outline is a little longer (69 m), so positions are scaled to it while the courts keep their true size.
  const ROOFS = { '公誠樓': (b, s, tone) => {
    const { pt, quad, put, raised, lines } = roofKit(b, s, tone, 65.8, 37.8);
    // west wing: netted cage
    put(quad(0.6, 5, 19, 31), { fill: '#58a889', stroke: '#3f8a6e', 'stroke-width': 2 });
    put(lines(0.6, 5, 19, 31, 2, 2), { fill: 'none', stroke: 'rgba(255,255,255,.2)', 'stroke-width': 0.8 });
    // plant strip between the wing and the deck: a chiller box and two groups of round cooling towers
    raised([20, 7.4, 24.4, 11], '#c4cace');
    for (const [x, y] of [[21.3, 14.6], [23.9, 15.2], [21.2, 17.8], [23.8, 18.6], [22.4, 21.4], [21.6, 26.2], [23.6, 28.4], [21.4, 29.4]]) { const [X, Y] = W(pt(x, y));
      S('circle', { cx: X + 2, cy: Y + 3, r: 1.15 * U, fill: 'rgba(30,40,35,.2)' }, bld); S('circle', { cx: X, cy: Y, r: 1.15 * U, fill: '#e9ecee', stroke: '#b9c0c6', 'stroke-width': 1.5 }, bld); S('circle', { cx: X, cy: Y, r: 0.5 * U, fill: '#aeb6bc' }, bld); }
    // tennis deck: blue surround inside the fence, two green doubles courts lying east–west
    put(quad(26.4, 0.5, 65.3, 37.3), { fill: '#7396bb', stroke: '#4f6f92', 'stroke-width': 2 });
    for (const cy of [11, 25.1]) { const c = (dx, dy) => pt(46.7, cy, dx, dy), L = 11.885, Wd = 5.485, Sg = 4.115, Sv = 6.4;
      put(quad(-L, -Wd, L, Wd, c), { fill: '#6fa27d' });
      put(quad(-L, -Wd, L, Wd, c) + poly([c(-L, -Sg), c(L, -Sg)]) + poly([c(-L, Sg), c(L, Sg)]) + poly([c(-Sv, -Sg), c(-Sv, Sg)]) + poly([c(Sv, -Sg), c(Sv, Sg)]) + poly([c(-Sv, 0), c(Sv, 0)]), { fill: 'none', stroke: 'rgba(255,255,255,.88)', 'stroke-width': 1.2 });
      put(poly([c(0, -Wd - 0.9), c(0, Wd + 0.9)]), { fill: 'none', stroke: 'rgba(28,40,56,.7)', 'stroke-width': 1.6 }); }
    // stair heads at the four corners of the main block
    for (const q of [[19.3, 0.4, 25.6, 6.2], [19.3, 31.4, 25.6, 37.4], [59.4, 0.6, 65.3, 6.6], [59.9, 31.2, 65.3, 37.3]]) raised(q, shade(tone, 0.9));
    return pt(9.8, 18);
  },
  // 圖書館, from the same photo, on the outline corrected against the NLSC base map (38.6 m wide; 38.8 m deep counting the
  // 1.9 m bay on the north wall). A gravel roof with two dark penthouse roofs, a walled plant bay, a hedge and a paved
  // walk down the east side, a paved terrace and planting beds along the south, and the stair tower standing above it all.
  // Which of the paved parts are at roof level and which a storey lower cannot be told from one photo.
  '臺北市立大學圖書館': (b, s, tone) => {
    const { pt, quad, put, raised, lines } = roofKit(b, s, tone, 38.6, 38.8), PAVE = '#ece6d8', GRID = { fill: 'none', stroke: 'rgba(120,105,80,.16)', 'stroke-width': 0.8 };
    put(quad(7.4, 3.5, 23.2, 23.4) + quad(1.5, 3, 6.9, 9.5), { fill: '#cbbfa8' });                           // gravel
    put(quad(34, 2.6, 38.1, 33) + quad(0.5, 33.6, 21, 38.2), { fill: PAVE });                                // paved walk and terrace
    put(lines(34, 2.6, 38.1, 33, 2.05, 2) + lines(0.5, 33.6, 21, 38.2, 2, 2.3), GRID);
    put(quad(30.3, 5, 33.7, 33), { fill: '#8fbf7f', stroke: '#74a567', 'stroke-width': 1.2 });                // hedge
    put(quad(4, 27.4, 19.5, 32.6), { fill: '#7fae72' }); put(lines(4, 27.4, 19.5, 32.6, 1.55, 0), { fill: 'none', stroke: '#5f8f58', 'stroke-width': 2.2 });   // planting beds in rows
    raised([2.4, 11.1, 7.2, 20.4], '#e4e1d8');                                                                // pale slab on the west side
    for (const y of [6.5, 11.1]) raised([14, y, 22.7, y + 3.9], '#70767d', { stroke: 'rgba(255,255,255,.3)', 'stroke-width': 1 });   // penthouse roofs
    put(quad(24.6, 5.3, 29.9, 22.7), { fill: '#a9a69c', stroke: shade(tone, 0.8), 'stroke-width': 1.5 });     // plant bay
    raised([25.9, 6.3, 28.9, 8.2], '#eceef0'); raised([25.6, 19.6, 28.4, 21.5], '#eceef0');
    for (const y of [9.6, 12.8, 16]) { raised([25.5, y, 29.1, y + 2.3], '#c4cace'); for (const x of [26.4, 28.2]) { const [X, Y] = W(pt(x, y + 1.15)); S('circle', { cx: X, cy: Y, r: 0.7 * U, fill: '#8f989f' }, bld); } }
    raised([21.2, 23.9, 29.8, 38.2], '#7d8288', { stroke: 'rgba(255,255,255,.35)', 'stroke-width': 1.2 });   // stair tower
    return pt(15.3, 19.3);
  },
  // 中正堂 (64.3 m × 31.4 m with the west annex): a bare pale slab roof with panel joints, three dark units on the north
  // edge, and lower flat roofs over the east gallery and the west annex.
  '中正堂': (b, s, tone) => {
    const { pt, quad, put, raised, lines } = roofKit(b, s, tone, 64.3, 31.4), LOW = { fill: '#d9d5ca', stroke: 'rgba(120,110,95,.3)', 'stroke-width': 1 };
    put(quad(58.4, 2.4, 63.8, 28.4), LOW); put(quad(0.5, 8.3, 3.6, 24.3), LOW);
    put(quad(3.9, 0.6, 57.6, 30.8), { fill: '#efece4', stroke: 'rgba(255,255,255,.7)', 'stroke-width': 1.5 });
    put(lines(3.9, 0.6, 57.6, 30.8, 4.475, 5.03), { fill: 'none', stroke: 'rgba(120,110,95,.14)', 'stroke-width': 1 });
    for (const q of [[16.3, 0.9, 18.6, 3.2], [24.8, 0.9, 28.2, 3.3], [49.7, 0.9, 52.5, 3.2]]) raised(q, '#7d8288', { stroke: 'rgba(255,255,255,.3)', 'stroke-width': 1 });
    return pt(31, 16.5);
  },
  // 行政大樓 (88.1 m × 17.4 m counting the two round stair bays on the north side): a dark tiled hip roof with one long
  // ridge, a dome over each bay, a small cream dome east of the second one, flat-roofed end blocks, and the entrance
  // porch on the south side (one storey, so it barely leans).
  '行政大樓': (b, s, tone) => {
    const { pt, quad, put, raised, lines } = roofKit(b, s, tone, 88.1, 17.4), TILE = '#8b837d', low = (x, y) => { const q = pt(x, y); return [q[0], q[1] - s * (1 - 4.5 / b.h)]; };
    put(quad(37.4, 17.6, 52.7, 21.6, low), { fill: 'rgba(30,40,35,.2)', transform: 'translate(2 3)' }); put(quad(37.4, 17.6, 52.7, 21.6, low), { fill: '#f1efe9', stroke: '#cfcbc0', 'stroke-width': 1.2 });
    put(quad(5.2, 4.2, 83.4, 16.8), { fill: TILE, stroke: shade(TILE, 0.82), 'stroke-width': 1.5 });
    put(lines(5.2, 4.2, 83.4, 16.8, 2.607, 0), { fill: 'none', stroke: 'rgba(0,0,0,.09)', 'stroke-width': 1 });
    put(poly([pt(11.5, 10.5), pt(77.1, 10.5)]) + [[5.2, 4.2, 11.5], [5.2, 16.8, 11.5], [83.4, 4.2, 77.1], [83.4, 16.8, 77.1]].map(([x, y, rx]) => poly([pt(x, y), pt(rx, 10.5)])).join(''), { fill: 'none', stroke: 'rgba(255,255,255,.4)', 'stroke-width': 1.6, 'stroke-linecap': 'round' });
    raised([0.5, 6.6, 4.7, 14.2], '#bdb6ae'); raised([83.9, 6.8, 87.6, 14.2], '#bdb6ae');
    for (const [x, y, rad, fill] of [[24.1, 3.9, 3, '#a39c95'], [63.2, 3.9, 3, '#a39c95'], [72.2, 5.6, 1.7, '#efe6c4']]) { const [X, Y] = W(pt(x, y));
      S('circle', { cx: X + 2, cy: Y + 3, r: rad * U, fill: 'rgba(30,40,35,.2)' }, bld); S('circle', { cx: X, cy: Y, r: rad * U, fill, stroke: shade(fill, 0.85), 'stroke-width': 1.5 }, bld); S('circle', { cx: X - rad * U * 0.25, cy: Y - rad * U * 0.28, r: rad * U * 0.42, fill: 'rgba(255,255,255,.25)' }, bld); }
    return pt(44, 13.6);
  } };
  const leanOf = (b) => { let s = LEAN * b.h; const gap = Math.min(...routeM.map((p) => edgeDist(p, b.o)));
    if (gap < s + 12) { while (s > 0.05 && routeM.some((p) => p[1] > Math.min(...b.o.map((q) => q[1])) && [0.25, 0.5, 0.75, 1].some((t) => inside([p[0], p[1] - s * t], b.o) || edgeDist([p[0], p[1] - s * t], b.o) < 3.0))) s -= 0.25; }
    return Math.max(0, s); };   // a roof never leans over the visitor's route (中正堂 sits 3 m from the driveway, so it stays almost flat)
  [...B.buildings].sort((a, b) => b.c[1] - a.c[1]).forEach((b) => {
    const tone = b.campus ? campusTones[ci++ % campusTones.length] : tones[Math.floor(r() * tones.length)], s = leanOf(b), o = b.o, ccw = area2(o) > 0;
    S('path', { d: poly(o) + 'Z', fill: 'rgba(30,45,38,.17)', transform: `translate(${(Math.min(b.h, 30) * 0.2 * U).toFixed(1)} ${(Math.min(b.h, 30) * 0.12 * U).toFixed(1)})` }, shadows);
    const floors = Math.max(1, Math.round(b.h / 3.6)), fs = s / floors, pLit = (b.campus ? 0.3 : 0.15) + rLit() * 0.3; let wall = '', wins = '';   // pLit: the share of this building's rooms with a light on at night
    if (s > 0.3) for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const a = o[j], c = o[i], dx = c[0] - a[0], L = Math.hypot(dx, c[1] - a[1]);
      if ((ccw ? dx : -dx) <= 0.05 || L < 0.5) continue;                       // only walls that face south are visible
      wall += poly([a, c, [c[0], c[1] + s], [a[0], a[1] + s]]) + 'Z';
      const cols = Math.floor(L / 3.2); if (fs * U < 4.5 || cols < 1) continue;
      for (let f = 0; f < floors; f++) for (let k = 0; k < cols; k++) { const t0 = (k + 0.22) / cols, t1 = (k + 0.78) / cols, v0 = (f + 0.25) * fs, v1 = (f + 0.78) * fs, P = (t, v) => [a[0] + dx * t, a[1] + (c[1] - a[1]) * t + v];
        const win = poly([P(t0, v0), P(t1, v0), P(t1, v1), P(t0, v1)]) + 'Z'; wins += win; if (rLit() < pLit) litWins += win; } }
    if (wall) S('path', { d: wall, fill: shade(tone, 0.8), stroke: shade(tone, 0.68), 'stroke-width': 1 }, bld);
    if (wins) S('path', { d: wins, fill: b.campus ? 'rgba(38,58,78,.62)' : 'rgba(50,62,74,.4)' }, bld);
    const roof = o.map(([x, y]) => [x, y + s]);
    S('path', { d: poly(roof) + 'Z', fill: tone, stroke: shade(tone, 1.09), 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, bld);
    const labelAt = ROOFS[b.n] ? ROOFS[b.n](b, s, tone) : [b.c[0], b.c[1] + s];
    if (!ROOFS[b.n]) (roofPitches.get(b) || []).forEach((a) => drawPitch(a, bld, s));
    // roof plant: stair head, water tanks, a row of condensers, wherever there is room away from the parapet
    if (!ROOFS[b.n] && edgeDist(b.c, o) > 4 && inside(b.c, o)) { const bx = obb(o), spot = () => { for (let n = 0; n < 12; n++) { const c = bx.at((r() * 2 - 1) * bx.ha * 0.8, (r() * 2 - 1) * bx.hb * 0.8); if (inside(c, o) && edgeDist(c, o) > 3.2 && !(roofPitches.get(b) || []).some((a) => inside(c, a.o[0]) || edgeDist(c, a.o[0]) < 3) && Math.hypot(c[0] - b.c[0], c[1] - b.c[1]) > (b.n ? 5 : 0)) return [c[0], c[1] + s]; } return null; };
      const ang = -Math.atan2(bx.uy, bx.ux) * 180 / Math.PI, box = (c, w, h, fill) => { const [X, Y] = W(c); rect(bld, X - w * U / 2 + 2, Y - h * U / 2 + 3, w * U, h * U, 'rgba(30,40,35,.2)', 2, { transform: `rotate(${ang.toFixed(1)} ${X.toFixed(1)} ${Y.toFixed(1)})` }); rect(bld, X - w * U / 2, Y - h * U / 2, w * U, h * U, fill, 2, { transform: `rotate(${ang.toFixed(1)} ${X.toFixed(1)} ${Y.toFixed(1)})`, stroke: 'rgba(255,255,255,.5)', 'stroke-width': 1 }); };
      const c1 = spot(); if (c1) box(c1, 4.2, 3, shade(tone, 0.9));
      const c2 = spot(); if (c2) for (const e of [-1.1, 1.1]) { const [X, Y] = W([c2[0] + e * bx.ux, c2[1] + e * bx.uy]); S('circle', { cx: X + 2, cy: Y + 3, r: 0.85 * U, fill: 'rgba(30,40,35,.2)' }, bld); S('circle', { cx: X, cy: Y, r: 0.85 * U, fill: '#e9ecee', stroke: '#b9c0c6', 'stroke-width': 1.5 }, bld); }
      if (bx.ha > 12) { const c3 = spot(); if (c3) for (const e of [-1.6, 0, 1.6]) box([c3[0] + e * bx.ux, c3[1] + e * bx.uy], 1.1, 0.9, '#c4cace'); } }
    if (b.n) { const [x, y] = W(labelAt), small = ['警衛室', '集會台', '體育器材室', '地下學生餐廳'].includes(b.n); S('text', { x, y: y + 8, 'text-anchor': 'middle', 'font-size': small ? 15 : 24, fill: 'rgba(20,30,26,.82)', stroke: 'rgba(255,255,255,.6)', 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, labels).textContent = SHORT[b.n] || b.n; }
  });

  // canopy over the ramp mouth, leaning like the buildings: a striped header beam facing the driver, a flat roof behind it
  const canopyTop = LEAN * GARAGE.h;
  { const { x0, x1, mouth, end } = GARAGE, a = x0 - 0.35, b = x1 + 0.35, s = canopyTop;
    pattern('hazard', 10, (p, z) => { p.setAttribute('patternTransform', 'skewX(-35)'); rect(p, 0, 0, z, z, '#f2c230'); rect(p, 0, 0, z / 2, z, '#2b2f35'); });
    S('path', { d: quadM(a, mouth + s, b, end + s), fill: 'rgba(30,40,35,.2)', transform: 'translate(3 4)' }, bld);
    S('path', { d: quadM(a, mouth, b, mouth + s), fill: 'url(#hazard)', stroke: 'rgba(0,0,0,.4)', 'stroke-width': 0.8 }, bld);
    S('path', { d: quadM(a, mouth + s, b, end + s), fill: '#d3d7da', stroke: 'rgba(255,255,255,.65)', 'stroke-width': 1.6, 'stroke-linejoin': 'round', id: 'garage-canopy' }, bld);
    let seams = ''; for (let x = a + 1.2; x < b - 0.6; x += 1.2) seams += poly([[x, mouth + s + 0.25], [x, end + s - 0.25]]);
    S('path', { d: seams, fill: 'none', stroke: 'rgba(60,70,80,.16)', 'stroke-width': 1 }, bld); }

  // night: one dark wash over the ground, buildings and trees, then the windows of the rooms with a light on (labels and signs stay readable)
  rect(nightShade, -6000, -6000, 12000, 12000, 'rgba(10,18,42,.62)');
  if (litWins) S('path', { d: litWins, fill: '#ffd36b', opacity: 0.85 }, nightGlow);
  // the car park entrance is lit: light spilling out of the mouth, and a row of lamps on each retaining wall
  { const { x0, x1, top, mouth } = GARAGE, rg = S('radialGradient', { id: 'garage-glow' }, defs), lamp = '#ffd36b';
    S('stop', { offset: 0, 'stop-color': lamp, 'stop-opacity': 0.9 }, rg); S('stop', { offset: 1, 'stop-color': lamp, 'stop-opacity': 0 }, rg);
    const [mx, my] = W([(x0 + x1) / 2, mouth - 0.3]); S('ellipse', { cx: mx, cy: my, rx: 3.4 * U, ry: 3 * U, fill: 'url(#garage-glow)' }, nightGlow);
    for (const x of [x0 - 0.17, x1 + 0.17]) for (let y = top + 1.4; y < mouth - 1; y += 2.6) { const [X, Y] = W([x, y]); S('circle', { cx: X, cy: Y, r: 1.1 * U, fill: 'url(#garage-glow)', opacity: 0.5 }, nightGlow); S('circle', { cx: X, cy: Y, r: 0.2 * U, fill: lamp }, nightGlow); } }

  // trees: surveyed street-tree pits, OSM tree rows (one every 7 m) and single trees; each crown is a scalloped blob
  const greens = ['#6fae6b', '#5d9d63', '#83bb72', '#4f8f5c'];
  // Nothing grows on the car park ramp or in the lane leading to it: a tree that would stand there is left out, and the
  // crowns beside it stop short of the retaining walls. (The random numbers are drawn first, so every other tree is unchanged.)
  const laneGap = (x, y) => Math.hypot(Math.max(GARAGE.x0 - x, 0, x - GARAGE.x1), Math.max(GARAGE.top - 6.8 - y, 0, y - GARAGE.end - canopyTop));
  // One surveyed pit on 愛國西路 is left out as well: it stands 1.7 m from the visitor's route, 4 m nearer than the rest
  // of its row, and its crown reached across the lane on the way to the gate.
  const NO_TREE = [[39.1, -105.3]];
  const tree = ([x, y], rad) => {
    const tone = greens[Math.floor(r() * greens.length)], n = 7, rot = r() * 6.28, gap = laneGap(x / U, -y / U); let d = '';
    if (gap < 1.5 || NO_TREE.some(([tx, ty]) => Math.hypot(x / U - tx, -y / U - ty) < 0.5)) return; rad = Math.min(rad, (gap - 0.35) * U);
    TREES.push([x / U, -y / U, rad / U]);
    for (let k = 0; k <= n; k++) { const a = rot + k / n * Math.PI * 2, px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad; d += k ? `A${(rad * 0.5).toFixed(1)} ${(rad * 0.5).toFixed(1)} 0 0 1 ${px.toFixed(1)} ${py.toFixed(1)}` : `M${px.toFixed(1)} ${py.toFixed(1)}`; }
    S('circle', { cx: x + rad * 0.22, cy: y + rad * 0.3, r: rad * 1.05, fill: 'rgba(30,60,35,.2)' }, trees);
    S('path', { d: d + 'Z', fill: tone, stroke: shade(tone, 0.82), 'stroke-width': 1.2 }, trees);
    S('circle', { cx: x - rad * 0.22, cy: y - rad * 0.26, r: rad * 0.5, fill: 'rgba(255,255,255,.17)' }, trees); };
  B.trees.forEach((t) => tree(W(t), (2.0 + r() * 1.3) * U));
  B.treeRows.forEach((row) => { for (let i = 1; i < row.length; i++) { const a = row[i - 1], b = row[i], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7)); for (let k = 0; k < n; k++) tree(W([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]), (2.2 + r() * 1.3) * U); } });

  // bus stops, named as on the map
  B.points.filter((p) => p.k === 'bus_stop' && Math.abs(p.p[0]) < 200 && Math.abs(p.p[1]) < 200).forEach((p) => { const [x, y] = W(p.p); rect(signs, x - 9, y - 9, 18, 18, '#2b6cb0', 4, { stroke: '#fff', 'stroke-width': 2 }); S('text', { x: x + 15, y: y + 5, 'font-size': 13, fill: 'rgba(20,30,40,.8)', stroke: 'rgba(255,255,255,.7)', 'stroke-width': 3, 'paint-order': 'stroke' }, signs).textContent = p.n; });

  // signs
  const sign = (m, txt, w = 120) => {
    const [x, y] = W(m);
    rect(signs, x - w / 2 + 3, y - 15, w, 36, 'rgba(0,0,0,.2)', 8);
    rect(signs, x - w / 2, y - 19, w, 36, '#013893', 8);
    S('text', { x, y: y + 6, 'text-anchor': 'middle', 'font-size': 18, fill: '#fff' }, signs).textContent = txt;
  };
  sign([-33, -95.5], '大門 · 愛國西路1號', 190);
  sign([-3.5, -42.2], '停車場入口 →', 150);
  // P at every mapped car park entrance; the one this route ends at carries it on its canopy, clear of the car and the barrier
  B.points.filter((p) => p.k === 'parking_entrance').forEach((p) => { const here = laneGap(...p.p) < 1, [x, y] = W(here ? [(GARAGE.x0 + GARAGE.x1) / 2, (GARAGE.mouth + GARAGE.end) / 2 + canopyTop] : p.p); S('circle', { cx: x, cy: y, r: 20, fill: '#1f5fa8', stroke: '#fff', 'stroke-width': 3, ...(here ? { id: 'garage-p' } : {}) }, signs); S('text', { x, y: y + 9, 'text-anchor': 'middle', 'font-size': 26, fill: '#fff' }, signs).textContent = 'P'; });

  // barrier across the way in, island to kerb (pivot on the island, so that the open arm lies along it and not across the side road); drawn closed, rotated open by draw()
  barrierEl = g(signs);
  const [bx, by] = BARRIER;
  rect(barrierEl, bx - 2, by - 4, 116, 8, '#fff', 4, { stroke: '#b3261e', 'stroke-width': 2 });
  for (let i = 0; i < 4; i++) rect(barrierEl, bx + 94 - i * 28, by - 4, 12, 8, '#d93a2b');
  S('circle', { cx: bx, cy: by, r: 8, fill: '#3b4046' }, signs);
  // barrier across the way out, island to kerb; nobody leaves in this story, so it stays down
  { const [ox, oy] = BARRIER_OUT, out = S('g', { id: 'barrier-out' }, signs);
    rect(out, ox - 111, oy - 4, 113, 8, '#fff', 4, { stroke: '#b3261e', 'stroke-width': 2 });
    for (let i = 0; i < 4; i++) rect(out, ox - 103 + i * 27, oy - 4, 12, 8, '#d93a2b');
    S('circle', { cx: ox, cy: oy, r: 8, fill: '#3b4046' }, out); }
  barrier2El = g(signs);
  { const [qx, qy] = BARRIER2;
    rect(barrier2El, qx - 66, qy - 4, 68, 8, '#fff', 4, { stroke: '#b3261e', 'stroke-width': 2 });
    for (let i = 0; i < 3; i++) rect(barrier2El, qx - 60 + i * 22, qy - 4, 10, 8, '#d93a2b');
    S('circle', { cx: qx, cy: qy, r: 8, fill: '#3b4046' }, signs); }
  // headlight beams (shown at night), in the car's own coordinates
  { const lg = S('linearGradient', { id: 'beam-grad', x1: 0, y1: -25, x2: 0, y2: -95, gradientUnits: 'userSpaceOnUse' }, defs);
    S('stop', { offset: 0, 'stop-color': '#fff3c4', 'stop-opacity': 0.8 }, lg); S('stop', { offset: 1, 'stop-color': '#fff3c4', 'stop-opacity': 0 }, lg); }

  // the visitor's car: same family as the traffic, drawn at true size with parts that react (steered front wheels,
  // brake lights, reversing lights, indicators). draw() scales it up a little so it stays easy to find.
  carEl = g(world);
  const body = g(carEl); body.setAttribute('id', 'hero-car');
  // an original mid-engine sports car: low and wide, cabin set forward, engine cover with louvres, side intakes, rear wing
  const hw = 11.6, hl = 27, RED = '#d8262b', EDGE = '#8e1418', DARK = '#1c2228';
  rect(body, -hw + 2.5, -hl + 3.5, 2 * hw, 2 * hl, 'rgba(0,0,0,.26)', 9);
  S('path', { d: 'M-9 -25L-20 -95L-3 -95L-5 -25ZM9 -25L20 -95L3 -95L5 -25Z', fill: 'url(#beam-grad)', class: 'beam' }, body);
  for (const [sx, y, cls, tw] of [[-1, -17, 'fw', 4], [1, -17, 'fw', 4], [-1, 16, 'rw', 5], [1, 16, 'rw', 5]]) { const wg = S('g', { class: cls, transform: `translate(${sx * (cls === 'fw' ? 9.9 : 10.6)} ${y})` }, body); rect(wg, -tw / 2, -4.8, tw, 9.6, '#16191c', 1.6); }
  S('path', { d: 'M-6 -27Q0 -28.6 6 -27Q10 -25.6 10.6 -20L11.2 -10Q10.2 -4 10.4 2Q12 8 12 14L11.6 23Q11 27 7 27.2H-7Q-11 27 -11.6 23L-12 14Q-12 8 -10.4 2Q-10.2 -4 -11.2 -10L-10.6 -20Q-10 -25.6 -6 -27Z', fill: RED, stroke: EDGE, 'stroke-width': 0.9, class: 'paint' }, body);
  S('path', { d: 'M-7.5 -25.8Q0 -27 7.5 -25.8M-9.6 -14Q0 -16.5 9.6 -14', stroke: 'rgba(80,10,10,.35)', 'stroke-width': 0.7, fill: 'none' }, body);
  S('path', { d: 'M-4.2 -22.4h2.6v1.2h-2.6zM1.6 -22.4h2.6v1.2h-2.6z', fill: DARK }, body);                     // bonnet vents
  S('path', { d: 'M-8 -11Q0 -13.6 8 -11L6.6 -4H-6.6Z', fill: '#243140' }, body);                               // windscreen
  S('path', { d: 'M-6.4 -10.6Q-2 -12.2 1.6 -12.2L0 -5H-5.4Z', fill: 'rgba(255,255,255,.22)' }, body);
  rect(body, -6.6, -4, 13.2, 7, '#e23a3c', 1.6, { stroke: 'rgba(0,0,0,.25)', 'stroke-width': 0.5, class: 'paint-hi' });        // roof
  S('path', { d: 'M-9.6 -10h1.3L-7.4 3h-1.3ZM9.6 -10h-1.3L7.4 3h1.3Z', fill: '#243140' }, body);              // side glass
  S('path', { d: 'M-6.6 3H6.6L7.6 12H-7.6Z', fill: 'rgba(25,30,36,.82)' }, body);                               // engine cover
  S('path', { d: 'M-6.2 5.5H6.2M-6.6 7.7H6.6M-7 9.9H7', stroke: 'rgba(255,255,255,.22)', 'stroke-width': 0.6 }, body);
  S('path', { d: 'M-10.6 1.5L-8.6 3V8.4L-11.2 9.4ZM10.6 1.5L8.6 3V8.4L11.2 9.4Z', fill: DARK }, body);        // side intakes
  S('path', { d: 'M-13 -8.6h2.4l0.5 2.6h-2.4zM13 -8.6h-2.4l-0.5 2.6h2.4z', fill: EDGE, class: 'edge' }, body);                // mirrors
  rect(body, -10.8, 20, 21.6, 2.8, '#b51d22', 1, { stroke: EDGE, 'stroke-width': 0.7, class: 'paint-lo' });                         // rear wing
  rect(body, -7.2, 18.4, 1.2, 1.8, DARK); rect(body, 6, 18.4, 1.2, 1.8, DARK);
  S('path', { d: 'M-9.6 -24.4L-5.4 -26.3L-5 -25L-9 -23.1ZM9.6 -24.4L5.4 -26.3L5 -25L9 -23.1Z', fill: '#fff6cf', stroke: 'rgba(0,0,0,.25)', 'stroke-width': 0.4 }, body);
  S('path', { d: 'M-10.6 24.4h5v1.8h-5zM10.6 24.4h-5v1.8h5z', class: 'tail' }, body);
  S('path', { d: 'M-2.6 24.6h1.8v1.5h-1.8zM0.8 24.6h1.8v1.5h-1.8z', class: 'rev' }, body);
  for (const [sx, cls] of [[-1, 'ind-l'], [1, 'ind-r']]) S('path', { d: `M${sx * 10.7} -22.6h${-sx * 2.2}v2.2h${sx * 2.2}zM${sx * 11.6} 21.6h${-sx * 2}v2h${sx * 2}z`, class: 'ind ' + cls }, body);
  rect(body, -3.6, 26.1, 7.2, 1.4, '#f4f4f0', 0.4, { stroke: 'rgba(0,0,0,.4)', 'stroke-width': 0.4 });   // plate
})();

/* ---------- application state ----------
   Field rules, working days, records and the sign-in session come from assets/core.js (window.UTP),
   which the plain form, "my applications" and the reviewer's desk use as well. */
const { esc, ymd, normPlate, blankGuest, V, VG, guestOK, store, session, profile, ui } = UTP;
const blankForm = () => profile.fill(UTP.blankForm(), session.user());
const state = { user: session.user(), mode: null, form: blankForm(), submitted: null, query: '' };
const touched = new Set();
const MIN_DATE = UTP.minDate();
const stepOK = {
  unit: () => ['unit', 'applicant', 'email'].every((k) => !V[k](state.form[k], state.form)),
  event: () => ['campus', 'date', 'dateEnd', 'event'].every((k) => !V[k](state.form[k], state.form)),
  guests: () => state.form.guests.length > 0 && state.form.guests.every(guestOK),
};
const allOK = () => stepOK.unit() && stepOK.event() && stepOK.guests();

/* ---------- records ---------- */
const myRecords = () => [...store.mine(state.user), ...store.all().filter((r) => r.demo)];   // the signed-in account's own requests, plus the demo ones
const dateRange = (r) => esc(UTP.dateRange(r));
const chainBlock = (rec) => ui.chain(rec) + ui.nextLine(rec)
  + (rec.returned && !rec.demo && !rec.withdrawn ? `<a class="btn small" href="form.html?edit=${encodeURIComponent(rec.id)}">修改後重送</a>` : '');
store.onChange(() => {                          // a reviewer acted in another tab: show it without a reload
  if (state.submitted) { const r = store.get(state.submitted.id); if (r) state.submitted = r; const dc = document.getElementById('done-chain'); if (dc) dc.innerHTML = chainBlock(state.submitted); }
  renderResults();
});

/* ---------- car colour, sound ---------- */
const CAR_COLOURS = [{ id: 'red', name: '紅', hex: '#d8262b' }, { id: 'yellow', name: '黃', hex: '#f2b705' }, { id: 'blue', name: '藍', hex: '#1f5fa8' },
  { id: 'green', name: '綠', hex: '#1b7a4a' }, { id: 'white', name: '白', hex: '#eef0f2' }, { id: 'black', name: '黑', hex: '#2a2e33' }];
let carColour = (() => { try { return localStorage.getItem('utp-car') || 'red'; } catch { return 'red'; } })();
const mix = (hex, to, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('');
const carHex = () => (CAR_COLOURS.find((c) => c.id === carColour) || CAR_COLOURS[0]).hex;
function setCarColour(id) {
  carColour = CAR_COLOURS.some((c) => c.id === id) ? id : 'red';
  const hex = carHex(), s = document.getElementById('hero-car').style;
  s.setProperty('--car', hex); s.setProperty('--car-hi', mix(hex, 255, 0.14)); s.setProperty('--car-lo', mix(hex, 0, 0.15)); s.setProperty('--car-edge', mix(hex, 0, 0.42));
  try { localStorage.setItem('utp-car', carColour); } catch { /* not remembered */ }
  document.querySelectorAll('.sw').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.colour === carColour)));
  const b = document.getElementById('btn-car'); b.style.setProperty('--c', hex); b.title = `車色：${CAR_COLOURS.find((c) => c.id === carColour).name}`;   // the button wears the current colour
}
let audioCtx = null, soundOn = true;
function beep(freqs, dur = 0.13) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime;
    freqs.forEach((f, i) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(), s = t0 + i * (dur + 0.05);
      o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.16, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
      o.connect(g).connect(audioCtx.destination); o.start(s); o.stop(s + dur + 0.02); });
  } catch { /* no audio on this device */ }
}

/* ---------- sections ---------- */
const flow = $('#flow');
const SECTIONS = {
  hero: { len: STN.hero, name: '起點', html: () => `
    <p class="eyebrow">課程作品 · 非學校官方系統</p>
    <h1>循校園行車動線，<br>逐步完成臨時停車申請</h1>
    <p>本申請於單一頁面完成，請按「下一步」<span class="scroll-only">或向下捲動頁面</span>依序前進，並於各停靠點填寫資料。本日送件，最早可申請 <strong id="earliest">${(() => { const d = UTP.parseYmd(MIN_DATE); return `${d.getMonth() + 1} 月 ${d.getDate()} 日（${'日一二三四五六'[d.getDay()]}）`; })()}</strong>之活動；填寫前請備妥各車輛之車號、貴賓姓名、聯絡電話及進出時間。</p>
    <div class="start"><button class="btn small" type="button" data-nav="start">開始 →</button><span class="cue scroll-only"><i></i>或往下捲動</span></div>
    <p class="alt">常常申請<span class="scroll-only">、趕時間，或不方便捲動</span><span class="steps-only">或趕時間</span>？<a href="form.html">改用快速表單</a></p>` },

  login: { len: STN.login, name: '登入', blocked: '登入後柵欄才會升起', html: () => state.user ? `
    <p class="eyebrow">01 · 博愛校區大門</p>
    <h2>已登入，柵欄已升起</h2>
    <p class="okline" id="login-ok">歡迎回來，${esc(state.user)}。</p>
    <p><button class="linkbtn" id="btn-signout" type="button">換一個帳號</button></p>` : `
    <p class="eyebrow">01 · 博愛校區大門</p>
    <h2>先登入，柵欄才會升起</h2>
    <p class="note warn">展示用登入：任何帳號密碼皆可通過，資料不會送出。請勿輸入真實密碼。</p>
    <label class="field"><span class="lab">帳號</span><input id="f-account" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" placeholder="單位帳號或員工編號"><span class="err"></span></label>
    <label class="field"><span class="lab">密碼</span><input id="f-password" type="password" autocomplete="off" enterkeyhint="go" placeholder="輸入後按 Enter"><span class="err"></span></label>
    <button class="btn" id="btn-login" type="button">登入</button>
    <p class="okline" id="login-ok" hidden></p>` },

  choose: { len: STN.choose, name: '選擇服務', blocked: '選一項服務就能繼續', html: () => `
    <p class="eyebrow">02 · 行政大樓前岔路</p>
    <h2>今天要辦什麼？</h2>
    <p>點選，或直接按鍵盤 1／2。</p>
    <div class="opts">
      <button class="opt" id="btn-apply" type="button" data-mode="apply" aria-pressed="false"><kbd>1</kbd><span><strong>申請臨時停車</strong><small>為活動貴賓的車輛提出申請，右轉往停車場入口</small></span></button>
      <button class="opt" id="btn-search" type="button" data-mode="search" aria-pressed="false"><kbd>2</kbd><span><strong>查詢申請進度</strong><small>用申請編號或車號查簽核狀態，左轉停在行政大樓前</small></span></button>
    </div>` },

  unit: { len: STN.unit, name: '申請單位', blocked: '填完這一步就能繼續前進', next: 'event', html: () => `
    <p class="eyebrow">03 · 行政大樓前</p>
    <h2>誰提出申請？</h2>
    ${field('unit', '申請單位', { placeholder: '例：體育學系' })}
    ${field('applicant', '申請人', { autocomplete: 'off' })}
    ${field('email', 'Email', { type: 'email', inputmode: 'email', placeholder: 'name@utaipei.edu.tw', autocapitalize: 'none' })}` },

  event: { len: STN.event, name: '活動資訊', blocked: '填完這一步就能繼續前進', next: 'guests', html: () => `
    <p class="eyebrow">04 · 中正堂北側</p>
    <h2>哪一場活動？</h2>
    <div class="field" role="radiogroup" aria-labelledby="lab-campus"><span class="lab" id="lab-campus">停車校區 <span class="hint">（本版場景為博愛校區）</span></span>
      <div class="seg">
        <label><input type="radio" name="campus" id="campus-boai" value="博愛校區" ${state.form.campus === '博愛校區' ? 'checked' : ''}><span>博愛校區</span></label>
        <label><input type="radio" name="campus" id="campus-tianmu" value="天母校區" ${state.form.campus === '天母校區' ? 'checked' : ''}><span>天母校區</span></label>
      </div><span class="err" id="err-campus"></span>
      <p class="note" id="tianmu-note" ${state.form.campus === '天母校區' ? '' : 'hidden'}>天母校區的場景還沒做，車子會先沿博愛校區的示範路線走；申請仍會記錄為天母校區。</p></div>
    ${field('date', `活動開始日期 <span class="hint">（須 2 個工作天前提出，已扣除國定假日）</span>`, { type: 'date', min: MIN_DATE })}
    ${field('dateEnd', `活動結束日期 <span class="hint">（單日活動免填）</span>`, { type: 'date', min: MIN_DATE, 'data-from': 'f-date' })}
    ${field('event', '活動名稱', {})}` },

  guests: { len: STN.guests, name: '貴賓名單', blocked: '每輛車的資料都填完就能繼續', next: 'confirm', html: () => `
    <p class="eyebrow">05 · 公誠樓前</p>
    <h2>哪些車要進來？</h2>
    <p class="note">本校採車牌辨識系統，請務必確認車號正確。</p>
    <div id="guest-list"></div>
    <button class="btn ghost small" id="btn-add" type="button">＋ 再加一輛</button>` },

  confirm: { len: STN.confirm, name: '確認送出', blocked: '確認無誤後送出申請', html: () => `
    <p class="eyebrow">06 · 公誠樓東側</p>
    <h2>確認後送出</h2>
    <div id="summary"></div>
    <section class="rulebox" aria-labelledby="rules-h"><h3 id="rules-h">注意事項</h3><ol class="rules"><li>車輛請依規定路線及限速行駛，並停放於停車格內；違規者日後不再受理申請。</li><li>本校僅提供停車空間，不負車輛保管責任。</li></ol></section>
    <label class="agree"><input type="checkbox" id="f-agree" ${state.form.agree ? 'checked' : ''}><span>我已確認車號正確，並同意上述注意事項。</span></label>
    <button class="btn" id="btn-submit" type="button" disabled>送出申請</button>` },

  done: { len: () => total.apply, name: '已送出', html: () => `
    <p class="eyebrow">07 · 停車場入口</p>
    <h2>申請已送出</h2>
    <p class="bigid plate" id="done-id">${esc(state.submitted.id)}</p>
    <div id="done-chain">${chainBlock(state.submitted)}</div>
    <p class="note">本站是課程作品，紀錄只存在這個瀏覽器，不會真的送到學校。接下來<a id="link-review" href="review.html?id=${encodeURIComponent(state.submitted.id)}">到審核端處理這一筆</a>，結果會顯示在這裡和「我的申請」。</p>
    <div class="acts"><a class="btn small" id="link-status" href="status.html">到我的申請</a><button class="btn ghost small" id="btn-track" type="button">在地圖上查詢</button><button class="btn ghost small" id="btn-again" type="button">再申請一筆</button></div>` },

  search: { len: () => total.search, name: '查詢進度', html: () => `
    <p class="eyebrow">03 · 行政大樓前</p>
    <h2>查詢申請進度</h2>
    <p class="note">下面是這個帳號最需要留意的一筆申請：有退回的先列，其次是簽核中最新的一筆。要修改、撤回或看完整清單，請到<a href="status.html">我的申請</a>。</p>
    <label class="field"><span class="lab">用申請編號或車號篩選</span><input id="f-q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="例：UT-DEMO-101 或 ABC-1234" value="${esc(state.query)}"></label>
    <div id="results" aria-live="polite"></div>` },
};

function field(key, label, a) {
  const attrs = Object.entries({ type: 'text', enterkeyhint: 'next', ...a }).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
  return `<label class="field"><span class="lab">${label}</span><input id="f-${key}" data-key="${key}" ${attrs} value="${esc(state.form[key])}"><span class="err"></span></label>`;
}
const secEl = (id) => document.getElementById('s-' + id);
const cardIO = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add('in')), { threshold: 0.15 }) : null;

// Scrolling is one way to move; every card also has plain buttons, for people who do not expect a page to work by scrolling.
const NAV = { login: { prev: true, next: '進入校園 →', hidden: () => !state.user }, choose: { prev: true }, unit: { prev: true, next: '下一步 →' }, event: { prev: true, next: '下一步 →' },
  guests: { prev: true, next: '下一步 →' }, confirm: { prev: true }, search: { prev: true, prevLabel: '← 回到選擇' }, done: {} };
function navHTML(id) {
  const n = NAV[id]; if (!n || (!n.prev && !n.next)) return '';
  return `<div class="nav">${n.prev ? `<button class="btn ghost small" type="button" data-nav="prev">${n.prevLabel || '← 上一步'}</button>` : ''}${n.next ? `<button class="btn small" type="button" data-nav="next" ${n.hidden && n.hidden() ? 'hidden' : ''}>${n.next}</button>` : ''}</div>`;
}
function step(dir, from) {
  const sec = secEl(from); if (!sec) return;
  if (dir < 0) { const p = sec.previousElementSibling; if (p) goTo(p.dataset.id, false); return; }
  if (stepOK[from] && !stepOK[from]()) {            // not complete yet: say what is missing instead of moving
    touchAll(sec); if (from === 'event' && V.campus(state.form.campus)) $('#err-campus').textContent = V.campus('');
    (sec.querySelector('input[aria-invalid=true]') || sec.querySelector('input:not(:disabled)'))?.focus(); return;
  }
  const n = sec.nextElementSibling; if (n) goTo(n.dataset.id);
}
function ensure(id) {
  if (secEl(id)) return secEl(id);
  const sec = document.createElement('section');
  sec.className = 'step' + (id === 'hero' ? ' hero' : ''); sec.id = 's-' + id; sec.dataset.id = id;
  sec.setAttribute('aria-label', SECTIONS[id].name);
  sec.innerHTML = `<div class="card">${SECTIONS[id].html()}${navHTML(id)}</div>`;
  // the gap before a card grows with the length of the drive to it (1.2 vh per metre, 35–70 vh), so scrolling moves the car at a similar pace on every leg
  const prevSec = flow.lastElementChild;
  if (prevSec && prevSec.dataset.id !== 'hero') sec.style.marginTop = Math.max(35, Math.min(70, Math.abs(lenOf(id) - lenOf(prevSec.dataset.id)) / U * 1.2)).toFixed(0) + 'vh';
  flow.appendChild(sec);
  const card = sec.firstElementChild;
  if (cardIO && !reduceMotion) cardIO.observe(card); else card.classList.add('in');
  if (id === 'guests') renderGuests();
  if (id === 'confirm') renderSummary();
  if (id === 'search') renderResults();
  layout();
  return sec;
}
function truncateAfter(id) { const s = secEl(id); while (s && s.nextElementSibling) s.nextElementSibling.remove(); layout(); }
// On a phone (the same breakpoint as the phone styles) nothing drives by scrolling: one step is in view at a time, as a
// sheet under the map strip, and the buttons move between steps. stepId is the step in view; in scroll mode it follows the
// scroll (updateHud), so that turning a phone or resizing a window lands on the same step in the other mode.
let stepId = 'hero', drive = null;            // drive: the car's run to stepId's stop { from, t0, ms }, see targetLen()
const stepMode = () => mobileMQ.matches;
function placeSteps() {
  const on = stepMode();
  if (on && !secEl(stepId)) stepId = flow.lastElementChild?.dataset.id || 'hero';
  let passed = false;
  for (const sec of flow.children) {            // the sheets before the step in view wait off-screen to the left, the ones after it to the right
    const here = sec.dataset.id === stepId;
    if (on) sec.dataset.pos = here ? 'cur' : passed ? 'after' : 'before'; else delete sec.dataset.pos;
    sec.inert = on && !here;
    if (here) passed = true;
  }
}
let glide = null;
function glideTo(top, ms) {
  if (reduceMotion) { glide = null; scrollTo(0, top); pendingY = null; return; }
  const y0 = scrollY, t0 = performance.now(), me = glide = {};
  (function frame(now) {
    if (glide !== me) return;                                   // superseded, or the person took over (see listeners below)
    const t = Math.min(1, Math.max(0, (now - t0) / ms)), e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    scrollTo(0, y0 + (top - y0) * e);
    if (t < 1) requestAnimationFrame(frame); else { glide = null; pendingY = null; }
  })(t0);
}
for (const ev of ['wheel', 'touchstart']) addEventListener(ev, () => { glide = null; pendingY = null; }, { passive: true });
addEventListener('keydown', (e) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key) && !e.target.closest?.('input')) { glide = null; pendingY = null; } });
function goTo(id, focus = true) {
  const sec = secEl(id); if (!sec) return;
  const card = sec.firstElementChild;
  layout();
  const k = knots.find((x) => x.id === id);
  // drive there at a steady pace (about 14 m/s, 1.2–3.2 s) instead of the browser's fixed quick scroll, which made longer legs look rushed
  const ms = Math.max(1200, Math.min(3200, Math.abs(k.len - cur) / U / 14 * 1000));
  if (stepMode()) {                              // phone: this step's sheet slides in while the car drives to its stop in the strip above
    if (id !== stepId) {
      const old = secEl(stepId), onward = !old || !!(old.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING);
      drive = reduceMotion ? null : { from: cur, t0: performance.now(), ms }; stepId = id; placeSteps(); showColours(false);
      if (onward) sec.scrollTop = 0;               // a step ahead opens at its top; going back, a sheet is where it was left
    }
    kick(); updateHud();
  } else {
    pendingY = Math.min((k.y0 + k.y1) / 2, document.documentElement.scrollHeight - innerHeight);
    glideTo(pendingY, ms);
  }
  // With a keyboard, typing can start on arrival. On a touch screen a focused field would bring the on-screen keyboard up
  // over the card and the drive, so there the field in use is let go and the next one waits to be tapped.
  if (touchMQ.matches) { if (document.activeElement?.matches?.('input, textarea')) document.activeElement.blur(); }
  else if (focus) card.querySelector('input:not([type=radio]):not([type=checkbox]):not(:disabled), input[type=radio]:checked, input[type=radio]')?.focus({ preventScroll: true });
}

/* ---------- renderers for the dynamic bits ---------- */
function renderGuests() {
  const box = $('#guest-list'); if (!box) return;
  const many = state.form.guests.length > 1, dis = state.submitted ? 'disabled' : '';
  const gi = (i, k, label, a) => { const attrs = Object.entries({ type: 'text', enterkeyhint: 'next', ...a }).map(([x, v]) => `${x}="${esc(v)}"`).join(' '); return `<label class="field"><span class="lab">${label}</span><input id="g-${i}-${k}" data-g="${i}.${k}" ${attrs} ${dis} value="${esc(state.form.guests[i][k])}"><span class="err"></span></label>`; };
  box.innerHTML = state.form.guests.map((g, i) => `
    <div class="guest"><header><span>第 ${i + 1} 輛</span>${many && !state.submitted ? `<button class="linkbtn danger" type="button" data-remove="${i}">移除</button>` : ''}</header>
      ${gi(i, 'plate', '車號', { class: 'plate', placeholder: 'ABC-1234', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 9 })}
      <div class="row2 np">${gi(i, 'name', '姓名', { autocomplete: 'off' })}${gi(i, 'phone', '聯絡電話', { type: 'tel', inputmode: 'tel', placeholder: '0912345678', autocomplete: 'off' })}</div>
      <div class="row2">${gi(i, 'from', '進入時間', { type: 'time' })}${gi(i, 'to', '離開時間', { type: 'time', 'data-from': `g-${i}-from`, 'data-overnight': `g-${i}-overnight` })}</div>
      <label class="agree small"><input type="checkbox" id="g-${i}-overnight" data-g="${i}.overnight" ${g.overnight ? 'checked' : ''} ${dis}><span>隔天才離開（跨日停放）</span></label>
    </div>`).join('');
  box.querySelectorAll('input').forEach((el) => touched.has(el.id) && showErr(el));
  layout();
}
function renderSummary() {
  const box = $('#summary'); if (!box) return;
  const f = state.form;
  box.innerHTML = `<dl class="sum">
      <dt>申請單位</dt><dd>${esc(f.unit)}</dd><dt>申請人</dt><dd>${esc(f.applicant)}（${esc(f.email)}）</dd>
      <dt>停車校區</dt><dd>${esc(f.campus)}</dd><dt>活動</dt><dd>${dateRange(f)}　${esc(f.event)}</dd></dl>
    <ul class="cars">${f.guests.map((g) => `<li><span class="plate">${esc(g.plate)}</span><span>${esc(g.name)}</span><span>${esc(g.from)}–${esc(g.to)}${g.overnight ? '（隔日）' : ''}</span></li>`).join('')}</ul>
    ${allOK() ? '' : '<p class="note warn">前面還有欄位沒填完或格式不符，請<span class="scroll-only">往上捲動</span><span class="steps-only">回到前面的步驟</span>修正。</p>'}`;
  const btn = $('#btn-submit'); if (btn) btn.disabled = !(allOK() && f.agree) || !!state.submitted;
  layout();
}
// With nothing typed, the stop shows one application in full: one sent back if there is any (it needs the applicant),
// else the newest still being signed, else the newest. One line counts what else is open. Typing filters, as before.
const RANK = { returned: 0, head: 1, office: 1, done: 2, withdrawn: 3 };
const recCard = (r) => `<article class="rec"><h3><span class="plate">${esc(r.id)}</span>${ui.tag(r)}${r.demo ? '<span class="tag muted">示範資料</span>' : ''}</h3>
      <p class="meta">${dateRange(r)}　${esc(r.event)}　${esc(r.campus)}<br>車號：${r.guests.map((g) => `<span class="plate">${esc(g.plate)}</span>`).join('、')}</p>${chainBlock(r)}</article>`;
function renderResults() {
  const box = $('#results'); if (!box) return;
  const q = state.query.trim();
  if (!q) {
    const own = store.mine(state.user).sort((a, b) => (RANK[UTP.statusOf(a).key] - RANK[UTP.statusOf(b).key]) || (a.createdAt < b.createdAt ? 1 : -1));
    box.innerHTML = own.length
      ? recCard(own[0]) + (() => {
        const rest = own.slice(1).map((r) => UTP.statusOf(r).key), back = rest.filter((k) => k === 'returned').length, wait = rest.filter((k) => k === 'head' || k === 'office').length;
        const open = [back && `${back} 筆退回`, wait && `${wait} 筆簽核中`].filter(Boolean).join('、');
        return `<p class="note">${open ? `另有 ${open}。` : `共 ${own.length} 筆。`}${own.length > 1 ? '<a href="status.html">到我的申請看全部</a>' : ''}</p>`;
      })()
      : `<p class="note"><strong>帳號「${esc(state.user || '')}」在這個瀏覽器還沒有送出過申請。</strong>想先看看畫面，可以輸入示範編號 <span class="plate">UT-DEMO-101</span>。</p>
        <div class="acts"><button class="btn small" type="button" data-mode="apply">改為申請臨停</button></div>`;
    layout(); return;
  }
  const hit = store.find(q, myRecords());
  box.innerHTML = hit.length ? hit.map(recCard).join('')
    : `<p class="note warn">找不到符合「${esc(q)}」的申請。只查得到帳號「${esc(state.user || '')}」在這個瀏覽器送出的申請，以及示範資料。</p>`;
  layout();
}
function showErr(el) {
  let msg = '';
  if (el.dataset.key) msg = V[el.dataset.key](state.form[el.dataset.key], state.form);
  else if (el.dataset.g) { const [i, k] = el.dataset.g.split('.'); const g = state.form.guests[i]; if (g && VG[k]) msg = VG[k](g[k], g); }
  else if (el.id === 'f-account' || el.id === 'f-password') msg = V[el.id.slice(2)](el.value);
  const err = el.closest('.field')?.querySelector('.err'); if (err) err.textContent = msg;
  el.setAttribute('aria-invalid', msg ? 'true' : 'false');
  return msg;
}
const touchAll = (sec) => sec.querySelectorAll('input[data-key], input[data-g], #f-account, #f-password').forEach((el) => { touched.add(el.id); showErr(el); });

/* ---------- actions ---------- */
function login() {
  const a = $('#f-account'), p = $('#f-password');
  touchAll(secEl('login'));
  if (V.account(a.value)) return a.focus();
  if (V.password(p.value)) return p.focus();
  state.user = session.signIn(a.value); p.value = '';      // the password is checked for presence only and never kept
  profile.fill(state.form, state.user);
  ui.header('apply.html');                     // the account now shows in the header
  a.disabled = p.disabled = true; $('#btn-login').disabled = true; $('#btn-login').textContent = '已登入';
  const ok = $('#login-ok'); ok.hidden = false; ok.innerHTML = `歡迎，${esc(state.user)}。柵欄已升起，<span class="scroll-only">繼續往下捲動進入校園。</span><span class="steps-only">按「進入校園」繼續。</span>`;
  ensure('choose'); kick(); beep([880]);
  const nx = secEl('login').querySelector('[data-nav=next]'); nx.hidden = false; nx.focus({ preventScroll: true });
}
function setMode(mode, opts = {}) {
  if (state.mode !== mode) {
    state.mode = mode;
    truncateAfter('choose');
    if (cur > FORK_LEN) cur = FORK_LEN;      // the two routes only share the stretch before the fork
  }
  document.querySelectorAll('.opt').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const first = mode === 'apply' ? 'unit' : 'search';
  if (mode === 'apply' && state.submitted && !secEl('unit')) { state.form = blankForm(); state.submitted = null; touched.clear(); }   // coming back after a finished application starts a new one
  ensure(first);
  if (mode === 'apply') unlockFrom('unit');
  if (opts.go !== false) goTo(first);
  kick();
}
function unlockFrom(id) { while (SECTIONS[id]?.next && stepOK[id]()) { id = SECTIONS[id].next; ensure(id); } }
function submit() {
  if (!(allOK() && state.form.agree) || state.submitted) return;
  const rec = store.submit(state.form, state.user); if (!rec) return;
  state.submitted = rec; profile.save(state.user, state.form);
  for (const id of ['unit', 'event', 'guests', 'confirm']) secEl(id)?.querySelectorAll('input, button:not([data-nav])').forEach((el) => { el.disabled = true; });
  renderGuests();
  $('#btn-submit').textContent = '已送出';
  ensure('done'); goTo('done', false); beep([880, 1175]);
}
function again() {
  state.form = blankForm(); state.submitted = null; touched.clear();
  truncateAfter('choose'); ensure('unit'); unlockFrom('unit'); goTo('unit');
}

/* ---------- events (delegated) ---------- */
flow.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.key) { state.form[el.dataset.key] = el.value; if (el.dataset.key === 'date') { const e2 = $('#f-dateEnd'); if (e2 && e2.value) { touched.add(e2.id); showErr(e2); } } }
  else if (el.name === 'campus') { state.form.campus = el.value; $('#err-campus').textContent = ''; $('#tianmu-note').hidden = el.value !== '天母校區'; layout(); }
  else if (el.dataset.g) {
    const [i, k] = el.dataset.g.split('.');
    if (k === 'plate' && !e.isComposing) { const s = el.selectionStart; el.value = el.value.toUpperCase(); try { el.setSelectionRange(s, s); } catch { /* not all types support it */ } }
    state.form.guests[i][k] = el.type === 'checkbox' ? el.checked : el.value;
    if (k === 'from' || k === 'overnight') { const to = document.getElementById(`g-${i}-to`); if (to && touched.has(to.id)) showErr(to); }
  }
  else if (el.id === 'f-agree') state.form.agree = el.checked;
  else if (el.id === 'f-q') { state.query = el.value; renderResults(); return; }
  else return;
  if (touched.has(el.id)) showErr(el);
  const id = el.closest('.step').dataset.id;
  if (stepOK[id]) unlockFrom(id);
  renderSummary(); updateHud();
});
flow.addEventListener('focusout', (e) => { const el = e.target; if (el.matches?.('input[data-key], input[data-g]') && el.value !== '') { touched.add(el.id); showErr(el); } });
flow.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.nav) step(b.dataset.nav === 'prev' ? -1 : 1, b.closest('.step').dataset.id);
  else if (b.id === 'btn-login') login();
  else if (b.dataset.mode) setMode(b.dataset.mode);
  else if (b.id === 'btn-add') { state.form.guests.push(blankGuest()); renderGuests(); renderSummary(); updateHud(); document.getElementById(`g-${state.form.guests.length - 1}-plate`)?.focus(); }
  else if (b.dataset.remove) { state.form.guests.splice(+b.dataset.remove, 1); touched.forEach((t) => t.startsWith('g-') && touched.delete(t)); renderGuests(); unlockFrom('guests'); renderSummary(); updateHud(); }
  else if (b.id === 'btn-submit') submit();
  else if (b.id === 'btn-again') again();
  else if (b.id === 'btn-track') { state.query = state.submitted.id; setMode('search'); }
  else if (b.id === 'btn-signout') { session.signOut(); location.reload(); }
});
// Enter moves on: next field, then next step. Typing is never interpreted as a shortcut.
flow.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  const el = e.target; if (el.tagName !== 'INPUT' || el.type === 'checkbox') return;
  e.preventDefault();
  const sec = el.closest('.step'), id = sec.dataset.id;
  const inputs = [...sec.querySelectorAll('input:not(:disabled)')].filter((x) => x.type !== 'radio' || x.checked || !sec.querySelector(`input[name="${x.name}"]:checked`));
  const nxt = inputs[inputs.indexOf(el) + 1];
  if (nxt && nxt.type !== 'checkbox') return nxt.focus();
  if (id === 'login') return login();
  if (nxt) return nxt.focus();
  touchAll(sec);
  if (id === 'event' && V.campus(state.form.campus)) $('#err-campus').textContent = V.campus('');
  const next = sec.nextElementSibling;
  if (next) goTo(next.dataset.id);
});
addEventListener('keydown', (e) => {
  if ((e.key !== '1' && e.key !== '2') || e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!secEl('choose') || nearest() !== 'choose') return;
  e.preventDefault();                       // otherwise the digit is typed into the field that receives focus next
  setMode(e.key === '1' ? 'apply' : 'search');
});

/* ---------- scroll → distance along the route ---------- */
let knots = [], cur = STN.hero, barrier = 0, barrier2 = 0, raf = 0, view = { s: 1, fx: 0, fy: 0 };
const lenOf = (id) => typeof SECTIONS[id].len === 'function' ? SECTIONS[id].len() : SECTIONS[id].len;
// Everything is laid out by 100vh rather than innerHeight. On a desktop the two are equal. In a phone browser 100vh holds
// still while innerHeight changes every time the address bar slides away or back, which would rescale the map mid-scroll.
const vhProbe = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;top:0;left:0;width:0;height:100vh;visibility:hidden;pointer-events:none' }));
let wasSteps = stepMode();
function layout() {
  // a phone turned on its side, a window dragged across the breakpoint: the same step, the other way of moving
  const flipped = wasSteps !== stepMode(); wasSteps = stepMode();
  if (flipped) { drive = glide = pendingY = null; setKeyboard(0); }
  placeSteps();
  const vh = vhProbe.offsetHeight || innerHeight, vw = innerWidth, m = mobileMQ.matches, d = vh * 0.12;
  view = m ? { s: vh / 1430, fx: vw / 2, fy: vh * 0.2 } : { s: vh / 1050, fx: Math.max(160, (vw - 440 - vw * 0.07) / 2), fy: vh * 0.58 };
  { const metres = m ? 10 : 20;               // on a phone the map is smaller and the bar shares a row with the map buttons
    $('#scalebar .bar').style.width = (metres * U * view.s).toFixed(1) + 'px'; $('#scalebar .len').textContent = metres + ' m'; }
  knots = [];
  // the page ends exactly where the last card sits at its resting position, so "end of page" = "car stopped at this station"
  const lastCard = flow.lastElementChild?.firstElementChild;
  if (lastCard) { const h = lastCard.offsetHeight, padB = m ? '' : Math.max(24, Math.round(vh / 2 - h / 2)) + 'px'; if (flow.style.paddingBottom !== padB) flow.style.paddingBottom = padB; }   // (a phone's page does not scroll)
  for (const sec of flow.children) {
    // offsetTop/offsetHeight ignore the card's entrance transform, so a card that is still sliding in measures the same
    const id = sec.dataset.id, card = sec.firstElementChild, top = flow.offsetTop + card.offsetTop, h = card.offsetHeight;
    const anchor = id === 'hero' || m ? 0 : Math.max(0, h > vh - 90 ? top - 70 : top + h / 2 - vh / 2);
    knots.push({ id, y0: anchor - d, y1: anchor + d, len: lenOf(id) });
  }
  if (flipped) { const k = knots.find((x) => x.id === stepId); scrollTo(0, stepMode() || !k ? 0 : Math.min((k.y0 + k.y1) / 2, document.documentElement.scrollHeight - innerHeight)); }   // before updateHud() reads the step off the scroll position
  kick(); updateHud();
}
function targetLen() {
  if (stepMode()) {                              // phone: at the stop of the step in view, or on the way there, eased like the scroll glide
    const to = lenOf(stepId), t = drive ? (performance.now() - drive.t0) / drive.ms : 1;
    if (t >= 1) { drive = null; return to; }
    return drive.from + (to - drive.from) * (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
  }
  const y = scrollY;
  if (!knots.length) return cur;
  if (reduceMotion) return knots.reduce((a, b) => Math.abs((b.y0 + b.y1) / 2 - y) < Math.abs((a.y0 + a.y1) / 2 - y) ? b : a).len;
  for (let i = 0; i < knots.length; i++) {
    const k = knots[i];
    if (y <= k.y1) {
      if (i === 0 || y >= k.y0) return k.len;
      const p = knots[i - 1], t = Math.min(1, Math.max(0, (y - p.y1) / Math.max(1, k.y0 - p.y1)));
      return p.len + (k.len - p.len) * (t * t * (3 - 2 * t));
    }
  }
  return knots[knots.length - 1].len;
}
function nearest() { if (stepMode()) return stepId; const y = scrollY; let best = knots[0]; for (const k of knots) if (Math.abs((k.y0 + k.y1) / 2 - y) < Math.abs((best.y0 + best.y1) / 2 - y)) best = k; return best?.id; }
function draw() {
  const key = state.mode === 'search' ? 'search' : 'apply', path = paths[key], T = total[key], L = Math.min(cur, T);
  const p = path.getPointAtLength(L), a = path.getPointAtLength(Math.max(0, L - 10)), b = path.getPointAtLength(Math.min(T, L + 10));
  const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 90;
  carEl.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${ang.toFixed(2)}) scale(1.3)`);
  // steering follows the bend just ahead; indicators come on before a real turn (more than 30° within the next 14 m)
  const hd = (l0, l1) => { const p0 = path.getPointAtLength(Math.max(0, Math.min(T, l0))), p1 = path.getPointAtLength(Math.max(0, Math.min(T, l1))); return Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180 / Math.PI; };
  const wrap = (d) => ((d + 540) % 360) - 180;
  const steer = Math.max(-32, Math.min(32, wrap(hd(L + 12, L + 44) - hd(L - 16, L + 16)) * 1.1));
  heroCar.fw.forEach((w) => w.setAttribute('transform', w.dataset.at + ` rotate(${steer.toFixed(1)})`));
  // compared with the heading 6 m back, so the indicator stays on through the turn and cancels shortly after it
  let turn = 0; const back = hd(L - 7 * U, L - 5 * U); for (let d = -2; d <= 14 && !turn; d += 2) { const dh = wrap(hd(L + d * U, L + (d + 3) * U) - back); if (Math.abs(dh) > 30) turn = dh; }
  const c = heroCar.el.classList; c.toggle('left', turn < 0); c.toggle('right', turn > 0);
  c.toggle('braking', carMotion.brake); c.toggle('reversing', carMotion.reverse);
  barrierEl.setAttribute('transform', `rotate(${(barrier * -80).toFixed(2)} ${BARRIER[0]} ${BARRIER[1]})`);
  barrier2El.setAttribute('transform', `rotate(${(barrier2 * 86).toFixed(2)} ${BARRIER2[0]} ${BARRIER2[1]})`);
  const v = view;
  world.setAttribute('transform', `translate(${(v.fx - p.x * v.s).toFixed(2)} ${(v.fy - p.y * v.s).toFixed(2)}) scale(${v.s.toFixed(4)})`);
  $('#progress').style.transform = `scaleX(${(L / T).toFixed(4)})`;
}
let lastT = 0, prevCur = 0;
const carMotion = { brake: true, reverse: false, speed: 0 };   // units per second along the route; set in tick(), shown by draw()
const heroCar = { el: document.getElementById('hero-car'), fw: [...document.querySelectorAll('#hero-car .fw')] };
heroCar.fw.forEach((w) => { w.dataset.at = w.getAttribute('transform'); });
function tick(now) {
  raf = 0;
  const tgt = targetLen(), bt = state.user ? 1 : 0, bt2 = state.submitted && state.mode === 'apply' ? 1 : 0;
  const dt = Math.min(500, lastT ? now - lastT : 16.7); lastT = now;      // time-based easing: same feel at 60 Hz, 120 Hz or a slow frame
  if (reduceMotion) { cur = tgt; barrier = bt; barrier2 = bt2; }
  else { cur += (tgt - cur) * (1 - Math.exp(-dt / 96)); barrier += (bt - barrier) * (1 - Math.exp(-dt / 230)); barrier2 += (bt2 - barrier2) * (1 - Math.exp(-dt / 230));
    if (Math.abs(tgt - cur) < 0.05) cur = tgt; if (Math.abs(bt - barrier) < 0.002) barrier = bt; if (Math.abs(bt2 - barrier2) < 0.002) barrier2 = bt2; }
  { const v = (cur - prevCur) / (dt / 1000), sp = Math.abs(v);       // brake lights: standing still or clearly slowing; white lights: rolling backwards
    carMotion.brake = sp < 25 || sp < carMotion.speed * 0.93; carMotion.reverse = v < -25; carMotion.speed = sp; prevCur = cur; }
  draw();
  if (cur !== tgt || barrier !== bt || barrier2 !== bt2 || drive) kick(); else lastT = 0;
}
function kick() { if (!raf) raf = requestAnimationFrame(tick); }
function updateHud() {
  const id = nearest(), pill = $('#pill'); if (!id) return;
  const i = knots.findIndex((k) => k.id === id);
  { const w = $('#where'); if (w.textContent !== SECTIONS[id].name) w.textContent = SECTIONS[id].name; }      // announced to screen readers as the car reaches each stop
  if (stepMode()) { pill.hidden = true; return; }      // a phone moves by the buttons on each sheet; the hint is about scrolling
  stepId = id;
  const maxY = document.documentElement.scrollHeight - innerHeight, last = knots[knots.length - 1];
  const more = i < knots.length - 1 || scrollY < (last.y0 + last.y1) / 2 - innerHeight * 0.2;
  let msg = '';
  const canGo = more && scrollY < maxY - 4;
  if (canGo) msg = '下一步 ↓　（點這裡或往下捲動）';
  else { const s = SECTIONS[last.id]; if (s.blocked && !(last.id === 'confirm' && state.submitted)) msg = last.id === 'confirm' && !allOK() ? '前面還有欄位要修正' : s.blocked; }
  if (pill.textContent !== msg) pill.textContent = msg;
  pill.hidden = !msg; pill.disabled = !canGo;
}
$('#pill').addEventListener('click', () => { const id = nearest(), i = knots.findIndex((k) => k.id === id); if (id === 'hero' || scrollY >= (knots[i].y0 + knots[i].y1) / 2 - 4) step(1, id); else goTo(id, false); });
let pendingY = null;                         // where a programmatic scroll is heading (read by the e2e script only)
addEventListener('scroll', () => { if (pendingY !== null && Math.abs(scrollY - pendingY) < 2) pendingY = null; kick(); updateHud(); }, { passive: true });
addEventListener('resize', layout);
mobileMQ.addEventListener('change', layout);
// While the on-screen keyboard is up there is too little room under the map strip to type in, so the sheet takes the
// whole screen above the keyboard (styles: body.kb). The keyboard covers the bottom of the layout viewport without
// resizing it; the visual viewport is what shrinks.
function setKeyboard(px) {
  const up = stepMode() && px > 120;
  if (up === document.body.classList.contains('kb') && (!up || flow.style.getPropertyValue('--kb') === px + 'px')) return;
  document.body.classList.toggle('kb', up); flow.style.setProperty('--kb', up ? px + 'px' : '0px');
  if (up && flow.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
}
if (window.visualViewport) for (const ev of ['resize', 'scroll']) visualViewport.addEventListener(ev, () => { if (visualViewport.scale < 1.01) setKeyboard(Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop)); });
if ('ResizeObserver' in window) new ResizeObserver(layout).observe(flow);

/* ---------- night, sound, car colour buttons ---------- */
// Icons: Tabler Icons (MIT), outline set.
const icon = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.map((p) => `<path d="${p}"/>`).join('')}</svg>`;
const ICON = {
  moon: icon(['M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z']),
  sun: icon(['M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0', 'M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7']),
  volume: icon(['M15 8a5 5 0 0 1 0 8', 'M17.7 5a9 9 0 0 1 0 14', 'M6 15h-2a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h2l3.5 -4.5a.8 .8 0 0 1 1.5 .5v14a.8 .8 0 0 1 -1.5 .5l-3.5 -4.5']),
  volumeOff: icon(['M15 8a5 5 0 0 1 1.912 4.934m-1.377 2.602a5 5 0 0 1 -.535 .464', 'M17.7 5a9 9 0 0 1 2.362 11.086m-1.676 2.299a9 9 0 0 1 -.686 .615', 'M9.069 5.054l.431 -.554a.8 .8 0 0 1 1.5 .5v2m0 4v8a.8 .8 0 0 1 -1.5 .5l-3.5 -4.5h-2a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h2l1.294 -1.664', 'M3 3l18 18']),
};
// car lights follow the local clock (on 18:00–06:00) or come on whenever the night view is on
const clockNight = () => { const hr = new Date().getHours(); return hr >= 18 || hr < 6; };
const updateLights = () => document.body.classList.toggle('lights', document.body.classList.contains('night') || clockNight());
setInterval(updateLights, 60000);
function setNight(on) {
  document.body.classList.toggle('night', on); updateLights();
  const b = $('#btn-night'); b.innerHTML = on ? ICON.sun : ICON.moon; b.title = on ? '切換為日間' : '切換為夜間'; b.setAttribute('aria-pressed', String(on));      // the icon shows what a click switches to
}
$('#btn-night').addEventListener('click', () => setNight(!document.body.classList.contains('night')));
function showSound() { const b = $('#btn-sound'); b.innerHTML = soundOn ? ICON.volume : ICON.volumeOff; b.title = soundOn ? '音效：開' : '音效：關'; b.setAttribute('aria-pressed', String(soundOn)); }
$('#btn-sound').addEventListener('click', () => { soundOn = !soundOn; showSound(); if (soundOn) beep([880]); });
showSound();
// car colour: the swatches stay folded away behind their button, beside night and sound, until someone asks for them
const carBtn = $('#btn-car'), carPop = $('#car-colours');
// the button is Tabler's car, its body painted in the colour in use (--c, set by setCarColour)
carBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4z" fill="var(--c)" stroke="none"/><path d="M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5"/><circle cx="7" cy="17" r="2" fill="#fff"/><circle cx="17" cy="17" r="2" fill="#fff"/></svg>';
const light = (hex) => [1, 3, 5].reduce((sum, i, n) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0) > 160;       // pale paint gets a dark tick
carPop.querySelector('.swrow').innerHTML = CAR_COLOURS.map((c) => `<button type="button" class="sw" role="radio" aria-checked="${c.id === carColour}" data-colour="${c.id}" style="--c:${c.hex};--tick:${light(c.hex) ? '#141b2b' : '#fff'}"><i></i>${c.name}</button>`).join('');
const showColours = (on) => { carPop.hidden = !on; carBtn.setAttribute('aria-expanded', String(on)); carPop.parentElement.classList.toggle('open', on); if (on) carPop.querySelector('.sw[aria-checked=true]')?.focus({ preventScroll: true }); };
carBtn.addEventListener('click', () => showColours(carPop.hidden));
carPop.addEventListener('click', (e) => { const b = e.target.closest('.sw'); if (b) setCarColour(b.dataset.colour); });      // stays open, so colours can be tried one after another
addEventListener('click', (e) => { if (!carPop.hidden && !e.target.closest('#btn-car, #car-colours')) showColours(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !carPop.hidden) { showColours(false); carBtn.focus(); } });
carPop.addEventListener('keydown', (e) => {                                                                                   // arrow keys walk the colours, as in any group of radio buttons
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], all = [...carPop.querySelectorAll('.sw')], i = all.indexOf(e.target);
  if (!d || i < 0) return;
  e.preventDefault(); const b = all[(i + d + all.length) % all.length]; b.focus(); setCarColour(b.dataset.colour);
});
addEventListener('scroll', () => { if (!carPop.hidden) showColours(false); }, { passive: true });                             // driving on puts them away

/* ---------- boot ---------- */
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
ensure('hero'); ensure('login');
if (state.user) ensure('choose');             // signed in on another page already: the barrier is up
layout(); cur = prevCur = targetLen(); draw();
setCarColour(carColour);
setNight(false);                              // always starts in daylight; the button switches to the night view
window.__poc = { state, GARAGE, HOLIDAYS: UTP.HOLIDAYS, get cur() { return cur; }, get target() { return targetLen(); }, get barrier() { return barrier; }, get pendingY() { return pendingY; }, get step() { return stepId; }, get driving() { return !!drive; }, setKeyboard, carMotion, total, STN, knots: () => knots, MIN_DATE };
UTP.ui.header('apply.html');
