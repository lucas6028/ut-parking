'use strict';
/* ============================================================================================
   Reviewer's desk: the approval side of the parking application.
   The scene is one illustrated SVG seen from the reviewer's chair. Applications waiting for this
   reviewer are a stack of paper in the left tray; clicking it brings the top sheet up as a DOM
   form (official layout), where it is stamped or returned and then slides into the right tray.
   Records are shared with the applicant pages through the store in assets/core.js.
   ============================================================================================ */
const $ = (s, r = document) => r.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobileMQ = matchMedia('(max-width: 820px)');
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
   front edge, h = height above the desk. Everything lying on the desk is projected through P(); things that
   stand up (monitor, mug, plant) are drawn straight on at the spot where they touch the desk. */
const NS = 'http://www.w3.org/2000/svg';
const svg = $('#scene'), world = $('#world');
function S(tag, attrs, parent) { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); if (parent) parent.appendChild(el); return el; }
const HORIZON = 150, FRONT = 900, DEPTH = 900, BACK = 1210;
const P = (X, Z, h = 0) => { const s = 1 / (1 + Z / DEPTH); return [800 + X * s, HORIZON + (FRONT - HORIZON) * s - h * s]; };
const pts = (a) => a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const quad = (p, X0, X1, Z0, Z1, fill, extra = {}, h = 0) => S('polygon', { points: pts([P(X0, Z0, h), P(X1, Z0, h), P(X1, Z1, h), P(X0, Z1, h)]), fill, ...extra }, p);
const rect = (p, x, y, w, h, fill, rx = 0, extra = {}) => S('rect', { x, y, width: w, height: h, fill, rx, ...extra }, p);
const SHEET_W = 330, SHEET_D = 460, SHEET_Z = 380, GAP = 7;
let TRAY = 330, dyn = {};
// the view behind the desk; remembered in this browser, apart from the application records
const BG_KEY = 'utp-review-bg', BGS = ['campus', 'bali', 'maldives'];
let bg = 'campus'; try { const v = localStorage.getItem(BG_KEY); if (BGS.includes(v)) bg = v; } catch {}
function setBg(v) { if (!BGS.includes(v)) return; if (v !== bg) { bg = v; try { localStorage.setItem(BG_KEY, v); } catch {} buildScene(); } for (const b of document.querySelectorAll('#views [data-bg]')) b.setAttribute('aria-pressed', String(b.dataset.bg === bg)); }

function buildScene() {
  const narrow = mobileMQ.matches;
  TRAY = narrow ? 205 : 330;
  world.textContent = '';
  const deco = S('g', { 'aria-hidden': 'true' }, world);
  const g = () => S('g', {}, deco);
  const defs = S('defs', {}, deco);
  const [, backY] = P(0, BACK);
  // the small things on the desk follow the view: the office's own on campus, local ones by the sea
  const sea = bg === 'maldives', uni = bg === 'campus', T = sea
    ? { sand: '#fdf8ea', wet: '#efe6c8', edge: '#cfc6b0', pole: '#f4f1e8', ring: '#fff', cup: '#2fa7b8', pot: '#fbf8f0' }
    : uni ? { ring: '#013893', cup: '#013893', pot: '#f3f1ea', mug: '#f6f4ec', coffee: '#6b4a2f', band: '#013893' }
    : { sand: '#ecdcb4', wet: '#d9c596', edge: '#8f672f', pole: '#b88a4a', ring: '#8a5a2b', cup: '#c8a25a', pot: '#c9714f', mug: '#b9603f', coffee: '#3d2a1c', band: '#f3e3c2' };

  // Behind the desk, one of three views, chosen with the buttons at the bottom right. The campus (校園) is the office
  // itself: its wall, and the window onto the university. The other two put the desk in the open, on a beach at the
  // water's edge. Bali (Pulau Bali): Gunung Agung across the water, a sea temple with its meru towers, a jukung under
  // sail. The Maldives (馬爾地夫): a flat lagoon, a row of water villas on a jetty, a sandbank, a dhoni and a seaplane.
  // Coconut palms stand to either side of both, and the sea meets the sky on the desk's own vanishing line.
  if (uni) {
    // wall and desk run far past the designed frame, so any window shape shows wall above
    rect(deco, -3000, -4000, 7600, 4000 + backY, '#e9ecf1');
    rect(deco, -3000, backY - 46, 7600, 46, '#dde1e8');
    // window onto the campus: the same greens, cream buildings and red visitor car as the applicant page
    { const w = g(), x = 190, y = 70, W = 320, H = 300;
      S('rect', { x, y, width: W, height: H, rx: 6 }, S('clipPath', { id: 'win' }, defs));
      const v = S('g', { 'clip-path': 'url(#win)' }, w);
      rect(v, x, y, W, H, '#d4e9f3'); S('ellipse', { cx: x + 250, cy: y + 62, rx: 46, ry: 13, fill: '#fff', opacity: .8 }, v); S('ellipse', { cx: x + 70, cy: y + 40, rx: 34, ry: 10, fill: '#fff', opacity: .7 }, v);
      for (const [cx, r, c] of [[20, 46, '#9cc28a'], [96, 38, '#86b377'], [300, 50, '#9cc28a'], [236, 34, '#86b377']]) S('circle', { cx: x + cx, cy: y + 190, r, fill: c }, v);
      rect(v, x + 92, y + 96, 170, 124, '#f0ecdf'); rect(v, x + 84, y + 88, 186, 12, '#c9c2ae', 2);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) rect(v, x + 104 + c * 26, y + 110 + r * 32, 15, 19, 'rgba(39, 51, 63, .55)', 1.5);
      rect(v, x, y + 220, W, 34, '#c3dcae'); rect(v, x, y + 250, W, 50, '#b9bdc0'); S('path', { d: `M${x} ${y + 275}H${x + W}`, stroke: '#fff', 'stroke-width': 2.5, 'stroke-dasharray': '18 14' }, v);
      for (const cx of [44, 284]) { rect(v, x + cx - 3, y + 214, 6, 26, '#7a6248'); S('circle', { cx: x + cx, cy: y + 204, r: 24, fill: '#6fa863' }, v); }
      rect(v, x + 150, y + 254, 66, 15, '#e8553d', 6); S('path', { d: `M${x + 162} ${y + 254}q4 -12 14 -12h14q9 0 14 12z`, fill: '#e8553d' }, v); S('path', { d: `M${x + 167} ${y + 253}q3 -8 9 -8h6v8zM${x + 185} ${y + 245}h5q6 0 9 8h-14z`, fill: '#27333f' }, v);
      for (const cx of [164, 203]) S('circle', { cx: x + cx, cy: y + 270, r: 6, fill: '#1f2327' }, v);
      rect(w, x - 7, y - 7, W + 14, H + 14, 'none', 8, { stroke: '#fff', 'stroke-width': 14 }); S('path', { d: `M${x + W / 2} ${y}V${y + H}M${x} ${y + 150}H${x + W}`, stroke: '#fff', 'stroke-width': 8 }, w);
      rect(w, x - 22, y + H + 7, W + 44, 12, '#f6f4ec', 3); rect(w, x - 7, y - 7, W + 14, H + 14, 'none', 8, { stroke: 'rgba(0,0,0,.08)', 'stroke-width': 1.5 }); }
  } else
  { const b = g(), grad = (id, y1, y2, stops) => { const el = S('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 0, y1, x2: 0, y2 }, defs); for (const [offset, c] of stops) S('stop', { offset, 'stop-color': c }, el); };
    grad('sky', -420, HORIZON, [[0, '#6fb6e6'], [.6, '#a9d8ee'], [1, '#fdebc8']]);
    rect(b, -3000, -4000, 7600, 4000 + HORIZON, 'url(#sky)');
    S('circle', { cx: 170, cy: 52, r: 72, fill: '#fff6d2', opacity: .45 }, b); S('circle', { cx: 170, cy: 52, r: 36, fill: '#fffbe8' }, b);
    const cloud = (cx, cy, k, o = .85) => { for (const [dx, dy, rx, ry] of [[0, 0, 60, 15], [-38, 7, 40, 11], [42, 6, 46, 12], [8, -10, 34, 12]]) S('ellipse', { cx: cx + dx * k, cy: cy + dy * k, rx: rx * k, ry: ry * k, fill: '#fff', opacity: o }, b); };
    for (const [cx, cy, k] of [[640, 44, 1], [1010, 84, .8], [1380, 40, 1.1], [-120, 70, .9], [1780, 90, .9], [300, -160, 1.2], [980, -260, 1], [560, -480, 1.3], [1150, -640, 1.1], [420, -800, 1]]) cloud(cx, cy, k);
    const palm = (x, y, h, lean, k) => { const tx = x + lean, ty = y - h;
      S('path', { d: `M${x} ${y}Q${x + lean * .2} ${y - h * .6} ${tx} ${ty}`, stroke: '#8b6b4b', 'stroke-width': 10 * k, 'stroke-linecap': 'round', fill: 'none' }, b);
      [-172, -140, -108, -72, -40, -8, 24, 156].forEach((a, i) => { const L = 112 * k, r = a * Math.PI / 180, ex = tx + Math.cos(r) * L, ey = ty + Math.sin(r) * L * .5 + L * .36, mx = (tx + ex) / 2, my = (ty + ey) / 2;
        S('path', { d: `M${tx} ${ty}Q${mx} ${my - L * .62} ${ex} ${ey}Q${mx} ${my - L * .22} ${tx} ${ty}z`, fill: i % 2 ? '#57a864' : '#3f8f52' }, b); });
      for (const dx of [-5, 5]) S('circle', { cx: tx + dx * k, cy: ty + 6 * k, r: 5 * k, fill: '#6b4a2c' }, b); };
    if (bg === 'maldives') {
      grad('sea', HORIZON, 330, [[0, '#1f7fc0'], [.22, '#2fb3cf'], [1, '#a8efdf']]);
      rect(b, -3000, HORIZON, 7600, backY - HORIZON, 'url(#sea)');
      for (const [cx, w] of [[-120, 60], [300, 92], [1330, 70], [1720, 52]]) {                       // islands on the horizon
        S('ellipse', { cx, cy: 151, rx: w, ry: 4, fill: '#f3e6c0' }, b); S('ellipse', { cx, cy: 146, rx: w * .8, ry: 7, fill: '#4f9a5c' }, b);
        for (const [d, lean] of [[-.5, -4], [-.1, 3], [.35, 5]]) palm(cx + d * w, 146, 24, lean, .17); }
      for (const [cx, cy, rx, ry] of [[430, 250, 270, 13], [1160, 238, 310, 16]]) S('ellipse', { cx, cy, rx, ry, fill: '#c6f5e6', opacity: .5 }, b);   // shallows over the reef
      S('ellipse', { cx: 1170, cy: 224, rx: 150, ry: 7, fill: '#f6ebc9' }, b); palm(1140, 223, 62, 12, .4); palm(1205, 224, 48, -8, .32);   // sandbank
      // water villas: thatched huts on stilts along a jetty
      for (let x = 262; x <= 598; x += 28) rect(b, x, 240, 2.5, 11, '#8b6b4b'); rect(b, 256, 236, 348, 4, '#b08a5e', 1);
      for (const cx of [298, 376, 454, 532]) {
        for (const dx of [-20, -7, 7, 20]) rect(b, cx + dx - 1.2, 234, 2.4, 16, '#8b6b4b');
        rect(b, cx - 22, 212, 44, 21, '#f4ead2'); rect(b, cx - 5, 219, 10, 14, '#27333f', 1); rect(b, cx - 27, 232, 54, 3.5, '#b08a5e', 1);
        S('path', { d: `M${cx - 31} 213Q${cx - 11} 205 ${cx} 184Q${cx + 11} 205 ${cx + 31} 213z`, fill: '#8a6a45' }, b); }
      // dhoni: the Maldivian boat with its tall curved prow
      { const j = S('g', { transform: 'translate(676 184) scale(.72)' }, b);
        S('path', { d: 'M-44 -3Q-52 -12 -47 -24', stroke: '#fff', 'stroke-width': 4.5, 'stroke-linecap': 'round', fill: 'none' }, j);
        S('path', { d: 'M-46 -4Q0 9 42 -4L36 6H-36z', fill: '#fff' }, j); S('path', { d: 'M-40 2Q0 9 38 2L36 6H-36z', fill: '#2f6fb0' }, j);
        S('path', { d: 'M-16 -2V-15M22 -2V-15', stroke: '#7a6248', 'stroke-width': 2 }, j); rect(j, -20, -18, 46, 3.5, '#e8553d', 1.5); }
      // seaplane, the way guests arrive
      { const j = S('g', { transform: 'translate(545 96)' }, b);
        S('path', { d: 'M-12 4L-14 12M10 4L12 12', stroke: '#8a94a6', 'stroke-width': 1.6 }, j); S('ellipse', { cx: 0, cy: 13, rx: 20, ry: 2.6, fill: '#fff' }, j);
        S('path', { d: 'M-30 0Q-28 -6 -14 -6H14Q28 -5 36 -12L34 2Q10 6 -14 6Q-28 6 -30 0z', fill: '#fff' }, j); S('path', { d: 'M-24 -2h12v3h-13z', fill: '#27333f' }, j);
        rect(j, -14, -10, 30, 3.5, '#e8553d', 1.5); S('path', { d: 'M-30 1h64', stroke: '#e8553d', 'stroke-width': 1.5 }, j); }
    } else {
      S('path', { d: 'M900 150C1040 146 1130 112 1200 96L1240 100C1330 118 1480 142 1700 150z', fill: '#a9bdd6' }, b);                 // the ridge east of the volcano
      S('path', { d: 'M60 150C220 138 300 78 352 30Q380 18 408 30C460 78 560 138 740 150z', fill: '#8fa5c6' }, b);                     // Gunung Agung
      cloud(290, 104, .7, .8); cloud(455, 112, .55, .8);
      for (let i = 0, X = -3000; X <= 4600; X += 84, i++) S('ellipse', { cx: X, cy: 151, rx: 62, ry: 5 + (i % 4) * 2, fill: '#7fab86' }, b);   // the far shore
      grad('sea', HORIZON, 330, [[0, '#2f8fb5'], [.35, '#45aec4'], [1, '#86d6cb']]);
      rect(b, -3000, HORIZON, 7600, backY - HORIZON, 'url(#sea)');
      // the sea temple: a basalt rock with a green cap and three thatched meru of 3, 7 and 5 roofs
      S('ellipse', { cx: 473, cy: 265, rx: 124, ry: 4, fill: '#fff', opacity: .7 }, b);
      S('path', { d: 'M362 266q6 -44 44 -58q34 -14 78 -12q50 2 74 22q22 18 26 48z', fill: '#5d5348' }, b);
      S('path', { d: 'M398 212q40 -18 90 -16q44 2 66 18q-40 -8 -78 -7q-42 1 -78 5z', fill: '#5f9d58' }, b);
      palm(554, 216, 46, 10, .3);
      const meru = (cx, y, n, w) => { rect(b, cx - w * .38, y - 3, w * .76, 3, '#a85a3e'); rect(b, cx - w * .3, y - 12, w * .6, 9, '#c9714f');
        for (let i = 0; i < n; i++) { const wi = w * (1 - i * .62 / n), yy = y - 12 - i * 10;
          rect(b, cx - wi * .16, yy - 10, wi * .32, 3, '#c9714f'); S('path', { d: `M${cx - wi / 2} ${yy}L${cx - wi * .3} ${yy - 7}H${cx + wi * .3}L${cx + wi / 2} ${yy}z`, fill: '#3a302c' }, b); }
        rect(b, cx - 1, y - 16 - n * 10, 2, 8, '#e9b949'); };
      meru(412, 209, 3, 32); meru(454, 204, 7, 46); meru(504, 206, 5, 38);
      // jukung: the outrigger fishing boat, with its two-coloured sail
      { const j = S('g', { transform: 'translate(676 184) scale(.72)' }, b);
        S('path', { d: 'M-34 2v9M34 2v9M-46 11H46', stroke: '#7a6248', 'stroke-width': 2.5, 'stroke-linecap': 'round', fill: 'none' }, j);
        S('path', { d: 'M-48 -5Q0 9 48 -5L40 5H-40z', fill: '#fff' }, j); S('path', { d: 'M-42 1Q0 9 42 1L40 5H-40z', fill: '#2f6fb0' }, j);
        S('path', { d: 'M0 0V-60', stroke: '#7a6248', 'stroke-width': 2.5 }, j); S('path', { d: 'M3 -58L42 -9H3z', fill: '#e8553d' }, j); S('path', { d: 'M-3 -50L-28 -9H-3z', fill: '#f4b63f' }, j); }
    }
    for (const [x, y, w] of [[250, 168, 60], [700, 176, 90], [1090, 164, 70], [1400, 182, 110], [420, 204, 120], [880, 198, 80], [1230, 222, 140], [140, 236, 150], [790, 250, 110], [1480, 258, 120], [1040, 262, 100], [300, 300, 160], [1160, 312, 180], [1620, 330, 160], [40, 352, 200], [1370, 372, 220], [420, 402, 240], [-140, 424, 200], [1090, 432, 260]]) S('path', { d: `M${x} ${y}h${w}`, stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: .45 }, b);
    for (const [x, y, h, lean, k] of [[-190, 480, 290, 30, .85], [95, 480, 285, -34, .8], [165, 480, 360, 40, 1], [1465, 480, 360, -46, 1], [1565, 480, 280, 30, .85], [1810, 480, 320, -30, .9]]) palm(x, y, h, lean, k); }
  // a strip of beach between the water and the desk, then the desk as it always was: it runs far past the designed
  // frame, so any window shape shows desk to the sides
  { const d = g(), shore = backY - 72;
    if (!uni) {
    rect(d, -3000, shore, 7600, 900 - shore + 400, T.sand); rect(d, -3000, shore, 7600, 11, T.wet); rect(d, -3000, shore - 3, 7600, 4, 'rgba(255,255,255,.8)');
    for (const [x, y] of [[95, 480], [165, 480], [1465, 480], [1565, 480], [-190, 480], [1810, 480]]) S('ellipse', { cx: x + 26, cy: y + 2, rx: 46, ry: 7, fill: 'rgba(90, 60, 20, .16)' }, d);
    for (let k = 0; k < 7; k++) S('ellipse', { cx: 250 - k * 13 + (k % 2) * 9, cy: 458 - k * 7, rx: 4.6 - k * .3, ry: 2.4 - k * .15, fill: 'rgba(90, 60, 20, .22)' }, d);     // footprints down to the water
    { const x = 1318, y = 462, [c1, c2] = sea ? ['#8d6d47', '#a5814f'] : ['#f4b63f', '#fff6dc'];                                     // thatch in the Maldives, a gold tedung in Bali
      S('ellipse', { cx: x + 30, cy: y + 10, rx: 78, ry: 8, fill: 'rgba(90, 60, 20, .18)' }, d);
      S('path', { d: `M${x - 62} ${y + 6}l22 -16h60l26 -18`, fill: 'none', stroke: sea ? '#2fa7b8' : '#fbf6ea', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, d);
      S('path', { d: `M${x - 44} ${y + 8}v-12M${x + 14} ${y + 8}v-14`, stroke: '#8b6b4b', 'stroke-width': 3 }, d);
      rect(d, x + 56, y - 118, 4, 126, '#8b6b4b');
      S('path', { d: `M${x - 14} ${y - 104}Q${x + 58} ${y - 168} ${x + 130} ${y - 104}z`, fill: c1 }, d);
      S('path', { d: `M${x + 34} ${y - 104}Q${x + 58} ${y - 150} ${x + 58} ${y - 136}Q${x + 58} ${y - 150} ${x + 82} ${y - 104}z`, fill: c2 }, d);
      if (!sea) for (let k = 0; k < 9; k++) rect(d, x - 12 + k * 16.5, y - 104, 9, 9, k % 2 ? '#e8553d' : '#fff6dc', 1); }
    }
    rect(d, -3000, backY, 7600, 900 - backY + 400, '#e2c9a0'); rect(d, -3000, backY, 7600, 10, 'rgba(90, 60, 20, .16)'); }
  for (let X = -2600; X <= 2600; X += 260) S('path', { d: `M${P(X, 0).join(' ')}L${P(X, BACK).join(' ')}`, stroke: 'rgba(120, 85, 40, .1)', 'stroke-width': 2 }, deco);

  // clock, set to the real time: on the wall on campus; by the sea on a pole at the back of the desk, in carved wood
  // in Bali and as a life ring in the Maldives
  { const c = g(); if (!uni) rect(c, 796, 166, 8, backY - 162, T.pole, 2, { stroke: T.edge, 'stroke-width': 1 }); S('circle', { cx: 800, cy: 118, r: 54, fill: '#fff', stroke: T.ring, 'stroke-width': sea ? 12 : 8 }, c);
    if (sea) { S('circle', { cx: 800, cy: 118, r: 54, fill: 'none', stroke: '#e8553d', 'stroke-width': 12, 'stroke-dasharray': '42.41 42.41', transform: 'rotate(22.5 800 118)' }, c); S('circle', { cx: 800, cy: 118, r: 60.5, fill: 'none', stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1 }, c); }
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; S('path', { d: `M${800 + Math.sin(a) * 40} ${118 - Math.cos(a) * 40}L${800 + Math.sin(a) * 45} ${118 - Math.cos(a) * 45}`, stroke: '#141b2b', 'stroke-width': i % 3 ? 2 : 4, 'stroke-linecap': 'round' }, c); }
    dyn.hour = S('path', { d: 'M800 118V92', stroke: '#141b2b', 'stroke-width': 5, 'stroke-linecap': 'round' }, c);
    dyn.min = S('path', { d: 'M800 118V82', stroke: '#141b2b', 'stroke-width': 3, 'stroke-linecap': 'round' }, c);
    S('circle', { cx: 800, cy: 118, r: 4, fill: '#e8553d' }, c); }

  // OA partition (屏風) boxing the seat in on three sides: head-high blue fabric panels in thick aluminium frames,
  // drawn from photos of the real thing. Campus view only: by the sea the desk stands in the open
  if (uni) { const c = g(), PX = 1100, PH = 440, AL = '#cfd4d7', ALD = '#9aa3a8', [xl, yb] = P(-PX, BACK), [xr] = P(PX, BACK), [, yt] = P(0, BACK, PH), n = 2, pw = (xr - xl) / n;
    rect(c, xl, yb, xr - xl, 14, 'rgba(60,40,10,.16)');
    for (let i = 0; i < n; i++) { const x = xl + i * pw;
      rect(c, x, yt, pw, yb - yt, AL); rect(c, x + 9, yt + 9, pw - 18, yb - yt - 18, '#3d78b8', 2, { stroke: ALD, 'stroke-width': 1.5 });
      rect(c, x + 9, yt + 9, pw - 18, 26, 'rgba(255,255,255,.08)'); }
    for (const sx of [-1, 1]) {
      const X = sx * PX, edge = (Z0, Z1, h0, h1) => pts([P(X, Z0, h0), P(X, Z0, h1), P(X, Z1, h1), P(X, Z1, h0)]);
      S('path', { d: `M${P(X, BACK).join(' ')}L${P(X, -420).join(' ')}`, stroke: 'rgba(60,40,10,.22)', 'stroke-width': 10 }, c);
      S('polygon', { points: edge(BACK, -420, 0, PH), fill: AL }, c);
      S('polygon', { points: edge(BACK - 24, -420, 18, PH - 18), fill: '#346ba8', stroke: ALD, 'stroke-width': 1.5 }, c);
      for (const Z of [520, -40]) S('polygon', { points: edge(Z + 14, Z - 14, 0, PH), fill: AL, stroke: ALD, 'stroke-width': 1 }, c);       // joints between panels
      S('path', { d: `M${P(X, BACK, PH).join(' ')}L${P(X, -420, PH).join(' ')}`, stroke: '#e3e6e8', 'stroke-width': 6 }, c); }
    for (let i = 0; i <= n; i++) rect(c, xl + i * pw - 8, yt - 5, 16, yb - yt + 9, AL, 2, { stroke: ALD, 'stroke-width': 1.2 });                 // posts
    rect(c, xl - 8, yt - 6, xr - xl + 16, 7, '#e3e6e8', 2, { stroke: ALD, 'stroke-width': 1 }); }

  // pen cup and plant at the back of the desk
  { const c = g(), [x, y] = P(-950, 1000);
    for (const [dx, col, h] of [[-9, '#e8553d', 44], [0, '#141b2b', 52], [9, '#4a7fb5', 40]]) rect(c, x + dx - 2.5, y - 44 - h + 20, 5, h, col, 2);
    S('ellipse', { cx: x, cy: y + 3, rx: 24, ry: 5, fill: 'rgba(60,40,10,.18)' }, c); rect(c, x - 20, y - 44, 40, 46, T.cup, 5);
    if (sea) rect(c, x - 20, y - 30, 40, 7, '#fff'); else if (!uni) for (const dy of [-32, -12]) S('path', { d: `M${x - 20} ${y + dy}h40`, stroke: '#9a7636', 'stroke-width': 2.5 }, c); }   // a length of bamboo, or a beach-striped pot
  { const c = g(), [x, y] = P(640, 1000);
    S('ellipse', { cx: x, cy: y + 4, rx: 40, ry: 7, fill: 'rgba(60,40,10,.18)' }, c);
    for (const [dx, dy, r, col] of [[-26, -84, 30, '#6fa863'], [24, -92, 32, '#86b377'], [0, -120, 30, '#6fa863'], [-4, -76, 26, '#9cc28a']]) S('circle', { cx: x + dx, cy: y + dy, r, fill: col }, c);
    S('path', { d: `M${x - 30} ${y - 52}h60l-8 54h-44z`, fill: T.pot, stroke: 'rgba(0,0,0,.12)' }, c);
    if (sea) rect(c, x - 28, y - 40, 56, 8, '#2fa7b8');
    else if (!uni) for (const [dx, dy] of [[-34, -98], [4, -132], [34, -104], [-6, -84], [20, -70]]) {                         // frangipani in flower
      for (let i = 0; i < 5; i++) { const a = i * 1.2566; S('ellipse', { cx: x + dx + Math.sin(a) * 6, cy: y + dy - Math.cos(a) * 6, rx: 4.2, ry: 6.5, fill: '#fffdf4', transform: `rotate(${i * 72} ${x + dx + Math.sin(a) * 6} ${y + dy - Math.cos(a) * 6})` }, c); }
      S('circle', { cx: x + dx, cy: y + dy, r: 3.6, fill: '#f4b63f' }, c); } }

  // one thing left on the desk by the place itself, behind the right-hand tray: a canang sari (the daily offering of
  // flowers in a palm-leaf tray) in Bali, a starfish and a scallop shell in the Maldives
  if (!uni) { const c = g(), [x, y] = P(330, 790);
    if (sea) {
      S('ellipse', { cx: x + 4, cy: y + 4, rx: 44, ry: 6, fill: 'rgba(60,40,10,.14)' }, c);
      S('polygon', { points: pts(Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5, r = i % 2 ? 8 : 22; return [x - 18 + Math.sin(a) * r, y - 8 - Math.cos(a) * r * .62]; })), fill: '#f08a5d', stroke: '#d96f45', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, c);
      S('path', { d: `M${x + 26} ${y}q-22 -6 -18 -22q18 -12 36 0q4 16 -18 22z`, fill: '#fbe9d7', stroke: '#e2bfa0', 'stroke-width': 1.5 }, c);
      for (const dx of [-9, 0, 9]) S('path', { d: `M${x + 26} ${y - 1}L${x + 26 + dx} ${y - 22}`, stroke: '#e2bfa0', 'stroke-width': 1.3 }, c);
    } else {
      S('ellipse', { cx: x + 3, cy: y + 4, rx: 36, ry: 6, fill: 'rgba(60,40,10,.2)' }, c);
      S('polygon', { points: pts([[x - 34, y - 8], [x, y - 22], [x + 34, y - 8], [x, y + 6]]), fill: '#a9c96a', stroke: '#7ea043', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, c);
      for (const [dx, dy, col] of [[-14, -8, '#e8553d'], [0, -14, '#f4b63f'], [14, -8, '#f3a6c4'], [0, -2, '#fffdf4'], [0, -8, '#8f5fb0']]) S('ellipse', { cx: x + dx, cy: y + dy, rx: 7, ry: 4.2, fill: col }, c);
    } }

  // monitor: the plate-recognition allow-list this reviewer is feeding
  { const m = g();
    S('ellipse', { cx: 800, cy: 508, rx: 92, ry: 12, fill: 'rgba(60,40,10,.2)' }, m); rect(m, 782, 452, 36, 52, '#aeb5b9'); S('ellipse', { cx: 800, cy: 504, rx: 80, ry: 10, fill: '#c9cdd1' }, m);
    rect(m, 565, 186, 470, 274, '#2b2f35', 12); rect(m, 577, 198, 446, 246, '#141b2b', 4);
    dyn.screen = S('g', {}, m); }

  // name plate for whichever role is seated
  { const n = g(), [x, y] = P(-330, 820);
    S('ellipse', { cx: x, cy: y + 2, rx: 96, ry: 6, fill: 'rgba(60,40,10,.18)' }, n); rect(n, x - 88, y - 44, 176, 44, '#012a70', 4); rect(n, x - 88, y - 8, 176, 8, '#082f27', 2);
    dyn.plate = S('text', { x, y: y - 17, 'text-anchor': 'middle', 'font-size': 20, fill: '#fff' }, n); }

  // something to drink, so someone is at work here: in the Maldives a green coconut with a straw; elsewhere a mug
  // of coffee with a little steam (the office's white one on campus, earthenware in Bali)
  if (sea) { const c = g(), [x, y] = P(-640, 700);
    S('ellipse', { cx: x + 4, cy: y + 3, rx: 36, ry: 7, fill: 'rgba(60,40,10,.18)' }, c);
    S('path', { d: `M${x + 6} ${y - 50}L${x + 22} ${y - 92}h12`, fill: 'none', stroke: '#e8553d', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, c);
    S('ellipse', { cx: x, cy: y - 28, rx: 32, ry: 30, fill: '#7fb65a' }, c); S('ellipse', { cx: x, cy: y - 52, rx: 17, ry: 5, fill: '#f6f1df', stroke: '#5f9443', 'stroke-width': 2 }, c);
    S('path', { d: `M${x - 24} ${y - 34}q4 22 22 30`, fill: 'none', stroke: 'rgba(255,255,255,.35)', 'stroke-width': 4, 'stroke-linecap': 'round' }, c); }
  else { const c = g(), [x, y] = P(-640, 700);
    S('ellipse', { cx: x + 4, cy: y + 3, rx: 34, ry: 7, fill: 'rgba(60,40,10,.18)' }, c);
    S('path', { d: `M${x + 24} ${y - 44}q24 2 22 20t-24 16`, fill: 'none', stroke: T.mug, 'stroke-width': 8 }, c);
    rect(c, x - 27, y - 56, 54, 58, T.mug, 7); S('ellipse', { cx: x, cy: y - 55, rx: 27, ry: 6, fill: T.coffee }, c); rect(c, x - 27, y - 30, 54, 9, T.band);
    for (const [dx, cls] of [[-8, 'steam'], [9, 'steam b']]) S('path', { class: cls, d: `M${x + dx} ${y - 66}q-7 -10 0 -19t0 -19`, fill: 'none', stroke: 'rgba(255,255,255,.9)', 'stroke-width': 3.5, 'stroke-linecap': 'round' }, c); }

  // keyboard, ink pad and stamp (desktop layout only: on a phone the two trays take the whole desk)
  if (!narrow) {
    const k = g(); quad(k, -116, 116, 148, 332, '#f3f1ea', { stroke: 'rgba(0,0,0,.2)', 'stroke-width': 1.2 });
    for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) { if (r === 0 && c > 1 && c < 8) continue; quad(k, -106 + c * 21.6, -106 + c * 21.6 + 17.6, 162 + r * 42, 162 + r * 42 + 32, '#dcd8cc'); }
    quad(k, -106 + 2 * 21.6, -106 + 7 * 21.6 + 17.6, 162, 194, '#dcd8cc');
    const s = g(); quad(s, 560, 700, 180, 310, '#3a3f46'); quad(s, 572, 688, 192, 298, '#c8402c');
    const [x, y] = P(790, 250); S('ellipse', { cx: x + 3, cy: y + 2, rx: 30, ry: 7, fill: 'rgba(60,40,10,.2)' }, s);
    rect(s, x - 24, y - 22, 48, 22, '#c8402c', 3); rect(s, x - 16, y - 44, 32, 24, '#8a5a34', 3); rect(s, x - 11, y - 92, 22, 52, '#a06a3c', 9); S('circle', { cx: x, cy: y - 94, r: 15, fill: '#a06a3c' }, s);
  }

  // the two trays. Each is one focusable control; its paper is redrawn whenever the counts change.
  const tray = (id, cx) => {
    const t = S('g', { id, class: 'hot', role: 'button', tabindex: 0 }, world);
    quad(t, cx - 205, cx + 205, 108, 655, 'rgba(60,40,10,.2)', { transform: 'translate(5 6)' });
    quad(t, cx - 198, cx + 198, 112, 648, '#1c2740'); quad(t, cx - 182, cx + 182, 130, 632, '#2b3a5c');      // trays stay dark and quiet so the paper is what stands out
    const paper = S('g', { class: 'sheets' }, t);
    const [lx, ly] = P(cx, 82);
    quad(t, cx - (narrow ? 170 : 120), cx + (narrow ? 170 : 120), narrow ? 44 : 58, 104, '#fff', { stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1 });
    const label = S('text', { x: lx, y: ly + (narrow ? 14 : 7), 'text-anchor': 'middle', 'font-size': narrow ? 30 : 20, fill: '#141b2b' }, t);   // phone: the scene is drawn at under half size, so the label is larger
    const a = P(cx - 215, 40), b = P(cx + 215, 40), c = P(cx, 660, 90);
    rect(t, a[0], c[1], b[0] - a[0], a[1] - c[1], 'none', 16, { class: 'ring', stroke: '#013893', 'stroke-width': 4, 'stroke-dasharray': '2 10', 'stroke-linecap': 'round' });
    return { el: t, paper, label, cx };
  };
  dyn.inbox = tray('in-hot', -TRAY); dyn.outbox = tray('out-hot', TRAY);
  for (const [t, fn] of [[dyn.inbox, () => openTop()], [dyn.outbox, () => openOut()]]) {
    t.el.addEventListener('click', fn);
    t.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fn(); } });
  }
  fit(); refresh();
}

// a sheet of paper lying in a tray: slightly askew, k sheets up the stack; `part` is a region of the sheet in -0.5…0.5
function sheetPoly(parent, cx, k, fill, extra = {}, part = [-0.5, 0.5, -0.5, 0.5]) {
  const a = ((k * 37) % 7 - 3) * 0.013, ox = ((k * 53) % 9 - 4) * 2.2, ca = Math.cos(a), sa = Math.sin(a);
  const [u0, u1, v0, v1] = part;
  const corner = (u, v) => { const x = u * SHEET_W, z = v * SHEET_D; return P(cx + ox + x * ca - z * sa, SHEET_Z + x * sa + z * ca, k * GAP); };
  return S('polygon', { points: pts([corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)]), fill, ...extra }, parent);
}
function drawStack(t, n, stamped) {
  t.paper.textContent = '';
  const shown = Math.min(n, 14);
  for (let k = 0; k < shown; k++) {
    sheetPoly(t.paper, t.cx, k, '#fffdf7', { stroke: 'rgba(40,30,10,.28)', 'stroke-width': 1 });
    if (k < shown - 1) continue;
    sheetPoly(t.paper, t.cx, k, '#141b2b', {}, [-0.26, 0.26, 0.37, 0.41]);
    for (const [v, u1] of [[0.27, 0.36], [0.2, 0.36], [0.13, 0.36], [0.02, 0.36], [-0.05, 0.36], [-0.12, 0.2]]) sheetPoly(t.paper, t.cx, k, 'rgba(23,35,31,.2)', {}, [-0.38, u1, v, v + 0.025]);
    for (let i = 0; i < 3; i++) sheetPoly(t.paper, t.cx, k, 'none', { stroke: 'rgba(23,35,31,.4)', 'stroke-width': 1 }, [-0.38 + i * 0.255, -0.38 + (i + 1) * 0.255, -0.4, -0.22]);
    if (stamped) { const [x, y] = P(t.cx, SHEET_Z - 140, k * GAP); S('ellipse', { cx: x, cy: y, rx: 15, ry: 9, fill: 'none', stroke: '#e8553d', 'stroke-width': 3 }, t.paper); }
  }
}
// The monitor shows the plate-recognition system this desk feeds: a small app window with the allow-list, drawn from
// the same records. Plates already filed are let through; plates waiting for 事務組 are listed as pending.
function drawScreen() {
  const s = dyn.screen, role = ROLES[rstate.role]; s.textContent = '';
  const X = 577, Y = 198, W = 446, H = 246, MX = X + 16, MR = X + W - 16, INK = '#141b2b', MUTED = '#5a6478';
  const T = (x, y, str, size, fill, o = {}, parent = s) => { const t = S('text', { x, y, 'font-size': size, fill, 'text-anchor': o.anchor || 'start', style: `font-weight:${o.bold ? 700 : 400}${o.mono ? ';font-family:ui-monospace,Consolas,monospace' : ''}` }, parent); t.textContent = str; return t; };
  const chip = (xr, y, str, bg, fg, parent) => { const w = str.length * 13.5 + 16; rect(parent, xr - w, y - 14.5, w, 20, bg, 10); T(xr - w / 2, y, str, 13, fg, { anchor: 'middle', bold: true }, parent); };
  rect(s, X, Y, W, H, '#f4f6fa', 4);
  rect(s, X, Y, W, 30, '#013893'); rect(s, X, Y + 26, W, 4, '#013893');          // title bar (square bottom corners)
  T(MX, Y + 21, '車牌辨識系統', 15, '#fff', { bold: true }); T(MR, Y + 21, UTP.roc(new Date()), 13, 'rgba(255,255,255,.8)', { anchor: 'end' });
  // the list
  const filed = records().filter((r) => r.stage >= 3).map((r) => ({ r, l: lastBy(r, 'office') })).filter((x) => x.l).sort((a, b) => a.l.at < b.l.at ? 1 : -1).map((x) => x.r);
  const pending = queue('office'), cars = (list) => list.reduce((n, r) => n + r.guests.length, 0);
  T(MX, Y + 58, '臨停白名單', 18, INK, { bold: true });
  chip(MR, Y + 57, `${role.todo} ${queue().length} 件`, '#fff1d6', '#7a4b00', s);
  T(MX, Y + 80, `已放行車號 ${cars(filed)}　待建檔 ${cars(pending)}`, 14, MUTED);
  S('path', { d: `M${MX} ${Y + 92}H${MR}`, stroke: '#d0d6e0', 'stroke-width': 1.5 }, s);
  const row = (r, x, ok) => [x.plate, r.date.slice(5).replace('-', '/'), `${x.from}–${x.to}`, ok];
  const rows = [...filed.flatMap((r) => r.guests.map((x) => row(r, x, true))), ...pending.flatMap((r) => r.guests.map((x) => row(r, x, false)))];
  const MAX = 4, shown = rows.length > MAX ? MAX - 1 : MAX;      // the last line is kept for "N more" when the list is longer
  if (!rows.length) { T(MX, Y + 122, '名單是空的', 15, MUTED); S('rect', { class: 'caret', x: MX + 82, y: Y + 108, width: 9, height: 17, fill: MUTED }, s); }
  rows.slice(0, shown).forEach(([plate, date, time, ok], i) => { const y = Y + 120 + i * 32, grp = S('g', { class: ok ? 'filed' : 'pending' }, s);
    if (i) S('path', { d: `M${MX} ${y - 21}H${MR}`, stroke: '#e7ebf3' }, grp);
    T(MX, y, plate, 18, INK, { bold: true, mono: true }, grp); T(MX + 138, y, date, 14, MUTED, {}, grp); T(MX + 196, y, time, 14, MUTED, {}, grp);
    chip(MR, y, ok ? '已放行' : '待建檔', ok ? '#e1f2e8' : '#fff1d6', ok ? '#14603a' : '#7a4b00', grp); });
  if (rows.length > shown) T(MX, Y + 120 + shown * 32, `還有 ${rows.length - shown} 筆`, 14, MUTED);
}
function drawClock() { const d = new Date(), m = d.getMinutes() * 6, h = (d.getHours() % 12) * 30 + d.getMinutes() / 2; dyn.min.setAttribute('transform', `rotate(${m} 800 118)`); dyn.hour.setAttribute('transform', `rotate(${h} 800 118)`); }

// Frame the desk: fill the height, crop or extend the sides; when the window is too narrow for both trays, zoom
// out to fit them and let the wall take the extra height.
function fit() {
  const W = innerWidth, H = innerHeight, minW = mobileMQ.matches ? 840 : 1240;
  const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) || 0;
  let s = (H - bar) / 900; if (W / s < minW) s = W / minW;      // the designed frame fits below the header, so the clock and window are not cut off by it
  const vw = W / s, vh = H / s;
  svg.setAttribute('viewBox', `${800 - vw / 2} ${900 - vh + (mobileMQ.matches ? 36 : 0)} ${vw} ${vh}`);   // on a phone, leave the tray labels clear of the bottom edge
}

/* ---------- desk state → scene, intro card, status pill ---------- */
const intro = $('#intro'), pill = $('#pill'), review = $('#review'), sheet = $('#sheet'), panel = $('#panel'), outbox = $('#outbox'), outlist = $('#outlist');
let current = null, busy = false;
function refresh() {
  const role = ROLES[rstate.role], q = queue(), done = processed(), other = rstate.role === 'office' ? 'head' : 'office';
  drawStack(dyn.inbox, q.length - (current ? 1 : 0), false); drawStack(dyn.outbox, done.length, true);
  dyn.inbox.label.textContent = `待審 ${q.length} 件`; dyn.outbox.label.textContent = `已處理 ${done.length} 件`;
  dyn.inbox.el.setAttribute('aria-label', q.length ? `待審文件 ${q.length} 件，拿起最上面一件` : '待審文件：目前沒有');
  dyn.inbox.el.classList.toggle('empty', !q.length); dyn.inbox.el.setAttribute('aria-disabled', String(!q.length));
  dyn.outbox.el.setAttribute('aria-label', `已處理文件 ${done.length} 件，查看清單`);
  dyn.plate.textContent = role.name;
  drawScreen(); drawClock();
  document.querySelectorAll('.roles [data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === rstate.role)));
  intro.innerHTML = q.length ? `
      <p class="eyebrow">${esc(role.name)}的辦公桌</p>
      <h1>桌上有 ${q.length} 件申請${role.todo}</h1>
      <p>點左邊那疊文件，最上面一張會拿到面前。看完後蓋章或退回，文件就移到右邊的「已處理」。</p>
      ${spotLine()}
      <button class="btn" id="btn-open" type="button">拿起最上面一件 →</button>` : `
      <p class="eyebrow">${esc(role.name)}的辦公桌</p>
      <h1>待審的都處理完了</h1>
      <p>${done.length ? `右邊的匣子裡有 ${done.length} 件已處理，可以點開查看或撤回。` : '這個身分目前沒有文件要看。'}${queue(other).length ? `另一個身分還有 ${queue(other).length} 件。` : ''}</p>
      ${spotLine()}
      <button class="btn ghost" id="btn-switch" type="button">換成${esc(ROLES[other].name)}</button>`;
  pill.textContent = q.length ? `待審 ${q.length} 件 · 點左邊的文件堆，或按 Enter 拿起最上面一件` : `沒有待審文件 · 已處理 ${done.length} 件`;
}
// the campuses' temporary spaces at a glance; the button opens the sheet where 事務組 changes them
function spotLine() {
  const cap = store.capacity(), over = store.spotDays().filter((d) => UTP.CAMPUSES.some((c) => d.campus[c].left < 0)).length;
  return `<p class="spotline"><span>臨時車位：${UTP.CAMPUSES.map((c) => `${esc(c.replace('校區', ''))} ${cap[c]} 格`).join(' · ')}${over ? `<strong class="over">　${over} 天超額</strong>` : ''}</span><button class="linkbtn" id="btn-spots" type="button">${rstate.role === 'office' ? '管理車位' : '查看車位'}</button></p>`;
}
function setRole(r) { if (current || busy || !ROLES[r] || r === rstate.role) return; rstate.role = r; store.setRole(r); refresh(); }
function lockDesk(on) { for (const el of [$('#stage'), intro, pill, $('#topbar'), $('#views')]) el.inert = on; }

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
    <p class="docno"><span class="plate" id="paper-id">${esc(rec.id)}</span>${rec.demo ? '<span class="tag">示範資料</span>' : '<span class="tag ok">來自申請端</span>'}</p>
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
      <div><strong>申請人</strong>${esc(rec.applicant)}<br><small>${stamp(rec.createdAt)} 送出${again >= 0 ? `<br>${stamp(rec.log[again].at)} 修改後重送` : ''}</small></div>
      <div class="${waiting('head') ? 'now' : ''}"><strong>申請單位主管</strong>${head ? sealHTML(head, isNew(head)) : `<span class="wait">${waiting('head') ? '等待核章' : '—'}</span>`}</div>
      <div class="${waiting('office') ? 'now' : ''}"><strong>事務組 車牌系統建檔</strong>${office ? `${sealHTML(office, isNew(office))}${office.note ? `<br><small>備註：${esc(office.note)}</small>` : ''}` : `<span class="wait">${waiting('office') ? '等待建檔' : '—'}</span>`}</div>
    </div>
    ${rec.returned ? `<p class="note" style="background:#fde7e4;color:#8f1d16">退回原因（${(ROLES[rec.returned.role] || {}).short || ''}）：${esc(rec.returned.reason)}</p>` : ''}
    <ol class="rules"><li>車輛請依規定路線及限速行駛，並停放於停車格內；違規者日後不再受理申請。</li><li>本校僅提供停車空間，不負車輛保管責任。</li></ol>`;
}
function renderPanel(rec) {
  const role = ROLES[rstate.role], cs = checks(rec), bad = cs.filter((c) => !c.ok), n = queue().length;
  const chips = [...bad.map((c) => c.text), '資料不全，請補齊後重新申請'];
  panel.innerHTML = `
    <p class="eyebrow">${esc(role.name)} · 待審 ${n} 件中最上面的一件</p>
    <h2>${role.ask}</h2>
    <ul class="checks" id="checks">${cs.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}">${esc(c.text)}</li>`).join('')}</ul>
    <p class="fine">${bad.length ? `有 ${bad.length} 項需要留意，已在文件上用黃底標出。` : '自動檢查沒有發現問題。'}檢查只是輔助，決定權在審核人。</p>
    <label class="field"><span class="lab">備註 <span class="hint">（退回時必填，會給申請人看）</span></span><textarea id="f-note" aria-describedby="err-note"></textarea><span class="err" id="err-note" role="alert"></span></label>
    <div class="chips" aria-label="常用退回原因">${chips.map((c) => `<button type="button" data-chip="${esc(c)}">＋ ${esc(c.length > 16 ? c.slice(0, 15) + '…' : c)}</button>`).join('')}</div>
    <button class="btn" id="btn-approve" type="button">${role.btn}</button>
    <div class="acts2"><button class="btn ghost danger" id="btn-return" type="button">退回申請人</button><button class="btn ghost" id="btn-later" type="button"${n < 2 ? ' disabled' : ''}>稍後處理</button></div>
    <button class="linkbtn" id="btn-back" type="button">先放回桌上（Esc）</button>`;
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
async function openTop() {
  if (busy || current || !outbox.hidden) return;
  const rec = queue()[0]; if (!rec) return;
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
  if (action === 'return' && !note) { ta.setAttribute('aria-invalid', 'true'); $('#err-note').textContent = '請寫下退回原因，申請人才知道要改什麼'; ta.focus(); return; }
  busy = true;
  panel.querySelectorAll('button, textarea').forEach((el) => { el.disabled = true; });
  if (!decide(current, action, note)) {          // withdrawn or already handled elsewhere while it lay open here
    const id = current.id; await putAway('in'); pill.textContent = `${id} 已不在待審中（申請人撤回，或已在別處處理）`; busy = false; return;
  }
  renderSheet(current, true);
  const mark = sheet.querySelector('.thump');
  if (mark) { const r = mark.getBoundingClientRect(); if (r.bottom > innerHeight || r.top < 60) mark.scrollIntoView({ block: 'center' }); }
  pill.textContent = action === 'approve' ? `${current.id} ${ROLES[rstate.role].did}` : `${current.id} 已退回申請人`;
  await sleep(reduceMotion ? 350 : 950);
  await putAway('out');
  busy = false;
}
panel.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.chip) { const ta = $('#f-note'); ta.value = (ta.value.trim() ? ta.value.trim() + '；' : '') + b.dataset.chip; ta.removeAttribute('aria-invalid'); $('#err-note').textContent = ''; ta.focus(); return; }
  if (b.id === 'btn-approve') act('approve'); else if (b.id === 'btn-return') act('return'); else if (b.id === 'btn-later') close('later'); else if (b.id === 'btn-back') close('back');
});
panel.addEventListener('input', (e) => { if (e.target.id === 'f-note' && e.target.value.trim()) { e.target.removeAttribute('aria-invalid'); $('#err-note').textContent = ''; } });
review.addEventListener('click', (e) => { if (e.target === review) close('back'); });

/* ---------- processed tray ---------- */
function renderOut() {
  const role = ROLES[rstate.role], list = processed();
  outlist.innerHTML = `
    <p class="eyebrow">${esc(role.name)} · 已處理</p>
    <h2 id="out-title" tabindex="-1">右邊匣子裡的 ${list.length} 件</h2>
    ${list.length ? '' : '<p class="note">還沒有處理過的文件。</p>'}
    ${list.map((r) => { const l = lastBy(r, rstate.role), ret = l.action === 'return';
      return `<article class="rec"><h3><span class="plate">${esc(r.id)}</span><span class="tag ${ret ? 'bad' : 'ok'}">${ret ? '已退回申請人' : role.did}</span></h3>
        <p class="meta">${esc(r.unit)}　${esc(UTP.dateRange(r))}　${esc(r.event)}<br>車號：${r.guests.map((g) => `<span class="plate">${esc(g.plate)}</span>`).join('、')}<br>${stamp(l.at)}${l.note ? `　${ret ? '原因' : '備註'}：${esc(l.note)}` : ''}</p>
        ${canUndo(r) ? `<button class="btn ghost small" type="button" data-undo="${esc(r.id)}">撤回，放回待審</button>` : '<p class="meta">下一關已處理，無法撤回。</p>'}</article>`; }).join('')}
    <div class="listfoot"><button class="btn small" id="btn-out-close" type="button">回到桌面</button><button class="linkbtn" id="btn-reset" type="button">重置示範資料</button></div>`;
}
function openOut() { if (busy || current) return; renderOut(); outbox.hidden = false; lockDesk(true); $('#out-title').focus({ preventScroll: true }); }
function closeOut() { if (outbox.hidden) return; outbox.hidden = true; lockDesk(false); refresh(); dyn.outbox.el.focus({ preventScroll: true }); }
outbox.addEventListener('click', (e) => {
  if (e.target === outbox) return closeOut();
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.undo) { undo(b.dataset.undo); renderOut(); refresh(); $('#out-title').focus({ preventScroll: true }); }
  else if (b.id === 'btn-out-close') closeOut();
  else if (b.id === 'btn-reset') { store.resetDemo(); closeOut(); }
});

/* ---------- parking spaces ----------
   How many temporary spaces each campus has, and what is left on the days that have cars booked. The numbers and the
   counting live in assets/core.js; 事務組 changes the totals here, the unit head can only look. */
const spotsBox = $('#spots'), spotsCard = $('#spotscard');
const mmdd = (d) => { const x = UTP.parseYmd(d); return `${d.slice(5).replace('-', '/')}（${'日一二三四五六'[x.getDay()]}）`; };
function renderSpots(msg = '') {
  const can = rstate.role === 'office', cap = store.capacity(), days = store.spotDays(), keep = document.activeElement?.id;
  const cell = (s) => {
    const tone = s.left < 0 ? 'bad' : s.left < s.pending ? 'warn' : '';
    return `<td class="${tone}"><b>${s.left < 0 ? `超額 ${-s.left} 格` : `剩 ${s.left} 格`}</b><small>已核准 ${s.used} 輛${s.pending ? ` · 審核中 ${s.pending} 輛` : ''}</small></td>`;
  };
  spotsCard.innerHTML = `
    <p class="eyebrow">${esc(ROLES[rstate.role].name)} · 臨時車位</p>
    <h2 id="spots-title" tabindex="-1">各校區的臨時車位</h2>
    <p>${can ? '調整每個校區開放給貴賓的車位數。完成車牌建檔的申請，每輛車在活動當天佔一格。' : '車位數由事務組調整；單位主管只能查看。'}</p>
    <div class="lots">${UTP.CAMPUSES.map((c, i) => `
      <div class="lot"><label for="cap-${i}">${esc(c)}</label>
        <span class="stepper"><button type="button" id="cap-${i}-down" data-step="-1" data-campus="${esc(c)}" aria-label="${esc(c)}減少一格"${can && cap[c] > 0 ? '' : ' disabled'}>−</button><input id="cap-${i}" type="number" inputmode="numeric" min="0" max="999" step="1" value="${cap[c]}" data-campus="${esc(c)}"${can ? '' : ' disabled'}><button type="button" id="cap-${i}-up" data-step="1" data-campus="${esc(c)}" aria-label="${esc(c)}增加一格"${can && cap[c] < 999 ? '' : ' disabled'}>＋</button></span><span class="unit">格</span></div>`).join('')}</div>
    <p class="err" id="spots-err" role="alert">${esc(msg)}</p>
    <h3>接下來有車的日子</h3>
    ${days.length ? `<table class="spots"><thead><tr><th scope="col">日期</th>${UTP.CAMPUSES.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>
      ${days.map((d) => `<tr><th scope="row">${mmdd(d.date)}</th>${UTP.CAMPUSES.map((c) => cell(d.campus[c])).join('')}</tr>`).join('')}</tbody></table>
    <p class="fine">沒列出的日子還沒有申請，車位全空。審核中的車還沒佔位，黃底表示全部核准後會不夠。</p>` : '<p class="note">今天以後還沒有任何申請，車位全空。</p>'}
    <div class="listfoot"><button class="btn small" id="btn-spots-close" type="button">回到桌面</button></div>`;
  if (keep && /^cap-/.test(keep)) { const el = document.getElementById(keep); (el && !el.disabled ? el : $('#spots-title')).focus({ preventScroll: true }); }   // redrawn under the reviewer's hands: keep their place
}
function openSpots() { if (busy || current || !outbox.hidden) return; renderSpots(); spotsBox.hidden = false; lockDesk(true); $('#spots-title').focus({ preventScroll: true }); }
function closeSpots() { if (spotsBox.hidden) return; spotsBox.hidden = true; lockDesk(false); refresh(); ($('#btn-spots') || dyn.inbox.el).focus({ preventScroll: true }); }
function setSpots(campus, n) {                   // the store tells every listener, which redraws this sheet
  if (rstate.role !== 'office') return;
  if (store.setCapacity(campus, n) === null) renderSpots('請輸入 0 到 999 的整數');
}
spotsBox.addEventListener('click', (e) => {
  if (e.target === spotsBox) return closeSpots();
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.step) setSpots(b.dataset.campus, store.capacity()[b.dataset.campus] + Number(b.dataset.step));
  else if (b.id === 'btn-spots-close') closeSpots();
});
spotsBox.addEventListener('change', (e) => { if (e.target.dataset.campus) setSpots(e.target.dataset.campus, e.target.value); });

/* ---------- wiring ---------- */
intro.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'btn-spots') openSpots(); else if (b.id === 'btn-open') openTop(); else if (b.id === 'btn-switch') { setRole(rstate.role === 'office' ? 'head' : 'office'); ($('#btn-open') || $('#btn-switch'))?.focus(); } });
$('#topbar').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) setRole(b.dataset.role); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (current) close('back'); else if (!spotsBox.hidden) closeSpots(); else closeOut(); }
  else if (e.key === 'Enter' && !current && outbox.hidden && spotsBox.hidden && (document.activeElement === document.body || !document.activeElement)) openTop();
});
$('#views').addEventListener('click', (e) => { const b = e.target.closest('[data-bg]'); if (b) setBg(b.dataset.bg); });
addEventListener('resize', fit);
mobileMQ.addEventListener('change', buildScene);
store.onChange(() => { if (!spotsBox.hidden) { renderSpots(); refresh(); } else if (!current && !busy && outbox.hidden) refresh(); });      // a new application sent from another tab lands on the desk
setInterval(drawClock, 20000);
buildScene(); setBg(bg);

window.__rev = { get role() { return rstate.role; }, get bg() { return bg; }, get current() { return current?.id ?? null; }, get busy() { return busy; }, queue: (r) => queue(r).map((x) => x.id), processed: (r) => processed(r).map((x) => x.id), record: (id) => records().find((r) => r.id === id), checks: (id) => checks(records().find((r) => r.id === id)), leadDays, setRole, capacity: () => store.capacity(), spots: (c, d) => store.spots(c, d) };
UTP.ui.header('review.html');
