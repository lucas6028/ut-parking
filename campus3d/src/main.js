import * as THREE from 'three';
import { createEngine } from './engine.js';
import { CAMPUS_INFO } from './campus-info.js';
import { setTerrain, H } from './terrain.js';
import { buildWorld } from './world.js';

const canvas = document.getElementById('scene');
const $ = (s) => document.querySelector(s);
const quality = /[?&]q=low/.test(location.search) || matchMedia('(max-width: 700px)').matches ? 'low' : 'high';
const engine = createEngine(canvas, { quality });
const { scene, camera, controls } = engine;

let world = null;      // THREE.Group for the active campus
let data = null;
let currentCampus = null;
let built = { detailed: 0, textured: 0, landmarks: 0 };
let pickables = [];

function latLonToLocal(lat, lon) {
  const o = data.origin, p = (o.lat * Math.PI) / 180;
  const mlat = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
  const mlon = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  return [(lon - o.lon) * mlon, (lat - o.lat) * mlat];
}

async function loadCampus(name) {
  if (currentCampus === name) return;
  currentCampus = name;
  setStatus('載入資料…');
  data = await fetch(`./data/${name}.json`).then((r) => r.json());
  setTerrain(data.terrain);
  engine.groundAt = H;
  if (world) { scene.remove(world); disposeGroup(world); }
  const res = await buildWorld(name, data, { quality, onStatus: setStatus, frame });
  world = res.world;
  pickables = res.pickables;
  built = res.built;
  scene.add(world);
  buildUI();
  setStatus('');
}

function centre(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
function frame() { return new Promise((r) => requestAnimationFrame(() => r())); }
function disposeGroup(g) {
  g.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
}

/* ------------------------------------------------------------------ */
/* views                                                               */
/* ------------------------------------------------------------------ */
function views() {
  const info = CAMPUS_INFO[currentCampus];
  const list = [];
  const cr = data.campusRings[0];
  const c = centre(cr);
  list.push({ id: 'aerial', label: '鳥瞰', pos: [c[0] - 120, 260, -(c[1] - 300)], target: [c[0], 0, -c[1]] });
  list.push({ id: 'top', label: '正上方（北朝上）', pos: [c[0], 520, -c[1] + 0.01], target: [c[0], 0, -c[1]] });
  for (const s of info.street) {
    let [x, n] = latLonToLocal(s.lat, s.lon);
    const h = (s.heading * Math.PI) / 180;
    x -= Math.sin(h) * (s.back ?? 3); n -= Math.cos(h) * (s.back ?? 3); // stand a few steps back, like a street-view car
    x -= Math.cos(h) * (s.side ?? 0); n += Math.sin(h) * (s.side ?? 0);   // and sideways (positive = to the left of the heading)
    const g = H(x, n);
    list.push({ id: s.id, label: s.label, pos: [x, g + 1.7, -n], target: [x + Math.sin(h) * 40, g + 1.7 + Math.tan((s.pitch || 8) * Math.PI / 180) * 40, -(n + Math.cos(h) * 40)], street: true });
  }
  for (const b of data.buildings.filter((b) => b.zone === 'campus' && b.name && b.h > 6)) {
    // look at the building from outside its longest wall, 45 degrees up
    let best = null;
    for (let i = 0; i < b.outer.length; i++) {
      const p = b.outer[i], q = b.outer[(i + 1) % b.outer.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (!best || L > best.L) best = { L, p, q };
    }
    const mx = (best.p[0] + best.q[0]) / 2, mn = (best.p[1] + best.q[1]) / 2;
    const nx = (best.q[1] - best.p[1]) / best.L, nn = -(best.q[0] - best.p[0]) / best.L;
    const d = Math.max(45, b.h * 2.2, best.L * 0.9);
    const g = b.ground || 0;
    list.push({ id: `b-${b.id}`, label: b.name, pos: [mx + nx * d - nn * d * 0.35, g + b.h * 1.1 + 12, -(mn + nn * d + nx * d * 0.35)], target: [mx, g + b.h * 0.45, -mn], building: true });
  }
  return list;
}

function applyView(v, instant = true) {
  camera.position.set(...v.pos);
  controls.target.set(...v.target);
  controls.update();
  void instant;
}

/* ------------------------------------------------------------------ */
/* UI                                                                   */
/* ------------------------------------------------------------------ */
function setStatus(t) {
  const el = $('#status');
  el.textContent = t;
  el.hidden = !t;
}

function buildUI() {
  const info = CAMPUS_INFO[currentCampus];
  $('#campusName').textContent = info.title;
  $('#campusAddr').textContent = info.address;
  document.querySelectorAll('[data-campus]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.campus === currentCampus)));
  const vs = views();
  const box = $('#views');
  box.innerHTML = '';
  for (const v of vs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'view' + (v.building ? ' bld' : v.street ? ' st' : '');
    b.textContent = v.label;
    b.addEventListener('click', () => { applyView(v); history.replaceState(null, '', `#${currentCampus}-${v.id}`); });
    box.append(b);
  }
  const want = location.hash.slice(1).split('-').slice(1).join('-');
  applyView(vs.find((v) => v.id === want) || vs[0]);
  const src = data.buildings.reduce((m, b) => { const k = String(b.hSrc).startsWith('lidar') ? 'lidar' : String(b.hSrc).startsWith('osm') ? 'osm' : 'est'; m[k] = (m[k] || 0) + 1; return m; }, {});
  const geo = built.textured ? `${built.detailed + built.landmarks} 棟逐窗建模、${built.textured} 棟簡化立面` : `${data.buildings.length} 棟全部逐窗建模`;
  $('#stats').textContent = `${geo}・高度：空載光達實測 ${src.lidar || 0} 棟、OSM 樓層（光達校正層高）${src.osm || 0} 棟、推估 ${src.est || 0} 棟`;
}

// building picking
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downAt = null;
canvas.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickables, false)[0];
  showBuilding(hit ? hit.object.userData.building : null);
});

function showBuilding(b) {
  const el = $('#info');
  if (!b) { el.hidden = true; return; }
  el.hidden = false;
  const floors = b.levels ? `${b.levels} 層` : '—';
  el.innerHTML = `<h2>${b.name || '（未命名建築）'}</h2>
    <dl><dt>高度</dt><dd>${b.h.toFixed(1)} m</dd><dt>樓層</dt><dd>${floors}</dd>
    <dt>高度來源</dt><dd>${sourceLabel(b.hSrc)}</dd><dt>輪廓</dt><dd>OpenStreetMap ${b.id}</dd></dl>`;
}

function sourceLabel(s) {
  if (!s) return '—';
  if (s.startsWith('lidar')) return '內政部空載光達 DSM−DEM 實測';
  if (s.startsWith('osm:levels x lidar')) return 'OSM 樓層數 × 光達校正層高';
  if (s.startsWith('osm:height')) return 'OSM 標註高度';
  if (s.startsWith('osm:building:levels')) return 'OSM 樓層數 × 層高';
  if (s.startsWith('ut:intl')) return '學校樓層簡介 × 層高';
  if (s.startsWith('estimate:type-default')) return '依建物類型推估';
  return '街景目測推估';
}

document.querySelectorAll('[data-campus]').forEach((b) => b.addEventListener('click', () => {
  history.replaceState(null, '', `#${b.dataset.campus}-aerial`);
  loadCampus(b.dataset.campus);
}));
$('#creditsBtn').addEventListener('click', () => { const c = $('#credits'); c.hidden = !c.hidden; });
$('#railToggle').addEventListener('click', (e) => {
  const open = $('.rail').classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
});
$('#views').addEventListener('click', (e) => { if (e.target.closest('.view') && matchMedia('(max-width: 700px)').matches) { $('.rail').classList.remove('open'); $('#railToggle').setAttribute('aria-expanded', 'false'); } });

/* ------------------------------------------------------------------ */
const startCampus = location.hash.startsWith('#tianmu') ? 'tianmu' : 'boai';
await engine.skyReady;
await loadCampus(startCampus);
window.__campus = { engine, views, applyView, get data() { return data; } };
let frames = 0, last = performance.now(), sampled = 0;
const dts = [];
const LEVELS = ['high', 'medium', 'low'];
function showQuality() {
  document.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.q === engine.quality)));
}
document.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { engine.setQuality(b.dataset.q); sampled = -1; showQuality(); }));
engine.setQuality(quality);
showQuality();
engine.renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = now - last;
  last = now;
  engine.render();
  if (++frames === 3) document.body.dataset.ready = '1';
  // adaptive quality: after warm-up, if the median frame time stays above 40 ms (< 25 fps) step down once more.
  // Gaps over 250 ms are tab throttling or hitches, not rendering cost, so they are ignored.
  if (frames > 60 && sampled >= 0 && document.visibilityState === 'visible' && dt < 250) {
    dts.push(dt);
    if (dts.length === 120) {
      const med = dts.slice().sort((a, b) => a - b)[60];
      dts.length = 0;
      const i = LEVELS.indexOf(engine.quality);
      if (med > 40 && i < LEVELS.length - 1) { engine.setQuality(LEVELS[i + 1]); showQuality(); }
      else sampled = -1;
    }
  }
});
