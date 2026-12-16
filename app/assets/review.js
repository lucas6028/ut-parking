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

function buildScene() {
  const narrow = mobileMQ.matches;
  TRAY = narrow ? 205 : 330;
  world.textContent = '';
  const deco = S('g', { 'aria-hidden': 'true' }, world);
  const g = () => S('g', {}, deco);
  const defs = S('defs', {}, deco);
  const [, backY] = P(0, BACK);

  // Behind the desk is the office itself: its wall, and the window onto the university.
  {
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
  }
  // the desk runs far past the designed frame, so any window shape shows desk to the sides
  { const d = g();
    rect(d, -3000, backY, 7600, 900 - backY + 400, '#e2c9a0'); rect(d, -3000, backY, 7600, 10, 'rgba(90, 60, 20, .16)'); }
  for (let X = -2600; X <= 2600; X += 260) S('path', { d: `M${P(X, 0).join(' ')}L${P(X, BACK).join(' ')}`, stroke: 'rgba(120, 85, 40, .1)', 'stroke-width': 2 }, deco);

  // wall clock, set to the real time
  { const c = g(); S('circle', { cx: 800, cy: 118, r: 54, fill: '#fff', stroke: '#013893', 'stroke-width': 8 }, c);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; S('path', { d: `M${800 + Math.sin(a) * 40} ${118 - Math.cos(a) * 40}L${800 + Math.sin(a) * 45} ${118 - Math.cos(a) * 45}`, stroke: '#141b2b', 'stroke-width': i % 3 ? 2 : 4, 'stroke-linecap': 'round' }, c); }
    dyn.hour = S('path', { d: 'M800 118V92', stroke: '#141b2b', 'stroke-width': 5, 'stroke-linecap': 'round' }, c);
    dyn.min = S('path', { d: 'M800 118V82', stroke: '#141b2b', 'stroke-width': 3, 'stroke-linecap': 'round' }, c);
    S('circle', { cx: 800, cy: 118, r: 4, fill: '#e8553d' }, c); }

  // OA partition (屏風) boxing the seat in on three sides: head-high blue fabric panels in thick aluminium frames,
  // drawn from photos of the real thing
  { const c = g(), PX = 1100, PH = 440, AL = '#cfd4d7', ALD = '#9aa3a8', [xl, yb] = P(-PX, BACK), [xr] = P(PX, BACK), [, yt] = P(0, BACK, PH), n = 2, pw = (xr - xl) / n;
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
    S('ellipse', { cx: x, cy: y + 3, rx: 24, ry: 5, fill: 'rgba(60,40,10,.18)' }, c); rect(c, x - 20, y - 44, 40, 46, '#013893', 5); }
  { const c = g(), [x, y] = P(640, 1000);
    S('ellipse', { cx: x, cy: y + 4, rx: 40, ry: 7, fill: 'rgba(60,40,10,.18)' }, c);
    for (const [dx, dy, r, col] of [[-26, -84, 30, '#6fa863'], [24, -92, 32, '#86b377'], [0, -120, 30, '#6fa863'], [-4, -76, 26, '#9cc28a']]) S('circle', { cx: x + dx, cy: y + dy, r, fill: col }, c);
    S('path', { d: `M${x - 30} ${y - 52}h60l-8 54h-44z`, fill: '#f3f1ea', stroke: 'rgba(0,0,0,.12)' }, c); }

  // monitor: the plate-recognition allow-list this reviewer is feeding
  { const m = g();
    S('ellipse', { cx: 800, cy: 508, rx: 92, ry: 12, fill: 'rgba(60,40,10,.2)' }, m); rect(m, 782, 452, 36, 52, '#aeb5b9'); S('ellipse', { cx: 800, cy: 504, rx: 80, ry: 10, fill: '#c9cdd1' }, m);
    rect(m, 565, 186, 470, 274, '#2b2f35', 12); rect(m, 577, 198, 446, 246, '#141b2b', 4);
    dyn.screen = S('g', {}, m); }

  // name plate for whichever role is seated
  { const n = g(), [x, y] = P(-330, 820);
    S('ellipse', { cx: x, cy: y + 2, rx: 96, ry: 6, fill: 'rgba(60,40,10,.18)' }, n); rect(n, x - 88, y - 44, 176, 44, '#012a70', 4); rect(n, x - 88, y - 8, 176, 8, '#082f27', 2);
    dyn.plate = S('text', { x, y: y - 17, 'text-anchor': 'middle', 'font-size': 20, fill: '#fff' }, n); }

  // a mug of coffee with a little steam, so someone is at work here
  { const c = g(), [x, y] = P(-640, 700);
    S('ellipse', { cx: x + 4, cy: y + 3, rx: 34, ry: 7, fill: 'rgba(60,40,10,.18)' }, c);
    S('path', { d: `M${x + 24} ${y - 44}q24 2 22 20t-24 16`, fill: 'none', stroke: '#f6f4ec', 'stroke-width': 8 }, c);
    rect(c, x - 27, y - 56, 54, 58, '#f6f4ec', 7); S('ellipse', { cx: x, cy: y - 55, rx: 27, ry: 6, fill: '#6b4a2f' }, c); rect(c, x - 27, y - 30, 54, 9, '#013893');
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
const intro = $('#intro'), pill = $('#pill'), review = $('#review'), sheet = $('#sheet'), panel = $('#panel'), outbox = $('#outbox'), outlist = $('#outlist'), finder = $('#finder'), findlist = $('#findlist');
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
      <button class="btn" id="btn-open" type="button">拿起最上面一件 →</button>` : `
      <p class="eyebrow">${esc(role.name)}的辦公桌</p>
      <h1>待審的都處理完了</h1>
      <p>${done.length ? `右邊的匣子裡有 ${done.length} 件已處理，可以點開查看或撤回。` : '這個身分目前沒有文件要看。'}${queue(other).length ? `另一個身分還有 ${queue(other).length} 件。` : ''}</p>
      <button class="btn ghost" id="btn-switch" type="button">換成${esc(ROLES[other].name)}</button>`;
  pill.textContent = q.length ? `待審 ${q.length} 件 · 點左邊的文件堆，或按 Enter 拿起最上面一件` : `沒有待審文件 · 已處理 ${done.length} 件`;
}
function setRole(r) { if (current || busy || !ROLES[r] || r === rstate.role) return; rstate.role = r; store.setRole(r); refresh(); }
function lockDesk(on) { for (const el of [$('#stage'), intro, pill, $('#topbar'), $('#btn-find')]) el.inert = on; }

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
// who did what and when; opened from the start when the application has been returned before
const recordOf = (rec, open = false) => `<details class="history"${open ? ' open' : ''}><summary>審核紀錄</summary>${UTP.ui.log(rec)}</details>`;
function renderPanel(rec) {
  const role = ROLES[rstate.role], cs = checks(rec), bad = cs.filter((c) => !c.ok), n = queue().length;
  const chips = [...bad.map((c) => c.text), '資料不全，請補齊後重新申請'];
  panel.innerHTML = `
    <p class="eyebrow">${esc(role.name)} · ${queue()[0]?.id === rec.id ? `待審 ${n} 件中最上面的一件` : `從查詢結果拿起，待審共 ${n} 件`}</p>
    <h2>${role.ask}</h2>
    <ul class="checks" id="checks">${cs.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}">${esc(c.text)}</li>`).join('')}</ul>
    <p class="fine">${bad.length ? `有 ${bad.length} 項需要留意，已在文件上用黃底標出。` : '自動檢查沒有發現問題。'}檢查只是輔助，決定權在審核人。</p>
    ${recordOf(rec, rec.log.some((l) => l.action === 'return'))}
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
        ${recordOf(r)}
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

/* ---------- search: every application, whatever desk it is on ---------- */
const FILTERS = [['', '全部'], ['head', '待主管核章'], ['office', '待事務組建檔'], ['returned', '已退回'], ['done', '已核准'], ['withdrawn', '已撤回']];
const want = { q: '', date: '', status: '' };
function renderFind() {
  const found = store.search({ q: want.q, date: want.date }), list = want.status ? found.filter((r) => UTP.statusOf(r).key === want.status) : found;      // the counts on the buttons follow the words and the date
  for (const b of finder.querySelectorAll('[data-status]')) {
    const k = b.dataset.status; b.setAttribute('aria-pressed', String(k === want.status));
    b.querySelector('i').textContent = k ? found.filter((r) => UTP.statusOf(r).key === k).length : found.length;
  }
  $('#find-count').textContent = list.length ? `找到 ${list.length} 件` : '沒有符合條件的申請';
  $('#btn-find-clear').disabled = !want.q && !want.date && !want.status;
  findlist.innerHTML = list.map((r) => {
    const mine = queue().some((x) => x.id === r.id);
    return `<article class="rec"><h3><span class="plate">${esc(r.id)}</span>${UTP.ui.tag(r)}${r.demo ? '<span class="tag muted">示範資料</span>' : ''}</h3>
      <p class="meta">${esc(r.unit)}　${esc(r.applicant)}　${esc(r.campus)}<br>${esc(UTP.dateRange(r))}　${esc(r.event)}<br>車號：${r.guests.map((g) => `<span class="plate">${esc(g.plate)}</span>`).join('、')}</p>
      ${r.returned ? `<p class="note bad">退回原因（${(ROLES[r.returned.role] || {}).short || ''}）：${esc(r.returned.reason)}</p>` : ''}
      ${recordOf(r)}
      ${mine ? `<button class="btn small" type="button" data-take="${esc(r.id)}">拿起來審核</button>` : ''}</article>`; }).join('');
}
function openFind() {
  if (busy || current || !outbox.hidden || !finder.hidden) return;
  $('#find-status').innerHTML = FILTERS.map(([k, name]) => `<button type="button" data-status="${k}" aria-pressed="false">${name} <i></i></button>`).join('');
  $('#find-q').value = want.q; $('#find-date').value = want.date;
  renderFind(); finder.hidden = false; finder.scrollTop = 0; lockDesk(true); $('#find-q').focus({ preventScroll: true });
}
function closeFind() { if (finder.hidden) return; finder.hidden = true; lockDesk(false); refresh(); $('#btn-find').focus({ preventScroll: true }); }
$('#btn-find').addEventListener('click', openFind);
finder.addEventListener('input', (e) => { if (e.target.id === 'find-q') want.q = e.target.value; else if (e.target.id === 'find-date') want.date = e.target.value; else return; renderFind(); });
finder.addEventListener('click', (e) => {
  if (e.target === finder) return closeFind();
  const b = e.target.closest('button'); if (!b) return;
  if ('status' in b.dataset) { want.status = b.dataset.status; renderFind(); }
  else if (b.id === 'btn-find-clear') { want.q = want.date = want.status = ''; $('#find-q').value = $('#find-date').value = ''; renderFind(); $('#find-q').focus(); }
  else if (b.id === 'btn-find-close') closeFind();
  else if (b.dataset.take) { const id = b.dataset.take; closeFind(); openSheet(queue().find((r) => r.id === id)); }
});

/* ---------- wiring ---------- */
intro.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'btn-open') openTop(); else if (b.id === 'btn-switch') { setRole(rstate.role === 'office' ? 'head' : 'office'); ($('#btn-open') || $('#btn-switch'))?.focus(); } });
$('#topbar').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) setRole(b.dataset.role); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (current) close('back'); else if (!finder.hidden) closeFind(); else closeOut(); }
  else if (e.key === 'Enter' && !current && outbox.hidden && finder.hidden && (document.activeElement === document.body || !document.activeElement)) openTop();
});
addEventListener('resize', fit);
mobileMQ.addEventListener('change', buildScene);
store.onChange(() => { if (!finder.hidden) renderFind(); else if (!current && !busy && outbox.hidden) refresh(); });      // a new application sent from another tab lands on the desk
setInterval(drawClock, 20000);
buildScene();

window.__rev = { get role() { return rstate.role; }, get current() { return current?.id ?? null; }, get busy() { return busy; }, queue: (r) => queue(r).map((x) => x.id), processed: (r) => processed(r).map((x) => x.id), record: (id) => records().find((r) => r.id === id), checks: (id) => checks(records().find((r) => r.id === id)), leadDays, setRole };
UTP.ui.header('review.html');
