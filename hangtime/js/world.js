// Sky, sun, fog, trees, grass, track-side props and the cash tokens for one map.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoise, mulberry32, clamp, smoothstep, lerp } from './noise.js';
import { HALF, PLAY } from './terrain.js';
import { SPONSORS, recSpeed } from './maps.js';

const ni = g => (g.index ? g.toNonIndexed() : g);

const CELL = 256;

export class World {
  constructor(scene, renderer, terrain, map, quality) {
    this.scene = scene; this.renderer = renderer; this.terrain = terrain; this.map = map; this.q = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.time = { value: 0 };
    this.colliders = new Map(); // "cx,cz" -> [{x,z,r}]
    this.rnd = mulberry32(map.seed * 13 + 5);
    this.noise = makeNoise(map.seed + 99);
    this._sky();
    this._lights();
    this._trees();
    this._rocks();
    this._grass();
    this._trackProps();
    this._rampProps();
    this._tokens();
  }

  // ------------------------------------------------------------- sky & light
  _sky() {
    const s = this.map.sky;
    const sky = new Sky();
    sky.scale.setScalar(7400); // corners stay inside the camera's far plane; recentred on the rider each frame
    const u = sky.material.uniforms;
    u.turbidity.value = s.turbidity; u.rayleigh.value = s.rayleigh; u.mieCoefficient.value = s.mie; u.mieDirectionalG.value = s.mieG;
    const phi = THREE.MathUtils.degToRad(90 - s.elevation), theta = THREE.MathUtils.degToRad(s.azimuth);
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sunDir);
    this.group.add(sky);
    this.sky = sky;
    // environment lighting from the same sky (reflections on the bike paint)
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const sky2 = new Sky(); sky2.scale.setScalar(1000);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = u[k].value;
    sky2.material.uniforms.sunPosition.value.copy(this.sunDir);
    envScene.add(sky2);
    const ground = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(this.map.colors.grassA).multiplyScalar(0.6), side: THREE.BackSide }));
    envScene.add(ground);
    this.envRT = pm.fromScene(envScene, 0.02);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();
    this.scene.fog = new THREE.Fog(s.fog, this.q.fogNear, this.q.fogFar);
    this.scene.background = new THREE.Color(s.fog);
  }

  _lights() {
    const s = this.map.sky;
    const sun = new THREE.DirectionalLight(s.sun, s.sunI);
    sun.castShadow = this.q.shadow > 0;
    if (sun.castShadow) {
      sun.shadow.mapSize.set(this.q.shadow, this.q.shadow);
      const r = this.q.shadowRange;
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 700 });
      sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035;
    }
    this.group.add(sun, sun.target);
    this.sun = sun;
    const hemi = new THREE.HemisphereLight(s.hemiSky, s.hemiGround, s.hemiI);
    this.group.add(hemi);
    this.hemi = hemi;
  }

  /** keep the shadow box centred on the rider (snapped to texels so shadows don't crawl) */
  update(dt, focus) {
    this.time.value += dt;
    this.sky.position.set(focus.x, focus.y, focus.z);
    const r = this.q.shadowRange;
    const texel = (2 * r) / Math.max(this.q.shadow, 1);
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx, focus.y, fz).addScaledVector(this.sunDir, 350);
    this.sun.target.updateMatrixWorld();
    this._updateGrass(focus);
    for (const t of this.tokenObjs) if (t.mesh.visible) { t.mesh.rotation.y += dt * 2.2; t.mesh.position.y = t.y + Math.sin(this.time.value * 2 + t.x) * 0.25; }
  }

  // ------------------------------------------------------------- vegetation
  _addCollider(x, z, r) {
    const k = Math.floor(x / 16) + ',' + Math.floor(z / 16);
    if (!this.colliders.has(k)) this.colliders.set(k, []);
    this.colliders.get(k).push({ x, z, r });
  }
  /** nearest obstacle overlapping a circle, or null */
  hit(x, z, r) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = this.colliders.get((cx + i) + ',' + (cz + j));
      if (!list) continue;
      for (const o of list) { const dx = x - o.x, dz = z - o.z, rr = r + o.r; if (dx * dx + dz * dz < rr * rr) return o; }
    }
    return null;
  }

  _okSpot(x, z, clear = 0) {
    const t = this.terrain;
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 8) return false;
    if (t.dirtAt(x, z) > 0.2) return false;
    if (t.trackDist(x, z) < t.track.half + 10 + clear) return false;
    for (const r of t.ramps) {
      const c = r.corridor, ex = c.x[c.n - 1], ez = c.z[c.n - 1];
      const vx = ex - c.x[0], vz = ez - c.z[0], l = vx * vx + vz * vz;
      const tt = clamp(((x - c.x[0]) * vx + (z - c.z[0]) * vz) / l, 0, 1);
      if (Math.hypot(x - c.x[0] - vx * tt, z - c.z[0] - vz * tt) < c.half + r.spec.H * 1.2 + 8 + clear) return false;
    }
    return true;
  }

  _trees() {
    const T = this.map.trees, t = this.terrain, r = this.rnd, nz = this.noise;
    const kinds = buildTreeKinds(T, this.map, r);
    const count = Math.round(T.count * this.q.trees);
    const buckets = new Map();
    let placed = 0, tries = 0;
    const snow = this.map.colors.snowH;
    while (placed < count && tries++ < count * 25) {
      const x = (r() * 2 - 1) * (HALF - 6), z = (r() * 2 - 1) * (HALF - 6);
      const forest = nz.fbm(x / 140, z / 140, 3);
      const cheb = Math.max(Math.abs(x), Math.abs(z));
      const edge = smoothstep(PLAY - 90, PLAY, cheb);
      if (forest < 0.05 - edge * 0.6 + (T.type === 'desert' ? 0.15 : 0) && r() > 0.12) continue;
      if (!this._okSpot(x, z)) continue;
      const y = t.heightAt(x, z);
      const n = t.normalAt(x, z);
      if (n.y < 0.78) continue;
      let kind = kinds[Math.floor(r() * kinds.length)];
      if (y > snow - 10 && kind.broad) continue;
      const s = kind.scale[0] + r() * (kind.scale[1] - kind.scale[0]);
      const key = Math.floor((x + HALF) / CELL) + ',' + Math.floor((z + HALF) / CELL) + ',' + kinds.indexOf(kind);
      if (!buckets.has(key)) buckets.set(key, { kind, items: [] });
      buckets.get(key).items.push({ x, y: y - 0.15, z, s, rot: r() * Math.PI * 2, tint: r() });
      if (kind.r) this._addCollider(x, z, kind.r * s);
      placed++;
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    for (const { kind, items } of buckets.values()) {
      for (const part of kind.parts) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, items.length);
        items.forEach((it, i) => {
          q.setFromAxisAngle(up, it.rot); sc.setScalar(it.s); p.set(it.x, it.y, it.z);
          m4.compose(p, q, sc); im.setMatrixAt(i, m4);
          if (part.tint) { col.set(part.tint[0]).lerp(new THREE.Color(part.tint[1]), it.tint); im.setColorAt(i, col); }
        });
        im.castShadow = this.q.shadow > 0; im.receiveShadow = true;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
    for (const k of kinds) for (const part of k.parts) if (part.wind) addWind(part.mat, this.time, part.wind);
  }

  _rocks() {
    const t = this.terrain, r = this.rnd;
    const geo = new THREE.DodecahedronGeometry(1, 1);
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(pa, i); v.multiplyScalar(0.75 + this.noise.n2(v.x * 2 + 3, v.z * 2 + v.y) * 0.25); v.y *= 0.65; pa.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: this.map.colors.rock, roughness: 0.92 });
    const n = Math.round((this.map.colors.rockAmt > 0.7 ? 700 : 260) * this.q.trees);
    const im = new THREE.InstancedMesh(geo, mat, n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let k = 0, tries = 0;
    while (k < n && tries++ < n * 20) {
      const x = (r() * 2 - 1) * (HALF - 10), z = (r() * 2 - 1) * (HALF - 10);
      if (!this._okSpot(x, z, 2)) continue;
      const s = 0.4 + Math.pow(r(), 3) * 3.5;
      e.set(r() * 0.4, r() * 6.3, r() * 0.4); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, t.heightAt(x, z) - s * 0.25, z), q, new THREE.Vector3(s * (0.8 + r() * 0.6), s, s * (0.8 + r() * 0.6)));
      im.setMatrixAt(k++, m4);
      if (s > 1.2) this._addCollider(x, z, s * 0.8);
    }
    im.count = k;
    im.castShadow = true; im.receiveShadow = true;
    im.computeBoundingSphere();
    this.group.add(im);
  }

  _grass() {
    this.grassMesh = null;
    if (!this.q.grass) return;
    const blades = [];
    const r = mulberry32(77);
    for (let b = 0; b < 16; b++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.42, h = 0.16 + r() * r() * 0.34, w = 0.022 + r() * 0.018, lean = (r() - 0.5) * 0.3;
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d, ox = Math.cos(a + 1.57) * w, oz = Math.sin(a + 1.57) * w;
      blades.push(cx - ox, 0, cz - oz, cx + ox, 0, cz + oz, cx + lean, h, cz + lean * 0.5);
    }
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(blades), cols = new Float32Array(pos.length), nor = new Float32Array(pos.length);
    for (let i = 0; i < pos.length / 3; i++) { const top = pos[i * 3 + 1] > 0.01; const c = top ? 1.25 : 0.62; cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = c; nor[i * 3 + 1] = 1; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
    addWind(mat, this.time, 0.12, true);
    const R = this.q.grassRadius, cell = this.q.grassCell;
    const max = Math.ceil(Math.PI * R * R / (cell * cell)) + 50;
    const im = new THREE.InstancedMesh(g, mat, max);
    im.count = 0; im.receiveShadow = true; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.setColorAt(0, new THREE.Color());
    this.group.add(im);
    this.grassMesh = im;
    this.grassAt = null;
    this.ga = new THREE.Color(this.map.colors.grassA).multiplyScalar(0.95);
    this.gb = new THREE.Color(this.map.colors.grassB);
  }

  _updateGrass(focus) {
    const im = this.grassMesh;
    if (!im) return;
    const cell = this.q.grassCell, R = this.q.grassRadius;
    if (this.grassAt && Math.hypot(focus.x - this.grassAt.x, focus.z - this.grassAt.z) < 5) return;
    this.grassAt = { x: focus.x, z: focus.z };
    const t = this.terrain, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    const i0 = Math.floor((focus.x - R) / cell), i1 = Math.ceil((focus.x + R) / cell);
    const j0 = Math.floor((focus.z - R) / cell), j1 = Math.ceil((focus.z + R) / cell);
    let k = 0;
    const snow = this.map.colors.snowH;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const hsh = hash2(i, j);
      const x = (i + hsh[0]) * cell, z = (j + hsh[1]) * cell;
      const dx = x - focus.x, dz = z - focus.z;
      if (dx * dx + dz * dz > R * R) continue;
      const d = t.dirtAt(x, z);
      if (d > 0.18 + hsh[2] * 0.15) continue;
      const y = t.heightAt(x, z);
      if (y > snow - 4) continue;
      q.setFromAxisAngle(up, hsh[3] * 6.28);
      const s = (0.8 + hsh[2] * 0.8) * (1 - smoothstep(R * 0.6, R, Math.sqrt(dx * dx + dz * dz)) * 0.85);
      sc.set(s, s * (0.8 + hsh[0] * 0.6), s); p.set(x, y - 0.03, z);
      m4.compose(p, q, sc); im.setMatrixAt(k, m4);
      col.copy(this.ga).lerp(this.gb, hsh[1] * 0.8 + this.map.colors.dry * 0.3);
      im.setColorAt(k, col);
      if (++k >= im.instanceMatrix.count) break;
    }
    im.count = k;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------- track props
  _trackProps() {
    const t = this.terrain, tr = t.track, r = this.rnd;
    // yellow stakes along both edges, like a real outdoor track
    const stakeGeo = new THREE.CylinderGeometry(0.035, 0.04, 1.0, 6).translate(0, 0.5, 0);
    const stakeMat = new THREE.MeshStandardMaterial({ color: '#ffd21a', roughness: 0.5 });
    const stakes = [];
    for (let i = 0; i < tr.n; i += 14) {
      for (const side of [-1, 1]) {
        const off = tr.half + 1.6 + Math.abs(tr.k[i]) * 30 * (side === -Math.sign(tr.k[i]) ? 1 : 0);
        const x = tr.x[i] + tr.tz[i] * off * side, z = tr.z[i] - tr.tx[i] * off * side;
        stakes.push([x, t.heightAt(x, z) - 0.15, z]);
      }
    }
    const sm = new THREE.InstancedMesh(stakeGeo, stakeMat, stakes.length);
    const m4 = new THREE.Matrix4();
    stakes.forEach((s, i) => { m4.makeTranslation(s[0], s[1], s[2]); sm.setMatrixAt(i, m4); });
    sm.castShadow = true; sm.computeBoundingSphere();
    this.group.add(sm);

    // sponsor banners on the straights next to the jumps
    const banners = SPONSORS.map(() => []);
    const posts = [];
    let bi = 0;
    for (const f of t.features) {
      if (!f.shape.H) continue;
      const side = (bi % 2) ? 1 : -1;
      const i0 = Math.floor(f.s0 / 0.5);
      for (let k = 0; k < 6; k++) {
        const i = (i0 + k * 7) % tr.n;
        const off = (tr.half + 7.6) * side;
        const x = tr.x[i] + tr.tz[i] * off, z = tr.z[i] - tr.tx[i] * off;
        const y = t.heightAt(x, z);
        const yaw = Math.atan2(tr.tx[i], tr.tz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        banners[(bi + Math.floor(k / 3)) % SPONSORS.length].push({ x, y, z, yaw });
        posts.push({ x: x + tr.tx[i] * 1.6, y, z: z + tr.tz[i] * 1.6 });
      }
      bi++;
    }
    const bgeo = new THREE.PlaneGeometry(3.3, 0.95).translate(0, 0.75, 0);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    banners.forEach((list, s) => {
      if (!list.length) return;
      const mat = new THREE.MeshStandardMaterial({ map: bannerTexture(SPONSORS[s], s), roughness: 0.8, side: THREE.DoubleSide });
      const im = new THREE.InstancedMesh(bgeo, mat, list.length);
      list.forEach((b, i) => { q.setFromAxisAngle(up, b.yaw); m4.compose(new THREE.Vector3(b.x, b.y, b.z), q, one); im.setMatrixAt(i, m4); });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      this.group.add(im);
    });
    const pgeo = new THREE.CylinderGeometry(0.04, 0.04, 1.3, 5).translate(0, 0.62, 0);
    const pm = new THREE.InstancedMesh(pgeo, new THREE.MeshStandardMaterial({ color: '#d9d9d9', metalness: 0.6, roughness: 0.4 }), posts.length);
    posts.forEach((p, i) => { m4.makeTranslation(p.x, p.y, p.z); pm.setMatrixAt(i, m4); });
    pm.computeBoundingSphere();
    this.group.add(pm);

    // tuff blocks on the outside of the tight corners
    const blocks = [];
    for (let i = 0; i < tr.n; i += 9) {
      if (Math.abs(tr.k[i]) < 0.022) continue;
      const side = -Math.sign(tr.k[i]);
      const off = (tr.half + 3.2 + Math.abs(tr.k[i]) * 40) * side;
      const x = tr.x[i] + tr.tz[i] * off, z = tr.z[i] - tr.tx[i] * off;
      blocks.push({ x, y: t.heightAt(x, z), z, yaw: Math.atan2(tr.tx[i], tr.tz[i]) });
    }
    const tgeo = new THREE.BoxGeometry(1.8, 0.9, 0.9).translate(0, 0.4, 0);
    const tm = new THREE.InstancedMesh(tgeo, new THREE.MeshStandardMaterial({ color: '#2a6fd6', roughness: 0.7 }), blocks.length || 1);
    tm.count = blocks.length;
    const cc = new THREE.Color();
    blocks.forEach((b, i) => { q.setFromAxisAngle(up, b.yaw); m4.compose(new THREE.Vector3(b.x, b.y, b.z), q, one); tm.setMatrixAt(i, m4); tm.setColorAt(i, cc.set(i % 2 ? '#f2f2f2' : '#2a6fd6')); this._addCollider(b.x, b.z, 0.7); });
    tm.castShadow = true; tm.receiveShadow = true; tm.computeBoundingSphere();
    this.group.add(tm);

    this._startGate();
    this._pits();
  }

  _startGate() {
    const t = this.terrain, tr = t.track;
    const i = 4;
    const x = tr.x[i], z = tr.z[i], yaw = Math.atan2(tr.tx[i], tr.tz[i]);
    const y = tr.h[i];
    const g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = yaw;
    const metal = new THREE.MeshStandardMaterial({ color: '#cfd3d9', metalness: 0.8, roughness: 0.35 });
    const w = tr.half + 2.2;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 6.2, 10), metal);
      post.position.set(s * w, 3.1, 0); post.castShadow = true; g.add(post);
      this._addCollider(x + Math.cos(yaw) * s * w, z - Math.sin(yaw) * s * w, 0.3);
    }
    const sign = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.6, 1.5, 0.25), [metal, metal, metal, metal, new THREE.MeshStandardMaterial({ map: bannerTexture('START · FINISH', 0, true), roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: bannerTexture('HANGTIME MX', 2, true), roughness: 0.6 })]);
    sign.position.set(0, 5.6, 0); sign.rotation.y = Math.PI; sign.castShadow = true;
    g.add(sign);
    // chequered line on the ground
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32;
    const c = cv.getContext('2d');
    for (let k = 0; k < 16; k++) for (let j = 0; j < 2; j++) { c.fillStyle = (k + j) % 2 ? '#111' : '#f4f4f4'; c.fillRect(k * 16, j * 16, 16, 16); }
    const lineTex = new THREE.CanvasTexture(cv); lineTex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(tr.half * 2, 0.5), new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    line.rotation.x = -Math.PI / 2; line.position.y = 0.04; line.receiveShadow = true;
    g.add(line);
    this.group.add(g);
  }

  _pits() {
    const t = this.terrain, tr = t.track, r = this.rnd;
    const i = 30;
    const tentMat = ['#ff6a00', '#1f5bff', '#e3262f', '#f4f4f4', '#18b04a'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, side: THREE.DoubleSide }));
    const legMat = new THREE.MeshStandardMaterial({ color: '#bfc4ca', metalness: 0.7, roughness: 0.4 });
    for (let k = 0; k < 7; k++) {
      const side = -1;
      const off = (tr.half + 22 + (k % 2) * 9) * side;
      const j = (i + k * 22) % tr.n;
      const x = tr.x[j] + tr.tz[j] * off, z = tr.z[j] - tr.tx[j] * off;
      if (!this._okSpot(x, z, -6)) continue;
      const y = t.heightAt(x, z);
      const tent = new THREE.Group();
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 0.9, 4, 1, true), tentMat[k % tentMat.length]);
      roof.rotation.y = Math.PI / 4; roof.position.y = 2.6; roof.castShadow = true;
      tent.add(roof);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5), legMat); leg.position.set(a * 1.6, 1.1, b * 1.6); tent.add(leg); }
      tent.position.set(x, y, z); tent.rotation.y = Math.atan2(tr.tx[j], tr.tz[j]);
      this.group.add(tent);
      this._addCollider(x, z, 1.8);
    }
  }

  _rampProps() {
    // orange marker flags either side of every free-ride lip
    const flagGeo = new THREE.ConeGeometry(0.35, 0.9, 3).rotateZ(-Math.PI / 2).translate(0.45, 1.7, 0);
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5).translate(0, 1.1, 0);
    const fm = new THREE.MeshStandardMaterial({ color: '#ff5a00', roughness: 0.6, emissive: '#3a1000', side: THREE.DoubleSide });
    const pm = new THREE.MeshStandardMaterial({ color: '#eeeeee', roughness: 0.5 });
    for (const r of this.terrain.ramps) {
      for (const s of [-1, 1]) {
        const off = (r.corridor.half + 0.6) * s;
        const x = r.lipX + r.dz * off - r.dx * 0.8, z = r.lipZ - r.dx * off - r.dz * 0.8;
        const y = this.terrain.heightAt(x, z);
        const pole = new THREE.Mesh(poleGeo, pm); pole.position.set(x, y, z);
        const flag = new THREE.Mesh(flagGeo, fm); flag.position.set(x, y, z); flag.rotation.y = r.yaw + Math.PI;
        flag.castShadow = true;
        this.group.add(pole, flag);
      }
      // speed sign at the start of the run-in
      const kmh = recSpeed(r.spec);
      const tex = signTexture(r.spec.mega ? 'MEGA RAMP' : 'SEND IT', kmh + ' km/h', r.spec.H >= 7 ? '#e3262f' : r.spec.H >= 5 ? '#ff6a00' : '#18b04a');
      const sign = new THREE.Group();
      const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
      board.position.y = 2.2; board.castShadow = true;
      const back = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshStandardMaterial({ color: '#30333a', roughness: 0.8 }));
      back.position.y = 2.2; back.rotation.y = Math.PI;
      for (const s of [-1, 1]) { const p = new THREE.Mesh(poleGeo, pm); p.position.set(s * 0.95, 0, -0.02); p.scale.y = 0.75; sign.add(p); }
      sign.add(board, back);
      const along = r.approach - 22, off = r.corridor.half + 2.6;
      const sx = r.startX + r.dx * along + r.dz * off, sz = r.startZ + r.dz * along - r.dx * off;
      sign.position.set(sx, this.terrain.heightAt(sx, sz) - 0.1, sz);
      sign.rotation.y = r.yaw + Math.PI - 0.35;
      this.group.add(sign);
      this._addCollider(sx, sz, 0.4);
      r.kmh = kmh;
    }
  }

  _tokens() {
    const geo = new THREE.CylinderGeometry(0.75, 0.75, 0.14, 40).rotateX(Math.PI / 2);
    const tex = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const c = cv.getContext('2d');
      c.fillStyle = '#ffc61a'; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#b8860b'; c.lineWidth = 8; c.beginPath(); c.arc(64, 64, 52, 0, 7); c.stroke();
      c.fillStyle = '#9a6a00'; c.font = 'bold 84px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('$', 64, 68);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.85, roughness: 0.25, emissive: '#ffb300', emissiveIntensity: 0.55 });
    const rim = new THREE.MeshStandardMaterial({ color: '#ffcc33', metalness: 0.9, roughness: 0.2, emissive: '#ffaa00', emissiveIntensity: 0.6 });
    const glowTex = radialTexture('rgba(255,210,80,1)', 'rgba(255,170,0,0)');
    this.tokenObjs = this.terrain.tokens.map((tk, i) => {
      const mesh = new THREE.Group();
      mesh.add(new THREE.Mesh(geo, [rim, face, face]));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85, fog: false }));
      glow.scale.setScalar(4.5); mesh.add(glow);
      // a tall faint beam so tokens can be found from far away
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 60, 8, 1, true).translate(0, 30, 0), new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      mesh.add(beam);
      mesh.position.set(tk.x, tk.y, tk.z);
      this.group.add(mesh);
      return { mesh, x: tk.x, y: tk.y, z: tk.z, i };
    });
  }
  setTokensTaken(taken) { this.tokenObjs.forEach(t => { t.mesh.visible = !taken.includes(t.i); }); }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
    });
    if (this.envRT) this.envRT.dispose();
    this.scene.environment = null;
  }
}

// ------------------------------------------------------------------ helpers
function hash2(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  const out = [];
  for (let k = 0; k < 4; k++) { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; out.push(((h >>> 0) % 10000) / 10000); }
  return out;
}

export function radialTexture(inner, outer, size = 128) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const c = cv.getContext('2d'), g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  c.fillStyle = g; c.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function signTexture(top, big, color) {
  const cv = document.createElement('canvas'); cv.width = 384; cv.height = 240;
  const c = cv.getContext('2d');
  c.fillStyle = '#f4f5f7'; c.fillRect(0, 0, 384, 240);
  c.fillStyle = color; c.fillRect(0, 0, 384, 78);
  c.fillStyle = '#16171c'; c.fillRect(0, 226, 384, 14);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = '#fff'; c.font = 'italic 900 56px "Arial Black", Arial'; c.fillText(top, 192, 42, 360);
  c.fillStyle = '#16171c'; c.font = '900 84px "Arial Black", Arial'; c.fillText(big, 192, 152, 360);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function bannerTexture(text, style = 0, big = false) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = big ? 96 : 148;
  const c = cv.getContext('2d');
  const pal = [['#16171c', '#ff6a00', '#ffffff'], ['#ff6a00', '#16171c', '#16171c'], ['#1f4fd8', '#ffffff', '#ffffff'], ['#f4f4f4', '#e3262f', '#16171c'], ['#ffd21a', '#16171c', '#16171c'], ['#18b04a', '#ffffff', '#ffffff']][style % 6];
  c.fillStyle = pal[0]; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = pal[1]; c.fillRect(0, cv.height - 16, cv.width, 16); c.fillRect(0, 0, cv.width, 8);
  c.fillStyle = pal[2]; c.font = `italic 800 ${big ? 60 : 76}px "Arial Black", Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, cv.width / 2, cv.height / 2 - 2, cv.width - 30);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** sway the top of a mesh in the wind (vertex shader patch) */
function addWind(mat, time, amount, grass = false) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vec2 wp = instanceMatrix[3].xz;
#else
vec2 wp = vec2(0.0);
#endif
float wk = ${grass ? 'transformed.y * 1.6' : 'max(transformed.y - 1.5, 0.0) * 0.12'};
transformed.x += sin(uTime * 1.7 + wp.x * 0.15 + wp.y * 0.07) * ${amount.toFixed(3)} * wk;
transformed.z += cos(uTime * 1.3 + wp.y * 0.13) * ${(amount * 0.6).toFixed(3)} * wk;`);
  };
}

/** tree models for a map: each kind = { parts:[{geo,mat,tint,wind}], scale:[a,b], r: trunk radius } */
function buildTreeKinds(T, map, r) {
  const nz = makeNoise(map.seed + 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: T.trunk, roughness: 0.95 });
  const leafMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const tintPair = [T.leaf, T.leaf2];
  const bumpy = (geo, amt, f = 1.6) => {
    const p = geo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + nz.n2(v.x * f + v.y, v.z * f - v.y) * amt; p.setXYZ(i, v.x * k, v.y * (1 + (k - 1) * 0.5), v.z * k); }
    geo.computeVertexNormals(); return geo;
  };
  const shade = (geo, y0, y1) => {
    const p = geo.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const t = clamp((p.getY(i) - y0) / (y1 - y0), 0, 1); const s = 0.45 + 0.75 * t; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = s; }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); return geo;
  };
  const kinds = [];
  const broad = (flat) => {
    const trunk = mergeGeometries([
      new THREE.CylinderGeometry(0.16, 0.3, 3.6, 7).translate(0, 1.8, 0),
      new THREE.CylinderGeometry(0.07, 0.13, 2.2, 5).rotateZ(0.7).translate(0.6, 3.3, 0),
      new THREE.CylinderGeometry(0.07, 0.13, 2.0, 5).rotateZ(-0.8).rotateY(1.9).translate(-0.3, 3.2, 0.5),
    ].map(ni));
    const blobs = [];
    const nb = 7;
    for (let i = 0; i < nb; i++) {
      const a = i / nb * Math.PI * 2 + r() * 0.5, d = i === 0 ? 0 : 1.3 + r() * 0.9;
      const s = 1.3 + r() * 0.8;
      const g = new THREE.IcosahedronGeometry(s, 1);
      g.scale(1, flat ? 0.55 : 0.8, 1);
      g.translate(Math.cos(a) * d, (flat ? 4.4 : 4.6) + r() * 1.2 - (i === 0 ? -0.6 : 0), Math.sin(a) * d);
      blobs.push(ni(g));
    }
    const canopy = shade(bumpy(mergeGeometries(blobs), 0.22, 0.9), 3.4, 6.4);
    return { broad: true, scale: [0.8, 1.35], r: 0.35, parts: [{ geo: trunk, mat: trunkMat }, { geo: canopy, mat: leafMat(), tint: tintPair, wind: 0.05 }] };
  };
  const pine = () => {
    const trunk = new THREE.CylinderGeometry(0.08, 0.26, 9, 6).translate(0, 4.5, 0);
    const cones = [];
    const layers = 5;
    for (let i = 0; i < layers; i++) {
      const t = i / (layers - 1);
      const rad = 2.4 * (1 - t * 0.78), h = 3.2 - t * 1.2;
      const g = new THREE.ConeGeometry(rad, h, 9, 2);
      g.translate(0, 3 + t * 6.4 + h / 2, 0);
      cones.push(ni(g));
    }
    const canopy = shade(bumpy(mergeGeometries(cones), 0.16, 1.1), 2.5, 12);
    return { scale: [0.75, 1.45], r: 0.3, parts: [{ geo: trunk, mat: trunkMat }, { geo: canopy, mat: leafMat(), tint: tintPair, wind: 0.04 }] };
  };
  const cactus = () => {
    const parts = [
      new THREE.CapsuleGeometry(0.32, 3.6, 4, 10).translate(0, 2.1, 0),
      new THREE.CapsuleGeometry(0.2, 1.0, 4, 8).rotateZ(Math.PI / 2).translate(0.65, 1.9, 0),
      new THREE.CapsuleGeometry(0.2, 1.2, 4, 8).translate(1.1, 2.7, 0),
      new THREE.CapsuleGeometry(0.18, 0.7, 4, 8).rotateZ(Math.PI / 2).translate(-0.55, 2.6, 0),
      new THREE.CapsuleGeometry(0.18, 0.9, 4, 8).translate(-0.85, 3.1, 0),
    ];
    const g = shade(mergeGeometries(parts.map(ni)), 0, 4.5);
    return { scale: [0.7, 1.3], r: 0.35, parts: [{ geo: g, mat: leafMat(), tint: ['#4f6b33', '#6d7d3c'] }] };
  };
  const shrub = () => {
    const blobs = [];
    for (let i = 0; i < 4; i++) { const g = new THREE.IcosahedronGeometry(0.6 + r() * 0.4, 1); g.scale(1, 0.7, 1); g.translate((r() - 0.5) * 1.2, 0.45, (r() - 0.5) * 1.2); blobs.push(ni(g)); }
    const g = shade(bumpy(mergeGeometries(blobs), 0.25, 2), 0, 1.2);
    return { scale: [0.6, 1.4], r: 0, parts: [{ geo: g, mat: leafMat(), tint: tintPair, wind: 0.08 }] };
  };
  if (T.type === 'broad') kinds.push(broad(true), broad(true), broad(false), shrub());
  else if (T.type === 'pine') kinds.push(pine(), pine(), pine(), shrub());
  else if (T.type === 'mixed') kinds.push(broad(false), broad(true), pine(), shrub());
  else if (T.type === 'desert') kinds.push(cactus(), cactus(), shrub(), shrub(), broad(true));
  return kinds;
}
