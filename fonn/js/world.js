// Everything on the mountain that is not the snow itself: sky and light, forests, the village,
// the park furniture (kickers, rails, boxes, start gates) and the drag lifts.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PARKS } from './parks.js?v=16';
import { floatGeometry } from './skier.js?v=16';
import { makePhotoSky, lightSky, skylineReady, makeSkyline, placeSkyline, skyHorizon } from './skyline.js?v=16';
export { lightSky, skylineReady, makeSkyline, placeSkyline };
import { height, natural, profile, kickerHeight, parkAt, allRails, makeSnowMaterial, AREA, centerX, FENCE, fenceSpan, ROOF_T, SHADE, MIST_GLSL, outerY } from './terrain.js?v=16';
import { rng, clamp, smooth, lerp } from './util.js?v=16';

export const SUN_DIR = new THREE.Vector3(0.5, 0.42, 0.76).normalize();

// ------------------------------------------------------------------ sky, light, environment
export function makeSky(scene, renderer, { sunDir = SUN_DIR, turbidity = 3.2, rayleigh = 1.4, mie = 0.004, fog = 0xcad7e4, fogDensity = 0.00017, photo = false } = {}) {
  if (photo) return photoSky(scene, renderer, { sunDir, fog, fogDensity });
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

/** the mountain's sky (skyline.js), with an environment map from the same colours */
function photoSky(scene, renderer, { sunDir, fog, fogDensity }) {
  const sky = makePhotoSky();
  lightSky(sunDir, { low: 0, over: 0, night: 0, haze: 0.1 });
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  const s2 = sky.clone(); s2.scale.setScalar(0.05); envScene.add(s2);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(450, 24), new THREE.MeshBasicMaterial({ color: 0xe4ebf4 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -8;
  envScene.add(ground);
  const env = pm.fromScene(envScene, 0.02).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.6;
  scene.fog = new THREE.FogExp2(fog, fogDensity);
  pm.dispose();
  scene.add(sky);
  return { sky, env };
}

export function makeLights(scene, quality) {
  const hemi = new THREE.HemisphereLight(0xbfd6ff, 0xf4f1ea, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
  sun.castShadow = true;
  const sz = { low: 1024, medium: 2048, high: 2048, ultra: 4096 }[quality] || 2048;
  sun.shadow.mapSize.set(sz, sz);
  const r = { low: 36, medium: 56, high: 66, ultra: 100 }[quality] || 60;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 700 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  SHADE.r.value = r;
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), P = new THREE.Vector3(), texel = 2 * r / sz;
  return { hemi, sun, follow(p) {
    // move the shadow window in whole texels, so shadow edges don't crawl as the rider moves
    X.set(0, 1, 0).cross(SUN_DIR).normalize(); Y.crossVectors(SUN_DIR, X);
    const a = p.dot(X), b = p.dot(Y);
    P.copy(p).addScaledVector(X, Math.round(a / texel) * texel - a).addScaledVector(Y, Math.round(b / texel) * texel - b);
    sun.position.copy(P).addScaledVector(SUN_DIR, 350); sun.target.position.copy(P);
    SHADE.c.value.copy(p);
  } };
}

// ------------------------------------------------------------------ backdrop
// The horizon is the photoreal skyline (skyline.js); close by, basalt crags and boulders stand on the steep ground.
export const ROCKS = []; // { x, z, r2 }: the forest keeps clear of the crags
const glb = n => new GLTFLoader().loadAsync(`models/${n}.glb?v=16`).catch(e => { console.warn(n, e); return null; });
export const backdropReady = Promise.all([skylineReady, glb('basalt')]);

function farMaterial(m, { env = 0.35, rough = 0.9 } = {}) {
  m.envMapIntensity = env; m.roughness = Math.max(m.roughness, rough); m.metalness = 0;
  if (m.normalScale) m.normalScale.set(1.4, 1.4);
  return m;
}

export async function buildBackdrop(scene, quality) {
  const [, basalt] = await backdropReady;
  const skyline = makeSkyline(scene);
  const crags = basalt ? buildCrags(scene, basalt.scene, quality) : null;
  return { skyline, crags, place: cam => placeSkyline(skyline, cam) };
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
// tex/branches2.webp, two spruce branches modelled needle by needle with snow clumps and rendered top-down in Cycles,
// with a bark strip along the bottom for the trunk. Far away the light procedural cones stay (same outline).
const NEAR = { geos: null, mat: null };
export const treesReady = Promise.all([
  new GLTFLoader().loadAsync('models/trees.glb?v=16'),
  new THREE.TextureLoader().loadAsync('tex/branches2.webp?v=16'),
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

// ------------------------------------------------------------------ photo trees
// All but the closest trees are photographed spruces (tex/treecards.webp, four snow-laden trees cut out of a picture made
// with Higgsfield): one upright card each that turns to face the camera, lit as if it were round. Two triangles a tree, so
// the forest can be dense and still cheap. They cast real shadows near the rider, and all of them are painted into the
// ground's shade map (terrain.js SHADE) for the long shadows farther off.
const CARD_H = 10.6;  // metres, for a tree of scale 1
const CARDS = { tex: null };
export const cardsReady = new THREE.TextureLoader().loadAsync('tex/treecards.webp?v=16').then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; CARDS.tex = t; }).catch(e => console.warn('treecards', e));

function cardMeshes(scene, list, quality, near) {
  const g = new THREE.InstancedBufferGeometry();
  const q = new THREE.PlaneGeometry(1, 1); q.translate(0, 0.5, 0);
  g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('normal', q.attributes.normal); g.setAttribute('uv', q.attributes.uv);
  const T = new Float32Array(list.length * 4), V = new Float32Array(list.length * 3);
  list.forEach((t, i) => { T.set([t.x, t.y, t.z, t.h], i * 4); V.set([t.v, t.w, t.tint], i * 3); });
  g.setAttribute('aT', new THREE.InstancedBufferAttribute(T, 4));
  g.setAttribute('aV', new THREE.InstancedBufferAttribute(V, 3));
  g.instanceCount = list.length;
  const uni = { uNear: { value: near }, uSunDir: { value: SUN_DIR }, uMist: { value: skyHorizon } };
  const head = 'attribute vec4 aT;\nattribute vec3 aV;\nuniform float uNear;\nuniform vec3 uSunDir;\nvarying float vTy;\nvarying float vTint;\nvarying vec3 vCp;\n';
  const uvs = '#include <uv_vertex>\nvMapUv = vec2((0.5 + (uv.x - 0.5) * sign(aV.y) + aV.x) / 4.0, uv.y); vTy = uv.y; vTint = aV.z;';
  const aaAlpha = quality !== 'low';
  const mat = new THREE.MeshLambertMaterial({ map: CARDS.tex, alphaTest: 0.42, alphaToCoverage: aaAlpha, shadowSide: THREE.DoubleSide });
  // small mips thin a cut-out tree to nothing; firm the alpha up with distance to keep its bulk
  const alpha = `#include <map_fragment>
      { vec2 dx = dFdx(vMapUv) * vec2(2048.0, 1024.0), dy = dFdy(vMapUv) * vec2(2048.0, 1024.0);
        float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))); diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + 0.28 * lod)); }`;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + head)
      .replace('#include <uv_vertex>', uvs)
      .replace('#include <beginnormal_vertex>', `vec2 toC = cameraPosition.xz - aT.xz; float dC = max(length(toC), 0.01); toC /= dC;
        vec3 right = vec3(toC.y, 0.0, -toC.x);
        vec3 objectNormal = normalize(right * position.x * 1.5 + vec3(toC.x, 0.0, toC.y) * 0.3 + vec3(0.0, 0.8, 0.0));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = aT.xyz + right * position.x * abs(aV.y) + vec3(0.0, position.y * aT.w, 0.0);\n if (dC < uNear) transformed = vec3(0.0, -1e5, 0.0);\n vCp = aT.xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTy;\nvarying float vTint;\nvarying vec3 vCp;\nuniform vec3 uMist;')
      .replace('#include <fog_fragment>', '#include <fog_fragment>\n' + MIST_GLSL('vCp'))
      .replace('#include <map_fragment>', alpha + `
        diffuseColor.rgb *= (0.62 + 0.38 * smoothstep(0.0, 0.45, vTy)) * vTint;
        // brighter snow on the boughs, and rime that whitens the whole tree a little; far off the two blur together
        float sn = smoothstep(0.16, 0.5, diffuseColor.g);
        diffuseColor.rgb = mix(diffuseColor.rgb * 1.12, vec3(0.95, 0.97, 1.0), 0.7 * sn);
        { vec2 fx = fwidth(vMapUv) * vec2(2048.0, 1024.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.41, 0.45), 0.3 * smoothstep(6.0, 28.0, max(fx.x, fx.y))); }`);
  };
  mat.customProgramCacheKey = () => 'fonn-cards';
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.matrixAutoUpdate = false;
  // shadows: the same card turned to face the sun
  const dep = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: CARDS.tex, alphaTest: 0.4, side: THREE.DoubleSide });
  dep.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + head)
      .replace('#include <uv_vertex>', uvs)
      .replace('#include <begin_vertex>', 'vec2 sd = normalize(uSunDir.xz); vec3 transformed = aT.xyz + vec3(sd.y, 0.0, -sd.x) * position.x * abs(aV.y) + vec3(0.0, position.y * aT.w, 0.0);');
  };
  dep.customProgramCacheKey = () => 'fonn-cards-depth';
  m.customDepthMaterial = dep;
  m.castShadow = true;
  scene.add(m);
  return m;
}

/** paint every tree's long shadow (for a low sun from the rider's left) and the dim ground under it into one map */
function paintShade(list, quality) {
  const W = quality === 'low' ? 1536 : 2304, H = Math.round(W * (AREA.z1 - AREA.z0) / (AREA.x1 - AREA.x0)), k = W / (AREA.x1 - AREA.x0);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const sx = -0.94, sz = -0.34; // the way the shadows fall
  for (const t of list) {
    const x = (t.x - AREA.x0) * k, y = (t.z - AREA.z0) * k, w = Math.abs(t.w) * 0.36 * k, L = t.h * 2.15 * k;
    g.fillStyle = 'rgba(255,0,0,0.92)';
    g.beginPath(); g.moveTo(x - sz * w, y + sx * w); g.lineTo(x + sx * L, y + sz * L); g.lineTo(x + sz * w, y - sx * w); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,150,0,0.5)';
    g.beginPath(); g.arc(x, y, w * 1.5, 0, 6.3); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4;
  SHADE.map.value = t;
  SHADE.house = (x, z, r) => {
    const X = (x - AREA.x0) * k, Y = (z - AREA.z0) * k, w = r * 0.85 * k, L = 11 * k;
    g.fillStyle = 'rgba(255,0,0,0.9)'; g.beginPath(); g.moveTo(X, Y - w); g.lineTo(X + sx * L, Y - w * 0.4 + sz * L); g.lineTo(X + sx * L, Y + w * 0.4 + sz * L); g.lineTo(X, Y + w); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,170,0,0.8)'; g.fillRect(X - w * 1.25, Y - w * 1.25, w * 2.5, w * 2.5);
    t.needsUpdate = true;
  };
}

export function buildForest(scene, quality, grid) {
  const count = { low: 7500, medium: 12000, high: 17000, ultra: 22000 }[quality] || 14000;
  const outerN = { low: 3500, medium: 6000, high: 9000, ultra: 12000 }[quality] || 6000;
  const r = rng(1234);
  // only the trees right beside the rider are the full branch-by-branch model
  const near = { low: 16, medium: 24, high: 30, ultra: 40 }[quality] || 26;
  const cards = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const liftClear = (x, z) => PARKS.some(pk => Math.abs(x - liftLineX(pk)) < 9 && z > pk.z0 - 25 && z < pk.z1 + 25);
  const cells = new Map(), CELL = 32;
  const plant = (x, z, y, sc, solid) => {
    const v = r() < 0.4 ? 1 : 0, h = CARD_H * sc * (0.95 + r() * 0.35);
    const t = { x, z, y: y - 0.09 * h, h, w: h * (0.5 + r() * 0.1) * (r() < 0.5 ? -1 : 1), v: Math.floor(r() * 4), tint: 0.9 + r() * 0.2, gv: v, e: null };
    cards.push(t);
    if (!solid) return;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28);
    const hs = h / CARD_H; s.set(hs, hs, hs);
    t.e = m.compose(p.set(x, y - 0.3, z), q, s).elements.slice();
    grid.add(x, z, 0.55 * sc);
    const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    (cells.get(key) || cells.set(key, []).get(key)).push(t);
  };
  const free = (x, z) => {
    const pa = parkAt(x, z);
    if (pa && Math.abs(pa.d) < pa.p.hw + (pa.p.id === 'town' && pa.s > 110 ? 26 : 5.5)) return false; // the town run has houses down both sides
    if (liftClear(x, z) || inTown(x, z)) return false;
    if (Math.abs(x) < 26 && z < 140) return false;
    if (ROCKS.length && ROCKS.some(k => (x - k.x) ** 2 + (z - k.z) ** 2 < k.r2)) return false;
    const e = 1.2;
    return Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e) < 0.9;
  };
  const clumpAt = (x, z) => Math.sin(x * 0.013 + Math.sin(z * 0.011) * 2) * Math.cos(z * 0.009 - x * 0.004) + 0.5 * Math.sin(x * 0.05 + 1.3) * Math.sin(z * 0.041 + x * 0.02);
  let n = 0;
  // a belt of trees down both sides of every run, in groups with gaps you can see the valley through
  const belt = Math.round(count * 0.42), Ltot = PARKS.reduce((a, pk) => a + pk.L, 0);
  for (const pk of PARKS) for (let i = 0, N = Math.round(belt * pk.L / Ltot); i < N; i++) {
    const z = pk.z0 - 15 + r() * (pk.L + 20), side = r() < 0.5 ? -1 : 1, x = centerX(pk, z) + side * (pk.hw + 6 + 66 * Math.pow(r(), 1.6));
    if (clumpAt(x * 1.7, z * 1.7) < -0.25 || !free(x, z)) continue;
    const y = height(x, z), alt = smooth(560, 800, y);
    if (r() < alt * 0.55) continue;
    plant(x, z, y, (0.85 + r() * r() * 1.05) * (1 - 0.3 * alt), true); n++;
  }
  for (let tries = 0; n < count && tries < count * 8; tries++) {
    const x = lerp(AREA.x0 + 20, AREA.x1 - 20, r()), z = lerp(AREA.z0 + 100, AREA.z1 - 20, r());
    const y = height(x, z);
    // tree line: fewer, smaller trees as the mountain climbs; clumps and open powder fields between them
    const alt = smooth(480, 760, y);
    if (r() < alt * 0.96 || clumpAt(x, z) < -0.3 + alt * 0.5 || !free(x, z)) continue;
    plant(x, z, y, (0.6 + r() * r() * 0.95) * (1 - 0.35 * alt), true);
    n++;
  }
  // the village stands among trees: a few in every garden, and small groves on the open ground between
  for (const h of VILLAGE) for (let i = 0; i < 6; i++) {
    const a = r() * 6.28, d = 10.5 + r() * 11, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
    if (villageGarden(x, z)) plant(x, z, height(x, z), 0.75 + r() * 0.7, true);
  }
  for (let i = 0, k = 0; k < count * 0.05 && i < count; i++) {
    const x = lerp(-440, 640, r()), z = lerp(1945, 2290, r());
    if (clumpAt(x * 1.5, z * 1.5) < 0.35 || !villageGarden(x, z)) continue;
    plant(x, z, height(x, z), 0.7 + r() * r(), true); k++;
  }
  paintShade(cards, quality);
  // the forest goes on past the edge of the resort, down the valley and up its sides
  for (let i = 0, k = 0; k < outerN && i < outerN * 6; i++) {
    const x = lerp(-2100, 2100, r()), z = lerp(-200, 3700, Math.pow(r(), 0.6));
    if (x > AREA.x0 - 10 && x < AREA.x1 + 10 && z < AREA.z1 + 10) continue;
    if (clumpAt(x * 0.6, z * 0.6) < -0.45) continue;
    const y = outerY(x, z);
    if (y < -60 || r() < smooth(380, 620, y)) continue;
    plant(x, z, y, 0.9 + r() * 0.8, false); k++;
  }
  if (CARDS.tex) cardMeshes(scene, cards, quality, near);
  const mat = NEAR.geos ? NEAR.mat : treeMaterial();
  const meshes = [0, 1].map(v => {
    const im = new THREE.InstancedMesh(NEAR.geos ? NEAR.geos[v] : pineGeometry(1, false, v), mat, 260);
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false; im.count = 0;
    scene.add(im);
    return im;
  });
  let lx = 1e9, lz = 1e9;
  const R2 = (near + 5) ** 2;
  const update = (cam, force) => {
    const cx = cam.position.x, cz = cam.position.z;
    if (!force && (cx - lx) ** 2 + (cz - lz) ** 2 < 16) return;
    lx = cx; lz = cz;
    const k = [0, 0], a = Math.ceil((near + 5) / CELL), ci = Math.floor(cx / CELL), cj = Math.floor(cz / CELL);
    for (let i = -a; i <= a; i++) for (let j = -a; j <= a; j++) {
      const c = cells.get((ci + i) + ',' + (cj + j));
      if (c) for (const t of c) if ((t.x - cx) ** 2 + (t.z - cz) ** 2 < R2 && k[t.gv] < 260) meshes[t.gv].instanceMatrix.array.set(t.e, k[t.gv]++ * 16);
    }
    meshes.forEach((im, v) => { im.count = k[v]; im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, Math.max(1, k[v]) * 16); im.instanceMatrix.needsUpdate = true; });
  };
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
  return { meshes, birch, update, near, count: cards.length };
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
  if (typeof document !== 'undefined') return photoTexture('tex/wood.jpg?v=16', { tint: base });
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
  if (color === null && g.attributes.color) return g;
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
    new THREE.MeshStandardMaterial({ map: woodTexture(), normalMap: photoTexture('tex/wood_n.jpg?v=16', { srgb: false }), roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ color: 0x2a2015, emissive: 0xffa24a, emissiveIntensity: 0.9, roughness: 0.3 }),
  ];
}

// ------------------------------------------------------------------ Swiss chalets
// Brown timber chalets the Alpine way: a whitewashed masonry ground floor, dark weathered planks above (cantilevered a
// little), a wide low gable roof with deep eaves under a thick blanket of snow, white-framed windows with painted
// shutters, and a plank balcony across the front gable. Parts go into a Batch by material, so a whole street is four
// draw calls: timber (planks, eaves, purlins, balconies, doors), paint (plaster, frames, shutters, chimneys; vertex
// colours), snow (the roof) and glass. Ridge along local z, front gable facing +z, base at local y = 0.
const PLANK = 2.6; // metres per repeat of the plank texture
let SWISS = null;
export function swissMats() {
  if (SWISS) return SWISS;
  SWISS = {
    timber: new THREE.MeshStandardMaterial({ map: photoTexture('tex/wood.jpg?v=16'), normalMap: photoTexture('tex/wood_n.jpg?v=16', { srgb: false }), vertexColors: true, roughness: 0.86 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    snow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x141a22, emissive: 0xffa24a, emissiveIntensity: 0.03, roughness: 0.08, metalness: 0.3 }),
  };
  return SWISS;
}
/** a box from y0 up, UVs in metres so the planks run level and keep their size on every face */
function plankBox(w, h, d, x = 0, y0 = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const f = (i / 4) | 0; // px nx py ny pz nz
    const su = f < 2 ? d : w, sv = f < 2 ? h : f < 4 ? d : h;
    uv.setXY(i, uv.getX(i) * su / PLANK, (uv.getY(i) * sv + (f < 2 || f > 3 ? y0 : 0)) / PLANK);
  }
  g.translate(x, y0 + h / 2, z);
  return g;
}
const quad = (w, h, x, y, z, ry = 0) => { const g = new THREE.PlaneGeometry(w, h); if (ry) g.rotateY(ry); g.translate(x, y, z); return g; };
const SHUTTERS = ['#3b5a44', '#7a2f25', '#efe9de', '#5a3a26', '#2f4a5e'];
const TONES = ['#ffffff', '#ffe9d2', '#f3d6b8', '#e6d2bd'];

/**
 * add one chalet to a Batch.
 * o: { x, y, z, ry, w (gable width), d (depth along the ridge), he (eaves above y), rise (eaves to ridge), plinth (masonry
 *      storey height, 0 for none), balconies, door, chimney, tone, shutter, plaster, ground(lz) = local snow height at
 *      local z (windows under it are left out), sink (how far the walls go into the ground), seed }
 * The top of the roof snow is he + ROOF_T + rise * (1 - |x| / (w / 2)) above y (terrain.js uses the same for physics).
 */
export function swissChalet(B, o) {
  const r = rng(o.seed || 1);
  const w = o.w, d = o.d, he = o.he, hw = w / 2;
  const rise = o.rise ?? Math.min(2.6, w * 0.19);
  const plinth = Math.min(o.plinth ?? 2.5, he - 0.9);
  const sink = o.sink ?? 1.6, ov = o.ov ?? 1.15, ovf = o.ovf ?? 1.35;
  const tone = o.tone || TONES[(r() * TONES.length) | 0];
  const shutter = o.shutter || SHUTTERS[(r() * SHUTTERS.length) | 0];
  const plaster = o.plaster || (r() < 0.75 ? '#ebe6dc' : '#d9d2c4');
  const gl = (x, z) => (o.ground ? o.ground(x, z) : 0);
  const M = new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y, o.z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, o.ry || 0), new THREE.Vector3(1, 1, 1));
  const add = (key, g, color) => B.add(key, g, M, color);
  const cant = plinth > 0 ? 0.09 : 0; // the timber storeys stand out a little over the masonry
  // walls
  if (plinth > 0) add('paint', plankBox(w, plinth + sink, d, 0, -sink, 0), plaster);
  const t0 = plinth > 0 ? plinth : -sink;
  add('timber', plankBox(w + 2 * cant, he - t0, d + 2 * cant, 0, t0, 0), tone);
  // gable triangles up to the underside of the roof
  const gz = d / 2 + cant, gt = he + 0.07 + rise;
  const tri = new THREE.BufferGeometry();
  const P = [-hw - cant, he, gz, hw + cant, he, gz, 0, gt, gz, hw + cant, he, -gz, -hw - cant, he, -gz, 0, gt, -gz];
  tri.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute(P.flatMap((v, i) => (i % 3 === 0 ? [v / PLANK] : i % 3 === 1 ? [v / PLANK] : [])), 2));
  tri.computeVertexNormals();
  add('timber', tri, tone);
  // roof: a plank slab, a thick layer of snow on it, a rounded snow ridge and snow lips along the eaves
  const p = rise / hw, ang = Math.atan(p), L = (hw + ov) * Math.sqrt(1 + p * p), dz = d + 2 * ovf, top = he + 0.3 + rise;
  for (const side of [1, -1]) {
    for (const [key, t, y0, col, inset] of [['timber', 0.22, -0.22, '#d9c4aa', 0], ['snow', 0.27, 0, '#f6f9fc', 0.05]]) {
      const g = plankBox(L + 0.12 - inset, t, dz - 2 * inset, (L + 0.12 - inset) / 2 - 0.12, y0, 0);
      g.rotateZ(-ang);
      if (side < 0) g.rotateY(Math.PI);
      g.translate(0, top, 0);
      add(key, g, col);
    }
    const lip = new THREE.CylinderGeometry(0.15, 0.15, dz - 0.1, 7);
    lip.rotateX(Math.PI / 2);
    lip.scale(1, 0.8, 1);
    lip.translate(side * (hw + ov - 0.1), top - (hw + ov) * p + 0.16, 0);
    add('snow', lip, '#f6f9fc');
    // purlins under the eaves, showing at the gables
    for (const k of [0.5, 1, (hw + ov - 0.2) / hw]) {
      const x = side * hw * k;
      add('timber', plankBox(0.16, 0.2, dz - 0.05, x, top - hw * k * p - 0.24 - 0.2, 0), '#c9b296');
    }
  }
  add('timber', plankBox(0.2, 0.24, dz - 0.05, 0, top - 0.24 - 0.24, 0), '#c9b296');
  const cap = new THREE.CylinderGeometry(0.27, 0.27, dz, 8);
  cap.rotateX(Math.PI / 2); cap.scale(1, 0.55, 1); cap.translate(0, top + 0.22, 0);
  add('snow', cap, '#f6f9fc');
  // windows: white frames, a cross bar, painted shutters
  const win = (x, y, z, ry, wall) => {
    const parts = [
      ['paint', quad(1.12, 1.42, 0, 0, 0), '#efe9de'],
      ['glass', quad(0.9, 1.18, 0, 0, 0.012), '#ffffff'],
      ['paint', quad(0.06, 1.18, 0, 0, 0.022), '#efe9de'],
      ['paint', quad(0.9, 0.06, 0, 0.12, 0.022), '#efe9de'],
    ];
    if (shutter) for (const sx of [-1, 1]) parts.push(['paint', quad(0.52, 1.42, sx * 0.86, 0, 0.03), shutter]);
    for (const [key, g, col] of parts) { g.rotateY(ry); g.translate(x, y, z); add(key, g, col); }
  };
  const floorsY = [];
  for (let y = 0.95; y + 1.35 < he - 0.2; y += 2.7) floorsY.push(y + 0.71);
  const ws = (len, gap) => { const n = Math.max(1, Math.floor((len - 1.0) / gap)); return Array.from({ length: n }, (_, i) => -len / 2 + (i + 0.5) * len / n); };
  for (const y of floorsY) {
    const out = y < plinth ? 0.02 : cant + 0.02;
    const yb = y - 0.71 - 0.2; // a window shows if its sill is above the snow
    for (const z of ws(d, 2.6)) {
      if (yb > gl(hw, z)) win(hw + out, y, z, Math.PI / 2);
      if (yb > gl(-hw, z)) win(-hw - out, y, z, -Math.PI / 2);
    }
    for (const x of ws(w, 2.4)) {
      if (o.door !== false && y < 2 && Math.abs(x) < 1.2) continue; // the door goes here
      if (yb > gl(x, d / 2)) win(x, y, d / 2 + out, 0);
      if (yb > gl(x, -d / 2) && r() < 0.7) win(x, y, -d / 2 - out, Math.PI);
    }
  }
  // a small window high in each gable
  if (rise > 1.4) { win(0, he + rise * 0.42, gz + 0.02, 0); win(0, he + rise * 0.42, -gz - 0.02, Math.PI); }
  // front door with a plank canopy
  if (o.door !== false && gl(0, d / 2) < 0.3) {
    add('timber', plankBox(1.15, 2.15, 0.14, 0, 0, d / 2), '#a8865f');
    add('paint', plankBox(1.4, 2.3, 0.06, 0, 0, d / 2 - 0.02), '#efe9de');
  }
  // balconies across the front gable
  const nb = o.balconies ?? 1;
  for (let k = 1; k <= nb; k++) {
    const y = k * 2.7 - 0.1;
    if (y + 1.0 > he - 0.1 || y < gl(0, d / 2) + 0.4) continue;
    const bw = Math.min(w - 0.6, 9), bd = 1.3, z0 = d / 2 + cant;
    add('timber', plankBox(bw, 0.14, bd, 0, y, z0 + bd / 2), '#d9c4aa');
    add('timber', plankBox(bw, 0.92, 0.07, 0, y + 0.14, z0 + bd - 0.04), '#f0dcc2');
    for (const sx of [-1, 1]) {
      add('timber', plankBox(0.07, 0.92, bd, sx * (bw / 2 - 0.035), y + 0.14, z0 + bd / 2), '#f0dcc2');
      add('timber', plankBox(0.14, 0.36, bd - 0.1, sx * bw * 0.36, y - 0.36, z0 + bd / 2), '#c9b296');
    }
    add('timber', plankBox(bw + 0.08, 0.07, 0.16, 0, y + 1.06, z0 + bd - 0.04), '#c9b296');
    if (o.sign) o.sign(new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().makeTranslation(0, y + 0.6, z0 + bd + 0.01)), bw);
    o.sign = null;
  }
  if (o.sign) o.sign(new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().makeTranslation(0, 3.0, d / 2 + cant + 0.03)), Math.min(w - 1, 5));
  // chimney
  if (o.chimney !== false) {
    const cx = hw * 0.45 * (r() < 0.5 ? -1 : 1), cz = -d * 0.18, ch = top + 1.1 - hw * 0.45 * p;
    add('paint', plankBox(0.7, ch - he, 0.7, cx, he, cz), plaster);
    add('snow', plankBox(0.86, 0.16, 0.86, cx, ch, cz), '#f6f9fc');
  }
}

const KINDS = [[9, 8, 5.9, 2], [12, 10, 8.6, 2], [7.5, 7, 3.6, 0], [10, 13, 5.9, 1]]; // w, d, eaves, balconies
/** where the chalets of the village stand (the main street has its own, town.js) */
const VILLAGE = (() => {
  const r = rng(99), out = [];
  for (let i = 0; i < 46; i++) {
    const x = lerp(-420, 420, r()), z = lerp(1985, 2210, r());
    const gi = (r() * 4) | 0, ry = Math.round(r() * 3) * Math.PI / 2 + (r() - 0.5) * 0.2;
    if (Math.abs(x) < 40 && z < 2080) continue; // the plaza at the bottom of the runs
    if (x > 120 && x < 560 && z > 2030 && z < 2145) continue; // the main street
    if (PARKS.some(pk => Math.abs(x - liftLineX(pk)) < 14 && z < pk.z1 + 30)) continue;
    const pa = parkAt(x, z); if (pa && pa.w > 0.1) continue;
    out.push({ x, z, ry, k: gi % KINDS.length, seed: i + 7 });
  }
  return out;
})();
/** open ground in the village where a tree can stand: off the runs and lifts, clear of houses, plaza and main street */
function villageGarden(x, z) {
  if (z < 1945 || (Math.abs(x) < 60 && z < 2095) || (x > 95 && x < 585 && z > 2015 && z < 2160)) return false;
  if (PARKS.some(pk => (Math.abs(x - liftLineX(pk)) < 11 && z < pk.z1 + 32) || (Math.abs(x - centerX(pk, pk.z1)) < pk.hw + 12 && z < pk.z1 + 75 && z > pk.z0))) return false;
  return !VILLAGE.some(h => (x - h.x) ** 2 + (z - h.z) ** 2 < 100);
}

export function buildVillage(scene, grid) {
  // every chalet merged into one mesh per material: four draw calls for the whole village
  const B = new Batch();
  for (const { x, z, ry, k, seed } of VILLAGE) {
    const [w, d, he, bal] = KINDS[k];
    const y = Math.min(natural(x - w / 2, z - d / 2), natural(x + w / 2, z - d / 2), natural(x - w / 2, z + d / 2), natural(x + w / 2, z + d / 2)) - 0.15;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    swissChalet(B, { x, y, z, ry, w, d, he, balconies: bal, plinth: he < 4 ? 0 : 2.5, sink: 2.4, seed,
      ground: (lx, lz) => natural(x + lx * cs + lz * sn, z - lx * sn + lz * cs) - y });
    grid.add(x, z, 6.5);
    if (SHADE.house) SHADE.house(x, z, 6);
  }
  const group = B.build(swissMats());
  group.name = 'village';
  scene.add(group);
  return group;
}

// ------------------------------------------------------------------ park furniture
function kickerMesh(p, f, mat, dyeMat, knuckle = true) {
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
      pos.push(x, y, z); groom.push(1, d);
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < nd; j++) {
    const a = i * (nd + 1) + j, b = a + 1, c = a + nd + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('groom', new THREE.Float32BufferAttribute(groom, 2));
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
  // and down both edges of the take-off, so its shape reads from far up the run
  const ep = [], ei = [], en = 14;
  for (const sd of [-1, 1]) for (let i = 0; i <= en; i++) {
    const s = f.s + f.L * (0.12 + 0.88 * i / en) - 0.01, d0 = f.d + sd * (f.W / 2 - 0.22), z = p.z0 + s;
    for (const o of [-0.13, 0.13]) ep.push(cx0 + d0 + o, profile(p, s) + kickerHeight(f, s, d0 + o) + 0.03, z);
    if (i < en) { const k = ep.length / 3 - 2; ei.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3)); eg.setIndex(ei); eg.computeVertexNormals();
  grp.add(new THREE.Mesh(eg, dyeMat));
  if (!knuckle) return grp;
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
    if (R.type === 'roof') continue; // chalet ridges are drawn with their houses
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

/** the chalets in a run (roof jumps) and the rows of chalets down both sides of it, merged in stretches */
function runChalets(p, grid) {
  const chunks = new Map();
  const B = s => { const k = Math.floor(s / 200); let b = chunks.get(k); if (!b) chunks.set(k, b = new Batch()); return b; };
  // houses standing in the run: level, so they show more wall downhill. Their roofs are what the physics rides on.
  let seed = 300;
  for (const f of p.feats) {
    if (f.type !== 'chalet') continue;
    const x = centerX(p, p.z0 + f.hs) + f.d, zc = p.z0 + f.hs + f.len / 2;
    swissChalet(B(f.s), {
      x, y: f.yBase, z: zc, ry: 0, w: f.w, d: f.len, he: f.yEave - f.yBase, rise: f.rise, plinth: 2.4,
      balconies: 0, door: false, chimney: f.w > 7.5, sink: 0.6, seed: seed++,
      ground: (lx, lz) => height(x + lx, zc + lz, false) - f.yBase, // the snow, with the landing drift
    });
  }
  // two rows down the lower part of the run, behind the netting, gables to the piste. The drag lift side keeps clear of the track.
  const lx = liftLineX(p), R = rng(808);
  for (const side of [-1, 1]) {
    let s = 120 + R() * 8;
    while (s < p.L - 14) {
      const w = 8 + R() * 3, d = 8.5 + R() * 3, z = p.z0 + s + w / 2;
      const c = centerX(p, z);
      let x = c + side * (p.hw + FENCE + 3.2 + d / 2);
      const nearLift = Math.abs(x - lx) < d / 2 + 4;
      if (!nearLift) {
        // the front door sits on the snow; the walls go deep enough for the slope across the house
        const y = height(x - side * d / 2, z, false) - 0.05, ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        const cs = Math.cos(ry), sn = Math.sin(ry);
        const big = R() < 0.35;
        swissChalet(B(s), { x, y, z, ry, w, d, he: big ? 8.6 : 5.9, balconies: big ? 2 : 1, sink: 3.2, seed: seed++,
          ground: (lx, lz) => height(x + lx * cs + lz * sn, z - lx * sn + lz * cs, false) - y });
        if (grid) grid.add(x, z, Math.max(w, d) * 0.55);
      }
      s += w + 5 + R() * 9;
    }
  }
  const group = new THREE.Group();
  group.name = 'runChalets';
  for (const b of chunks.values()) group.add(b.build(swissMats()));
  return group;
}

export function buildParks(scene, grid) {
  const snowMat = makeSnowMaterial();
  const group = new THREE.Group();
  for (const p of PARKS) {
    const dye = new THREE.MeshStandardMaterial({ color: p.id === 'pipe' ? '#3aa0ff' : '#2f7dd1', roughness: 0.8, transparent: true, opacity: 0.75 });
    for (const f of p.feats) if (f.type === 'kick') group.add(kickerMesh(p, f, snowMat, dye));
    for (const f of p.feats) if (f.type === 'chalet') group.add(kickerMesh(p, f, snowMat, dye, false));
    if (p.feats.some(f => f.type === 'chalet')) group.add(runChalets(p, grid));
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
      const hide = (skip && skip(i)) || (this.npc && this.npc[i] && u < this.len);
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
  const H = 1.0, GAP = 5;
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
        if (i % 4 === 0) poles.push([x, y, z]);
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
  // the netting only shows as you come up to it, so from the piste you see trees and valley, not a red wall
  net.material.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vNd;').replace('#include <project_vertex>', '#include <project_vertex>\nvNd = length(mvPosition.xyz);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vNd;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) < smoothstep(14.0, 30.0, vNd)) discard;');
  };
  scene.add(net);
  const pg = new THREE.CylinderGeometry(0.03, 0.035, H + 0.75, 6);
  pg.translate(0, (H + 0.75) / 2, 0);
  const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: 0xe8661c }), poles.length);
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
