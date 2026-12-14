// Everything on the mountain that is not the snow itself: sky and light, forests, the village,
// the park furniture (kickers, rails, boxes, start gates) and the drag lifts.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PARKS } from './parks.js?v=12';
import { floatGeometry } from './skier.js?v=12';
import { height, natural, profile, kickerHeight, parkAt, allRails, makeSnowMaterial, AREA, centerX, FENCE, fenceSpan } from './terrain.js?v=12';
import { rng, clamp, smooth, lerp } from './util.js?v=12';

export const SUN_DIR = new THREE.Vector3(0.5, 0.42, 0.76).normalize();

// ------------------------------------------------------------------ sky, light, environment
export function makeSky(scene, renderer, { sunDir = SUN_DIR, turbidity = 3.2, rayleigh = 1.4, mie = 0.004, fog = 0xcad7e4, fogDensity = 0.00017 } = {}) {
  const sky = new Sky();
  sky.scale.setScalar(20000);
  const u = sky.material.uniforms;
  u.turbidity.value = turbidity;
  u.rayleigh.value = rayleigh;
  u.mieCoefficient.value = mie;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(sunDir).multiplyScalar(1000);
  scene.add(sky);
  // environment map from the sky so metals, goggles and snow pick up its colours
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const sky2 = new Sky(); sky2.scale.setScalar(1000);
  Object.assign(sky2.material.uniforms.turbidity, { value: turbidity });
  sky2.material.uniforms.rayleigh.value = rayleigh;
  sky2.material.uniforms.mieCoefficient.value = mie;
  sky2.material.uniforms.sunPosition.value.copy(sunDir).multiplyScalar(100);
  envScene.add(sky2);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 24), new THREE.MeshBasicMaterial({ color: 0xdfe6ee }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -10;
  envScene.add(ground);
  const env = pm.fromScene(envScene, 0.02).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.55;
  scene.fog = new THREE.FogExp2(fog, fogDensity);
  pm.dispose();
  return { sky, env };
}

export function makeLights(scene, quality) {
  const hemi = new THREE.HemisphereLight(0xbfd6ff, 0xf4f1ea, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
  sun.castShadow = true;
  const sz = { low: 1024, medium: 2048, high: 2048, ultra: 4096 }[quality] || 2048;
  sun.shadow.mapSize.set(sz, sz);
  const r = 48;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 600 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  return { hemi, sun, follow(p) { sun.position.copy(p).addScaledVector(SUN_DIR, 300); sun.target.position.copy(p); } };
}

// ------------------------------------------------------------------ v2 backdrop (Fönn 2.0)
// The Blender-made mountains from the Unreal version: a ring of peaks round the valley (four quarters), the volcano
// standing in the gap down-valley, and basalt crags and boulders on the steep ground. Real metres; the ring is scaled
// to fit round Fannfell. The far ground in terrain.js sinks under the ring so the peaks make the skyline.
export const RING = { s: 1.3, x: 0, y: 330, z: 1024 };
export const VOLCANO = { x: -2730, y: -40, z: 7784, s: 1.3, rot: 20 * Math.PI / 180 };
export const ROCKS = []; // { x, z, r2 }: the forest keeps clear of the crags
const glb = n => new GLTFLoader().loadAsync(`models/${n}.glb?v=12`).catch(e => { console.warn(n, e); return null; });
export const backdropReady = Promise.all([glb('peaks'), glb('volcano'), glb('basalt')]);

function farMaterial(m, { env = 0.35, rough = 0.9 } = {}) {
  m.envMapIntensity = env; m.roughness = Math.max(m.roughness, rough); m.metalness = 0;
  if (m.normalScale) m.normalScale.set(1.4, 1.4);
  return m;
}

export async function buildBackdrop(scene, quality) {
  const [peaks, volcano, basalt] = await backdropReady;
  const group = new THREE.Group();
  group.name = 'backdrop';
  if (peaks) {
    const P = peaks.scene;
    P.scale.setScalar(RING.s); P.position.set(RING.x, RING.y, RING.z);
    P.traverse(o => { if (o.isMesh) { farMaterial(o.material); o.castShadow = o.receiveShadow = false; o.matrixAutoUpdate = false; } });
    group.add(P);
  }
  if (volcano) {
    const V = volcano.scene;
    V.scale.setScalar(VOLCANO.s); V.position.set(VOLCANO.x, VOLCANO.y, VOLCANO.z); V.rotation.y = VOLCANO.rot;
    V.traverse(o => { if (o.isMesh) { farMaterial(o.material); o.castShadow = o.receiveShadow = false; } });
    group.add(V);
    group.add(steam());
  }
  group.traverse(o => o.updateMatrix());
  group.updateMatrixWorld(true);
  scene.add(group);
  const crags = basalt ? buildCrags(scene, basalt.scene, quality) : null;
  return { group, crags };
}

/** basalt crags and boulders as instanced meshes on steep ground off the runs */
function buildCrags(scene, src, quality) {
  const kinds = {};
  src.traverse(o => { if (o.isMesh) kinds[o.name] = o; });
  const names = Object.keys(kinds);
  if (!names.length) return null;
  const R = rng(4242);
  const want = { low: 40, medium: 70, high: 95, ultra: 120 }[quality] || 90;
  const spots = [];
  const liftNear = (x, z) => PARKS.some(pk => Math.abs(x - liftLineX(pk)) < 22 && z > pk.z0 - 40 && z < pk.z1 + 40);
  for (let tries = 0; spots.length < want && tries < 20000; tries++) {
    const x = lerp(AREA.x0 + 60, AREA.x1 - 60, R()), z = lerp(AREA.z0 + 80, AREA.z1 - 200, R());
    const y = natural(x, z);
    const e = 3, sl = Math.hypot(natural(x + e, z) - natural(x - e, z), natural(x, z + e) - natural(x, z - e)) / (2 * e);
    if (sl < 0.55 && !(sl > 0.32 && R() < 0.25)) continue;          // steep ground, a few on gentler slopes
    if (inTown(x, z) || liftNear(x, z) || (Math.abs(x) < 70 && z < 160)) continue;
    if (PARKS.some(p => z > p.z0 - 60 && z < p.z1 + 60 && x > p.cx + p.offMin - p.hw - 50 && x < p.cx + p.offMax + p.hw + 50)) continue;
    const crag = R() < 0.78, sc = crag ? 0.7 + R() * 1.7 : 0.6 + R() * 1.2;
    const rad = (crag ? 22 : 3) * sc;
    if (spots.some(s => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.rad + rad + 25) ** 2)) continue;
    spots.push({ x, y, z, sc, rad, k: crag ? names.filter(n => n.startsWith('crag'))[Math.floor(R() * 3)] || names[0] : names.filter(n => n.startsWith('boulder'))[Math.floor(R() * 2)] || names[0], yaw: R() * 6.28 });
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), n = new THREE.Vector3();
  const meshes = [];
  for (const k of names) {
    const list = spots.filter(s => s.k === k);
    if (!list.length) continue;
    const src = kinds[k];
    const mat = farMaterial(src.material, { env: 0.5, rough: 0.8 });
    mat.normalScale && mat.normalScale.set(1, 1);
    const im = new THREE.InstancedMesh(src.geometry, mat, list.length);
    list.forEach((s, i) => {
      // lean half way into the slope, sink the base under the snow
      n.set(natural(s.x - 2, s.z) - natural(s.x + 2, s.z), 4, natural(s.x, s.z - 2) - natural(s.x, s.z + 2)).normalize();
      q2.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, n);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw).premultiply(q2.slerp(new THREE.Quaternion(), 0.5));
      S.set(s.sc * (0.9 + R() * 0.2), s.sc * (0.8 + R() * 0.4), s.sc * (0.9 + R() * 0.2));
      P.set(s.x, s.y - (s.k.startsWith('crag') ? 3.2 : 0.9) * s.sc, s.z);
      im.setMatrixAt(i, m.compose(P, q, S));
      ROCKS.push({ x: s.x, z: s.z, r2: (s.rad * 0.9) ** 2 });
    });
    im.castShadow = quality !== 'low'; im.receiveShadow = true;
    im.computeBoundingSphere();
    scene.add(im);
    meshes.push(im);
  }
  return { meshes, spots };
}

/** slow steam from vents on the lava plain in front of the volcano, lit warm on the sun side */
let STEAM = null;
function steam() {
  const g = new THREE.Group();
  const uni = { uTime: { value: 0 }, uSun: { value: new THREE.Vector3() }, uLit: { value: new THREE.Color(2.6, 1.9, 1.35) }, uShade: { value: new THREE.Color(0.75, 0.78, 0.95) }, uK: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uni, ...THREE.UniformsLib.fog },
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime, uK; uniform vec3 uSun, uLit, uShade; varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_fragment>
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
      void main(){
        vec2 uv = vUv; float t = uTime * 0.02;
        float x = (uv.x - 0.5) * 2.0;
        float width = mix(0.18, 1.0, pow(uv.y, 0.7));
        float body = 1.0 - smoothstep(width * 0.55, width, abs(x + sin(uv.y * 3.0 + t * 3.0) * 0.15 * uv.y));
        float d = fbm(vec2(x * 2.2, uv.y * 3.0 - t * 4.0)) ;
        float a = body * smoothstep(0.35, 0.75, d) * smoothstep(0.0, 0.08, uv.y) * (1.0 - smoothstep(0.55, 1.0, uv.y)) * uK;
        float lit = clamp(0.5 + 0.8 * (d - 0.5) + 0.35 * uv.y, 0.0, 1.0);
        gl_FragColor = vec4(mix(uShade, uLit, lit) * 0.42, a * 0.55);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
  });
  // [x, z, width, height] from the v2 level, scaled like the ring
  for (const [x, z, w, hgt] of [[-338, 6224, 1430, 806], [676, 4924, 780, 442]]) {
    for (const a of [0, Math.PI / 2]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), mat);
      pl.position.set(x, hgt / 2 - 30, z); pl.rotation.y = a; pl.renderOrder = 1; pl.frustumCulled = false;
      g.add(pl);
    }
  }
  STEAM = uni;
  return g;
}
export function updateBackdrop(t, night) { if (STEAM) { STEAM.uTime.value = t; STEAM.uK.value = 1 - night * 0.7; } }

// ------------------------------------------------------------------ trees
// A conifer built from whorls of branches. Each whorl is an open cone whose rim alternates between
// branch tips (long, hanging under their snow) and gaps (short, tucked up), so seen from the side the
// tree has the ragged, layered outline of a real spruce instead of a stack of smooth cones.
// variant 0: tall, narrow Norway spruce. variant 1: fuller, droopier fir.
// lite: far away / tablets, about an eighth of the triangles with the same outline and colours.
export function pineGeometry(snowy = 1, lite = false, variant = 0) {
  const fir = variant === 1;
  const R = rng(97 + variant * 31);
  const parts = [];
  const bark = new THREE.Color('#3a2a20'), bark2 = new THREE.Color('#5a4434');
  const dark = new THREE.Color(fir ? '#14291f' : '#11251b'), mid = new THREE.Color(fir ? '#2b5340' : '#244a37');
  const tipC = new THREE.Color(fir ? '#3f6d52' : '#386247'), snow = new THREE.Color('#eef3f8'), snowShade = new THREE.Color('#c9d6e6');
  const top = fir ? 8.4 : 9.8, base = fir ? 1.0 : 1.25;
  const trunk = new THREE.CylinderGeometry(0.06, 0.22, top - 0.6, lite ? 4 : 7, 1, true);
  trunk.translate(0, (top - 0.6) / 2, 0);
  const tp = trunk.attributes.position;
  paint(trunk, k => bark.clone().lerp(bark2, 0.5 + 0.5 * Math.sin(tp.getX(k) * 40 + tp.getY(k) * 3)));
  parts.push(trunk);
  const layers = lite ? 5 : fir ? 10 : 12;
  const nb = lite ? 6 : fir ? 11 : 10;           // branches per whorl
  const hs = lite ? 1 : 2;                     // rings per whorl
  const spacing = (top - base) / (layers + 0.8);
  // the same branches in the same places whatever the detail, so the far trees match the near ones
  const lenR = Array.from({ length: 16 * 12 }, () => 0.78 + R() * 0.44);
  const rotR = Array.from({ length: 16 }, () => R() * Math.PI * 2);
  const snowR = Array.from({ length: 16 * 12 }, () => R());
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    // a lite whorl stands for two or three real ones, so it is taller but follows the same outline
    const rOut = 0.3 + (fir ? 2.75 : 2.45) * Math.pow(1 - t, fir ? 0.85 : 1.05) * (fir ? 1 - 0.15 * t * t : 1);
    const h = spacing * (lite ? 2.9 : 2.2) * (1 - 0.3 * t) + 0.35;
    const yb = base + i * spacing;
    const seg = nb * 2;
    const cone = new THREE.ConeGeometry(rOut, h, seg, hs, true);
    const p = cone.attributes.position;
    const droop = (fir ? 0.34 : 0.24) * Math.min(h, 2.1);
    for (let k = 0; k < p.count; k++) {
      const row = Math.floor(k / (seg + 1)), xi = k % (seg + 1), v = row / hs;
      if (v === 0) continue;
      const tip = xi % 2 === 0, b = ((xi / 2) | 0) % nb;
      const L = lenR[(i * 16 + b) % lenR.length];
      let rs, dy;
      if (v === 1) { rs = tip ? L : 0.62; dy = tip ? -droop * L : 0.12 * h; }
      else { rs = tip ? 0.92 * L : 0.72; dy = tip ? 0.02 * h : 0.06 * h; }
      p.setX(k, p.getX(k) * rs); p.setZ(k, p.getZ(k) * rs); p.setY(k, p.getY(k) + dy);
    }
    cone.computeVertexNormals();
    const uv = cone.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * seg * 0.5, uv.getY(k) * rOut * 0.6);
    cone.rotateY(rotR[i % rotR.length]);
    cone.translate(0, yb + h / 2, 0);
    const nrm = cone.attributes.normal;
    paint(cone, k => {
      const row = Math.floor(k / (seg + 1)), xi = k % (seg + 1), v = row / hs;
      const tip = xi % 2 === 0 && v > 0, b = ((xi / 2) | 0) % nb;
      const sr = snowR[(i * 16 + b) % snowR.length];
      // dark and shadowed in by the trunk, lighter new growth out at the tips
      const c = dark.clone().lerp(mid, v * (tip ? 0.9 : 0.45)).lerp(tipC, tip && v === 1 ? 0.5 + 0.3 * sr : 0);
      // snow sits in clumps on top of some branches, along the middle of the branch; the hanging tips stay green
      const up = clamp((nrm.getY(k) - 0.12) * 2.2, 0, 1) * (1 - 0.35 * t);
      let s = 0;
      if (hs === 2 && v === 0.5) s = tip ? (sr > 0.25 ? 1.15 : 0.35) : 0.25;
      else if (v === 1) s = tip ? (hs === 1 && sr > 0.25 ? 0.8 : 0.4 * sr) : 0.1;
      return c.lerp(v === 1 ? snowShade : snow, clamp(s * up * snowy, 0, 0.9));
    });
    parts.push(cone);
  }
  // the leader at the very top
  const lead = new THREE.ConeGeometry(0.12, 1.1, lite ? 3 : 5, 1, true);
  lead.translate(0, top + 0.1, 0);
  paint(lead, () => tipC.clone().lerp(snow, 0.25 * snowy));
  parts.push(lead);
  return mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)));
}

// fine needles: light grey streaks running out along each branch, multiplied over the vertex colours
let NEEDLES = null;
export function needleTexture() {
  if (NEEDLES) return NEEDLES;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#b4b4b4'; g.fillRect(0, 0, N, N);
  const R = rng(4242);
  g.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    const x = R() * N, y = R() * N, l = 4 + R() * 9, a = (R() - 0.5) * 1.1, v = 130 + R() * 125 | 0;
    g.strokeStyle = `rgba(${v},${v},${v},${0.55 + R() * 0.4})`; g.lineWidth = 0.8 + R() * 0.9;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.sin(a) * l, y + oy + Math.cos(a) * l); g.stroke(); }
  }
  // a darker stem down the middle of each branch
  const grd = g.createLinearGradient(0, 0, N, 0);
  grd.addColorStop(0, 'rgba(0,0,0,0.16)'); grd.addColorStop(0.5, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.16)');
  g.fillStyle = grd; g.fillRect(0, 0, N, N);
  NEEDLES = new THREE.CanvasTexture(c); NEEDLES.wrapS = NEEDLES.wrapT = THREE.RepeatWrapping; NEEDLES.colorSpace = THREE.SRGBColorSpace; NEEDLES.anisotropy = 4;
  return NEEDLES;
}

// needles show through the green, but snow lying on the branches stays clean white
export function treeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: needleTexture(), roughness: 0.95, envMapIntensity: 0.55 });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        diffuseColor *= mix( sampledDiffuseColor, vec4( 1.0 ), smoothstep( 0.2, 0.6, vColor.b ) * 0.85 );
      #endif`);
  };
  m.customProgramCacheKey = () => 'fonn-tree';
  return m;
}

function birchGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.09, 0.16, 7, 7, 6);
  trunk.translate(0, 3.5, 0);
  const tp = trunk.attributes.position;
  paint(trunk, k => (Math.sin(tp.getY(k) * 9.1 + tp.getX(k) * 30) > 0.75 ? new THREE.Color('#2a2826') : new THREE.Color('#e9e5dc')));
  parts.push(trunk);
  const r = rng(7);
  for (let i = 0; i < 9; i++) {
    const b = new THREE.CylinderGeometry(0.015, 0.04, 2.2, 4);
    b.translate(0, 1.1, 0);
    b.rotateZ(0.6 + r() * 0.5);
    b.rotateY(r() * Math.PI * 2);
    b.translate(0, 3 + r() * 3.6, 0);
    paint(b, () => new THREE.Color('#5d4a3e'));
    parts.push(b);
  }
  return mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)));
}

function paint(g, fn) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { const col = fn(k); c[k * 3] = col.r; c[k * 3 + 1] = col.g; c[k * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** a simple spatial hash of tree trunks so riders can hit them */
export class TreeGrid {
  constructor() { this.cells = new Map(); }
  add(x, z, r) { const k = ((x / 8) | 0) + ',' + ((z / 8) | 0); (this.cells.get(k) || this.cells.set(k, []).get(k)).push([x, z, r]); }
  hit(x, z) {
    const cx = (x / 8) | 0, cz = (z / 8) | 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = this.cells.get((cx + i) + ',' + (cz + j));
      if (c) for (const t of c) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < t[2] * t[2]) return t;
    }
    return null;
  }
}

// the lift runs straight, outside the widest swing of its winding run
export function liftLineX(p) { return p.cx + p.lift + (p.lift > 0 ? p.offMax : p.offMin); }

// ------------------------------------------------------------------ near trees from Blender
// models/trees.glb: a spruce and a fir built in Blender from whorls of branch cards (fonn/blender/tree.py). The cards use
// tex/branches.png, two spruce branches modelled needle by needle with snow clumps and rendered top-down in Cycles,
// with a bark strip along the bottom for the trunk. Far away the light procedural cones stay (same outline).
const NEAR = { geos: null, mat: null };
export const treesReady = Promise.all([
  new GLTFLoader().loadAsync('models/trees.glb?v=12'),
  new THREE.TextureLoader().loadAsync('tex/branches.png?v=12'),
]).then(([gl, tex]) => {
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.flipY = false; // glTF UVs start at the top of the image
  gl.scene.updateMatrixWorld(true);
  const byName = {};
  gl.scene.traverse(o => { if (o.isMesh) { const g = floatGeometry(o.geometry); g.applyMatrix4(o.matrixWorld); byName[o.name] = g; } });
  NEAR.geos = [byName.spruce, byName.fir].map(g => g && foliageNormals(g));
  if (!NEAR.geos[0] || !NEAR.geos[1]) { NEAR.geos = null; return; }
  NEAR.mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92, envMapIntensity: 0.5 });
  // both sides of a branch card are lit as the side facing out of the crown (no dark, flipped undersides)
  NEAR.mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')); };
  NEAR.mat.customProgramCacheKey = () => 'fonn-branches';
}).catch(e => { console.warn('trees', e); NEAR.geos = null; });
/** the best tree available: the Blender model, or the procedural one if it did not load */
export function nearTree(v = 0) {
  return NEAR.geos ? { geo: NEAR.geos[v], mat: NEAR.mat } : { geo: pineGeometry(1, false, v), mat: treeMaterial() };
}
/** branch cards get rounded-crown normals (soft light like a real tree), the trunk keeps its own */
function foliageNormals(g) {
  const p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal;
  let top = 0; for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  for (let i = 0; i < p.count; i++) {
    if (uv.getY(i) < 0.13) continue; // bark
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z) || 1;
    const out = new THREE.Vector3(x / r, 0.25 + 0.9 * (y / top), z / r).normalize();
    n.setXYZ(i, out.x, out.y, out.z);
  }
  return g;
}

export function buildForest(scene, quality, grid) {
  const count = { low: 3000, medium: 7000, high: 11000, ultra: 15000 }[quality] || 9000;
  const r = rng(1234);
  const mat = treeMaterial();
  // trees near the camera get the full branch-by-branch model, the rest a light copy of the same outline
  const near = { low: 120, medium: 190, high: 250, ultra: 340 }[quality] || 220;
  const spots = [[], []];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0, tries = 0;
  const liftClear = (x, z) => PARKS.some(pk => Math.abs(x - liftLineX(pk)) < 9 && z > pk.z0 - 25 && z < pk.z1 + 25);
  while (n < count && tries < count * 12) {
    tries++;
    const x = lerp(AREA.x0 + 20, AREA.x1 - 20, r()), z = lerp(AREA.z0 + 120, AREA.z1 - 60, r());
    const y = height(x, z);
    // tree line: fewer trees as the mountain climbs, clumps from noise
    const alt = smooth(330, 560, y);
    const clump = Math.sin(x * 0.013 + Math.sin(z * 0.011) * 2) * Math.cos(z * 0.009 - x * 0.004);
    if (r() < alt * 0.97 || clump < -0.35 + alt * 0.4) continue;
    const pa = parkAt(x, z);
    if (pa && Math.abs(pa.d) < pa.p.hw + 14) continue;
    if (liftClear(x, z)) continue;
    if (inTown(x, z)) continue;
    if (Math.abs(x) < 26 && z < 140) continue;
    if (ROCKS.length && ROCKS.some(k => (x - k.x) ** 2 + (z - k.z) ** 2 < k.r2)) continue;
    const e = 1.2;
    const sl = Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e);
    if (sl > 0.85) continue;
    const sc = 0.65 + r() * 0.75;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28);
    s.set(sc * (0.85 + r() * 0.3), sc * (0.9 + r() * 0.35), sc * (0.85 + r() * 0.3));
    p.set(x, y - 0.3, z);
    m.compose(p, q, s);
    // firs in the sheltered valley, spruce higher up
    const v = r() < 0.35 + 0.3 * (1 - alt) * (z > 1300 ? 1 : 0.4) ? 1 : 0;
    spots[v].push({ x, z, e: m.elements.slice() });
    grid.add(x, z, 0.55 * sc);
    n++;
  }
  const meshes = [0, 1].map(v => {
    const mk = (lite) => {
      const blend = !lite && NEAR.geos;
      const im = new THREE.InstancedMesh(blend ? NEAR.geos[v] : pineGeometry(1, lite, v), blend ? NEAR.mat : mat, Math.max(1, spots[v].length));
      im.frustumCulled = false; // spread over the whole mountain; the list is re-sorted as the camera moves
      im.castShadow = !lite && quality !== 'low';
      im.receiveShadow = false;
      im.count = 0;
      scene.add(im);
      return im;
    };
    return { hi: mk(false), lo: mk(true), list: spots[v] };
  });
  let lx = 1e9, lz = 1e9;
  const update = (cam, force) => {
    const cx = cam.position.x, cz = cam.position.z;
    if (!force && (cx - lx) ** 2 + (cz - lz) ** 2 < 24 * 24) return;
    lx = cx; lz = cz;
    const n2 = near * near;
    for (const M of meshes) {
      const H = M.hi.instanceMatrix.array, L = M.lo.instanceMatrix.array;
      let h = 0, l = 0;
      for (const t of M.list) {
        if ((t.x - cx) ** 2 + (t.z - cz) ** 2 < n2) { H.set(t.e, h * 16); h++; }
        else { L.set(t.e, l * 16); l++; }
      }
      M.hi.count = h; M.lo.count = l;
      M.hi.instanceMatrix.clearUpdateRanges(); M.hi.instanceMatrix.addUpdateRange(0, h * 16);
      M.lo.instanceMatrix.clearUpdateRanges(); M.lo.instanceMatrix.addUpdateRange(0, l * 16);
      M.hi.instanceMatrix.needsUpdate = true; M.lo.instanceMatrix.needsUpdate = true;
    }
  };
  update({ position: { x: 0, z: 0 } }, true);
  // birches around the jib garden
  const jib = PARKS.find(pk => pk.id === 'jib');
  const bc = 260;
  const birch = new THREE.InstancedMesh(birchGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), bc);
  birch.castShadow = quality === 'high' || quality === 'ultra';
  let b = 0;
  for (let i = 0; i < bc * 6 && b < bc; i++) {
    const side = r() < 0.5 ? -1 : 1;
    const z = jib.z0 - 20 + r() * (jib.L + 40), x = centerX(jib, z) + side * (jib.hw + 6 + r() * 40);
    if (liftClear(x, z)) continue;
    const sc = 0.8 + r() * 0.5;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28);
    m.compose(p.set(x, height(x, z) - 0.2, z), q, s.set(sc, sc, sc));
    birch.setMatrixAt(b++, m);
    grid.add(x, z, 0.25);
  }
  birch.count = b;
  birch.instanceMatrix.needsUpdate = true;
  birch.computeBoundingSphere();
  scene.add(birch);
  return { meshes, birch, update, near };
}

// ------------------------------------------------------------------ textures for buildings and signs
/** a photo texture from Higgsfield (tex/*.jpg), drawn into a canvas so it can be tinted; the canvas starts with
 * a plain fill and the photo replaces it once it arrives */
const IMGS = {};
export function photoTexture(url, { size = 512, tint = null, srgb = true, repeat = [1, 1] } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = tint || (srgb ? '#9a9a9a' : '#8080ff'); g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.repeat.set(...repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  const img = IMGS[url] || (IMGS[url] = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }));
  img.then(i => {
    g.drawImage(i, 0, 0, size, size);
    if (tint) { g.globalCompositeOperation = 'color'; g.fillStyle = tint; g.fillRect(0, 0, size, size); g.globalCompositeOperation = 'source-over'; }
    t.needsUpdate = true;
  }).catch(() => {});
  return t;
}
export function woodTexture(base = '#5a3b28') {
  if (typeof document !== 'undefined') return photoTexture('tex/wood.jpg?v=12', { tint: base });
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    g.fillStyle = `rgba(0,0,0,${0.18 + (y % 32 ? 0.05 : 0)})`; g.fillRect(0, y, 128, 2);
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(255,220,180,${Math.random() * 0.06})`; g.fillRect(Math.random() * 128, y + 3 + Math.random() * 10, 30 + Math.random() * 60, 1); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function signTexture(title, sub, color = '#ff5a36', w = 1024, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#14161c'; g.fillRect(0, 0, w, h);
  g.fillStyle = color; g.fillRect(0, h - 22, w, 22);
  g.fillStyle = '#fff';
  g.font = `${Math.round(h * 0.5)}px "Permanent Marker", Impact, sans-serif`;
  g.textBaseline = 'middle'; g.textAlign = 'center';
  g.fillText(title.toUpperCase(), w / 2, h * 0.42);
  if (sub) { g.font = `600 ${Math.round(h * 0.14)}px "DM Sans", Arial, sans-serif`; g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillText(sub.toUpperCase(), w / 2, h * 0.76); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ village and chalets
/** split a non-indexed geometry with groups into one geometry per group */
export function splitGroups(geo) {
  const out = [];
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.attributes.position.count, materialIndex: 0 }];
  for (const gr of groups) {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(geo.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize));
    out[gr.materialIndex] = g;
  }
  return out;
}
function tint(g, color) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const ni = g => (g.index ? g.toNonIndexed() : g);
/** white frames and a sill around each window quad: the same quads, larger, just behind */
export function frameOf(win) {
  const g = win.clone(), p = g.attributes.position, n = g.attributes.normal;
  for (let q = 0; q < p.count; q += 6) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = q; k < q + 6; k++) { cx += p.getX(k) / 6; cy += p.getY(k) / 6; cz += p.getZ(k) / 6; }
    for (let k = q; k < q + 6; k++) {
      const dx = p.getX(k) - cx, dy = p.getY(k) - cy, dz = p.getZ(k) - cz;
      p.setXYZ(k, cx + dx * 1.28 - n.getX(k) * 0.008, cy + dy * 1.2 - (dy < 0 ? 0.08 : 0), cz + dz * 1.28 - n.getZ(k) * 0.008);
    }
  }
  return g;
}
/** a bucket of geometries per material, merged into one mesh each at the end */
export class Batch {
  constructor() { this.b = new Map(); }
  add(key, geo, matrix, color = '#ffffff') {
    const g = ni(geo).clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    tint(g, color);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    (this.b.get(key) || this.b.set(key, []).get(key)).push(g);
  }
  build(mats, { shadow = true } = {}) {
    const group = new THREE.Group();
    for (const [key, list] of this.b) {
      const m = new THREE.Mesh(mergeGeometries(list), mats[key]);
      m.castShadow = shadow && !mats[key].userData.noShadow; m.receiveShadow = true;
      m.name = key;
      group.add(m);
    }
    return group;
  }
}
// the town at the foot of the mountain: no forest here
export function inTown(x, z) { return (z > 1930 && x > -440 && x < 640) || (z > 1860 && x > 340 && x < 560); }
export function chaletGeometry(w, d, hWall, floors = 2) {
  // walls (group 0), roof (group 1), windows (group 2)
  const walls = new THREE.BoxGeometry(w, hWall, d);
  walls.translate(0, hWall / 2, 0);
  const roofH = w * 0.42;
  const shape = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.8, 0), new THREE.Vector2(0, roofH), new THREE.Vector2(w / 2 + 0.8, 0), new THREE.Vector2(w / 2 + 0.8, -0.25), new THREE.Vector2(0, roofH - 0.3), new THREE.Vector2(-w / 2 - 0.8, -0.25)]);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: d + 1.6, bevelEnabled: false });
  roof.translate(0, hWall, -d / 2 - 0.8);
  // gable ends under the roof
  const gh = roofH - 0.3;
  const gable = new THREE.BufferGeometry();
  gable.setAttribute('position', new THREE.Float32BufferAttribute([-w / 2, hWall, d / 2, w / 2, hWall, d / 2, 0, hWall + gh, d / 2, w / 2, hWall, -d / 2, -w / 2, hWall, -d / 2, 0, hWall + gh, -d / 2], 3));
  gable.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, w / 4, 0, w / 8, gh / 4, 0, 0, w / 4, 0, w / 8, gh / 4], 2));
  gable.computeVertexNormals();
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(walls.attributes.uv.array.map((v, i) => v * (i % 2 ? hWall / 4 : Math.max(w, d) / 4)), 2));
  const wins = [];
  for (let f = 0; f < floors; f++) {
    for (let i = 0; i < Math.max(1, Math.floor(w / 2.6)); i++) {
      const n = Math.max(1, Math.floor(w / 2.6));
      const x = -w / 2 + (i + 0.5) * (w / n);
      const win = new THREE.PlaneGeometry(1.0, 1.25);
      win.translate(x, 1.4 + f * 2.8, d / 2 + 0.02);
      wins.push(win);
      const back = win.clone(); back.rotateY(Math.PI); wins.push(back);
    }
  }
  const g = mergeGeometries([mergeGeometries([walls.toNonIndexed(), gable]), roof, mergeGeometries(wins.map(x => x.toNonIndexed()))], true);
  return g;
}

export function chaletMaterials() {
  return [
    new THREE.MeshStandardMaterial({ map: woodTexture(), normalMap: photoTexture('tex/wood_n.jpg?v=12', { srgb: false }), roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ color: 0x2a2015, emissive: 0xffa24a, emissiveIntensity: 0.9, roughness: 0.3 }),
  ];
}

export function buildVillage(scene, grid) {
  const r = rng(99);
  const mats = chaletMaterials();
  // every chalet merged into one mesh per material: three draw calls for the whole village
  const B = new Batch();
  const geos = [chaletGeometry(9, 8, 6), chaletGeometry(12, 10, 8.4, 3), chaletGeometry(7, 7, 5.6), chaletGeometry(10, 14, 6)].map(splitGroups);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  for (let i = 0; i < 46; i++) {
    const x = lerp(-420, 420, r()), z = lerp(1985, 2210, r());
    const gi = (r() * geos.length) | 0, ry = Math.round(r() * 3) * Math.PI / 2 + (r() - 0.5) * 0.2;
    if (Math.abs(x) < 40 && z < 2080) continue; // the plaza at the bottom of the runs
    if (x > 120 && x < 560 && z > 2030 && z < 2145) continue; // the main street (town.js builds it)
    if (PARKS.some(pk => Math.abs(x - liftLineX(pk)) < 14 && z < pk.z1 + 30)) continue;
    const pa = parkAt(x, z); if (pa && pa.w > 0.1) continue;
    m.compose(pos.set(x, natural(x, z) - 0.6, z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ry), one);
    geos[gi].forEach((g, k) => B.add(k, g, m));
    grid.add(x, z, 6.5);
  }
  const group = B.build(mats);
  group.name = 'village';
  scene.add(group);
  return group;
}

// ------------------------------------------------------------------ park furniture
function kickerMesh(p, f, mat, dyeMat) {
  const sw = Math.max(1, f.hk * 0.7);
  const cx0 = centerX(p, p.z0 + f.s);
  const nu = Math.ceil(f.L / 0.2), nd = Math.ceil((f.W + 2 * sw) / 0.25);
  const pos = [], idx = [], groom = [];
  const rows = nu + 2;
  for (let i = 0; i < rows; i++) {
    const back = i === rows - 1;
    const u = back ? f.L : Math.min(f.L, (i / nu) * f.L);
    for (let j = 0; j <= nd; j++) {
      const d = f.d - f.W / 2 - sw + (j / nd) * (f.W + 2 * sw);
      const s = f.s + u;
      const x = cx0 + d, z = p.z0 + s;
      let y;
      if (back) y = height(x, z + 0.02, false) - 0.05;
      else y = profile(p, s) + kickerHeight(f, s - (u >= f.L ? 0.0001 : 0), d) + 0.012;
      if (!back && kickerHeight(f, s - 0.0001, d) < 0.01) y = height(x, z, false) - 0.04;
      pos.push(x, y, z); groom.push(1);
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < nd; j++) {
    const a = i * (nd + 1) + j, b = a + 1, c = a + nd + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('groom', new THREE.Float32BufferAttribute(groom, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true; mesh.castShadow = true;
  // dye line across the lip, the way park crews mark it
  const lipY = profile(p, f.s + f.L) + f.hk;
  const dye = new THREE.Mesh(new THREE.BoxGeometry(f.W - 0.4, 0.03, 0.25), dyeMat);
  const ang = Math.atan2(profile(p, f.s + f.L) - profile(p, f.s + f.L + 1), 1);
  dye.position.set(cx0 + f.d, lipY + 0.005, p.z0 + f.s + f.L - 0.14);
  dye.rotation.x = -(f.theta * Math.PI / 180 - ang) ;
  const grp = new THREE.Group(); grp.add(mesh, dye);
  // knuckle line
  const ks = f.s + f.L + f.gap;
  const kn = new THREE.Mesh(new THREE.BoxGeometry(f.Wd - 1, 0.02, 0.35), dyeMat);
  kn.position.set(cx0 + f.d, height(cx0 + f.d, p.z0 + ks) + 0.02, p.z0 + ks);
  kn.rotation.x = Math.atan2(height(cx0 + f.d, p.z0 + ks + 0.5) - height(cx0 + f.d, p.z0 + ks - 0.5), 1);
  grp.add(kn);
  return grp;
}

function railMeshes(rails) {
  const metal = new THREE.MeshStandardMaterial({ color: 0xc8cdd4, metalness: 0.9, roughness: 0.28 });
  const post = new THREE.MeshStandardMaterial({ color: 0x2c2f36, metalness: 0.5, roughness: 0.5 });
  const mats = { metal, post };
  // merged in stretches of each park (a few draw calls per stretch), so far stretches can still be culled
  const chunks = new Map();
  const M = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  for (const R of rails) {
    const key = R.park.id + '|' + Math.floor((R.a.z - R.park.z0) / 180);
    let B = chunks.get(key); if (!B) chunks.set(key, B = new Batch());
    const sideKey = 'side:' + R.park.id;
    if (!mats[sideKey]) mats[sideKey] = new THREE.MeshStandardMaterial({ color: R.park.color, roughness: 0.55 });
    const mid = R.a.clone().add(R.b).multiplyScalar(0.5);
    if (R.type === 'rail') {
      const q = new THREE.Quaternion().setFromUnitVectors(Y, R.dir);
      B.add('metal', new THREE.CylinderGeometry(0.04, 0.04, R.len, 14), M.compose(P.copy(mid).setY(mid.y - 0.04), q, one));
      const n = Math.max(2, Math.round(R.len / 3) + 1);
      for (let i = 0; i < n; i++) {
        const pt = R.a.clone().lerp(R.b, (i + 0.5) / n);
        const gy = height(pt.x, pt.z);
        const h = pt.y - 0.08 - gy + 0.3;
        B.add('post', new THREE.CylinderGeometry(0.035, 0.035, h, 8), M.makeTranslation(pt.x, gy - 0.3 + h / 2, pt.z));
      }
    } else {
      const w = 0.5;
      const q = new THREE.Quaternion().setFromUnitVectors(Z, R.dir);
      B.add('metal', new THREE.BoxGeometry(w, 0.06, R.len), M.compose(P.copy(mid).setY(mid.y - 0.03), q, one));
      const gy = height(mid.x, mid.z);
      const hh = mid.y - 0.06 - gy + 0.4;
      B.add(sideKey, new THREE.BoxGeometry(w - 0.04, hh, R.len), M.compose(P.set(mid.x, gy - 0.4 + hh / 2, mid.z), q, one));
    }
  }
  const group = new THREE.Group();
  for (const B of chunks.values()) group.add(B.build(mats));
  return group;
}

function startGate(p, scene) {
  const g = new THREE.Group();
  const y = profile(p, 1.5);
  const postM = new THREE.MeshStandardMaterial({ color: 0x1b1e25, roughness: 0.5, metalness: 0.4 });
  const w = Math.min(16, p.hw * 0.9);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 5.4, 10), postM);
    post.position.set(centerX(p, p.z0 + 1.5) + sx * w / 2, y + 2.4, p.z0 + 1.5); post.castShadow = true;
    g.add(post);
  }
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4.6), new THREE.MeshStandardMaterial({ map: signTexture(p.name, p.sub + ' · ' + p.level, p.color), roughness: 0.7, side: THREE.DoubleSide }));
  banner.position.set(centerX(p, p.z0 + 1.5), y + 4.6, p.z0 + 1.5);
  banner.rotation.y = Math.PI;
  g.add(banner);
  // flags down the sides of the start
  const fm = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) {
    const z = p.z0 + 14 + i * 14, x = centerX(p, z) + sx * (p.hw - 1.5);
    const gy = height(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6), postM);
    pole.position.set(x, gy + 0.9, z);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.4), fm);
    flag.position.set(x - sx * 0.28, gy + 1.55, z); flag.rotation.y = Math.PI / 2;
    g.add(pole, flag);
  }
  scene.add(g);
}

export function buildParks(scene) {
  const snowMat = makeSnowMaterial();
  const group = new THREE.Group();
  for (const p of PARKS) {
    const dye = new THREE.MeshStandardMaterial({ color: p.id === 'pipe' ? '#3aa0ff' : '#2f7dd1', roughness: 0.8, transparent: true, opacity: 0.75 });
    for (const f of p.feats) if (f.type === 'kick') group.add(kickerMesh(p, f, snowMat, dye));
    startGate(p, group);
    if (p.pipe) {
      // dye lines along the copings
      for (const sx of [-1, 1]) {
        const pts = [];
        for (let s = p.pipe.s0; s <= p.pipe.s0 + p.pipe.len; s += 2) {
          const x = centerX(p, p.z0 + s) + sx * (p.pipe.F / 2 + p.pipe.R + 0.25);
          pts.push(new THREE.Vector3(x, height(x, p.z0 + s) + 0.03, p.z0 + s));
        }
        const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length, 0.06, 4), dye);
        group.add(line);
      }
    }
  }
  const rails = allRails();
  group.add(railMeshes(rails));
  scene.add(group);
  return { group, rails, snowMat };
}

// ------------------------------------------------------------------ drag lifts
export class DragLift {
  constructor(p, scene) {
    this.park = p;
    this.x = liftLineX(p);
    this.side = Math.sign(p.lift) || 1;
    // the up track is on the park side of the towers
    this.trackX = this.x - this.side * 1.3;
    this.downX = this.x + this.side * 1.3;
    this.zBottom = p.z1 - 4;
    this.zTop = p.z0 + 6;
    this.len = this.zBottom - this.zTop;
    this.speed = 3.4; // m/s along the track
    this.group = new THREE.Group();
    this._build();
    scene.add(this.group);
  }
  groundY(z, x = this.trackX) { return height(x, z); }
  /** world position on the up track at distance u from the bottom */
  trackPoint(u, out = new THREE.Vector3()) { const z = this.zBottom - u; return out.set(this.trackX, this.groundY(z), z); }
  cableY(z) {
    // the cable runs above the ground between towers with a little sag
    const i = Math.floor((this.zBottom - z) / this.span), t = ((this.zBottom - z) / this.span) - i;
    const za = this.zBottom - i * this.span, zb = za - this.span;
    const ya = this.groundY(za, this.x) + 6.6, yb = this.groundY(zb, this.x) + 6.6;
    return lerp(ya, yb, t) - Math.sin(Math.PI * t) * 0.6;
  }
  _build() {
    const blue = new THREE.MeshStandardMaterial({ color: 0x23324a, roughness: 0.5, metalness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc8322b, roughness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b929b, roughness: 0.4, metalness: 0.8 });
    const n = Math.max(3, Math.round(this.len / 48));
    this.span = this.len / n;
    // towers, arms, sheaves and cables merged: three draw calls per lift instead of a few dozen
    const B = new Batch(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
    const towerG = new THREE.CylinderGeometry(0.16, 0.22, 7.2, 10), collarG = new THREE.CylinderGeometry(0.26, 0.26, 1.0, 10), armG = new THREE.BoxGeometry(3.4, 0.18, 0.22);
    const sheaveG = new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14); sheaveG.rotateX(Math.PI / 2);
    for (let i = 0; i <= n; i++) {
      const z = this.zBottom - i * this.span;
      const gy = this.groundY(z, this.x);
      B.add('blue', towerG, M.makeTranslation(this.x, gy + 3.4, z));
      B.add('red', collarG, M.makeTranslation(this.x, gy + 0.3, z));
      B.add('blue', armG, M.makeTranslation(this.x, gy + 6.9, z));
      for (const sx of [-1, 1]) B.add('steel', sheaveG, M.makeTranslation(this.x + sx * 1.3, gy + 6.65, z));
    }
    // cables
    for (const cx of [this.trackX, this.downX]) {
      const pts = [];
      for (let z = this.zBottom; z >= this.zTop - 0.01; z -= 4) pts.push(new THREE.Vector3(cx, this.cableY(z), z));
      B.add('steel', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.018, 4), null);
    }
    // stations: a hut at the bottom, a bull wheel at the top
    const mats = chaletMaterials();
    const hut = new THREE.Mesh(chaletGeometry(4, 4, 3, 1), mats);
    hut.position.set(this.x + this.side * 6, this.groundY(this.zBottom + 4, this.x + this.side * 6) - 0.3, this.zBottom + 4);
    hut.castShadow = true;
    this.group.add(hut);
    const wheelG = new THREE.TorusGeometry(1.3, 0.08, 6, 24); wheelG.rotateX(Math.PI / 2);
    for (const z of [this.zBottom, this.zTop]) B.add('steel', wheelG, M.makeTranslation(this.x, this.groundY(z, this.x) + 6.7, z));
    red.userData.noShadow = true; steel.userData.noShadow = true;
    const merged = B.build({ blue, red, steel });
    for (const c of [...merged.children]) this.group.add(c);
    // the moving T-bars
    this.bars = [];
    const barGeo = mergeGeometries([
      (() => { const g = new THREE.CylinderGeometry(0.03, 0.03, 4.4, 6); g.translate(0, -2.2, 0); return g; })().toNonIndexed(),
      (() => { const g = new THREE.CylinderGeometry(0.045, 0.045, 0.9, 6); g.rotateZ(Math.PI / 2); g.translate(0, -4.4, 0); return g; })().toNonIndexed(),
      (() => { const g = new THREE.CylinderGeometry(0.09, 0.09, 0.6, 8); g.translate(0, -0.3, 0); return g; })().toNonIndexed(),
    ]);
    const barMat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.5 });
    const loop = this.len * 2;
    this.spacing = 11;
    const count = Math.floor(loop / this.spacing);
    this.barMesh = new THREE.InstancedMesh(barGeo, barMat, count);
    this.barMesh.castShadow = true;
    this.barMesh.frustumCulled = false;
    this.group.add(this.barMesh);
    this.loop = loop;
    this.count = count;
    this.phase = 0;
  }
  update(dt, skip) {
    this.phase = (this.phase + this.speed * dt) % this.loop;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    for (let i = 0; i < this.count; i++) {
      const u = (this.phase + i * this.spacing) % this.loop;
      let x, z;
      if (u < this.len) { x = this.trackX; z = this.zBottom - u; } else { x = this.downX; z = this.zTop + (u - this.len); }
      const hide = skip && skip(i);
      p.set(x, this.cableY(z) - 0.05, z);
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), u < this.len ? 0.35 : -0.12);
      s.setScalar(hide ? 0 : 1);
      m.compose(p, q, s);
      this.barMesh.setMatrixAt(i, m);
    }
    this.barMesh.instanceMatrix.needsUpdate = true;
  }
  nearBottom(pos) { return Math.abs(pos.x - this.trackX) < 7 && Math.abs(pos.z - this.zBottom) < 9; }
}

// ------------------------------------------------------------------ name tags for other riders
export function nameTag(name, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '64px "Permanent Marker", Impact, sans-serif';
  const w = Math.min(500, g.measureText(name).width + 60);
  g.fillStyle = 'rgba(15,17,22,0.75)';
  g.beginPath(); g.roundRect((512 - w) / 2, 18, w, 92, 24); g.fill();
  g.fillStyle = color; g.fillRect((512 - w) / 2 + 22, 96, w - 44, 6);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 256, 62);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(2.2, 0.55, 1);
  sp.renderOrder = 10;
  return sp;
}

// ------------------------------------------------------------------ run fences
// Orange safety netting on bamboo-style poles down both sides of each run. Two draw calls for the whole mountain:
// one merged net ribbon and one instanced set of poles.
function netTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = '#ff5a1f'; g.lineWidth = 5;
  for (let i = -64; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke(); g.beginPath(); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export function buildFences(scene) {
  const pos = [], uv = [], idx = [], poles = [];
  const H = 1.15, GAP = 5;
  for (const p of PARKS) {
    const [a, b] = fenceSpan(p);
    for (const side of [-1, 1]) {
      const n = Math.ceil((b - a) / GAP);
      let u = 0, prev = null;
      for (let i = 0; i <= n; i++) {
        const z = a + (b - a) * i / n, x = centerX(p, z) + side * (p.hw + FENCE);
        const y = height(x, z) - 0.1;
        // the net sags a touch between poles
        const base = pos.length / 3;
        if (prev) u += Math.hypot(x - prev[0], z - prev[1]) / 0.7;
        pos.push(x, y, z, x, y + H, z);
        uv.push(u, 0, u, H / 0.7);
        if (i > 0) idx.push(base - 2, base, base - 1, base - 1, base, base + 1);
        poles.push([x, y, z]);
        prev = [x, z];
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const net = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: netTexture(), alphaTest: 0.4, transparent: false, side: THREE.DoubleSide }));
  net.matrixAutoUpdate = false;
  scene.add(net);
  const pg = new THREE.CylinderGeometry(0.03, 0.035, H + 0.35, 5);
  pg.translate(0, (H + 0.35) / 2, 0);
  const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: 0xd9b45a }), poles.length);
  const m = new THREE.Matrix4();
  poles.forEach(([x, y, z], i) => { m.makeTranslation(x, y, z); pm.setMatrixAt(i, m); });
  pm.instanceMatrix.needsUpdate = true;
  pm.computeBoundingSphere();
  scene.add(pm);
  // floodlight masts every 40 m (world z), alternating sides, aimed at the run; the snow shader paints their pools
  const masts = [];
  for (const p of PARKS) {
    const [a, b] = fenceSpan(p);
    for (let z = Math.ceil(a / 40) * 40, k = 0; z <= b; z += 40, k++) {
      const side = k % 2 ? 1 : -1, x = centerX(p, z) + side * (p.hw + FENCE + 1.5);
      masts.push([x, height(x, z) - 0.2, z, side]);
    }
  }
  const mg = new THREE.CylinderGeometry(0.09, 0.14, 9, 6); mg.translate(0, 4.5, 0);
  const hg = new THREE.BoxGeometry(1.3, 0.45, 0.35); hg.translate(0, 0, 0);
  const mastM = new THREE.InstancedMesh(mg, new THREE.MeshLambertMaterial({ color: 0x4a4f57 }), masts.length);
  const headMat = new THREE.MeshBasicMaterial({ color: 0x8a8f96 });
  const headM = new THREE.InstancedMesh(hg, headMat, masts.length);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  masts.forEach(([x, y, z, side], i) => {
    m.makeTranslation(x, y, z); mastM.setMatrixAt(i, m);
    e.set(0, 0, side * 0.6); q.setFromEuler(e);
    m.compose(v.set(x - side * 0.4, y + 9, z), q, sc); headM.setMatrixAt(i, m);
  });
  for (const im of [mastM, headM]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); scene.add(im); }
  return { net, poles: pm, lamps: headMat };
}
