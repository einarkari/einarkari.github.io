// Ski tracks in the snow, snow spray and falling snow.
import * as THREE from 'three';

/** two ribbons of ski tracks that follow a rider.
 * opts.surface(x, z): height of the snow as drawn, so each edge of the ribbon lies on the ground mesh;
 * opts.fade: metres from the camera where the tracks have faded out (the ground farther away is drawn coarser). */
export class Tracks {
  constructor(scene, { max = 7000, surface = null, fade = 0 } = {}) {
    this.max = max;
    this.surface = surface;
    this.uniforms = { fadeR: { value: fade || 1e6 } };
    this.lines = [0, 1].map(() => {
      const pos = new Float32Array(max * 2 * 3), col = new Float32Array(max * 2 * 4);
      const idx = [];
      for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
      g.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
      const U = this.uniforms;
      mat.onBeforeCompile = sh => {
        sh.uniforms.fadeR = U.fadeR;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vTrD;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvTrD = length((modelMatrix * vec4(transformed, 1.0)).xz - cameraPosition.xz);');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTrD;\nuniform float fadeR;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= 1.0 - smoothstep(fadeR * 0.75, fadeR, vTrD);');
      };
      mat.customProgramCacheKey = () => 'fonn-tracks';
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = 1;
      scene.add(m);
      return { g, m, pos, col, head: 0, last: new THREE.Vector3(), has: false, used: false };
    });
  }
  /** start a new line without erasing the old ones (respawns, lifts, crashes, jumps, rails) */
  cut() { for (const l of this.lines) l.has = false; }
  /** dim at night (the tracks are unlit) */
  setLight(k) { for (const l of this.lines) l.m.material.color.setScalar(k); }
  reset() { for (const l of this.lines) { l.head = 0; l.has = false; l.used = false; l.col.fill(0); l.g.attributes.color.needsUpdate = true; } }
  /** write one cross-section of the ribbon into the next slot */
  _put(l, x0, y0, z0, x1, y1, z1, a) {
    const k = l.head, o = k * 6;
    l.pos[o] = x0; l.pos[o + 1] = y0; l.pos[o + 2] = z0;
    l.pos[o + 3] = x1; l.pos[o + 4] = y1; l.pos[o + 5] = z1;
    // a cut groove: the wall away from the sun (which stays on the rider's left, +x) is in blue shade, the other catches light
    const lit = x0 > x1 ? 0 : 1; // the edge nearer the sun is the shaded wall
    for (let j = 0; j < 2; j++) { const c = (k * 2 + j) * 4, d = j === lit; l.col[c] = d ? 0.5 : 0.96; l.col[c + 1] = d ? 0.6 : 0.98; l.col[c + 2] = d ? 0.78 : 1; l.col[c + 3] = a * (d ? 1 : 0.28); }
    // The quad after the newest point must draw nothing. Its far end is the next free slot, which still holds an old
    // point (or the world origin before the buffer first fills), so fold that slot onto this point and make it clear;
    // the slot after it is cleared too, so the oldest piece of line can't reach forward to here either.
    const nk = (k + 1) % this.max, n2 = (k + 2) % this.max;
    l.pos.copyWithin(nk * 6, o, o + 6);
    for (let j = 0; j < 2; j++) { l.col[(nk * 2 + j) * 4 + 3] = 0; l.col[(n2 * 2 + j) * 4 + 3] = 0; }
    l.head = nk;
  }
  /** add a point for ski i; side = unit vector across the ski; on = touching the snow; depth 0..1 */
  add(i, p, side, on, depth = 0.5) {
    const l = this.lines[i];
    // off the snow (jumps, rails, crashes): the line just stops, and the next touch starts a new one
    if (!on) { l.has = false; return; }
    if (l.has && l.last.distanceToSquared(p) < 0.35 * 0.35) return;
    const w = 0.055, lift = 0.03;
    const x0 = p.x + side.x * w, z0 = p.z + side.z * w, x1 = p.x - side.x * w, z1 = p.z - side.z * w;
    const S = this.surface;
    const y0 = (S ? S(x0, z0) : p.y) + lift, y1 = (S ? S(x1, z1) : p.y) + lift;
    if (!l.has && l.used) {
      // a break: a clear copy of the last point, then a clear copy of this one, so nothing joins the old line to the new
      const q = ((l.head - 1 + this.max) % this.max) * 6;
      this._put(l, l.pos[q], l.pos[q + 1], l.pos[q + 2], l.pos[q + 3], l.pos[q + 4], l.pos[q + 5], 0);
      this._put(l, x0, y0, z0, x1, y1, z1, 0);
    }
    this._put(l, x0, y0, z0, x1, y1, z1, 0.42 + depth * 0.45);
    l.last.copy(p); l.has = true; l.used = true;
    l.g.attributes.position.needsUpdate = true;
    l.g.attributes.color.needsUpdate = true;
  }
}

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return t;
}

/** puffs of snow kicked up by the skis */
// Powder spray, v2 style: most of it fine ice grains that light up orange-gold when you look toward the sun through
// them, and about one in nine a soft puff of powder cloud (lit warm on the sun side, lilac in shade).
export class Spray {
  constructor(scene, n = 2400) {
    this.n = n;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.size = new Float32Array(n);
    const kind = new Float32Array(n);
    for (let i = 0; i < n; i++) kind[i] = i % 9 === 0 ? 1 : 0;
    this.kind = kind;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: dotTexture() }, scale: { value: 600 }, tint: { value: 1 }, uSun: { value: new THREE.Vector3(0, 0.3, 1).normalize() } },
      vertexShader: `attribute float size; attribute float kind; varying float vA; varying float vK; varying float vF; uniform float scale; uniform vec3 uSun;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec4 mv = viewMatrix * w;
          vec3 vd = normalize(w.xyz - cameraPosition);
          vF = pow(max(dot(vd, normalize(uSun)), 0.0), 4.0);
          vK = kind;
          gl_PointSize = size <= 0.0 ? 0.0 : max(kind > 0.5 ? 2.0 : 1.4, size * scale / -mv.z);
          vA = clamp(size * (kind > 0.5 ? 2.0 : 40.0), 0.0, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D map; uniform float tint; varying float vA; varying float vK; varying float vF;
        void main(){
          float c = texture2D(map, gl_PointCoord).a;
          vec3 col; float a;
          if (vK > 0.5) { col = mix(vec3(0.85, 0.82, 0.95), vec3(2.4, 1.8, 1.25), 0.3 + 0.7 * vF); a = c * 0.32 * vA; }
          else { col = mix(vec3(1.25, 1.27, 1.35), vec3(7.0, 3.9, 1.5) * 0.85, vF); a = c * vA * (0.75 + 0.25 * vF); }
          gl_FragColor = vec4(col * tint, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.i = 0;
    this.mat = mat;
  }
  emit(pos, vel, count, spread = 1.5, up = 1.5, size = 0.25) {
    for (let k = 0; k < count * 3; k++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      const cloud = this.kind[i] > 0.5, sp = cloud ? spread * 0.7 : spread * (0.8 + Math.random() * 0.6);
      this.p[i * 3] = pos.x + (Math.random() - 0.5) * 0.4; this.p[i * 3 + 1] = pos.y + Math.random() * 0.1; this.p[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.4;
      this.v[i * 3] = vel.x + (Math.random() - 0.5) * sp; this.v[i * 3 + 1] = vel.y + Math.random() * up * (cloud ? 0.6 : 1.1); this.v[i * 3 + 2] = vel.z + (Math.random() - 0.5) * sp;
      this.life[i] = cloud ? 0.9 + Math.random() * 0.9 : 0.45 + Math.random() * 0.6;
      this.size[i] = cloud ? size * (1.3 + Math.random() * 1.2) : 0.02 + Math.random() * 0.035;
    }
  }
  update(dt) {
    const d = Math.exp(-2.2 * dt), dc = Math.exp(-3.5 * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const cloud = this.kind[i] > 0.5, k = cloud ? dc : d;
      this.v[i * 3] *= k; this.v[i * 3 + 1] = this.v[i * 3 + 1] * k - (cloud ? 1.2 : 6) * dt; this.v[i * 3 + 2] *= k;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (cloud) this.size[i] = Math.max(0, this.size[i] + dt * 0.45);
      if (this.life[i] <= 0) this.size[i] = 0;
      else if (this.life[i] < 0.3) this.size[i] *= cloud ? 0.95 : 0.9;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.size.needsUpdate = true;
  }
}

/** light snowfall in a box that travels with the camera */
export class Snowfall {
  constructor(scene, n = 1800, box = 60) {
    this.n = n; this.box = box;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) p[i] = (Math.random() - 0.5) * box;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, map: dotTexture(), transparent: true, depthWrite: false, opacity: 0.85 });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.t = 0; this.amount = 1; this.live = n;
  }
  /** 0..1 share of the flakes that fall (the weather sets it) */
  setAmount(k) { this.amount = k; this.mat.size = 0.07 + 0.07 * k; this.live = Math.max(0, Math.round(this.n * k)); this.points.geometry.setDrawRange(0, this.live); this.points.visible = this.live > 0; }
  update(dt, cam) {
    this.t += dt;
    const p = this.points.geometry.attributes.position, a = p.array, B = this.box, h = B / 2;
    const w = (v, c) => c + ((((v - c + h) % B) + B) % B) - h;
    const fast = 1 + this.amount * 0.8; // heavier snow falls a little faster and slants in the wind
    for (let i = 0; i < this.live; i++) {
      a[i * 3 + 1] -= dt * (0.8 + (i % 7) * 0.08) * fast;
      a[i * 3] += (Math.sin(this.t * 0.7 + i) * 0.3 + this.amount * 0.9) * dt;
      a[i * 3] = w(a[i * 3], cam.x); a[i * 3 + 1] = w(a[i * 3 + 1], cam.y); a[i * 3 + 2] = w(a[i * 3 + 2], cam.z);
    }
    p.needsUpdate = true;
  }
}
