// Bike physics: arcade grip on the ground, real ballistic flight in the air, flips, style tricks
// and the landing check (match the slope or crash).
import * as THREE from 'three';
import { clamp, lerp, wrapAngle, smoothstep } from './noise.js';
import { GRAVITY as G } from './maps.js';
import { WHEELBASE } from './models.js';
import { PLAY } from './terrain.js';
import { TRICKS } from './career.js';

const TAU = Math.PI * 2;
const HB = WHEELBASE / 2;

export class BikePhysics {
  constructor(terrain, world) {
    this.t = terrain; this.w = world;
    this.pos = new THREE.Vector3();
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.trickW = {}; for (const t of TRICKS) this.trickW[t.id] = 0;
    this.events = [];
    this.reset(0, 0, 0);
  }

  reset(x, z, yaw, speed = 0) {
    this._gc = false;
    const t = this.t;
    this.yaw = yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hf = t.heightAt(x + fx * HB, z + fz * HB), hr = t.heightAt(x - fx * HB, z - fz * HB);
    this.pos.set(x, (hf + hr) / 2, z);
    this.vx = fx * speed; this.vz = fz * speed; this.vy = 0;
    this.spd = speed; this.lat = 0;
    this.pitch = Math.atan2(hf - hr, WHEELBASE); this.gp = this.pitch;
    this.pitchVel = 0; this.roll = 0; this.whip = 0;
    this.grounded = true; this.air = false; this.airT = 0; this.gap = 0;
    this.preload = 0; this.compress = 0; this.wheelie = 0; this.brakeF = 0; this.dive = 0; this.skid = 0;
    this.crashed = false; this.crashT = 0;
    this.jump = null;
    for (const k in this.trickW) this.trickW[k] = 0;
    this.activeTrick = null;
    this.safe = { x, z, yaw, t: 0 };
    this.groundT = 0;
    this.combo = 0; this.lastLand = -99;
    this.time = this.time || 0;
  }

  get speed() { return Math.hypot(this.vx, this.vz, this.grounded ? 0 : this.vy); }
  get forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  /** advance one fixed step */
  step(dt, inp, spec, opts) {
    this.time += dt;
    if (this.crashed) { this._crashStep(dt); return; }
    const t = this.t;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw); // bike's left
    const p = this.pos;

    if (this.grounded) {
      // ----- riding on the ground
      const hf = t.heightAt(p.x + fx * HB, p.z + fz * HB), hr = t.heightAt(p.x - fx * HB, p.z - fz * HB);
      const gp = Math.atan2(hf - hr, WHEELBASE);
      this.gp = gp;
      // speed along the slope (so climbing a kicker trades speed for height, like real energy)
      const cg = Math.cos(gp), sg = Math.sin(gp);
      // while the wheels stay down, carry the along-slope speed over (re-projecting every step would bleed
      // speed on tight transitions); after a landing or a reset, project the velocity onto the slope
      let spd = this._gc ? this.spd : (this.vx * fx + this.vz * fz) * cg + this.vy * sg;
      let lat = this.vx * sx + this.vz * sz;
      const onDirt = t.dirtAt(p.x, p.z);
      let a = 0;
      const top = spec.top;
      if (inp.throttle > 0) {
        const f = spd < 0 ? 1 : Math.max(0, 1 - Math.pow(spd / top, 2.2));
        // the rear tyre can't put the power down on a steep face, so kickers aren't throttle-boosted
        const climb = clamp(1 - (gp - 0.22) * 2.6, 0.2, 1);
        a += spec.accel * inp.throttle * (0.35 + 0.65 * f) * (spd > top ? 0 : 1) * climb;
      }
      // brakes: pressure builds over a moment, and stopping power is limited by tyre grip
      // (~0.8 g on hard-packed dirt, less on grass); squeeze too hard at speed and the rear skids
      this.brakeF = lerp(this.brakeF || 0, inp.brake, 1 - Math.exp(-dt * (inp.brake > (this.brakeF || 0) ? 7 : 12)));
      const mu = (0.62 + onDirt * 0.18) * (0.85 + 0.15 * spec.grip);
      if (this.brakeF > 0.02) {
        if (spd > 0.6) a -= mu * G * this.brakeF * (0.55 + 0.45 * clamp(spd / 6, 0, 1));
        else if (spd > -5 && inp.brake > 0) a -= 4 * inp.brake; // nearly stopped: back up slowly
      }
      this.skid = this.brakeF > 0.55 && spd > 5 ? clamp((this.brakeF - 0.55) * 2.4, 0, 1) * clamp((spd - 5) / 10, 0, 1) : 0;
      if (this.skid > 0) lat += (Math.random() - 0.5) * this.skid * 6 * dt; // the rear steps out a little
      // closing the throttle slows a four-stroke more than a two-stroke (engine braking)
      if (!inp.throttle && spd > 3) a -= spec.engBrake ?? 0.45;
      // the fork dives under braking and rebounds when you let go
      this.dive = lerp(this.dive || 0, spd > 1 ? this.brakeF * clamp(spd / 8, 0, 1) : 0, 1 - Math.exp(-dt * 9));
      a -= 0.0032 * spd * Math.abs(spd);
      a -= Math.sign(spd) * (0.35 + (1 - onDirt) * 0.35) * (Math.abs(spd) > 0.2 ? 1 : 0);
      a -= G * sg;
      spd += a * dt;
      if (Math.abs(spd) < 0.15 && !inp.throttle && Math.abs(gp) < 0.08) spd = 0;
      // steering: quick at low speed, calmer when fast
      const sf = clamp(Math.abs(spd) / 4, 0, 1) / (1 + Math.abs(spd) / 26);
      const turn = inp.steer * 1.85 * spec.grip * sf * Math.sign(spd || 1);
      this.yaw -= turn * dt;
      // sideways slide fades out (faster with grippy tyres)
      lat *= Math.exp(-dt * 7 * spec.grip * (0.6 + onDirt * 0.4));
      const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw), nsx = Math.cos(this.yaw), nsz = -Math.sin(this.yaw);
      this.vx = nfx * spd * cg + nsx * lat; this.vz = nfz * spd * cg + nsz * lat;
      this.spd = spd; this._gc = true;
      // lean into turns
      this.roll = lerp(this.roll, inp.steer * clamp(Math.abs(spd) / 14, 0, 1) * 0.42, 1 - Math.exp(-dt * 6));
      this.pitch = lerp(this.pitch, gp, 1 - Math.exp(-dt * 30));
      // preload / pump: hold lean-back on the ground, let go (or hit a lip) to pop
      if (inp.leanBack) this.preload = Math.min(1, this.preload + dt * 2.2);
      else if (this.preload > 0) { this.vy += 3.6 * this.preload; this.pitchVel += 0.6 * this.preload; this.preload = 0; this._pop = true; }
      this.wheelie = lerp(this.wheelie, inp.leanBack && inp.throttle && spd > 2 ? 0.32 : 0, 1 - Math.exp(-dt * 4));
      this.groundT += dt;
      if (this.groundT > 0.8 && Math.abs(gp) < 0.12 && Math.abs(spd) > 2 && Math.abs(p.x) < PLAY - 20 && Math.abs(p.z) < PLAY - 20 && t.heightAt(p.x, p.z) - p.y < 0.3) {
        if (this.time - this.safe.t > 1) this.safe = { x: p.x, z: p.z, yaw: this.yaw, t: this.time };
      }
    } else {
      // ----- flying
      this.airT += dt;
      const drag = 1 - 0.0016 * dt * Math.hypot(this.vx, this.vz);
      this.vx *= drag; this.vz *= drag;
      // lean back / forward turns the bike over
      const lean = (inp.leanBack ? 1 : 0) - (inp.leanFwd ? 1 : 0) + (inp.leanAxis || 0);
      const L = clamp(lean, -1, 1);
      const acc = 9.4 * spec.rot, maxV = 6.2 * spec.rot;
      if (Math.abs(L) > 0.05) {
        this.pitchVel += L * acc * dt;
        this.pitchVel = clamp(this.pitchVel, -maxV, maxV);
      } else if (inp.brake > 0) {
        // tapping the rear brake in the air stops the wheel spinning and drops the nose, like the real trick
        this.pitchVel -= inp.brake * 2.4 * spec.rot * dt;
      } else {
        this.pitchVel *= Math.exp(-dt * 4.5);
        // gentle landing help: nose follows the flight path when you're close to upright
        const traj = Math.atan2(this.vy, Math.hypot(this.vx, this.vz) + 0.01) * 0.85;
        const rel = wrapAngle(this.pitch - traj);
        if (Math.abs(rel) < 1.1 && opts.assist > 0) this.pitchVel -= rel * opts.assist * 3.2 * dt;
      }
      this.pitch += this.pitchVel * dt;
      if (this.jump) this.jump.rot += this.pitchVel * dt;
      // whip: throw the bike sideways with steer
      // close to the ground on the way down the rider straightens up by instinct
      const nearGround = this.vy < 0 && this.gap < 2.2;
      const wt = nearGround ? 0 : inp.steer * 0.95;
      this.whip = lerp(this.whip, wt, 1 - Math.exp(-dt * (Math.abs(wt) > Math.abs(this.whip) ? 4.2 : 6)));
      this.yaw -= inp.steer * 0.35 * dt;
      this.roll = lerp(this.roll, 0, 1 - Math.exp(-dt * 3));
      this._tricks(dt, inp, opts);
    }

    // ----- integrate
    this.vy -= G * dt;
    p.x += this.vx * dt; p.z += this.vz * dt; p.y += this.vy * dt;

    // world edge
    const lim = PLAY + 22;
    if (Math.abs(p.x) > lim) { p.x = Math.sign(p.x) * lim; this.vx *= -0.2; this._gc = false; }
    if (Math.abs(p.z) > lim) { p.z = Math.sign(p.z) * lim; this.vz *= -0.2; this._gc = false; }

    // ----- ground contact
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
    const hf = t.heightAt(p.x + nfx * HB, p.z + nfz * HB), hr = t.heightAt(p.x - nfx * HB, p.z - nfz * HB);
    const gy = (hf + hr) / 2;
    this.gap = p.y - gy;
    // how fast the ground rises under our horizontal motion
    // ground rise under the rear half of the bike, along the direction of travel
    const hv = Math.hypot(this.vx, this.vz);
    let slopeVy = 0;
    if (hv > 0.05) {
      const dx = this.vx / hv, dz = this.vz / hv;
      slopeVy = hv * (t.heightAt(p.x + dx * 0.15, p.z + dz * 0.15) - t.heightAt(p.x - dx * 0.65, p.z - dz * 0.65)) / 0.8;
    }
    if (p.y <= gy) {
      const impact = slopeVy - this.vy;
      p.y = gy;
      if (this.air) this._land(impact, Math.atan2(hf - hr, WHEELBASE), spec, opts);
      if (!this.crashed) this.vy = Math.max(this.vy, slopeVy);
      this.grounded = true;
      this.compress = Math.min(1, this.compress + Math.max(0, impact) * 0.06);
    } else if (this.gap < 0.05 && !this.air && !this._pop) {
      this.grounded = true; // tiny float over a crest still counts as riding
    } else {
      this.grounded = false;
      if (!this.air && (this.gap > 0.22 || this._pop)) this._takeoff();
    }
    this._pop = false;
    this.compress = lerp(this.compress, inp.leanBack && this.grounded ? this.preload * 0.6 : 0, 1 - Math.exp(-dt * 7));

    // ----- obstacles
    const o = this.w.hit(p.x, p.z, 0.45);
    if (o) {
      const sp = Math.hypot(this.vx, this.vz);
      if (sp > 7.5) this._crash('Hit an obstacle');
      else {
        const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1;
        p.x = o.x + dx / d * (o.r + 0.46); p.z = o.z + dz / d * (o.r + 0.46);
        this.vx *= 0.2; this.vz *= 0.2;
      }
    }
  }

  _takeoff() {
    this._gc = false;
    this.air = true; this.grounded = false; this.airT = 0;
    this.jump = { x0: this.pos.x, z0: this.pos.z, y0: this.pos.y, maxGap: 0, rot: 0, tricks: [], whipMax: 0, flips: 0 };
    this.groundT = 0;
  }

  _tricks(dt, inp, opts) {
    const j = this.jump;
    if (!j) return;
    j.maxGap = Math.max(j.maxGap, this.gap);
    j.whipMax = Math.max(j.whipMax, Math.abs(this.whip));
    // announce flips as soon as they come around
    const full = Math.floor(Math.abs(j.rot) / TAU + 0.12);
    if (full > j.flips) { j.flips = full; this.events.push({ type: 'flipping', n: full, back: j.rot > 0 }); }
    // style tricks: one at a time, hold to keep it out
    if (!this.activeTrick) {
      for (const tr of TRICKS) if (inp.tricks[tr.id] && opts.level >= tr.level && this.airT > 0.12) { this.activeTrick = tr; this.trickHold = 0; break; }
    }
    for (const tr of TRICKS) {
      const on = this.activeTrick === tr && inp.tricks[tr.id];
      this.trickW[tr.id] = clamp(this.trickW[tr.id] + (on ? dt / 0.3 : -dt / 0.24), 0, 1);
    }
    const a = this.activeTrick;
    if (a) {
      if (this.trickW[a.id] > 0.85) this.trickHold += dt;
      if (!inp.tricks[a.id]) {
        if (this.trickHold > 0.08) {
          const pts = Math.round(a.value * (1 + Math.min(this.trickHold, 2) * 0.9) / 10) * 10;
          j.tricks.push({ id: a.id, name: a.name, pts });
          this.events.push({ type: 'trick', name: a.name, pts });
        }
        this.activeTrick = null;
      }
    }
    if (j.whipMax > 0.55 && !j.whipped && Math.abs(this.whip) < 0.35) { j.whipped = true; j.tricks.push({ id: 'whip', name: 'Whip', pts: 220 }); this.events.push({ type: 'trick', name: 'Whip', pts: 220 }); }
  }

  _land(impact, gp, spec, opts) {
    this._gc = false;
    const j = this.jump;
    this.air = false;
    const rel = this.pitch - gp;
    const k = Math.round(rel / TAU);
    const err = rel - k * TAU;
    const hsp = Math.hypot(this.vx, this.vz);
    // big, fast landings are long and the suspension soaks up more of the hit
    impact *= clamp(17 / Math.max(hsp, 1), 0.55, 1);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const sideA = hsp > 3 ? Math.acos(clamp((this.vx * fx + this.vz * fz) / hsp, -1, 1)) : 0;
    let trickOut = 0; for (const id in this.trickW) trickOut = Math.max(trickOut, this.trickW[id]);
    const airT = this.airT;
    let why = null;
    if (Math.abs(err) > spec.landTol + (airT < 0.5 ? 0.25 : 0)) why = err > 0 ? 'Looped out: landed on the back wheel' : 'Nose-dived: landed on the front wheel';
    else if (impact > spec.impact) why = 'Hard landing: you cased it';
    else if (trickOut > 0.35) why = 'Still mid-trick when you landed';
    else if (Math.abs(this.whip) > 0.62) why = 'Landed sideways out of the whip';
    else if (sideA > 0.9 && airT > 0.3) why = 'Landed sideways';
    this.pitch = gp + err;
    this.pitchVel = 0;
    if (why) { this._crash(why); return; }
    // finish a trick that was still held right at touchdown (but already tucked back)
    this.activeTrick = null;
    for (const id in this.trickW) this.trickW[id] = 0;
    this.whip = 0;
    // keep the speed that runs along the landing; lose some for bad angles and big impacts
    const loss = clamp((impact - 3) / 28, 0, 0.45) + Math.abs(err) * 0.25 + sideA * 0.2;
    this.vx *= 1 - loss; this.vz *= 1 - loss;
    this.lastLand = this.time;
    if (!j || airT < 0.5) { this.jump = null; return; }
    const dist = Math.hypot(this.pos.x - j.x0, this.pos.z - j.z0);
    const flips = Math.abs(k);
    const perfect = Math.abs(err) < 0.12 && impact < 6;
    this.combo = this.time - (this.prevLand || -99) < airT + 4.5 ? this.combo + 1 : 1;
    this.prevLand = this.time;
    this.events.push({ type: 'land', airT, dist, height: j.maxGap, flips, back: k > 0, tricks: j.tricks, perfect, impact, combo: this.combo });
    this.jump = null;
  }

  _crash(why) {
    this.crashed = true; this.crashT = 0; this.air = false; this.jump = null; this.activeTrick = null; this.why = why;
    this.combo = 0;
    this.crashSpin = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6);
    this.events.push({ type: 'crash', why });
  }

  _crashStep(dt) {
    this.crashT += dt;
    const p = this.pos, t = this.t;
    this.vy -= G * dt;
    p.x += this.vx * dt; p.y += this.vy * dt; p.z += this.vz * dt;
    const gy = t.heightAt(p.x, p.z);
    if (p.y < gy) { p.y = gy; this.vy = Math.abs(this.vy) * 0.3; this.vx *= 0.6; this.vz *= 0.6; this.crashSpin.multiplyScalar(0.6); }
    const lim = PLAY + 22;
    p.x = clamp(p.x, -lim, lim); p.z = clamp(p.z, -lim, lim);
    this.pitch += this.crashSpin.x * dt; this.roll += this.crashSpin.z * dt; this.yaw += this.crashSpin.y * dt;
  }
}
