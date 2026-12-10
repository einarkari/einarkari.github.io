// Everything on the mountain that is not the snow itself: sky and light, forests, the village,
// the park furniture (kickers, rails, boxes, start gates) and the drag lifts.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PARKS } from './parks.js?v=8';
import { height, natural, profile, kickerHeight, parkAt, allRails, makeSnowMaterial, AREA, centerX, FENCE, fenceSpan } from './terrain.js?v=8';
import { rng, clamp, smooth, lerp } from './util.js?v=8';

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

// ------------------------------------------------------------------ trees
export function pineGeometry(snowy = 1, lite = false) {
  const parts = [];
  const green = new THREE.Color('#1d3b2c'), green2 = new THREE.Color('#2b5140'), snow = new THREE.Color('#eef3f8');
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 2.4, lite ? 4 : 6, 1, lite);
  trunk.translate(0, 1.2, 0);
  paint(trunk, () => new THREE.Color('#3b2a20'));
  parts.push(trunk);
  const layers = lite ? 4 : 6; // lite: about a fifth of the triangles, for tablets
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const r = lerp(2.4, 0.6, t), h = lerp(2.8, 1.9, t) * (lite ? 1.25 : 1), y = 1.3 + i * 1.35 * 5 / (layers - 1);
    const seg = lite ? 7 : 11;
    const cone = new THREE.ConeGeometry(r, h, seg, lite ? 1 : 2, true);
    // ragged branch tips that hang down under their snow
    const p = cone.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), z = p.getZ(k), yy = p.getY(k);
      const ang = Math.atan2(z, x), rr = Math.hypot(x, z);
      const tip = 1 + 0.22 * Math.sin(ang * 7 + i * 1.7) + 0.08 * Math.sin(ang * 13 + i);
      if (yy < -h / 2 + 0.01) { p.setX(k, x * tip); p.setZ(k, z * tip); p.setY(k, yy - 0.3 - 0.25 * (tip - 1) * 2 + Math.sin(k * 2.3) * 0.08); }
      else if (rr > 0.01) { const m = 1 + (tip - 1) * 0.4; p.setX(k, x * m); p.setZ(k, z * m); }
    }
    cone.computeVertexNormals();
    cone.translate(0, y + h / 2, 0);
    const nrm = cone.attributes.normal, pos = cone.attributes.position;
    paint(cone, k => {
      const up = nrm.getY(k), rel = (pos.getY(k) - y) / h;
      const s = clamp((up - 0.3) * 2.4 + rel * 0.5 - 0.1 + Math.sin(k * 1.9) * 0.12, 0, 1) * snowy;
      return green.clone().lerp(green2, rel * 0.5 + Math.sin(k * 0.7) * 0.1).lerp(snow, s);
    });
    parts.push(cone);
  }
  return mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)));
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

export function buildForest(scene, quality, grid) {
  const count = { low: 3000, medium: 7000, high: 11000, ultra: 15000 }[quality] || 9000;
  const r = rng(1234);
  const mats = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const geo = pineGeometry(1, quality === 'low');
  const inst = new THREE.InstancedMesh(geo, mats, count);
  inst.castShadow = quality === 'high' || quality === 'ultra';
  inst.receiveShadow = false;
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
    if (z > 1930 && Math.abs(x) < 420) continue; // village
    if (Math.abs(x) < 26 && z < 140) continue;
    const e = 1.2;
    const sl = Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e);
    if (sl > 0.85) continue;
    const sc = 0.65 + r() * 0.75;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28);
    s.set(sc * (0.85 + r() * 0.3), sc * (0.9 + r() * 0.35), sc * (0.85 + r() * 0.3));
    p.set(x, y - 0.3, z);
    m.compose(p, q, s);
    inst.setMatrixAt(n++, m);
    grid.add(x, z, 0.55 * sc);
  }
  inst.count = n;
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  scene.add(inst);
  // birches around the jib garden
  const jib = PARKS.find(pk => pk.id === 'jib');
  const bc = 260;
  const birch = new THREE.InstancedMesh(birchGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), bc);
  birch.castShadow = inst.castShadow;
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
  return { inst, birch, pine: geo };
}

// ------------------------------------------------------------------ textures for buildings and signs
function woodTexture(base = '#5a3b28') {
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
    new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ color: 0x2a2015, emissive: 0xffa24a, emissiveIntensity: 0.9, roughness: 0.3 }),
  ];
}

export function buildVillage(scene, grid) {
  const r = rng(99);
  const mats = chaletMaterials();
  const group = new THREE.Group();
  const geos = [chaletGeometry(9, 8, 6), chaletGeometry(12, 10, 8.4, 3), chaletGeometry(7, 7, 5.6), chaletGeometry(10, 14, 6)];
  for (let i = 0; i < 46; i++) {
    const x = lerp(-420, 420, r()), z = lerp(1985, 2210, r());
    if (Math.abs(x) < 40 && z < 2080) continue; // the plaza at the bottom of the runs
    if (PARKS.some(pk => Math.abs(x - liftLineX(pk)) < 14 && z < pk.z1 + 30)) continue;
    const pa = parkAt(x, z); if (pa && pa.w > 0.1) continue;
    const m = new THREE.Mesh(geos[(r() * geos.length) | 0], mats);
    m.position.set(x, natural(x, z) - 0.6, z);
    m.rotation.y = Math.round(r() * 3) * Math.PI / 2 + (r() - 0.5) * 0.2;
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    grid.add(x, z, 6.5);
  }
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
  const group = new THREE.Group();
  for (const R of rails) {
    const col = new THREE.MeshStandardMaterial({ color: R.park.color, roughness: 0.55 });
    const mid = R.a.clone().add(R.b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), R.dir);
    if (R.type === 'rail') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, R.len, 14), metal);
      tube.position.copy(mid).y -= 0.04; tube.quaternion.copy(q);
      tube.castShadow = true;
      group.add(tube);
      const n = Math.max(2, Math.round(R.len / 3) + 1);
      for (let i = 0; i < n; i++) {
        const pt = R.a.clone().lerp(R.b, (i + 0.5) / n);
        const gy = height(pt.x, pt.z);
        const h = pt.y - 0.08 - gy + 0.3;
        const ps = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, h, 8), post);
        ps.position.set(pt.x, gy - 0.3 + h / 2, pt.z); ps.castShadow = true;
        group.add(ps);
      }
    } else {
      const w = 0.5;
      const g = new THREE.BoxGeometry(w, 0.06, R.len);
      const top = new THREE.Mesh(g, metal);
      top.position.copy(mid).y -= 0.03;
      top.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), R.dir);
      top.castShadow = true;
      group.add(top);
      const gy = height(mid.x, mid.z);
      const hh = mid.y - 0.06 - gy + 0.4;
      const side = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, hh, R.len), col);
      side.position.set(mid.x, gy - 0.4 + hh / 2, mid.z);
      side.quaternion.copy(top.quaternion);
      side.castShadow = true;
      group.add(side);
    }
  }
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
    for (let i = 0; i <= n; i++) {
      const z = this.zBottom - i * this.span;
      const gy = this.groundY(z, this.x);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 7.2, 10), blue);
      tower.position.set(this.x, gy + 3.4, z); tower.castShadow = true;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.0, 10), red);
      collar.position.set(this.x, gy + 0.3, z);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 0.22), blue);
      arm.position.set(this.x, gy + 6.9, z); arm.castShadow = true;
      this.group.add(tower, collar, arm);
      for (const sx of [-1, 1]) {
        const sheave = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14), steel);
        sheave.rotation.x = Math.PI / 2; sheave.position.set(this.x + sx * 1.3, gy + 6.65, z);
        this.group.add(sheave);
      }
    }
    // cables
    for (const cx of [this.trackX, this.downX]) {
      const pts = [];
      for (let z = this.zBottom; z >= this.zTop - 0.01; z -= 4) pts.push(new THREE.Vector3(cx, this.cableY(z), z));
      const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.018, 4), steel);
      this.group.add(cable);
    }
    // stations: a hut at the bottom, a bull wheel at the top
    const mats = chaletMaterials();
    const hut = new THREE.Mesh(chaletGeometry(4, 4, 3, 1), mats);
    hut.position.set(this.x + this.side * 6, this.groundY(this.zBottom + 4, this.x + this.side * 6) - 0.3, this.zBottom + 4);
    hut.castShadow = true;
    this.group.add(hut);
    for (const z of [this.zBottom, this.zTop]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.08, 6, 24), steel);
      wheel.rotation.x = Math.PI / 2; wheel.position.set(this.x, this.groundY(z, this.x) + 6.7, z);
      this.group.add(wheel);
    }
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
