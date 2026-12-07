// Time of day and weather: moves the sun across the sky, dims and colours the light, draws a
// moving cloud layer, rain, stars and lightning, and wets the ground. Works on top of the World
// of the current map (its sky, sun, hemisphere light, fog and environment map).
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export const WEATHER = [
  { id: 'clear', name: 'Clear', cover: 0.12, rain: 0, fog: 1, dim: 0, wet: 0 },
  { id: 'cloudy', name: 'Cloudy', cover: 0.62, rain: 0, fog: 0.85, dim: 0.45, wet: 0 },
  { id: 'rain', name: 'Rain', cover: 0.92, rain: 0.6, fog: 0.55, dim: 0.7, wet: 1 },
  { id: 'storm', name: 'Storm', cover: 1.0, rain: 1, fog: 0.42, dim: 0.82, wet: 1, lightning: true },
  { id: 'fog', name: 'Fog', cover: 0.75, rain: 0, fog: 0.16, dim: 0.55, wet: 0.35 },
];

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C = (c) => new THREE.Color(c);

export class Atmosphere {
  constructor(scene, renderer, world, map, q) {
    this.scene = scene; this.renderer = renderer; this.world = world; this.map = map; this.q = q;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.t = 0; this.flash = 0; this.nextBolt = 6;
    this.base = { exposure: map.sky.exposure, sunI: map.sky.sunI, hemiI: map.sky.hemiI, fog: C(map.sky.fog), sun: C(map.sky.sun), hemiSky: C(map.sky.hemiSky), hemiGround: C(map.sky.hemiGround) };
    this._clouds();
    this._rain();
    this._stars();
  }

  // ---------------------------------------------------------------- pieces
  _clouds() {
    this.cloudU = {
      uTime: { value: 0 }, uCover: { value: 0.1 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uLit: { value: new THREE.Color(1, 1, 1) }, uShade: { value: new THREE.Color(0.5, 0.55, 0.6) }, uHorizon: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.cloudU, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform float uTime, uCover; uniform vec3 uSunDir, uLit, uShade, uHorizon; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p){ float s = 0.0, a = 0.5; mat2 r = mat2(0.8, -0.6, 0.6, 0.8); for (int i = 0; i < 6; i++) { s += a * n(p); p = r * p * 2.03; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          if (d.y <= 0.0) discard;
          vec2 p = d.xz / (d.y + 0.06) * 1.3 + uTime * vec2(0.010, 0.004);
          float base = fbm(p);
          float c = smoothstep(1.02 - uCover, 1.25 - uCover * 0.6, base + uCover * 0.25);
          // thicker cloud is darker underneath; the side facing the sun is lit
          float toward = fbm(p + uSunDir.xz * 0.12);
          float lit = clamp(0.6 + (base - toward) * 3.0, 0.0, 1.0) * (1.0 - uCover * 0.55);
          vec3 col = mix(uShade, uLit, lit);
          float sunGlow = pow(max(dot(d, uSunDir), 0.0), 18.0);
          col += uLit * sunGlow * (1.0 - c) * 0.8;
          float hz = smoothstep(0.0, 0.18, d.y);
          col = mix(uHorizon, col, hz);
          gl_FragColor = vec4(col, c * (0.25 + 0.75 * hz));
        }`,
    });
    this.cloud = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), mat);
    this.cloud.renderOrder = -1; this.cloud.frustumCulled = false;
    this.group.add(this.cloud);
  }

  _rain() {
    const N = this.q.grass ? 7000 : 3500;
    this.rainN = N; this.rainBox = 34;
    const pos = new Float32Array(N * 6);
    this.drops = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this.drops[i * 3] = (Math.random() - 0.5) * 2 * this.rainBox; this.drops[i * 3 + 1] = Math.random() * 30; this.drops[i * 3 + 2] = (Math.random() - 0.5) * 2 * this.rainBox; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rainMat = new THREE.LineBasicMaterial({ color: '#d5dde6', transparent: true, opacity: 0.0, depthWrite: false, fog: true });
    this.rainLines = new THREE.LineSegments(g, this.rainMat);
    this.rainLines.frustumCulled = false; this.rainLines.visible = false;
    this.group.add(this.rainLines);
  }

  _stars() {
    const N = 2200, p = new Float32Array(N * 3), s = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = Math.random(), v = Math.random() * 0.95 + 0.05;
      const th = u * Math.PI * 2, y = v, r = Math.sqrt(1 - y * y);
      p.set([Math.cos(th) * r * 2800, y * 2800, Math.sin(th) * r * 2800], i * 3);
      s[i] = Math.random() < 0.06 ? 3.2 : 1.2 + Math.random() * 1.2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('size', new THREE.BufferAttribute(s, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 } }, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float size; varying float vS; void main(){ vS = size; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w; gl_PointSize = size; }`,
      fragmentShader: `uniform float uA; varying float vS; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0, 0.97, 0.92) * 3.0, uA * smoothstep(0.5, 0.1, d) * (0.5 + vS * 0.2)); }`,
    });
    this.stars = new THREE.Points(g, this.starMat);
    this.stars.frustumCulled = false; this.stars.renderOrder = -2;
    this.group.add(this.stars);
  }

  // ---------------------------------------------------------------- settings
  /** hour: null = the map's own sun, else 0..24. weather: an id from WEATHER */
  set(hour, weatherId) {
    const W = WEATHER.find(w => w.id === weatherId) || WEATHER[0];
    this.W = W;
    const s = this.map.sky, wd = this.world;
    // sun position
    let el, az;
    if (hour == null) { el = s.elevation; az = s.azimuth; }
    else {
      const k = (hour - 5.75) / 13.5; // 0 at sunrise (05:45), 1 at sunset (19:15)
      el = Math.sin(k * Math.PI) * Math.min(68, s.elevation + 18);
      if (k < 0 || k > 1) el = -Math.min(40, Math.abs(k < 0 ? k : k - 1) * 120); // below the horizon at night
      az = s.azimuth - 90 + k * 180;
    }
    this.el = el;
    const phi = THREE.MathUtils.degToRad(90 - el), theta = THREE.MathUtils.degToRad(az);
    wd.sunDir.setFromSphericalCoords(1, phi, theta);
    const sky = wd.sky.material.uniforms;
    sky.sunPosition.value.copy(wd.sunDir);
    sky.turbidity.value = s.turbidity + W.dim * 6;
    sky.rayleigh.value = s.rayleigh * (1 + smooth(15, 0, el) * 1.4);
    // how much daylight there is (0 night, 1 full day) and how warm the low sun is
    const day = smooth(-7, 8, el), warm = smooth(25, 2, el) * smooth(-6, 2, el);
    this.day = day;
    // the moon stands in for the sun at night: weak, blue, from the opposite side
    const moon = 1 - smooth(-8, 0, el);
    if (el < 0) wd.sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 38), theta + Math.PI);
    const sunCol = this.base.sun.clone().lerp(C('#ff9a4a'), warm * 0.85).lerp(C('#9fb4ff'), moon);
    const cloudDim = 1 - W.dim * 0.85;
    wd.sun.color.copy(sunCol);
    wd.sun.intensity = this.base.sunI * (day * (1 - warm * 0.35) + moon * 0.22) * cloudDim;
    const hemi = wd.hemi;
    hemi.color.copy(this.base.hemiSky).lerp(C('#8c949e'), W.dim * 0.7).lerp(C('#26324d'), 1 - day);
    hemi.groundColor.copy(this.base.hemiGround).lerp(C('#141418'), 1 - day);
    hemi.intensity = this.base.hemiI * (0.2 + 0.8 * day) * (1 - W.dim * 0.25) + moon * 0.2;
    // fog and background follow the sky near the horizon
    const fogCol = this.base.fog.clone().lerp(C('#e3b28c'), warm * 0.5).lerp(C('#8e98a3'), W.dim * 0.75).lerp(C('#142039'), 1 - day);
    this.scene.fog.color.copy(fogCol); this.scene.background.copy(fogCol);
    this.scene.fog.near = this.q.fogNear * W.fog * (W.id === 'fog' ? 0.15 : 1);
    this.scene.fog.far = this.q.fogFar * W.fog * (W.id === 'fog' ? 0.7 : 1);
    this.fogCol = fogCol;
    // exposure: open up a little at dusk and night so the track stays readable
    this.renderer.toneMappingExposure = this.base.exposure * (1 + (1 - day) * 1.1 + W.dim * 0.35);
    this.scene.environmentIntensity = 0.55 * (0.15 + 0.85 * day) * (1 - W.dim * 0.4);
    // clouds
    const U = this.cloudU;
    U.uCover.value = W.cover;
    U.uSunDir.value.copy(wd.sunDir);
    U.uLit.value.copy(sunCol).multiplyScalar((0.35 + 0.9 * day) * (1 - W.dim * 0.6));
    U.uShade.value.copy(fogCol).multiplyScalar(0.75 - W.dim * 0.25);
    U.uHorizon.value.copy(fogCol);
    // stars only on a clear-ish night
    this.starMat.uniforms.uA.value = (1 - smooth(-10, -1, el)) * (1 - W.cover * 0.9);
    // rain
    this.rainLines.visible = W.rain > 0;
    this.rainMat.opacity = 0.32 + W.rain * 0.3;
    this.rainMat.color.copy(C('#c9d3de')).multiplyScalar(0.35 + 0.65 * day);
    this.wet = W.wet;
    // the sky itself is hidden under a full overcast
    wd.sky.visible = W.cover < 0.99 && el > -1.5;
    this._env();
  }

  /** rebuild the reflection map from the current sky */
  _env() {
    const wd = this.world, pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const sky2 = new Sky(); sky2.scale.setScalar(1000);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = wd.sky.material.uniforms[k].value;
    sky2.material.uniforms.sunPosition.value.copy(wd.sky.material.uniforms.sunPosition.value);
    envScene.add(sky2);
    if (this.W.dim > 0.3 || this.day < 0.5) envScene.background = this.fogCol.clone();
    if (this.W.dim > 0.3 || this.day < 0.5) sky2.visible = false;
    const ground = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(this.map.colors.grassA).multiplyScalar(0.6 * (0.2 + 0.8 * this.day)), side: THREE.BackSide }));
    envScene.add(ground);
    if (wd.envRT) wd.envRT.dispose();
    wd.envRT = pm.fromScene(envScene, 0.02);
    this.scene.environment = wd.envRT.texture;
    pm.dispose();
  }

  // ---------------------------------------------------------------- per frame
  update(dt, cam, wind = 1) {
    this.t += dt;
    this.cloud.position.copy(cam);
    this.stars.position.copy(cam);
    this.cloudU.uTime.value = this.t * wind;
    // rain falls in a box that travels with the camera
    if (this.rainLines.visible) {
      const N = this.rainN, B = this.rainBox, d = this.drops, p = this.rainLines.geometry.attributes.position.array;
      const vy = 22 + this.W.rain * 6, vx = 3.5 * this.W.rain, len = 0.55 + this.W.rain * 0.35;
      for (let i = 0; i < N; i++) {
        let x = d[i * 3], y = d[i * 3 + 1], z = d[i * 3 + 2];
        y -= vy * dt; x += vx * dt;
        if (y < -6) { y += 34; x = (Math.random() - 0.5) * 2 * B; z = (Math.random() - 0.5) * 2 * B; }
        if (x > B) x -= 2 * B;
        d[i * 3] = x; d[i * 3 + 1] = y; d[i * 3 + 2] = z;
        const X = cam.x + x, Y = cam.y + y, Z = cam.z + z;
        p[i * 6] = X; p[i * 6 + 1] = Y; p[i * 6 + 2] = Z;
        p[i * 6 + 3] = X - vx / vy * len; p[i * 6 + 4] = Y + len; p[i * 6 + 5] = Z;
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;
    }
    // lightning
    let bolt = false;
    if (this.W && this.W.lightning) {
      this.nextBolt -= dt;
      if (this.nextBolt < 0) { this.flash = 1; this.nextBolt = 5 + Math.random() * 12; bolt = true; }
    }
    this.flash = Math.max(0, this.flash - dt * 3.2);
    const f = this.flash > 0 ? this.flash * (0.6 + 0.4 * Math.sin(this.t * 60)) : 0;
    this.world.hemi.userData.flash = f;
    return { flash: f, bolt };
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
}
