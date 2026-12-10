// Weather and time of day on Fannfell. Both follow the wall clock, so everyone in a party sees the same sky:
// a day lasts 20 minutes (14 of daylight, 6 of night) and the weather changes every 4 minutes,
// blending over half a minute: clear, cloudy or snowing. At night the runs are floodlit.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './util.js?v=8';

const DAY = 1200, WX = 240, BLEND = 30;
export const WEATHER = {
  clear: { name: 'Clear', turb: 3.2, ray: 1.4, sun: 1, fog: 0.00017, flakes: 0.06, fogC: '#cad7e4', amb: 1 },
  cloudy: { name: 'Cloudy', turb: 10, ray: 2.4, sun: 0.42, fog: 0.0006, flakes: 0.25, fogC: '#c4cad3', amb: 0.9 },
  snow: { name: 'Snowing', turb: 18, ray: 3, sun: 0.22, fog: 0.0021, flakes: 1, fogC: '#d3d8de', amb: 0.85 },
};
const KINDS = ['clear', 'clear', 'clear', 'cloudy', 'cloudy', 'snow', 'snow', 'clear'];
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
    this.baseExposure = 0.9;
    this.stars = this._stars();
    scene.add(this.stars);
    this.floodMats = []; // materials whose uFlood uniform follows the night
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

  /** weather params blended between the last block and this one */
  _weather(ms) {
    if (this.override && this.override.weather) { const w = WEATHER[this.override.weather]; this.kind = this.override.weather; return w; }
    const t = ms / 1000, b = Math.floor(t / WX), into = t - b * WX;
    const now = WEATHER[wxAt(b)], before = WEATHER[wxAt(b - 1)];
    this.kind = wxAt(b);
    const k = smooth(0, BLEND, into);
    const o = {};
    for (const key of ['turb', 'ray', 'sun', 'fog', 'flakes', 'amb']) o[key] = lerp(before[key], now[key], k);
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
    const az = Math.PI * (h - 6) / 12; // 0 = east, pi = west
    const el = Math.max(0.12, e) * 0.95; // keep the light a little above the hills for shadows
    const sd = this.sunDir;
    sd.set(Math.cos(az) * 0.85, 0, 0.55 + Math.sin(az) * 0.3).normalize().multiplyScalar(Math.cos(el)); sd.y = Math.sin(el); sd.normalize();
    // the sky shader gets the true sun (below the horizon at night: it goes dark on its own)
    const u = this.sky.material.uniforms;
    u.sunPosition.value.set(sd.x, Math.max(-0.3, e), sd.z).normalize().multiplyScalar(1000);
    u.turbidity.value = w.turb;
    u.rayleigh.value = lerp(w.ray, 0.6, night);
    this.sky.visible = night < 0.98;
    // sunlight, warmer and weaker near the horizon; a cold moon at night
    const L = this.lights, low = 1 - smooth(0.05, 0.45, e);
    mixC('#fff0dc', '#ffa060', low * day, L.sun.color);
    L.sun.color.lerp(_c1.set('#9fb4ff'), night);
    L.sun.intensity = lerp(2.6 * w.sun * (0.55 + 0.45 * day), 0.35, night);
    if (night > 0.5) sd.set(-0.35, 0.75, 0.55).normalize(); // moonlight from high in the south-west
    L.hemi.intensity = lerp(0.55 * w.amb + (1 - w.sun) * 0.35, 0.16, night);
    mixC('#bfd6ff', '#33406a', night, L.hemi.color);
    mixC('#f4f1ea', '#1a2034', night, L.hemi.groundColor);
    this.scene.environmentIntensity = lerp(0.55, 0.06, night);
    // fog: weather sets how thick, the hour sets its colour
    const fc = mixC(w.fogC, '#e7b79c', low * day * (this.kind === 'clear' ? 0.8 : 0.35), _c1);
    fc.lerp(_c2.set('#0d1322'), night);
    this.scene.fog.color.copy(fc);
    if (!mapView) this.scene.fog.density = lerp(w.fog, Math.max(w.fog, 0.0005), night);
    this.renderer.toneMappingExposure = (mapView ? 0.78 : this.baseExposure) * lerp(1, 1.25, night);
    // falling snow and stars
    if (this.snow) { this.snow.setAmount(w.flakes); this.snow.mat.color.setScalar(lerp(1, 0.6, night)); }
    this.stars.material.opacity = night * (1 - smooth(0.2, 0.9, w.flakes));
    this.stars.position.copy(cam);
    for (const m of this.floodMats) m.value = night;
  }

  label() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    const icon = this.night > 0.5 ? '☾' : this.kind === 'snow' ? '❄' : this.kind === 'cloudy' ? '☁' : '☀';
    return `${icon} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} · ${this.wxName}${this.night > 0.5 ? ' · floodlit' : ''}`;
  }
}
