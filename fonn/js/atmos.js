// Weather and time of day on Fannfell. Both follow the wall clock, so everyone in a party sees the same sky:
// a day lasts 20 minutes (14 of daylight, 6 of night) and the weather changes every 4 minutes,
// blending over half a minute: clear, cloudy or snowing. At night the runs are floodlit, and on clear
// nights the northern lights roll over the sky.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './util.js?v=17';
import { Clouds } from './clouds.js?v=17';
import { lightSky } from './skyline.js?v=17';
import { SHADE } from './terrain.js?v=17';

const DAY = 1200, WX = 240, BLEND = 30;
export const WEATHER = {
  clear: { name: 'Clear', over: 0, haze: 0.08, sun: 1, fog: 0.0003, flakes: 0.03, fogC: '#a9c2e2', amb: 1, cover: 0.3 },
  cloudy: { name: 'Cloudy', over: 0.75, haze: 0.3, sun: 0.42, fog: 0.0006, flakes: 0.25, fogC: '#c4cad3', amb: 0.9, cover: 0.78 },
  snow: { name: 'Snowing', over: 1, haze: 0.93, sun: 0.22, fog: 0.0021, flakes: 1, fogC: '#d3d8de', amb: 0.85, cover: 0.97 },
};
const KINDS = ['clear', 'clear', 'clear', 'cloudy', 'clear', 'snow', 'cloudy', 'clear'];
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const wxAt = block => KINDS[Math.floor(hash(block) * KINDS.length)];

/** hour of the day (0-24) for a wall-clock time; daylight runs 06:30-18:30 and gets 70% of the cycle */
export function hourAt(ms) {
  const f = ((ms / 1000) % DAY) / DAY;
  return f < 0.7 ? 6.5 + f / 0.7 * 12 : (18.5 + (f - 0.7) / 0.3 * 12) % 24;
}

const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const mixC = (a, b, t, out) => out.set(a).lerp(_c2.set(b), t);

export class Atmos {
  constructor({ scene, sky, lights, renderer, snow, sunDir, override = null }) {
    Object.assign(this, { scene, sky, lights, renderer, snow, sunDir });
    this.override = override; // { hour, weather } for tests and the ?time= / ?wx= url options
    this.night = 0; this.day = 1; this.hour = 12; this.kind = 'clear';
    this.baseExposure = 0.95;
    this.stars = this._stars();
    scene.add(this.stars);
    this.aurora = this._aurora();
    scene.add(this.aurora);
    this.auroraK = 0;
    this.floodMats = []; // materials whose uFlood uniform follows the night
    this.clouds = new Clouds(scene);
  }

  _stars() {
    const n = 1400, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      p[i * 3] = Math.cos(a) * r * 9000; p[i * 3 + 1] = Math.abs(u) * 9000 + 300; p[i * 3 + 2] = Math.sin(a) * r * 9000;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const s = new THREE.Points(g, m); s.frustumCulled = false; s.renderOrder = -1;
    return s;
  }

  /** curtains of northern lights: long ribbons far out in the sky, drawn additively, rays drifting along them */
  _aurora() {
    const group = new THREE.Group();
    const uni = { uTime: { value: 0 }, uK: { value: 0 } };
    const vs = `
      uniform float uTime;
      uniform vec4 uArc;   // start angle, end angle, distance, wobble
      uniform vec3 uH;     // base height, curtain height, seed
      varying vec2 vUv;
      void main() {
        vUv = uv;
        float u = uv.x, t = uTime;
        float a = mix(uArc.x, uArc.y, u);
        float r = uArc.z + uArc.w * (sin(u * 7.0 + t * 0.05 + uH.z) * 0.6 + sin(u * 17.0 - t * 0.08 + uH.z * 2.0) * 0.4);
        float hgt = uH.y * (0.7 + 0.3 * sin(u * 11.0 + t * 0.1 + uH.z));
        vec3 p = vec3(sin(a) * r, uH.x + uv.y * hgt, cos(a) * r);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`;
    const fs = `
      uniform float uTime, uK;
      uniform vec3 uH;
      varying vec2 vUv;
      void main() {
        float u = vUv.x, v = vUv.y, t = uTime;
        // fine vertical rays drifting sideways, and slow bright folds rolling along the curtain
        float rays = 0.5 + 0.5 * sin(u * 260.0 + sin(u * 31.0 + t * 0.35 + uH.z) * 4.0 + t * 0.6);
        rays *= 0.6 + 0.4 * sin(u * 83.0 - t * 0.27 + uH.z);
        float folds = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(u * 9.0 - t * 0.12 + uH.z * 3.0), 2.0);
        float edge = smoothstep(0.0, 0.14, v) * pow(1.0 - v, 1.5);
        float ends = smoothstep(0.0, 0.15, u) * smoothstep(1.0, 0.85, u);
        vec3 green = vec3(0.18, 1.0, 0.5), teal = vec3(0.1, 0.75, 0.7), violet = vec3(0.6, 0.25, 0.85);
        vec3 col = mix(green, teal, smoothstep(0.1, 0.4, v) * 0.5);
        col = mix(col, violet, smoothstep(0.45, 0.95, v));
        float a = edge * ends * folds * (0.35 + 0.65 * rays) * uK;
        gl_FragColor = vec4(col * a * 0.75, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`;
    // [start angle, end angle, distance, wobble], [base height, curtain height, seed]; angle 0 looks down the mountain
    const bands = [[[-1.3, 1.2, 5200, 700], [620, 1500, 0.3]], [[-0.4, 1.6, 7200, 900], [950, 2000, 2.1]], [[2.2, 4.2, 6000, 800], [800, 1700, 4.7]]];
    for (const [arc, h] of bands) {
      const m = new THREE.ShaderMaterial({
        uniforms: { ...uni, uArc: { value: new THREE.Vector4(...arc) }, uH: { value: new THREE.Vector3(...h) } },
        vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 160, 1), m);
      mesh.frustumCulled = false; mesh.renderOrder = -1;
      group.add(mesh);
    }
    group.visible = false;
    group.userData.uni = uni;
    return group;
  }

  /** weather params blended between the last block and this one */
  _weather(ms) {
    if (this.override && this.override.weather) { const w = WEATHER[this.override.weather]; this.kind = this.override.weather; return w; }
    const t = ms / 1000, b = Math.floor(t / WX), into = t - b * WX;
    const now = WEATHER[wxAt(b)], before = WEATHER[wxAt(b - 1)];
    this.kind = wxAt(b);
    const k = smooth(0, BLEND, into);
    const o = {};
    for (const key of ['over', 'haze', 'sun', 'fog', 'flakes', 'amb', 'cover']) o[key] = lerp(before[key], now[key], k);
    o.fogC = '#' + mixC(before.fogC, now.fogC, k, new THREE.Color()).getHexString();
    o.name = now.name;
    return o;
  }

  update(cam, { mapView = false } = {}) {
    const ms = Date.now();
    const h = this.override && this.override.hour !== undefined ? this.override.hour : hourAt(ms);
    this.hour = h;
    const w = this._weather(ms);
    this.wxName = w.name;
    // sun path: rises in the east, high at noon, sets in the west
    const e = Math.sin(Math.PI * (h - 6) / 12); // -1..1
    const day = smooth(-0.06, 0.18, e), night = 1 - smooth(-0.14, 0.02, e);
    this.day = day; this.night = night;
    // a low winter sun on the rider's left, swinging from ahead in the morning to straight across in the evening, so
    // trees throw long shadows over the pistes and every groomer line has a bright and a dark side
    const phi = lerp(0.62, 0.12, clamp((h - 6) / 12, 0, 1));
    const el = Math.max(0.1, e) * 0.43; // highest about 25 degrees at noon
    const sd = this.sunDir;
    sd.set(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el));
    const low = 1 - smooth(0.05, 0.45, e); this.low = low * day;
    lightSky(sd, { low: low * day, over: w.over, night, haze: w.haze });
    this.sky.position.copy(cam);
    if (this.skyline) this.skyline(cam);
    SHADE.k.value = day * w.sun * (1 - smooth(0.6, 1, low));
    // sunlight, warmer and weaker near the horizon; a cold moon at night
    const L = this.lights;
    mixC('#fff0dc', '#ff9150', low * day, L.sun.color);
    L.sun.color.lerp(_c1.set('#9fb4ff'), night);
    L.sun.intensity = lerp(6 * w.sun * (0.55 + 0.45 * day), 0.6, night);
    if (night > 0.5) sd.set(-0.4, 0.75, -0.5).normalize(); // moonlight from high behind the rider, so riders are not black cut-outs
    L.hemi.intensity = lerp(0.8 * w.amb + (1 - w.sun) * 2.2, 0.34, night);
    // shadows on the snow go blue at midday and lilac at sunset, like the v2 look
    mixC('#b4cbf4', '#a9b6ee', low * day * w.sun, L.hemi.color);
    L.hemi.color.lerp(_c2.set('#33406a'), night);
    mixC('#dfe9f7', '#1a2034', night, L.hemi.groundColor);
    this.scene.environmentIntensity = lerp(0.26 + 0.5 * w.over, 0.12, night);
    // fog: weather sets how thick, the hour sets its colour
    const fc = mixC(w.fogC, '#ebbcb4', low * day * (this.kind === 'clear' ? 0.85 : 0.35), _c1);
    fc.lerp(_c2.set('#0d1322'), night);
    this.scene.fog.color.copy(fc);
    if (!mapView) this.scene.fog.density = lerp(w.fog, Math.max(w.fog, 0.0005), night);
    this.renderer.toneMappingExposure = (mapView ? 0.78 : this.baseExposure) * lerp(1, 1.25, night);
    this.clouds.update(cam, sd, L.sun.color, { cover: w.cover, low: low * day, night });
    // falling snow and stars
    if (this.snow) { this.snow.setAmount(w.flakes); this.snow.mat.color.setScalar(lerp(1, 0.6, night)); }
    this.stars.material.opacity = night * (1 - smooth(0.2, 0.9, w.flakes));
    this.stars.position.copy(cam);
    // northern lights: on clear nights, stronger some nights than others, swelling and fading over a few minutes
    const ov = this.override && this.override.aurora;
    const nightNo = Math.floor(ms / 1000 / DAY);
    const act = ov !== undefined ? ov : clamp(0.55 + 0.45 * hash(nightNo + 0.5) + 0.25 * Math.sin(ms / 1000 / 70), 0.35, 1);
    const k = night * (1 - smooth(0.15, 0.7, w.flakes)) * act;
    this.auroraK = k;
    this.aurora.visible = k > 0.01;
    if (this.aurora.visible) {
      const U = this.aurora.userData.uni;
      U.uTime.value = (ms / 1000) % 10000; U.uK.value = k * 1.6;
      this.aurora.position.set(cam.x, 0, cam.z);
      // a faint green cast on the snow
      L.hemi.color.lerp(_c1.set('#3fae7c'), 0.35 * k);
    }
    for (const m of this.floodMats) m.value = night;
  }

  label() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    const icon = this.night > 0.5 ? '☾' : this.kind === 'snow' ? '❄' : this.kind === 'cloudy' ? '☁' : '☀';
    return `${icon} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} · ${this.wxName}${this.night > 0.5 ? ' · floodlit' : ''}`;
  }
}
