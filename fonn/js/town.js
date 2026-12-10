// Bærinn: the town at the foot of Fannfell. A main street of colourful tin-clad houses with the bar (Kráin),
// the ski shop and the lift kiosk; the Town Park comes down through the houses and finishes at the end of
// the street. Inside the bar (built as a closed room far off the map) there are stools, a fire and two
// pool tables. Players walk around here between runs; everything is merged by material so the whole
// town costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PARKS } from './parks.js?v=10';
import { height, centerX } from './terrain.js?v=10';
import { chaletGeometry, woodTexture, pineGeometry, treeMaterial, liftLineX, splitGroups, Batch, frameOf } from './world.js?v=10';
import { rng, clamp, lerp } from './util.js?v=10';

export const STREET = { x0: 150, x1: 505, z: 2078, half: 7 };
export const BOUNDS = { x0: 132, x1: 528, z0: 2034, z1: 2132 };
export const ROOM = { x: 3000, z: 1400, w: 24, d: 16, h: 4.2 };
const RX0 = ROOM.x - ROOM.w / 2, RX1 = ROOM.x + ROOM.w / 2, RZ0 = ROOM.z - ROOM.d / 2, RZ1 = ROOM.z + ROOM.d / 2;
export const BAR_DOOR_IN = { x: RX0 + 6, z: RZ0 + 1.4, heading: 0 };

// ------------------------------------------------------------------ helpers
const M4 = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));
const box = (w, h, d) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return g; };
const cyl = (r0, r1, h, seg = 12) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.translate(0, h / 2, 0); return g; };

function corrugatedTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  for (let x = 0; x < 256; x++) { const v = 205 + 40 * Math.sin(x / 256 * Math.PI * 2 * 52); g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`; g.fillRect(x, 0, 1, 64); }
  // a few streaks of weather
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(60,50,40,${Math.random() * 0.06})`; g.fillRect(Math.random() * 256, 0, 2 + Math.random() * 6, 64); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function streetTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#d9dde3'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) { const v = 190 + Math.random() * 60 | 0; g.fillStyle = `rgba(${v - 10},${v - 6},${v},0.35)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 2); }
  // packed tyre ruts along the street
  for (const y of [74, 100, 152, 178]) { g.fillStyle = 'rgba(140,140,150,0.13)'; g.fillRect(0, y, 256, 10); g.fillStyle = 'rgba(100,100,110,0.08)'; g.fillRect(0, y + 3, 256, 4); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// one texture for every sign in town
const SIGNS = [
  ['KRÁIN', 'Bar · Pool · Fire', '#ff5a36'],
  ['SKÍÐABÚÐIN', 'Skis · Boards · Gear', '#3aa0ff'],
  ['LYFTUR', 'Lifts to every park', '#ffd166'],
  ['HÓTEL FÖNN', 'Since 1962', '#9fd36a'],
  ['BAKARÍ', 'Kleinur · Kaffi', '#e889a8'],
];
function signAtlas() {
  const W = 1024, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H * SIGNS.length;
  const g = c.getContext('2d');
  SIGNS.forEach(([title, sub, color], i) => {
    const y = i * H;
    g.fillStyle = '#14161c'; g.fillRect(0, y, W, H);
    g.fillStyle = color; g.fillRect(0, y + H - 22, W, 22);
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 6; g.strokeRect(10, y + 10, W - 20, H - 20);
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.font = `${Math.round(H * 0.46)}px "Permanent Marker", Impact, sans-serif`;
    g.fillText(title, W / 2, y + H * 0.42);
    g.font = `600 ${Math.round(H * 0.13)}px "DM Sans", Arial, sans-serif`; g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(sub.toUpperCase(), W / 2, y + H * 0.77);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function signGeo(i, w = 4.2, h = 1.05) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv, n = SIGNS.length;
  for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / n);
  return g;
}

// ------------------------------------------------------------------ the town outside
/** houses: [x, z of the front wall, side (+1 front faces +z, -1 faces -z), w, d, wall height, floors, colour, sign] */
function townHouses() {
  const H = [];
  // north side of the street, fronts facing the street (+z)
  H.push([190, 2070, 1, 22, 12, 8.4, 3, '#f2efe8', 3]);
  H.push([255, 2070, 1, 14, 10, 6, 2, '#2f6fae', 1, 'shop']);
  H.push([300, 2070, 1, 10, 9, 5.6, 2, '#f1c232', 4]);
  H.push([345, 2070, 1, 11, 9, 6, 2, '#b83a2e']);
  H.push([455, 2070, 1, 7, 5, 3.4, 1, '#e8e2d6', 2, 'kiosk']);
  // south side, fronts facing north (-z)
  H.push([170, 2086, -1, 12, 10, 6, 2, '#5f8f6a']);
  H.push([225, 2086, -1, 10, 9, 5.6, 2, '#f2efe8']);
  H.push([300, 2086, -1, 18, 13, 6.5, 2, '#9b2d24', 0, 'bar']);
  H.push([360, 2086, -1, 12, 10, 6, 2, '#2e5d8c']);
  H.push([410, 2086, -1, 9, 8, 5.6, 2, '#e0a531']);
  H.push([468, 2086, -1, 12, 9, 6, 2, '#f2efe8']);
  // a row of houses down each side of the Town Park, outside its netting and lift
  const p = PARKS.find(q => q.id === 'town');
  if (p) {
    const cols = ['#b83a2e', '#2f6fae', '#f1c232', '#f2efe8', '#5f8f6a', '#9b2d24', '#e0a531'];
    let k = 0;
    for (const z of [1880, 1915, 1950, 1985, 2018]) {
      const x = centerX(p, z) - p.hw - 18;
      H.push([x, z, 0, 10, 9, 5.6, 2, cols[k++ % cols.length]]);
    }
    const lx = liftLineX(p);
    for (const z of [1895, 1935, 1975]) H.push([lx + 17, z, 0, 10, 9, 5.6, 2, cols[k++ % cols.length]]);
  }
  return H;
}

export function inTownArea(x, z) {
  if (x > 120 && x < 540 && z > 2030 && z < 2140) return true;
  return z > 1860 && x > 340 && x < 560;
}

export function buildTown(scene, grid) {
  const B = new Batch();
  const obstacles = [];   // axis-aligned boxes and circles the walker can't pass
  const spots = [];       // places to press E
  const r = rng(77);
  for (const h of townHouses()) {
    const [x, zf, side, w, d, hw, floors, color, sign, role] = h;
    const z = side === 0 ? zf : zf - side * d / 2;
    const ry = side < 0 ? Math.PI : 0;
    const y = Math.min(height(x - w / 2, z), height(x + w / 2, z), height(x, z - d / 2), height(x, z + d / 2)) - 0.4;
    const parts = splitGroups(chaletGeometry(w, d, hw, floors));
    const mtx = M4(x, y, z, ry);
    B.add('tin', parts[0], mtx, color);
    B.add('roof', parts[1], mtx);
    B.add('win', parts[2], mtx);
    B.add('frame', frameOf(parts[2]), mtx, '#f4f1ea');
    // a stone plinth so the house sits in the slope, and a chimney
    B.add('stone', box(w + 0.3, 1.0, d + 0.3), M4(x, y - 0.55, z, ry), '#6d6a66');
    B.add('stone', box(0.7, 1.6, 0.7), M4(x + w * 0.25 * (r() < 0.5 ? -1 : 1), y + hw + w * 0.18, z, ry), '#6d6a66');
    if (side !== 0) {
      const fz = zf + side * 0.06;
      // door and step
      B.add('trim', box(1.3, 2.25, 0.16), M4(x, y + 0.45, fz, ry), '#2a1d14');
      B.add('stone', box(2.2, 0.45, 1.0), M4(x, y + 0.05, zf + side * 0.5, ry), '#8a8680');
      if (sign !== undefined) {
        const sg = signGeo(sign, Math.min(w - 1, role === 'kiosk' ? 4.4 : 5.6), role === 'kiosk' ? 1.1 : 1.4);
        sg.translate(0, 0, 0.01);
        B.add('sign', sg, M4(x, y + (role === 'kiosk' ? 3.1 : 3.45), zf + side * 0.12, ry));
      }
      if (role) spots.push({ kind: role, x, z: zf + side * 1.3, r: role === 'kiosk' ? 2.6 : 2.2, label: { bar: 'Go into Kráin', shop: 'Ski shop', kiosk: 'Choose a park and go skiing' }[role] });
    }
    obstacles.push({ x0: x - (side === 0 ? w : w) / 2 - 0.3, x1: x + w / 2 + 0.3, z0: z - d / 2 - 0.3, z1: z + d / 2 + 0.3 });
    grid.add(x, z, Math.max(w, d) * 0.55);
  }
  // the street: plowed, packed snow with tyre ruts
  const sx = STREET.x1 - STREET.x0, segX = Math.ceil(sx / 4), wz = STREET.half * 2 + 6;
  const street = new THREE.PlaneGeometry(sx, wz, segX, 6);
  street.rotateX(-Math.PI / 2);
  const sp = street.attributes.position, suv = street.attributes.uv;
  for (let i = 0; i < sp.count; i++) {
    const X = sp.getX(i) + (STREET.x0 + STREET.x1) / 2, Z = sp.getZ(i) + STREET.z;
    sp.setXYZ(i, X, height(X, Z) + 0.04, Z);
    suv.setXY(i, X / 14, (Z - STREET.z) / wz + 0.5);
  }
  street.computeVertexNormals();
  B.add('street', street, null);
  // street lamps both sides, a few benches, and a big tree with lights at the east end
  const lampXs = [];
  for (let x = STREET.x0 + 12; x < STREET.x1 - 5; x += 26) lampXs.push(x);
  const lampPos = [];
  for (const x of lampXs) for (const z of [STREET.z - STREET.half - 0.4, STREET.z + STREET.half + 0.4]) {
    const y = height(x, z);
    B.add('iron', cyl(0.07, 0.1, 4.2, 8), M4(x, y, z), '#22252b');
    B.add('iron', box(0.08, 0.08, 0.9), M4(x, y + 4.15, z + (z < STREET.z ? 0.4 : -0.4)), '#22252b');
    lampPos.push([x, y + 4.0, z + (z < STREET.z ? 0.8 : -0.8)]);
    obstacles.push({ x: x, z: z, r: 0.3 });
  }
  for (const [x, z] of [[285, 2071.2], [318, 2084.8], [240, 2084.8]]) {
    const y = height(x, z);
    B.add('trim', box(1.8, 0.08, 0.5), M4(x, y + 0.45, z), '#5a3b28');
    B.add('trim', box(1.8, 0.5, 0.06), M4(x, y + 0.5, z + (z < STREET.z ? -0.22 : 0.22)), '#5a3b28');
    B.add('iron', box(0.08, 0.45, 0.45), M4(x - 0.8, y, z), '#22252b');
    B.add('iron', box(0.08, 0.45, 0.45), M4(x + 0.8, y, z), '#22252b');
    obstacles.push({ x0: x - 1, x1: x + 1, z0: z - 0.35, z1: z + 0.35 });
  }
  const mats = {
    tin: new THREE.MeshStandardMaterial({ map: corrugatedTexture(), vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.8 }),
    win: new THREE.MeshStandardMaterial({ color: 0x1c232c, emissive: 0xffa24a, emissiveIntensity: 0.12, roughness: 0.12, metalness: 0.4 }),
    frame: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
    iron: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }),
    sign: new THREE.MeshStandardMaterial({ map: signAtlas(), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.0 }),
    street: new THREE.MeshStandardMaterial({ map: streetTexture(), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2 }),
  };
  mats.sign.emissiveMap = mats.sign.map;
  mats.street.userData.noShadow = true;
  const group = B.build(mats);
  group.name = 'town';
  // lamp heads glow at night
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd89a, emissiveIntensity: 0.2 });
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 8), headMat, lampPos.length);
  const m = new THREE.Matrix4();
  lampPos.forEach((p, i) => heads.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2])));
  heads.computeBoundingSphere();
  group.add(heads);
  // the town tree
  const tx = 395, tz = STREET.z, ty = height(tx, tz);
  const tree = new THREE.Mesh(pineGeometry(1, false, 1), treeMaterial());
  tree.position.set(tx, ty - 0.3, tz); tree.scale.setScalar(1.25);
  tree.castShadow = true;
  group.add(tree);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 6, 5), new THREE.MeshBasicMaterial({ vertexColors: false, color: 0xffffff }), 70);
  const R2 = rng(5), cols = ['#ff5a36', '#ffd166', '#6fc3ff', '#9fd36a', '#ffffff'];
  for (let i = 0; i < 70; i++) {
    const t = R2(), a = R2() * Math.PI * 2, yy = 1.2 + t * 9.5, rr = (1 - t) * 3.1 + 0.3;
    bulbs.setMatrixAt(i, m.makeTranslation(tx + Math.cos(a) * rr, ty - 0.3 + yy * 1.0, tz + Math.sin(a) * rr));
    bulbs.setColorAt(i, new THREE.Color(cols[i % cols.length]));
  }
  bulbs.computeBoundingSphere();
  group.add(bulbs);
  obstacles.push({ x: tx, z: tz, r: 2.2 });
  scene.add(group);
  return {
    group, obstacles, spots, mats, headMat,
    update(night) {
      headMat.emissiveIntensity = 0.2 + night * 3.5;
      mats.sign.emissiveIntensity = night * 0.5;
      mats.win.emissiveIntensity = 0.12 + night * 1.4;
    },
  };
}

// ------------------------------------------------------------------ the bar (a closed room far off the map)
export function buildBar(scene) {
  const B = new Batch();
  const obstacles = [], spots = [], stools = [], tables = [];
  const { x: cx, z: cz, w, d, h } = ROOM;
  // floor, walls and ceiling (walls face inwards)
  const floor = new THREE.PlaneGeometry(w, d); floor.rotateX(-Math.PI / 2);
  const fuv = floor.attributes.uv; for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * w / 3, fuv.getY(i) * d / 3);
  B.add('floor', floor, M4(cx, 0, cz));
  const wall = (len, x, z, ry) => { const g = new THREE.PlaneGeometry(len, h); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 4, uv.getY(i) * h / 4); g.translate(0, h / 2, 0); B.add('logs', g, M4(x, 0, z, ry)); };
  wall(w, cx, RZ0, 0); wall(w, cx, RZ1, Math.PI); wall(d, RX0, cz, Math.PI / 2); wall(d, RX1, cz, -Math.PI / 2);
  const ceil = new THREE.PlaneGeometry(w, d); ceil.rotateX(Math.PI / 2); B.add('dark', ceil, M4(cx, h, cz), '#3a2a1e');
  for (let x = RX0 + 2; x < RX1; x += 3) B.add('dark', box(0.25, 0.3, d), M4(x, h - 0.3, cz), '#4a3424');
  // the door on the north wall, with a warm doormat
  B.add('dark', box(1.4, 2.3, 0.12), M4(BAR_DOOR_IN.x, 0, RZ0 + 0.06), '#2a1d14');
  B.add('felt', box(1.6, 0.02, 1.0), M4(BAR_DOOR_IN.x, 0, RZ0 + 0.8), '#5a2a22');
  spots.push({ kind: 'exit', x: BAR_DOOR_IN.x, z: RZ0 + 1.2, r: 1.8, label: 'Go outside' });
  // the bar counter along the east wall, shelves of bottles behind it
  const bx = RX1 - 4.6, bz0 = RZ0 + 2.5, bz1 = RZ1 - 3.5, bl = bz1 - bz0;
  B.add('dark', box(0.8, 1.05, bl), M4(bx, 0, (bz0 + bz1) / 2), '#5a3b28');
  B.add('dark', box(1.0, 0.07, bl + 0.1), M4(bx, 1.05, (bz0 + bz1) / 2), '#2e1f16');
  B.add('brass', box(0.04, 0.04, bl), M4(bx - 0.55, 0.22, (bz0 + bz1) / 2));
  for (const y of [1.2, 1.7, 2.2]) B.add('dark', box(0.4, 0.05, bl), M4(RX1 - 0.25, y, (bz0 + bz1) / 2), '#4a3424');
  const R = rng(31), bcol = ['#3f7d3a', '#7a3a1c', '#c9a64a', '#2d5a7a', '#d8d2c4', '#6b1f2a'];
  for (const y of [1.25, 1.75, 2.25]) for (let z = bz0 + 0.2; z < bz1 - 0.1; z += 0.22 + R() * 0.12) {
    const bh = 0.22 + R() * 0.14;
    B.add('glass', cyl(0.04, 0.045, bh, 7), M4(RX1 - 0.25 + (R() - 0.5) * 0.15, y, z), bcol[(R() * bcol.length) | 0]);
  }
  // taps on the counter
  for (const z of [bz0 + 3, bz0 + 3.5, bz0 + 4]) B.add('brass', cyl(0.025, 0.03, 0.4, 8), M4(bx + 0.2, 1.1, z));
  obstacles.push({ x0: bx - 0.55, x1: RX1, z0: bz0 - 0.1, z1: bz1 + 0.1 });
  // stools in front of the counter
  for (let z = bz0 + 0.8; z < bz1 - 0.4; z += 1.6) {
    const sx = bx - 1.05;
    B.add('brass', cyl(0.03, 0.03, 0.72, 8), M4(sx, 0, z));
    B.add('brass', cyl(0.2, 0.22, 0.03, 12), M4(sx, 0, z));
    B.add('felt', cyl(0.2, 0.19, 0.08, 14), M4(sx, 0.72, z), '#7a2a20');
    stools.push({ x: sx, z, heading: Math.PI / 2 });
    spots.push({ kind: 'stool', x: sx, z, r: 0.9, label: 'Sit at the bar', stool: stools[stools.length - 1] });
    obstacles.push({ x: sx, z, r: 0.25 });
  }
  // two pool tables
  const TL = 2.5, TW = 1.38;
  for (const [x, z] of [[RX0 + 5.5, cz - 1.6], [RX0 + 5.5, cz + 3.4]]) {
    B.add('dark', box(TL, 0.12, TW), M4(x, 0.7, z), '#3b2416');
    B.add('felt', box(TL - 0.24, 0.02, TW - 0.24), M4(x, 0.82, z), '#1f6b4a');
    for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) B.add('dark', box(0.14, 0.7, 0.14), M4(x + ox * (TL / 2 - 0.15), 0, z + oz * (TW / 2 - 0.15)), '#2e1c12');
    // cushions
    B.add('dark', box(TL, 0.08, 0.12), M4(x, 0.82, z - TW / 2 + 0.06), '#4a2c1a');
    B.add('dark', box(TL, 0.08, 0.12), M4(x, 0.82, z + TW / 2 - 0.06), '#4a2c1a');
    B.add('dark', box(0.12, 0.08, TW), M4(x - TL / 2 + 0.06, 0.82, z), '#4a2c1a');
    B.add('dark', box(0.12, 0.08, TW), M4(x + TL / 2 - 0.06, 0.82, z), '#4a2c1a');
    for (const [px, pz] of [[-1, -1], [0, -1], [1, -1], [-1, 1], [0, 1], [1, 1]]) B.add('black', cyl(0.07, 0.07, 0.025, 10), M4(x + px * (TL / 2 - 0.14), 0.825, z + pz * (TW / 2 - 0.14)));
    // a few balls racked on the felt
    const bcols = ['#f2c12e', '#2c5fb8', '#d23b2c', '#6b2d86', '#ef7d22', '#2a8a4a', '#8a1f1f', '#111111', '#ffffff'];
    let k = 0;
    for (let row = 0; row < 4; row++) for (let j = 0; j <= row; j++) { if (k >= 8) break; B.add('balls', new THREE.SphereGeometry(0.03, 10, 8), M4(x + 0.55 + row * 0.052, 0.86, z + (j - row / 2) * 0.06), bcols[k++]); }
    B.add('balls', new THREE.SphereGeometry(0.03, 10, 8), M4(x - 0.6, 0.86, z), '#ffffff');
    // a lamp over each table
    B.add('glow', box(1.4, 0.12, 0.35), M4(x, h - 0.9, z), '#ffd9a0');
    B.add('dark', box(0.02, 0.8, 0.02), M4(x, h - 0.8, z), '#111');
    tables.push({ x, z });
    spots.push({ kind: 'pool', x, z, r: 2.1, label: 'Play pool', table: tables.length - 1 });
    obstacles.push({ x0: x - TL / 2 - 0.15, x1: x + TL / 2 + 0.15, z0: z - TW / 2 - 0.15, z1: z + TW / 2 + 0.15 });
    // cues on a wall rack
  }
  for (let i = 0; i < 6; i++) B.add('dark', cyl(0.012, 0.016, 1.45, 6), M4(RX0 + 0.12, 0.25, cz - 0.6 + i * 0.2), '#c9a064');
  // fireplace on the south wall
  const fx = cx + 1.5;
  B.add('stone', box(2.6, 1.6, 0.8), M4(fx, 0, RZ1 - 0.4), '#5a5550');
  B.add('stone', box(1.6, 2.6, 0.6), M4(fx, 1.6, RZ1 - 0.3), '#5a5550');
  B.add('black', box(1.4, 0.9, 0.05), M4(fx, 0.25, RZ1 - 0.79));
  const fire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.8, 7, 1, true), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  fire.position.set(fx, 0.65, RZ1 - 0.95);
  obstacles.push({ x0: fx - 1.4, x1: fx + 1.4, z0: RZ1 - 1.0, z1: RZ1 });
  // round tables with chairs
  for (const [x, z] of [[cx + 0.5, cz - 3.5], [cx + 1.5, cz + 2], [cx - 2.5, cz + 5.6]]) {
    B.add('dark', cyl(0.55, 0.55, 0.05, 18), M4(x, 0.74, z), '#5a3b28');
    B.add('dark', cyl(0.05, 0.08, 0.74, 8), M4(x, 0, z), '#2e1c12');
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + 0.4, ox = Math.cos(a) * 0.95, oz = Math.sin(a) * 0.95;
      B.add('dark', box(0.42, 0.05, 0.42), M4(x + ox, 0.45, z + oz, -a), '#6b4a32');
      B.add('dark', box(0.42, 0.5, 0.05), M4(x + ox * 1.22, 0.45, z + oz * 1.22, Math.PI / 2 - a), '#6b4a32');
      for (const [lx, lz] of [[0.17, 0.17], [-0.17, 0.17], [0.17, -0.17], [-0.17, -0.17]]) B.add('dark', box(0.04, 0.45, 0.04), M4(x + ox + lx, 0, z + oz + lz), '#2e1c12');
    }
    B.add('glow', cyl(0.05, 0.05, 0.1, 8), M4(x, 0.79, z), '#ffb35a');
    obstacles.push({ x, z, r: 1.15 });
  }
  // lamps along the bar, a rug and pictures
  for (let z = bz0 + 1; z < bz1; z += 2.5) B.add('glow', cyl(0.16, 0.25, 0.25, 12), M4(bx - 0.2, h - 0.85, z), '#ffd9a0');
  B.add('felt', box(5, 0.015, 3.2), M4(cx + 1, 0, cz + 2), '#6b3a2a');
  for (const [x, z, ry, col] of [[cx - 4, RZ1 - 0.04, Math.PI, '#2d5a7a'], [cx + 6, RZ1 - 0.04, Math.PI, '#7a3a1c'], [RX0 + 0.04, cz + 4, Math.PI / 2, '#3f7d3a']]) {
    B.add('dark', box(1.3, 0.9, 0.04), M4(x, 1.6, z, ry), '#2a1d14');
    B.add('glass', box(1.1, 0.7, 0.05), M4(x, 1.7, z, ry), col);
  }
  const wood = woodTexture('#7a5236');
  const logs = woodTexture('#5e3e28');
  const mats = {
    floor: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.6 }),
    logs: new THREE.MeshStandardMaterial({ map: logs, roughness: 0.8 }),
    dark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    felt: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 0.9 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.2, emissive: 0x332211 }),
    balls: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
  };
  for (const k of ['floor', 'logs']) mats[k].userData.noShadow = true;
  const group = B.build(mats);
  // walls, ceiling and floor must not block the (fake, overhead) light
  for (const c of group.children) if (['floor', 'logs'].includes(c.name)) c.castShadow = false;
  group.add(fire);
  group.name = 'bar';
  group.visible = false;
  scene.add(group);
  return {
    group, obstacles, spots, stools, tables,
    bounds: { x0: RX0 + 0.35, x1: RX1 - 0.35, z0: RZ0 + 0.35, z1: RZ1 - 0.35 },
    update(t) { fire.scale.set(1 + Math.sin(t * 13) * 0.06, 1 + Math.sin(t * 9.3) * 0.12 + Math.sin(t * 21) * 0.05, 1); fire.material.opacity = 0.8 + Math.sin(t * 17) * 0.1; },
  };
}

// ------------------------------------------------------------------ walking about
export class Walker {
  constructor() {
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;
    this.vy = 0;
    this.air = false;
    this.gait = 0;
    this.sitting = null;
  }
  spawn(x, y, z, heading = 0) { this.pos.set(x, y, z); this.heading = heading; this.speed = 0; this.vy = 0; this.air = false; this.sitting = null; }

  /** env: { ground(x, z), bounds, obstacles, grid } */
  update(dt, inp, env, run = false) {
    if (this.sitting) return;
    // tank steering: left / right turn, forward / back walks; push hard or hold shift to jog
    const turn = clamp(inp.x, -1, 1), fwd = clamp(inp.y, -1, 1);
    this.heading -= turn * (2.4 - Math.min(1, this.speed / 5) * 0.8) * dt;
    const want = fwd > 0 ? fwd * (run || fwd > 0.92 ? 4.8 : 2.2) / (run ? 1 : 1) : fwd * 1.4;
    const k = 1 - Math.exp(-(Math.abs(want) > Math.abs(this.speed) ? 6 : 9) * dt);
    this.speed += (want - this.speed) * k;
    if (Math.abs(this.speed) < 0.02 && !fwd) this.speed = 0;
    const sx = Math.sin(this.heading), sz = Math.cos(this.heading);
    let nx = this.pos.x + sx * this.speed * dt, nz = this.pos.z + sz * this.speed * dt;
    // push out of anything solid
    const rad = 0.34;
    for (let it = 0; it < 2; it++) {
      for (const o of env.obstacles) {
        if (o.r !== undefined) {
          const dx = nx - o.x, dz = nz - o.z, dd = Math.hypot(dx, dz), m = o.r + rad;
          if (dd < m && dd > 1e-6) { nx = o.x + dx / dd * m; nz = o.z + dz / dd * m; }
        } else if (nx > o.x0 - rad && nx < o.x1 + rad && nz > o.z0 - rad && nz < o.z1 + rad) {
          const pushes = [[o.x0 - rad - nx, 0], [o.x1 + rad - nx, 0], [0, o.z0 - rad - nz], [0, o.z1 + rad - nz]];
          pushes.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
          nx += pushes[0][0]; nz += pushes[0][1];
        }
      }
      if (env.grid) { const t = env.grid.hit(nx, nz); if (t && t[2] < 3) { const dx = nx - t[0], dz = nz - t[1], dd = Math.hypot(dx, dz) || 1, m = t[2] + rad; nx = t[0] + dx / dd * m; nz = t[1] + dz / dd * m; } }
    }
    const b = env.bounds;
    nx = clamp(nx, b.x0, b.x1); nz = clamp(nz, b.z0, b.z1);
    const moved = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    this.pos.x = nx; this.pos.z = nz;
    // jump and gravity
    const g = env.ground(nx, nz);
    if (inp.jump && !this.air && !this._jumpHeld) { this.vy = 4.2; this.air = true; }
    this._jumpHeld = inp.jump;
    if (this.air) {
      this.vy -= 12 * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= g) { this.pos.y = g; this.air = false; this.vy = 0; }
    } else this.pos.y = damp1(this.pos.y, g, 20, dt);
    this.gait += moved / 0.78 * Math.PI * Math.sign(this.speed || 1);
    this.moved = moved / Math.max(dt, 1e-4);
  }

  pose() {
    if (this.sitting) return { mode: 'sit', stride: 0, crouch: 0, legTuck: 0, flail: 0, armL: null, armR: null, skiPitch: 0, skiYaw: 0, skiRoll: 0, head: 0 };
    const sp = Math.abs(this.moved || 0);
    return { mode: 'walk', gait: this.gait, stride: Math.min(1.25, sp / 1.7), crouch: 0, legTuck: this.air ? 0.25 : 0, flail: 0, armL: null, armR: null, skiPitch: 0, skiYaw: 0, skiRoll: 0, head: 0, lean: 0, side: 0, twist: 0 };
  }
}
const damp1 = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
