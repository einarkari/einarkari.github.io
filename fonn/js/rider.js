// The local rider: carving physics on the exact mountain surface, pops, air rotation, grabs,
// rail slides, landings and bails. Also turns what happened in the air into a trick name and points.
import * as THREE from 'three';
import { height, normalAt, BOUNDS, jumpAhead, pipeWall, centerX, fenceAt, houseAt } from './terrain.js?v=17';
import { clamp, lerp, damp, wrapPi } from './util.js?v=17';

const G = 9.81;
/** seconds of holding jump to load the biggest pop; the meter stops there */
export const CHARGE_T = 3;
/** pop speed for a charge of 0..1: a quick tap still pops, a full 3 s load sends it */
export const popSpeed = (c, stat = 0.5) => (2.3 + 3.7 * Math.pow(c, 0.65)) * (0.85 + 0.3 * stat);
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _n2 = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();

export const GRABS = { mute: 'Mute', safety: 'Safety', japan: 'Japan', tail: 'Tail' };
const GRAB_POSE = {
  mute: { armR: [0.12, 0.54, 0.34], skiPitch: 0, skiYaw: 0 },
  safety: { armR: [-0.21, 0.55, 0.04], skiPitch: 0, skiYaw: 0 },
  japan: { armR: [0.13, 0.6, 0.22], skiPitch: 0.55, skiYaw: 0.25 },
  tail: { armL: [0.17, 0.74, -0.38], skiPitch: -0.5, skiYaw: 0 },
};

/** turn an air into a name and a score */
export function nameAir(t) {
  const flips = Math.round(Math.abs(t.flip) / (Math.PI * 2));
  const front = t.flip > 0;
  const quarter = t.fromRail;
  const unit = quarter ? Math.PI / 2 : Math.PI;
  const deg = Math.round(Math.abs(t.yaw) / unit) * (quarter ? 90 : 180);
  const dir = t.yaw > 0 ? 'Left' : 'Right';
  let name;
  if (flips > 0) {
    const mult = flips === 1 ? '' : flips === 2 ? 'Double ' : flips === 3 ? 'Triple ' : `${flips}x `;
    if (deg >= 360 || (deg >= 180 && !front)) {
      const base = front ? 'Misty' : (deg % 360 === 180 ? 'Rodeo' : 'Cork');
      name = `${dir} ${mult}${base} ${deg}`;
    } else name = `${mult}${front ? 'Frontflip' : 'Backflip'}`;
  } else if (deg > 0) name = `${dir} ${deg}`;
  else name = t.air > 0.55 ? 'Straight Air' : '';
  if (quarter && deg > 0) name += ' Out';
  if (t.switch && name) name = 'Switch ' + name;
  if (t.grab && t.grabTime > 0.18 && (name || t.air > 0.3)) name = (name && name !== 'Straight Air' ? name + ' ' : '') + GRABS[t.grab] + (t.grabTime > 0.9 ? ' (tweaked)' : '');
  if (!name) return null;
  let pts = 60 * t.air;
  const half = deg / 180;
  pts += half * 260 + half * half * 70;
  pts += flips * 850;
  if (flips && deg >= 360) pts *= 1.15;
  let grab = t.grab && t.grabTime > 0.18 ? 180 + 260 * Math.min(1.5, t.grabTime) : 0; // the grab's share, for the run summary
  pts += grab;
  const k = (t.switch ? 1.25 : 1) * (t.sketchy ? 0.5 : 1);
  pts = Math.round(pts * k / 5) * 5; grab = Math.min(pts, Math.round(grab * k / 5) * 5);
  return { name, pts, grab, big: deg >= 720 || flips >= 1 };
}

/** what a slide is called: rails and boxes the usual way, chalet ridges their own */
function grindName(r, stance, spinOn) {
  const pre = spinOn >= 180 ? `${spinOn} On ` : '';
  if (r.type === 'roof') return pre + (stance === 'side' ? 'Ridge Slide' : stance === 'sw' ? 'Switch Ridge Ride' : 'Ridge Ride');
  return pre + (stance === 'side' ? (r.type === 'box' ? 'Boardslide' : 'Lipslide') : (stance === 'sw' ? 'Switch 50-50' : '50-50'));
}

export class Rider {
  constructor(opts) {
    this.o = opts; // { rails, trees, onTrick, onBail, onLand, spray, tracks, sound }
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.heading = 0;
    this.state = 'ground';
    this.stats = { speed: 0.5, pop: 0.5, spin: 0.5, grip: 0.5 };
    this.charge = 0;
    this.holdT = 0; // how long jump has been held (the crouch drops fast, then the meter keeps loading)
    this.edge = 0;
    this.skid = 0;
    this.tuck = 0;
    this.switch = false;
    this.air = null;
    this.grind = null;
    this.crashT = 0;
    this.comp = 0; // landing compression for the pose
    this.visYaw = 0;
    this.lift = null;
    this.frozen = false;
    this.railCool = new Map();
    this.distance = 0;
    this.topSpeed = 0;
  }

  spawn(x, z, heading = 0) {
    this.pos.set(x, height(x, z), z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.state = 'ground';
    this.air = null; this.grind = null; this.lift = null;
    this.charge = 0; this.edge = 0; this.comp = 0;
    this.switch = false;
    this.autoStop = false;
    this._groundQ();
    if (this.o.tracks) this.o.tracks.cut();
  }

  get speed() { return this.vel.length(); }

  update(dt, inp) {
    if (this.frozen) return;
    dt = Math.min(dt, 0.05);
    const steps = Math.ceil(dt / (1 / 240));
    const h = dt / steps;
    this.lastInpX = inp.x;
    for (let i = 0; i < steps; i++) {
      const px = this.pos.x, pz = this.pos.z;
      this._px = px; this._pz = pz;
      if (this.state === 'ground') this._ground(h, inp);
      else if (this.state === 'air') this._air(h, inp);
      else if (this.state === 'grind') this._grind(h, inp);
      else if (this.state === 'crash') this._crash(h);
      else if (this.state === 'lift') this._lift(h);
      if (this.state !== 'lift') this._fence(px, pz);
      this._bounds();
    }
    this.comp = damp(this.comp, 0, 5, dt);
    if (this.charge === 0) this.holdT = 0;
    for (const [k, t] of this.railCool) { if (t - dt <= 0) this.railCool.delete(k); else this.railCool.set(k, t - dt); }
    const sp = this.speed;
    this.topSpeed = Math.max(this.topSpeed, sp);
    // ski tracks
    if (this.o.tracks) {
      if (this.state === 'ground') {
        _a.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
        for (let i = 0; i < 2; i++) {
          const off = this.board ? 0.065 : 0.13; // a board cuts one wide track
          _b.copy(this.pos).addScaledVector(_a, i ? -off : off);
          _b.y = height(_b.x, _b.z);
          this.o.tracks.add(i, _b, _a, true, clamp(Math.abs(this.edge) + this.skid, 0, 1));
        }
      } else this.o.tracks.cut(); // in the air, on a rail, crashing or on the lift: the lines stop here
    }
    // spray
    if (this.o.spray && this.state === 'ground' && sp > 4) {
      const amt = (Math.abs(this.edge) * 0.6 + this.skid * 2.5) * sp / 14;
      if (Math.random() < amt) {
        _c.copy(this.vel).multiplyScalar(0.3);
        _a.set(Math.cos(this.heading), 0, -Math.sin(this.heading)).multiplyScalar(-Math.sign(this.edge || 1) * (2 + this.skid * 5));
        _c.add(_a);
        this.o.spray.emit(this.pos, _c, 1 + Math.round(this.skid * 4), 1.2, 1.4 + this.skid * 2, 0.2 + this.skid * 0.2);
      }
    }
  }

  _bounds() {
    const p = this.pos;
    if (p.x < BOUNDS.x0) { p.x = BOUNDS.x0; this.vel.x = Math.max(0, this.vel.x); }
    if (p.x > BOUNDS.x1) { p.x = BOUNDS.x1; this.vel.x = Math.min(0, this.vel.x); }
    if (p.z < BOUNDS.z0) { p.z = BOUNDS.z0; this.vel.z = Math.max(0, this.vel.z); }
    if (p.z > BOUNDS.z1) { p.z = BOUNDS.z1; this.vel.z = Math.min(0, this.vel.z); }
  }

  // ------------------------------------------------------------------ on the snow
  _ground(dt, inp) {
    const n = normalAt(this.pos.x, this.pos.z, _n);
    const f = _a.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    f.addScaledVector(n, -f.dot(n)).normalize();
    const l = _b.crossVectors(n, f).normalize();
    const v = this.vel;
    let va = v.dot(f), vl = v.dot(l);
    const sp = Math.hypot(va, vl);
    if (va < -0.8) this.switch = true; else if (va > 0.8) this.switch = false;
    // end of a run: a hockey stop, then stand still until the rider moves again
    const userMove = inp.y > 0.3 || Math.abs(inp.x) > 0.3 || inp.jump;
    if (this.autoStop && userMove && sp < 3) this.autoStop = false;
    if (this.autoStop && !userMove) {
      if (sp < 0.5) { v.set(0, 0, 0); this.pos.y = height(this.pos.x, this.pos.z); this.skid = damp(this.skid, 0, 6, dt); this.tuck = 0; this._groundQ(); return; }
      inp = { ...inp, y: -1 };
    }
    const braking = inp.y < -0.3, tuck = inp.y > 0.3;
    this.tuck = damp(this.tuck, tuck ? 1 : 0, 6, dt);
    // steering: a carved turn has a radius set by the ski's sidecut and edge angle
    const steer = -inp.x;
    const R = lerp(12, 7, this.stats.grip);
    let rate = sp < 2 ? 1.7 : clamp(sp / R, 1.1, 2.6);
    if (braking) rate *= 1.3;
    this.heading = wrapPi(this.heading + steer * rate * dt);
    this.edge = damp(this.edge, clamp(steer * Math.min(1, sp / 9), -1, 1), 6, dt);
    // edges hold: sideways speed is turned into forward speed when carving, scrubbed when skidding
    const k = braking ? 4 : lerp(6, 13, this.stats.grip);
    const vl2 = vl * Math.exp(-k * dt);
    if (!braking) va = (va >= 0 ? 1 : -1) * Math.sqrt(va * va + 0.88 * (vl * vl - vl2 * vl2));
    this.skid = damp(this.skid, braking ? Math.min(1, sp / 6) : clamp(Math.abs(vl) / 6, 0, 1), 8, dt);
    // skating: with W held and little speed, push off like a skater to get going on the flats
    if (tuck && Math.abs(va) < 9 && !this.switch) va += 3.4 * dt * (1 - Math.abs(va) / 9);
    // speed check before a jump: riders scrub to the speed the jump wants. Holding tuck means "send it".
    this.speedCheck = 0;
    if (!tuck && !braking) {
      const ja = jumpAhead(this.pos.x, this.pos.z);
      if (ja) {
        const vmax = ja.f.vDesign * 1.03;
        if (Math.abs(va) > vmax) { const dec = Math.min(5, (Math.abs(va) - vmax) * 2) * dt; va -= Math.sign(va) * dec; this.speedCheck = 1; }
      }
    }
    // snow friction (braking = hockey stop)
    const mu = 0.034 + (1 - this.stats.speed) * 0.014 + (braking ? (this.autoStop ? 0.95 : 0.6) : 0);
    const fr = mu * G * Math.max(0.2, n.y) * dt;
    va = Math.abs(va) <= fr ? 0 : va - Math.sign(va) * fr;
    v.copy(f).multiplyScalar(va).addScaledVector(l, vl2);
    // gravity along the slope
    _c.set(0, -G, 0);
    _c.addScaledVector(n, -_c.dot(n));
    v.addScaledVector(_c, dt);
    // air drag: upright, crouched, tucked
    const cda = lerp(0.72, 0.2, this.tuck) * (1 - 0.1 * this.stats.speed) - this.charge * 0.15;
    const kd = 0.5 * 1.2 * cda / 80;
    v.multiplyScalar(1 - kd * v.length() * dt);
    // rail magnet: heading at a rail or box, the line is pulled onto it so it is easy to hit on a touch screen
    if (Math.abs(inp.x) < 0.5) this._railAssist(v, dt);
    // nearly stopped on the flat: settle
    if (sp < 0.15 && n.y > 0.995 && !inp.x && !inp.y) v.multiplyScalar(0.9);
    // move
    this.pos.addScaledVector(v, dt);
    this.distance += v.length() * dt;
    // pop: hold jump to load up (the meter fills over CHARGE_T seconds), release to ollie
    if (inp.jump) { this.charge = Math.min(1, this.charge + dt / CHARGE_T); this.holdT += dt; }
    else if (this.charge > 0) { this._pop(n); return; }
    if (this._treeHit()) return;
    if (this._houseWall()) return;
    const h = height(this.pos.x, this.pos.z);
    const n2 = normalAt(this.pos.x, this.pos.z, _n2);
    const gap = this.pos.y - h;
    const vn = v.dot(n2);
    if (gap > 0.06 || vn > G * n2.y * dt * 1.05 + 0.04) { this._takeoff(false); return; }
    this.pos.y = h;
    if (vn < 0) v.addScaledVector(n2, -vn);
    this._groundQ();
    this._railCheck(true);
  }

  _pop(n) {
    const pv = popSpeed(this.charge, this.stats.pop);
    this.vel.addScaledVector(n, pv);
    this.vel.y += pv * 0.15;
    this.charge = 0;
    this.pos.addScaledVector(n, 0.03);
    this._takeoff(true);
    if (this.o.sound) this.o.sound.thump(0.2);
  }

  _takeoff(popped, fromRail = false) {
    this.state = 'air';
    // still loading the pop when the lip threw you up: a release in the next moment still counts
    const late = !popped && !fromRail && this.charge > 0.15 ? { c: this.charge, n: normalAt(this.pos.x, this.pos.z, new THREE.Vector3()) } : null;
    this.charge = 0;
    this.air = { late, t: 0, yaw: 0, flip: 0, spinV: 0, flipV: 0, grab: null, grabTime: 0, bestGrab: null, bestGrabTime: 0, switch: this.switch, fromRail, popped, startY: this.pos.y, maxH: 0 };
    this.grind = null;
  }

  _groundQ() {
    const n = normalAt(this.pos.x, this.pos.z, _n);
    const f = _a.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    f.addScaledVector(n, -f.dot(n)).normalize();
    // inclination: lean into the turn, more at speed
    const lean = clamp(this.edge * 0.75, -0.9, 0.9);
    const up = _c.copy(n).applyAxisAngle(f, -lean).normalize();
    const left = _b.crossVectors(up, f).normalize();
    const fwd = _d.crossVectors(left, up).normalize();
    _m.makeBasis(left, up, fwd);
    this.q.setFromRotationMatrix(_m);
  }

  _treeHit() {
    if (!this.o.trees) return false;
    const t = this.o.trees.hit(this.pos.x, this.pos.z);
    if (!t || this.pos.y > height(t[0], t[1]) + 6) return false;
    if (this.speed > 7) { this.bail('Tree'); return true; }
    // slow: just stop against it
    _c.set(this.pos.x - t[0], 0, this.pos.z - t[1]).normalize();
    this.pos.x = t[0] + _c.x * (t[2] + 0.02); this.pos.z = t[1] + _c.z * (t[2] + 0.02);
    const vn = this.vel.dot(_c); if (vn < 0) this.vel.addScaledVector(_c, -vn);
    return false;
  }

  // ------------------------------------------------------------------ in the air
  _air(dt, inp) {
    const a = this.air;
    a.t += dt;
    a.predT = (a.predT || 0) - dt;
    const v = this.vel;
    if (a.late) {
      if (a.t > 0.2) a.late = null;
      else if (!inp.jump) {
        const pv = popSpeed(a.late.c, this.stats.pop) * 0.75 * (1 - a.t * 3);
        v.addScaledVector(a.late.n, pv); v.y += pv * 0.15;
        a.popped = true; a.late = null;
        if (this.o.sound) this.o.sound.thump(0.2);
      }
    }
    v.y -= G * dt;
    v.multiplyScalar(1 - (0.5 * 1.2 * 0.6 / 80) * v.length() * dt);
    // out of the top of a pipe wall: the vertical lip sends riders straight up, so keep them over the wall
    const pw = pipeWall(this.pos.x, this.pos.z);
    if (pw && v.x * pw.side > 0 && Math.abs(pw.d) > pw.edge - 0.6) v.x *= Math.exp(-12 * dt);
    if (pw && Math.abs(pw.d) > pw.edge + 0.2 && v.y < 0) v.x -= pw.side * 3 * dt;
    this.pos.addScaledVector(v, dt);
    a.maxH = Math.max(a.maxH, this.pos.y - height(this.pos.x, this.pos.z));
    // rotation: left/right spins, up/down flips. Momentum carries on when you let go, slowly.
    const spinMax = lerp(6.2, 8.4, this.stats.spin), flipMax = lerp(4.6, 5.8, this.stats.spin);
    const st = -inp.x * spinMax, ft = (inp.y > 0.3 ? 1 : inp.y < -0.3 ? -1 : 0) * flipMax;
    a.spinV = inp.x ? damp(a.spinV, st, 7, dt) : damp(a.spinV, 0, 2.4, dt);
    a.flipV = ft ? damp(a.flipV, ft, 6, dt) : damp(a.flipV, 0, 4, dt);
    _q.setFromAxisAngle(UP, a.spinV * dt);
    this.q.premultiply(_q);
    _q.setFromAxisAngle(_c.set(1, 0, 0), a.flipV * dt);
    this.q.multiply(_q);
    a.yaw += a.spinV * dt;
    a.flip += a.flipV * dt;
    // grabs
    if (inp.grab) { if (a.grab !== inp.grab) { a.grab = inp.grab; a.grabTime = 0; } a.grabTime += dt; if (a.grabTime > a.bestGrabTime) { a.bestGrab = a.grab; a.bestGrabTime = a.grabTime; } }
    else a.grab = null;
    const h = height(this.pos.x, this.pos.z);
    // a rider who isn't throwing a rotation levels out and spots the landing, harder as the snow gets close
    const tti = (this.pos.y - h) / Math.max(1, -v.y);
    if (!inp.x && !ft && Math.abs(a.spinV) < 1.8 && Math.abs(a.flipV) < 2.2 && a.t > 0.12) this._spotLanding(dt, tti < 0.45 ? 7 : 2.4);
    if (this._treeHit()) return;
    if (v.y < 2.5) this._ridgeAssist(dt);
    if (this._railCheck(false)) return;
    if (this._houseWall()) return;
    if (this.pos.y <= h && a.t > 0.04) this._land(h);
    else if (this.pos.y <= h) this.pos.y = h;
  }

  _targetLandingQ(out, n) {
    const fwdR = _a.set(0, 0, 1).applyQuaternion(this.q);
    const vd = _b.copy(this.vel); vd.addScaledVector(n, -vd.dot(n));
    if (vd.lengthSq() < 0.01) vd.copy(fwdR);
    vd.normalize();
    fwdR.addScaledVector(n, -fwdR.dot(n));
    if (fwdR.lengthSq() < 1e-4) fwdR.copy(vd);
    fwdR.normalize();
    const sw = fwdR.dot(vd) < 0;
    const fwd = _d.copy(vd).multiplyScalar(sw ? -1 : 1);
    const left = _c.crossVectors(n, fwd).normalize();
    fwd.crossVectors(left, n).normalize();
    _m.makeBasis(left, n, fwd);
    return out.setFromRotationMatrix(_m);
  }

  /** where this air comes down (a short ballistic look-ahead), for spotting the landing in a pipe or off a kicker */
  _predictNormal() {
    const a = this.air;
    if (a.predT > 0) return a.predN;
    a.predT = 1 / 30;
    const p = _a.copy(this.pos), v = _b.copy(this.vel);
    for (let i = 0; i < 80; i++) {
      v.y -= G * 0.04;
      p.addScaledVector(v, 0.04);
      if (p.y <= height(p.x, p.z)) break;
    }
    a.predN = normalAt(p.x, p.z, a.predN || new THREE.Vector3(), 0.3);
    return a.predN;
  }

  _spotLanding(dt, rate) {
    const n = _n.copy(this._predictNormal());
    this._targetLandingQ(_q2, n);
    const ang = this.q.angleTo(_q2);
    if (ang < 1.75) {
      const k = 1 - Math.exp(-rate * dt);
      const before = _a.set(0, 0, 1).applyQuaternion(this.q);
      const by = Math.atan2(before.x, before.z);
      this.q.slerp(_q2, k);
      const after = _a.set(0, 0, 1).applyQuaternion(this.q);
      this.air.yaw += wrapPi(Math.atan2(after.x, after.z) - by);
    }
  }

  _land(h) {
    const a = this.air;
    const n = normalAt(this.pos.x, this.pos.z, _n, 0.3);
    const upR = _a.set(0, 1, 0).applyQuaternion(this.q);
    const fwdR = _b.set(0, 0, 1).applyQuaternion(this.q);
    const v = this.vel;
    const impact = -v.dot(n);
    const aUp = upR.angleTo(n);
    const vd = _c.copy(v).addScaledVector(n, -v.dot(n));
    const sp = vd.length();
    fwdR.addScaledVector(n, -fwdR.dot(n));
    let aYaw = 0, sw = false;
    if (sp > 1.5 && fwdR.lengthSq() > 1e-4) {
      const cy = fwdR.normalize().dot(vd.normalize());
      aYaw = Math.acos(Math.min(1, Math.abs(cy)));
      sw = cy < 0;
    }
    this.pos.y = h;
    const yawLim = sp < 9 || n.y < 0.8 ? 1.25 : 0.95;
    if (aUp > 1.1 || aYaw > yawLim || impact > 17) { this.bail(aUp > 1.1 ? 'Over-rotated' : aYaw > yawLim ? 'Landed sideways' : 'Too much air'); return; }
    const sketchy = aUp > 0.5 || aYaw > 0.5 || impact > 12;
    v.addScaledVector(n, -v.dot(n));
    if (sketchy) v.multiplyScalar(0.72);
    const f = fwdR.lengthSq() > 1e-4 ? fwdR : _b.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.heading = Math.atan2(f.x, f.z);
    this.switch = sw;
    this.state = 'ground';
    this.comp = clamp(impact / 9, 0.25, 1);
    if (this.o.spray) this.o.spray.emit(this.pos, _d.copy(v).multiplyScalar(0.4), 10 + Math.round(impact * 2), 2.5, 2.2, 0.35);
    if (this.o.sound) this.o.sound.thump(clamp(impact / 10, 0.15, 1));
    this._groundQ();
    const res = nameAir({ yaw: a.yaw, flip: a.flip, air: a.t, grab: a.bestGrab, grabTime: a.bestGrabTime, switch: a.switch, fromRail: a.fromRail, sketchy });
    if (this.o.onLand) this.o.onLand({ air: a.t, height: a.maxH, sketchy, trick: res });
    this.air = null;
  }

  // ------------------------------------------------------------------ run fences
  // the netting on either side of a run: crossing it (either way) is stopped and the rider glances off
  _fence(px, pz) {
    const f1 = fenceAt(this.pos.x, this.pos.z);
    if (!f1) return;
    const d0 = px - centerX(f1.p, pz);
    const in0 = Math.abs(d0) < f1.L, in1 = Math.abs(f1.d) < f1.L;
    if (in0 === in1) return;
    const side = Math.sign(in0 ? f1.d : d0) || 1;
    const back = in0 ? f1.L - 0.08 : f1.L + 0.08;
    this.pos.x = centerX(f1.p, this.pos.z) + side * back;
    const v = this.vel;
    if (v.x * side * (in0 ? 1 : -1) > 0) {
      const hit = Math.abs(v.x);
      v.x = -v.x * 0.25; // a soft net, not a wall
      v.z *= 0.97;
      if (this.state === 'ground') this.heading = wrapPi(this.heading - side * (in0 ? 1 : -1) * Math.min(0.5, hit * 0.05));
      if (hit > 2 && this.o.sound) this.o.sound.thump(Math.min(0.5, hit / 12));
      if (this.o.spray && hit > 3) this.o.spray.emit(this.pos, v.clone().multiplyScalar(0.2), 6, 1, 1, 0.2);
    }
    if (this.state === 'ground') this.pos.y = Math.max(this.pos.y, height(this.pos.x, this.pos.z));
  }

  // ------------------------------------------------------------------ chalets
  /** coming down over a chalet roof: drift toward its ridge, so the slide is easy to catch on a touch screen */
  _ridgeAssist(dt) {
    const rails = this.o.rails;
    if (!rails) return;
    const p = this.pos, v = this.vel;
    for (const r of rails) {
      if (r.type !== 'roof' || this.railCool.has(r)) continue;
      if (p.z < r.a.z - 4 || p.z > r.b.z - 0.5 || Math.abs(p.x - r.a.x) > r.f.w / 2 + 1.5 || p.y < r.a.y - 0.3) continue;
      const want = clamp((r.a.x - p.x) * 3.5, -4, 4);
      v.x += clamp(want - v.x, -9 * dt, 9 * dt);
      return;
    }
  }

  /** inside a chalet's walls below its roof: that's a wall. Glance off it slowly, fall at speed. */
  _houseWall() {
    // a margin as wide as the ground-normal probe, or the slope sampled across the wall would stop the skis first
    const M = 0.12, hit = houseAt(this.pos.x, this.pos.z, M);
    if (!hit || this.pos.y > hit.roof - 0.45) return false;
    const h = hit.h, v = this.vel, px = this._px, pz = this._pz;
    // the wall that was crossed
    let nx = 0, nz = 0;
    if (px <= h.x0 - M) nx = -1; else if (px >= h.x1 + M) nx = 1; else if (pz <= h.z0 - M) nz = -1; else if (pz >= h.z1 + M) nz = 1;
    else { const dx = Math.min(px - h.x0, h.x1 - px), dz = Math.min(pz - h.z0, h.z1 - pz); if (dx < dz) nx = px - h.x < 0 ? -1 : 1; else nz = pz - (h.z0 + h.z1) / 2 < 0 ? -1 : 1; }
    if (nx) this.pos.x = nx < 0 ? h.x0 - M - 0.04 : h.x1 + M + 0.04; else this.pos.z = nz < 0 ? h.z0 - M - 0.04 : h.z1 + M + 0.04;
    const vin = -(v.x * nx + v.z * nz);
    if (vin > 0) { v.x += nx * vin * 1.25; v.z += nz * vin * 1.25; } // a soft bounce back
    if (this.o.sound) this.o.sound.thump(Math.min(0.6, 0.15 + vin / 12));
    if (vin > 5) { this.bail('Hit a chalet'); return true; }
    if (this.state === 'ground') { this.pos.y = height(this.pos.x, this.pos.z); this.heading = wrapPi(this.heading + (nx ? Math.PI * 0.15 * Math.sign(v.z || 1) : 0)); }
    return true;
  }

  // ------------------------------------------------------------------ rails and boxes
  _railAssist(v, dt) {
    const rails = this.o.rails;
    if (!rails) return;
    const p = this.pos;
    let best = null, bd = 1e9;
    for (const r of rails) {
      if (this.railCool.has(r)) continue;
      _c.subVectors(p, r.a);
      const t = _c.dot(r.dir); // metres along the rail (negative = before it)
      if (t < -16 || t > 0.5) continue; // only on the approach
      if (v.dot(r.dir) < 3) continue; // must be riding its way
      _d.copy(r.a).addScaledVector(r.dir, t); // closest point on the rail's line
      const lat = Math.hypot(p.x - _d.x, p.z - _d.z);
      if (lat > 2.4 || t < 0 && lat > 0.8 - t * 0.12 + 0.6) continue;
      if (lat < bd) { bd = lat; best = r; }
    }
    if (!best) return;
    // sideways offset from the rail line (rails run straight down the fall line)
    const r = best, dx = (r.a.x + r.dir.x * (p.z - r.a.z) / Math.max(0.1, r.dir.z)) - p.x;
    const want = clamp(dx * 2.6, -3.2, 3.2);
    v.x += clamp(want - v.x, -6 * dt, 6 * dt);
    // and point the skis along it so the edges don't fight the pull
    const yaw = Math.atan2(r.dir.x, r.dir.z) + Math.atan2(want, Math.max(3, v.dot(r.dir))) * (this.switch ? -1 : 1) + (this.switch ? Math.PI : 0);
    this.heading = wrapPi(this.heading + clamp(wrapPi(yaw - this.heading), -2.5 * dt, 2.5 * dt));
  }

  _railCheck(grounded) {
    const rails = this.o.rails;
    if (!rails) return false;
    const p = this.pos, v = this.vel;
    for (const r of rails) {
      if (this.railCool.has(r)) continue;
      // quick reject
      if (Math.abs(p.x - r.a.x) > 2.5 || p.z < Math.min(r.a.z, r.b.z) - 1 || p.z > Math.max(r.a.z, r.b.z) + 1) continue;
      _c.subVectors(p, r.a);
      const t = _c.dot(r.dir);
      if (t < -0.05 || t > r.len - 0.3) continue;
      _d.copy(r.a).addScaledVector(r.dir, t);
      const lat = Math.hypot(p.x - _d.x, p.z - _d.z);
      const top = _d.y + (r.type === 'rail' ? 0.0 : 0.0);
      const dy = p.y - top;
      const along = v.dot(r.dir);
      if (lat > (r.type === 'roof' ? 1.15 : r.type === 'box' ? 0.8 : 0.65) || dy < -0.45 || dy > 0.5 || along < 2) continue;
      if (!grounded && v.y > 1.5) continue;
      // lock on
      const fwdR = _a.set(0, 0, 1).applyQuaternion(this.q);
      fwdR.y = 0; fwdR.normalize();
      const rd = _b.set(r.dir.x, 0, r.dir.z).normalize();
      const cosA = fwdR.dot(rd);
      const sinA = fwdR.x * rd.z - fwdR.z * rd.x;
      let stance, ang;
      if (Math.abs(cosA) > 0.6) { stance = cosA > 0 ? 'fwd' : 'sw'; ang = cosA > 0 ? 0 : Math.PI; }
      else { stance = 'side'; ang = sinA > 0 ? -Math.PI / 2 : Math.PI / 2; }
      const spinOn = this.air ? Math.round(Math.abs(this.air.yaw) / (Math.PI / 2)) * 90 : 0;
      const name = grindName(r, stance, spinOn);
      this.grind = { r, t, along, stance, ang, name, dist: 0, spinOn, wasAir: !grounded, turnHeld: Math.abs(this.lastInpX || 0) > 0.3 };
      this.air = null;
      this.state = 'grind';
      this.pos.copy(_d);
      this.vel.copy(r.dir).multiplyScalar(along);
      if (this.o.sound) this.o.sound.thump(0.3);
      return true;
    }
    return false;
  }

  _grind(dt, inp) {
    const g = this.grind, r = g.r;
    const acc = -G * r.dir.y - (r.type === 'box' ? 0.12 : r.type === 'roof' ? 0.09 : 0.07) * G * Math.sign(g.along);
    g.along += acc * dt;
    g.t += g.along * dt;
    g.dist += Math.abs(g.along) * dt;
    this.pos.copy(r.a).addScaledVector(r.dir, g.t);
    this.vel.copy(r.dir).multiplyScalar(g.along);
    // orientation: along the rail, turned by the stance
    const yaw = Math.atan2(r.dir.x, r.dir.z) + (g.angS === undefined ? g.ang : g.angS);
    this.heading = yaw;
    _q.setFromAxisAngle(UP, yaw);
    this.q.copy(_q);
    this.edge = damp(this.edge, Math.sin(this.t = (this.t || 0) + dt * 3) * 0.08, 4, dt);
    // left / right on the rail turns the skis across it (50-50 -> lipslide / boardslide) and back
    if (Math.abs(inp.x) > 0.6 && !g.turnHeld) {
      g.turnHeld = true;
      if (g.stance === 'side') { g.stance = Math.cos(g.ang0 || 0) < 0 ? 'sw' : 'fwd'; g.ang = g.stance === 'sw' ? Math.PI : 0; }
      else { g.ang0 = g.ang; g.stance = 'side'; g.ang = (inp.x > 0 ? -1 : 1) * Math.PI / 2; }
      g.name = grindName(r, g.stance, g.spinOn);
      if (this.o.sound) this.o.sound.thump(0.15);
    } else if (Math.abs(inp.x) < 0.3) g.turnHeld = false;
    g.angS = g.angS === undefined ? g.ang : g.angS + clamp(wrapPi(g.ang - g.angS), -9 * dt, 9 * dt);
    if (inp.jump) { this.charge = Math.min(1, this.charge + dt / CHARGE_T); this.holdT += dt; }
    const off = g.t > r.len || g.t < 0 || Math.abs(g.along) < 0.5;
    const popped = !inp.jump && this.charge > 0;
    if (off || popped) {
      this.railCool.set(r, 0.6);
      const res = { name: g.name, pts: Math.round((80 + g.dist * 22) * (g.stance === 'side' ? 1.3 : 1) * (r.type === 'roof' ? 1.4 : 1) * (g.spinOn >= 180 ? 1 + g.spinOn / 360 : 1) / 5) * 5, dist: g.dist, rail: true };
      if (this.o.onGrind) this.o.onGrind(res);
      this.switch = g.stance === 'sw';
      this.vel.y += popped ? 2.2 + 3.4 * Math.pow(this.charge, 0.65) : 0.8;
      this.charge = 0;
      this._takeoff(popped, g.stance === 'side');
      this.air.switch = g.stance === 'sw';
    }
  }

  // ------------------------------------------------------------------ bails
  bail(why = '') {
    if (this.state === 'crash') return;
    const v = this.vel, sp = v.length();
    this.state = 'crash';
    this.crashT = 0; this.crashRest = 0; this.crashWhy = why;
    this.air = null; this.grind = null; this.charge = 0; this.autoStop = false;
    // physics now follows the body's centre: a ball about 0.3 m round, 0.85 m above the feet
    _c.set(0, 0.85, 0).applyQuaternion(this.q);
    this.pos.add(_c);
    // the fall sets the tumble: pitch over the direction of travel, plus some cartwheel and twist
    const hv = _a.set(v.x, 0, v.z);
    const hs = hv.length();
    if (hs > 0.5) hv.divideScalar(hs); else hv.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const pitchAxis = _b.crossVectors(UP, hv).normalize();
    const r = () => Math.random() - 0.5;
    this.crashW = new THREE.Vector3().addScaledVector(pitchAxis, clamp(hs * 0.32, 1.2, 9) * (Math.random() < 0.8 ? 1 : -1))
      .addScaledVector(hv, r() * hs * 0.25).addScaledVector(UP, r() * 4);
    this.ejected = sp > 9; // a hard fall pops the skis off
    this.crashHits = 0;
    if (this.o.onBail) this.o.onBail(why, { speed: sp, ejected: this.ejected });
    if (this.o.sound) this.o.sound.bail();
    if (this.o.spray) this.o.spray.emit(this.pos, this.vel.clone().multiplyScalar(0.3), 45, 3.5, 3, 0.3);
  }

  _crash(dt) {
    this.crashT += dt;
    const R = 0.3;
    const v = this.vel, w = this.crashW;
    const h = height(this.pos.x, this.pos.z);
    const n = normalAt(this.pos.x, this.pos.z, _n, 0.3);
    v.y -= G * dt;
    v.multiplyScalar(1 - 0.004 * v.length() * dt);
    const pen = (h + R / Math.max(0.3, n.y)) - this.pos.y;
    let contact = false;
    if (pen > -0.03) {
      contact = true;
      if (pen > 0) this.pos.y += pen;
      const vn = v.dot(n);
      if (vn < 0) {
        // bounce a little on hard hits, and kick up snow
        const rest = vn < -4 ? 0.25 : 0;
        v.addScaledVector(n, -vn * (1 + rest));
        if (vn < -2.5) {
          this.crashHits++;
          if (this.o.spray) this.o.spray.emit(this.pos, v.clone().multiplyScalar(0.25), 22, 2.5, 2.4, 0.28);
          if (this.o.sound) this.o.sound.thump(Math.min(1, -vn / 10));
          // the snow grabs the body: the tumble changes direction
          w.multiplyScalar(0.7).add(_c.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(-vn * 0.5));
        }
      }
      // sliding on snow: a body is much draggier than skis
      const vt = _c.copy(v).addScaledVector(n, -v.dot(n));
      const st = vt.length();
      const dec = Math.min(st, (0.9 * G * n.y + 0.03 * st * st) * dt);
      if (st > 0) v.addScaledVector(vt, -dec / st);
      // rolling: spin follows the slide, and dies away
      w.multiplyScalar(Math.exp(-(st < 3 ? 6 : 2.2) * dt));
      _d.crossVectors(n, vt).multiplyScalar(0.6 / R);
      if (st > 3) w.lerp(_d, 1 - Math.exp(-1.5 * dt));
    }
    this.pos.addScaledVector(v, dt);
    // turn the body
    const wl = w.length();
    if (wl > 1e-4) { _q.setFromAxisAngle(_c.copy(w).divideScalar(wl), wl * dt); this.q.premultiply(_q); }
    // once slow, settle flat on the snow, on your back, head uphill
    const sp = v.length();
    if (contact && sp < 2.5) {
      const down = _a.set(-n.x, 0, -n.z); // uphill, flattened
      if (down.lengthSq() < 1e-4) down.set(0, 0, -1);
      down.addScaledVector(n, -down.dot(n)).normalize();
      _m.makeBasis(_b.crossVectors(down, n).normalize(), down, n);
      _q2.setFromRotationMatrix(_m);
      this.q.slerp(_q2, 1 - Math.exp(-4 * dt));
      this.crashRest += dt;
    } else this.crashRest = 0;
    this.crashSettled = contact && sp < 2.5;
    if ((this.crashRest > 1.0 && this.crashT > 1.6) || this.crashT > 9) {
      // back on your feet, facing across the hill and then down it
      const n2 = normalAt(this.pos.x, this.pos.z, _n);
      this.heading = Math.atan2(n2.x, n2.z);
      if (Math.hypot(n2.x, n2.z) < 0.05) this.heading = 0;
      this.vel.set(0, 0, 0);
      this.pos.y = height(this.pos.x, this.pos.z);
      this.state = 'ground';
      this.crashW = null;
      this._groundQ();
      if (this.o.tracks) this.o.tracks.cut();
      if (this.o.onRecover) this.o.onRecover();
    }
  }

  // ------------------------------------------------------------------ drag lift
  startLift(lift) {
    this.lift = { L: lift, u: Math.max(0, lift.zBottom - this.pos.z) };
    this.state = 'lift';
    this.air = null; this.grind = null; this.charge = 0;
    this.vel.set(0, 0, 0);
    this.autoStop = false;
    if (this.o.tracks) this.o.tracks.cut();
  }
  _lift(dt) {
    const L = this.lift.L;
    this.lift.u += L.speed * dt;
    L.trackPoint(this.lift.u, this.pos);
    this.heading = Math.PI;
    this.edge = 0;
    const n = normalAt(this.pos.x, this.pos.z, _n);
    const f = _a.set(0, 0, -1); f.addScaledVector(n, -f.dot(n)).normalize();
    const left = _b.crossVectors(n, f).normalize();
    _m.makeBasis(left, n, f);
    this.q.setFromRotationMatrix(_m);
    this.vel.copy(f).multiplyScalar(L.speed);
    if (this.lift.u >= L.len) this.endLift();
  }
  endLift() {
    const L = this.lift.L;
    // step off at the top and turn toward the park
    const z = L.zTop + 6, x = centerX(L.park, z) + Math.sign(L.park.lift) * 6;
    this.lift = null;
    this.spawn(x, z, 0);
    if (this.o.onLiftEnd) this.o.onLiftEnd(L);
  }

  /** pose for the rider model this frame */
  poseFor(inp) {
    const st = this.state;
    const P = { mode: 'ski', armL: null, armR: null, skiPitch: 0, skiYaw: 0, skiRoll: 0, flail: 0, legTuck: 0, lean: 0, twist: 0, side: 0, poleSwing: 0, spread: 0.13, head: 0 };
    if (st === 'ground') {
      P.crouch = clamp(0.28 + (this.charge > 0 ? 0.3 * Math.min(1, this.holdT / 0.3) + 0.22 * this.charge : 0) + this.tuck * 0.55 + this.comp * 0.55 + this.skid * 0.15, 0, 1);
      P.side = this.edge * 0.45;
      P.twist = -this.edge * 0.3;
      P.lean = this.tuck * 0.15;
      P.spread = 0.12 + Math.abs(this.edge) * 0.03;
      if (this.tuck > 0.5) { P.armL = new THREE.Vector3(0.18, 0.62, 0.42); P.armR = new THREE.Vector3(-0.18, 0.62, 0.42); }
    } else if (st === 'air') {
      const a = this.air;
      const g = a.grab;
      P.crouch = 0.42;
      P.legTuck = g ? 1 : 0.3 + Math.min(0.3, Math.abs(a.flipV) * 0.06);
      P.flail = g ? 0 : clamp(Math.abs(a.spinV) * 0.04, 0, 0.3);
      if (g) {
        const gp = GRAB_POSE[g];
        if (gp.armR) P.armR = new THREE.Vector3(...gp.armR);
        if (gp.armL) P.armL = new THREE.Vector3(...gp.armL);
        P.skiPitch = gp.skiPitch; P.skiYaw = gp.skiYaw;
        P.crouch = 0.78;
      }
    } else if (st === 'grind') {
      P.crouch = 0.42; P.flail = 0.32;
    } else if (st === 'lift') {
      P.mode = 'lift'; P.crouch = 0.22;
    } else if (st === 'crash') {
      if (this.crashSettled) { P.crouch = 0.05; P.flail = 0.12; P.legTuck = 0.05; P.spread = 0.2; }
      else { P.crouch = 0.15; P.flail = 1; P.legTuck = 0.35; P.spread = 0.25; }
    }
    return P;
  }
}
