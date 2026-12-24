// The rider: a skier built from shaped pieces (puffy jacket, baggy pants, helmet, goggles, twin-tip skis, poles),
// posed every frame with two-bone IK so feet stay in the bindings and hands reach the grips or grab the skis.
// Root space: origin on the snow between the skis, +z = ski tips, +y = up, +x = the rider's left.
import * as THREE from 'three';
import { clamp, lerp, damp, smooth } from './util.js?v=15';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { RiderBodyV2, RiderBodyV3, recolour, dye } from './rider_rig.js?v=15';

const Y = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const m4 = new THREE.Matrix4();

/** set lite = true before building riders on low-power devices */
export const SKIER_OPTS = { lite: false };

export const DEFAULT_LOOK = {
  skin: '#c98d68',
  who: 0, // 0 = the man, 1 = the woman
  jacket: { color: '#2f2d2b', color2: '#c4511f', style: 'band' },
  pants: { color: '#c4511f', style: 'baggy' },
  helmet: { color: '#1c1e22', style: 'helmet' },
  goggles: { frame: '#16181c', lens: 'blue' },
  gloves: { color: '#15171b' },
  skis: { top: '#e8402e', base: '#16181c', accent: '#ffffff', pattern: 'stripe', label: 'FÖNN' },
  poles: { color: '#b9c0c9' },
};

// ------------------------------------------------------------------ the Blender kit
// models/rider.glb holds the clothes and gear modelled in Blender (fonn/blender/rider.py): the parka with drape folds,
// baggy pants that stack over the boots, gloved fists, ski boots with buckles, a vented helmet, goggles with a nose cut,
// skis and board with sidewalls, bindings, grips and baskets. Each piece sits in the same local space as the procedural
// shape it replaces and carries baked ambient occlusion in its vertex colours. If it fails to load, the procedural shapes stay.
let KIT = null;
const kitV1 = new GLTFLoader().loadAsync('models/rider.glb?v=15').then(gl => {
  KIT = {};
  gl.scene.updateMatrixWorld(true);
  for (const node of gl.scene.children) {
    const meshes = [];
    node.traverse(o => { if (o.isMesh) meshes.push(o); });
    const gs = meshes.map(m => {
      const g = floatGeometry(m.geometry);
      g.applyMatrix4(m.matrixWorld);
      // glTF counts UVs from the top of the image; the rider's textures (ski skins, fabric) count from the bottom
      const uv = g.attributes.uv;
      if (uv) for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      if (!g.attributes.color) whiteColor(g);
      return g;
    });
    const g = gs.length > 1 ? mergeGeometries(gs, true) : gs[0];
    if (g) { g.computeBoundingSphere(); KIT[node.name] = g; }
  }
}).catch(e => { console.warn('rider kit', e); KIT = null; });
// Fönn v2: the parka and baggy pants as one skinned cloth each (fonn 2.0 Blender export), posed from the same IK joints.
// Recolour masks: jacket R = chest and sleeve band, G = dark trim, B = crease shading. If it fails, the v1 pieces stay.
let V2 = null;
const loadV2 = () => Promise.all([
  new GLTFLoader().loadAsync('models/rider_v2.glb?v=15'),
  new THREE.TextureLoader().loadAsync('models/rider_jacket_mask.jpg?v=15'),
  new THREE.TextureLoader().loadAsync('models/rider_pants_mask.jpg?v=15'),
]).then(([gl, mj, mp]) => { V2 = { scene: gl.scene, mj, mp }; }).catch(e => { console.warn('rider v2', e); V2 = null; });
// Fönn v3: photoreal riders. models/rider/ holds three outfits (jacket + pants with boots, skinned), two heads and the headgear, made from
// Higgsfield pictures; the -lo files are lighter copies for tablets. The parka loads with the game, the other outfits when somebody wears them.
const V3 = { bodies: {}, wait: {}, heads: null, gear: null };
const loadGL = name => Promise.resolve().then(() => new GLTFLoader().loadAsync(`models/rider/${name}${SKIER_OPTS.lite ? '-lo' : ''}.glb?v=15`)).then(gl => gl.scene);
/** jacket style / pants style -> outfit file */
const JACKET3 = { band: 'band', shell: 'shell', plain: 'shell', puffy: 'puffy' };
const jacketBody = L => JACKET3[L.jacket.style] || 'band', pantsBody = L => L.pants.style === 'slim' ? 'shell' : 'band';
function loadBody(name) {
  return V3.wait[name] ||= loadGL(name).then(sc => {
    const rider = sc.getObjectByName('rider') || sc;
    V3.bodies[name] = { scene: sc, joints: rider.userData.joints };
  }).catch(e => { console.warn('rider outfit', name, e); delete V3.wait[name]; });
}
const v3Body = Promise.all([loadBody('band'), loadGL('heads'), loadGL('gear')]).then(([, heads, gear]) => {
  const pick = (sc, name) => { const m = sc.getObjectByName(name); m.updateWorldMatrix(true, false); const g = floatGeometry(m.geometry); g.applyMatrix4(m.matrixWorld); return { g, mat: m.material }; };
  const H = {};
  for (const h of ['headM', 'headW']) {
    const { g, mat } = pick(heads, h), { _tuck, _tnor } = g.attributes;
    // riders wear the shape with the hair pressed flat under the hat and the lower face as a cloth ski mask
    if (_tnor) { g.setAttribute('position', _tuck); g.setAttribute('normal', _tnor); g.deleteAttribute('_tuck'); g.deleteAttribute('_tnor'); }
    H[h] = { geo: g, mat };
  }
  const helmet = pick(gear, 'helmet'), beanie = pick(gear, 'beanie'), frame = pick(gear, 'gogFrame'), lens = pick(gear, 'gogLens');
  const strap = n => mergeGeometries([frame.g, pick(gear, n).g]);
  V3.gear = { helmet, beanie, frameH: strap('strapH'), frameB: strap('strapB'), frameMat: frame.mat, lens: lens.g };
  V3.heads = H;
}).catch(e => { console.warn('rider v3', e); V3.heads = null; }).then(() => { if (!V3.heads || !V3.bodies.band) { V3.heads = null; return loadV2(); } });
export const kitReady = Promise.all([kitV1, v3Body]);
/** resolves when the outfit this look needs is loaded (until then the rider wears the parka's cut in the same colours) */
export const lookReady = L => kitReady.then(() => V3.heads && Promise.all([loadBody(jacketBody(L)), loadBody(pantsBody(L))]));
/** quantized glTF attributes back to plain floats, so transforms and the custom shaders work on them */
export function floatGeometry(src) {
  const g = src.clone();
  for (const k of Object.keys(g.attributes)) if (!(g.attributes[k].array instanceof Float32Array)) g.setAttribute(k, deq(g.attributes[k]));
  return g;
}
function deq(a) {
  const n = a.count, s = a.itemSize, out = new Float32Array(n * s);
  for (let i = 0; i < n; i++) for (let k = 0; k < s; k++) out[i * s + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, s);
}
const kitLoaded = () => !!KIT;
function whiteColor(g) {
  if (g.attributes.color) return g;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
}

// ------------------------------------------------------------------ the face
// One sculpted mesh (one draw call): jaw and chin, cheekbones, a nose with nostrils, lips, ears, painted with vertex colours
// (cold-flushed cheeks, darker lips, shadowed nostrils). The goggles cover the eyes, as on the hill.
function faceGeometry() {
  const g = new THREE.SphereGeometry(0.1, 64, 48);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const gs = (a, b, sa, sb) => Math.exp(-(a * a) / (sa * sa) - (b * b) / (sb * sb));
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const front = clamp(z / 0.1, 0, 1) ** 1.5; // 1 at the face, 0 at the sides
    const low = clamp(-y / 0.1, 0, 1);
    // jaw: squarer lower face, flatter sides, chin forward
    x *= 1 - 0.14 * low;
    z *= 1 - 0.1 * low * (1 - front);
    z += 0.01 * low * front;
    z += 0.012 * gs(x, y + 0.082, 0.026, 0.016) * front; // chin
    z += 0.008 * (gs(x - 0.042, y + 0.015, 0.02, 0.016) + gs(x + 0.042, y + 0.015, 0.02, 0.016)) * front; // cheekbones
    const ax0 = Math.abs(x);
    z += 0.007 * gs(ax0 - 0.03, y - 0.044, 0.026, 0.009) * front; // brow ridge
    z -= 0.005 * gs(ax0 - 0.032, y - 0.018, 0.017, 0.012) * front; // eye sockets
    // nose: a ridge from under the goggles widening to a rounded tip, with nostril wings
    const ny = y + 0.012;
    z += 0.03 * gs(x, ny, 0.008 + Math.max(0, -ny) * 0.3, 0.03) * front * (ny < 0.02 ? 1 : 0.6);
    z += 0.008 * gs(x, y + 0.036, 0.009, 0.007) * front; // tip
    z += 0.009 * (gs(x - 0.013, y + 0.038, 0.007, 0.006) + gs(x + 0.013, y + 0.038, 0.007, 0.006)) * front; // wings
    z -= 0.004 * gs(x, y + 0.046, 0.016, 0.003) * front; // under the nose
    // lips: upper and lower, with the mouth line between
    const upper = gs(x, y + 0.054, 0.02, 0.005) * front, lower = gs(x, y + 0.066, 0.018, 0.006) * front;
    z += 0.006 * upper + 0.007 * lower;
    const mouth = gs(x, y + 0.06, 0.019, 0.0016) * front;
    z -= 0.004 * mouth;
    z -= 0.005 * gs(x, y + 0.074, 0.02, 0.004) * front; // under the lip
    // ears
    const ear = gs(Math.abs(x) - 0.09, y + 0.005, 0.014, 0.028) * (1 - front);
    x += Math.sign(x) * 0.014 * ear;
    p.setXYZ(i, x * 0.92, y * 1.08, z);
    // colours: wind-flushed cheeks and nose, darker lips, shadowed nostrils and mouth, a hint of stubble
    const lip = upper + lower;
    const cheek = gs(Math.abs(x) - 0.045, y + 0.022, 0.024, 0.02) * front + 0.6 * gs(x, y + 0.033, 0.012, 0.01) * front;
    const nostril = (gs(x - 0.01, y + 0.043, 0.004, 0.0028) + gs(x + 0.01, y + 0.043, 0.004, 0.0028)) * front;
    const stubble = clamp((-y - 0.045) / 0.03, 0, 1) * front * (1 - Math.min(1, lip * 1.5));
    const brow = gs(Math.abs(x) - 0.031 + (y - 0.046) * 0.2, y - 0.047, 0.017, 0.0032) * front;
    const lid = gs(Math.abs(x) - 0.032, y - 0.018, 0.019, 0.014) * front;
    // painted-in form shadows (cheap ambient occlusion): beside the nose, smile lines, under the lip, under the jaw, the sides
    const ax = Math.abs(x);
    const ao = 0.16 * gs(ax - 0.017, y + 0.022, 0.006, 0.02) * front
      + 0.1 * gs(ax - (0.022 + Math.max(0, -y - 0.04) * 0.5), y + 0.052, 0.005, 0.014) * front
      + 0.14 * gs(x, y + 0.075, 0.02, 0.004) * front
      + 0.25 * clamp((-y - 0.083) / 0.015, 0, 1)
      + 0.1 * (1 - front) * (1 - clamp(y / 0.05, 0, 1));
    let r = 1 - ao - 0.02 * cheek - 0.55 * nostril - 0.2 * lip - 0.6 * mouth - 0.12 * stubble - 0.72 * brow - 0.12 * lid;
    let gg = 1 - ao - 0.17 * cheek - 0.62 * nostril - 0.45 * lip - 0.65 * mouth - 0.12 * stubble - 0.76 * brow - 0.16 * lid;
    let bb = 1 - ao - 0.15 * cheek - 0.62 * nostril - 0.38 * lip - 0.65 * mouth - 0.1 * stubble - 0.78 * brow - 0.15 * lid;
    col[i * 3] = clamp(r, 0, 1); col[i * 3 + 1] = clamp(gg, 0, 1); col[i * 3 + 2] = clamp(bb, 0, 1);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** helmets and beanies stop at the brow at the front (the goggles fill the gap on the hill) */
function faceOpening(g, front) {
  const p = g.attributes.position, brim = 0.056;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const f = smooth(0.45, 0.8, z / front) * smooth(-0.9, -0.55, -Math.abs(x) / front);
    if (y < brim && f > 0) p.setY(i, lerp(y, brim - (brim - y) * 0.06, f));
  }
  g.computeVertexNormals();
  return g;
}
/** eyeballs, irises and pupils: one mesh, seen when the goggles are pushed up in town */
function eyesGeometry() {
  const parts = [];
  for (const sx of [-1, 1]) {
    const cx = sx * 0.0292, cy = 0.0195, cz = 0.0782;
    const ball = new THREE.SphereGeometry(0.012, 14, 10); ball.translate(cx, cy, cz);
    const iris = new THREE.SphereGeometry(0.0058, 12, 8); iris.scale(1, 1, 0.45); iris.translate(cx, cy - 0.0008, cz + 0.0104);
    const pupil = new THREE.SphereGeometry(0.0026, 10, 6); pupil.scale(1, 1, 0.45); pupil.translate(cx, cy - 0.0008, cz + 0.0114);
    parts.push([ball, '#eee9e2'], [iris, '#3d6e8f'], [pupil, '#0b0c0e']);
  }
  return mergeGeometries(parts.map(([g, c]) => {
    g = g.toNonIndexed();
    const n = g.attributes.position.count, col = new Float32Array(n * 3), cc = new THREE.Color(c);
    for (let i = 0; i < n; i++) { col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }));
}

// ------------------------------------------------------------------ geometry helpers
function lathe(points, seg = 18) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y)), seg);
  g.computeVertexNormals();
  return g;
}

/** a limb along +y from 0 to len, with puffy baffles */
function puffyLimb(len, r0, r1, baffles = 0, puff = 0, seg = 18, pinch = 0.18) {
  const pts = [[0.0005, -r0 * 0.6]];
  const n = Math.max(10, baffles * 6);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const end = Math.sin(Math.min(1, Math.min(t, 1 - t) * 6 + 0.25) * Math.PI / 2);
    const b = baffles ? 1 + puff * (0.5 - 0.5 * Math.cos(Math.PI * 2 * t * baffles)) : 1;
    pts.push([lerp(r0, r1, t) * b * (1 - pinch + pinch * end), t * len]);
  }
  pts.push([0.0005, len + r1 * 0.6]);
  return lathe(pts, seg);
}

/** a wide, straight pant leg that runs past both joints (no pinch at the knee), with soft folds */
function bagLimb(len, r0, r1, over = 0.05, folds = 0, seg = 20) {
  const pts = [[0.0005, -over - r0 * 0.35], [r0 * 0.86, -over]];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n, f = folds ? 1 + 0.03 * Math.sin(t * Math.PI * folds * 2 + 0.8) : 1;
    pts.push([lerp(r0, r1, t) * f, -over * 0.45 + t * (len + over * 0.9)]);
  }
  pts.push([r1 * 0.86, len + over], [0.0005, len + over + r1 * 0.35]);
  return lathe(pts, seg);
}

/** tag a geometry for the jacket shader: 1 body, 2 collar, 3 upper sleeve, 0 plain */
function part(g, k) { g.setAttribute('jpart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1)); return g; }

/** jacket details drawn in the shader, so they cost no extra meshes: a chest band that carries on round the back and
 * the sleeves, a dark hem, the front zip up to the top of the collar, hand-pocket seams and a small chest patch */
function jacketDetails(mat, U) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float jpart;\nvarying float vJP;\nvarying vec3 vJO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJP = jpart; vJO = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBand;\nuniform vec3 uC2;\nuniform vec3 uZip;\nvarying float vJP;\nvarying vec3 vJO;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (uBand > 0.5 && vJP > 0.5) {
        float y = vJO.y, ay = max(fwidth(y), 1e-4), ax = max(fwidth(vJO.x), 1e-4);
        float band = 0.0, line = 0.0, chip = 0.0;
        if (vJP < 1.5) {
          band = smoothstep(0.33 - ay, 0.33 + ay, y) * (1.0 - smoothstep(0.455 - ay, 0.455 + ay, y)) + 1.0 - smoothstep(-0.098 - ay, -0.098 + ay, y);
          if (vJO.z > 0.0) {
            line = 1.0 - smoothstep(0.0035 - ax, 0.0035 + ax, abs(vJO.x));
            vec2 q = vec2(abs(vJO.x), y), a = vec2(0.13, 0.165), ba = vec2(0.022, -0.13);
            float h = clamp(dot(q - a, ba) / dot(ba, ba), 0.0, 1.0);
            line = max(line, 1.0 - smoothstep(0.0022 - ax, 0.0022 + ax, length(q - a - ba * h)));
            chip = step(0.085, vJO.x) * step(vJO.x, 0.113) * step(0.379, y) * step(y, 0.405);
          }
        } else if (vJP < 2.5) {
          if (vJO.z > 0.0) line = 1.0 - smoothstep(0.0035 - ax, 0.0035 + ax, abs(vJO.x));
        } else {
          band = smoothstep(0.122 - ay, 0.122 + ay, y) * (1.0 - smoothstep(0.245 - ay, 0.245 + ay, y));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, uC2, clamp(band, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, uZip, clamp(line, 0.0, 1.0) * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.87, 0.88), chip);
      }`);
  };
  mat.customProgramCacheKey = () => 'fonn-jacket';
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function skiTexture(sk) {
  return canvasTex(64, 512, (g, w, h) => {
    g.fillStyle = sk.top; g.fillRect(0, 0, w, h);
    g.fillStyle = sk.accent;
    g.strokeStyle = sk.accent;
    const p = sk.pattern;
    if (p === 'stripe') { g.fillRect(w * 0.42, 0, w * 0.16, h); }
    else if (p === 'chevron') { g.lineWidth = 6; for (let y = 40; y < h; y += 46) { g.beginPath(); g.moveTo(6, y + 18); g.lineTo(w / 2, y); g.lineTo(w - 6, y + 18); g.stroke(); } }
    else if (p === 'peaks') { g.beginPath(); g.moveTo(0, h * 0.75); for (let i = 0; i <= 8; i++) g.lineTo(w * (i % 2 ? 0.9 : 0.1), h * (0.75 - i * 0.065)); g.lineTo(w, h * 0.2); g.lineTo(w, h * 0.78); g.closePath(); g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1; }
    else if (p === 'flakes') { for (let i = 0; i < 26; i++) { const x = (i * 37) % w, y = (i * 97) % h; g.beginPath(); g.arc(x, y, 3 + (i % 3) * 2, 0, 7); g.fill(); } }
    else if (p === 'fade') { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, sk.top); gr.addColorStop(0.5, sk.accent); gr.addColorStop(1, sk.top); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    else if (p === 'split') { g.fillRect(0, 0, w / 2, h); }
    // tip and tail caps
    g.fillStyle = sk.base; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    // brand and model name
    g.save(); g.translate(w / 2, h * 0.62); g.rotate(-Math.PI / 2);
    g.font = '900 italic 30px "Permanent Marker", Impact, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = p === 'stripe' || p === 'split' ? sk.base : sk.accent;
    g.globalAlpha = 0.95;
    g.fillText(sk.label || 'FÖNN', 0, 0);
    g.restore();
  });
}

function skiGeometry(L = 1.78, waist = 0.1, tipW = 0.13, rise = 0.075) {
  const N = 48, T = 0.017;
  const pos = [], uv = [], idx = [];
  const half = L / 2;
  const prof = [];
  for (let i = 0; i <= N; i++) {
    const z = -half + (L * i) / N;
    const a = Math.abs(z) / half;
    let w = waist + (tipW - waist) * a * a;
    const capStart = half - 0.13;
    if (Math.abs(z) > capStart) { const q = (Math.abs(z) - capStart) / 0.13; w *= Math.sqrt(Math.max(0.02, 1 - q * q)); }
    const r = Math.max(0, (Math.abs(z) - (half - 0.32)) / 0.32);
    const y = rise * r * r;
    prof.push({ z, w, y });
  }
  // top (group 0) then base + sides (group 1)
  for (const p of prof) { pos.push(p.w / 2, p.y + T, p.z, -p.w / 2, p.y + T, p.z); uv.push(0, (p.z + half) / L, 1, (p.z + half) / L); }
  for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const topCount = idx.length;
  const b0 = pos.length / 3;
  for (const p of prof) { pos.push(p.w / 2, p.y, p.z, -p.w / 2, p.y, p.z); uv.push(0, 0, 1, 0); }
  for (let i = 0; i < N; i++) { const a = b0 + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  // sides
  for (let i = 0; i < N; i++) {
    const t0 = i * 2, t1 = t0 + 2, bb0 = b0 + i * 2, bb1 = bb0 + 2;
    idx.push(t0, t1, bb0, bb0, t1, bb1);
    idx.push(t0 + 1, bb0 + 1, t1 + 1, bb0 + 1, bb1 + 1, t1 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.addGroup(0, topCount, 0);
  g.addGroup(topCount, idx.length - topCount, 1);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ fabric detail
// Normal maps drawn from small height fields: ripstop nylon with soft wrinkles for jackets, twill for pants.
// They catch the light at close range so the clothes read as fabric instead of plastic.
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vn2(x, y, px) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const h = (a, b) => hash2(((a % px) + px) % px, b);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
}
function normalTex(N, hf, strength, rx, ry) {
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = hf(i / N, j / N);
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const at = (a, b) => H[((b + N) % N) * N + ((a + N) % N)];
    const dx = (at(i + 1, j) - at(i - 1, j)) * strength, dy = (at(i, j + 1) - at(i, j - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), k = (j * N + i) * 4;
    img.data[k] = (-dx / l * 0.5 + 0.5) * 255; img.data[k + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
  return t;
}
let FAB = null;
function fabrics() {
  if (FAB || typeof document === 'undefined') return FAB;
  const fbm2 = (x, y, px) => vn2(x, y, px) * 0.6 + vn2(x * 2, y * 2, px * 2) * 0.3 + vn2(x * 4, y * 4, px * 4) * 0.1;
  FAB = {
    // ripstop grid + soft creases running around the limb
    nylon: normalTex(256, (u, v) => {
      const grid = (Math.abs(((u * 48) % 1) - 0.5) < 0.06 ? 0.25 : 0) + (Math.abs(((v * 48) % 1) - 0.5) < 0.06 ? 0.25 : 0);
      const crease = fbm2(u * 6, v * 7, 6);
      return grid * 0.12 + Math.pow(crease, 1.5) * 2.2;
    }, 3.2, 2, 2),
    // diagonal twill + wide folds
    twill: normalTex(256, (u, v) => {
      const tw = Math.sin((u * 96 + v * 96) * Math.PI * 2) * 0.5 + 0.5;
      const fold = fbm2(u * 3, v * 10, 3);
      return tw * 0.06 + Math.pow(fold, 1.4) * 3.0;
    }, 3.0, 2, 2),
    // the Higgsfield ripstop photo as a fine weave (the folds themselves are modelled in Blender)
    photoNylon: (() => { const t = new THREE.TextureLoader().load('tex/nylon_n.jpg?v=15'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5); t.anisotropy = 4; return t; })(),
    knit: normalTex(128, (u, v) => Math.abs(Math.sin(u * 40 * Math.PI)) * 0.35 + Math.abs(Math.sin(v * 40 * Math.PI)) * 0.2, 2.0, 3, 3),
  };
  return FAB;
}

// shared geometries (built once)
let G = null;
function geos() {
  if (G) return G;
  G = {
    torso: (() => {
      const pts = [[0.0005, -0.03], [0.15, -0.04], [0.198, -0.11], [0.2, -0.07], [0.19, -0.02]];
      const n = 16;
      for (let i = 0; i <= n; i++) {
        const t = i / n, y = -0.0 + t * 0.52;
        const base = lerp(0.172, 0.2, Math.sin(t * Math.PI * 0.9));
        const puff = 1 + 0.06 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * t * 5));
        pts.push([base * puff, y]);
      }
      pts.push([0.17, 0.57], [0.12, 0.62], [0.07, 0.64], [0.0005, 0.645]);
      const g = lathe(pts, 28); g.scale(1.12, 1, 0.8); return part(g, 1);
    })(),
    // the big jacket: oversized and boxy, long enough to cover the seat, with a tall collar (style 'band')
    bandTorso: (() => {
      const pts = [[0.0005, -0.135], [0.165, -0.142], [0.207, -0.13], [0.218, -0.104], [0.217, -0.06], [0.212, 0.02], [0.21, 0.1], [0.216, 0.19], [0.226, 0.28], [0.234, 0.37], [0.236, 0.44], [0.232, 0.5], [0.222, 0.548], [0.2, 0.588], [0.16, 0.622], [0.11, 0.642], [0.0005, 0.65]];
      const g = lathe(pts, 36); g.scale(1.16, 1, 0.8); return part(g, 1);
    })(),
    collarTall: (() => { const g = lathe([[0.112, -0.03], [0.122, 0.02], [0.121, 0.08], [0.116, 0.14], [0.113, 0.178], [0.105, 0.193], [0.095, 0.188], [0.09, 0.0]], 30); g.scale(1.08, 1, 1.04); return part(g, 2); })(),
    upperArmBand: part(puffyLimb(0.29, 0.08, 0.072, 2, 0.05, 20, 0.08), 3),
    foreArmBand: part(puffyLimb(0.26, 0.073, 0.068, 2, 0.05, 20, 0.08), 0),
    shoulderBand: (() => { const g = new THREE.SphereGeometry(0.084, 20, 14); g.scale(1, 0.78, 0.95); g.translate(0, -0.012, 0); return part(g, 0); })(),
    thighBag: bagLimb(0.46, 0.114, 0.106, 0.05, 2),
    shinBag: bagLimb(0.43, 0.098, 0.114, 0.045, 3),
    pantCuffBag: lathe([[0.1, 0.17], [0.108, 0.11], [0.116, 0.04], [0.124, -0.03], [0.121, -0.044], [0.098, -0.03]], 22),
    shell: (() => {
      const pts = [[0.0005, -0.03], [0.15, -0.045], [0.192, -0.1], [0.19, -0.05], [0.178, 0.06], [0.172, 0.14], [0.18, 0.25], [0.196, 0.37], [0.197, 0.46], [0.176, 0.545], [0.13, 0.605], [0.08, 0.635], [0.0005, 0.645]];
      const g = lathe(pts, 32); g.scale(1.1, 1, 0.8); return part(g, 1);
    })(),
    band: (() => { const g = new THREE.CylinderGeometry(0.204, 0.202, 0.12, 28, 1, true); g.scale(1.12, 1, 0.8); return g; })(),
    collar: part(lathe([[0.09, 0], [0.098, 0.03], [0.096, 0.1], [0.088, 0.15], [0.07, 0.152], [0.07, 0.01]], 22), 0),
    zip: new THREE.BoxGeometry(0.008, 0.62, 0.006),
    pelvis: (() => { const g = new THREE.SphereGeometry(0.15, 20, 14); g.scale(1.22, 0.85, 0.95); return g; })(),
    upperArm: part(puffyLimb(0.29, 0.066, 0.058, 3, 0.12), 0),
    foreArm: part(puffyLimb(0.26, 0.058, 0.055, 3, 0.1), 0),
    upperArmShell: part(puffyLimb(0.29, 0.058, 0.05), 0),
    foreArmShell: part(puffyLimb(0.26, 0.05, 0.05), 0),
    thigh: puffyLimb(0.46, 0.092, 0.08, 0, 0),
    shin: puffyLimb(0.43, 0.078, 0.092, 0, 0),
    thighSlim: puffyLimb(0.46, 0.08, 0.066),
    shinSlim: puffyLimb(0.43, 0.064, 0.074),
    glove: (() => { const g = new THREE.SphereGeometry(0.056, 14, 10); g.scale(0.92, 1.3, 0.98); g.translate(0, 0.036, 0); return g; })(),
    cuff: puffyLimb(0.06, 0.05, 0.052),
    boot: (() => { const g = new THREE.BoxGeometry(0.115, 0.17, 0.31, 2, 2, 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i); if (y > 0) p.setZ(i, z * 0.75 - 0.02); } g.computeVertexNormals(); g.translate(0, 0.085, 0.02); return g; })(),
    head: faceGeometry(),
    helmet: faceOpening((() => { const g = new THREE.SphereGeometry(0.128, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.63); g.scale(1, 1.02, 1.12); g.translate(0, 0.02, -0.005); return g; })(), 0.143),
    beanie: faceOpening((() => { const g = new THREE.SphereGeometry(0.118, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55); g.scale(1, 1.15, 1.06); g.translate(0, 0.02, 0); return g; })(), 0.125),
    eyes: eyesGeometry(),
    pom: new THREE.SphereGeometry(0.035, 10, 8),
    gogFrame: (() => { const g = new THREE.CylinderGeometry(0.125, 0.125, 0.084, 32, 1, true, -1.22, 2.44); g.scale(1, 1, 1.1); return g; })(),
    gogLens: (() => { const g = new THREE.CylinderGeometry(0.13, 0.13, 0.07, 32, 1, true, -1.12, 2.24); g.scale(1, 1, 1.12); return g; })(),
    strap: (() => { const g = new THREE.CylinderGeometry(0.131, 0.131, 0.034, 30, 1, true); g.scale(1, 1, 1.1); return g; })(),
    ski: skiGeometry(),
    board: skiGeometry(1.52, 0.245, 0.29, 0.05),
    bindingB: (() => { const g = new THREE.BoxGeometry(0.2, 0.05, 0.13); g.translate(0, 0.045, 0); return g; })(),
    binding: (() => { const g = new THREE.BoxGeometry(0.075, 0.035, 0.36); g.translate(0, 0.035, 0); return g; })(),
    pole: (() => { const g = new THREE.CylinderGeometry(0.0085, 0.006, 1.12, 8); g.translate(0, -0.56, 0); return g; })(),
    grip: (() => { const g = new THREE.CylinderGeometry(0.017, 0.015, 0.14, 10); g.translate(0, -0.04, 0); return g; })(),
    shoulder: (() => { const g = new THREE.SphereGeometry(0.06, 18, 12); g.scale(1, 0.75, 0.95); return part(g, 0); })(),
    pantCuff: lathe([[0.075, 0.12], [0.088, 0.06], [0.1, 0.0], [0.094, -0.01], [0.07, 0.02]], 20),
    thumb: (() => { const g = new THREE.CapsuleGeometry(0.016, 0.04, 4, 8); g.rotateZ(0.6); g.translate(0.035, 0.03, 0.02); return g; })(),
    vent: new THREE.BoxGeometry(0.012, 0.006, 0.09),
    patch: new THREE.PlaneGeometry(0.06, 0.035),
    hood: (() => { const g = new THREE.SphereGeometry(0.13, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.6); g.scale(1.05, 0.62, 0.78); g.rotateX(-0.5); return part(g, 0); })(),
    gaiter: (() => { const g = lathe([[0.094, -0.078], [0.1, -0.05], [0.1, -0.01], [0.094, 0.035], [0.083, 0.07], [0.078, 0.076]], 26); g.scale(1, 1, 1.1); return g; })(),
    bootStrap: new THREE.BoxGeometry(0.128, 0.03, 0.22),
    bootSole: (() => { const g = new THREE.BoxGeometry(0.12, 0.028, 0.33); g.translate(0, 0.014, 0.02); return g; })(),
    basket: (() => { const g = new THREE.CylinderGeometry(0.042, 0.042, 0.008, 14); g.translate(0, -1.02, 0); return g; })(),
  };
  G.gloveR = G.glove;
  if (KIT) {
    const jp = { bandTorso: 1, collarTall: 2, upperArmBand: 3, foreArmBand: 0, shoulderBand: 0, cuff: 0 };
    for (const [k, g] of Object.entries(KIT)) G[k === 'gloveL' ? 'glove' : k] = k in jp ? part(g, jp[k]) : g;
    G.kit = true;
  }
  // every rider material reads vertex colours (baked occlusion), so the procedural pieces get plain white
  for (const g of Object.values(G)) if (g && g.isBufferGeometry) whiteColor(g);
  return G;
}

const LENS = {
  silver: { color: '#c7d0da', irid: 0.6 }, gold: { color: '#e0a531', irid: 0.9 }, blue: { color: '#3a7bd5', irid: 1 },
  red: { color: '#d63a2c', irid: 0.9 }, green: { color: '#2fa36b', irid: 0.8 }, smoke: { color: '#3a3d44', irid: 0.3 }, rose: { color: '#e889a8', irid: 0.8 },
};

const HIDDEN = (() => { const one = new THREE.MeshBasicMaterial({ visible: false }); return { one, two: [one, one] }; })();

// ------------------------------------------------------------------ the rider
export class Skier {
  constructor(look = DEFAULT_LOOK, { shadows = true } = {}) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.mats = {};
    this.parts = {};
    this.shadows = shadows;
    this._build();
    this.setLook(look);
    // pose state (smoothed)
    this.p = { crouch: 0.25, lean: 0, twist: 0, side: 0, tuck: 0, legTuck: 0, spread: 0.13, armL: null, armR: null, mode: 'ski', skiPitch: 0, skiYaw: 0, skiRoll: 0, head: 0, poleSwing: 0, flail: 0, gait: 0, stride: 0 };
    this.target = { ...this.p };
    this.t = 0;
  }

  _mat(key, opts, Phys = THREE.MeshStandardMaterial) {
    if (SKIER_OPTS.lite && Phys === THREE.MeshPhysicalMaterial) {
      // tablets: plain PBR is far cheaper than sheen / clearcoat / iridescence and looks nearly the same at game distance
      Phys = THREE.MeshStandardMaterial;
      opts = Object.fromEntries(Object.entries(opts).filter(([k]) => !/^(sheen|clearcoat|iridescence)/.test(k)));
    }
    const m = new Phys(opts);
    this.mats[key] = m;
    return m;
  }

  _build() {
    const g = geos();
    const M = {
      jacket: this._mat('jacket', { roughness: 0.62, sheen: 0.6, sheenRoughness: 0.45, sheenColor: new THREE.Color('#ffffff') }, THREE.MeshPhysicalMaterial),
      jacket2: this._mat('jacket2', { roughness: 0.6, sheen: 0.5, sheenRoughness: 0.5 }, THREE.MeshPhysicalMaterial),
      pants: this._mat('pants', { roughness: 0.78, sheen: 0.4, sheenRoughness: 0.6 }, THREE.MeshPhysicalMaterial),
      skin: this._mat('skin', { roughness: 0.55, vertexColors: true }),
      helmet: this._mat('helmet', { roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }, THREE.MeshPhysicalMaterial),
      frame: this._mat('frame', { roughness: 0.4 }),
      lens: this._mat('lens', { roughness: 0.06, metalness: 0.9, iridescence: 0.8, iridescenceIOR: 1.6, side: THREE.DoubleSide, envMapIntensity: 1.4 }, THREE.MeshPhysicalMaterial),
      strap: this._mat('strap', { roughness: 0.8, color: '#202226' }),
      glove: this._mat('glove', { roughness: 0.7 }),
      boot: this._mat('boot', { roughness: 0.45, color: '#c9ced6' }),
      skiTop: this._mat('skiTop', { roughness: 0.35, metalness: 0.05 }, THREE.MeshPhysicalMaterial),
      skiBase: this._mat('skiBase', { roughness: 0.5 }),
      binding: this._mat('binding', { roughness: 0.35, metalness: 0.4, color: '#e7e9ec' }),
      pole: this._mat('pole', { roughness: 0.3, metalness: 0.7 }),
      grip: this._mat('grip', { roughness: 0.8, color: '#121316' }),
      zip: this._mat('zip', { roughness: 0.4, metalness: 0.5, color: '#16181c' }),
    };
    if (M.skiTop.isMeshPhysicalMaterial) { M.skiTop.clearcoat = 1; M.skiTop.clearcoatRoughness = 0.15; }
    for (const [k, m] of Object.entries(M)) if (k !== 'lens') m.vertexColors = true;
    this.jU = { uBand: { value: 0 }, uC2: { value: new THREE.Color() }, uZip: { value: new THREE.Color('#141518') } };
    jacketDetails(M.jacket, this.jU);
    this.wide = 0;
    const add = (name, geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = this.shadows; m.receiveShadow = false; this.body.add(m); this.parts[name] = m; return m; };
    const F = fabrics();
    if (F) {
      for (const k of ['jacket', 'jacket2']) { M[k].normalMap = kitLoaded() ? F.photoNylon : F.nylon; M[k].normalScale.set(0.35, 0.35); }
      M.pants.normalMap = F.twill; M.pants.normalScale.set(0.4, 0.4);
      M.glove.normalMap = F.nylon; M.glove.normalScale.set(0.4, 0.4);
      M.strap.normalMap = F.knit;
    }
    M.sole = this._mat('sole', { roughness: 0.9, color: '#1a1b1f', vertexColors: true });
    const kit = !!g.kit;
    const torso = add('torso', g.torso, M.jacket);
    // chest pocket zip and a small brand patch
    const lite = SKIER_OPTS.lite; // tablets: skip the tiny details, every mesh is a draw call (twice with shadows)
    if (!lite) {
      const pz = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.006, 0.006), M.zip); pz.position.set(-0.085, 0.36, 0.16); pz.rotation.z = -0.25; torso.add(pz);
      const patch = new THREE.Mesh(g.patch, M.jacket2); patch.position.set(0.09, 0.38, 0.158); torso.add(patch);
      this.parts.extras = [pz, patch];
    }
    const hood = new THREE.Mesh(g.hood, M.jacket); hood.position.set(0, 0.585, -0.115); hood.castShadow = this.shadows;
    torso.add(hood); this.parts.hood = hood;
    add('band', g.band, M.jacket2);
    add('collar', g.collar, M.jacket);
    add('zip', g.zip, M.zip);
    add('pelvis', g.pelvis, M.pants);
    for (const s of ['L', 'R']) {
      add('shoulder' + s, g.shoulder, M.jacket);
      add('pcuff' + s, g.pantCuff, M.pants);
      add('ua' + s, g.upperArm, M.jacket);
      add('fa' + s, g.foreArm, M.jacket);
      add('cuff' + s, g.cuff, M.jacket2);
      const hand = add('hand' + s, s === 'R' ? g.gloveR : g.glove, M.glove);
      if (!lite && !kit) { const th = new THREE.Mesh(g.thumb, M.glove); th.castShadow = this.shadows; if (s === 'R') th.scale.x = -1; hand.add(th); }
      add('th' + s, g.thigh, M.pants);
      add('sh' + s, g.shin, M.pants);
      const boot = add('boot' + s, g.boot, kit ? [M.boot, M.sole] : M.boot);
      if (!lite && !kit) {
        const strap = new THREE.Mesh(g.bootStrap, M.strap); strap.position.set(0, 0.152, -0.005); boot.add(strap);
        const sole = new THREE.Mesh(g.bootSole, M.sole); boot.add(sole);
      }
      const ski = add('ski' + s, g.ski, [M.skiTop, M.skiBase]);
      const b = new THREE.Mesh(g.binding, M.binding); b.castShadow = this.shadows; ski.add(b);
      const pole = new THREE.Group();
      for (const [geo, mat] of lite ? [[g.pole, M.pole], [g.grip, M.grip]] : [[g.pole, M.pole], [g.grip, M.grip], [g.basket, M.grip]]) { const m = new THREE.Mesh(geo, mat); m.castShadow = this.shadows; pole.add(m); }
      this.body.add(pole); this.parts['pole' + s] = pole;
    }
    // snowboard: one board under both feet, with two bindings
    const board = add('board', g.board, [M.skiTop, M.skiBase]);
    for (const bz of [0.26, -0.26]) { const b = new THREE.Mesh(g.bindingB, M.grip); b.position.z = bz; b.rotation.y = bz > 0 ? 0.25 : -0.1; b.castShadow = this.shadows; board.add(b); }
    const head = new THREE.Group();
    this.body.add(head); this.parts.head = head;
    const hm = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = this.shadows; head.add(m); return m; };
    hm(g.head, M.skin);
    this.parts.eyes = hm(g.eyes, this._mat('eyes', { vertexColors: true, roughness: 0.15 }));
    this.parts.eyes.visible = false;
    // neck gaiter worn down around the neck so the face shows
    this.parts.gaiter = hm(g.gaiter, M.jacket2); this.parts.gaiter.position.set(0, -0.155, -0.004); this.parts.gaiter.scale.set(0.82, 0.8, 0.8);
    this.parts.helmet = hm(g.helmet, M.helmet);
    // vents across the top of the helmet
    for (const vx of lite || kit ? [] : [-0.04, 0, 0.04]) { const v = new THREE.Mesh(g.vent, M.strap); v.position.set(vx, 0.142, -0.005); v.rotation.x = 0.1; this.parts.helmet.add(v); }
    this.parts.beanie = hm(g.beanie, M.helmet);
    this.parts.pom = hm(g.pom, M.jacket2); this.parts.pom.position.set(0, 0.165, 0);
    const fr = hm(g.gogFrame, M.frame); fr.position.set(0, 0.015, 0.004); fr.rotation.y = 0;
    const ln = hm(g.gogLens, M.lens); ln.position.set(0, 0.015, 0.004);
    const st = hm(g.strap, M.strap); st.position.set(0, 0.018, -0.003);
    this.parts.gog = [fr, ln, st];
  }

  /** the v2 skinned parka and pants, once per rider */
  _attachV2() {
    if (this.v2 || !V2) return;
    const sc = cloneSkinned(V2.scene);
    const b = new RiderBodyV2(sc);
    b.uJ = recolour(b.jacket, V2.mj, { main: '#3f3d3c', band: '#a25229', trim: '#242427' });
    b.uP = recolour(b.pants, V2.mp, { main: '#212124' });
    for (const m of [b.jacket, b.pants]) {
      m.castShadow = this.shadows; m.receiveShadow = false;
      m.material.envMapIntensity = 0.6;
      if (m.material.normalScale) m.material.normalScale.set(1, 1);
    }
    this.body.add(sc);
    this.v2 = b;
  }

  /** the v3 head and headgear, once per rider */
  _attachV3() {
    if (this.v3 || !V3.heads) return;
    const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = this.shadows; return m; };
    const head = mesh(V3.heads.headM.geo, null), hat = mesh(V3.gear.helmet.g, null), gog = new THREE.Group();
    const frame = mesh(V3.gear.frameH, dye(V3.gear.frameMat)), lens = mesh(V3.gear.lens, this.mats.lens);
    gog.add(frame, lens);
    this.parts.head.add(head, hat, gog);
    this.v3 = {
      head, hat, gog, frame, lens, rigs: {}, jacket: null, pants: null,
      faces: Object.fromEntries(Object.entries(V3.heads).map(([k, h]) => [k, dye(h.mat, { skin: true })])),
      hats: { helmet: dye(V3.gear.helmet.mat), beanie: dye(V3.gear.beanie.mat) },
    };
    Object.assign(this.v3.hats.helmet, { roughness: 0.42, roughnessMap: null, metalnessMap: null }); // the baked gloss is patchy on the back plate
    // everything the new pieces replace stays hidden for good
    const P = this.parts, old = ['torso', 'band', 'zip', 'collar', 'pelvis'];
    for (const s of ['L', 'R']) old.push(...['shoulder', 'pcuff', 'ua', 'fa', 'cuff', 'th', 'sh', 'boot'].map(n => n + s));
    for (const n of old) P[n].material = HIDDEN[n.startsWith('boot') ? 'two' : 'one'];
    for (const c of [...P.torso.children, ...P.head.children]) if (![head, hat, gog].includes(c)) c.visible = false;
    for (const s of ['L', 'R']) for (const c of P['boot' + s].children) c.visible = false;
    for (const n of old) P[n].castShadow = false;
  }

  /** the rig for one outfit file; each rider keeps the ones it has worn */
  _rig(name) {
    const v = this.v3;
    if (v.rigs[name]) return v.rigs[name];
    const B = V3.bodies[name], sc = cloneSkinned(B.scene), r = new RiderBodyV3(sc, B.joints);
    const mat = dye(r.jacket.material, { cloth: 0.86 });
    mat.envMapIntensity = 0.75;
    r.u = mat.userData.u;
    if (name === 'puffy') r.u.uCloth.value.x = 0.6; // shiny nylon
    for (const m of [r.jacket, r.pants]) { m.material = mat; m.castShadow = this.shadows; m.receiveShadow = false; m.visible = false; }
    this.body.add(sc);
    return v.rigs[name] = r;
  }

  _lookV3() {
    const v = this.v3, L = this.look, woman = L.who === 1;
    const want = [jacketBody(L), pantsBody(L)], have = want.map(n => V3.bodies[n] ? n : 'band');
    if (want.some((n, i) => n !== have[i])) {
      const mine = this.look;
      Promise.all(want.map(loadBody)).then(() => { if (this.look === mine && want.every(n => V3.bodies[n])) { this._lookV3(); this._apply(); } });
    }
    for (const r of Object.values(v.rigs)) r.jacket.visible = r.pants.visible = false;
    const J = v.jacket = this._rig(have[0]), Q = v.pants = this._rig(have[1]);
    J.jacket.visible = true; Q.pants.visible = true;
    // the same outfit file can be both: main and second colour come from the jacket, the third from the pants
    J.u.uA.value.set(L.jacket.color); J.u.uB.value.set(L.jacket.color2); Q.u.uC.value.set(L.pants.color);
    for (const r of new Set([J, Q])) r.setGirth(woman ? 0.92 : 1);
    const key = woman ? 'headW' : 'headM', hat = L.helmet.style === 'beanie' ? 'beanie' : 'helmet';
    v.head.geometry = V3.heads[key].geo; v.head.material = v.faces[key];
    const s = new THREE.Color(V3.heads[key].mat.userData.skin), t = new THREE.Color(L.skin);
    v.faces[key].userData.u.uA.value.setRGB(...['r', 'g', 'b'].map(k => 0.85 * (t[k] / s[k]) ** 0.75)); // eased, so the palest tone does not burn out in the sun
    v.faces[key].userData.u.uB.value.set(L.gloves.color); // the mask matches the gloves
    v.hat.geometry = V3.gear[hat].g; v.hat.material = v.hats[hat];
    v.hats[hat].userData.u.uA.value.set(L.helmet.color);
    v.frame.geometry = hat === 'beanie' ? V3.gear.frameB : V3.gear.frameH;
    v.frame.material.userData.u.uA.value.set(L.goggles.frame);
    this.wide = 0.02;
    this.shX = J.shX * (woman ? 0.94 : 1);
  }

  setLook(look) {
    this.look = JSON.parse(JSON.stringify(look));
    this._attachV3();
    if (!this.v3) this._attachV2();
    const L = this.look, M = this.mats, g = geos();
    M.skin.color.set(L.skin);
    M.jacket.color.set(L.jacket.color);
    if (M.jacket.sheenColor) M.jacket.sheenColor.set(L.jacket.color).lerp(new THREE.Color('#ffffff'), 0.5);
    M.jacket2.color.set(L.jacket.color2);
    M.pants.color.set(L.pants.color);
    M.helmet.color.set(L.helmet.color);
    M.frame.color.set(L.goggles.frame);
    const lens = LENS[L.goggles.lens] || LENS.silver;
    M.lens.color.set(lens.color); M.lens.iridescence = lens.irid;
    M.glove.color.set(L.gloves.color);
    M.pole.color.set(L.poles.color);
    if (M.skiTop.map) M.skiTop.map.dispose();
    M.skiTop.map = skiTexture(L.skis);
    M.skiTop.needsUpdate = true;
    M.skiBase.color.set(L.skis.base);
    const big = L.jacket.style === 'band', puffy = L.jacket.style !== 'shell';
    const P = this.parts;
    P.torso.geometry = big ? g.bandTorso : puffy ? g.torso : g.shell;
    P.band.visible = L.jacket.style === 'puffy'; // shells have no hem band
    // the big jacket: tall collar instead of hood and gaiter; band, zip and seams come from the shader
    P.collar.geometry = big ? g.collarTall : g.collar;
    P.zip.visible = !big; P.hood.visible = !big; P.gaiter.visible = !big;
    if (P.extras) for (const m of P.extras) m.visible = !big;
    this.jU.uBand.value = big ? 1 : 0;
    this.jU.uC2.value.set(L.jacket.color2);
    this.wide = big ? 0.03 : 0;
    const slim = L.pants.style === 'slim';
    for (const s of ['L', 'R']) {
      P['ua' + s].geometry = big ? g.upperArmBand : puffy ? g.upperArm : g.upperArmShell;
      P['fa' + s].geometry = big ? g.foreArmBand : puffy ? g.foreArm : g.foreArmShell;
      P['shoulder' + s].geometry = big ? g.shoulderBand : g.shoulder;
      P['th' + s].geometry = slim ? g.thighSlim : g.thighBag;
      P['sh' + s].geometry = slim ? g.shinSlim : g.shinBag;
      P['pcuff' + s].geometry = slim ? g.pantCuff : g.pantCuffBag;
    }
    P.pelvis.scale.set(slim ? 1 : 1.12, 1, slim ? 1 : 1.08);
    this.isBoard = L.skis.kind === 'board';
    this.parts.board.visible = this.isBoard;
    for (const s of ['L', 'R']) this.parts['ski' + s].visible = !this.isBoard;
    this._gearOff = undefined; // walking hides them again on the next pose
    const beanie = L.helmet.style === 'beanie';
    this.parts.helmet.visible = !beanie;
    this.parts.beanie.visible = beanie;
    this.parts.pom.visible = beanie;
    // v2 cloth: the parka replaces the 'band' jacket's pieces, the baggy pants replace the leg pieces
    const v2 = this.v2, vj = !!v2 && big, vp = !!v2 && !slim;
    this.v2j = vj; this.v2p = vp;
    if (v2) {
      v2.jacket.visible = vj; v2.pants.visible = vp;
      v2.uJ.uMain.value.set(L.jacket.color); v2.uJ.uBand.value.set(L.jacket.color2);
      v2.uP.uMain.value.set(L.pants.color); v2.uP.uBand.value.set(L.pants.color);
    }
    for (const n of ['torso', 'band', 'zip', 'collar', 'hood', 'gaiter']) if (vj) P[n].visible = false;
    if (!vj) { P.torso.visible = true; P.collar.visible = true; }
    if (P.extras) for (const m of P.extras) m.visible = !big && !vj;
    P.pelvis.visible = !vp;
    for (const s of ['L', 'R']) {
      for (const n of ['shoulder', 'ua', 'fa', 'cuff']) P[n + s].visible = !vj;
      for (const n of ['th', 'sh', 'pcuff']) P[n + s].visible = !vp;
    }
    if (this.v3) {
      for (const n of ['helmet', 'beanie', 'pom', 'gaiter', 'hood']) P[n].visible = false;
      if (P.extras) for (const m of P.extras) m.visible = false;
      this._lookV3();
    }
  }

  setEnv(env) { this.mats.lens.envMap = env; this.mats.helmet.envMap = env; this.mats.skiTop.envMap = env; this.mats.lens.needsUpdate = true; }

  // ------------------------------------------------------------------ posing
  static ik(A, T, l1, l2, pole, out) {
    v1.subVectors(T, A);
    let d = v1.length();
    const maxD = l1 + l2 - 0.002, minD = Math.abs(l1 - l2) + 0.01;
    if (d < 1e-5) v1.set(0, -1, 0), d = minD;
    v1.divideScalar(d);
    d = clamp(d, minD, maxD);
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    v2.copy(pole).addScaledVector(v1, -pole.dot(v1));
    if (v2.lengthSq() < 1e-6) v2.set(0, 0, 1).addScaledVector(v1, -v1.z);
    v2.normalize();
    out.mid.copy(A).addScaledVector(v1, a).addScaledVector(v2, h);
    out.end.copy(A).addScaledVector(v1, d);
    return out;
  }

  static seg(mesh, P, Q, len) {
    mesh.position.copy(P);
    v3.subVectors(Q, P);
    const d = v3.length();
    mesh.quaternion.setFromUnitVectors(Y, v3.divideScalar(d || 1));
    mesh.scale.set(1, len ? d / len : 1, 1);
  }

  /** set the pose the rider eases toward */
  pose(t) { Object.assign(this.target, t); }

  update(dt, snap = false) {
    const p = this.p, t = this.target;
    const k = snap ? 1e3 : 14;
    p.gait = t.gait ?? p.gait;
    for (const key of ['crouch', 'lean', 'twist', 'side', 'legTuck', 'spread', 'skiPitch', 'skiYaw', 'skiRoll', 'head', 'poleSwing', 'flail', 'stride']) p[key] = damp(p[key], t[key] ?? p[key], key === 'legTuck' || key === 'skiPitch' || key === 'skiYaw' ? k * 0.75 : k, dt);
    p.mode = t.mode;
    for (const s of ['armL', 'armR']) {
      if (t[s]) { if (!p[s] || snap) p[s] = t[s].clone(); else p[s].lerp(t[s], 1 - Math.exp(-k * dt)); } else p[s] = null;
    }
    this.t += dt;
    this._apply();
  }

  _apply() {
    const p = this.p, P = this.parts;
    const lobby = p.mode === 'lobby', lift = p.mode === 'lift';
    const walk = p.mode === 'walk', sit = p.mode === 'sit', foot2 = walk || sit; // in town: boots on, gear off
    // past 0.8 a crouch only folds the knees into the chest and the cloth tears at the hips: hold it there
    const c = walk ? 0.03 + p.stride * 0.05 : sit ? 0 : Math.min(0.8, p.crouch);
    const bd = this.isBoard && !lobby && !foot2;
    // walking: one stride cycle per 2*pi of gait; the hips bob and sway over the standing foot
    const gs = Math.sin(p.gait), gc = Math.cos(p.gait), st = walk ? p.stride : 0;
    const breath = Math.sin(this.t * 1.7) * 0.005;
    if (this._gearOff !== foot2) {
      this._gearOff = foot2;
      // in town the goggles go up on the helmet and you can see their eyes
      const [fr, ln, stp] = P.gog;
      fr.position.set(0, foot2 ? 0.056 : 0.015, foot2 ? -0.008 : 0.004); ln.position.copy(fr.position); stp.position.set(0, foot2 ? 0.058 : 0.018, foot2 ? -0.012 : -0.003);
      for (const m of P.gog) { m.rotation.x = foot2 ? -0.4 : 0; m.scale.setScalar(foot2 ? 1.04 : 1); }
      P.eyes.visible = foot2 && !this.v3;
      for (const s of ['L', 'R']) { this.parts['ski' + s].visible = !foot2 && !this.isBoard; }
      this.parts.board.visible = !foot2 && this.isBoard;
    }
    // feet (ankle points) and hips
    const footY = 0.1 + p.legTuck * 0.5;
    const footZ = p.legTuck * 0.08;
    const hipY = lerp(0.98, 0.6, c) - p.legTuck * 0.06;
    const hipZ = -0.1 * c - 0.04 + p.lean * 0.25 + p.legTuck * -0.05;
    const hip = bd ? v4.set(-0.03 - c * 0.08 - p.side * 0.08, hipY + 0.02, -0.02 + p.lean * 0.12)
      : walk ? v4.set(gs * 0.025 * st, 0.985 - st * 0.03 + Math.abs(gc) * 0.035 * st, 0.02 * st)
      : sit ? v4.set(0, 0.8, -0.06)
      : v4.set(p.side * 0.12, hipY, hipZ);
    const hipC = hip.clone();
    const spineFwd = walk ? 0.05 + st * 0.08 : sit ? 0.12 + p.lean : bd ? 0.12 + c * 0.55 + p.side * 0.25 : 0.18 + c * 0.64 + p.lean * 0.5 + (lift ? -0.25 : 0);
    // torso basis (a snowboarder stands sideways: regular stance, left foot forward, chest to the toe side)
    const tw = walk ? -gs * 0.12 * st : sit ? 0 : p.twist + (bd ? -Math.PI / 2 + 0.35 : 0);
    const up = bd
      ? new THREE.Vector3(-Math.sin(spineFwd), Math.cos(spineFwd), p.lean * 0.15).normalize()
      : new THREE.Vector3(Math.sin(p.side * 0.6) * 0.3, Math.cos(spineFwd), Math.sin(spineFwd)).normalize();
    const fwd0 = new THREE.Vector3(Math.sin(tw), 0, Math.cos(tw));
    const right = new THREE.Vector3().crossVectors(fwd0, up).normalize(); // points to the rider's right (-x when untwisted)
    const fwd = new THREE.Vector3().crossVectors(up, right).normalize();
    m4.makeBasis(right.clone().negate(), up, fwd);
    for (const n of ['torso', 'band', 'zip', 'collar']) { P[n].position.copy(hipC); P[n].quaternion.setFromRotationMatrix(m4); }
    P.band.position.addScaledVector(up, 0.24);
    P.zip.position.addScaledVector(up, 0.27).addScaledVector(fwd, 0.162);
    P.collar.position.addScaledVector(up, this.wide ? 0.548 : 0.54);
    P.pelvis.position.copy(hipC).addScaledVector(up, -0.04);
    P.pelvis.quaternion.setFromRotationMatrix(m4);
    if (this.v2) this.v2.torso(hipC, P.torso.quaternion);
    const W3 = this.v3, rigs = W3 ? W3.jacket === W3.pants ? [W3.jacket] : [W3.jacket, W3.pants] : [];
    for (const r of rigs) r.torso(hipC, P.torso.quaternion);
    const chest = hipC.clone().addScaledVector(up, 0.5 + breath);
    const neck = hipC.clone().addScaledVector(up, 0.66 + breath * 0.6);
    // head: stays more upright than the spine so the rider looks ahead
    const head = P.head;
    head.position.copy(neck).addScaledVector(up, 0.06).add(new THREE.Vector3(0, 0.07, 0));
    head.rotation.set(foot2 ? 0.04 - spineFwd * 0.4 : bd ? -0.1 : -spineFwd * (W3 ? 0.18 : 0.55) + (lift ? 0.1 : 0), foot2 ? -tw * 0.7 + p.head : bd ? p.twist * 0.6 + p.head - 0.15 : tw * 0.6 + p.head, bd ? -spineFwd * 0.4 : 0, 'YXZ');
    // legs
    const ikOut = { mid: new THREE.Vector3(), end: new THREE.Vector3() };
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      const hj = hipC.clone().addScaledVector(right, -sx * 0.095).addScaledVector(up, -0.05);
      const foot = bd ? new THREE.Vector3(0, footY, sx * 0.26) : new THREE.Vector3(sx * p.spread, footY, footZ);
      if (lobby) foot.set(sx * 0.13, 0.1, 0);
      if (walk) {
        // each foot swings forward on its half of the cycle and lifts while it travels
        const ph = sx > 0 ? 0 : Math.PI, fs = Math.sin(p.gait + ph), fc = Math.cos(p.gait + ph);
        foot.set(sx * 0.11, 0.1 + Math.max(0, fc) * 0.13 * st, fs * 0.34 * st + 0.02);
      }
      if (sit) foot.set(sx * 0.16, 0.36, 0.36);
      const pole = bd ? new THREE.Vector3(-1, 0, sx * 0.25) : new THREE.Vector3(sx * 0.12, 0, 1);
      Skier.ik(hj, foot, 0.46, 0.44, pole, ikOut);
      if (this.v2p) this.v2.limb('th', 'sh', s, hj, ikOut.mid, ikOut.end, pole);
      for (const r of rigs) r.limb('th', 'sh', s, hj, ikOut.mid, ikOut.end, pole);
      Skier.seg(P['th' + s], hj, ikOut.mid, 0.46);
      Skier.seg(P['sh' + s], ikOut.mid, ikOut.end, 0.43);
      const boot = P['boot' + s];
      boot.position.copy(ikOut.end).add(new THREE.Vector3(0, -0.1, 0));
      const pc = P['pcuff' + s];
      pc.position.copy(ikOut.end).add(v3.set(0, -0.02, 0));
      pc.quaternion.setFromUnitVectors(Y, v3.subVectors(ikOut.mid, ikOut.end).normalize());
      boot.rotation.set(p.skiPitch, p.skiYaw * sx, p.skiRoll * sx);
      if (bd) boot.rotation.set(0, -Math.PI / 2 + (sx > 0 ? 0.26 : -0.1), 0);
      if (walk) { const fc = Math.cos(p.gait + (sx > 0 ? 0 : Math.PI)); boot.rotation.set(-Math.max(0, fc) * 0.35 * st, sx * 0.08, 0); }
      if (sit) boot.rotation.set(-0.15, sx * 0.1, 0);
      const ski = P['ski' + s];
      if (bd || foot2) { /* skis hidden */ } else if (lobby) {
        // skis held upright at the rider's right side
        ski.position.set(-0.37 + (s === 'L' ? 0.03 : 0), 0.9, s === 'L' ? 0.13 : 0.1);
        ski.rotation.set(Math.PI / 2 + 0.04, s === 'L' ? 0.05 : -0.05, Math.PI + 0.06, 'ZYX');
      } else {
        ski.position.copy(boot.position);
        ski.rotation.copy(boot.rotation);
      }
    }
    // the board: under both feet, pitched / turned / put on edge like the skis
    if (this.isBoard && !foot2) {
      const B = P.board;
      if (lobby) { B.position.set(-0.38, 0.8, 0.12); B.rotation.set(Math.PI / 2 + 0.05, 0, Math.PI + 0.08, 'ZYX'); }
      else { B.position.set(0, footY - 0.1, footZ); B.rotation.set(p.skiPitch, p.skiYaw, p.skiRoll * 1.3, 'YXZ'); }
      // boots sit on the board when it pitches or rolls in the air
      if (!lobby) for (const s of ['L', 'R']) { const bt = P['boot' + s]; bt.position.y = B.position.y + (s === 'L' ? 1 : -1) * Math.sin(-p.skiPitch) * 0.26; }
    }
    for (const r of rigs) { for (const s of ['L', 'R']) r.foot(s, P['boot' + s].position, P['boot' + s].quaternion); r.spine(head.quaternion); }
    // arms
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      const sh = chest.clone().addScaledVector(right, -sx * (W3 ? this.shX : 0.205 + this.wide * 0.75)).addScaledVector(up, 0.06);
      P['shoulder' + s].position.copy(sh).addScaledVector(up, -0.01);
      P['shoulder' + s].quaternion.setFromRotationMatrix(m4);
      let hand;
      const custom = s === 'L' ? p.armL : p.armR;
      if (custom) hand = custom.clone();
      else if (lobby) hand = s === 'R' ? new THREE.Vector3(-0.33 - this.wide, 1.05, 0.12) : new THREE.Vector3(0.3 + this.wide * 1.2, 0.88, 0.12);
      else if (walk) {
        // arms swing against the legs, a little bent, hands loosely by the hips
        const sw = Math.sin(p.gait + (sx > 0 ? Math.PI : 0));
        hand = hipC.clone().addScaledVector(right, -sx * (0.225 + this.wide * 1.6 + st * 0.02)).add(v3.set(0, -0.03 + Math.abs(sw) * 0.05 * st, 0.07 + sw * 0.26 * st));
      } else if (sit) hand = hipC.clone().add(v3.set(sx * 0.2, 0.33, 0.42));
      else if (lift) hand = s === 'L' ? new THREE.Vector3(0.05, 1.35 - c * 0.2, 0.28) : new THREE.Vector3(-0.3, 0.72, 0.18);
      else if (bd) {
        // arms loose and out for balance: leading hand over the nose, trailing hand over the tail
        hand = hipC.clone().add(v3.set(-0.12 - p.flail * 0.2, 0.32 + p.flail * 0.6 + c * 0.1, sx * (0.42 + p.flail * 0.2)));
      } else {
        const sw = p.poleSwing * (s === 'L' ? 1 : -1);
        hand = hipC.clone().addScaledVector(right, -sx * (0.3 + this.wide + p.flail * 0.4)).addScaledVector(up, 0.12 + p.flail * 0.6).addScaledVector(fwd, 0.32 + sw * 0.12);
        hand.y += p.flail * 0.2;
      }
      const elbowPole = foot2 ? new THREE.Vector3(sx * 0.35, -0.3, -1).applyAxisAngle(Y, tw) : bd ? new THREE.Vector3(0.3, -0.7, sx * 0.6) : new THREE.Vector3(sx * 0.8, -0.6, -0.5).applyAxisAngle(Y, tw);
      Skier.ik(sh, hand, 0.29, 0.27, elbowPole, ikOut);
      if (this.v2j) this.v2.limb('ua', 'fa', s, sh, ikOut.mid, ikOut.end, elbowPole);
      for (const r of rigs) r.limb('ua', 'fa', s, sh, ikOut.mid, ikOut.end, elbowPole);
      Skier.seg(P['ua' + s], sh, ikOut.mid, 0.29);
      Skier.seg(P['fa' + s], ikOut.mid, ikOut.end, 0.26);
      const handM = P['hand' + s];
      v3.subVectors(ikOut.end, ikOut.mid).normalize();
      handM.position.copy(ikOut.end);
      handM.quaternion.setFromUnitVectors(Y, v3);
      const cuff = P['cuff' + s];
      cuff.position.copy(ikOut.end).addScaledVector(v3, -0.055);
      cuff.quaternion.copy(handM.quaternion);
      // pole hangs from the fist
      const pl = P['pole' + s];
      pl.position.copy(ikOut.end).addScaledVector(v3, 0.04);
      if (this.isBoard || foot2) { pl.visible = false; }
      else if (lobby) {
        pl.visible = s === 'L';
        pl.rotation.set(0.05, 0, -0.04);
        pl.position.set(0.31, 1.0, 0.16);
      } else if (lift) {
        pl.visible = s === 'R';
        pl.rotation.set(-0.5, 0, 0.12);
      } else {
        pl.visible = true;
        // pole tips trail behind and out, swinging forward for a pole plant
        pl.rotation.set(0.62 - c * 0.2 - p.poleSwing * 0.5 + (custom ? -0.9 : 0), 0, sx * (0.2 + p.flail * 0.8), "XYZ");
      }
    }
  }
}
