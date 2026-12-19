// Life on the mountain: other skiers carving down every run, people riding up on the drag lifts and townsfolk
// strolling along the main street. They are simple low-poly figures drawn as a handful of InstancedMeshes (each
// figure's coat colour is its instance colour), so the whole crowd costs six draw calls however many there are.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PARKS } from './parks.js?v=14';
import { height, centerX } from './terrain.js?v=14';
import { rng } from './util.js?v=14';

const COATS = ['#c8432f', '#e39961', '#2f6fae', '#3f7d55', '#e8e2d6', '#24262c', '#d6b23a', '#7a3d8c', '#5b8fc7', '#9b2d24', '#f08a2e', '#4a5560'];
const SKIN = ['#f1c7a8', '#d9a383', '#b57b58', '#8a5a3c', '#f4d2bc'];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _r = new THREE.Matrix4(), _q2 = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _s2 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------ figures (feet at the origin, facing +z)
function col(g, c) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), k = new THREE.Color(c);
  for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const box = (w, h, d, x, y, z, rx = 0, c = '#fff') => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); g.translate(x, y, z); return col(g, c); };
const ball = (r, x, y, z, c, sy = 1, top = false) => { const g = new THREE.SphereGeometry(r, 10, 7, 0, Math.PI * 2, 0, top ? Math.PI * 0.55 : Math.PI); g.scale(1, sy, 1); g.translate(x, y, z); return col(g, c); };
const stick = (a, b, r, c) => { const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), 5); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return col(g, c); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** a skier in a relaxed athletic stance: [coat parts (tinted), everything else] */
function skierGeo() {
  const coat = [
    box(0.44, 0.58, 0.3, 0, 1.16, 0.06, 0.38),                       // body, leaning into the hill
    stick(V(0.24, 1.36, 0.14), V(0.3, 1.02, 0.36), 0.065),          // arms out front, holding the poles
    stick(V(-0.24, 1.36, 0.14), V(-0.3, 1.02, 0.36), 0.065),
    box(0.4, 0.16, 0.3, 0, 0.88, -0.04, 0.2),                        // hem over the seat
  ];
  const rest = [
    stick(V(0.11, 0.18, 0.04), V(0.12, 0.56, 0.2), 0.075, '#2b2d34'),   // shins (knees forward)
    stick(V(-0.11, 0.18, 0.04), V(-0.12, 0.56, 0.2), 0.075, '#2b2d34'),
    stick(V(0.12, 0.56, 0.2), V(0.12, 0.9, -0.02), 0.085, '#2b2d34'),   // thighs
    stick(V(-0.12, 0.56, 0.2), V(-0.12, 0.9, -0.02), 0.085, '#2b2d34'),
    box(0.13, 0.18, 0.32, 0.11, 0.09, 0.02, 0, '#1c1e24'), box(0.13, 0.18, 0.32, -0.11, 0.09, 0.02, 0, '#1c1e24'), // boots
    box(0.09, 0.025, 1.72, 0.11, 0.012, 0.06, 0, '#d8dde4'), box(0.09, 0.025, 1.72, -0.11, 0.012, 0.06, 0, '#d8dde4'), // skis
    ball(0.11, 0, 1.52, 0.27, '#e9c3a5'),                             // face
    ball(0.13, 0, 1.53, 0.24, '#1d2027', 1, true),                    // helmet
    box(0.2, 0.06, 0.05, 0, 1.52, 0.37, 0, '#e3a34a'),                // goggles
    box(0.09, 0.09, 0.09, 0.3, 1.0, 0.38, 0, '#1c1e24'), box(0.09, 0.09, 0.09, -0.3, 1.0, 0.38, 0, '#1c1e24'), // gloves
    stick(V(0.31, 1.02, 0.4), V(0.34, 0.02, -0.25), 0.012, '#9aa1aa'),   // poles trailing
    stick(V(-0.31, 1.02, 0.4), V(-0.34, 0.02, -0.25), 0.012, '#9aa1aa'),
  ];
  return [mergeGeometries(coat), mergeGeometries(rest)];
}

/** someone walking round town in a parka and a bobble hat: [coat (tinted), head and hat, one leg (hip at the origin)] */
function walkerGeo() {
  const coat = [
    (() => { const g = new THREE.CylinderGeometry(0.2, 0.26, 0.76, 10); g.scale(1, 1, 0.72); g.translate(0, 1.1, 0); return col(g, '#fff'); })(), // parka, flared at the hem
    stick(V(0.27, 1.42, 0), V(0.3, 0.92, 0.02), 0.07),
    stick(V(-0.27, 1.42, 0), V(-0.3, 0.92, 0.02), 0.07),
    ball(0.15, 0, 1.47, 0, '#ffffff', 0.5),                            // shoulders and collar
  ];
  const head = [
    ball(0.115, 0, 1.64, 0.01, '#e9c3a5'),
    ball(0.125, 0, 1.68, 0, '#2a3346', 1, true),                       // beanie
    ball(0.05, 0, 1.82, 0, '#efe9de'),                                 // bobble
    box(0.1, 0.1, 0.1, 0.3, 0.88, 0.02, 0, '#24262c'), box(0.1, 0.1, 0.1, -0.3, 0.88, 0.02, 0, '#24262c'), // mittens
  ];
  const leg = [
    (() => { const g = new THREE.CylinderGeometry(0.085, 0.075, 0.78, 7); g.translate(0, -0.39, 0); return col(g, '#2b2d34'); })(),
    box(0.14, 0.13, 0.27, 0, -0.78, 0.04, 0, '#3a2a1e'),               // boot
  ];
  return [mergeGeometries(coat), mergeGeometries(head), mergeGeometries(leg)];
}

function instanced(geo, mat, n, tintable, R, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  m.frustumCulled = false;
  m.castShadow = shadow;
  m.receiveShadow = true;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (tintable) for (let i = 0; i < n; i++) m.setColorAt(i, new THREE.Color(COATS[(R() * COATS.length) | 0]));
  return m;
}

export class Life {
  /** lifts: the DragLift objects; street: town.js STREET */
  constructor(scene, { lifts = [], street = null, quality = 'medium' } = {}) {
    const R = rng(2024);
    this.group = new THREE.Group();
    this.group.name = 'life';
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    // skiers on the runs: two or three per park, each on its own line out to the side of the features
    const per = quality === 'low' ? 2 : 3;
    this.riders = [];
    for (const p of PARKS) for (let k = 0; k < per; k++) {
      const side = k % 2 ? 1 : -1;
      this.riders.push({ p, side, d0: side * (15.5 + R() * 4.5), s: 20 + R() * (p.L - 60), v: 8 + R() * 5, amp: 1.6 + R() * 1.4, lam: 34 + R() * 26, ph: R() * 6.28 });
    }
    // and people riding up every drag lift, one on every third T-bar
    this.lifts = lifts;
    let liftRiders = 0;
    for (const L of lifts) liftRiders += Math.ceil(L.count / 3);
    this.nSki = this.riders.length + liftRiders;
    const [sc, sr] = skierGeo();
    const sh = quality !== 'low'; // on the iPad setting the crowd casts no shadows: half the draw calls
    this.skiCoat = instanced(sc, mat, this.nSki, true, R, sh);
    this.skiRest = instanced(sr, mat, this.nSki, false, R, sh);
    // walkers on the main street
    this.walkers = [];
    if (street) {
      const n = quality === 'low' ? 10 : 16;
      for (let i = 0; i < n; i++) {
        const lane = (i % 2 ? 1 : -1) * (3.4 + R() * 2.2);
        // most of them stroll the busy middle of the street (bar, shop, bakery); a few go end to end
        const wide = i % 4 === 0, x0 = wide ? street.x0 + 8 : 175, x1 = wide ? street.x1 - 8 : 420;
        this.walkers.push({ x: x0 + R() * (x1 - x0), z: street.z + lane, dir: R() < 0.5 ? 1 : -1, v: 1.0 + R() * 0.5, ph: R() * 6.28, pause: i % 5 === 2 ? 4 + R() * 8 : 0, x0, x1 });
      }
      const [wc, wh, wl] = walkerGeo();
      this.walkCoat = instanced(wc, mat, this.walkers.length, true, R, sh);
      this.walkHead = instanced(wh, mat, this.walkers.length, false, R, sh);
      this.walkLegs = instanced(wl, mat, this.walkers.length * 2, false, R, sh);
      // hats in all sorts of colours
      for (let i = 0; i < this.walkers.length; i++) this.walkHead.setColorAt(i, new THREE.Color(R() < 0.5 ? '#ffffff' : SKIN[(R() * SKIN.length) | 0]).lerp(new THREE.Color('#ffffff'), 0.6));
      this.group.add(this.walkCoat, this.walkHead, this.walkLegs);
    }
    // the people on the lifts hold their own T-bar (the lift hides its bar while someone rides it)
    this.nLift = liftRiders;
    if (liftRiders) {
      const rg = new THREE.CylinderGeometry(0.03, 0.03, 1, 5); rg.translate(0, 0.5, 0);
      this.rods = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.5 }), liftRiders);
      this.rods.frustumCulled = false;
      this.rods.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(this.rods);
      for (const L of lifts) L.npc = new Uint8Array(L.count);
      // each T-bar's rider keeps their coat colour (instances are packed every frame, so the colour goes with them)
      this.liftCols = lifts.map(L => Array.from({ length: L.count }, () => new THREE.Color(COATS[(R() * COATS.length) | 0])));
    }
    this.group.add(this.skiCoat, this.skiRest);
    scene.add(this.group);
    this.t = 0;
  }

  /**
   * swap the stand-in walkers for real people (js/people.js): one Person per walker, cycling through the
   * cast so neighbours differ. The instanced figures stay as the fallback if the models never load.
   */
  usePeople(templates, Person, scene, { shadows = true, name, level } = {}) {
    templates = templates.filter(t => !t.def.resident);
    if (!templates.length || !this.walkers.length) return;
    this.shadows = shadows;
    this.persons = this.walkers.map((w, i) => {
      const P = new Person(templates[(i * 5 + (i >> 1)) % templates.length]);
      if (name) P.name = name(P.def, i);
      if (level) P.level = level(P.def, i);
      P.root.traverse(o => { if (o.isMesh) o.castShadow = shadows; });
      scene.add(P.root);
      w.person = P;
      // real people walk at their own pace; the clip is tuned for about 1.2 m/s
      w.v = 1.05 + (w.v - 1.0) * 0.5;
      return P;
    });
    for (const m of [this.walkCoat, this.walkHead, this.walkLegs]) m.visible = false;
  }
  /** take a walker out of the crowd (to sit down for a game of chess); release() puts them back */
  claim(i) { const w = this.walkers[i]; w.claimed = true; return w.person; }
  release(i) { const w = this.walkers[i]; w.claimed = false; w.pause = 1.5; if (w.person) { w.x = clampN(w.person.root.position.x, w.x0, w.x1); } }
  /** the walker nearest to (x, z) and how far away */
  nearest(x, z, free = true) {
    let best = -1, bd = 1e9;
    this.walkers.forEach((w, i) => { if (free && w.claimed) return; const d = Math.hypot(w.x - x, w.z - z); if (d < bd) { bd = d; best = i; } });
    return { i: best, d: bd };
  }

  /** dt seconds; player: the local rider's position, so nobody rides up on the same T-bar or stands inside you */
  update(dt, player, camPos = null) {
    this.t += dt;
    let k = 0;
    // run skiers: down the fall line in a slow S, leaning into each turn; back to the top at the bottom
    for (const r of this.riders) {
      const p = r.p;
      r.s += r.v * dt;
      if (r.s > p.L - 34) { r.s = 8 + Math.random() * 30; r.ph = Math.random() * 6.28; }
      const w = (2 * Math.PI) / r.lam, a = w * r.s + r.ph;
      const z = p.z0 + r.s, x = centerX(p, z) + r.d0 + r.amp * Math.sin(a);
      const y = height(x, z);
      const dxds = r.amp * w * Math.cos(a);
      const yaw = Math.atan2(dxds, 1);
      const lat = -r.amp * w * w * Math.sin(a) * r.v * r.v;                  // sideways acceleration in the turn
      const roll = Math.max(-0.5, Math.min(0.5, Math.atan2(lat, 9.81)));
      const pitch = Math.atan2(height(x, z - 1) - height(x, z + 1), 2) * 0.8; // skis along the slope
      _e.set(pitch, yaw, -roll, 'YXZ');
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s);
      this.skiCoat.setMatrixAt(k, _m); this.skiRest.setMatrixAt(k, _m); k++;
    }
    // lift riders: on the up track, facing up the hill, leaning back against the T
    let j = 0;
    this.lifts.forEach((L, li) => {
      for (let i = 1; i < L.count; i += 3) {
        const u = (L.phase + i * L.spacing) % L.loop;
        let show = u > 4 && u < L.len - 4;
        const z = L.zBottom - u, x = L.trackX;
        if (show && player && Math.abs(player.x - x) < 3 && Math.abs(player.z - z) < 7) show = false;
        L.npc[i] = show ? 1 : 0;
        if (!show) continue;
        const y = height(x, z), sl = Math.atan2(height(x, z - 1) - height(x, z + 1), 2);
        _e.set(-sl * 0.9 - 0.1, Math.PI, 0, 'YXZ');
        _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s);
        // the rod from the cable down to the bar behind their seat
        _a.set(x, L.cableY(z) - 0.05, z); _b.set(x, y + 0.78, z + 0.3);
        _d.subVectors(_a, _b);
        const len = _d.length();
        _r.compose(_b, _q2.setFromUnitVectors(_up, _d.divideScalar(len)), _s2.set(1, len, 1));
        this.skiCoat.setColorAt(k, this.liftCols[li][i]);
        this.skiCoat.setMatrixAt(k, _m); this.skiRest.setMatrixAt(k, _m); k++;
        this.rods.setMatrixAt(j++, _r);
      }
    });
    if (this.skiCoat.instanceColor) this.skiCoat.instanceColor.needsUpdate = true;
    // only the people actually out there are drawn: the hidden ones (on the way down, or next to you) cost nothing
    this.skiCoat.count = this.skiRest.count = k;
    if (this.rods) this.rods.count = j;
    if (this.rods) this.rods.instanceMatrix.needsUpdate = true;
    this.skiCoat.instanceMatrix.needsUpdate = true; this.skiRest.instanceMatrix.needsUpdate = true;
    // townsfolk: amble along the street, stop now and then, turn round at the ends
    if (this.persons) {
      this.walkers.forEach(w => {
        if (w.claimed) return;
        if (w.pause > 0) w.pause -= dt;
        else {
          w.x += w.dir * w.v * dt;
          if (w.x > w.x1 || w.x < w.x0) { w.dir = -w.dir; w.x = Math.max(w.x0, Math.min(w.x1, w.x)); }
          if (Math.random() < dt * 0.06) w.pause = 2 + Math.random() * 7;
        }
        const dp = player ? Math.hypot(player.x - w.x, player.z - w.z) : 99;
        if (dp < 1.0) w.pause = Math.max(w.pause, 0.5);
        const P = w.person, moving = w.pause <= 0;
        // turn round smoothly at the ends instead of snapping
        const yaw = w.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        w.yaw = w.yaw === undefined ? yaw : w.yaw + Math.atan2(Math.sin(yaw - w.yaw), Math.cos(yaw - w.yaw)) * (1 - Math.exp(-4 * dt));
        P.root.position.set(w.x, height(w.x, w.z), w.z);
        P.root.rotation.set(0, w.yaw, 0);
        // people glance at you as you pass
        const lw = player && dp < 5 ? 0.7 : 0;
        P.lookW += (lw - P.lookW) * (1 - Math.exp(-3 * dt));
        if (player) P.look.set(player.x, player.y + 1.45, player.z);
        // far away people are updated less often
        w.acc = (w.acc || 0) + dt;
        const dc = camPos ? Math.hypot(camPos.x - w.x, camPos.z - w.z) : 0;
        // far off they are not drawn at all; only people near the camera cast a shadow
        P.root.visible = dc < 160;
        if (P.mesh) P.mesh.castShadow = this.shadows && dc < 45;
        if (!P.root.visible) return;
        if (dc < 70 || w.acc > 0.12) { P.updateWalk(w.acc, moving ? w.v : 0); w.acc = 0; }
      });
    } else if (this.walkers.length) {
      const Ry = new THREE.Matrix4(), leg = new THREE.Matrix4();
      this.walkers.forEach((w, i) => {
        if (w.pause > 0) w.pause -= dt;
        else {
          w.x += w.dir * w.v * dt;
          w.ph += w.v * dt * 5.2;
          if (w.x > w.x1 || w.x < w.x0) { w.dir = -w.dir; w.x = Math.max(w.x0, Math.min(w.x1, w.x)); }
          if (Math.random() < dt * 0.06) w.pause = 2 + Math.random() * 7; // stop to look in a window or chat
        }
        // keep a step away from the player
        if (player && Math.hypot(player.x - w.x, player.z - w.z) < 0.9) w.pause = Math.max(w.pause, 0.5);
        const moving = w.pause <= 0, sw = moving ? Math.sin(w.ph) * 0.42 : 0;
        const y = height(w.x, w.z) + (moving ? Math.abs(Math.cos(w.ph)) * 0.035 : 0);
        const yaw = w.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        _m.compose(_p.set(w.x, y, w.z), _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw), _s);
        this.walkCoat.setMatrixAt(i, _m); this.walkHead.setMatrixAt(i, _m);
        for (const [j, sx] of [[0, 1], [1, -1]]) {
          leg.makeRotationX(sw * sx).setPosition(sx * 0.11, 0.86, 0);
          Ry.multiplyMatrices(_m, leg);
          this.walkLegs.setMatrixAt(i * 2 + j, Ry);
        }
      });
      this.walkCoat.instanceMatrix.needsUpdate = true; this.walkHead.instanceMatrix.needsUpdate = true; this.walkLegs.instanceMatrix.needsUpdate = true;
    }
  }
}

const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
