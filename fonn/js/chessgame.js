// Outdoor chess in town. Three wooden chess tables stand down the middle of the main street; two have a regular
// sitting at them (pondering a position on their own) and the third is free, so anyone walking past can be
// asked for a game. A game is filmed like a body cam: a wide, barrel-distorted lens strapped to your chest,
// with a timestamp, grain and the odd jolt, so you see your own arms reach out and move the pieces and the
// person across the table think, look up at you and play their move with their hand.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Chess, bestMove } from './chess.js?v=14';
import { height } from './terrain.js?v=14';
import { Batch, photoTexture } from './world.js?v=14';
import { STREET } from './town.js?v=14';

export const SQ = 0.05;                 // a square is 5 cm: a tournament-size board
const TOP = 0.72;                       // table top height
const BOARD_Y = TOP + 0.022;            // the playing surface
const SEAT = 0.66;                      // seat distance from the table centre
const SEAT_H = 0.46;
// along the middle of the street, clear of the walkers' lanes, the lamps and the town tree
export const TABLES = [
  { x: 343, z: STREET.z, resident: 0 },  // Gunnar
  { x: 366, z: STREET.z, resident: 1 },  // Hrafn
  { x: 428, z: STREET.z, resident: -1 }, // free: ask someone walking past
];
// what the regulars are looking at while they wait for a game
const STUDIES = ['r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R1BQKB1R w KQ - 0 8', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10'];

const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ Staunton pieces (lathe profiles, mm)
function lathe(pts, seg = 18) {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * 0.001, y * 0.001)), seg);
  return g;
}
function ball(r, y, seg = 12) { const g = new THREE.SphereGeometry(r * 0.001, seg, seg * 0.7); g.translate(0, y * 0.001, 0); return g; }
const BASE = s => [[0, 0], [15 * s, 0], [15.4 * s, 1.5], [15 * s, 3], [13.2 * s, 4.6], [13.8 * s, 6.4], [12.6 * s, 8], [10.5 * s, 9.4]];
function clean(g) { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; }
function merge(list) { return mergeGeometries(list.map(clean)); }
export function pieceGeos() {
  const pawn = merge([lathe([...BASE(0.88), [7.5, 11], [5.6, 18], [4.8, 26], [8.6, 28], [8.8, 29.6], [5.2, 31], [0, 31]]), ball(8.2, 38)]);
  const rookTop = [];
  for (let i = 0; i < 6; i++) { const g = new THREE.BoxGeometry(0.0062, 0.006, 0.0042); g.translate(0, 0.0515, 0.0098); g.rotateY(i / 6 * Math.PI * 2); rookTop.push(g); }
  const rook = merge([lathe([...BASE(1), [9.8, 12], [8.6, 20], [8.2, 40], [11.4, 42], [11.6, 48.6], [0, 48.6]]), ...rookTop]);
  // knight: a horse's head cut out of a 13 mm plank and bevelled, on a turned base
  const sh = new THREE.Shape();
  const K = [[-9, 9], [9, 9], [10, 18], [8.5, 27], [12, 33], [18.5, 37.5], [22, 41.5], [21.5, 45], [17.5, 47.5], [11, 48], [8, 52], [5.5, 58], [2.5, 61], [0, 57.5], [-3.5, 59], [-6, 54.5], [-10, 47], [-12, 38], [-11.5, 27], [-10, 18]];
  sh.moveTo(K[0][0] * 0.001, K[0][1] * 0.001);
  for (let i = 1; i < K.length; i++) sh.lineTo(K[i][0] * 0.001, K[i][1] * 0.001);
  const head = new THREE.ExtrudeGeometry(sh, { depth: 0.0105, bevelEnabled: true, bevelThickness: 0.0022, bevelSize: 0.0018, bevelSegments: 3, curveSegments: 4 });
  head.translate(0, 0, -0.00525);
  head.rotateY(-Math.PI / 2); // the nose looks along -z, turned by the instance to face the opponent
  const mane = new THREE.BoxGeometry(0.004, 0.026, 0.006); mane.rotateX(-0.35); mane.translate(0, 0.045, 0.009);
  const knight = merge([lathe([...BASE(1), [9.5, 11], [0, 11]]), head, mane]);
  const bishop = merge([lathe([...BASE(0.95), [7, 13], [5.2, 24], [4.6, 40], [8.8, 42], [8.8, 44], [5, 45.5], [6.4, 47.5], [8.8, 51], [8.8, 56], [6.8, 61], [3.6, 65], [0, 66.5]]), ball(2.8, 68.5, 10)]);
  const crown = [];
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; const g = new THREE.SphereGeometry(0.0021, 8, 6); g.translate(Math.cos(a) * 0.0107, 0.0738, Math.sin(a) * 0.0107); crown.push(g); }
  const queen = merge([lathe([...BASE(1.05), [7.2, 14], [5.4, 30], [5, 50], [9.8, 53], [9.8, 55.5], [6, 57], [6.8, 59], [10.6, 68], [11.8, 73], [8.6, 74], [7.4, 72], [0, 77]]), ...crown, ball(3.6, 79.5, 12)]);
  const cross1 = new THREE.BoxGeometry(0.004, 0.017, 0.004); cross1.translate(0, 0.0905, 0);
  const cross2 = new THREE.BoxGeometry(0.0115, 0.004, 0.004); cross2.translate(0, 0.0915, 0);
  const king = merge([lathe([...BASE(1.08), [7.6, 15], [5.8, 32], [5.3, 54], [10, 57], [10, 59.5], [6.4, 61], [7, 63], [10.6, 72], [11.2, 77], [8.8, 79], [4.5, 81], [3.4, 82.5], [0, 82.5]]), cross1, cross2]);
  return { p: pawn, r: rook, n: knight, b: bishop, q: queen, k: king };
}

// ------------------------------------------------------------------ the board: maple and walnut veneer
function boardTexture() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const B = 46, sq = (S - 2 * B) / 8;
  const paint = () => {
    g.fillStyle = '#3a2416'; g.fillRect(0, 0, S, S);
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const light = (r + f) % 2 === 1;
      g.fillStyle = light ? '#e2c592' : '#6b4127';
      g.fillRect(B + f * sq, B + (7 - r) * sq, sq, sq);
    }
  };
  paint();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  // the photo veneer goes on top once it loads: each square gets its own patch of grain, alternating direction
  const img = new Image();
  img.onload = () => {
    paint();
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = B + f * sq, y = B + (7 - r) * sq, light = (r + f) % 2 === 1;
      g.save(); g.beginPath(); g.rect(x, y, sq, sq); g.clip();
      g.globalAlpha = 0.55; g.globalCompositeOperation = 'multiply';
      const ox = ((r * 37 + f * 91) % 7) * 60, oy = ((r * 13 + f * 29) % 5) * 70;
      if ((r + f) % 2) { g.translate(x + sq / 2, y + sq / 2); g.rotate(Math.PI / 2); g.translate(-x - sq / 2, -y - sq / 2); }
      g.drawImage(img, ox, oy, 180, 180, x - 2, y - 2, sq + 4, sq + 4);
      g.restore();
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      if (!light) { g.fillStyle = 'rgba(40,20,10,0.12)'; g.fillRect(x, y, sq, sq); }
    }
    // border: walnut with a thin boxwood stringing line, and the coordinates
    g.save(); g.globalAlpha = 0.5; g.globalCompositeOperation = 'multiply';
    for (const [x, y, w, h] of [[0, 0, S, B], [0, S - B, S, B], [0, 0, B, S], [S - B, 0, B, S]]) g.drawImage(img, 0, 0, 400, 400, x, y, w, h);
    g.restore();
    g.strokeStyle = '#d9bc86'; g.lineWidth = 3; g.strokeRect(B - 6, B - 6, S - 2 * B + 12, S - 2 * B + 12);
    g.fillStyle = 'rgba(232,210,170,0.85)'; g.font = '600 22px "DM Sans", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      g.fillText('abcdefgh'[i], B + (i + 0.5) * sq, S - B / 2);
      g.fillText(String(i + 1), B / 2, B + (7 - i + 0.5) * sq);
    }
    t.needsUpdate = true;
  };
  img.src = 'tex/wood.jpg?v=14';
  return t;
}

// ------------------------------------------------------------------ tables, stools and things on them
export function buildChessTables(scene) {
  const B = new Batch();
  const obstacles = [], spots = [];
  const M4 = (x, y, z, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
  const box = (w, h, d) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return g; };
  const cyl = (r0, r1, h, s = 16) => { const g = new THREE.CylinderGeometry(r0, r1, h, s); g.translate(0, h / 2, 0); return g; };
  const boards = [];
  TABLES.forEach((T, k) => {
    const y = height(T.x, T.z);
    T.y = y;
    // a heavy cast-iron pedestal and a thick larch top, oiled dark, with the board set into it
    B.add('iron', cyl(0.3, 0.34, 0.05, 20), M4(T.x, y, T.z));
    B.add('iron', cyl(0.07, 0.1, 0.62, 14), M4(T.x, y + 0.05, T.z));
    B.add('iron', cyl(0.16, 0.08, 0.06, 16), M4(T.x, y + 0.66, T.z));
    B.add('wood', box(0.82, 0.045, 0.82), M4(T.x, y + TOP - 0.045, T.z), '#8a5a36');
    B.add('wood', box(0.86, 0.03, 0.86), M4(T.x, y + TOP - 0.075, T.z), '#6e4529');
    // a thin rim of snow on the table edge where nobody wipes it
    B.add('snow', box(0.84, 0.012, 0.03), M4(T.x, y + TOP, T.z - 0.41), '#f3f6fa');
    B.add('snow', box(0.84, 0.012, 0.03), M4(T.x, y + TOP, T.z + 0.41), '#f3f6fa');
    // two stools, one each end
    for (const sx of [-1, 1]) {
      const sxp = T.x + sx * SEAT;
      B.add('wood', cyl(0.19, 0.19, 0.06, 18), M4(sxp, y + SEAT_H - 0.06, T.z), '#7a4e30');
      B.add('iron', cyl(0.05, 0.07, SEAT_H - 0.06, 10), M4(sxp, y, T.z));
      B.add('iron', cyl(0.18, 0.2, 0.03, 16), M4(sxp, y, T.z));
      obstacles.push({ x: sxp, z: T.z, r: 0.25 });
    }
    // a lantern and a thermos with a cup on the corner (it is cold out)
    const lx = T.x + 0.33, lz = T.z - 0.33;
    B.add('iron', box(0.1, 0.012, 0.1), M4(lx, y + TOP, lz), '#1d1f24');
    B.add('glow', box(0.075, 0.13, 0.075), M4(lx, y + TOP + 0.012, lz), '#ffcf85');
    B.add('iron', box(0.1, 0.015, 0.1), M4(lx, y + TOP + 0.142, lz), '#1d1f24');
    B.add('iron', cyl(0.004, 0.004, 0.05, 6), M4(lx, y + TOP + 0.157, lz), '#1d1f24');
    for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) B.add('iron', box(0.008, 0.13, 0.008), M4(lx + ox * 0.042, y + TOP + 0.012, lz + oz * 0.042), '#1d1f24');
    const tx = T.x + 0.34, tz = T.z + 0.31;
    B.add('thermos', cyl(0.036, 0.036, 0.25, 18), M4(tx, y + TOP, tz), '#8d949c');
    B.add('thermos', cyl(0.04, 0.04, 0.035, 18), M4(tx, y + TOP + 0.25, tz), '#2b2e33');
    B.add('thermos', cyl(0.036, 0.03, 0.07, 18), M4(tx - 0.08, y + TOP, tz + 0.02), '#e9e3d6');
    B.add('coffee', cyl(0.031, 0.031, 0.002, 16), M4(tx - 0.08, y + TOP + 0.06, tz + 0.02), '#3a2214');
    // a wooden chess clock beside the board
    const cx = T.x + 0.02, cz = T.z + 0.335;
    B.add('wood', box(0.16, 0.075, 0.07), M4(cx, y + TOP, cz), '#5d3a22');
    for (const ox of [-0.04, 0.04]) {
      const g = new THREE.CircleGeometry(0.024, 20); g.rotateY(-Math.PI / 2);
      B.add('dial', g, M4(cx - 0.036, y + TOP + 0.04, cz + ox), '#f1ece0');
      B.add('iron', cyl(0.006, 0.006, 0.012, 8), M4(cx, y + TOP + 0.075, cz + ox), '#d0b064');
    }
    obstacles.push({ x: T.x, z: T.z, r: 0.48 });
    spots.push({ kind: 'chess', table: k, x: T.x - SEAT - 0.35, z: T.z, r: 1.2, label: 'Play chess' });
    // the board itself (its own texture)
    const bg = new THREE.BoxGeometry(8 * SQ + 0.05, 0.02, 8 * SQ + 0.05);
    bg.translate(T.x, y + TOP + 0.01, T.z);
    // top face uv: rotate so a1 sits at the player's left (−z) near corner (−x)
    const uv = bg.attributes.uv, pos = bg.attributes.position, nrm = bg.attributes.normal, half = (8 * SQ + 0.05) / 2;
    for (let i = 0; i < uv.count; i++) if (nrm.getY(i) > 0.5) uv.setXY(i, (pos.getZ(i) - T.z + half) / (2 * half), (pos.getX(i) - T.x + half) / (2 * half));
    boards.push(bg);
  });
  const wood = photoTexture('tex/wood.jpg?v=14', { size: 512 });
  const mats = {
    iron: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.7, color: 0x2a2c31 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, map: wood, roughness: 0.5 }),
    snow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    glow: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffb45a, emissiveIntensity: 0.6, roughness: 0.3 }),
    thermos: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3 }),
    coffee: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1 }),
    dial: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }),
  };
  const group = B.build(mats);
  group.name = 'chess';
  const bmat = new THREE.MeshPhysicalMaterial({ map: boardTexture(), roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const board = new THREE.Mesh(mergeGeometries(boards), [bmat]);
  board.geometry.clearGroups(); board.geometry.addGroup(0, Infinity, 0);
  board.material = bmat;
  board.receiveShadow = true; board.castShadow = true;
  group.add(board);
  scene.add(group);
  return { group, obstacles, spots, mats };
}

// fine, straight turned-wood grain for the pieces (a light texture: the instance colour stains it)
function grainTexture() {
  const W = 256, c = document.createElement('canvas'); c.width = c.height = W;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, W);
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const x = R() * W, a = 0.03 + R() * 0.06;
    g.strokeStyle = `rgba(90,55,25,${a})`; g.lineWidth = 0.5 + R() * 1.6;
    g.beginPath(); g.moveTo(x, 0);
    for (let y = 0; y <= W; y += 16) g.lineTo(x + Math.sin(y * 0.03 + i) * 2.5, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ pieces on every table (6 instanced meshes)
const KINDS = ['p', 'n', 'b', 'r', 'q', 'k'];
class PieceSets {
  constructor(scene) {
    const geos = pieceGeos();
    const wood = photoTexture('tex/wood.jpg?v=14', { size: 512 });
    this.mat = new THREE.MeshPhysicalMaterial({ map: grainTexture(), roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15, color: 0xffffff });
    this.max = 32 * TABLES.length;
    this.meshes = {};
    for (const k of KINDS) {
      const m = new THREE.InstancedMesh(geos[k], this.mat, this.max);
      m.castShadow = true; m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.setColorAt(0, new THREE.Color());
      this.meshes[k] = m;
      scene.add(m);
    }
    this.WHITE = new THREE.Color('#f0d6a4');  // boxwood
    this.BLACK = new THREE.Color('#2a1a12');  // ebony-stained
  }
  /** pieces: [{ p, pos, rot, white }] for all tables, drawn this frame */
  draw(all) {
    const n = {}; for (const k of KINDS) n[k] = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
    for (const pc of all) {
      const k = pc.p.toLowerCase(), M = this.meshes[k], i = n[k]++;
      q.setFromAxisAngle(Y, pc.rot || 0);
      if (pc.tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pc.tilt));
      M.setMatrixAt(i, m.compose(pc.pos, q, s));
      M.setColorAt(i, pc.white ? this.WHITE : this.BLACK);
    }
    for (const k of KINDS) { const M = this.meshes[k]; M.count = n[k]; M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true; }
  }
}

// ------------------------------------------------------------------ the body-cam lens
const LENS = { k: 0.2, zoom: 0.84 };
/** screen uv (0..1) -> the uv in the undistorted render it shows */
export function lensUV(u, v, aspect) {
  const cx = (u - 0.5) * aspect, cy = v - 0.5;
  const f = (1 + LENS.k * (cx * cx + cy * cy)) * LENS.zoom;
  return [0.5 + (u - 0.5) * f, 0.5 + cy * f];
}
function lensMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { tScene: { value: null }, aspect: { value: 1 }, time: { value: 0 }, k: { value: LENS.k }, zoom: { value: LENS.zoom }, jolt: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tScene; uniform float aspect, time, k, zoom, jolt; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 37.0) * 43758.5453); }
      vec2 lens(vec2 uv, float s){ vec2 c = uv - 0.5; vec2 p = vec2(c.x * aspect, c.y); float f = (1.0 + k * s * dot(p, p)) * zoom; return 0.5 + c * f; }
      void main(){
        vec2 uv = vUv;
        uv.y += sin(uv.y * 300.0 + time * 40.0) * 0.0006 * jolt;
        vec3 col;
        col.r = texture2D(tScene, lens(uv, 1.035)).r;
        col.g = texture2D(tScene, lens(uv, 1.0)).g;
        col.b = texture2D(tScene, lens(uv, 0.965)).b;
        vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
        float vig = smoothstep(1.05, 0.35, length(c));
        col *= mix(0.45, 1.0, vig);
        // body cams: a little flat and cold, crushed blacks, sensor grain
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(l), col, 0.82) * vec3(0.97, 1.0, 1.04);
        col += (hash(vUv * 900.0) - 0.5) * 0.035;
        gl_FragColor = vec4(max(col, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false, toneMapped: true,
  });
}

// ------------------------------------------------------------------ the game
const FILES = 'abcdefgh';
export class ChessTown {
  /** deps: { scene, camera, renderer, sound, me (Skier), ui (element ids) } */
  constructor(deps) {
    Object.assign(this, deps);
    const built = buildChessTables(this.scene);
    this.group = built.group; this.obstacles = built.obstacles; this.spots = built.spots;
    this.sets = new PieceSets(this.scene);
    if (this.quality === 'low') { this.group.traverse(o => { o.castShadow = false; }); for (const m of Object.values(this.sets.meshes)) m.castShadow = false; }
    this.tables = TABLES.map((T, k) => ({ ...T, k, chess: new Chess(T.resident >= 0 ? STUDIES[k % STUDIES.length] : undefined), npc: null, tmp: [], idleT: Math.random() * 10 }));
    this.open_ = false;
    this.rt = null;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lensMaterial());
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.ray = new THREE.Raycaster();
    // markers: selected square, last move, legal targets
    const mk = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    const sqG = new THREE.PlaneGeometry(SQ, SQ); sqG.rotateX(-Math.PI / 2);
    this.selMesh = new THREE.Mesh(sqG, mk(0xffd166, 0.42)); this.selMesh.visible = false;
    this.lastMesh = [new THREE.Mesh(sqG, mk(0x9fd36a, 0.3)), new THREE.Mesh(sqG, mk(0x9fd36a, 0.3))]; for (const m of this.lastMesh) m.visible = false;
    const dg = new THREE.CircleGeometry(SQ * 0.17, 20); dg.rotateX(-Math.PI / 2);
    this.dots = new THREE.InstancedMesh(dg, mk(0x14161c, 0.45), 32); this.dots.count = 0; this.dots.frustumCulled = false;
    this.marks = new THREE.Group(); this.marks.add(this.selMesh, ...this.lastMesh, this.dots); this.marks.visible = false;
    this.scene.add(this.marks);
    this.residents = new Map();
  }

  // squares <-> world. White sits on the -x side; files run a..h towards +z.
  sqPos(T, i, out = new THREE.Vector3()) { const f = i & 7, r = i >> 3; return out.set(T.x + (r - 3.5) * SQ, T.y + BOARD_Y, T.z + (f - 3.5) * SQ); }
  seat(T, side) { return new THREE.Vector3(T.x + side * SEAT, T.y + SEAT_H, T.z); }
  /** where the player stands to sit down */
  playerRoot(T) { return { x: T.x - SEAT, z: T.z, heading: Math.PI / 2 }; }

  /** regulars sit at their tables; call once the people are loaded */
  setPeople(persons) { this.persons = persons; }
  seatResident(T, person) {
    T.npc = person; T.npcSide = 1;
    person.root.position.set(T.x + SEAT, T.y, T.z);
    person.root.rotation.set(0, -Math.PI / 2, 0);
    if (!person.root.parent) this.scene.add(person.root);
    person.root.visible = true;
  }

  // ------------------------------------------------------------------ per-frame (also when not playing)
  update(dt, camPos) {
    this.time = (this.time || 0) + dt;
    const all = [];
    for (const T of this.tables) {
      // the idle tables still draw their position
      if (!(this.open_ && this.T === T)) {
        for (let i = 0; i < 64; i++) { const p = T.chess.b[i]; if (p) all.push({ p, pos: this.sqPos(T, i), white: p === p.toUpperCase(), rot: p === p.toUpperCase() ? Math.PI / 2 : -Math.PI / 2 }); }
        if (T.npc && (!this.open_ || this.T !== T)) this._idleNpc(T, dt, camPos);
      }
    }
    if (this.open_) this._tick(dt, all);
    this.sets.draw(all);
  }

  _idleNpc(T, dt, camPos) {
    const P = T.npc;
    if (!P || T.walking) return;
    T.idleT += dt;
    // pondering: chin in hand for a while, then studying the board, now and then a glance at whoever walks past
    const ph = (Math.sin(T.idleT * 0.17) + 1) / 2;
    const near = camPos && Math.hypot(camPos.x - T.x, camPos.z - T.z) < 6;
    const center = new THREE.Vector3(T.x, T.y + BOARD_Y, T.z);
    const look = near && Math.sin(T.idleT * 0.5) > 0.4 ? camPos : center.clone().add(new THREE.Vector3(Math.sin(T.idleT * 0.4) * 0.06, 0, Math.sin(T.idleT * 0.23) * 0.1));
    P.updateSit(dt, { seat: this.seat(T, 1), lean: 0.22, think: ph > 0.45 ? Math.min(1, (ph - 0.45) * 4) : 0, look, lookW: 0.8, rest: this._rest(T, 1) });
  }
  /** hands resting on the table edge, either side of the board */
  _rest(T, side) {
    const x = T.x + side * 0.39, y = T.y + TOP + 0.035;
    return { L: new THREE.Vector3(x, y, T.z + side * 0.15), R: new THREE.Vector3(x - side * 0.02, y, T.z - side * 0.16) };
  }

  // ------------------------------------------------------------------ a game
  /** o: { table, person, level, names: [you, them], onEnd(result), white (bool, you), arriving (person walks over) } */
  start(o) {
    const T = this.T = this.tables[o.table];
    this.o = o;
    this.npc = o.person;
    this.level = o.level ?? 1;
    this.youWhite = true;
    T.chess = new Chess();
    this.c = T.chess;
    this.open_ = true;
    this.anim = null;              // a hand moving a piece
    this.sel = -1;
    this.last = null;
    this.captured = { w: [], b: [] };
    this.phase = o.arriving ? 'arrive' : 'you';
    this.npcT = 0; this.thinkFor = 0; this.pending = null;
    this.hand = { you: { R: null, L: null }, npc: { R: null, L: null } };
    this.carry = null;             // { from, to, piece, pos }
    this.jolt = 0;
    this.marks.visible = true;
    this.lean = 0.12;
    this.lookAt = new THREE.Vector3();
    if (o.arriving) {
      // someone far down the street is fetched to just out of the lamp light, then walks the last few metres
      const P = o.person.root.position, seat = new THREE.Vector3(T.x + SEAT + 0.55, T.y, T.z);
      const d = P.clone().sub(seat); d.y = 0;
      if (d.length() > 9) { P.copy(seat).addScaledVector(d.normalize(), 8); P.y = height(P.x, P.z); }
      this.arrive = { from: P.clone(), t: 0 };
    }
    else this.seatResident(T, o.person);
    this._ui(true);
    this._status(o.arriving ? `${this.npc.name} is coming over…` : 'Your move. You have white.');
    this.onDown = e => this._pointer(e);
    this.renderer.domElement.addEventListener('pointerdown', this.onDown);
  }

  close(quiet = false) {
    if (!this.open_) return;
    this.open_ = false;
    this.marks.visible = false;
    this.renderer.domElement.removeEventListener('pointerdown', this.onDown);
    this._ui(false);
    const T = this.T;
    // a regular sets the study back up; a passer-by's table is cleared
    T.chess = new Chess(T.resident >= 0 ? STUDIES[T.k % STUDIES.length] : undefined);
    const r = this.result || { quit: true };
    this.result = null;
    if (this.o.onEnd) this.o.onEnd(r, quiet);
  }

  _ui(on) {
    const el = document.getElementById('chess');
    if (!el) return;
    el.hidden = !on;
    document.body.classList.toggle('inchess', on);
    if (on) {
      document.getElementById('chOpp').textContent = this.npc.name;
      document.getElementById('chOppSub').textContent = ['Beginner', 'Casual', 'Club player', 'Strong'][this.level] + ' · black';
      document.getElementById('chYou').textContent = this.o.names[0];
      document.getElementById('chMoves').textContent = '';
      document.getElementById('chResign').onclick = () => this.resign();
      document.getElementById('chLeave').onclick = () => { if (!this.result) this.resign(true); this.close(); };
      document.getElementById('chEnd').hidden = true;
    }
  }
  _status(t) { const s = document.getElementById('chStatus'); if (s) s.textContent = t; }
  _moves() {
    const h = this.c.hist.map(x => x.m.san);
    let s = '';
    for (let i = 0; i < h.length; i += 2) s += `${i / 2 + 1}. ${h[i]} ${h[i + 1] || ''}  `;
    const el = document.getElementById('chMoves');
    if (el) { el.textContent = s.trim().split('  ').slice(-6).join('   '); }
  }

  resign(leave = false) {
    if (this.result) return;
    this._finish({ winner: 'b', reason: leave ? 'left' : 'resigned' });
  }
  _finish(st) {
    const youWin = st.winner === 'w', draw = !st.winner;
    this.result = { win: youWin, draw, reason: st.reason, level: this.level, name: this.npc.name };
    this.phase = 'over';
    this.sel = -1;
    const lines = youWin ? ['Well played.', 'Góður leikur! Again tomorrow?', 'You got me there.'] : draw ? ['A draw. Fair enough.', 'Jafntefli. Coffee?'] : st.reason === 'resigned' || st.reason === 'left' ? ['Another time, then.'] : ['Checkmate. Takk fyrir leikinn!', 'Better luck next time.'];
    const say = lines[(Math.random() * lines.length) | 0];
    const head = youWin ? 'You win' : draw ? 'Draw' : 'You lose';
    const why = { checkmate: 'by checkmate', stalemate: 'stalemate', repetition: 'by repetition', '50-move rule': '50-move rule', 'insufficient material': 'not enough material to mate', resigned: 'you resigned', left: 'you left the table' }[st.reason] || st.reason;
    this._status(`${head}: ${why}`);
    const end = document.getElementById('chEnd');
    if (end && st.reason !== 'left') {
      end.hidden = false;
      end.querySelector('b').textContent = head;
      end.querySelector('span').textContent = `${why}. ${this.npc.name}: “${say}”`;
      end.querySelector('button').onclick = () => this.close();
    }
  }

  // ------------------------------------------------------------------ input
  _pointer(e) {
    if (this.phase !== 'you' || this.anim) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = 1 - (e.clientY - r.top) / r.height;
    const [su, sv] = lensUV(u, v, r.width / r.height);
    this.ray.setFromCamera(new THREE.Vector2(su * 2 - 1, sv * 2 - 1), this.camera);
    const T = this.T, plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(T.y + BOARD_Y + 0.012));
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(plane, hit)) return;
    // pieces are tall: a tap on the upper part of a piece should still pick its square, so test against
    // an imaginary plane at mid-piece height too and take whichever lands on one of your pieces
    const hit2 = new THREE.Vector3();
    this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(T.y + BOARD_Y + 0.03)), hit2);
    const sqAt = h => { const r = Math.floor((h.x - T.x) / SQ + 4), f = Math.floor((h.z - T.z) / SQ + 4); return r >= 0 && r < 8 && f >= 0 && f < 8 ? r * 8 + f : -1; };
    let i = sqAt(hit);
    const i2 = sqAt(hit2), mine = j => j >= 0 && this.c.b[j] && this.c.b[j] === this.c.b[j].toUpperCase();
    if (!mine(i) && mine(i2) && this.sel < 0) i = i2;
    if (i < 0) { this.sel = -1; return; }
    const legal = this.c.moves();
    if (this.sel >= 0) {
      const ms = legal.filter(m => m.from === this.sel && m.to === i);
      if (ms.length) {
        if (ms.length > 1) { this._promo(ms); return; }
        this._play(ms[0], 'you');
        return;
      }
    }
    if (mine(i) && legal.some(m => m.from === i)) { this.sel = i; this.sound && this.sound.blip(1200, 0.02, 'sine', 0.04); }
    else this.sel = -1;
  }
  _promo(ms) {
    const el = document.getElementById('chPromo');
    el.hidden = false;
    el.querySelectorAll('button').forEach(b => { b.onclick = () => { el.hidden = true; const m = ms.find(x => x.promo.toLowerCase() === b.dataset.p); if (m) this._play(m, 'you'); }; });
  }

  /** start the hand animation for a move; the board changes when the piece is put down */
  _play(m, who) {
    this.sel = -1;
    this.anim = { m, who, t: 0, stage: 'reach', dur: who === 'you' ? 0.42 : 0.6 };
    this.phase = who === 'you' ? 'youMove' : 'npcMove';
  }

  // ------------------------------------------------------------------ the frame
  _tick(dt, all) {
    const T = this.T, c = this.c;
    this.jolt = Math.max(0, this.jolt - dt * 3);
    // a passer-by walks over and sits down
    if (this.phase === 'arrive') {
      const P = this.npc, a = this.arrive, to = new THREE.Vector3(T.x + SEAT + 0.55, T.y, T.z);
      const d = to.clone().sub(P.root.position); d.y = 0;
      const dist = d.length();
      if (dist > 0.08) {
        const step = Math.min(dist, 1.25 * dt);
        P.root.position.addScaledVector(d.normalize(), step);
        P.root.position.y = height(P.root.position.x, P.root.position.z);
        P.root.rotation.set(0, Math.atan2(d.x, d.z), 0);
        P.updateWalk(dt, 1.25);
      } else { this.seatResident(T, P); this.phase = 'you'; this._status(`Your move. You have white. ${P.name} has black.`); }
    }
    // pieces still on the board (the one in a hand is drawn separately)
    const moving = this.anim && this.anim.stage !== 'reach' ? this.anim.m.from : -1;
    for (let i = 0; i < 64; i++) {
      const p = c.b[i]; if (!p || i === moving) continue;
      all.push({ p, pos: this.sqPos(T, i), white: p === p.toUpperCase(), rot: p === p.toUpperCase() ? Math.PI / 2 : -Math.PI / 2 });
    }
    // captured pieces stand in a row beside the board, on the capturer's right
    const cap = (list, side) => list.forEach((p, j) => all.push({ p, white: p === p.toUpperCase(), rot: side < 0 ? Math.PI / 2 : -Math.PI / 2, pos: new THREE.Vector3(T.x - side * (0.17 - (j % 8) * 0.045), T.y + TOP, T.z - side * (0.265 + Math.floor(j / 8) * 0.045)) }));
    cap(this.captured.w, -1); cap(this.captured.b, 1);
    // hands
    const restY = n => n;
    let youR = null, npcR = null, lift = null;
    if (this.anim) {
      const A = this.anim, m = A.m;
      A.t += dt / (A.dur * (window.__chessSlow || 1));
      const from = this.sqPos(T, m.from), to = this.sqPos(T, m.to);
      const grip = 0.012 + pieceHeight(m.piece) * 0.82;
      const restP = A.who === 'you' ? this._youRest().R : this._rest(T, 1).R;
      let hp;
      if (A.stage === 'reach') {
        const e = ease(Math.min(1, A.t));
        hp = restP.clone().lerp(from.clone().add(new THREE.Vector3(0, grip, 0)), e);
        hp.y += Math.sin(e * Math.PI) * 0.05;
        if (A.t >= 1) { A.stage = 'carry'; A.t = 0; A.dur = A.who === 'you' ? 0.5 : 0.7; this._tap(0.3); }
      } else if (A.stage === 'carry') {
        const e = ease(Math.min(1, A.t));
        hp = from.clone().lerp(to, e).add(new THREE.Vector3(0, grip + Math.sin(e * Math.PI) * 0.06, 0));
        lift = { p: m.promo && e > 0.5 ? m.promo : m.piece, pos: hp.clone().add(new THREE.Vector3(0, -grip, 0)), tilt: Math.sin(e * Math.PI) * 0.12 * (A.who === 'you' ? 1 : -1) };
        if (A.t >= 1) {
          // the piece goes down: apply the move
          const san = c.play(m).san;
          if (m.captured) this.captured[A.who === 'you' ? 'b' : 'w'].push(m.captured);
          this.last = [m.from, m.to];
          this._tap(1);
          this._moves();
          A.stage = 'back'; A.t = 0; A.dur = A.who === 'you' ? 0.4 : 0.55;
          A.san = san;
        }
      } else {
        const e = ease(Math.min(1, A.t));
        hp = to.clone().add(new THREE.Vector3(0, grip, 0)).lerp(restP, e);
        hp.y += Math.sin(e * Math.PI) * 0.03;
        if (A.t >= 1) {
          this.anim = null;
          const st = c.status();
          if (st.over) this._finish(st);
          else if (A.who === 'you') { this.phase = 'npc'; this.npcT = 0; this.thinkFor = [1.4, 2.2, 3.2, 4.2][this.level] * (0.6 + Math.random() * 0.8); this.pending = null; this._status(`${this.npc.name} is thinking…`); }
          else { this.phase = 'you'; this._status(c.inCheck() ? 'Check! Your move.' : 'Your move.'); }
        }
      }
      if (A.who === 'you') youR = hp; else npcR = hp;
      if (lift) all.push({ p: lift.p, pos: lift.pos, white: lift.p === lift.p.toUpperCase(), rot: lift.p === lift.p.toUpperCase() ? Math.PI / 2 : -Math.PI / 2, tilt: lift.tilt });
    }
    // the computer thinks (the search runs once, part-way into the thinking time)
    let think = 0;
    if (this.phase === 'npc') {
      this.npcT += dt;
      if (!this.pending && this.npcT > 0.4) this.pending = bestMove(c, this.level);
      think = this.npcT > 0.6 && this.thinkFor > 2 ? Math.min(1, (this.npcT - 0.6) * 1.5) * (this.npcT < this.thinkFor - 0.6 ? 1 : Math.max(0, (this.thinkFor - this.npcT) / 0.6)) : 0;
      if (this.npcT > this.thinkFor && this.pending) this._play(this.pending, 'npc');
    }
    this.thinkW = lerp(this.thinkW || 0, think, 1 - Math.exp(-4 * dt));
    // the player's hand hovers over the piece they picked up
    if (!youR && this.sel >= 0) youR = this.sqPos(T, this.sel).add(new THREE.Vector3(-0.02, 0.1, 0.01));
    this._poseYou(dt, youR);
    this._poseNpc(dt, npcR);
    // markers
    this.selMesh.visible = this.sel >= 0;
    if (this.sel >= 0) this.sqPos(T, this.sel, this.selMesh.position).y += 0.0005;
    for (let k = 0; k < 2; k++) { const m = this.lastMesh[k]; m.visible = !!this.last; if (this.last) this.sqPos(T, this.last[k], m.position).y += 0.0004; }
    let nd = 0;
    if (this.sel >= 0 && this.phase === 'you') {
      const mm = new THREE.Matrix4();
      for (const mv of c.moves()) if (mv.from === this.sel) { const p = this.sqPos(T, mv.to); p.y += 0.0008; this.dots.setMatrixAt(nd++, mm.makeTranslation(p.x, p.y, p.z)); }
    }
    this.dots.count = nd; this.dots.instanceMatrix.needsUpdate = true;
  }

  _tap(power) {
    this.jolt = Math.max(this.jolt, power * 0.6);
    if (this.sound) { this.sound.blip(power > 0.5 ? 420 : 900, 0.03, 'triangle', 0.05 + power * 0.08); if (power > 0.5) this.sound.blip(160, 0.05, 'sine', 0.1); }
  }

  /** the player's resting hands, world space */
  _youRest() {
    const T = this.T, x = T.x - 0.3, y = T.y + TOP + 0.035;
    return { L: new THREE.Vector3(x, y, T.z - 0.2), R: new THREE.Vector3(x, y, T.z + 0.19) };
  }

  _poseYou(dt, handR) {
    const me = this.me, T = this.T;
    // lean in to reach the far side of the board
    const rest = this._youRest();
    const tgt = handR || rest.R;
    const reach = Math.max(0, (tgt.x - (T.x - SEAT)) - 0.3);
    const wantLean = clamp(0.1 + reach * 1.3, 0.1, 0.5);
    this.lean = lerp(this.lean, wantLean, 1 - Math.exp(-6 * dt));
    me.root.updateMatrixWorld(true);
    const toLocal = v => me.root.worldToLocal(v.clone());
    me.pose({ mode: 'sit', stride: 0, crouch: 0, legTuck: 0, flail: 0, lean: this.lean, head: 0, armR: toLocal(tgt), armL: toLocal(rest.L) });
    me.update(dt);
  }

  _poseNpc(dt, handR) {
    const P = this.npc, T = this.T;
    if (!P || this.phase === 'arrive') return;
    const rest = this._rest(T, 1);
    const tgt = handR || rest.R;
    const reach = Math.max(0, (T.x + SEAT) - tgt.x - 0.32);
    const wantLean = clamp(0.12 + reach * 1.7, 0.12, 0.8);
    this.npcLean = lerp(this.npcLean ?? 0.2, wantLean, 1 - Math.exp(-6 * dt));
    // where they look: at the board while thinking or moving, up at you after your move and when the game ends
    const board = new THREE.Vector3(T.x, T.y + BOARD_Y, T.z);
    let look = board, lw = 0.85;
    if (this.anim && this.anim.who === 'npc') look = this.sqPos(T, this.anim.stage === 'reach' ? this.anim.m.from : this.anim.m.to);
    else if (this.anim && this.anim.who === 'you') look = this.sqPos(T, this.anim.m.to);
    else if (this.phase === 'npc' && this.npcT < 0.9) look = this.camera.position;
    else if (this.phase === 'over') look = this.camera.position;
    else if (this.phase === 'you') { const t = this.time; look = Math.sin(t * 0.45) > 0.65 ? this.camera.position : board.clone().add(new THREE.Vector3(Math.sin(t * 0.7) * 0.08, 0, Math.sin(t * 0.37) * 0.12)); }
    else if (this.phase === 'npc') { const t = this.time; look = board.clone().add(new THREE.Vector3(Math.sin(t * 0.9) * 0.1, 0, Math.sin(t * 0.53) * 0.14)); }
    this.lookAt.lerp(look, 1 - Math.exp(-5 * dt));
    P.updateSit(dt, { seat: this.seat(T, 1), lean: this.npcLean, handR: handR, rest, look: this.lookAt, lookW: lw, think: handR ? 0 : 0, thinkL: this.thinkW || 0 });
  }

  // ------------------------------------------------------------------ camera and drawing
  /** the body cam rides on the chest, a hand's width in front of the jacket */
  camera_(dt) {
    const me = this.me, P = me.parts.torso;
    P.updateMatrixWorld(true);
    const m = P.matrixWorld;
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, q, s);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
    // worn on the left of the chest, so your right arm reaches past it rather than across it
    const cam = pos.addScaledVector(up, 0.6).addScaledVector(fwd, 0.24).addScaledVector(right, -0.09);
    // the lens stays a hand's width above the pieces even when you lean right over the board
    cam.y = Math.max(cam.y, this.T.y + BOARD_Y + 0.26);
    const t = this.time;
    // tilted down at the board, a slow breathing sway and a jolt when a piece is put down
    const T = this.T;
    const dir = new THREE.Vector3(T.x + 0.26, T.y + BOARD_Y + 0.14, T.z - 0.03).sub(cam).normalize().lerp(fwd.clone().addScaledVector(up, -0.5).normalize(), 0.15).normalize();
    dir.x += Math.sin(t * 1.3) * 0.006 + (Math.random() - 0.5) * this.jolt * 0.012;
    dir.y += Math.sin(t * 1.7) * 0.005 + (Math.random() - 0.5) * this.jolt * 0.012;
    this.camera.position.copy(cam);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(cam.clone().add(dir));
    this.camera.rotateZ(Math.sin(t * 0.6) * 0.012);
    this.camera.fov = 84; this.camera.near = 0.07;
    this.camera.updateProjectionMatrix();
  }

  render(renderer, scene) {
    const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.rt || this.rt.width !== sz.x || this.rt.height !== sz.y) {
      if (this.rt) this.rt.dispose();
      this.rt = new THREE.WebGLRenderTarget(sz.x, sz.y, { type: THREE.HalfFloatType, samples: this.quality === 'low' ? 0 : 4 });
    }
    const near0 = this.camera.near;
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(null);
    const u = this.quad.material.uniforms;
    u.tScene.value = this.rt.texture; u.aspect.value = sz.x / sz.y; u.time.value = this.time % 100; u.jolt.value = this.jolt;
    renderer.render(this.qScene, this.qCam);
    this.camera.near = near0;
    const tm = document.getElementById('bcTime');
    if (tm) { const d = new Date(), p = n => String(n).padStart(2, '0'); tm.textContent = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}  ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
  }
}

function pieceHeight(p) { return { p: 0.046, n: 0.06, b: 0.068, r: 0.049, q: 0.08, k: 0.09 }[p.toLowerCase()]; }
