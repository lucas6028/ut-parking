/**
 * 到校路線預覽 (arrival route preview) for the 天母 visitor parking application.
 * A self-driving car follows the fixed route from 忠誠路二段 into the car park, the barrier gate reads the plate,
 * and the car parks. This is an application page, not a game: no HUD, no score, no sound, no driving controls.
 *
 * Heavy: the page loads this module with dynamic import('./preview.js').
 */
import * as THREE from 'three';
import { createEngine } from '../engine.js';
import { setTerrain, H } from '../terrain.js';
import { buildWorld } from '../world.js';
import { carModel } from '../props.js';
import { pointInRing } from '../meshbuilder.js';
import { getMaterial } from '../materials.js';
import { buildGate } from './gate.js';
import { buildRoute, poseAt, sAtTime, timeAt, GATE } from './route.js';

const CAR_HALF = 2.32;      // tail at x=-2.32
const WHEEL_BASE = 1.45;    // wheels at x=+-1.45
const ROAD_LIFT = 0.09;     // road surfaces sit 0.08-0.09 m above H
const RIBBON_LIFT = 0.22;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const frameWait = () => new Promise((r) => requestAnimationFrame(() => r()));

function plateTexture(text, tex) {
  const c = tex ? tex.image : document.createElement('canvas');
  c.width = 512; c.height = 216;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f5f1'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#1b1d1f'; g.lineWidth = 9;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = '#0d0e0f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const label = text || '未填';
  const font = '700 150px "Arial Narrow","Roboto Condensed","Noto Sans TC","Microsoft JhengHei",Impact,sans-serif';
  g.font = font;
  const w = g.measureText(label).width, maxW = c.width - 64;
  g.save();
  g.translate(c.width / 2, c.height / 2 + 6);
  g.scale(Math.min(0.78, maxW / w), 1.0); // condensed look; shrink further when long
  g.fillText(label, 0, 0);
  g.restore();
  if (tex) { tex.needsUpdate = true; return tex; }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Flat ribbon along 2D points [x,n] draped just above the ground. */
function ribbonGeometry(pts, width, lift, closed = false) {
  const pos = [], idx = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - (closed ? 0 : 1))], b = pts[Math.min(n - 1, i + 1)];
    const prev = closed ? pts[(i - 1 + n) % n] : a, next = closed ? pts[(i + 1) % n] : b;
    const dx = next[0] - prev[0], dn = next[1] - prev[1], L = Math.hypot(dx, dn) || 1;
    const lx = -dn / L, ln = dx / L;
    for (const s of [1, -1]) {
      const x = pts[i][0] + lx * s * width / 2, m = pts[i][1] + ln * s * width / 2;
      pos.push(x, H(x, m) + lift, -m);
    }
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export async function createArrivalPreview(container, {
  plate = '', registered = false, quality = 'high',
  onProgress = () => {}, onStep = () => {}, onGate = () => {}, onEnd = () => {},
} = {}) {
  const route = buildRoute();
  const S = route.samples;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
  canvas.setAttribute('aria-label', '到校路線 3D 預覽');
  container.appendChild(canvas);
  const engine = createEngine(canvas, { quality });
  const { scene, camera, controls, renderer } = engine;
  controls.minDistance = 1;
  const onWinResize = engine.resize;
  const ro = new ResizeObserver(() => engine.resize());
  ro.observe(container);
  let disposed = false;

  onProgress('載入校園資料…');
  const data = await fetch('./data/tianmu.json').then((r) => r.json());
  setTerrain(data.terrain);
  engine.groundAt = H;
  await engine.skyReady;

  const dec = [];
  for (let i = 0; i < S.length; i += 4) if (S[i].s >= route.arcs.driveway[0] - 2) dec.push([S[i].x, S[i].n]);
  const options = {
    roadWidths: { [GATE.roadId]: GATE.roadWidth },
    stallsFollowAisles: true,
    keepFree: { circles: [{ c: route.target.c, r: 3.6 }], paths: [{ pts: dec, halfWidth: 2.0 }] },
    skipGateNear: [[-17.7, 163]],
  };
  const { world } = await buildWorld('tianmu', data, { quality, onStatus: onProgress, frame: frameWait, options });
  scene.add(world);
  if (disposed) return null;

  onProgress('佈置柵欄與車輛…');
  const gate = buildGate(GATE, { buildings: data.buildings.map((b) => b.outer) });
  scene.add(gate.group);

  // the visitor's car with front and rear plates
  const paint = (c, rough = 0.4, metal = 0.3) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
  const carMats = {
    body: paint('#9c2a2f', 0.32, 0.55), glass: getMaterial('glass_dark'), tyre: paint('#1d1d1d', 0.9, 0), light: paint('#f4f1e6', 0.2, 0.1),
    tail: paint('#9b1c1c', 0.3, 0.1), trim: paint('#2a2c2e', 0.6, 0.2), default: paint('#888'),
  };
  const carBody = carModel().build((k) => carMats[k] || carMats.default, { name: 'visitor-car-body' });
  const car = new THREE.Group();
  car.name = 'visitor-car';
  car.rotation.order = 'YZX'; // yaw first, then pitch about the car's own lateral axis
  car.add(carBody);
  const plateTex = plateTexture(plate);
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.45 });
  const plateGeo = new THREE.PlaneGeometry(0.4, 0.17);
  const front = new THREE.Mesh(plateGeo, plateMat);
  front.position.set(2.425, 0.41, 0); front.rotation.y = Math.PI / 2;
  const rear = new THREE.Mesh(plateGeo, plateMat);
  rear.position.set(-2.425, 0.45, 0); rear.rotation.y = -Math.PI / 2;
  car.add(front, rear);
  car.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(car);

  // route ribbon and target stall outline
  const routePts = [];
  for (let i = 0; i < S.length; i += 2) routePts.push([S[i].x, S[i].n]);
  routePts.push([S[S.length - 1].x, S[S.length - 1].n]);
  const blueMat = new THREE.MeshBasicMaterial({ color: '#2f7df6', transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const ribbon = new THREE.Mesh(ribbonGeometry(routePts, 1.8, RIBBON_LIFT), blueMat);
  ribbon.renderOrder = 2;
  const outlineMat = new THREE.MeshBasicMaterial({ color: '#1f6bff', toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const edge = [];
  const cs = route.target.corners;
  for (let k = 0; k < 4; k++) {
    const a = cs[k], b = cs[(k + 1) % 4];
    for (let f = 0; f < 6; f++) edge.push([a[0] + (b[0] - a[0]) * f / 6, a[1] + (b[1] - a[1]) * f / 6]);
  }
  const outline = new THREE.Mesh(ribbonGeometry(edge, 0.14, RIBBON_LIFT + 0.02, true), outlineMat);
  outline.renderOrder = 3;
  // a wider copy of the ribbon, shown only in the overview where 1.8 m would be a sub-pixel line
  const ribbonWide = new THREE.Mesh(ribbonGeometry(routePts, 7, RIBBON_LIFT + 0.05), blueMat);
  ribbonWide.renderOrder = 2; ribbonWide.visible = false;
  scene.add(ribbon, ribbonWide, outline);

  /* ---------------------------- state ---------------------------- */
  const steps = route.steps;
  let plateText = plate, regFlag = !!registered, forced = false;
  let speed = 1, playing = false, view = 'follow';
  let t = 0, s = 0, pose = poseAt(route, 0);
  let phase = 'drive';        // drive | reading | opening | blocked | done
  let gateDone = false, phaseT = 0;
  let armOpen = 0, armTarget = 0, lowerTimer = -1;
  let stepIdx = -1;
  let ended = false;

  const effReg = () => regFlag || forced;
  const plateLabel = () => plateText || '未填';
  function showDisplay(kind) {
    if (kind === 'reading') gate.setDisplay([plateLabel(), '車牌辨識中'], 'reading');
    else if (kind === 'ok') gate.setDisplay([plateLabel(), '已登記 請通行'], 'ok');
    else if (kind === 'warn') gate.setDisplay([plateLabel(), '查無登記資料'], 'warn');
    else gate.setDisplay(['歡迎光臨'], 'idle');
  }
  function stepAt(sv) { let k = 0; for (let i = 0; i < steps.length; i++) if (sv >= steps[i].s0 - 1e-6) k = i; return k; }

  function placeCar() {
    pose = poseAt(route, s);
    const c = Math.cos(pose.yaw), sn = Math.sin(pose.yaw);
    const hf = H(pose.x + c * WHEEL_BASE, pose.n + sn * WHEEL_BASE), hr = H(pose.x - c * WHEEL_BASE, pose.n - sn * WHEEL_BASE);
    car.position.set(pose.x, (hf + hr) / 2 + ROAD_LIFT, -pose.n);
    car.rotation.set(0, pose.yaw, Math.atan2(hf - hr, 2 * WHEEL_BASE));
  }

  function applyArm(dt) {
    const rate = armTarget > armOpen ? 1 / 1.2 : 1 / 0.9;
    if (armOpen < armTarget) armOpen = Math.min(armTarget, armOpen + dt * rate);
    else if (armOpen > armTarget) armOpen = Math.max(armTarget, armOpen - dt * rate);
    gate.setArm('entry', armOpen);
  }

  function beginOpening() {
    phase = 'opening'; phaseT = 0;
    armTarget = 1; lowerTimer = -1;
    showDisplay('ok');
    onGate({ phase: 'result', plate: plateText, registered: true, open: true });
  }

  function resetGateState(kind) {
    forced = false;
    if (kind === 'before') { phase = 'drive'; gateDone = false; armOpen = 0; armTarget = 0; lowerTimer = -1; showDisplay('idle'); }
    else { // 'through': the car has been let in (arm up until the rear clears it)
      phase = 'drive'; gateDone = true; armOpen = 1; armTarget = 1; lowerTimer = -1; showDisplay('ok');
    }
    gate.setArm('entry', armOpen);
  }

  function fireStep() {
    const k = stepAt(s);
    if (k !== stepIdx) { stepIdx = k; onStep(k); }
  }

  /* ---------------------------- camera ---------------------------- */
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3();
  const dPos = new THREE.Vector3(), dTgt = new THREE.Vector3();
  const gPos = new THREE.Vector3(), pPos = new THREE.Vector3();
  let followUntil = 0;
  let tween = null;
  const buildings = data.buildings.map((b) => b.outer);
  const inBuilding = (x, n) => buildings.some((r) => pointInRing([x, n], r));
  const tc = route.target.c;

  function desiredFollow() {
    const c = Math.cos(pose.yaw), sn = Math.sin(pose.yaw);
    const gy = H(pose.x, pose.n);
    let d = 10, up = 4.2;
    let cx, cn;
    for (let k = 0; k < 8; k++) {
      cx = pose.x - c * d; cn = pose.n - sn * d;
      if (!inBuilding(cx, cn) && !inBuilding(cx - c * 1.0, cn - sn * 1.0)) break;
      d = Math.max(3, d - 1.5); up += 1.2;
    }
    const y = Math.max(gy + up, H(cx, cn) + 2.2);
    dPos.set(cx, y, -cn);
    dTgt.set(pose.x + c * 6, gy + 1.0, -(pose.n + sn * 6));
    // fixed camera in the entry lane south of the arm, looking at the car's front plate
    const wG = smooth(route.sGate - 8, route.sGate - 4, s) * (1 - smooth(route.sGate + 0.8, route.sGate + 3.4, s));
    if (wG > 0) {
      // 5 m back so the plate, the arm and the cabinet display all fit in a portrait-ish stage
      const gx = GATE.entryLaneX - 1.25, gn = GATE.entryArmN - 5.0;
      gPos.set(gx, H(gx, gn) + 1.85, -gn);
      const plateP = new THREE.Vector3(pose.x + c * 2.4, car.position.y + 0.45, -(pose.n + sn * 2.4));
      dPos.lerp(gPos, wG);
      dTgt.lerp(plateP, wG);
    }
    // fixed camera north-east of and above the stall once the stall arc starts
    const wP = smooth(route.arcs.stall[0] - 4, route.arcs.stall[0] + 4, s);
    if (wP > 0) {
      pPos.set(tc[0] + 7, H(tc[0], tc[1]) + 7.5, -(tc[1] + 9));
      dPos.lerp(pPos, wP);
      dTgt.lerp(new THREE.Vector3(tc[0], H(tc[0], tc[1]) + 0.5, -tc[1]).lerp(new THREE.Vector3(pose.x, car.position.y + 0.6, -pose.n), 0.35), wP);
    }
  }

  function updateFollowCamera(dt, snap) {
    desiredFollow();
    if (snap) { camPos.copy(dPos); camTgt.copy(dTgt); }
    else {
      camPos.lerp(dPos, 1 - Math.exp(-dt * 3.5));
      camTgt.lerp(dTgt, 1 - Math.exp(-dt * 6));
      if (inBuilding(camPos.x, -camPos.z)) camPos.copy(dPos); // never sit inside a building
    }
    // and never inside the car (the fixed gate camera hands over to the follow camera right beside it)
    const local = car.worldToLocal(camPos.clone());
    if (Math.abs(local.x) < 3.2 && Math.abs(local.z) < 1.6 && local.y < 2.3) camPos.y = car.position.y + 2.4 + Math.max(0, 1 - Math.abs(local.x) / 3.2);
    camera.position.copy(camPos);
    controls.target.copy(camTgt);
  }

  // overview: a high oblique view that fits the whole route
  const overview = (() => {
    let mx = 0, mn = 0;
    for (const p of routePts) { mx += p[0]; mn += p[1]; }
    mx /= routePts.length; mn /= routePts.length;
    let r = 0;
    for (const p of routePts) r = Math.max(r, Math.hypot(p[0] - mx, p[1] - mn));
    const target = new THREE.Vector3(mx, H(mx, mn), -mn);
    const dir = new THREE.Vector3(0.22, 1.0, 0.5).normalize();
    return { target, dir, r, pos: new THREE.Vector3() };
  })();
  function fitOverview() {
    const vf = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hf = Math.atan(Math.tan(vf) * camera.aspect);
    const dist = (overview.r * 1.5) / Math.sin(Math.min(vf, hf));
    overview.pos.copy(overview.target).addScaledVector(overview.dir, dist);
  }

  function startTween(toPos, toTgt, dur) {
    tween = { t0: performance.now(), dur, fp: camera.position.clone(), ft: controls.target.clone(), tp: toPos.clone(), tt: toTgt.clone() };
  }
  function runTween(now) {
    const k = smooth(0, 1, (now - tween.t0) / tween.dur);
    camera.position.lerpVectors(tween.fp, tween.tp, k);
    controls.target.lerpVectors(tween.ft, tween.tt, k);
    if (k >= 1) tween = null;
  }

  function syncControls() {
    controls.enabled = view === 'overview' ? !tween : !playing;
    ribbonWide.visible = view === 'overview';
    ribbon.visible = view !== 'overview';
  }

  /* ---------------------------- simulation ---------------------------- */
  function advance(dtRaw) {
    const dt = dtRaw * speed;
    applyArm(dt);
    if (lowerTimer >= 0) { lowerTimer += dt; if (lowerTimer > 2) { armTarget = 0; lowerTimer = -1; showDisplay('idle'); } }
    if (!playing) return;
    if (phase === 'drive') {
      t = Math.min(route.duration, t + dt);
      s = sAtTime(route, t);
      if (!gateDone && t >= route.tGate) { t = route.tGate; s = route.sGate; phase = 'reading'; phaseT = 0; showDisplay('reading'); onGate({ phase: 'reading', plate: plateText, registered: effReg(), open: false }); }
    } else if (phase === 'reading') {
      phaseT += dt;
      if (phaseT >= 1.2) {
        gateDone = true;
        if (effReg()) beginOpening();
        else { phase = 'blocked'; showDisplay('warn'); onGate({ phase: 'result', plate: plateText, registered: false, open: false }); playing = false; syncControls(); }
      }
    } else if (phase === 'opening') {
      phaseT += dt;
      if (armOpen >= 0.6) phase = 'drive';
    }
    placeCar();
    if (phase === 'drive' && gateDone && armTarget === 1 && lowerTimer < 0) {
      // rear bumper point = centre - heading * CAR_HALF
      const rn = pose.n - Math.sin(pose.yaw) * CAR_HALF;
      if (rn < GATE.entryArmN - 0.3 && armOpen >= 0.99) lowerTimer = 0;
    }
    fireStep();
    if (phase === 'drive' && t >= route.duration - 1e-6 && !ended) { ended = true; phase = 'done'; playing = false; syncControls(); onEnd(); }
  }

  /* ---------------------------- loop ---------------------------- */
  let last = performance.now();
  let frames = 0;
  function tick() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    advance(dt);
    if (tween) runTween(now);
    else if (view === 'follow' && (playing || now < followUntil)) updateFollowCamera(dt, false);
    syncControls();
    engine.render();
    frames++;
  }

  /* ---------------------------- init ---------------------------- */
  resetGateState('before');
  placeCar();
  fireStep();
  updateFollowCamera(0, true);
  fitOverview();
  engine.setQuality(quality);
  engine.resize();
  renderer.setAnimationLoop(tick);
  await frameWait();
  await frameWait();

  const api = {
    play() {
      if (disposed) return;
      if (phase === 'done') { api.seekStep(0); }
      if (phase === 'blocked') { // retry the check
        if (!effReg()) return;
        beginOpening();
      }
      playing = true;
      if (view === 'follow') { camPos.copy(camera.position); camTgt.copy(controls.target); }
      syncControls();
    },
    pause() { playing = false; syncControls(); },
    get playing() { return playing; },
    seekStep(i) {
      i = Math.max(0, Math.min(steps.length - 1, i | 0));
      const was = playing;
      s = steps[i].s0; t = timeAt(route, s); ended = false;
      resetGateState(i >= 4 ? 'through' : 'before');
      placeCar();
      stepIdx = -1; fireStep();
      if (view === 'follow') { tween = null; updateFollowCamera(0, true); followUntil = performance.now() + 400; }
      playing = was && phase !== 'blocked';
      syncControls();
    },
    setSpeed(m) { speed = m === 2 ? 2 : 1; },
    setView(mode) {
      if (mode === view) return;
      view = mode === 'overview' ? 'overview' : 'follow';
      if (view === 'overview') { fitOverview(); startTween(overview.pos, overview.target, 1100); }
      else { tween = null; camPos.copy(camera.position); camTgt.copy(controls.target); followUntil = performance.now() + 2500; }
      syncControls();
    },
    setPlate(p) { plateText = p || ''; plateTexture(plateText, plateTex); if (phase === 'reading') showDisplay('reading'); else if (phase === 'blocked') showDisplay('warn'); else if (gateDone && armTarget === 1) showDisplay('ok'); },
    setRegistered(flag) { regFlag = !!flag; },
    continueAsRegistered() {
      forced = true;
      if (phase === 'blocked') { beginOpening(); playing = true; if (view === 'follow') { camPos.copy(camera.position); camTgt.copy(controls.target); } syncControls(); }
    },
    resize() { engine.resize(); fitOverview(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      window.removeEventListener('resize', onWinResize);
      controls.dispose();
      const mats = new Set();
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        for (const m of [].concat(o.material || [])) mats.add(m);
      });
      for (const m of mats) { for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
      scene.environment?.dispose?.();
      renderer.dispose();
      canvas.remove();
    },
  };
  // expose for the dev page and tests (not part of the contract)
  // sim(dt) advances the simulation and camera without rendering (headless tests on slow GPUs)
  api._debug = { sim(dt) { advance(dt); if (view === 'follow' && playing) updateFollowCamera(dt, false); }, render: () => engine.render(), get s() { return s; }, get phase() { return phase; }, get armOpen() { return armOpen; }, camera, car, engine, gate, route, data };
  return api;
}
