import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { setAnisotropy } from './materials.js';

/** Renderer, camera, controls, sun + sky lighting and post-processing. */
export function createEngine(canvas, { quality = 'high' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.25 : 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd3dfe6, 450, 1900);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.4, 6000);
  camera.position.set(-220, 260, 320);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = THREE.MathUtils.degToRad(112); // allow looking up from street level; ground is enforced in render()
  controls.minDistance = 3;
  controls.maxDistance = 1600;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;

  // Taipei mid-afternoon sun from the south-west (azimuth 225 deg, elevation 47 deg)
  const az = THREE.MathUtils.degToRad(225), el = THREE.MathUtils.degToRad(47);
  const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  const sun = new THREE.DirectionalLight(0xfff0dc, 3.1);
  sun.castShadow = true;
  const smap = quality === 'high' ? 4096 : 2048;
  sun.shadow.mapSize.set(smap, smap);
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 1600;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xe3eefa, 0x8d8b7c, 0.55);
  scene.add(hemi);

  // sky: Poly Haven CC0 HDRI for background and image-based lighting
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyReady = loadRgbePng('./tex/sky_rgbe.png').then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.background = hdr;
    scene.backgroundIntensity = 0.92;
  }).catch(() => { scene.background = new THREE.Color(0xbcd3e3); });

  // Screen-space AO (GTAO) was tried and dropped: its extra normal/depth pass over ~1M triangles cost
  // 200+ ms per frame on a typical laptop. Grounding comes from the sun shadows instead.
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

  }
  window.addEventListener('resize', resize);
  resize();

  // shadow frustum follows the orbit target and scales with distance (texel-snapped to stop shimmering)
  const tmp = new THREE.Vector3();
  function updateSun() {
    const t = controls.target;
    const dist = camera.position.distanceTo(t);
    const R = THREE.MathUtils.clamp(dist * 0.95, 70, 520);
    const cam = sun.shadow.camera;
    if (cam.right !== R) { cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.updateProjectionMatrix(); }
    const texel = (2 * R) / sun.shadow.mapSize.x;
    tmp.set(Math.round(t.x / texel) * texel, 0, Math.round(t.z / texel) * texel);
    sun.target.position.copy(tmp);
    sun.position.copy(tmp).addScaledVector(sunDir, 700);
    sun.target.updateMatrixWorld();
  }

  function render() {
    controls.update();
    const g = api.groundAt ? api.groundAt(camera.position.x, -camera.position.z) : 0;
    if (camera.position.y < g + 1.2) camera.position.y = g + 1.2; // never go below the pavement
    updateSun();
    renderer.render(scene, camera);
  }

  let level = quality;
  /** high: AO + 4096 shadows; medium: no AO, 2048 shadows; low: no AO, 1024 shadows, lower resolution. */
  function setQuality(q) {
    level = q;
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 1.5) : q === 'medium' ? Math.min(dpr, 1) : Math.min(dpr, 0.75));
    const sm = q === 'high' ? 4096 : q === 'medium' ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== sm) {
      sun.shadow.mapSize.set(sm, sm);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    resize();
  }

  const api = {
    renderer, scene, camera, controls, sun, sunDir, skyReady, render, resize, setQuality, groundAt: null,
    get quality() { return level; },
  };
  return api;
}

/** The HDRI ships as an RGBE-packed PNG (mantissa in RGB, exponent in A); decode it back to linear float. */
function loadRgbePng(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const W = c.width, H = c.height, out = new Float32Array(W * H * 4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, o = ((H - 1 - y) * W + x) * 4; // flip rows: DataTexture row 0 is the bottom
        const e = px[i + 3];
        const f = e ? Math.pow(2, e - 136) : 0;
        out[o] = px[i] * f; out[o + 1] = px[i + 1] * f; out[o + 2] = px[i + 2] * f; out[o + 3] = 1;
      }
      const t = new THREE.DataTexture(out, c.width, c.height, THREE.RGBAFormat, THREE.FloatType);
      t.colorSpace = THREE.LinearSRGBColorSpace;
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      resolve(t);
    };
    img.onerror = reject;
    img.src = url;
  });
}
