// Townsfolk: photoreal people for the town. Each one began as a Higgsfield Soul photo, was reconstructed into a
// textured, rigged mesh (Meshy 7 through Higgsfield, 20k triangles, PBR) and comes with its own walk cycle.
// The walk is played by an AnimationMixer; standing, sitting, reaching for a chess piece, looking at you and
// thinking with a hand at the chin are posed in code on top of it (two-bone IK on the arms, aimed bones).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// the two regulars at the chess tables (full detail, they are seen close up), then the people out walking
export const PEOPLE = [
  { file: 'p0', name: 'Gunnar', male: true, level: 3, resident: true },
  { file: 'p4', name: 'Hrafn', male: true, level: 2, resident: true },
  { file: 'p1', male: false },
  { file: 'p2', male: true },
  { file: 'p3', male: false, older: true },
  { file: 'p5', male: false },
  { file: 'p6', male: true, young: true },
  { file: 'p7', male: false },
];
const NAMES = { m: ['Jón', 'Siggi', 'Arnar', 'Einar', 'Kári', 'Bjarni', 'Óli', 'Stefán', 'Gísli', 'Atli', 'Hörður', 'Viktor'], f: ['Sigga', 'Katla', 'Anna', 'Guðrún', 'Helga', 'Sólveig', 'Birna', 'Edda', 'Ragna', 'Þóra', 'Embla', 'Hildur'] };
/** a first name for a walker, and how well they play (most townsfolk are casual players) */
export function townsName(def, i) { const L = def.male ? NAMES.m : NAMES.f; return L[(i * 7 + (def.male ? 3 : 5)) % L.length]; }
export function townsLevel(def, i) { return def.young ? i % 2 : def.older ? 2 : [0, 1, 1, 2][i % 4]; }

let loading = null;
/** loads every person once; resolves to templates (or [] if the models can't load) */
export function loadPeople(v = '') {
  if (loading) return loading;
  const L = new GLTFLoader();
  loading = Promise.all(PEOPLE.map(p => L.loadAsync(`models/people/${p.file}.glb${v}`).then(g => {
    g.scene.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        const m = o.material;
        m.side = THREE.FrontSide;
        m.envMapIntensity = 0.8;
        // Meshy's roughness map reads too glossy on skin and wool under a low winter sun
        m.roughness = 1; m.metalness = 0;
      }
    });
    return { def: p, scene: g.scene, walk: g.animations[0] || null };
  }).catch(e => { console.warn('person', p.file, e); return null; }))).then(a => a.filter(Boolean));
  return loading;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const BONES = ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'Head', 'headfront', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];

/** world position of a bone */
let TWIST = 1.3;
export function _twist(v) { TWIST = v; }
const wpos = (b, out) => out.setFromMatrixPosition(b.matrixWorld);

export class Person {
  constructor(tpl) {
    this.def = tpl.def;
    this.name = tpl.def.name || 'Someone';
    this.level = tpl.def.level ?? 1;
    this.root = new THREE.Group();
    this.model = SkeletonUtils.clone(tpl.scene);
    this.root.add(this.model);
    this.b = {};
    this.model.traverse(o => { if (BONES.includes(o.name)) this.b[o.name] = o; if (o.isSkinnedMesh) { this.mesh = o; o.frustumCulled = false; } });
    this.rest = {};
    for (const n of BONES) if (this.b[n]) this.rest[n] = { q: this.b[n].quaternion.clone(), p: this.b[n].position.clone() };
    this.mixer = new THREE.AnimationMixer(this.model);
    if (tpl.walk) {
      // keep the walk in place: the hips may bob and sway but the root moves the person, not the clip
      const clip = tpl.walk.clone();
      for (const t of clip.tracks) if (t.name.endsWith('.position') && t.name.startsWith('Hips')) {
        const v = t.values, x0 = v[0], z0 = v[2];
        for (let i = 0; i < v.length; i += 3) { v[i] = x0 + (v[i] - x0) * 0.5; v[i + 2] = z0; }
      }
      clip.tracks = clip.tracks.filter(t => !t.name.endsWith('.position') || t.name.startsWith('Hips'));
      this.walk = this.mixer.clipAction(clip);
      this.walk.play();
      this.walk.time = Math.random() * clip.duration;
      this.walkLen = clip.duration;
    }
    this.model.updateMatrixWorld(true);
    // limb lengths in world units (the armature is in centimetres under a 0.01 scale)
    const len = (a, c) => wpos(this.b[a], _v).distanceTo(wpos(this.b[c], _w));
    this.arm = { L: [len('LeftArm', 'LeftForeArm'), len('LeftForeArm', 'LeftHand')], R: [len('RightArm', 'RightForeArm'), len('RightForeArm', 'RightHand')] };
    this.leg = { L: [len('LeftUpLeg', 'LeftLeg'), len('LeftLeg', 'LeftFoot')], R: [len('RightUpLeg', 'RightLeg'), len('RightLeg', 'RightFoot')] };
    this.hipH = wpos(this.b.Hips, _v).y;
    this.t = Math.random() * 100;
    this.walkW = 1;
    this.blink = 0;
    this.look = new THREE.Vector3(); this.lookW = 0;
  }

  // ------------------------------------------------------------------ bone helpers (all in world space)
  /** turn `bone` so the segment towards `child` points along the world direction `dir` (blend k) */
  aim(bone, child, dir, k = 1) {
    bone.updateMatrixWorld(true);
    const a = wpos(bone, _v), c = wpos(child, _w);
    const d0 = _u.subVectors(c, a).normalize();
    _q.setFromUnitVectors(d0, _w.copy(dir).normalize());
    this._worldRot(bone, _q, k);
  }
  /** pre-multiply the bone's world rotation by q (blend k) */
  _worldRot(bone, q, k = 1) {
    if (k < 1) q = _q3.identity().slerp(q, k);
    bone.parent.updateMatrixWorld(true);
    bone.parent.getWorldQuaternion(_q2);
    const pw = _q2.clone();
    bone.getWorldQuaternion(_q2);
    _q2.premultiply(q);                 // new world rotation
    bone.quaternion.copy(pw.invert().multiply(_q2));
    bone.updateMatrixWorld(true);
  }
  /** rotate a bone about a world axis */
  turn(bone, axis, angle) { _q.setFromAxisAngle(axis, angle); this._worldRot(bone, _q, 1); }

  /** two-bone IK: put the hand at world point T with the elbow pushed towards `pole` */
  reach(side, T, pole, k = 1) {
    const S = side === 'L' ? 'Left' : 'Right';
    const up = this.b[S + 'Arm'], fo = this.b[S + 'ForeArm'], ha = this.b[S + 'Hand'];
    const [l1, l2] = this.arm[side];
    up.updateMatrixWorld(true);
    const A = wpos(up, new THREE.Vector3());
    const tgt = T.clone();
    if (k < 1) { const cur = wpos(ha, new THREE.Vector3()); tgt.lerpVectors(cur, T, k); }
    const v = new THREE.Vector3().subVectors(tgt, A);
    let d = v.length();
    d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.003);
    v.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const pv = pole.clone().addScaledVector(v, -pole.dot(v)).normalize();
    const E = A.clone().addScaledVector(v, a).addScaledVector(pv, h);
    this.aim(up, fo, E.clone().sub(A));
    fo.updateMatrixWorld(true);
    this.aim(fo, ha, A.addScaledVector(v, d).sub(wpos(fo, new THREE.Vector3())));
  }

  /** aim the legs from the hips to the knee and the ankle */
  legTo(side, knee, ankle) {
    const S = side === 'L' ? 'Left' : 'Right';
    const up = this.b[S + 'UpLeg'], lo = this.b[S + 'Leg'], ft = this.b[S + 'Foot'];
    up.updateMatrixWorld(true);
    this.aim(up, lo, knee.clone().sub(wpos(up, _v)));
    lo.updateMatrixWorld(true);
    this.aim(lo, ft, ankle.clone().sub(wpos(lo, _v)));
  }

  resetBones(names) { for (const n of names) { const b = this.b[n]; if (b) { b.quaternion.copy(this.rest[n].q); b.position.copy(this.rest[n].p); } } }

  /** turn the head (neck takes a third) to look at a world point, blend k */
  lookAt(P, k = 1) {
    if (k <= 0.001) return;
    const head = this.b.Head, fr = this.b.headfront, neck = this.b.neck;
    this.root.updateMatrixWorld(true);
    const hp = wpos(head, new THREE.Vector3());
    const want = P.clone().sub(hp).normalize();
    const cur = wpos(fr, _w).sub(hp).normalize();
    // limit how far the head turns from the chest's forward
    const q = new THREE.Quaternion().setFromUnitVectors(cur, want);
    this._worldRot(neck, q, 0.35 * k);
    const cur2 = wpos(fr, _w).sub(wpos(head, _v)).normalize();
    this._worldRot(head, new THREE.Quaternion().setFromUnitVectors(cur2, want), 0.85 * k);
  }

  // ------------------------------------------------------------------ poses
  /** world-space basis of the person (fwd, right, up) from the root */
  basis() {
    const q = this.root.getWorldQuaternion(new THREE.Quaternion());
    return { fwd: new THREE.Vector3(0, 0, 1).applyQuaternion(q), right: new THREE.Vector3(-1, 0, 0).applyQuaternion(q), up: new THREE.Vector3(0, 1, 0) };
  }

  /** arms hanging relaxed at the sides (blend k), for standing about */
  armsDown(k = 1) {
    const { fwd, right } = this.basis();
    for (const [s, sx] of [['L', -1], ['R', 1]]) {
      const S = s === 'L' ? 'Left' : 'Right';
      const dir = new THREE.Vector3(0, -1, 0).addScaledVector(right, sx * 0.13).addScaledVector(fwd, 0.04);
      this.aim(this.b[S + 'Arm'], this.b[S + 'ForeArm'], dir, k);
      const dir2 = new THREE.Vector3(0, -1, 0).addScaledVector(right, sx * 0.06).addScaledVector(fwd, 0.22);
      this.aim(this.b[S + 'ForeArm'], this.b[S + 'Hand'], dir2, k);
      // the source photos stand palms-forward: turn the forearms so the palms face the thighs
      this.turn(this.b[S + 'ForeArm'], dir2.normalize(), sx * TWIST * k);
    }
  }

  /**
   * walking / standing about. speed in m/s: the cycle plays in step with it, and when they stop the
   * walk fades out into a relaxed stand with a little sway and the head looking round
   */
  updateWalk(dt, speed) {
    this.t += dt;
    const want = speed > 0.15 ? 1 : 0;
    this.walkW += (want - this.walkW) * (1 - Math.exp(-5 * dt));
    if (this.walk) {
      this.walk.setEffectiveWeight(this.walkW);
      // Casual_Walk covers about 1.25 m per second of clip at timeScale 1
      this.walk.timeScale = speed > 0.15 ? speed / 1.25 : 1;
      this.resetBones(BONES);
      this.mixer.update(dt);
    }
    this.model.updateMatrixWorld(true);
    const st = 1 - this.walkW;
    if (st > 0.02) {
      this.armsDown(st);
      const { right } = this.basis();
      this.turn(this.b.Spine02, right, Math.sin(this.t * 1.4) * 0.012 * st);
      if (this.lookW < 0.01) { const tq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(this.t * 0.31) * 0.5 * st); this._worldRot(this.b.Head, tq, 1); }
    }
    if (this.lookW > 0.01) this.lookAt(this.look, this.lookW);
  }

  /**
   * seated at a table. o: { seat (world point under the hips), lean (rad, forward), handL, handR (world
   * targets or null for resting on the table edge), look (world point), lookW, think (0..1: hand to the chin) }
   */
  updateSit(dt, o) {
    this.t += dt;
    if (this.walk) this.walk.setEffectiveWeight(0);
    this.resetBones(BONES);
    this.mixer.update(0);
    this.model.updateMatrixWorld(true);
    const { fwd, right, up } = this.basis();
    // hips down on the seat, a touch back
    const hips = this.b.Hips;
    const wantHip = o.seat.clone().addScaledVector(up, 0.1).addScaledVector(fwd, -0.02);
    const cur = wpos(hips, new THREE.Vector3());
    hips.parent.updateMatrixWorld(true);
    const local = hips.parent.worldToLocal(wantHip.clone());
    const local0 = hips.parent.worldToLocal(cur.clone());
    hips.position.add(local.sub(local0));
    hips.updateMatrixWorld(true);
    // breathing and leaning over the board
    const breath = Math.sin(this.t * 1.6) * 0.01;
    const lean = (o.lean || 0) + 0.08;
    this.turn(this.b.Spine02, right, -(lean * 0.45 + breath));
    this.turn(this.b.Spine01, right, -(lean * 0.35));
    this.turn(this.b.Spine, right, -(lean * 0.2 - breath));
    // legs: thighs forward along the seat, shins down to the ground
    for (const [s, sx] of [['L', -1], ['R', 1]]) {
      const S = s === 'L' ? 'Left' : 'Right';
      const hp = wpos(this.b[S + 'UpLeg'], new THREE.Vector3());
      const [l1, l2] = this.leg[s];
      const knee = hp.clone().addScaledVector(fwd, l1 * 0.97).addScaledVector(right, sx * 0.06).addScaledVector(up, 0.02);
      const ank = knee.clone().addScaledVector(up, -l2 * 0.97).addScaledVector(fwd, 0.08).addScaledVector(right, sx * 0.02);
      this.legTo(s, knee, ank);
      this.aim(this.b[S + 'Foot'], this.b[S + 'ToeBase'], fwd.clone().addScaledVector(up, -0.25));
    }
    // arms: rest on the table edge, reach for a piece, or prop the chin while thinking
    for (const [s, sx] of [['L', -1], ['R', 1]]) {
      const S = s === 'L' ? 'Left' : 'Right';
      let T = s === 'L' ? o.handL : o.handR;
      const sh = wpos(this.b[S + 'Arm'], new THREE.Vector3());
      if (!T) T = o.rest ? o.rest[s] : sh.clone().addScaledVector(fwd, 0.35).addScaledVector(up, -0.3).addScaledVector(right, -sx * 0.05);
      const think = s === 'L' ? (o.thinkL || 0) : (o.think || 0);
      if (think > 0.01) {
        const chin = wpos(this.b.Head, new THREE.Vector3()).addScaledVector(fwd, 0.09).addScaledVector(up, -0.06);
        T = T.clone().lerp(chin, think);
      }
      const pole = new THREE.Vector3().addScaledVector(right, sx * 0.9).addScaledVector(up, -0.6).addScaledVector(fwd, -0.2);
      if (think > 0.01) pole.addScaledVector(up, -think * 0.8);
      this.reach(s, T, pole);
      // wrists: hands roughly along the forearm, palms down
      const ha = this.b[S + 'Hand'];
      ha.quaternion.copy(this.rest[S + 'Hand'].q);
    }
    if (o.look && (o.lookW ?? 1) > 0.01) this.lookAt(o.look, o.lookW ?? 1);
  }
}
