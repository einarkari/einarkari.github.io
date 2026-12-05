// Dust and roost particles, and the screen-space grade (speed blur, goggle tint, vignette).
import * as THREE from 'three';

export class Dust {
  constructor(scene, color, max = 1600) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max).fill(1e9);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uScale: { value: 600 }, fogColor: { value: new THREE.Color() }, fogNear: { value: 100 }, fogFar: { value: 1000 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA; varying float vDepth; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; vDepth = -mv.z;
        gl_PointSize = aSize * uScale / max(-mv.z, 0.3); vA = aAlpha; if (aAlpha <= 0.001) gl_PointSize = 0.0; }`,
      fragmentShader: `uniform vec3 uColor; uniform vec3 fogColor; uniform float fogNear, fogFar; varying float vA; varying float vDepth;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.05, d) * vA; float shade = 0.85 + 0.3 * (0.5 - gl_PointCoord.y);
        vec3 col = uColor * shade; col = mix(col, fogColor, smoothstep(fogNear, fogFar, vDepth));
        gl_FragColor = vec4(col, a); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.geo = g;
  }
  setFog(fog) { if (fog) { this.mat.uniforms.fogColor.value.copy(fog.color); this.mat.uniforms.fogNear.value = fog.near; this.mat.uniforms.fogFar.value = fog.far; } }
  emit(x, y, z, vx, vy, vz, size, life, alpha = 0.55, grow = 1.4) {
    const i = this.next; this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.alpha[i] = alpha; this.grow[i] = grow;
    this._a0 = this._a0 || new Float32Array(this.max); this._s0 = this._s0 || new Float32Array(this.max);
    this._a0[i] = alpha; this._s0[i] = size;
  }
  burst(x, y, z, n, spread, up, size, life) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * spread;
      this.emit(x + Math.cos(a) * 0.4, y + 0.1, z + Math.sin(a) * 0.4, Math.cos(a) * r, up * (0.4 + Math.random()), Math.sin(a) * r, size * (0.7 + Math.random() * 0.6), life * (0.7 + Math.random() * 0.6), 0.5, 2.2);
    }
  }
  update(dt) {
    const p = this.pos, v = this.vel;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] > this.life[i]) { this.alpha[i] = 0; continue; }
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      const drag = Math.exp(-dt * 2.2);
      v[i * 3] *= drag; v[i * 3 + 2] *= drag; v[i * 3 + 1] = v[i * 3 + 1] * drag - 2.5 * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      this.alpha[i] = this._a0[i] * (1 - t) * Math.min(1, t * 8);
      this.size[i] = this._s0[i] * (1 + t * this.grow[i]);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
  setColor(c) { this.mat.uniforms.uColor.value.set(c); }
  dispose() { this.points.parent && this.points.parent.remove(this.points); this.geo.dispose(); this.mat.dispose(); }
}

/** final colour grade; runs on linear HDR colour before tone mapping */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeed: { value: 0 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uTintAmt: { value: 0 },
    uVig: { value: 0.35 },
    uGoggle: { value: 1 },
    uSat: { value: 1.12 },
    uRed: { value: 0 },
    uFlash: { value: 0 },
    uAspect: { value: 1.7 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSpeed, uTintAmt, uVig, uGoggle, uSat, uRed, uFlash, uAspect; uniform vec3 uTint; varying vec2 vUv;
  void main(){
    vec2 c = vUv - 0.5;
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    float r = length(c * vec2(uAspect, 1.0));
    if (uSpeed > 0.01) {
      float k = uSpeed * 0.035 * smoothstep(0.3, 0.85, r);
      vec3 acc = col;
      for (int i = 1; i < 7; i++) acc += texture2D(tDiffuse, vUv - c * k * float(i) / 6.0).rgb;
      col = acc / 7.0;
    }
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, uSat);
    col *= mix(vec3(1.0), uTint, uTintAmt);
    // goggle frame: rounded dark edge, wider than tall
    vec2 g = abs(c) * vec2(2.0, 2.0);
    float frame = smoothstep(0.86, 1.04, pow(pow(g.x * 0.96, 4.0) + pow(g.y * 1.02, 4.0), 0.25));
    col *= 1.0 - frame * 0.72 * uGoggle;
    col *= 1.0 - uVig * smoothstep(0.35, 1.0, r);
    col = mix(col, vec3(l * 1.2, l * 0.2, l * 0.15), uRed);
    col += uFlash;
    gl_FragColor = vec4(col, 1.0);
  }`,
};
