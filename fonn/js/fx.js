// Ski tracks in the snow, snow spray and falling snow.
import * as THREE from 'three';

/** two ribbons of ski tracks that follow a rider */
export class Tracks {
  constructor(scene, max = 7000) {
    this.max = max;
    this.lines = [0, 1].map(() => {
      const pos = new Float32Array(max * 2 * 3), col = new Float32Array(max * 2 * 4);
      const idx = [];
      for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
      m.frustumCulled = false;
      m.renderOrder = 1;
      scene.add(m);
      return { g, m, pos, col, n: 0, head: 0, last: null };
    });
  }
  /** start a new line without erasing the old ones (respawns, lifts, crashes) */
  cut() { for (const l of this.lines) l.last = null; }
  /** dim at night (the tracks are unlit) */
  setLight(k) { for (const l of this.lines) l.m.material.color.setScalar(k); }
  reset() { for (const l of this.lines) { l.n = 0; l.head = 0; l.last = null; l.col.fill(0); l.g.attributes.color.needsUpdate = true; } }
  /** add a point for ski i; side = unit vector across the ski; on = touching the snow; depth 0..1 */
  add(i, p, side, on, depth = 0.5) {
    const l = this.lines[i];
    if (l.last && l.last.distanceToSquared(p) < 0.35 * 0.35 && on) return;
    const k = l.head;
    const w = 0.07;
    l.pos[k * 6] = p.x + side.x * w; l.pos[k * 6 + 1] = p.y + 0.05; l.pos[k * 6 + 2] = p.z + side.z * w;
    l.pos[k * 6 + 3] = p.x - side.x * w; l.pos[k * 6 + 4] = p.y + 0.05; l.pos[k * 6 + 5] = p.z - side.z * w;
    const a = on ? 0.6 + depth * 0.35 : 0;
    // the segment from the previous point is hidden after a break (jumps, teleports)
    for (let j = 0; j < 2; j++) { const o = (k * 2 + j) * 4; l.col[o] = 0.42; l.col[o + 1] = 0.5; l.col[o + 2] = 0.64; l.col[o + 3] = a; }
    if (!l.last || !on) for (let j = 0; j < 2; j++) l.col[(k * 2 + j) * 4 + 3] = 0;
    // the ring buffer wraps: never draw the quad that joins the newest point to the oldest
    const nk = (k + 1) % this.max;
    for (let j = 0; j < 2; j++) l.col[(nk * 2 + j) * 4 + 3] = 0;
    l.head = nk;
    l.last = on ? p.clone() : null;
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
export class Spray {
  constructor(scene, n = 900) {
    this.n = n;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: dotTexture() }, scale: { value: 600 }, tint: { value: 1 } },
      vertexShader: `attribute float size; varying float vA; uniform float scale; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; vA = clamp(size*3.0,0.0,1.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform float tint; varying float vA; void main(){ vec4 c = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vec3(0.97,0.98,1.0) * tint, c.a * 0.85 * vA); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.i = 0;
    this.mat = mat;
  }
  emit(pos, vel, count, spread = 1.5, up = 1.5, size = 0.25) {
    for (let k = 0; k < count; k++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      this.p[i * 3] = pos.x + (Math.random() - 0.5) * 0.4; this.p[i * 3 + 1] = pos.y + Math.random() * 0.1; this.p[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.4;
      this.v[i * 3] = vel.x + (Math.random() - 0.5) * spread; this.v[i * 3 + 1] = vel.y + Math.random() * up; this.v[i * 3 + 2] = vel.z + (Math.random() - 0.5) * spread;
      this.life[i] = 0.6 + Math.random() * 0.7;
      this.size[i] = size * (0.6 + Math.random() * 0.8);
    }
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const d = Math.exp(-2.2 * dt);
      this.v[i * 3] *= d; this.v[i * 3 + 1] = this.v[i * 3 + 1] * d - 6 * dt; this.v[i * 3 + 2] *= d;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.size[i] = Math.max(0, this.size[i] + dt * 0.25) * (this.life[i] > 0 ? 1 : 0);
      if (this.life[i] < 0.3) this.size[i] *= 0.92;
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
