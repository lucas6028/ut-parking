import * as THREE from 'three';

/**
 * Material library. Builder keys look like "plaster|#f1f2f0" (spec name + optional tint).
 * Tiled PBR textures (Poly Haven CC0) are sized in real metres via `ws` (world size of one tile).
 */
const loader = new THREE.TextureLoader();
const texCache = new Map();
let anisotropy = 8;
export function setAnisotropy(a) { anisotropy = a; }

function tex(file, repeat, srgb) {
  const k = `${file}|${repeat}`;
  if (texCache.has(k)) return texCache.get(k);
  const t = loader.load(`./tex/${file}`, undefined, undefined, () => console.warn('texture failed', file));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(k, t);
  return t;
}

const SPECS = {
  asphalt:   { t: 'asphalt', ws: 5, rough: 1, nScale: 0.8 },
  pavers:    { t: 'pavers', ws: 1.6, nScale: 0.8 },          // granite square sidewalk tiles
  plaza:     { t: 'plaza', ws: 2.4, nScale: 0.7 },           // large grey campus paving
  grass:     { t: 'grass', ws: 2.5, nScale: 1, procedural: 'grass' }, // CC0 normal/roughness + a greener painted albedo
  track:     { t: 'track', ws: 2.5, nScale: 0.6 },
  brick:     { t: 'brick', ws: 1.3, nScale: 1.0 },
  facade_tile: { t: 'facade_tile', ws: 1.1, nScale: 0.7 },   // long white wall tiles (Taiwanese 二丁掛 look)
  concrete_tile: { t: 'concrete_tile', ws: 3.0, nScale: 0.7 },
  plaster:   { t: 'plaster', ws: 3, nScale: 0.6 },
  mosaic:    { t: 'mosaic', ws: 1.0, nScale: 0.6 },
  roof:      { t: 'roof_concrete', ws: 4, nScale: 0.7 },
  roof_tile: { t: 'roof_tile', ws: 1.6, nScale: 0.8 },       // red-brown roof insulation tiles
  clay_roof: { t: 'clay_roof', ws: 1.5, nScale: 1.4 },
  wood:      { t: 'wood', ws: 1.1, nScale: 0.6 },
  bark:      { t: 'bark', ws: 1.3, nScale: 1.5 },
  palm_bark: { t: 'palm_bark', ws: 1.0, nScale: 1.5 },
  litter:    { t: 'leaf_litter', ws: 2.5, nScale: 1 },
  metal:     { t: 'metal', ws: 1.2, nScale: 1.0, metal: 0.5, noMap: true, rough: 0.55 },
};

const matCache = new Map();
const custom = new Map();
export function registerMaterial(key, mat) { custom.set(key, mat); }

export function getMaterial(key) {
  if (custom.has(key)) return custom.get(key);
  if (matCache.has(key)) return matCache.get(key);
  const [name, tintRaw] = key.split('|');
  const [tint, mul] = (tintRaw || '').split('*');
  let m;
  const color = new THREE.Color(tint || '#ffffff');
  if (mul) color.multiplyScalar(+mul); // >1 brightens dark source textures
  const spec = SPECS[name];
  if (spec) {
    const r = 1 / spec.ws;
    m = new THREE.MeshStandardMaterial({
      color,
      map: spec.noMap ? null : spec.procedural === 'grass' ? grassAlbedo(r) : tex(`${spec.t}_diff.jpg`, r, true),
      normalMap: tex(`${spec.t}_nor.jpg`, r, false),
      roughnessMap: tex(`${spec.t}_arm.jpg`, r, false),
      aoMap: tex(`${spec.t}_arm.jpg`, r, false),
      aoMapIntensity: 0.6,
      roughness: spec.rough ?? 1,
      metalness: spec.metal ?? 0,
      metalnessMap: spec.metal ? tex(`${spec.t}_arm.jpg`, r, false) : null,
      normalScale: new THREE.Vector2(spec.nScale, spec.nScale),
    });
  } else if (name === 'glass' || name === 'glass_dark' || name === 'glass_green') {
    const base = { glass: '#5f7b84', glass_dark: '#2c3a40', glass_green: '#5f8a80' }[name];
    m = new THREE.MeshStandardMaterial({ color: tint || base, metalness: 0.85, roughness: 0.08, envMapIntensity: 1.25 });
  } else if (name === 'frame') {
    m = new THREE.MeshStandardMaterial({ color: tint || '#d3d6d8', metalness: 0.5, roughness: 0.38 });
  } else if (name === 'steel') {
    m = new THREE.MeshStandardMaterial({ color: tint || '#c9ced2', metalness: 0.9, roughness: 0.28 });
  } else if (name === 'paint') {
    m = new THREE.MeshStandardMaterial({
      color, roughness: 0.82,
      normalMap: tex('plaster_nor.jpg', 1 / 3, false), normalScale: new THREE.Vector2(0.3, 0.3),
    });
  } else if (name === 'rubber') {
    m = new THREE.MeshStandardMaterial({ color: tint || '#2b2b2b', roughness: 0.9 });
  } else if (name === 'water') {
    m = new THREE.MeshStandardMaterial({ color: tint || '#3f6f78', metalness: 0.2, roughness: 0.05, envMapIntensity: 1.4 });
  } else {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  }
  m.name = key;
  matCache.set(key, m);
  return m;
}

let grassTex = null;
function grassAlbedo(repeat) {
  if (!grassTex) {
    grassTex = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#6f9a45'; g.fillRect(0, 0, w, h);
      let s = 3;
      const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 90; i++) { // soft mowing / wear patches
        const x = r() * w, y = r() * h, rad = 20 + r() * 60;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        const c = r() < 0.5 ? 'rgba(140,170,80,0.25)' : 'rgba(70,100,40,0.22)';
        gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      for (let i = 0; i < 26000; i++) { // blades
        const x = r() * w, y = r() * h, l = 2 + r() * 4;
        g.strokeStyle = ['#5d8a38', '#7aa84b', '#88b553', '#4f7a30', '#94b862'][Math.floor(r() * 5)];
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 2, y - l); g.stroke();
      }
    });
  }
  const t = grassTex.clone();
  t.repeat.set(repeat, repeat);
  t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------------ */
/* Procedural canvas textures                                          */
/* ------------------------------------------------------------------ */
export function canvasTexture(w, h, draw, { srgb = true, repeat = null, mip = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = anisotropy;
  t.generateMipmaps = mip;
  return t;
}

function noise(g, w, h, amount, seed = 1) {
  const img = g.getImageData(0, 0, w, h);
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * amount;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

/**
 * Context-building facade: one texture tile = 2 bays x 2 floors; UVs in metres, so the tile repeat is
 * (1 / (2 * bay), 1 / (2 * floorH)) and floors line up with the building's real floor height.
 */
export const CONTEXT_VARIANTS = [
  { wall: '#e9e6dd', win: 'punched', ac: true, bay: 3.4, frame: '#f4f4f2' },   // off-white tile apartment
  { wall: '#d8cbb2', win: 'punched', ac: true, bay: 3.2, frame: '#efe9dc', stripe: '#b89f7c' }, // beige tile
  { wall: '#c9cdd1', win: 'ribbon', ac: false, bay: 3.6, frame: '#9aa3aa' },   // grey office
  { wall: '#b46a52', win: 'punched', ac: true, bay: 3.2, frame: '#f2efe8' },   // brick-red tile
  { wall: '#a9b7bf', win: 'curtain', ac: false, bay: 3.0, frame: '#7f8c94' },  // glass office
  { wall: '#efefe9', win: 'band', ac: false, bay: 3.6, frame: '#cfd4d6', stripe: '#d9dcd9' }, // civic white
];

export function contextFacadeMaterial(i, floorH) {
  const key = `ctx${i}|${floorH}`;
  if (matCache.has(key)) return matCache.get(key);
  const v = CONTEXT_VARIANTS[i];
  const map = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = v.wall; g.fillRect(0, 0, w, h);
    noise(g, w, h, 16, 7 + i);
    const fw = w / 2, fh = h / 2; // one bay / one floor in px
    for (let fy = 0; fy < 2; fy++) {
      for (let bx = 0; bx < 2; bx++) {
        const x0 = bx * fw, y0 = fy * fh;
        if (v.win === 'curtain') {
          g.fillStyle = '#6f8792'; g.fillRect(x0, y0, fw, fh);
          const gr = g.createLinearGradient(x0, y0, x0 + fw, y0 + fh);
          gr.addColorStop(0, 'rgba(255,255,255,0.25)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.02)'); gr.addColorStop(1, 'rgba(255,255,255,0.18)');
          g.fillStyle = gr; g.fillRect(x0, y0, fw, fh);
          g.fillStyle = v.frame; g.fillRect(x0, y0, fw, 5); g.fillRect(x0, y0, 5, fh);
          continue;
        }
        const ribbon = v.win === 'ribbon' || v.win === 'band';
        const ww = ribbon ? fw : fw * 0.56, wh = fh * (ribbon ? 0.48 : 0.5);
        const wx = x0 + (fw - ww) / 2, wy = y0 + fh * 0.2;
        if (v.stripe) { g.fillStyle = v.stripe; g.fillRect(x0, y0 + fh * 0.86, fw, fh * 0.06); }
        g.fillStyle = v.frame; g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
        const gl = g.createLinearGradient(wx, wy, wx, wy + wh);
        gl.addColorStop(0, '#41545c'); gl.addColorStop(0.55, '#5b717a'); gl.addColorStop(1, '#2f3c42');
        g.fillStyle = gl; g.fillRect(wx, wy, ww, wh);
        g.fillStyle = 'rgba(230,240,245,0.18)'; g.fillRect(wx + ww * 0.08, wy, ww * 0.14, wh);
        g.fillStyle = v.frame; g.fillRect(wx + ww / 2 - 3, wy, 6, wh);
        if (ribbon) { g.fillRect(wx, wy + wh * 0.62, ww, 4); }
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(wx - 5, wy + wh + 5, ww + 10, 6); // sill shadow
        if (v.ac && (bx + fy + i) % 2 === 0) {
          const ax = wx + ww * 0.18, ay = wy + wh + 14, aw = fw * 0.3, ah = fh * 0.16;
          g.fillStyle = '#e7e8e6'; g.fillRect(ax, ay, aw, ah);
          g.strokeStyle = '#9da2a3'; g.lineWidth = 2;
          g.beginPath(); g.arc(ax + aw * 0.62, ay + ah / 2, ah * 0.36, 0, Math.PI * 2); g.stroke();
          g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(ax, ay + ah, aw, 4);
        }
      }
    }
    // rain streaks
    g.globalAlpha = 0.08; g.fillStyle = '#3a3a35';
    for (let k = 0; k < 40; k++) { const x = (k * 97 + i * 31) % w; g.fillRect(x, 0, 2 + (k % 3), h); }
    g.globalAlpha = 1;
  });
  const bay = v.bay;
  map.repeat.set(1 / (2 * bay), 1 / (2 * floorH));
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.78, metalness: 0.05 });
  m.userData.bay = bay;
  matCache.set(key, m);
  return m;
}

/** Split AC unit front: grille + fan, unit UVs. */
export function acFrontMaterial() {
  if (matCache.has('acfront')) return matCache.get('acfront');
  const map = canvasTexture(128, 96, (g, w, h) => {
    g.fillStyle = '#e6e7e4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#9fa4a4'; g.lineWidth = 2;
    g.beginPath(); g.arc(w * 0.6, h / 2, h * 0.36, 0, Math.PI * 2); g.stroke();
    for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(w * 0.6 + k * 6, h * 0.16); g.lineTo(w * 0.6 + k * 6, h * 0.84); g.stroke(); }
    g.fillStyle = '#c9ccca'; g.fillRect(6, 10, w * 0.22, h - 20);
    g.strokeStyle = '#b9bcba'; for (let y = 14; y < h - 12; y += 6) { g.beginPath(); g.moveTo(8, y); g.lineTo(6 + w * 0.22, y); g.stroke(); }
  });
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
  matCache.set('acfront', m);
  return m;
}

/** 博愛 perimeter: white precast lattice wall panels (pattern drawn from the street-level look, not copied). */
export function latticeMaterial() {
  if (matCache.has('lattice')) return matCache.get('lattice');
  const map = canvasTexture(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#f3f3ef';
    g.fillRect(0, 0, w, h);
    // punch irregular polygonal openings
    g.globalCompositeOperation = 'destination-out';
    let s = 11;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const cols = 8, rows = 4;
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const x0 = (cx + 0.5) * (w / cols), y0 = (cy + 0.5) * (h / rows);
      g.beginPath();
      const n = 4 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + r() * 0.6;
        const rad = (w / cols) * (0.28 + r() * 0.16);
        const px = x0 + Math.cos(a) * rad * 1.15, py = y0 + Math.sin(a) * rad;
        k ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = '#f3f3ef'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
  });
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75 });
  matCache.set('lattice', m);
  return m;
}

export function chainLinkMaterial() {
  if (matCache.has('chainlink')) return matCache.get('chainlink');
  const map = canvasTexture(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#7d8a86'; g.lineWidth = 3;
    for (let k = -w; k < w * 2; k += 32) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke();
      g.beginPath(); g.moveTo(k, h); g.lineTo(k + h, 0); g.stroke();
    }
  }, { repeat: [1 / 0.35, 1 / 0.35] });
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.5 });
  m.userData.noShadow = true;
  matCache.set('chainlink', m);
  return m;
}
