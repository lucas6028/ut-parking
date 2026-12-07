import * as THREE from 'three';
import { buildGround } from './ground.js';
import { buildDetailed, buildContext, materialFor, pickProxy, contextStyle } from './buildings.js';
import { buildVegetation } from './vegetation.js';
import { buildProps } from './props.js';
import { buildStreetDetail } from './streetdetail.js';
import { MeshBuilder } from './meshbuilder.js';
import { CAMPUS_INFO } from './campus-info.js';
import { LANDMARKS, buildLandmark } from './landmarks.js';
import { minUnder } from './terrain.js';

/**
 * Builds the whole campus scene graph (buildings, landmarks, ground, vegetation, props, street detail).
 * Shared by the viewer (main.js, no options) and the visitor arrival preview (src/visitor/preview.js).
 *
 * options (all optional and off by default, so the viewer output is unchanged):
 *   roadWidths           { [osmRoadId]: metres }  override road widths before ground and props are built
 *   stallsFollowAisles   lay parking stalls beside the mapped parking aisles (src/parking.js) instead of OBB rows
 *   keepFree             { circles:[{c,r}], paths:[{pts,halfWidth}] } no generated cars, lamps, signals, shelters or trees
 *   skipGateNear         [[x,n],...] generic campus gates within 15 m of a point are not drawn (nor their name wall)
 */
export async function buildWorld(name, data, { quality, onStatus = () => {}, frame = () => Promise.resolve(), options = {} } = {}) {
  const pickables = [];
  const world = new THREE.Group();
  world.name = name;
  if (options.roadWidths) for (const rd of data.roads) if (options.roadWidths[rd.id]) rd.width = options.roadWidths[rd.id];

  const T = [['start', performance.now()]];
  const mark = (n) => T.push([n, performance.now()]);
  onStatus('建立建築…');
  await frame();
  for (const b of data.buildings) if (LANDMARKS[b.name]) { b.h = LANDMARKS[b.name].h; b.hSrc = LANDMARKS[b.name].src; b.landmark = true; }
  // every building gets window-by-window geometry (on phones the outer ring falls back to textured walls)
  for (const b of data.buildings) b.ground = minUnder(b.outer);
  const campusB = data.buildings.filter((b) => !b.landmark && (b.zone === 'campus' || (b.h > 4 && (b.zone === 'near' || quality === 'high'))));
  for (const b of campusB) if (b.zone !== 'campus') b.style = contextStyle(b);
  const ctx = data.buildings.filter((b) => !b.landmark && !campusB.includes(b));
  const built = { detailed: campusB.length, textured: ctx.length, landmarks: data.buildings.length - campusB.length - ctx.length };
  for (const b of data.buildings.filter((x) => x.landmark)) {
    const g = buildLandmark(b);
    g.traverse((o) => { if (o.isMesh) { o.userData.building = b; pickables.push(o); } });
    world.add(g);
  }
  const roofs = [];
  const dmb = new MeshBuilder();
  for (const b of campusB) {
    const pitchesOnRoof = data.areas.filter((a) => a.kind === 'pitch' && a.outer[0] && inside(centre(a.outer[0]), b.outer));
    dmb.yOff = b.ground;
    const roofY = buildDetailed(b, pitchesOnRoof, dmb) + b.ground;
    const proxy = pickProxy(b, b.h);
    proxy.position.y = b.ground;
    pickables.push(proxy);
    world.add(proxy);
    roofs.push({ ring: b.outer, roofY, zone: b.zone === 'campus' ? 'campus' : 'near' });
  }
  world.add(dmb.build(materialFor, { name: 'detailed-buildings' }));
  const cmb = new MeshBuilder();
  buildContext(ctx, cmb);
  const ctxGroup = cmb.build(materialFor, { name: 'context' });
  ctxGroup.traverse((o) => { if (o.isMesh) o.userData.context = true; });
  world.add(ctxGroup);

  mark('buildings');
  onStatus('鋪設道路與操場…');
  await frame();
  world.add(buildGround(data, roofs));
  mark('ground');

  onStatus('種樹…');
  await frame();
  const spots = CAMPUS_INFO[name].street.map((sp) => latLonToLocal(data, sp.lat, sp.lon));
  world.add(buildVegetation(data, { quality, clearPoints: spots, keepFree: options.keepFree }));
  mark('trees');
  world.add(buildProps(data, {
    mainSpot: spots[0], keepFree: options.keepFree, stallsFollowAisles: options.stallsFollowAisles, skipGateNear: options.skipGateNear,
  }));
  world.add(buildStreetDetail(data));
  mark('props');
  console.info('[campus3d] build ms', T.slice(1).map(([n, t], i) => `${n}:${Math.round(t - T[i][1])}`).join(' '));
  return { world, pickables, built };
}

export function latLonToLocal(data, lat, lon) {
  const o = data.origin, p = (o.lat * Math.PI) / 180;
  const mlat = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
  const mlon = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  return [(lon - o.lon) * mlon, (lat - o.lat) * mlat];
}

function centre(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
function inside([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
