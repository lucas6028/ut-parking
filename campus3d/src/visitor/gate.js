/**
 * Barrier gate at the 天母 car-park entrance (layout from GATE in route.js; positions and look estimated by eye
 * from Street View 2025-03, no imagery used): yellow island with two yellow barrier cabinets and red/white arms,
 * a short yellow post with a dark camera housing, stop line and lane arrows, a convex traffic mirror and an
 * optional small blue guard booth.
 *
 * The LED display on the entry cabinet is ILLUSTRATIVE: it is not confirmed in Street View. It shows the plate and
 * the check result so the preview can explain what the gate does.
 */
import * as THREE from 'three';
import { MeshBuilder, pointInRing } from '../meshbuilder.js';
import { getMaterial } from '../materials.js';
import { H } from '../terrain.js';

const KERB = 0.2;              // island kerb height above the road surface
const BASE = 0.08;             // road surface offset used by ground.js
const CAB = { w: 0.35, d: 0.3, h: 1.05 };
const TONES = { idle: '#7fd6ff', reading: '#ffc23d', ok: '#52e07a', warn: '#ff5a4d' };

function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? '#d62828' : '#f6f6f2'; g.fillRect((i * c.width) / 12, 0, c.width / 12 + 1, c.height); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Arrow outline (shaft + head) centred on c pointing along unit dir, in map coordinates, counter-clockwise. */
function arrowRing(c, dir, len = 2.2, w = 0.5, head = 1.0, hw = 0.55) {
  const n = [-dir[1], dir[0]];
  const P = (a, b) => [c[0] + dir[0] * a + n[0] * b, c[1] + dir[1] * a + n[1] * b];
  const t = len / 2;
  const ring = [P(-t, -w / 2), P(t - head, -w / 2), P(t - head, -hw), P(t, 0), P(t - head, hw), P(t - head, w / 2), P(-t, w / 2)];
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s < 0 ? ring.reverse() : ring;
}

export function buildGate(GATE, { buildings = [] } = {}) {
  const group = new THREE.Group();
  group.name = 'visitor-gate';
  const mb = new MeshBuilder({ drape: true });
  const yellow = 'paint|#e2b81c', white = 'paint|#f4f4ef', dark = 'paint|#25292c';
  const top = BASE + KERB;
  const ix = GATE.islandX, [n0, n1] = GATE.islandN, iw = GATE.islandW;
  const gy = (x, n) => H(x, n);

  // island with a painted yellow kerb
  mb.box(yellow, ix, BASE, -(n0 + n1) / 2, iw, KERB, n1 - n0);

  // cabinets: entry on the island's west half, exit on its east half
  const entryCx = ix - 0.17, exitCx = ix + 0.17;
  mb.box(yellow, entryCx, top, -GATE.entryArmN, CAB.w, CAB.h, CAB.d);
  mb.box(yellow, exitCx, top, -GATE.exitArmN, CAB.w, CAB.h, CAB.d);
  mb.box(dark, entryCx, top + 0.62, -GATE.entryArmN - CAB.d / 2 - 0.004, 0.22, 0.12, 0.01);
  mb.box(dark, exitCx, top + 0.62, -GATE.exitArmN + CAB.d / 2 + 0.004, 0.22, 0.12, 0.01);

  // camera post (yellow) with a small dark camera housing, facing incoming cars (north = -z)
  const postN = GATE.entryArmN + 1.5;
  mb.box(yellow, ix - 0.17, top, -postN, 0.1, 1.25, 0.1);
  mb.box(dark, ix - 0.17, top + 1.25, -postN, 0.28, 0.14, 0.18);
  mb.box('glass_dark', ix - 0.17, top + 1.27, -postN - 0.1, 0.1, 0.09, 0.02);

  // illustrative LED display on top of the entry cabinet: north face toward drivers, repeated on the south face
  const cnv = document.createElement('canvas');
  cnv.width = 512; cnv.height = 300;
  const tex = new THREE.CanvasTexture(cnv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const dispMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const dispW = 0.74, dispH = 0.44;
  mb.box(dark, entryCx, top + CAB.h, -GATE.entryArmN, 0.12, 0.12, 0.1);
  mb.box(dark, entryCx, top + CAB.h + 0.12, -GATE.entryArmN, dispW + 0.06, dispH + 0.06, 0.07);
  for (const side of [1, -1]) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(dispW, dispH), dispMat);
    pl.position.set(entryCx, gy(entryCx, GATE.entryArmN) + top + CAB.h + 0.12 + (dispH + 0.06) / 2, -GATE.entryArmN - side * 0.037);
    if (side > 0) pl.rotation.y = Math.PI; // plane normal +z faces south by default
    group.add(pl);
  }
  function setDisplay(lines, tone = 'idle') {
    const g = cnv.getContext('2d');
    g.fillStyle = '#05080a'; g.fillRect(0, 0, cnv.width, cnv.height);
    const col = TONES[tone] || TONES.idle;
    g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
    const arr = (lines || []).slice(0, 3);
    const rowH = cnv.height / Math.max(arr.length, 1);
    arr.forEach((line, i) => {
      let size = Math.min(rowH * 0.62, 110);
      const font = () => `700 ${size}px "Noto Sans TC","Microsoft JhengHei",monospace`;
      g.font = font();
      while (g.measureText(line).width > cnv.width * 0.92 && size > 18) { size -= 4; g.font = font(); }
      g.fillText(line, cnv.width / 2, rowH * (i + 0.5));
    });
    g.strokeStyle = col; g.globalAlpha = 0.5; g.lineWidth = 4; g.strokeRect(6, 6, cnv.width - 12, cnv.height - 12); g.globalAlpha = 1;
    tex.needsUpdate = true;
  }
  setDisplay(['歡迎光臨'], 'idle');

  // barrier arms: pivot groups rotated about the world z axis (the north-south axis)
  const armMat = new THREE.MeshStandardMaterial({ map: stripeTexture(), roughness: 0.55 });
  const hubMat = getMaterial('frame|#4d5357');
  const arms = {};
  const mkArm = (which, px, n, dirX) => {
    const pivot = new THREE.Group();
    pivot.position.set(px, gy(px, n) + top + CAB.h - 0.2, -n);
    const L = GATE.armLen;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(L, 0.07, 0.09), armMat);
    bar.position.x = dirX * L / 2;
    bar.castShadow = true;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 12).rotateX(Math.PI / 2), hubMat);
    pivot.add(bar, hub);
    group.add(pivot);
    arms[which] = { pivot, dirX };
  };
  mkArm('entry', entryCx - CAB.w / 2, GATE.entryArmN, -1);
  mkArm('exit', exitCx + CAB.w / 2, GATE.exitArmN, 1);
  function setArm(which, open01) {
    const a = arms[which];
    if (!a) return;
    const o = Math.max(0, Math.min(1, open01));
    a.pivot.rotation.z = -a.dirX * o * (85 * Math.PI) / 180; // the entry arm extends to -x, so lifting it rotates by -theta
  }
  setArm('entry', 0); setArm('exit', 0);

  // road markings: stop line across the entry lane, lane arrows (entry points into the site = south, exit points out = north)
  const markY = BASE + 0.07, laneHalf = 1.5;
  const stopN = GATE.stopN - 2.3 + 0.55; // just before the car's front bumper (~159.2)
  mb.polygon(white, [[GATE.entryLaneX - laneHalf, stopN - 0.15], [GATE.entryLaneX + laneHalf - 0.35, stopN - 0.15], [GATE.entryLaneX + laneHalf - 0.35, stopN + 0.15], [GATE.entryLaneX - laneHalf, stopN + 0.15]], [], markY);
  mb.polygon(white, arrowRing([GATE.entryLaneX, GATE.crossingN + 3.2], [0, -1]), [], markY);
  mb.polygon(white, arrowRing([GATE.exitLaneX, GATE.islandN[0] - 3.2], [0, 1]), [], markY);

  // convex traffic mirror on a pole beside the exit lane
  const mx = GATE.exitLaneX + 1.75, mn = GATE.islandN[1] + 0.6;
  mb.addGeometry('frame|#8d969b', new THREE.CylinderGeometry(0.04, 0.045, 2.3, 8), new THREE.Matrix4().makeTranslation(mx, 1.15, -mn));
  const mirror = new THREE.Group();
  mirror.position.set(mx - 0.05, gy(mx, mn) + 2.2, -mn);
  mirror.rotation.y = -Math.PI / 2 - 0.5; // face west / north-west toward the cars leaving the lot
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.05, 20).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#e8761b', roughness: 0.5 }));
  const glassM = new THREE.Mesh(new THREE.SphereGeometry(0.31, 20, 10, 0, Math.PI * 2, 0, Math.PI / 5), new THREE.MeshStandardMaterial({ color: '#cfd8dc', metalness: 0.95, roughness: 0.08 }));
  glassM.rotation.x = Math.PI / 2;
  glassM.position.z = 0.03 - 0.31; // cap apex 3 cm in front of the rim
  mirror.add(rim, glassM);
  group.add(mirror);

  // small blue guard booth west of the entry lane, only if it clears the gym and every building outline
  const bx = (-23.0 + -21.15) / 2, bn = GATE.crossingN - 1.9, bw = 1.3, bd = 1.3; // beside the footway, as in Street View
  const bcorners = [[bx - bw / 2, bn - bd / 2], [bx + bw / 2, bn - bd / 2], [bx + bw / 2, bn + bd / 2], [bx - bw / 2, bn + bd / 2], [bx, bn]];
  if (bx - bw / 2 > GATE.gymEastX + 0.05 && !buildings.some((r) => bcorners.some((p) => pointInRing(p, r)))) {
    mb.box('paint|#2c63b0', bx, 0, -bn, bw, 2.3, bd);
    mb.box('paint|#e9eaec', bx, 2.3, -bn, bw + 0.2, 0.1, bd + 0.2);
    mb.box('glass_dark', bx + bw / 2 + 0.005, 1.0, -bn, 0.02, 0.85, bd * 0.7);
  }

  group.add(mb.build((k) => getMaterial(k), { name: 'gate-static' }));
  group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });

  const cameraTarget = new THREE.Vector3(GATE.entryLaneX, gy(GATE.entryLaneX, GATE.stopN) + 0.62, -(GATE.stopN - 2.4));
  return { group, setArm, setDisplay, cameraTarget };
}
