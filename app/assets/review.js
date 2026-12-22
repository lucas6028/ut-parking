'use strict';
/* ============================================================================================
   Reviewer's desk: the approval side of the parking application.
   The scene is one illustrated SVG seen from the reviewer's chair. Applications waiting for this
   reviewer are a pile of paper on the left of the desk; clicking it brings the top sheet up as a DOM
   form (official layout), where it is stamped or returned and then slides onto the pile on the right.
   Records are shared with the applicant pages through the store in assets/core.js.
   ============================================================================================ */
const $ = (s, r = document) => r.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// The compact desk: a window too narrow or too short for the whole desk. Only the two piles and the monitor are on it,
// with larger labels, because it is drawn at about half size. The same condition is in review.css.
const mobileMQ = matchMedia('(max-width: 820px), (max-height: 560px)');
// A touch screen: focusing a text box there raises the on-screen keyboard over half the window, so nothing does it unasked.
// The window is too narrow for the sheet and its panel side by side, so the panel is under the sheet. The same condition is in review.css.
const stackMQ = matchMedia('(max-width: 1060px)');
const touchMQ = matchMedia('(hover: none), (pointer: coarse)');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- records ----------
   Applications, the sign-off rules and the automatic checks live in assets/core.js (window.UTP), shared with
   the applicant pages. This page only keeps which reviewer is sitting at the desk. */
const { esc, roc, stamp, leadDays, ROLES, store } = UTP;
const rstate = { role: store.role() };
const records = () => store.all();
// review.html?id=<number> (the link on the applicant's "sent" card) puts that application on top of its tray
const pinned = new URLSearchParams(location.search).get('id');
const queue = (role = rstate.role) => { const q = store.queue(role), i = q.findIndex((r) => r.id === pinned); if (i > 0) q.unshift(...q.splice(i, 1)); return q; };
{ const r = pinned && store.get(pinned); if (r && !r.returned && !r.withdrawn && (r.stage === 1 || r.stage === 2)) rstate.role = r.stage === 1 ? 'head' : 'office'; }   // sit at the desk it is waiting on
const processed = (role = rstate.role) => store.processed(role);
const lastBy = store.lastBy;
const canUndo = (r, role = rstate.role) => store.canUndo(r, role);
const checks = (rec) => store.checks(rec);
// false when the application is no longer waiting for this reviewer (withdrawn, or handled in another tab)
function decide(rec, action, note) { const r = store.decide(rec.id, rstate.role, action, note); if (r) Object.assign(rec, r); return !!r; }
const undo = (id) => store.undo(id, rstate.role);

/* ---------- the desk ----------
   Desk surface is a plane seen in one-point perspective: X = left/right from the chair, Z = distance from the
   front edge, h = height above the desk. Everything on the desk is projected through P(): boxes show the faces
   turned to the chair, round things are stacks of ellipses. Only the monitor is drawn straight on. Light comes
   from the window at the back left, so shadows fall to the right and toward the chair. */
const NS = 'http://www.w3.org/2000/svg';
const svg = $('#scene'), world = $('#world');
function S(tag, attrs, parent) { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); if (parent) parent.appendChild(el); return el; }
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
const HORIZON = 150, FRONT = 900, DEPTH = 900, BACK = 1210;
const sc = (Z) => 1 / (1 + Z / DEPTH);
const P = (X, Z, h = 0) => { const s = sc(Z); return [800 + X * s, HORIZON + (FRONT - HORIZON) * s - h * s]; };
// a circle of radius r lying flat at height h: the ellipse it is seen as
const disc = (X, Z, h, r) => { const s = sc(Z), [cx, cy] = P(X, Z, h); return { cx, cy, rx: r * s, ry: r * s * s * (FRONT - HORIZON - h) / DEPTH }; };
const pts = (a) => a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const poly = (p, a, fill, extra = {}) => S('polygon', { points: pts(a), fill, ...extra }, p);
const quad = (p, X0, X1, Z0, Z1, fill, extra = {}, h = 0) => poly(p, [P(X0, Z0, h), P(X1, Z0, h), P(X1, Z1, h), P(X0, Z1, h)], fill, extra);
const rect = (p, x, y, w, h, fill, rx = 0, extra = {}) => S('rect', { x, y, width: w, height: h, fill, rx, ...extra }, p);
// a box standing on the desk: whichever side faces the chair, then the front and the top
const box = (p, X0, X1, Z0, Z1, h0, h1, c) => {
  for (const X of [X0 > 0 ? X0 : null, X1 < 0 ? X1 : null]) if (X !== null) poly(p, [P(X, Z0, h0), P(X, Z1, h0), P(X, Z1, h1), P(X, Z0, h1)], c.side);
  poly(p, [P(X0, Z0, h0), P(X1, Z0, h0), P(X1, Z0, h1), P(X0, Z0, h1)], c.front);
  return quad(p, X0, X1, Z0, Z1, c.top, {}, h1);
};
// an upright cylinder (r1 ≠ r: tapered): its side, then its top; returns the top ellipse
const cyl = (p, X, Z, r, h0, h1, fill, top, r1 = r) => {
  const a = disc(X, Z, h0, r), b = disc(X, Z, h1, r1);
  S('path', { d: `M${a.cx - a.rx} ${a.cy}A${a.rx} ${a.ry} 0 0 0 ${a.cx + a.rx} ${a.cy}L${b.cx + b.rx} ${b.cy}L${b.cx - b.rx} ${b.cy}Z`, fill }, p);
  if (top) S('ellipse', { cx: b.cx, cy: b.cy, rx: b.rx, ry: b.ry, fill: top }, p);
  return b;
};
// a scalloped crown of leaves with a highlight, as the trees on the applicant's map
const blob = (p, x, y, rad, tone, rot = 0) => {
  const n = 8; let d = '';
  for (let k = 0; k <= n; k++) { const a = rot + k / n * Math.PI * 2, px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad; d += k ? `A${(rad * 0.45).toFixed(1)} ${(rad * 0.45).toFixed(1)} 0 0 1 ${px.toFixed(1)} ${py.toFixed(1)}` : `M${px.toFixed(1)} ${py.toFixed(1)}`; }
  S('path', { d: d + 'Z', fill: tone, stroke: shade(tone, 0.8), 'stroke-width': 1.2 }, p);
  S('circle', { cx: x - rad * 0.25, cy: y - rad * 0.28, r: rad * 0.45, fill: 'rgba(255,255,255,.2)' }, p);
};
const SHEET_W = 330, SHEET_D = 460, SHEET_Z = 380, GAP = 7, BOARD = 7;      // BOARD: thickness of the clipboard under each pile
let TRAY = 330, PILE = 0, dyn = {};      // TRAY: how far each pile lies to the side of the chair; PILE: how far back
// The other things on the desk and the wall answer a click with a small movement of their own (the mug is lifted, the
// stamp is inked, a pen is drawn from the cup, a pinned note swings on its pin). They are not controls: nothing about an application depends on them, so they
// stay out of the tab order and hidden from screen readers, and they keep still when reduced motion is asked for.
// play() runs one movement on a part (origin: the scene point it turns about); toy() starts it on a click, unless the
// last one is still running.
// The origin is handed to the browser measured from the part's own box (transform-box: fill-box). Measured from the
// drawing's origin it is not the same point in every browser once the viewBox does not start at 0 0, which fit() sees
// to: the part then turns about a point somewhere else in the room and is carried off across the desk.
const play = (el, frames, duration, origin, easing = 'ease-in-out', delay = 0) => {
  if (origin) { const b = el.getBBox(); el.style.transformBox = 'fill-box'; el.style.transformOrigin = `${(origin[0] - b.x).toFixed(2)}px ${(origin[1] - b.y).toFixed(2)}px`; }
  return el.animate(frames.map((transform) => ({ transform })), { duration, easing, delay });
};
// something that was nudged and settles: it leans by `deg`, swings back by less each time and comes to rest
const settle = (deg) => ['none', ...[1, -0.6, 0.3, -0.12].map((k) => `rotate(${(deg * k).toFixed(2)}deg)`), 'none'];
function toy(hit, run) { let a = null; hit.classList.add('toy'); hit.addEventListener('click', () => { if (reduceMotion || a?.playState === 'running') return; a = run(); }); }
let blindDown = false;      // the roller blind stays where it was left when the desk is drawn again

function buildScene() {
  const narrow = mobileMQ.matches;
  TRAY = narrow ? 205 : 250; PILE = narrow ? 0 : 45;      // desktop: back a little, so the labels clear the status pill
  world.textContent = '';
  const deco = S('g', { 'aria-hidden': 'true' }, world);
  const g = () => S('g', {}, deco);
  const defs = S('defs', {}, deco);
  const [, backY] = P(0, BACK);
  const r = rng(7);

  // paint: gradients, soft shadows and a little texture, so nothing on the desk is one flat fill
  const grad = (id, stops, at = { x1: 0, y1: 0, x2: 0, y2: 1 }) => { const el = S('r' in at ? 'radialGradient' : 'linearGradient', { id, ...at }, defs); for (const [o, c, a = 1] of stops) S('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, el); return `url(#${id})`; };
  const ACROSS = { x1: 0, y1: 0, x2: 1, y2: 0 };
  let nid = 0;
  const round = (base) => grad('rd' + nid++, [[0, shade(base, 1.16)], [0.3, base], [1, shade(base, 0.66)]], ACROSS);      // something round, lit from the window on the left
  const down = (a, b) => grad('dn' + nid++, [[0, a], [1, b]]);
  const SH = grad('sh', [[0, '#3c2808', 0.42], [0.55, '#3c2808', 0.18], [1, '#3c2808', 0]], { r: 0.5 });
  const WALLSH = 'rgba(40,50,70,.2)';
  S('feGaussianBlur', { stdDeviation: 6 }, S('filter', { id: 'soft', x: '-30%', y: '-30%', width: '160%', height: '160%' }, defs));
  const SOFT = { filter: 'url(#soft)' };
  const pattern = (id, size, build) => { const p = S('pattern', { id, width: size, height: size, patternUnits: 'userSpaceOnUse' }, defs); build(p, size); return `url(#${id})`; };
  const WEAVE = pattern('weave', 5, (p) => { S('path', { d: 'M0 5L5 0', stroke: 'rgba(255,255,255,.07)', 'stroke-width': 0.8 }, p); S('path', { d: 'M0 0L5 5', stroke: 'rgba(0,0,0,.06)', 'stroke-width': 0.8 }, p); });
  const CORK = pattern('cork', 16, (p, s) => { rect(p, 0, 0, s, s, '#c99b63'); for (const [x, y, c] of [[3, 4, '#b98850'], [11, 2, '#d7ad78'], [7, 10, '#b98850'], [14, 13, '#d7ad78'], [2, 13, '#bd8d55']]) S('circle', { cx: x, cy: y, r: 1.1, fill: c }, p); });
  // the shadow something standing at (X, Z) throws on the desk: toward the chair and away from the window
  const shadow = (p, X, Z, rad, k = 1) => { const d = disc(X + rad * 0.35, Z - rad * 0.2, 0, rad * 1.5); return S('ellipse', { cx: d.cx, cy: d.cy, rx: d.rx, ry: d.ry * k, fill: SH }, p); };
  const pin = (p, x, y, col) => { S('circle', { cx: x + 1.5, cy: y + 2.5, r: 4.2, fill: 'rgba(0,0,0,.25)' }, p); S('circle', { cx: x, cy: y, r: 4.2, fill: col }, p); S('circle', { cx: x - 1.3, cy: y - 1.3, r: 1.4, fill: 'rgba(255,255,255,.7)' }, p); };
  // a sheet pinned to a board: hangs a few degrees off square and throws a small shadow
  const note = (p, x, y, w, h, fill, rot, pinCol) => { const n = S('g', { transform: `rotate(${rot} ${x + w / 2} ${y})` }, p); rect(n, x + 2, y + 3, w, h, 'rgba(30,25,10,.25)', 1); rect(n, x, y, w, h, fill, 1); n.pin = () => pin(n, x + w / 2, y + 5, pinCol); toy(n, () => play(n, [0, 10, -7, 4, -2, 0].map((d) => `rotate(${rot + d}deg)`), 1000, [x + w / 2, y])); return n; };
  const lines = (p, x, y, w, n, gap = 7, col = 'rgba(20,27,43,.3)') => { let d = ''; for (let i = 0; i < n; i++) d += `M${x} ${y + i * gap}h${i === n - 1 ? w * 0.6 : w}`; S('path', { d, stroke: col, 'stroke-width': 1.6, 'stroke-linecap': 'round' }, p); };

  // Behind the desk is the office itself: its wall, and the window onto the university.
  {
    // wall and desk run far past the designed frame, so any window shape shows wall above
    rect(deco, -3000, -4000, 7600, 4000 + backY, '#e9ecf1');
    rect(deco, -3000, backY - 420, 7600, 420, grad('wallg', [[0, '#7a849a', 0], [1, '#7a849a', 0.16]]));
    S('ellipse', { cx: 350, cy: 210, rx: 470, ry: 360, fill: grad('daylight', [[0, '#fff', 0.7], [1, '#fff', 0]], { r: 0.5 }) }, deco);      // daylight spilling round the window
    rect(deco, -3000, backY - 46, 7600, 46, '#dde1e8');
    // window onto the campus, set back into the wall: seen from the chair it shows its left jamb and the inner sill
    { const w = g(), x = 190, y = 70, W = 320, H = 300, K = 0.955, VX = 800, VY = HORIZON, far = ([px, py]) => [VX + (px - VX) * K, VY + (py - VY) * K];
      S('rect', { x, y, width: W, height: H }, S('clipPath', { id: 'win' }, defs));
      rect(w, x - 8, y - 4, W + 34, H + 40, WALLSH, 10, SOFT);
      rect(w, x - 15, y - 15, W + 30, H + 30, '#fff', 8, { stroke: 'rgba(40,50,70,.18)', 'stroke-width': 1.5 });
      const v = S('g', { 'clip-path': 'url(#win)' }, w);
      const o = S('g', { transform: `translate(${VX} ${VY}) scale(${K}) translate(${-VX} ${-VY})` }, v);      // the glass, and everything outside it
      rect(o, x, y, W + 20, H, grad('sky', [[0, '#b9dcf0'], [1, '#e8f4f8']]));
      for (const [cx, cy, s] of [[250, 58, 1], [78, 36, 0.75], [176, 92, 0.5]]) { const c = S('g', { opacity: 0.9 }, o); for (const [dx, dy, rx, ry] of [[0, 0, 46, 12], [-22, -8, 22, 11], [14, -11, 26, 13]]) S('ellipse', { cx: x + cx + dx * s, cy: y + cy + dy * s, rx: rx * s, ry: ry * s, fill: '#fff' }, c); }
      rect(o, x - 4, y + 128, 62, 100, '#d5dade'); for (let i = 0; i < 4; i++) rect(o, x + 2, y + 138 + i * 18, 50, 7, 'rgba(60,80,100,.22)');      // a taller block further off
      for (const [cx, rad, c] of [[20, 46, '#9cc28a'], [96, 38, '#86b377'], [300, 50, '#9cc28a'], [236, 34, '#86b377']]) blob(o, x + cx, y + 190, rad, c, cx);
      // the building opposite: lit front, shaded side wall, a parapet with its own shadow
      poly(o, [[x + 262, y + 96], [x + 296, y + 108], [x + 296, y + 220], [x + 262, y + 220]], '#d3cdba');
      for (let i = 0; i < 3; i++) poly(o, [[x + 269, y + 112 + i * 32], [x + 289, y + 117 + i * 32], [x + 289, y + 134 + i * 32], [x + 269, y + 131 + i * 32]], 'rgba(39,51,63,.5)');
      rect(o, x + 92, y + 96, 170, 124, grad('bldg', [[0, '#f5f1e5'], [1, '#e9e4d3']]));
      rect(o, x + 92, y + 100, 170, 7, 'rgba(60,50,30,.13)');
      poly(o, [[x + 270, y + 88], [x + 304, y + 100], [x + 304, y + 111], [x + 270, y + 100]], '#b3ac98'); rect(o, x + 84, y + 88, 186, 12, '#c9c2ae', 2); rect(o, x + 84, y + 88, 186, 3, 'rgba(255,255,255,.45)', 2);
      for (let row = 0; row < 3; row++) for (let c = 0; c < 6; c++) { const wx = x + 104 + c * 26, wy = y + 110 + row * 32;
        rect(o, wx, wy, 15, 19, 'rgba(39,51,63,.58)', 1.5); poly(o, [[wx, wy + 19], [wx, wy + 9], [wx + 9, wy], [wx + 15, wy], [wx + 15, wy + 3]], 'rgba(255,255,255,.14)'); rect(o, wx - 1.5, wy + 19, 18, 2.5, '#fbf9f1'); }
      rect(o, x, y + 220, W + 20, 34, '#c3dcae'); rect(o, x, y + 250, W + 20, 50, '#b9bdc0'); S('path', { d: `M${x} ${y + 275}H${x + W + 20}`, stroke: '#fff', 'stroke-width': 2.5, 'stroke-dasharray': '18 14' }, o);
      for (const cx of [44, 284]) { rect(o, x + cx - 3, y + 206, 6, 34, '#7a6248'); blob(o, x + cx, y + 196, 27, '#6fa863', cx); }
      rect(o, x + 150, y + 254, 66, 15, '#e8553d', 6); S('path', { d: `M${x + 162} ${y + 254}q4 -12 14 -12h14q9 0 14 12z`, fill: '#e8553d' }, o); S('path', { d: `M${x + 167} ${y + 253}q3 -8 9 -8h6v8zM${x + 185} ${y + 245}h5q6 0 9 8h-14z`, fill: '#27333f' }, o);
      for (const cx of [164, 203]) S('circle', { cx: x + cx, cy: y + 270, r: 6, fill: '#1f2327' }, o);
      // glazing bars, then the light on the glass itself
      for (const d of [`M${x + W / 2} ${y}V${y + H}`, `M${x} ${y + 150}H${x + W + 20}`]) { S('path', { d, stroke: 'rgba(40,50,70,.25)', 'stroke-width': 9, transform: 'translate(2.5 2.5)' }, o); S('path', { d, stroke: '#fff', 'stroke-width': 8 }, o); }
      for (const [a, b, op] of [[40, 96, 0.2], [118, 138, 0.13], [250, 330, 0.1]]) poly(v, [[x + a + 90, y], [x + b + 90, y], [x + b - 60, y + H], [x + a - 60, y + H]], '#fff', { opacity: op });
      // the reveal: jamb, head and inner sill between the wall face and the glass
      const [gx, gy0] = far([x, y]), [, gy1] = far([x, y + H]);
      poly(v, [[x, y], [gx, gy0], [gx, gy1], [x, y + H]], grad('jamb', [[0, '#c5cbd5'], [1, '#e1e4ea']], ACROSS));
      poly(v, [[x, y], [x + W, y], [x + W, gy0], [gx, gy0]], '#bcc3ce');
      poly(v, [[x, y + H], [gx, gy1], [x + W, gy1], [x + W, y + H]], '#f7f7f4');
      // roller blind, drawn a third of the way down, and its cord
      // (a click on the window pulls it further down, or lets it up again: the cloth goes on above the frame, out of sight)
      const bl = S('g', { class: blindDown ? 'blind down' : 'blind' }, v);
      rect(bl, gx, y + 40, W, 12, grad('blindsh', [[0, '#28323f', 0.22], [1, '#28323f', 0]]));
      rect(bl, gx - 2, y - 144, W, 180, '#efeadc'); rect(bl, gx - 2, y, W, 36, grad('blind', [[0, '#e4dfd0'], [0.5, '#f6f2e6'], [1, '#ece7d8']])); for (let i = -15; i < 4; i++) rect(bl, gx, y + i * 9, W, 1, 'rgba(90,80,50,.1)');
      rect(bl, gx - 2, y + 35, W, 6, '#cfc9b8', 2); rect(bl, gx - 2, y + 35, W, 2, 'rgba(255,255,255,.5)', 1);
      S('path', { d: `M${x + W - 26} ${y + 41}V${y + 118}`, stroke: '#a9a393', 'stroke-width': 1.6 }, bl); S('circle', { cx: x + W - 26, cy: y + 121, r: 3.5, fill: '#f3f1ea', stroke: '#a9a393' }, bl);
      w.classList.add('toy'); w.addEventListener('click', () => bl.classList.toggle('down', blindDown = !blindDown));
      // casing edge and the sill board that sticks out below
      rect(w, x, y, W, H, 'none', 0, { stroke: 'rgba(40,50,70,.22)', 'stroke-width': 1.2 });
      rect(w, x - 26, y + H + 34, W + 56, 10, WALLSH, 3, SOFT); poly(w, [[x - 15, y + H + 15], [x + W + 15, y + H + 15], [x + W + 26, y + H + 25], [x - 26, y + H + 25]], '#fbfaf5'); rect(w, x - 26, y + H + 25, W + 52, 9, '#dcd8cc', 2); }
    // notice board on the wall to the right of the clock
    { const c = g(), x = 1062, y = 62, W = 236, H = 158;
      rect(c, x + 6, y + 9, W, H, WALLSH, 4, SOFT); rect(c, x, y, W, H, down('#c2915c', '#a97c4b'), 4); rect(c, x, y, W, 3, 'rgba(255,255,255,.3)', 2);
      rect(c, x + 9, y + 9, W - 18, H - 18, CORK); rect(c, x + 9, y + 9, W - 18, 5, 'rgba(60,40,10,.22)'); rect(c, x + 9, y + 9, 5, H - 18, 'rgba(60,40,10,.16)');
      const a = note(c, x + 22, y + 22, 62, 80, '#fff', -3, '#e8553d'); rect(a, x + 35, y + 36, 36, 36, '#013893', 6); S('text', { x: x + 53, y: y + 64, 'text-anchor': 'middle', 'font-size': 28, fill: '#fff' }, a).textContent = 'P'; lines(a, x + 30, y + 82, 46, 2, 8);
      const b = note(c, x + 98, y + 20, 70, 92, '#fffdf7', 2, '#4a7fb5'); rect(b, x + 106, y + 34, 40, 5, '#141b2b'); lines(b, x + 106, y + 48, 54, 6, 9);
      const s1 = note(c, x + 180, y + 26, 40, 40, '#ffe37a', 5, '#3f8f6e'); lines(s1, x + 187, y + 42, 26, 3, 7, 'rgba(80,60,0,.4)');
      const s2 = note(c, x + 176, y + 84, 42, 42, '#f9b4c0', -6, '#e0a100'); lines(s2, x + 183, y + 100, 28, 3, 7, 'rgba(100,20,40,.35)');
      for (const n of [a, b, s1, s2]) n.pin(); }
  }
  // the desk runs far past the designed frame, so any window shape shows desk to the sides
  { const d = g();
    rect(d, -3000, backY, 7600, 900 - backY + 400, '#e2c9a0');
    // boards of slightly different tone, each with a few lines of grain running away from the chair
    for (let X = -2600; X < 2600; X += 260) {
      quad(d, X, X + 260, -330, BACK, `rgba(120,80,30,${(r() * 0.09).toFixed(3)})`);
      for (let i = 0; i < 3; i++) { const X0 = X + 20 + r() * 220, f = 170 + r() * 160, ph = r() * 6, amp = 3 + r() * 7; let p = '';
        for (let Z = -330; Z <= BACK; Z += 110) p += `${Z > -330 ? 'L' : 'M'}${P(X0 + Math.sin(Z / f + ph) * amp, Z).map((n) => n.toFixed(1)).join(' ')}`;
        S('path', { d: p, fill: 'none', stroke: 'rgba(110,72,28,.13)', 'stroke-width': 1.1 }, d); }
      if (r() < 0.4) { const k = disc(X + 40 + r() * 180, r() * 1000, 0, 9 + r() * 8); S('ellipse', { cx: k.cx, cy: k.cy, rx: k.rx * 1.6, ry: k.ry, fill: 'none', stroke: 'rgba(110,72,28,.16)', 'stroke-width': 1.1 }, d); S('ellipse', { cx: k.cx, cy: k.cy, rx: k.rx * 0.7, ry: k.ry * 0.45, fill: 'rgba(110,72,28,.14)' }, d); }
      S('path', { d: `M${P(X, -330).join(' ')}L${P(X, BACK).join(' ')}`, stroke: 'rgba(110,75,35,.16)', 'stroke-width': 2 }, d);
    }
    // light: brightest under the ceiling lamp in the middle, falling off to the corners and under the partition
    S('ellipse', { cx: 800, cy: 690, rx: 780, ry: 300, fill: grad('lamp', [[0, '#fff', 0.26], [1, '#fff', 0]], { r: 0.5 }) }, d);
    rect(d, -3000, backY, 7600, 900 - backY + 400, grad('vig', [[0, '#5a3c14', 0], [0.45, '#5a3c14', 0], [1, '#5a3c14', 0.36]], { cx: 800, cy: 780, r: 1350, gradientUnits: 'userSpaceOnUse' }));
    rect(d, -3000, backY, 7600, 34, grad('underpart', [[0, '#3c280a', 0.36], [1, '#3c280a', 0]]));
    S('ellipse', { cx: 800, cy: 548, rx: 330, ry: 52, fill: grad('glow', [[0, '#dbe7ff', 0.5], [1, '#dbe7ff', 0]], { r: 0.5 }) }, d);      // the monitor's light on the wood
    // front edge of the desk top (it comes into view where the frame sits a little lower: on the compact desk, and in a small window)
    rect(d, -3000, 900, 7600, 5, '#f0dcb8'); rect(d, -3000, 905, 7600, 400, down('#c9ab7b', '#a88a5c')); }

  // wall clock, set to the real time
  { const c = g(); S('circle', { cx: 807, cy: 128, r: 60, fill: WALLSH, ...SOFT }, c);
    S('circle', { cx: 800, cy: 118, r: 54, fill: grad('face', [[0, '#fff'], [0.8, '#fff'], [1, '#e3e7ee']], { r: 0.5 }), stroke: '#013893', 'stroke-width': 8 }, c);
    S('path', { d: 'M758 89A51 51 0 0 1 829 76', fill: 'none', stroke: 'rgba(255,255,255,.4)', 'stroke-width': 2.5, 'stroke-linecap': 'round' }, c);      // light on the rim
    S('circle', { cx: 800, cy: 118, r: 49, fill: 'none', stroke: 'rgba(20,27,43,.1)', 'stroke-width': 3 }, c);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; S('path', { d: `M${800 + Math.sin(a) * 40} ${118 - Math.cos(a) * 40}L${800 + Math.sin(a) * 45} ${118 - Math.cos(a) * 45}`, stroke: '#141b2b', 'stroke-width': i % 3 ? 2 : 4, 'stroke-linecap': 'round' }, c); }
    const turn = S('g', {}, c), hands = S('g', { transform: 'translate(2 3)', stroke: 'rgba(20,27,43,.18)', 'stroke-linecap': 'round' }, turn);      // the hands stand off the face
    dyn.hourS = S('path', { d: 'M800 118V92', 'stroke-width': 5 }, hands); dyn.minS = S('path', { d: 'M800 118V82', 'stroke-width': 3 }, hands);
    dyn.hour = S('path', { d: 'M800 118V92', stroke: '#141b2b', 'stroke-width': 5, 'stroke-linecap': 'round' }, turn);
    dyn.min = S('path', { d: 'M800 118V82', stroke: '#141b2b', 'stroke-width': 3, 'stroke-linecap': 'round' }, turn);
    toy(c, () => play(turn, ['rotate(0deg)', 'rotate(360deg)'], 1300, [800, 118], 'cubic-bezier(.5, 0, .2, 1)'));      // a click: the hands go once round and are back at the time
    S('circle', { cx: 800, cy: 118, r: 4, fill: '#e8553d' }, c);
    S('path', { d: 'M768 96A40 40 0 0 1 806 78', fill: 'none', stroke: 'rgba(255,255,255,.9)', 'stroke-width': 5, 'stroke-linecap': 'round', opacity: 0.5 }, c); }

  // OA partition (屏風) boxing the seat in on three sides: head-high blue fabric panels in thick aluminium frames,
  // drawn from photos of the real thing
  { const c = g(), PX = 1100, PH = 440, T = 26, AL = '#cfd4d7', ALD = '#9aa3a8', CAP = '#e9ecee', [xl, yb] = P(-PX, BACK), [xr] = P(PX, BACK), [, yt] = P(0, BACK, PH), n = 2, pw = (xr - xl) / n;
    const FAB = grad('fab', [[0, '#4a86c6'], [0.75, '#3a74b3'], [1, '#2c5e96']]), METAL = grad('metal', [[0, '#eef0f1'], [0.35, AL], [1, '#aab2b7']], ACROSS);
    for (let i = 0; i < n; i++) { const x = xl + i * pw;
      rect(c, x, yt, pw, yb - yt, AL); rect(c, x + 9, yt + 9, pw - 18, yb - yt - 18, FAB, 2, { stroke: ALD, 'stroke-width': 1.5 }); rect(c, x + 9, yt + 9, pw - 18, yb - yt - 18, WEAVE, 2);
      rect(c, x + 9, yt + 9, pw - 18, 7, 'rgba(10,25,50,.2)'); rect(c, x + 9, yt + 9, 6, yb - yt - 18, 'rgba(10,25,50,.12)'); }      // the frame stands proud of the fabric
    // what the reviewer has pinned up: two reminders (the date is on the desk calendar, once)
    { const s1 = note(c, 1178, yt + 50, 40, 40, '#ffe37a', -4, '#e8553d'); lines(s1, 1185, yt + 66, 26, 3, 7, 'rgba(80,60,0,.4)');
      const s2 = note(c, 1222, yt + 62, 38, 38, '#bfe3c5', 6, '#4a7fb5'); lines(s2, 1228, yt + 78, 25, 3, 7, 'rgba(10,70,40,.35)');
      for (const n of [s1, s2]) n.pin(); }
    rect(c, xl, yb - 16, xr - xl, 16, grad('partfoot', [[0, '#141b2b', 0], [1, '#141b2b', 0.22]]));
    for (const sx of [-1, 1]) {
      const X = sx * PX, edge = (Z0, Z1, h0, h1) => [P(X, Z0, h0), P(X, Z0, h1), P(X, Z1, h1), P(X, Z1, h0)];
      for (const [w, a] of [[120, 0.07], [60, 0.09], [22, 0.14]]) quad(c, X, X - sx * w, -420, BACK, `rgba(60,40,10,${a})`);      // its shadow on the desk
      poly(c, edge(BACK, -420, 0, PH), AL);
      poly(c, edge(BACK - 24, -420, 18, PH - 18), sx < 0 ? grad('fabL', [[0, '#1f4f86'], [1, '#33699f']], ACROSS) : grad('fabR', [[0, '#4a86c6'], [1, '#3871ad']], ACROSS), { stroke: ALD, 'stroke-width': 1.5 });      // the left one faces away from the window
      poly(c, edge(BACK - 24, -420, PH - 44, PH - 18), 'rgba(10,25,50,.14)');
      for (const Z of [520, -40]) { poly(c, edge(Z + 14, Z - 14, 0, PH), AL, { stroke: ALD, 'stroke-width': 1 }); poly(c, edge(Z + 14, Z + 6, 0, PH), 'rgba(255,255,255,.45)'); }       // joints between panels
      quad(c, sx > 0 ? X : X - T, sx > 0 ? X + T : X, -420, BACK + T, CAP, { stroke: ALD, 'stroke-width': 1 }, PH); }
    for (let i = 0; i <= n; i++) rect(c, xl + i * pw - 8, yt - 5, 16, yb - yt + 9, METAL, 2, { stroke: ALD, 'stroke-width': 1.2 });                 // posts
    quad(c, -PX - T, PX + T, BACK, BACK + T, CAP, { stroke: ALD, 'stroke-width': 1 }, PH); rect(c, xl - 8, yt - 1, xr - xl + 16, 4, '#b4bcc1', 2); }

  // lever-arch files standing at the back of the desk (on a phone the mug stands there)
  if (!narrow) { const c = g(), Z0 = 1010, Z1 = 1150, s = sc(Z0);
    quad(c, -800, -590, Z0 - 30, Z1, 'rgba(60,40,10,.3)', SOFT);
    [['#2f5fa5', 226], ['#3f8f6e', 214], ['#5b6472', 226]].forEach(([col, H], i) => { const X0 = -800 + i * 60, X1 = X0 + 58, f = S('g', {}, c);
      box(f, X0, X1, Z0, Z1, 0, H, { top: '#f4f1e6', front: grad('file' + i, [[0, shade(col, 1.12)], [1, shade(col, 0.82)]], ACROSS), side: shade(col, 0.62) });
      quad(f, X0, X0 + 7, Z0, Z1, col, {}, H); quad(f, X1 - 7, X1, Z0, Z1, col, {}, H);
      const [lx, ly] = P(X0 + 29, Z0, H * 0.84), [hx, hy] = P(X0 + 29, Z0, H * 0.2);
      rect(f, lx - 18 * s, ly, 36 * s, 86 * s, '#fffdf7', 1.5, { stroke: 'rgba(0,0,0,.15)' }); lines(f, lx - 11 * s, ly + 9, 22 * s, 3, 8);
      S('circle', { cx: hx, cy: hy, r: 11 * s, fill: shade(col, 0.5) }, f); S('circle', { cx: hx, cy: hy, r: 11 * s, fill: 'none', stroke: '#d9dde0', 'stroke-width': 1.6 }, f);
      toy(f, () => play(f, ['none', 'translateY(-20px)', 'translateY(-20px)', 'none'], 900)); }); }      // a click: the file is pulled up by its ring and let back

  // pen cup and plant at the back of the desk
  { const c = g(), X = -950, Z = 1000;
    shadow(c, X, Z, 42);
    const t = cyl(c, X, Z, 40, 0, 96, round('#013893'), '#0a3f9c');
    S('ellipse', { cx: t.cx, cy: t.cy + 1, rx: t.rx * 0.86, ry: t.ry * 0.82, fill: '#00173f' }, c);
    // Each pen is a part of its own and is drawn longer than it shows: the rest of it is down in the cup, cut off at the
    // near rim, and comes into view when the pen is drawn out. A click draws out one pen, the next one each time, and
    // lets it slide back.
    S('path', { d: `M${t.cx - t.rx - 40} ${t.cy - 200}H${t.cx + t.rx + 40}V${t.cy}H${t.cx + t.rx}A${t.rx} ${t.ry} 0 0 1 ${t.cx - t.rx} ${t.cy}H${t.cx - t.rx - 40}Z` }, S('clipPath', { id: 'cupmouth' }, defs));
    const incup = S('g', { 'clip-path': 'url(#cupmouth)' }, c), each = []; let next = 0;
    for (const [dx, lean, len, col, cap] of [[-10, -9, 50, '#e8553d', '#fff'], [-2, 2, 60, '#141b2b', '#9aa3a8'], [7, 10, 46, '#4a7fb5', '#fff'], [12, 16, 54, '#e9b949', '#f3d9b0']]) {
      const x0 = t.cx + dx, y0 = t.cy + 2, x1 = x0 + lean, y1 = y0 - len, pen = S('g', {}, incup); each.push([pen, `translate(${(lean * 0.5).toFixed(1)}px, ${(-len * 0.5).toFixed(1)}px)`]);
      S('path', { d: `M${x0 - lean * 0.6} ${y0 + len * 0.6}L${x1} ${y1}`, stroke: col, 'stroke-width': 5, 'stroke-linecap': 'round' }, pen);
      S('path', { d: `M${x0 + lean * 0.8} ${y0 - len * 0.8}L${x1} ${y1}`, stroke: cap, 'stroke-width': 5, 'stroke-linecap': 'round' }, pen);
      S('path', { d: `M${x0 - lean * 0.6 - 1.4} ${y0 + len * 0.6}L${x1 - 1.4} ${y1}`, stroke: 'rgba(255,255,255,.3)', 'stroke-width': 1.2 }, pen); }
    toy(c, () => { const [pen, out] = each[next++ % each.length]; return play(pen, ['none', out, out, 'none'], 1100); });
    S('path', { d: `M${t.cx - t.rx} ${t.cy}A${t.rx} ${t.ry} 0 0 0 ${t.cx + t.rx} ${t.cy}`, fill: 'none', stroke: '#3a6bc4', 'stroke-width': 2.2 }, c); }      // near rim, in front of the pens
  { const c = g(), X = 640, Z = 1000;
    shadow(c, X, Z, 70);
    cyl(c, X, Z, 62, 0, 7, '#cfcbbe', '#e6e3d8');
    cyl(c, X, Z, 42, 7, 104, round('#f3f1ea'), null, 62);
    const t = cyl(c, X, Z, 66, 98, 114, round('#f6f4ec'), '#fbfaf5');
    S('ellipse', { cx: t.cx, cy: t.cy + 1, rx: t.rx * 0.86, ry: t.ry * 0.8, fill: '#5a4632' }, c);
    const leaves = [[-30, -30, 31, '#5d9d63'], [28, -36, 33, '#6fa863'], [-2, -68, 31, '#83bb72'], [-34, -66, 20, '#6fa863'], [30, -78, 19, '#5d9d63'], [-2, -24, 26, '#9cc28a']];
    // every stem and every crown of leaves is its own part, so that each can bend from the soil by itself (the stems stay
    // behind all the leaves, as they were drawn)
    const stems = leaves.map(([dx, dy]) => S('path', { d: `M${t.cx} ${t.cy}Q${t.cx + dx * 0.2} ${t.cy + dy * 0.7} ${t.cx + dx} ${t.cy + dy}`, fill: 'none', stroke: '#4f7f4a', 'stroke-width': 3, 'stroke-linecap': 'round' }, c));
    const crowns = leaves.map(([dx, dy, rad, col], i) => { const l = S('g', {}, c); blob(l, t.cx + dx, t.cy + dy, rad, col, i); return l; });
    // a click: the plant is brushed and its leaves give, the long stems more than the short ones and a moment later
    toy(c, () => leaves.map(([, dy], i) => [stems[i], crowns[i]].map((el) => play(el, settle(1.2 - dy / 22), 1500, [t.cx, t.cy], 'ease-in-out', -dy * 2.2)).pop()).pop()); }

  // desk calendar open at today
  { const c = g(), X0 = 810, X1 = 990, now = new Date();
    quad(c, X0 + 10, X1 + 50, 820, 950, 'rgba(60,40,10,.32)', SOFT);
    poly(c, [P(X0, 850), P(X0, 900, 150), P(X0, 950)], '#9aa3a8');
    const face = [P(X0, 850), P(X1, 850), P(X1, 900, 150), P(X0, 900, 150)], [x0, y1] = face[3], [x1] = face[2], y0 = face[0][1], mx = (x0 + x1) / 2;
    poly(c, face, '#f1ede1', { stroke: 'rgba(0,0,0,.15)' }); lines(c, x0 + 14, y1 + 34, x1 - x0 - 28, 3, 14, 'rgba(20,27,43,.12)');      // the page under today's
    const page = S('g', {}, c);
    poly(page, face, down('#fffdf7', '#efebdf'), { stroke: 'rgba(0,0,0,.15)' });
    rect(page, x0, y1, x1 - x0, 19, '#c8402c'); S('text', { x: mx, y: y1 + 14.5, 'text-anchor': 'middle', 'font-size': 11.5, fill: '#fff' }, page).textContent = `${now.getFullYear() - 1911} 年 ${now.getMonth() + 1} 月`;
    S('text', { x: mx, y: y1 + 56, 'text-anchor': 'middle', 'font-size': 36, fill: '#141b2b' }, page).textContent = now.getDate();
    S('text', { x: mx, y: y0 - 8, 'text-anchor': 'middle', 'font-size': 11, fill: '#5a6478' }, page).textContent = '星期' + '日一二三四五六'[now.getDay()];
    toy(c, () => play(page, ['none', 'scaleY(.1)', 'scaleY(.1)', 'none'], 800, [mx, y1]));      // a click: today's page is lifted on its rings and falls back
    for (let x = x0 + 7; x < x1 - 3; x += 9) S('path', { d: `M${x} ${y1 + 4}v-6`, stroke: '#6b7280', 'stroke-width': 1.6, 'stroke-linecap': 'round' }, c); }

  // monitor: an office PC with the parking system open on it (the screen is drawn by drawScreen). It is the third
  // control on the desk: clicking it opens the search. Built here, put into the scene after the two piles, so that it
  // comes after them in tab order; nothing drawn later overlaps it.
  { const m = S('g', { id: 'pc-hot', class: 'hot', role: 'button', tabindex: 0, 'aria-label': '電腦：查詢所有申請，匯出或匯入 CSV' });
    dyn.pc = { el: m };
    rect(m, 578, 204, 470, 274, 'rgba(10,20,40,.36)', 12, SOFT);      // its shadow on the partition behind
    // the stand: an oval foot lying on the desk, and the neck coming down onto the middle of it. The foot is drawn
    // first, so that the neck ends on top of it and not behind its far rim.
    S('ellipse', { cx: 814, cy: 515, rx: 134, ry: 27, fill: SH }, m);
    S('ellipse', { cx: 800, cy: 511, rx: 84, ry: 18, fill: '#8d969c' }, m); S('ellipse', { cx: 800, cy: 506, rx: 84, ry: 18, fill: grad('foot', [[0, '#dfe3e6'], [1, '#b4bbc0']], ACROSS) }, m);
    S('ellipse', { cx: 807, cy: 509, rx: 31, ry: 7, fill: 'rgba(0,0,0,.2)' }, m);      // the neck's shadow on the foot
    S('path', { d: 'M782 440V506A18 4 0 0 0 818 506V440Z', fill: grad('neck', [[0, '#c6ccd0'], [0.4, '#aeb5b9'], [1, '#858e94']], ACROSS) }, m); rect(m, 782, 460, 36, 10, 'rgba(0,0,0,.18)');
    rect(m, 565, 186, 470, 274, down('#3b4048', '#1f2227'), 12); rect(m, 566.5, 187.5, 467, 271, 'none', 11, { stroke: 'rgba(255,255,255,.16)', 'stroke-width': 1.5 });
    rect(m, 577, 198, 446, 246, '#141b2b', 4);
    dyn.screen = S('g', {}, m);
    poly(m, [[850, 198], [940, 198], [800, 444], [710, 444]], '#fff', { opacity: 0.045 }); poly(m, [[960, 198], [985, 198], [845, 444], [820, 444]], '#fff', { opacity: 0.045 });      // light across the glass
    rect(m, 577, 198, 446, 246, 'none', 4, { stroke: 'rgba(0,0,0,.35)', 'stroke-width': 1.5 });
    S('circle', { cx: 800, cy: 192, r: 2.4, fill: '#0c0e12' }, m); S('circle', { cx: 799.3, cy: 191.3, r: 0.8, fill: '#5a6b85' }, m);
    rect(m, 788, 450, 24, 3.5, 'rgba(255,255,255,.22)', 2); S('circle', { cx: 1016, cy: 452, r: 2.4, fill: '#62e08e' }, m);
    rect(m, 561, 182, 478, 282, 'none', 15, { class: 'ring', stroke: '#ffc533', 'stroke-width': 4 }); }      // amber: it has to show against the wall and the blue partition alike

  // name plate for whichever role is seated: a wedge of blue acrylic with the title on its sloping face
  { const n = g(), X0 = -485, X1 = -175, face = [P(X0, 800), P(X1, 800), P(X1, 832, 72), P(X0, 832, 72)], inset = [P(X0 + 10, 803, 7), P(X1 - 10, 803, 7), P(X1 - 10, 829, 65), P(X0 + 10, 829, 65)];
    quad(n, X0 + 16, X1 + 44, 782, 866, 'rgba(60,40,10,.36)', SOFT);
    poly(n, [P(X1, 800), P(X1, 832, 72), P(X1, 864)], '#001d52');
    poly(n, face, down('#0a3f9c', '#012a70')); poly(n, inset, 'none', { stroke: '#d9b95a', 'stroke-width': 1.2, opacity: 0.85 });
    S('path', { d: `M${face[3].join(' ')}L${face[2].join(' ')}`, stroke: 'rgba(255,255,255,.5)', 'stroke-width': 1.5 }, n);
    dyn.plate = S('text', { x: (face[0][0] + face[1][0]) / 2, y: (face[0][1] + face[3][1]) / 2 + 7, 'text-anchor': 'middle', 'font-size': 20, fill: '#fff' }, n);
    toy(n, () => play(n, ['none', 'rotate(-3deg)', 'rotate(2.2deg)', 'rotate(-1.2deg)', 'none'], 520, [(face[0][0] + face[1][0]) / 2, face[0][1]])); }      // a click: it rocks on its base

  // a mug of coffee on a cork coaster with a little steam, so someone is at work here
  { const spot = g(), X = narrow ? -640 : -700, Z = narrow ? 700 : 520;
    shadow(spot, X, Z, 62);
    cyl(spot, X, Z, 68, 0, 6, '#a47f52', '#c9a06c');
    const c = S('g', {}, spot);      // the mug itself, which a click lifts off the coaster for a sip
    const b = disc(X, Z, 6, 46), t = disc(X, Z, 118, 46), band = [disc(X, Z, 44, 46), disc(X, Z, 62, 46)];
    S('path', { d: `M${t.cx + t.rx - 3} ${t.cy + 14}q27 2 25 23t-27 18`, fill: 'none', stroke: '#d6d2c5', 'stroke-width': 9, 'stroke-linecap': 'round' }, c);
    S('path', { d: `M${t.cx + t.rx - 3} ${t.cy + 13}q25 2 24 22`, fill: 'none', stroke: '#fbfaf5', 'stroke-width': 3, 'stroke-linecap': 'round' }, c);
    cyl(c, X, Z, 46, 6, 118, '#f6f4ec', null);
    S('path', { d: `M${band[0].cx - b.rx} ${band[0].cy}A${b.rx} ${band[0].ry} 0 0 0 ${band[0].cx + b.rx} ${band[0].cy}L${band[1].cx + b.rx} ${band[1].cy}A${b.rx} ${band[1].ry} 0 0 1 ${band[1].cx - b.rx} ${band[1].cy}Z`, fill: '#013893' }, c);
    cyl(c, X, Z, 46, 6, 118, grad('mugsh', [[0, '#fff', 0.35], [0.3, '#fff', 0], [0.6, '#28323f', 0], [1, '#28323f', 0.3]], ACROSS), null);      // one shading over body and band alike
    S('ellipse', { cx: t.cx, cy: t.cy, rx: t.rx, ry: t.ry, fill: '#fbfaf5', stroke: '#d6d2c5', 'stroke-width': 1 }, c);
    S('ellipse', { cx: t.cx, cy: t.cy + 0.5, rx: t.rx * 0.87, ry: t.ry * 0.84, fill: '#d9d4c5' }, c);
    S('ellipse', { cx: t.cx, cy: t.cy + 2.2, rx: t.rx * 0.8, ry: t.ry * 0.68, fill: grad('coffee', [[0, '#7a5435'], [1, '#553722']], ACROSS) }, c);
    S('path', { d: `M${t.cx - t.rx * 0.55} ${t.cy + 1}q${t.rx * 0.2} ${-t.ry * 0.5} ${t.rx * 0.55} ${-t.ry * 0.42}`, fill: 'none', stroke: 'rgba(255,255,255,.35)', 'stroke-width': 1.8, 'stroke-linecap': 'round' }, c);
    for (const [dx, cls] of [[-8, 'steam'], [9, 'steam b']]) S('path', { class: cls, d: `M${t.cx + dx} ${t.cy - 10}q-7 -10 0 -19t0 -19`, fill: 'none', stroke: 'rgba(255,255,255,.9)', 'stroke-width': 3.5, 'stroke-linecap': 'round' }, c);
    toy(spot, () => play(c, ['none', 'translate(10px, -44px) rotate(0deg)', 'translate(16px, -52px) rotate(-16deg)', 'translate(16px, -52px) rotate(-16deg)', 'translate(10px, -44px) rotate(0deg)', 'none'], 1700, [t.cx, t.cy])); }

  // ink pad and stamp (desktop layout only: on a phone the two piles take the whole desk)
  if (!narrow) {
    const s = g();
    quad(s, 566, 722, 160, 306, 'rgba(60,40,10,.4)', SOFT);
    box(s, 560, 700, 180, 310, 0, 18, { top: '#4a5059', front: '#2b2f35', side: '#22262b' });
    quad(s, 572, 688, 192, 298, down('#b5371f', '#d24a33'), {}, 18); quad(s, 572, 688, 286, 298, 'rgba(60,0,0,.28)', {}, 18); quad(s, 572, 582, 192, 298, 'rgba(60,0,0,.2)', {}, 18);      // the pad sits a little below the rim
    const X = 790, Z = 250;
    shadow(s, X, Z, 50);
    const st = S('g', {}, s);
    cyl(st, X, Z, 40, 0, 26, round('#c8402c'), '#d9553f');
    cyl(st, X, Z, 30, 26, 50, round('#7a4e2c'), '#8a5a34');
    const t = cyl(st, X, Z, 21, 50, 128, round('#a06a3c'), null, 25), [kx, ky] = P(X, Z, 142);
    S('circle', { cx: kx, cy: ky, r: 31 * sc(Z), fill: grad('knob', [[0, '#c98f5b'], [0.5, '#a06a3c'], [1, '#6f4524']], { cx: 0.35, cy: 0.3, r: 0.75 }) }, st);
    S('ellipse', { cx: t.cx - t.rx * 0.45, cy: (t.cy + P(X, Z, 60)[1]) / 2, rx: 2, ry: 22, fill: 'rgba(255,255,255,.2)' }, st);
    // a click on either: the stamp is lifted over to the pad, pressed on the ink and put back
    const [ax, ay] = P(X, Z), [bx, by] = P(630, 245, 18), dx = (bx - ax).toFixed(1), dy = by - ay, up = (n) => (dy - n).toFixed(1);
    toy(s, () => play(st, ['none', 'translate(0px, -46px)', `translate(${dx}px, ${up(46)}px)`, `translate(${dx}px, ${up(0)}px)`, `translate(${dx}px, ${up(46)}px)`, 'translate(0px, -46px)', 'none'], 1500));
  }

  // the two piles of paper, each on a clipboard. Each is one focusable control; its paper and the clip holding it are
  // redrawn whenever the counts change. (They are still called trays in the code: they used to sit in letter trays.)
  const tray = (id, cx) => {
    const t = S('g', { id, class: 'hot', role: 'button', tabindex: 0 }, world), D = PILE;
    quad(t, cx - 176, cx + 206, D + 122, D + 650, 'rgba(60,40,10,.42)', SOFT);
    quad(t, cx - 198, cx + 198, D + 112, D + 648, 'transparent');                                                    // the whole spot can be clicked
    box(t, cx - 186, cx + 186, D + 138, D + 652, 0, BOARD, { top: grad(id + 'board', [[0, '#7d5f40'], [1, '#93714d']]), front: '#644a30', side: '#553e28' });
    S('path', { d: `M${P(cx - 186, D + 138, BOARD).join(' ')}L${P(cx + 186, D + 138, BOARD).join(' ')}`, stroke: 'rgba(255,255,255,.3)', 'stroke-width': 1.2 }, t);
    const paper = S('g', { class: 'sheets' }, t), clip = S('g', { class: 'sheets' }, t);
    const [lx, ly] = P(cx, D + 82), LX = narrow ? 170 : 120, LZ = D + (narrow ? 44 : 58);
    quad(t, cx - LX + 6, cx + LX + 10, LZ - 8, D + 100, 'rgba(60,40,10,.3)', SOFT);
    quad(t, cx - LX, cx + LX, LZ, D + 104, '#fff', { stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1 }); poly(t, [P(cx - LX, LZ), P(cx + LX, LZ), P(cx + LX, LZ - 5), P(cx - LX, LZ - 5)], '#d5d8dd');
    const label = S('text', { x: lx, y: ly + (narrow ? 14 : 7), 'text-anchor': 'middle', 'font-size': narrow ? 30 : 20, fill: '#141b2b' }, t);   // phone: the scene is drawn at under half size, so the label is larger
    const a = P(cx - 215, D + 40), b = P(cx + 215, D + 40), c = P(cx, D + 660, 90);
    rect(t, a[0], c[1], b[0] - a[0], a[1] - c[1], 'none', 16, { class: 'ring', stroke: '#013893', 'stroke-width': 4, 'stroke-dasharray': '2 10', 'stroke-linecap': 'round' });
    return { el: t, paper, clip, label, cx };
  };
  dyn.inbox = tray('in-hot', -TRAY); dyn.outbox = tray('out-hot', TRAY); world.append(dyn.pc.el);
  for (const [t, fn] of [[dyn.inbox, () => openTop()], [dyn.outbox, () => openOut()], [dyn.pc, () => openFind()]]) {
    t.el.addEventListener('click', fn);
    t.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fn(); } });
  }
  drawScreen(); refresh();
}

// A sheet of paper lying in its pile: slightly askew, k sheets up the stack. corner(u, v, drop) is a point of it, with
// u and v running -0.5…0.5 across and along the sheet and `drop` the distance below it.
const sheetAt = (cx, k) => {
  const a = ((k * 37) % 7 - 3) * 0.013, ox = ((k * 53) % 9 - 4) * 2.2, ca = Math.cos(a), sa = Math.sin(a);
  return (u, v, drop = 0) => { const x = u * SHEET_W, z = v * SHEET_D; return P(cx + ox + x * ca - z * sa, PILE + SHEET_Z + x * sa + z * ca, BOARD + 2 + k * GAP - drop); };
};
function sheetPoly(parent, cx, k, fill, extra = {}, [u0, u1, v0, v1] = [-0.5, 0.5, -0.5, 0.5]) {
  const c = sheetAt(cx, k);
  return poly(parent, [c(u0, v0), c(u1, v0), c(u1, v1), c(u0, v1)], fill, extra);
}
function drawStack(t, n, stamped) {
  t.paper.textContent = ''; t.clip.textContent = '';
  { // the spring clip at the far end, resting on whatever is under it
    const h = BOARD + (n > 0 ? 2 + (Math.min(n, 14) - 1) * GAP : 0), c = t.cx, D = PILE, face = (X0, X1, Z, h0, h1, fill) => poly(t.clip, [P(X0, Z, h0), P(X1, Z, h0), P(X1, Z, h1), P(X0, Z, h1)], fill);
    quad(t.clip, c - 60, c + 70, D + 588, D + 640, 'rgba(40,25,5,.28)', {}, h);
    face(c - 64, c + 64, D + 596, h, h + 5, '#8d969c'); quad(t.clip, c - 64, c + 64, D + 596, D + 644, '#cfd4d7', { stroke: '#9aa3a8', 'stroke-width': 1 }, h + 5);
    quad(t.clip, c - 64, c + 64, D + 596, D + 606, 'rgba(255,255,255,.45)', {}, h + 5);
    face(c - 36, c + 36, D + 618, h + 5, h + 22, '#aab2b7'); quad(t.clip, c - 36, c + 36, D + 618, D + 644, '#e3e6e8', { stroke: '#9aa3a8', 'stroke-width': 1 }, h + 22);
    const o = disc(c, D + 631, h + 22, 9); S('ellipse', { cx: o.cx, cy: o.cy, rx: o.rx, ry: o.ry, fill: '#7d5f40', stroke: '#9aa3a8', 'stroke-width': 1 }, t.clip);
  }
  const shown = Math.min(n, 14), side = t.cx < 0 ? 0.5 : -0.5, EDGE = { stroke: 'rgba(40,30,10,.22)', 'stroke-width': 0.6 };
  for (let k = 0; k < shown; k++) {
    const c = sheetAt(t.cx, k), drop = k ? GAP : 2;
    if (!k) poly(t.paper, [c(-0.5, -0.5, 2), c(0.5, -0.5, 2), c(0.5, 0.5, 2), c(-0.5, 0.5, 2)], 'rgba(40,25,5,.4)', { transform: `translate(${6 + shown} ${3 + shown * 0.6})` });      // shadow on the board, longer under a taller pile
    // the thickness under this sheet, on the two sides that face the chair
    poly(t.paper, [c(side, -0.5), c(side, 0.5), c(side, 0.5, drop), c(side, -0.5, drop)], '#d2cbb8', EDGE);
    poly(t.paper, [c(-0.5, -0.5), c(0.5, -0.5), c(0.5, -0.5, drop), c(-0.5, -0.5, drop)], '#e4decd', EDGE);
    sheetPoly(t.paper, t.cx, k, '#fffdf7', { stroke: 'rgba(40,30,10,.28)', 'stroke-width': 1 });
    if (k < shown - 1) continue;
    sheetPoly(t.paper, t.cx, k, '#141b2b', {}, [-0.26, 0.26, 0.37, 0.41]);
    for (const [v, u1] of [[0.27, 0.36], [0.2, 0.36], [0.13, 0.36], [0.02, 0.36], [-0.05, 0.36], [-0.12, 0.2]]) sheetPoly(t.paper, t.cx, k, 'rgba(23,35,31,.2)', {}, [-0.38, u1, v, v + 0.025]);
    for (let i = 0; i < 3; i++) sheetPoly(t.paper, t.cx, k, 'none', { stroke: 'rgba(23,35,31,.4)', 'stroke-width': 1.1 }, [-0.38 + i * 0.255, -0.38 + (i + 1) * 0.255, -0.4, -0.22]);
    sheetPoly(t.paper, t.cx, k, '#7b8494', {}, [-0.45, -0.39, 0.43, 0.442]);                                // staple
    if (stamped) { const d = disc(t.cx, PILE + SHEET_Z - 140, BOARD + 2 + k * GAP, 30), [x, y] = c(0, -0.305); S('ellipse', { cx: x, cy: y, rx: d.rx, ry: d.ry, fill: 'rgba(232,85,61,.1)', stroke: '#e8553d', 'stroke-width': 3 }, t.paper); }
  }
}
// The monitor is an office PC that never left Windows XP: a green hill under a blue sky, a blue taskbar with a green
// 開始 button and the time in the tray, drawn in that manner, without Microsoft's flag or photograph. One window is open
// on it, the parking system's search, because clicking the monitor opens exactly that (the finder further down), which
// is also where plates let in or still waiting are looked up.
function drawScreen() {
  const s = dyn.screen; s.textContent = '';
  const X = 577, Y = 198, W = 446, H = 246, BAR = 26, TOP = Y + H - BAR, MID = TOP + BAR / 2, PALE = 'rgba(255,255,255,.85)';
  S('rect', { x: X, y: Y, width: W, height: H, rx: 4 }, S('clipPath', { id: 'pc' }, s));
  const grad = (id, stops) => { const el = S('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, s); for (const [o, c] of stops) S('stop', { offset: o, 'stop-color': c }, el); return `url(#${id})`; };
  const v = S('g', { 'clip-path': 'url(#pc)' }, s);
  const T = (x, y, str, size, fill, anchor) => { const t = S('text', { x, y, 'font-size': size, fill, 'text-anchor': anchor }, v); t.textContent = str; t.style.fontWeight = 700; return t; };
  // wallpaper: sky with a few clouds, a far hill, and the near one with the light on its crest
  rect(v, X, Y, W, H, grad('pcsky', [[0, '#2467d2'], [0.35, '#5c9bea'], [0.62, '#cfe4fa']]));
  for (const [cx, cy, k] of [[330, 40, 1], [130, 64, 0.7], [408, 88, 0.5]]) for (const [dx, dy, rx, ry] of [[0, 0, 46, 12], [-22, -8, 22, 11], [14, -11, 26, 13]]) S('ellipse', { cx: X + cx + dx * k, cy: Y + cy + dy * k, rx: rx * k, ry: ry * k, fill: '#fff', opacity: 0.9 }, v);
  S('path', { d: `M${X + 190} ${Y + 152}Q${X + 350} ${Y + 98} ${X + W} ${Y + 122}V${Y + H}H${X + 190}Z`, fill: '#4c983a' }, v);
  S('path', { d: `M${X} ${Y + 152}C${X + 110} ${Y + 112} ${X + 230} ${Y + 104} ${X + 320} ${Y + 126}S${X + 410} ${Y + 150} ${X + W} ${Y + 138}V${Y + H}H${X}Z`, fill: grad('pchill', [[0, '#93d441'], [0.45, '#5fb02c'], [1, '#37861f']]) }, v);
  S('path', { d: `M${X} ${Y + 192}Q${X + 160} ${Y + 150} ${X + 330} ${Y + 200}T${X + W} ${Y + 194}V${Y + H}H${X}Z`, fill: 'rgba(20,80,20,.2)' }, v);
  // shortcuts down the left edge (a folder, a document, the parking system) and the bin in the far corner; their names
  // are too small to read from the chair
  const name = (x, y, w) => rect(v, x + 13 - w / 2, y + 29, w, 3.5, PALE, 2);
  { const x = X + 20, y = Y + 16; rect(v, x, y + 3, 26, 20, '#d9a53a', 2); rect(v, x, y, 12, 7, '#d9a53a', 2); rect(v, x, y + 7, 26, 16, '#f6d167', 2); name(x, y, 30); }
  { const x = X + 20, y = Y + 66; S('path', { d: `M${x + 4} ${y}h12l6 6v18h-18z`, fill: '#fff' }, v); S('path', { d: `M${x + 16} ${y}v6h6z`, fill: '#c3cee0' }, v); for (let i = 0; i < 3; i++) rect(v, x + 7, y + 10 + i * 4, 12, 1.6, '#9aa7bd'); name(x, y, 34); }
  { const x = X + 20, y = Y + 116; rect(v, x + 1, y, 24, 24, '#fff', 6); T(x + 13, y + 18.5, 'P', 18, '#013893', 'middle'); name(x, y, 26); }
  { const x = X + W - 48, y = Y + 172; S('path', { d: `M${x + 3} ${y + 4}h20l-2.5 20h-15z`, fill: 'rgba(255,255,255,.85)', stroke: '#8fa3bb', 'stroke-width': 1 }, v); rect(v, x + 1, y, 24, 3.5, '#fff', 1.5); for (let i = 0; i < 3; i++) rect(v, x + 8 + i * 4.5, y + 8, 1.4, 12, '#8fa3bb'); name(x, y, 30); }
  // the open window: a title bar, a search field with its button, and a list of three applications with their status.
  // Its title is the only writing on the screen that has to be read, so on a phone, where the scene is drawn at under
  // half size, the title bar is taller and the title larger.
  { const big = mobileMQ.matches, x = X + 66, y = Y + 14, w = W - 82, h = 152, TB = big ? 38 : 24, by = y + TB, fs = big ? 27 : 15, ic = TB - 10, cb = TB - 8;
    rect(v, x + 3, y + 4, w, h, 'rgba(0,20,60,.3)', 7); rect(v, x, y, w, h, '#0b4fc8', 7);
    S('path', { d: `M${x} ${by}v${7 - TB}a7 7 0 0 1 7 -7h${w - 14}a7 7 0 0 1 7 7v${TB - 7}z`, fill: grad('pcwin', [[0, '#4a9bff'], [0.14, '#1466e8'], [0.85, '#0c55d2'], [1, '#0a46b4']]) }, v);
    rect(v, x + 7, y + 5, ic, ic, '#fff', ic * 0.25); T(x + 7 + ic / 2, y + 5 + ic * 0.8, 'P', ic * 0.8, '#013893', 'middle');
    T(x + ic + 14, y + TB / 2 + fs * 0.36, '查詢／匯入匯出', fs, '#fff', 'start');
    { const cx = x + w - 5 - cb / 2, cy = y + 4 + cb / 2, k = cb * 0.22;
      rect(v, cx - cb / 2, cy - cb / 2, cb, cb, '#e2492f', 4, { stroke: 'rgba(255,255,255,.8)', 'stroke-width': 1 });
      S('path', { d: `M${cx - k} ${cy - k}l${2 * k} ${2 * k}M${cx + k} ${cy - k}l${-2 * k} ${2 * k}`, stroke: '#fff', 'stroke-width': big ? 2.6 : 1.8, 'stroke-linecap': 'round' }, v); }
    rect(v, x + 3, by, w - 6, h - TB - 3, '#ece9d8');
    const fx = x + 14, fy = by + 9, fh = 22, fw = w - 28 - 74, FRAME = { stroke: '#7f9db9', 'stroke-width': 1 };
    rect(v, fx, fy, fw, fh, '#fff', 2, FRAME);
    S('circle', { cx: fx + 12, cy: fy + fh / 2 - 1, r: 4.5, fill: 'none', stroke: '#5a6b85', 'stroke-width': 1.8 }, v); S('path', { d: `M${fx + 15.5} ${fy + fh / 2 + 2.5}l4 4`, stroke: '#5a6b85', 'stroke-width': 1.8, 'stroke-linecap': 'round' }, v);
    rect(v, fx + 26, fy + fh / 2 - 2, fw * 0.45, 4, '#c3cee0', 2);
    rect(v, fx + fw + 8, fy, 66, fh, grad('pcbtn', [[0, '#fff'], [1, '#dedccb']]), 3, { stroke: '#003c74', 'stroke-width': 1 }); rect(v, fx + fw + 26, fy + fh / 2 - 2, 30, 4, '#3d4a63', 2);
    const ly = fy + fh + 8, lw = w - 28, rh = (y + h - 11 - ly) / 3;
    rect(v, fx, ly, lw, rh * 3, '#fff', 2, FRAME);
    [[120, '#013893'], [96, '#3f8f6e'], [136, '#c8402c']].forEach(([len, status], i) => { const cy = ly + rh * (i + 0.5);      // waiting, approved, returned
      rect(v, fx + 8, cy - 5.5, 44, 11, '#fff', 2, { stroke: '#141b2b', 'stroke-width': 1.2 }); rect(v, fx + 14, cy - 1.5, 32, 3, '#141b2b', 1.5);
      rect(v, fx + 62, cy - 2, len, 4, '#9aa7bd', 2); rect(v, fx + lw - 62, cy - 6, 54, 12, status, 6);
      if (i) rect(v, fx + 1, cy - rh / 2 - 0.5, lw - 2, 1, '#e4e8ef'); }); }
  // taskbar: the 開始 button, the one program that is running, and the tray with the clock
  rect(v, X, TOP, W, BAR, grad('pcbar', [[0, '#4b8ff5'], [0.12, '#2b6fe8'], [0.55, '#245edb'], [1, '#1941a5']]));
  S('path', { d: `M${X} ${TOP}h56a13 13 0 0 1 0 ${BAR}h-56z`, fill: grad('pcstart', [[0, '#7fd66a'], [0.16, '#45a842'], [0.7, '#36953a'], [1, '#2a7a30']]) }, v);
  for (const [dx, dy] of [[0, 0], [6, 0], [0, 6], [6, 6]]) rect(v, X + 9 + dx, MID - 5.5 + dy, 5, 5, '#fff', 1);
  T(X + 25, MID + 4.5, '開始', 13, '#fff', 'start').style.fontStyle = 'italic';
  rect(v, X + 80, TOP + 3, 120, BAR - 6, '#1c4fb4', 3); rect(v, X + 86, MID - 6, 12, 12, '#fff', 3); T(X + 92, MID + 3.4, 'P', 9.5, '#013893', 'middle'); rect(v, X + 104, MID - 2, 72, 4, PALE, 2);
  rect(v, X + W - 78, TOP, 78, BAR, grad('pctray', [[0, '#32b6f7'], [0.12, '#1594ea'], [1, '#0d76d0']])); rect(v, X + W - 78, TOP, 1.5, BAR, 'rgba(0,30,90,.45)');
  S('circle', { cx: X + W - 64, cy: MID, r: 4, fill: PALE }, v); rect(v, X + W - 55, MID - 4, 8, 8, PALE, 2);
  rect(v, X, TOP, W, 1.5, 'rgba(255,255,255,.3)');
  dyn.pcTime = T(X + W - 10, MID + 4, '', 12, '#fff', 'end');
}
function drawClock() {
  const d = new Date(), m = d.getMinutes() * 6, h = (d.getHours() % 12) * 30 + d.getMinutes() / 2;
  for (const [el, a] of [[dyn.min, m], [dyn.minS, m], [dyn.hour, h], [dyn.hourS, h]]) el.setAttribute('transform', `rotate(${a} 800 118)`);
  dyn.pcTime.textContent = `${UTP.pad(d.getHours())}:${UTP.pad(d.getMinutes())}`;
}

// Frame the desk. It fills the height below the header and is cropped or extended at the sides; a window too narrow
// for both piles zooms out, and the wall takes the extra height. The two piles and the monitor are the controls, so
// they also have to stay clear of the intro card, wherever the stylesheet has put it (top right, across the top on a
// phone, down the right side on a phone held sideways): each is either below the card or to the left of it. The desk
// moves left when that is enough, and is drawn smaller when it is not. The pile labels stay above the status pill.
function fit() {
  const W = innerWidth, H = innerHeight, compact = mobileMQ.matches;
  const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) || 0;
  const LAB = compact ? 872 : 826, FOOT = compact ? 64 : 74;      // scene y of the lower edge of the pile labels, and how much desk is drawn below them
  const pr = pill.getBoundingClientRect(), PILL = pr.height > 4 ? H - pr.top + 8 : 0;      // px the labels have to keep from the bottom edge (the pill is not shown on the compact desk)
  // the largest scale at which the scene line y is still at or below the screen line py
  const below = (y, py) => Math.min((H - py) / (LAB + FOOT - y), (H - py - PILL) / (LAB - y));
  const s0 = Math.min(below(compact ? 50 : 0, bar), W / (compact ? 840 : 1240));      // the designed frame fits below the header, so the clock and window are not cut off by it (the compact desk keeps no bare wall above them)
  const MON = 245, MON_Y = 180, PILES = compact ? 405 : 430, PILES_Y = 515;      // half the width of the monitor and of the two piles, and their upper edges
  const card = intro.getBoundingClientRect(), under = card.bottom + 12, room = card.left - 12, EDGE = 8;
  let s = 0, half = 0;      // half: half the width of what has to end to the left of the card (0: nothing has to)
  for (const [k, h] of [
    [below(MON_Y, under), 0],                                                               // everything below the card
    [Math.min(below(PILES_Y, under), (room - EDGE) / (PILES + MON)), MON],                  // the piles below it, the monitor beside it
    [(room - EDGE) / (2 * PILES), PILES],                                                   // everything beside it
  ]) { const v = Math.min(s0, k); if (v > s + 1e-6) { s = v; half = h; } }
  if (s < s0 * 0.8) { s = Math.max(s0 * 0.8, 0.05); half = 0; }      // no room at all (a very small window): a card over part of the desk is better than a desk too small to tap
  const cx = half ? Math.min(W / 2, room - half * s) : W / 2;      // where the middle of the desk is drawn
  const vw = W / s, vh = H / s;
  svg.setAttribute('viewBox', `${800 - cx / s} ${LAB + Math.max(FOOT, PILL / s) - vh} ${vw} ${vh}`);
}

/* ---------- desk state → scene, intro card, status pill ---------- */
const intro = $('#intro'), pill = $('#pill'), review = $('#review'), sheet = $('#sheet'), panel = $('#panel'), outbox = $('#outbox'), outlist = $('#outlist'), finder = $('#finder'), findlist = $('#findlist');
let current = null, busy = false;
const PC_HINT = '如需查詢特定申請，或匯出、匯入 CSV，請點選桌上的電腦。';      // the monitor carries no label on the desk, so the card says what it is for
function refresh() {
  const role = ROLES[rstate.role], q = queue(), done = processed(), other = rstate.role === 'office' ? 'head' : 'office';
  drawStack(dyn.inbox, q.length - (current ? 1 : 0), false); drawStack(dyn.outbox, done.length, true);
  dyn.inbox.label.textContent = `待審 ${q.length} 件`; dyn.outbox.label.textContent = `已處理 ${done.length} 件`;
  dyn.inbox.el.setAttribute('aria-label', q.length ? `待審文件 ${q.length} 件，點選以開始審核` : '待審文件：目前無待審案件');
  dyn.inbox.el.classList.toggle('empty', !q.length); dyn.inbox.el.setAttribute('aria-disabled', String(!q.length));
  dyn.outbox.el.setAttribute('aria-label', `已處理文件 ${done.length} 件，檢視清單`);
  dyn.plate.textContent = role.name;
  drawClock();
  document.querySelectorAll('.roles [data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === rstate.role)));
  intro.innerHTML = q.length ? `
      <p class="eyebrow">${esc(role.name)}的辦公桌</p>
      <h1>共 ${q.length} 件申請${role.todo}</h1>
      <p>請點選左側的待審文件，即可開始審核。審閱並完成簽核或退回後，文件將移至右側「已處理」。${PC_HINT}</p>
      <button class="btn" id="btn-open" type="button">開始審核 →</button>` : `
      <p class="eyebrow">${esc(role.name)}的辦公桌</p>
      <h1>待審案件已全數處理完畢</h1>
      <p>${done.length ? `右側已處理文件共 ${done.length} 件，可點選檢視或撤回。` : '此身分目前無待審文件。'}${queue(other).length ? `另一身分尚有 ${queue(other).length} 件待審。` : ''}${PC_HINT}</p>
      <button class="btn ghost" id="btn-switch" type="button">切換為${esc(ROLES[other].name)}</button>`;
  pill.textContent = q.length ? `待審 ${q.length} 件 · 請點選左側待審文件，或按 Enter 開始審核` : `目前無待審文件 · 已處理 ${done.length} 件`;
  fit();      // the card has just changed height
}
function setRole(r) {
  if (current || busy || !ROLES[r] || r === rstate.role) return;
  rstate.role = r; store.setRole(r); refresh();
  if (!finder.hidden) renderFind(); else if (!outbox.hidden) renderOut();      // a list that is open shows the new desk's rows and actions
}
// The desk behind an open window is out of reach. The header is not part of the desk: its links stay live, and the role
// switch is only disabled while a sheet is in hand, because that sheet belongs to the role that opened it.
function lockDesk(on) {
  for (const el of [$('#stage'), intro, pill]) el.inert = on;
  for (const b of document.querySelectorAll('.roles [data-role]')) b.disabled = !!current;
}

/* ---------- the sheet in hand ---------- */
function sealHTML(l, fresh) {
  const d = new Date(l.at);
  return `<span class="seal${fresh ? ' thump' : ''}"><b>${ROLES[l.role].seal}</b><small>${ROLES[l.role].short}<br>${roc(d)}</small></span>`;
}
function renderSheet(rec, fresh = false) {
  const flags = checks(rec).filter((c) => !c.ok), badPlates = new Set(flags.flatMap((f) => f.plates || [])), badTimes = new Set(flags.flatMap((f) => f.times || []));
  const dateBad = flags.some((f) => f.key === 'date');
  const again = rec.log.map((l) => l.action).lastIndexOf('resubmit'), live = store.live(rec);      // seals from before a resubmission no longer count
  const head = [...live].reverse().find((l) => l.role === 'head' && l.action === 'approve'), office = [...live].reverse().find((l) => l.role === 'office' && l.action === 'approve');
  const last = rec.log[rec.log.length - 1], isNew = (l) => fresh && l === last;
  const waiting = (role) => !rec.returned && rec.stage === ROLES[role].stage;
  sheet.innerHTML = `
    <p class="docno"><span class="plate" id="paper-id">${esc(rec.id)}</span>${rec.demo ? '<span class="tag">示範資料</span>' : rec.imported ? '<span class="tag">CSV 匯入</span>' : '<span class="tag ok">來自申請端</span>'}</p>
    <header><h2 id="paper-title">臺北市立大學臨時停車申請表</h2></header>
    ${rec.returned ? `<span class="seal returned${fresh ? ' thump' : ''}"><b>退回</b></span>` : ''}
    <table class="form"><tbody>
      <tr><th scope="row">申請單位</th><td>${esc(rec.unit)}</td><th scope="row">申請日期</th><td>${roc(new Date(rec.createdAt))}</td></tr>
      <tr><th scope="row">申請人</th><td>${esc(rec.applicant)}</td><th scope="row">Email</th><td>${esc(rec.email)}</td></tr>
      <tr><th scope="row">停車校區</th><td>${esc(rec.campus)}</td><th scope="row">活動日期</th><td class="${dateBad ? 'flag' : ''}">${esc(UTP.dateRange(rec))}</td></tr>
      <tr><th scope="row">活動名稱</th><td colspan="3">${esc(rec.event)}</td></tr>
    </tbody></table>
    <h3>貴賓名單 <small>本校採車牌辨識系統，請務必確認車號正確</small></h3>
    <table class="guests"><thead><tr><th scope="col">車號</th><th scope="col">姓名（手機）</th><th scope="col">進入校區時間</th></tr></thead><tbody>
      ${rec.guests.map((g, i) => `<tr><td class="${badPlates.has(g.plate) ? 'flag' : ''}"><span class="plate">${esc(g.plate)}</span></td><td>${esc(g.name)}${g.phone ? `<br><small>${esc(g.phone)}</small>` : ''}</td><td class="${badTimes.has(i) ? 'flag' : ''}">${esc(g.from)} – ${esc(g.to)}${g.overnight ? '（隔日）' : ''}</td></tr>`).join('')}
    </tbody></table>
    <div class="signs" id="signs">
      <div><strong>申請人</strong>${esc(rec.applicant)}<br><small>${stamp(rec.createdAt)} 送出${again >= 0 ? `<br>${stamp(rec.log[again].at)} 修改後重新送出` : ''}</small></div>
      <div class="${waiting('head') ? 'now' : ''}"><strong>申請單位主管</strong>${head ? sealHTML(head, isNew(head)) : `<span class="wait">${waiting('head') ? '等待核章' : '—'}</span>`}</div>
      <div class="${waiting('office') ? 'now' : ''}"><strong>事務組 車牌系統建檔</strong>${office ? `${sealHTML(office, isNew(office))}${office.note ? `<br><small>備註：${esc(office.note)}</small>` : ''}` : `<span class="wait">${waiting('office') ? '等待建檔' : '—'}</span>`}</div>
    </div>
    ${rec.returned ? `<p class="note" style="background:#fde7e4;color:#8f1d16">退回原因（${(ROLES[rec.returned.role] || {}).short || ''}）：${esc(rec.returned.reason)}</p>` : ''}
    <ol class="rules"><li>車輛請依規定路線及限速行駛，並停放於停車格內；違規者日後不再受理申請。</li><li>本校僅提供停車空間，不負車輛保管責任。</li></ol>`;
}
// who did what and when; opened from the start when the application has been returned before
const recordOf = (rec, open = false) => `<details class="history"${open ? ' open' : ''}><summary>審核紀錄</summary>${UTP.ui.log(rec)}</details>`;
function renderPanel(rec) {
  const role = ROLES[rstate.role], bad = checks(rec).filter((c) => !c.ok), n = queue().length;       // only what needs a look is listed; a clean application gets the one line below
  const chips = [...bad.map((c) => c.text), '資料不完整，請補齊後重新申請'];
  // Two parts: what there is to read and write (.pbody), and the decision (.decide). Beside the sheet they are one card.
  // Under the sheet (a phone: see review.css) the decision is a bar that stays at the bottom of the window, so the sheet
  // can be signed from wherever it has been read to; the bar then also says what the automatic checks found.
  panel.innerHTML = `
    <div class="pbody">
    <p class="eyebrow">${esc(role.name)} · ${queue()[0]?.id === rec.id ? `待審 ${n} 件中之第 1 件` : `由查詢結果開啟，待審共 ${n} 件`}</p>
    <h2>${role.ask}</h2>
    ${bad.length ? `<ul class="checks" id="checks">${bad.map((c) => `<li class="bad">${esc(c.text)}</li>`).join('')}</ul>` : ''}
    <p class="fine">${bad.length ? `共 ${bad.length} 項須留意，已於文件上以黃底標示。` : '自動檢查未發現異常。'}自動檢查僅供參考，仍由審核人員決定。</p>
    ${recordOf(rec, rec.log.some((l) => l.action === 'return'))}
    <label class="field"><span class="lab">備註 <span class="hint">（退回時必填，將提供申請人參閱）</span></span><textarea id="f-note" aria-describedby="err-note"></textarea><span class="err" id="err-note" role="alert"></span></label>
    <div class="chips" aria-label="常用退回原因">${chips.map((c) => `<button type="button" data-chip="${esc(c)}">＋ ${esc(c.length > 16 ? c.slice(0, 15) + '…' : c)}</button>`).join('')}</div>
    </div>
    <div class="decide">
      <button class="btn" id="btn-approve" type="button">${role.btn}</button>
      <button class="btn ghost danger" id="btn-return" type="button">退回<span class="wide">申請人</span></button>
      <button class="btn ghost" id="btn-later" type="button"${n < 2 ? ' disabled' : ''}>稍後處理</button>
      <div class="dfoot">${bad.length ? `<button class="linkbtn seen bad" id="btn-seen" type="button">${bad.length} 項須留意 · 查看</button>` : '<span class="seen">自動檢查未發現異常</span>'}<button class="linkbtn" id="btn-back" type="button">返回桌面<span class="wide">（Esc）</span></button></div>
    </div>`;
}
// move the sheet between its place on the desk and the reading position
function fly(tray, dir) {
  if (reduceMotion) return Promise.resolve();
  const r = tray.paper.getBoundingClientRect().width ? tray.paper.getBoundingClientRect() : tray.el.getBoundingClientRect(), b = sheet.getBoundingClientRect();
  const k = Math.max(0.05, r.width / b.width);
  const at = `translate(${r.left + r.width / 2 - (b.left + b.width / 2)}px, ${r.top + r.height / 2 - (b.top + b.height / 2)}px) scale(${k}, ${Math.max(0.03, r.height / b.height)}) rotate(-2deg)`;
  const frames = dir === 'in' ? [{ transform: at, opacity: .5 }, { transform: 'none', opacity: 1 }] : [{ transform: 'none', opacity: 1 }, { transform: at, opacity: .4 }];
  const a = sheet.animate(frames, { duration: 420, easing: 'cubic-bezier(.3, .7, .2, 1)', fill: 'both' });
  return Promise.race([a.finished.catch(() => {}), sleep(700)]).then(() => a.cancel());
}
// the list that opens from the processed pile, and the search that opens from the monitor, grow out of what was clicked
function pop(card, from) {
  if (reduceMotion) return;
  const r = from.getBoundingClientRect(), b = card.getBoundingClientRect();
  card.animate([{ transform: `translate(${r.left + r.width / 2 - (b.left + b.width / 2)}px, ${r.top + r.height / 2 - (b.top + b.height / 2)}px) scale(.2)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.3, .7, .2, 1)' });
}
const openTop = () => openSheet(queue()[0]);
async function openSheet(rec) {                 // any application waiting for this reviewer; normally the top one
  if (busy || current || !outbox.hidden || !finder.hidden || !rec) return;
  busy = true; current = rec;
  renderSheet(rec); renderPanel(rec);
  review.classList.add('moving'); review.hidden = false; review.scrollTop = 0; lockDesk(true);
  drawStack(dyn.inbox, queue().length - 1, false);
  requestAnimationFrame(() => review.classList.remove('moving'));
  await fly(dyn.inbox, 'in');
  sheet.focus({ preventScroll: true });
  busy = false;
}
async function putAway(to) {                    // to: 'in' (back on the stack) or 'out' (processed tray)
  review.classList.add('moving');
  review.scrollTop = 0;
  await fly(to === 'out' ? dyn.outbox : dyn.inbox, 'out');
  review.hidden = true; review.classList.remove('moving'); current = null; lockDesk(false);
  refresh();
  (queue().length ? dyn.inbox.el : $('#btn-switch') || dyn.outbox.el).focus({ preventScroll: true });
}
async function close(kind) {
  if (busy || !current) return; busy = true;
  if (kind === 'later') store.setLater(current.id);
  await putAway('in');
  busy = false;
}
async function act(action) {
  if (busy || !current) return;
  const ta = $('#f-note'), note = ta.value.trim();
  if (action === 'return' && !note) { ta.setAttribute('aria-invalid', 'true'); $('#err-note').textContent = '請填寫退回原因，以利申請人修正'; ta.focus(); return; }
  busy = true;
  panel.querySelectorAll('button, textarea').forEach((el) => { el.disabled = true; });
  if (!decide(current, action, note)) {          // withdrawn or already handled elsewhere while it lay open here
    const id = current.id; await putAway('in'); pill.textContent = `${id} 已不在待審清單（申請人已撤回，或已於他處處理）`; busy = false; return;
  }
  renderSheet(current, true);
  const mark = sheet.querySelector('.thump');
  if (mark) { const r = mark.getBoundingClientRect(), floor = stackMQ.matches ? $('.decide', panel).getBoundingClientRect().top : innerHeight; if (r.bottom > floor || r.top < 60) mark.scrollIntoView({ block: 'center' }); }      // under the sheet, the decision bar covers the foot of the window
  pill.textContent = action === 'approve' ? `${current.id} ${ROLES[rstate.role].did}` : `${current.id} 已退回申請人`;
  await sleep(reduceMotion ? 350 : 950);
  await putAway('out');
  busy = false;
}
panel.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.chip) { const ta = $('#f-note'); ta.value = (ta.value.trim() ? ta.value.trim() + '；' : '') + b.dataset.chip; ta.removeAttribute('aria-invalid'); $('#err-note').textContent = ''; ta.focus(); return; }
  if (b.id === 'btn-seen') { $('#checks').scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
  if (b.id === 'btn-approve') act('approve'); else if (b.id === 'btn-return') act('return'); else if (b.id === 'btn-later') close('later'); else if (b.id === 'btn-back') close('back');
});
panel.addEventListener('input', (e) => { if (e.target.id === 'f-note' && e.target.value.trim()) { e.target.removeAttribute('aria-invalid'); $('#err-note').textContent = ''; } });
review.addEventListener('click', (e) => { if (e.target === review) close('back'); });

/* ---------- processed tray ---------- */
function renderOut() {
  const role = ROLES[rstate.role], list = processed();
  outlist.innerHTML = `
    <p class="eyebrow">${esc(role.name)} · 已處理</p>
    <h2 id="out-title" tabindex="-1">已處理文件共 ${list.length} 件</h2>
    ${list.length ? '' : '<p class="note">目前尚無已處理文件。</p>'}
    ${list.map((r) => { const l = lastBy(r, rstate.role), ret = l.action === 'return';
      return `<article class="rec"><h3><span class="plate">${esc(r.id)}</span><span class="tag ${ret ? 'bad' : 'ok'}">${ret ? '已退回申請人' : role.did}</span></h3>
        <p class="meta">${esc(r.unit)}　${esc(UTP.dateRange(r))}　${esc(r.event)}<br>車號：${r.guests.map((g) => `<span class="plate">${esc(g.plate)}</span>`).join('、')}<br>${stamp(l.at)}${l.note ? `　${ret ? '原因' : '備註'}：${esc(l.note)}` : ''}</p>
        ${recordOf(r)}
        ${canUndo(r) ? `<button class="btn ghost small" type="button" data-undo="${esc(r.id)}">撤回並重新列入待審</button>` : '<p class="meta">下一階段已處理，無法撤回。</p>'}</article>`; }).join('')}
    <div class="listfoot"><button class="btn small" id="btn-out-close" type="button">返回桌面</button><button class="linkbtn" id="btn-reset" type="button">重置示範資料</button></div>`;
}
function openOut() { if (busy || current) return; renderOut(); outbox.hidden = false; pop(outlist, dyn.outbox.el); lockDesk(true); $('#out-title').focus({ preventScroll: true }); }
function closeOut() { if (outbox.hidden) return; outbox.hidden = true; lockDesk(false); refresh(); dyn.outbox.el.focus({ preventScroll: true }); }
outbox.addEventListener('click', (e) => {
  if (e.target === outbox) return closeOut();
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.undo) { undo(b.dataset.undo); renderOut(); refresh(); $('#out-title').focus({ preventScroll: true }); }
  else if (b.id === 'btn-out-close') closeOut();
  else if (b.id === 'btn-reset') { store.resetDemo(); closeOut(); }
});

/* ---------- search: every application, whatever desk it is on ---------- */
const FILTERS = [['', '所有狀態'], ['head', '待主管核章'], ['office', '待事務組建檔'], ['returned', '已退回'], ['done', '已核准'], ['withdrawn', '已撤回']];
const TONE = { head: 'wait', office: 'wait', returned: 'bad', done: 'ok', withdrawn: 'muted' };      // the dot beside each status in the filter, in the colour of its tag
const STATUS = Object.fromEntries(FILTERS);      // the short names the filter uses also label the rows; the full wording (statusOf) is for the applicant's pages and the CSV
const want = { q: '', date: '', status: '' };
// Line icons for this window (Lucide, ISC licence); the ones on its fixed buttons are written out in review.html.
const ICONS = {
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', tick: '<path d="M20 6 9 17l-5-5"/>', go: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  ok: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', skip: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/>', bad: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  sheet: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8"/><path d="M8 17h8"/>',
  none: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
};
const ic = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
// Status and date wait behind the 篩選 button; what is set shows beside the count, each with its own way off.
const fpop = $('#find-filters'), fbtn = $('#btn-filter');
// The panel shows the status that is chosen; the others are a list that drops from it only when asked for.
const sbtn = $('#btn-status'), slist = $('#find-status');
function setStatus(on, focus = true) {
  slist.hidden = !on; sbtn.setAttribute('aria-expanded', String(on));
  if (focus) (on ? slist.querySelector('[aria-pressed=true]') || slist.querySelector('button') : sbtn).focus({ preventScroll: true });
}
function setFilters(on, focus = true) {
  fpop.hidden = !on; fbtn.setAttribute('aria-expanded', String(on)); setStatus(false, false);
  if (focus) (on ? sbtn : fbtn).focus({ preventScroll: true });
}
let listed = [];                                // what the list shows right now, which is exactly what the export writes
function renderFind() {
  const found = store.search({ q: want.q, date: want.date }), list = want.status ? found.filter((r) => UTP.statusOf(r).key === want.status) : found;      // the counts on the buttons follow the words and the date
  for (const b of finder.querySelectorAll('[data-status]')) {      // each status says how many it holds; one that holds none is dimmed
    const k = b.dataset.status, n = k ? found.filter((r) => UTP.statusOf(r).key === k).length : found.length;
    b.setAttribute('aria-pressed', String(k === want.status)); b.classList.toggle('none', !n);
    b.querySelector('i').textContent = n;
  }
  sbtn.innerHTML = `<span class="dot ${TONE[want.status] || ''}"></span><span>${STATUS[want.status]}</span>`;
  const set = [want.status && ['status', FILTERS.find(([k]) => k === want.status)[1]], want.date && ['date', want.date]].filter(Boolean);
  $('#filter-n').textContent = set.length; $('#filter-n').hidden = !set.length; fbtn.classList.toggle('on', !!set.length);
  $('#find-active').innerHTML = set.map(([k, t]) => `<button type="button" class="fchip" data-drop="${k}" aria-label="移除條件：${esc(t)}">${esc(t)}${ic('x')}</button>`).join('');
  listed = list;
  $('#find-count').textContent = list.length ? `符合條件共 ${list.length} 件` : '查無符合條件的申請';
  $('#btn-export span').textContent = `匯出 CSV（${list.length} 件）`; $('#btn-export').disabled = !list.length;
  $('#btn-find-clear').hidden = !want.q && !want.date && !want.status;
  // A table row per application: what tells it apart from the others is in the columns, the rest opens under it. Rows
  // the reviewer has opened stay open when the list is drawn again (typing, or a change from another tab).
  const open = new Set([...findlist.querySelectorAll('details[open]')].map((d) => d.dataset.id));
  findlist.innerHTML = list.length ? list.map((r) => {
    const mine = queue().some((x) => x.id === r.id), plates = r.guests.map((g) => g.plate).join('、'), st = UTP.statusOf(r);
    return `<article class="rec"><details data-id="${esc(r.id)}"${open.has(r.id) ? ' open' : ''}>
      <summary><i class="chev"></i><h3><span class="plate">${esc(r.id)}</span></h3>
        <span class="st"><span class="tag ${st.tone}" title="${st.label}">${STATUS[st.key]}</span></span>
        <span class="when">${esc(UTP.dateRange(r))}</span>
        <span class="what"><b>${esc(r.unit)}</b><small>${esc(r.event)}</small></span>
        <span class="plates plate" title="${esc(plates)}">${esc(plates)}</span></summary>
      <div class="more">
        <p class="meta">申請人：${esc(r.applicant)}　${esc(r.campus)}　${r.guests.length} 輛車${r.demo ? '<span class="tag muted">示範資料</span>' : ''}${r.imported ? '<span class="tag muted">CSV 匯入</span>' : ''}</p>
        <ul class="carlist">${r.guests.map((g) => `<li><span class="plate">${esc(g.plate)}</span>${esc(g.from)}–${esc(g.to)}${g.overnight ? '（隔日）' : ''}</li>`).join('')}</ul>
        ${r.returned ? `<p class="note bad">退回原因（${(ROLES[r.returned.role] || {}).short || ''}）：${esc(r.returned.reason)}</p>` : ''}
        ${UTP.ui.log(r)}
      </div></details>
      ${mine ? `<button class="btn small" type="button" data-take="${esc(r.id)}">開啟審核${ic('go')}</button>` : ''}</article>`; }).join('')
    : `<p class="empty">${ic('none')}請更換關鍵字，或調整篩選條件。</p>`;
}
// Where the finder puts focus by itself: the search box on a desk with a keyboard, the window's title on a touch screen.
const findStart = () => (touchMQ.matches ? $('#find-title') : $('#find-q')).focus({ preventScroll: true });
function openFind() {
  if (busy || current || !outbox.hidden || !finder.hidden) return;
  $('#find-status').innerHTML = FILTERS.map(([k, name]) => `<button type="button" data-status="${k}" aria-pressed="false"><span class="dot ${TONE[k] || ''}"></span><span>${name}</span><i></i>${ic('tick')}</button>`).join('');
  $('#find-q').value = want.q; $('#find-date').value = want.date;
  findlist.textContent = ''; setFilters(false, false);      // rows opened last time start closed, and so does the filter
  renderFind(); finder.hidden = false; finder.scrollTop = 0; $('#findbody').scrollTop = 0; pop($('.find', finder), dyn.screen); lockDesk(true); findStart();
}
function closeFind() { if (finder.hidden) return; finder.hidden = true; plan = null; showIO(''); setFilters(false, false); lockDesk(false); refresh(); dyn.pc.el.focus({ preventScroll: true }); }

/* ---------- CSV in and out ----------
   Export writes exactly the applications the list shows. Import is two steps, because nothing on this site can delete an
   application: the file is read into a plan and shown first, and only "匯入" writes it. */
const findio = $('#find-io'), findfile = $('#find-file');
let plan = null;                                // what the reviewer is looking at in #find-io, until they import or cancel
const stampDay = () => UTP.ymd(new Date()).replace(/-/g, '');
function download(name, text) {                 // a temporary link, so it also works from file://
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function save(name, text) { window.__rev.lastExport = { name, text }; download(name, text); }
const cars = (list) => list.reduce((n, r) => n + r.guests.length, 0);
// What #find-io says. A file being looked at (taking) has the window to itself: the conditions, the list and the foot
// step aside until it is imported or cancelled. The line that says an import is done only sits above the list.
function showIO(html, taking = false) {
  findio.innerHTML = html; finder.classList.toggle('importing', taking);
  $('#find-title').textContent = taking ? '匯入 CSV' : '查詢申請';
  if (taking) { setFilters(false, false); findio.querySelector('button')?.focus({ preventScroll: true }); }
}
function ioFail(name, why) { plan = null; showIO(`<p class="note bad">${ic('bad')}${esc(name)}：${esc(why)}</p><div class="acts"><button class="btn ghost small" id="btn-import-cancel" type="button">關閉</button></div>`, true); }
function ioPreview(name) {
  const p = plan, parts = [['ok', `可匯入 ${p.ready.length} 件（${p.cars} 輛車）`]];
  if (p.skipped.length) parts.push(['skip', `${p.skipped.length} 件的編號已存在，將略過`]);
  if (p.bad) parts.push(['bad', `${p.bad} 件資料有誤，將不匯入`]);
  const MAX = 8, more = p.errors.length - MAX;
  showIO(`<p class="meta file">${ic('sheet')}${esc(name)}</p>
    <ul class="iosum">${parts.map(([k, t]) => `<li class="${k}">${ic(k)}${t}</li>`).join('')}</ul>
    ${p.errors.length ? `<ul class="ioerr">${p.errors.slice(0, MAX).map((x) => `<li>第 ${x.row} 列：${esc(x.text)}</li>`).join('')}${more > 0 ? `<li>另有 ${more} 項</li>` : ''}</ul>` : ''}
    <p class="fine">匯入之申請自「等待單位主管核章」階段開始，其後依一般流程簽核；既有申請不受影響。</p>
    <div class="acts">${p.ready.length ? `<button class="btn small" id="btn-import-go" type="button">匯入 ${p.ready.length} 件</button>` : ''}<button class="btn ghost small" id="btn-import-cancel" type="button">取消</button></div>`, true);
}
async function readFile(file) {
  plan = null; showIO('');
  if (file.size > 1048576) return ioFail(file.name, '檔案超過 1 MB，無法匯入。');
  let p; try { p = UTP.csv.read(UTP.csv.decode(await file.arrayBuffer())); } catch { return ioFail(file.name, '無法讀取此檔案。'); }
  if (finder.hidden) return;                    // closed while the file was being read
  if (p.fatal) return ioFail(file.name, p.fatal);
  plan = p; ioPreview(file.name);
}
findfile.addEventListener('change', () => { const file = findfile.files[0]; findfile.value = ''; if (file) readFile(file); });
finder.addEventListener('input', (e) => { if (e.target.id === 'find-q') want.q = e.target.value; else if (e.target.id === 'find-date') want.date = e.target.value; else return; renderFind(); });
finder.addEventListener('pointerdown', (e) => { if (!slist.hidden && !e.target.closest('.statbox')) setStatus(false, false); if (!fpop.hidden && !e.target.closest('.filterbox')) setFilters(false, false); });      // a press anywhere else in the window puts the filter away
finder.addEventListener('click', (e) => {
  if (e.target === finder) return closeFind();
  const b = e.target.closest('button'); if (!b) return;
  if ('status' in b.dataset) { want.status = b.dataset.status; renderFind(); setStatus(false); }
  else if (b.id === 'btn-status') setStatus(slist.hidden);
  else if (b.id === 'btn-filter') setFilters(fpop.hidden);
  else if (b.id === 'btn-filter-reset') { want.date = want.status = ''; $('#find-date').value = ''; renderFind(); }
  else if (b.dataset.drop) { want[b.dataset.drop] = ''; if (b.dataset.drop === 'date') $('#find-date').value = ''; renderFind(); fbtn.focus({ preventScroll: true }); }
  else if (b.id === 'btn-find-clear') { want.q = want.date = want.status = ''; $('#find-q').value = $('#find-date').value = ''; renderFind(); findStart(); }
  else if (b.id === 'btn-find-close') closeFind();
  else if (b.id === 'btn-export') save(`臨時停車申請_${stampDay()}.csv`, UTP.csv.export(listed));
  else if (b.id === 'btn-template') save('臨時停車申請_匯入範本.csv', UTP.csv.template());
  else if (b.id === 'btn-import') findfile.click();
  else if (b.id === 'btn-import-cancel') { plan = null; showIO(''); $('#btn-import').focus({ preventScroll: true }); }
  else if (b.id === 'btn-import-go') {
    const made = plan ? store.importAll(plan.ready) : [];
    plan = null; showIO(`<p class="okline">${ic('ok')}已匯入 ${made.length} 件（${cars(made)} 輛車），已列入單位主管待審文件。</p>`);
    renderFind(); $('#findbody').scrollTop = 0; findStart();
  }
  else if (b.dataset.take) { const id = b.dataset.take; closeFind(); openSheet(queue().find((r) => r.id === id)); }
});

/* ---------- wiring ---------- */
intro.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'btn-open') openTop(); else if (b.id === 'btn-switch') { setRole(rstate.role === 'office' ? 'head' : 'office'); ($('#btn-open') || $('#btn-switch'))?.focus(); } });
$('#topbar').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) setRole(b.dataset.role); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (current) close('back'); else if (!finder.hidden) { if (fpop.hidden) closeFind(); else if (!e.defaultPrevented) { if (slist.hidden) setFilters(false); else setStatus(false); } } else closeOut(); }
  else if (e.key === 'Enter' && !current && outbox.hidden && finder.hidden && (document.activeElement === document.body || !document.activeElement)) openTop();
});
addEventListener('resize', fit);
document.fonts?.ready.then(fit);      // the card's heading is set in a web font, which changes its height when it arrives
mobileMQ.addEventListener('change', buildScene);
store.onChange(() => { if (!finder.hidden) renderFind(); else if (!current && !busy && outbox.hidden) refresh(); });      // a new application sent from another tab lands on the desk
setInterval(drawClock, 20000);
buildScene();

window.__rev = { get role() { return rstate.role; }, get current() { return current?.id ?? null; }, get busy() { return busy; }, queue: (r) => queue(r).map((x) => x.id), processed: (r) => processed(r).map((x) => x.id), record: (id) => records().find((r) => r.id === id), checks: (id) => checks(records().find((r) => r.id === id)), leadDays, setRole };
UTP.ui.header('review.html');
