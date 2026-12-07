// Height field for one map: rolling base terrain, the carved motocross loop (jumps, whoops,
// banked berms) and free-ride ramps. Physics samples the same triangles the renderer draws.
import * as THREE from 'three';
import { makeNoise, mulberry32, clamp, lerp, smoothstep } from './noise.js';
import { featureShape, jumpShape, GRAVITY } from './maps.js';

export const SIZE = 1024, HALF = 512, N = SIZE + 1, PLAY = 455;
const STEP = 0.5; // corridor sample spacing (m)
const CH = 64; // cells per chunk side
const NCH = SIZE / CH;

const tick = () => new Promise(r => setTimeout(r, 0));

export class Terrain {
  constructor(map) {
    this.map = map;
    this.noise = makeNoise(map.seed);
    this.rnd = mulberry32(map.seed * 7 + 3);
    this.h = new Float32Array(N * N);
    this.dirt = new Uint8Array(N * N);
    this.ramps = [];
    this.tokens = [];
    this.features = [];
  }

  // ---------------------------------------------------------------- generation
  async generate(progress = () => {}) {
    progress(0.05, 'Laying out the track');
    this._trackPath();
    this._trackDistField();
    this._planRamps();
    await tick();
    progress(0.15, 'Shaping the hills');
    const { h } = this;
    for (let gz = 0; gz < N; gz++) {
      const z = gz - HALF;
      for (let gx = 0; gx < N; gx++) h[gz * N + gx] = this.baseH(gx - HALF, z);
      if ((gz & 127) === 0) { progress(0.15 + 0.35 * gz / N, 'Shaping the hills'); await tick(); }
    }
    progress(0.52, 'Building jumps');
    await tick();
    this._trackHeights();
    this._placeRamps();
    progress(0.6, 'Carving the dirt');
    await tick();
    this._rasterize();
    progress(0.7, 'Carving the dirt');
    await tick();
    this._placeTokens();
  }

  /** closed spline loop for the motocross track */
  _trackPath() {
    const t = this.map.track, r = this.rnd;
    const ctrl = [];
    for (let i = 0; i < t.pts; i++) {
      const a = i / t.pts * Math.PI * 2 + (r() - 0.5) * 0.18;
      const rr = 1 + (r() * 2 - 1) * t.wobble;
      ctrl.push(new THREE.Vector3(t.cx + Math.cos(a) * t.rx * rr, 0, t.cz + Math.sin(a) * t.rz * rr));
    }
    const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
    const L = curve.getLength();
    const n = Math.round(L / STEP);
    const pts = curve.getSpacedPoints(n);
    const tr = { n, len: n * STEP, x: new Float32Array(n), z: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n), k: new Float32Array(n), h: new Float32Array(n), half: t.half, closed: true };
    for (let i = 0; i < n; i++) { tr.x[i] = pts[i].x; tr.z[i] = pts[i].z; }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      let dx = tr.x[b] - tr.x[a], dz = tr.z[b] - tr.z[a];
      const l = Math.hypot(dx, dz) || 1; tr.tx[i] = dx / l; tr.tz[i] = dz / l;
    }
    // signed curvature (+ = turning left), smoothed
    const K = 6;
    for (let i = 0; i < n; i++) {
      const a = (i - K + n) % n, b = (i + K) % n;
      const cr = tr.tz[a] * tr.tx[b] - tr.tx[a] * tr.tz[b];
      tr.k[i] = Math.asin(clamp(cr, -1, 1)) / (2 * K * STEP);
    }
    smoothLoop(tr.k, 14, 3);
    this.track = tr;
  }

  _trackDistField() {
    const G = 129, cell = SIZE / (G - 1), f = new Float32Array(G * G), tr = this.track;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = i * cell - HALF, z = j * cell - HALF;
      let best = 1e9;
      for (let s = 0; s < tr.n; s += 8) { const dx = tr.x[s] - x, dz = tr.z[s] - z; const d = dx * dx + dz * dz; if (d < best) best = d; }
      f[j * G + i] = Math.sqrt(best);
    }
    this.tdf = { G, cell, f };
  }
  trackDist(x, z) {
    const { G, cell, f } = this.tdf;
    const fx = clamp((x + HALF) / cell, 0, G - 1.001), fz = clamp((z + HALF) / cell, 0, G - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * G + i;
    return lerp(lerp(f[o], f[o + 1], u), lerp(f[o + G], f[o + G + 1], u), v);
  }

  /** natural ground before any digging */
  baseH(x, z) {
    const T = this.map.terrain, nz = this.noise;
    const cheb = Math.max(Math.abs(x), Math.abs(z));
    const td = cheb < HALF + 2 ? this.openDist(x, z) : 500;
    const flat = 1 - T.flatten * (1 - smoothstep(14, 100, td));
    let h = T.amp * nz.fbm(x / T.scale, z / T.scale, 4) * flat + T.amp2 * nz.fbm(x / T.scale2 + 31.7, z / T.scale2 - 12.3, 3) * (0.35 + 0.65 * flat);
    if (T.type === 'dunes') h += 4 * nz.ridged(x / 90 + 4, z / 140, 2) * flat;
    if (T.type === 'canyon') {
      const v = nz.fbm(x / 210 + 9, z / 210 - 3, 3) + 0.08 * nz.n2(x / 30, z / 30);
      const lvl = smoothstep(0.1, 0.14, v) * 0.5 + smoothstep(0.26, 0.29, v) * 0.3 + smoothstep(0.4, 0.43, v) * 0.2;
      h += lvl * T.mesa * smoothstep(40, 95, td);
    }
    if (T.type === 'mountain') {
      const dx = x - 170, dz = z + 190;
      const d = Math.hypot(dx, dz);
      h += T.peak * Math.exp(-(d * d) / (240 * 240)) * (0.85 + 0.3 * nz.ridged(x / 160, z / 160, 3)) * smoothstep(30, 110, td);
      h += 26 * nz.ridged(x / 190 - 7, z / 190 + 2, 3) * smoothstep(50, 140, td);
    }
    // valley walls around the edge, and mountains far outside
    h += smoothstep(PLAY - 25, HALF + 30, cheb) * (38 + 18 * nz.fbm(x / 120, z / 120, 2));
    if (cheb > HALF) h += smoothstep(HALF, 2200, cheb) * (260 + 160 * nz.ridged(x / 700, z / 700, 4));
    return h;
  }

  _gridBase(x, z) { return this.heightAt(x, z); }

  _trackHeights() {
    const tr = this.track, t = this.map.track, n = tr.n;
    for (let i = 0; i < n; i++) tr.h[i] = this.heightAt(tr.x[i], tr.z[i]);
    smoothLoop(tr.h, 50, 4);
    // place jumps on the straighter parts
    const gl = Float32Array.from(tr.h);
    const pool = t.pool;
    let s = 45, k = 0;
    const maxK = (a, b) => { let m = 0; for (let q = Math.floor(a / STEP); q <= b / STEP; q++) m = Math.max(m, Math.abs(tr.k[((q % n) + n) % n])); return m; };
    while (s < tr.len - 40) {
      const spec = pool[k % pool.length];
      const shape = featureShape(spec);
      if (s + shape.len > tr.len - 35) break;
      if (maxK(s - 6, s + shape.len + 6) < 0.011) {
        const i0 = Math.floor(s / STEP), i1 = Math.ceil((s + shape.len) / STEP);
        const lipY = gl[Math.min(n - 1, Math.round((s + shape.lipAt) / STEP))] + shape.H;
        this.features.push({ s0: s, spec, shape, lipY });
        for (let i = i0; i <= i1 && i < n; i++) tr.h[i] = shape.abs(i * STEP - s, gl[i], lipY);
        s += shape.len + 22 + this.rnd() * 20; k++;
      } else s += 4;
    }
    const prof = new Float32Array(n);
    for (let i = 0; i < n; i++) prof[i] = tr.h[i] - gl[i];
    tr.prof = prof;
  }

  /** choose where the free-ride jumps go (before the land is shaped, so the land can be flattened around them) */
  _planRamps() {
    const r = this.rnd, segs = [];
    this.rampPlan = [];
    for (const spec of this.map.ramps) {
      const shape = jumpShape({ H: spec.H, a: spec.a, v: spec.v, gap: true });
      const approach = 55 + spec.v * 1.2;
      const total = approach + shape.len + 20;
      let placed = null;
      for (let tries = 0; tries < 1500 && !placed; tries++) {
        const lim = PLAY - 40 - total * 0.5;
        if (lim < 20) break;
        const cx = (r() * 2 - 1) * lim, cz = (r() * 2 - 1) * lim;
        const yaw = r() * Math.PI * 2;
        const dx = Math.sin(yaw), dz = Math.cos(yaw);
        const sx = cx - dx * total / 2, sz = cz - dz * total / 2;
        const ex = cx + dx * total / 2, ez = cz + dz * total / 2;
        let ok = Math.max(Math.abs(sx), Math.abs(sz), Math.abs(ex), Math.abs(ez)) < PLAY - 25;
        for (let u = 0; ok && u <= total; u += 6) if (this.trackDist(sx + dx * u, sz + dz * u) < 24 + spec.H) ok = false;
        for (const o of segs) if (ok && segDist(sx, sz, ex, ez, o[0], o[1], o[2], o[3]) < 30 + spec.H * 2) ok = false;
        if (ok) placed = { spec, shape, sx, sz, ex, ez, dx, dz, yaw, approach, total };
      }
      if (!placed) continue;
      segs.push([placed.sx, placed.sz, placed.ex, placed.ez]);
      this.rampPlan.push(placed);
    }
    // distance to the nearest ridden line (track, or a jump run counted 2.2x so its flat valley stays narrow)
    const { G, cell, f } = this.tdf, o = new Float32Array(f);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = i * cell - HALF, z = j * cell - HALF;
      for (const p of this.rampPlan) o[j * G + i] = Math.min(o[j * G + i], 2.2 * pointSegDist(x, z, p.sx, p.sz, p.ex, p.ez));
    }
    this.odf = o;
  }
  openDist(x, z) {
    const { G, cell } = this.tdf, f = this.odf;
    const fx = clamp((x + HALF) / cell, 0, G - 1.001), fz = clamp((z + HALF) / cell, 0, G - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * G + i;
    return lerp(lerp(f[o], f[o + 1], u), lerp(f[o + G], f[o + G + 1], u), v);
  }

  _placeRamps() {
    for (const placed of this.rampPlan) {
      const { spec, shape } = placed;
      const n = Math.round(placed.total / STEP);
      const c = { n, x: new Float32Array(n), z: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n), h: new Float32Array(n), k: null, half: spec.mega ? 7.5 : 4.6 + spec.H * 0.12, closed: false };
      for (let i = 0; i < n; i++) {
        const u = i * STEP;
        c.x[i] = placed.sx + placed.dx * u; c.z[i] = placed.sz + placed.dz * u;
        c.tx[i] = placed.dx; c.tz[i] = placed.dz;
        c.h[i] = this.heightAt(c.x[i], c.z[i]);
      }
      const raw = Float32Array.from(c.h);
      smoothOpen(c.h, 24, 4);
      // meet the natural ground smoothly at both ends
      for (let i = 0; i < n; i++) { const e = Math.min(i, n - 1 - i) * STEP; c.h[i] = lerp(raw[i], c.h[i], smoothstep(0, 18, e)); }
      const lipI = Math.round((placed.approach + shape.lipAt) / STEP);
      const lipGround = c.h[Math.min(n - 1, lipI)];
      const lipY0 = lipGround + spec.H;
      for (let i = 0; i < n; i++) c.h[i] = shape.abs(i * STEP - placed.approach, c.h[i], lipY0);
      const lipX = placed.sx + placed.dx * (placed.approach + shape.lipAt), lipZ = placed.sz + placed.dz * (placed.approach + shape.lipAt);
      this.ramps.push({ spec, shape, corridor: c, yaw: placed.yaw, dx: placed.dx, dz: placed.dz, lipX, lipZ, lipY: lipGround + spec.H, startX: placed.sx, startZ: placed.sz, approach: placed.approach });
    }
  }

  _rasterize() {
    const best = new Float32Array(N * N).fill(1e9);
    const tgt = new Float32Array(N * N);
    const sh = new Float32Array(N * N);
    const dw = new Float32Array(N * N);
    const tr = this.track;
    const bank = (i, lat) => {
      const k = tr.k[i];
      const slope = Math.min(Math.abs(k) * 10, 0.5);
      const out = -lat * Math.sign(k); // distance towards the outside of the corner
      const l = Math.min(Math.max(out, 0), tr.half + 1.2);
      return l * slope + (out > tr.half - 0.8 ? Math.min(out - tr.half + 0.8, 1.6) * 0.45 * smoothstep(0.004, 0.02, Math.abs(k)) : 0);
    };
    const doCorr = (c, shoulder, dirtW, bankFn) => {
      const n = c.n;
      const reach = c.half + shoulder;
      for (let i = 0; i < n; i++) {
        const x = c.x[i], z = c.z[i], tx = c.tx[i], tz = c.tz[i], nx = tz, nz = -tx;
        for (let l = -reach; l <= reach; l += 0.5) {
          const gx = Math.round(x + nx * l + HALF), gz = Math.round(z + nz * l + HALF);
          if (gx < 0 || gz < 0 || gx >= N || gz >= N) continue;
          const cx = gx - HALF, cz = gz - HALF, ddx = cx - x, ddz = cz - z;
          const along = ddx * tx + ddz * tz;
          if (along > 0.6 || along < -0.6) continue;
          const lat = ddx * nx + ddz * nz;
          const m = Math.abs(lat) - c.half;
          const id = gz * N + gx;
          if (m >= best[id]) continue;
          best[id] = m;
          // height interpolated along the corridor
          let fi = i + along / STEP, i0 = Math.floor(fi), t = fi - i0, i1 = i0 + 1;
          if (c.closed) { i0 = ((i0 % n) + n) % n; i1 = ((i1 % n) + n) % n; } else { i0 = clamp(i0, 0, n - 1); i1 = clamp(i1, 0, n - 1); }
          tgt[id] = lerp(c.h[i0], c.h[i1], t) + (bankFn ? bankFn(i, clamp(lat, -c.half - 1.2, c.half + 1.2)) : 0);
          sh[id] = shoulder; dw[id] = dirtW;
        }
      }
    };
    doCorr(tr, 7, 0.6, bank);
    for (const r of this.ramps) doCorr(r.corridor, Math.max(4.5, r.spec.H * 1.05), Math.max(2.5, r.spec.H * 0.7), null);

    const { h, dirt } = this, nz = this.noise;
    for (let gz = 0; gz < N; gz++) for (let gx = 0; gx < N; gx++) {
      const id = gz * N + gx, x = gx - HALF, z = gz - HALF;
      let d = 0;
      const m = best[id];
      if (m < 1e8) {
        const b = 1 - smoothstep(0, sh[id], m);
        h[id] = lerp(h[id], tgt[id], b);
        d = 1 - smoothstep(dw[id] - 1.4, dw[id] + 0.6, m);
      }
      // worn patches and dusty trails in the grass
      const p = nz.fbm(x / 38 + 3, z / 38 - 8, 3);
      d = Math.max(d, smoothstep(0.42, 0.62, p) * 0.5);
      dirt[id] = Math.round(clamp(d, 0, 1) * 255);
    }
    this.best = null;
  }

  _placeTokens() {
    const r = this.rnd;
    // one above the sweet spot of each free-ride gap
    for (const rp of this.ramps) {
      const { v, th } = rp.shape;
      const vx = v * Math.cos(th), vy = v * Math.sin(th);
      const tApex = vy / GRAVITY;
      const dist = vx * tApex * 1.15;
      const x = rp.lipX + rp.dx * dist, z = rp.lipZ + rp.dz * dist;
      const y = rp.lipY + vy * vy / (2 * GRAVITY) * 0.85 + 1.2;
      this.tokens.push({ x, y, z, kind: 'air' });
    }
    // a few on hilltops and in quiet corners of the map
    let tries = 0;
    while (this.tokens.length < this.ramps.length + 5 && tries++ < 3000) {
      const x = (r() * 2 - 1) * (PLAY - 50), z = (r() * 2 - 1) * (PLAY - 50);
      if (this.trackDist(x, z) < 60) continue;
      const y = this.heightAt(x, z);
      if (Math.abs(this.heightAt(x + 3, z) - y) > 1.2 || Math.abs(this.heightAt(x, z + 3) - y) > 1.2) continue;
      if (this.tokens.some(t => Math.hypot(t.x - x, t.z - z) < 110)) continue;
      this.tokens.push({ x, y: y + 1.4, z, kind: 'ground' });
    }
    // and one over the biggest track jump
    const big = this.features.filter(f => f.shape.jump).sort((a, b) => b.shape.H - a.shape.H)[0];
    if (big) {
      const tr = this.track, s = big.s0 + big.shape.lipAt + big.shape.R * 0.45;
      const i = Math.floor(s / STEP) % tr.n;
      this.tokens.push({ x: tr.x[i], y: big.lipY + big.shape.v * big.shape.v * Math.sin(big.shape.th) ** 2 / (2 * GRAVITY) * 0.8 + 0.6, z: tr.z[i], kind: 'air' });
    }
  }

  // ---------------------------------------------------------------- queries
  /** height on the drawn triangle surface (cells split along the (1,0)-(0,1) diagonal) */
  heightAt(x, z) {
    let fx = x + HALF, fz = z + HALF;
    if (fx < 0) fx = 0; else if (fx > SIZE - 0.0001) fx = SIZE - 0.0001;
    if (fz < 0) fz = 0; else if (fz > SIZE - 0.0001) fz = SIZE - 0.0001;
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz, o = iz * N + ix, h = this.h;
    if (u + v <= 1) return h[o] + (h[o + 1] - h[o]) * u + (h[o + N] - h[o]) * v;
    return h[o + N + 1] + (h[o + N] - h[o + N + 1]) * (1 - u) + (h[o + 1] - h[o + N + 1]) * (1 - v);
  }
  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 0.6;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return out.set(-dx, 2 * e, -dz).normalize();
  }
  dirtAt(x, z) {
    const gx = clamp(Math.round(x + HALF), 0, SIZE), gz = clamp(Math.round(z + HALF), 0, SIZE);
    return this.dirt[gz * N + gx] / 255;
  }
  /** nearest track sample index (coarse then fine search) */
  nearestTrack(x, z) {
    const tr = this.track; let bi = 0, bd = 1e18;
    for (let i = 0; i < tr.n; i += 10) { const d = (tr.x[i] - x) ** 2 + (tr.z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    for (let i = bi - 10; i <= bi + 10; i++) { const j = (i + tr.n) % tr.n; const d = (tr.x[j] - x) ** 2 + (tr.z[j] - z) ** 2; if (d < bd) { bd = d; bi = j; } }
    return { i: bi, d: Math.sqrt(bd) };
  }
  /** a calm spot on the track to (re)start from: index i, facing along the track */
  trackPose(i) {
    const tr = this.track; i = ((i % tr.n) + tr.n) % tr.n;
    return { x: tr.x[i], z: tr.z[i], yaw: Math.atan2(tr.tx[i], tr.tz[i]) };
  }

  // ---------------------------------------------------------------- rendering
  buildMeshes(material, quality) {
    this.material = material;
    this.group = new THREE.Group();
    this.levels = quality.terrainSteps; // e.g. [1,2,4,8]
    this.chunks = [];
    for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
      const c = { cx, cz, meshes: [], cur: -1, x: (cx + 0.5) * CH - HALF, z: (cz + 0.5) * CH - HALF };
      for (let l = 2; l < 4; l++) c.meshes[l] = this._chunkMesh(cx, cz, this.levels[l], l);
      this.chunks.push(c);
    }
    this.group.add(this._outerMesh());
    return this.group;
  }

  _chunkMesh(cx, cz, step, lvl) {
    const n = CH / step, vn = n + 1;
    const ring = 4 * n;
    const pos = new Float32Array((vn * vn + ring) * 3), nor = new Float32Array((vn * vn + ring) * 3), dr = new Uint8Array(vn * vn + ring);
    const h = this.h, x0 = cx * CH, z0 = cz * CH;
    const gh = (gx, gz) => h[clamp(gz, 0, SIZE) * N + clamp(gx, 0, SIZE)];
    let p = 0;
    for (let j = 0; j < vn; j++) for (let i = 0; i < vn; i++, p++) {
      const gx = x0 + i * step, gz = z0 + j * step;
      pos[p * 3] = gx - HALF; pos[p * 3 + 1] = gh(gx, gz); pos[p * 3 + 2] = gz - HALF;
      const e = Math.max(1, step);
      const nx = gh(gx - e, gz) - gh(gx + e, gz), nz = gh(gx, gz - e) - gh(gx, gz + e), ny = 2 * e;
      const l = Math.hypot(nx, ny, nz);
      nor[p * 3] = nx / l; nor[p * 3 + 1] = ny / l; nor[p * 3 + 2] = nz / l;
      dr[p] = this.dirt[clamp(gz, 0, SIZE) * N + clamp(gx, 0, SIZE)];
    }
    const idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * vn + i, b = a + 1, c = a + vn, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // skirt hides cracks between detail levels
    const per = [];
    for (let i = 0; i < n; i++) per.push(i);
    for (let j = 0; j < n; j++) per.push(j * vn + n);
    for (let i = n; i > 0; i--) per.push(n * vn + i);
    for (let j = n; j > 0; j--) per.push(j * vn);
    const base = vn * vn;
    for (let k = 0; k < per.length; k++) {
      const s = per[k], q = base + k;
      pos[q * 3] = pos[s * 3]; pos[q * 3 + 1] = pos[s * 3 + 1] - 2 - step; pos[q * 3 + 2] = pos[s * 3 + 2];
      nor[q * 3] = nor[s * 3]; nor[q * 3 + 1] = nor[s * 3 + 1]; nor[q * 3 + 2] = nor[s * 3 + 2];
      dr[q] = dr[s];
    }
    for (let k = 0; k < per.length; k++) {
      const a = per[k], b = per[(k + 1) % per.length], a2 = base + k, b2 = base + (k + 1) % per.length;
      idx.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('dirt', new THREE.BufferAttribute(dr, 1, true));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.material);
    m.receiveShadow = true;
    m.castShadow = lvl <= 1;
    m.matrixAutoUpdate = false;
    m.visible = false;
    this.group.add(m);
    return m;
  }

  _outerMesh() {
    const ext = 3072, st = 32, n = ext * 2 / st, vn = n + 1;
    const pos = new Float32Array(vn * vn * 3), dr = new Uint8Array(vn * vn);
    for (let j = 0; j < vn; j++) for (let i = 0; i < vn; i++) {
      const x = -ext + i * st, z = -ext + j * st, p = j * vn + i;
      const inside = Math.abs(x) < HALF && Math.abs(z) < HALF;
      const onEdge = Math.abs(x) <= HALF && Math.abs(z) <= HALF;
      pos[p * 3] = x; pos[p * 3 + 2] = z;
      pos[p * 3 + 1] = inside ? this.heightAt(x, z) - 30 : onEdge ? this.heightAt(x, z) - 0.5 : this.baseH(x, z);
    }
    const idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * vn + i, b = a + 1, c = a + vn, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('dirt', new THREE.BufferAttribute(dr, 1, true));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.material);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }

  /** pick a detail level per chunk; build close-up meshes lazily (a couple per frame) */
  update(px, pz) {
    const dists = this.levels.length === 4 ? [105, 230, 480] : [105, 230, 480];
    let budget = 2;
    for (const c of this.chunks) {
      const dx = Math.max(Math.abs(px - c.x) - CH / 2, 0), dz = Math.max(Math.abs(pz - c.z) - CH / 2, 0);
      const d = Math.hypot(dx, dz);
      let want = d < dists[0] ? 0 : d < dists[1] ? 1 : d < dists[2] ? 2 : 3;
      if (!c.meshes[want]) {
        if (budget > 0) { c.meshes[want] = this._chunkMesh(c.cx, c.cz, this.levels[want], want); budget--; }
        else { while (want < 3 && !c.meshes[want]) want++; }
      }
      if (want !== c.cur) {
        if (c.cur >= 0 && c.meshes[c.cur]) c.meshes[c.cur].visible = false;
        c.meshes[want].visible = true; c.cur = want;
      }
      // free close-up meshes far away
      if (d > 320 && c.meshes[0]) { this.group.remove(c.meshes[0]); c.meshes[0].geometry.dispose(); c.meshes[0] = null; }
      if (d > 600 && c.meshes[1]) { this.group.remove(c.meshes[1]); c.meshes[1].geometry.dispose(); c.meshes[1] = null; }
    }
  }
  /** build every close mesh around a point right away (used before the ride starts) */
  warm(px, pz) { for (let k = 0; k < 40; k++) this.update(px, pz); }

  dispose() {
    if (!this.group) return;
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }

  /** small top-down picture of the map (1 px = 2 m) */
  minimap(colors) {
    const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S), d = img.data;
    const g = new THREE.Color(colors.grassA), gd = new THREE.Color(colors.dirtB), t = new THREE.Color();
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = i * 2 - HALF, z = j * 2 - HALF;
      const hc = this.heightAt(x, z), hx = this.heightAt(x + 2, z), hz = this.heightAt(x, z + 2);
      const shade = clamp(0.8 + (hc - hx) * 0.25 + (hc - hz) * 0.15, 0.45, 1.25);
      t.copy(g).lerp(gd, smoothstep(0.45, 0.8, this.dirtAt(x, z)));
      const o = (j * S + i) * 4;
      d[o] = clamp(t.r * 255 * shade * 1.3, 0, 255); d[o + 1] = clamp(t.g * 255 * shade * 1.3, 0, 255); d[o + 2] = clamp(t.b * 255 * shade * 1.3, 0, 255); d[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // the track line
    const tr = this.track;
    ctx.strokeStyle = 'rgba(255,240,210,0.9)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= tr.n; i += 6) { const k = i % tr.n; const X = (tr.x[k] + HALF) / 2, Y = (tr.z[k] + HALF) / 2; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
    ctx.closePath(); ctx.stroke();
    ctx.fillStyle = '#ffcc00';
    for (const r of this.ramps) { ctx.beginPath(); ctx.arc((r.lipX + HALF) / 2, (r.lipZ + HALF) / 2, 4, 0, 7); ctx.fill(); }
    return cv;
  }
}

// ------------------------------------------------------------------ helpers
function smoothLoop(a, w, passes) {
  const n = a.length, tmp = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    let s = 0;
    for (let k = -w; k <= w; k++) s += a[((k % n) + n) % n];
    for (let i = 0; i < n; i++) {
      tmp[i] = s / (2 * w + 1);
      s += a[(i + w + 1) % n] - a[((i - w) % n + n) % n];
    }
    a.set(tmp);
  }
}
function smoothOpen(a, w, passes) {
  const n = a.length, tmp = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { s += a[k]; c++; }
      tmp[i] = s / c;
    }
    a.set(tmp);
  }
}
function pointSegDist(x, z, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
}
function segDist(ax, az, bx, bz, cx, cz, dx, dz) {
  const pd = (px, pz, x1, z1, x2, z2) => {
    const vx = x2 - x1, vz = z2 - z1, l = vx * vx + vz * vz;
    const t = l ? clamp(((px - x1) * vx + (pz - z1) * vz) / l, 0, 1) : 0;
    return Math.hypot(px - x1 - vx * t, pz - z1 - vz * t);
  };
  return Math.min(pd(ax, az, cx, cz, dx, dz), pd(bx, bz, cx, cz, dx, dz), pd(cx, cz, ax, az, bx, bz), pd(dx, dz, ax, az, bx, bz));
}

// ------------------------------------------------------------------ material
/** tileable detail texture: R dirt colour, G grass colour, B dirt bumps, A grass bumps */
export function makeDetailTexture(seed = 1) {
  const S = 512, data = new Uint8Array(S * S * 4), rnd = mulberry32(seed);
  const vn = (P, salt) => {
    const g = new Float32Array(P * P); for (let i = 0; i < g.length; i++) g[i] = rnd();
    return (x, y) => {
      const fx = x / S * P, fy = y / S * P; const i = Math.floor(fx), j = Math.floor(fy);
      let u = fx - i, v = fy - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const a = g[(j % P) * P + (i % P)], b = g[(j % P) * P + ((i + 1) % P)], c = g[((j + 1) % P) * P + (i % P)], d = g[((j + 1) % P) * P + ((i + 1) % P)];
      return lerp(lerp(a, b, u), lerp(c, d, u), v);
    };
  };
  const oct = [vn(8), vn(16), vn(32), vn(64), vn(128), vn(256)];
  const fb = (x, y, w) => { let s = 0, n = 0; for (let o = 0; o < oct.length; o++) { s += oct[o](x, y) * w[o]; n += w[o]; } return s / n; };
  const R = new Float32Array(S * S), G = new Float32Array(S * S), B = new Float32Array(S * S), A = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    R[i] = fb(x, y, [1, 1, 0.8, 0.7, 0.6, 0.5]);
    B[i] = fb(x, y, [0.3, 0.6, 1, 1, 0.8, 0.5]);
    G[i] = fb(x, y, [1, 0.8, 0.6, 0.6, 0.7, 0.9]);
    A[i] = G[i] * 0.5;
  }
  // pebbles and clods in the dirt
  for (let k = 0; k < 2600; k++) {
    const cx = rnd() * S, cy = rnd() * S, r = 0.8 + rnd() * rnd() * 4.5, tone = rnd() < 0.5 ? -0.22 : 0.18;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const d = Math.hypot(x - cx, y - cy) / r; if (d > 1) continue;
      const i = ((y + S) % S) * S + ((x + S) % S), w = Math.sqrt(1 - d * d);
      R[i] += tone * w; B[i] += 0.35 * w;
    }
  }
  // grass blades: short strokes
  for (let k = 0; k < 14000; k++) {
    let x = rnd() * S, y = rnd() * S; const a = rnd() * Math.PI * 2, len = 3 + rnd() * 7, tone = (rnd() - 0.4) * 0.5;
    for (let s = 0; s < len; s++) {
      const i = ((Math.floor(y) % S + S) % S) * S + ((Math.floor(x) % S + S) % S);
      G[i] += tone * (1 - s / len * 0.5); A[i] += 0.35 * (1 - s / len);
      x += Math.cos(a); y += Math.sin(a);
    }
  }
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = clamp(R[i] * 255, 0, 255);
    data[i * 4 + 1] = clamp(G[i] * 255, 0, 255);
    data[i * 4 + 2] = clamp(B[i] * 255, 0, 255);
    data[i * 4 + 3] = clamp(A[i] * 255, 0, 255);
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function makeTerrainMaterial(colors, detail, anisotropy = 8, photo = null) {
  detail.anisotropy = anisotropy;
  if (photo) for (const t of Object.values(photo)) t.anisotropy = anisotropy;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const U = {
    uDetail: { value: detail },
    uGrassA: { value: new THREE.Color(colors.grassA) }, uGrassB: { value: new THREE.Color(colors.grassB) },
    uDirtA: { value: new THREE.Color(colors.dirtA) }, uDirtB: { value: new THREE.Color(colors.dirtB) },
    uRock: { value: new THREE.Color(colors.rock) }, uRockAmt: { value: colors.rockAmt },
    uSnowH: { value: colors.snowH }, uDry: { value: colors.dry },
    uWet: { value: 0 }, uPDirt: { value: photo && photo.dirt }, uPGrass: { value: photo && photo.grass }, uPRock: { value: photo && photo.rock },
  };
  mat.userData.uniforms = U;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    if (photo) sh.fragmentShader = '#define PHOTO\n' + sh.fragmentShader;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float dirt;\nvarying float vDirt;\nvarying vec3 vWPos;\nvarying vec3 vWNor;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvDirt = dirt;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNor = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uDetail; uniform sampler2D uPDirt, uPGrass, uPRock; uniform float uWet; uniform vec3 uGrassA, uGrassB, uDirtA, uDirtB, uRock; uniform float uRockAmt, uSnowH, uDry;
varying float vDirt; varying vec3 vWPos; varying vec3 vWNor;
float tBump; float tRough;
vec3 tPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz)); vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`)
      .replace('#include <map_fragment>', `
vec4 d1 = texture2D(uDetail, vWPos.xz * 0.27);
vec4 d0 = texture2D(uDetail, vWPos.xz * 0.9 + 0.31);
vec4 d2 = texture2D(uDetail, vWPos.xz * 0.033 + 0.37);
vec4 d3 = texture2D(uDetail, vWPos.xz * 0.0051 + 0.11);
float slope = 1.0 - clamp(vWNor.y, 0.0, 1.0);
float macro = clamp(d3.r * 1.3 - 0.15 + (d2.g - 0.5) * 0.6, 0.0, 1.0);
float dAmt = vDirt + smoothstep(0.3, 0.55, slope + (d2.b - 0.5) * 0.25) * 0.8;
dAmt = smoothstep(0.32, 0.68, dAmt + (d1.g - 0.5) * 0.35 + (d0.b - 0.5) * 0.15);
vec3 grass = mix(uGrassA, uGrassB, clamp(macro * 0.8 + uDry * 0.35 * d2.r, 0.0, 1.0));
#ifdef PHOTO
// photographed ground, sampled at two scales (one rotated) so the repeat doesn't show, then
// normalised by its average colour so each map keeps its own palette
vec2 pa = vWPos.xz * 0.2;
vec2 pb = mat2(0.8, -0.6, 0.6, 0.8) * vWPos.xz * 0.057 + vec2(0.37, 0.11);
float pm = 0.3 + 0.4 * d2.g;
vec3 pg = mix(texture2D(uPGrass, pa * 1.25).rgb, texture2D(uPGrass, pb * 1.5).rgb, pm) / vec3(0.1367, 0.2366, 0.0259);
vec3 pd = mix(texture2D(uPDirt, pa).rgb, texture2D(uPDirt, pb).rgb, pm) / vec3(0.2321, 0.1149, 0.0583);
vec3 pr = mix(texture2D(uPRock, pa * 0.55).rgb, texture2D(uPRock, pb * 0.8).rgb, 0.4) / vec3(0.2186, 0.1872, 0.1519);
float lg = dot(pg, vec3(0.2126, 0.7152, 0.0722) * vec3(0.1367, 0.2366, 0.0259)) / 0.1904;
float ld = dot(pd, vec3(0.2126, 0.7152, 0.0722) * vec3(0.2321, 0.1149, 0.0583)) / 0.1358;
float lr = dot(pr, vec3(0.2126, 0.7152, 0.0722) * vec3(0.2186, 0.1872, 0.1519)) / 0.1913;
grass *= mix(vec3(lg), pg, 0.35) * (0.9 + 0.2 * d0.g);
#else
grass *= 0.62 + 0.75 * d1.g * (0.7 + 0.6 * d0.g);
#endif
vec3 dirtc = mix(uDirtA, uDirtB, clamp(d2.r * 1.2 - 0.1 + (d3.g - 0.5) * 0.5, 0.0, 1.0));
#ifdef PHOTO
dirtc *= mix(vec3(ld), pd, 0.3) * (0.92 + 0.16 * d1.r);
#else
dirtc *= 0.72 + 0.55 * d1.r * (0.75 + 0.5 * d0.r);
#endif
// tyre-packed darker groove in the middle of the dirt
dirtc *= 1.0 - 0.12 * smoothstep(0.9, 1.0, vDirt);
vec3 col = mix(grass, dirtc, dAmt);
float rockA = smoothstep(0.52, 0.75, slope + (d2.b - 0.5) * 0.3) * uRockAmt;
#ifdef PHOTO
col = mix(col, uRock * mix(vec3(lr), pr, 0.4) * (0.85 + 0.3 * d2.r), rockA);
#else
col = mix(col, uRock * (0.65 + 0.6 * d1.b) * (0.8 + 0.4 * d2.r), rockA);
#endif
float snow = smoothstep(uSnowH, uSnowH + 18.0, vWPos.y + (d2.r - 0.5) * 30.0) * (1.0 - smoothstep(0.35, 0.6, slope));
col = mix(col, vec3(0.93, 0.95, 0.99) * (0.92 + 0.08 * d1.r), snow);
diffuseColor.rgb *= col;
#ifdef PHOTO
tBump = mix(lg * 0.45, ld * 0.55, dAmt);
tBump = mix(tBump, lr * 0.5, rockA);
#else
tBump = mix(d1.a * 0.7 + d0.a * 0.3, d1.b * 0.65 + d0.b * 0.35, dAmt);
tBump = mix(tBump, d1.b, rockA);
#endif
tRough = mix(mix(0.93, 0.97, dAmt), 0.8, rockA * 0.5 + snow * 0.4);
// rain: everything darkens and turns glossy, and standing water collects in flat dirt
float wetD = uWet * mix(0.55, 1.0, dAmt) * (1.0 - snow);
float puddle = uWet * dAmt * smoothstep(0.58, 0.72, d2.b + (d1.r - 0.5) * 0.35) * (1.0 - smoothstep(0.04, 0.12, slope));
diffuseColor.rgb *= 1.0 - wetD * 0.4 - puddle * 0.3;
tRough = mix(tRough, 0.4, wetD * 0.75);
tRough = mix(tRough, 0.04, puddle);
tBump *= 1.0 - puddle;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
float bfade = 1.0 - smoothstep(25.0, 90.0, length(vViewPosition));
vec2 dH = vec2(dFdx(tBump), dFdy(tBump)) * 1.6 * bfade;
normal = tPerturb(-vViewPosition, normal, dH, faceDirection);`);
  };
  return mat;
}
