// Fannfell: the mountain's shape, the groomed parks cut into it, and the snow surface.
// height(x, z) is exact and analytic; physics uses it directly and the meshes are sampled from it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PARKS } from './parks.js?v=16';
import { skyHorizon } from './skyline.js?v=16';
import { clamp, smooth, lerp, fbm, ridged, vnoise } from './util.js?v=16';

export const AREA = { x0: -1152, x1: 1152, z0: -256, z1: 2304 };
export const BOUNDS = { x0: -1080, x1: 1080, z0: -180, z1: 2240 };
const BLEND = 46; // metres over which a park's grooming blends into the natural slope
/** the snow on a chalet roof: its top is this far above the straight line from the eaves to the ridge (world.js builds to it) */
export const ROOF_T = 0.58;

// ------------------------------------------------------------------ the natural mountain
export function natural(x, z) {
  const t = clamp(z / 2000, 0, 1);
  let h;
  if (z < 0) h = 720 + z * 0.55;
  else if (z <= 2000) h = 720 * Math.pow(1 - t, 1.35);
  else h = -(z - 2000) * 0.025;
  // summit peak and shoulders
  h += 95 * Math.exp(-((x / 240) ** 2 + ((z + 40) / 170) ** 2));
  h += 60 * Math.exp(-(((x - 520) / 260) ** 2 + ((z - 250) / 260) ** 2));
  h += 45 * Math.exp(-(((x + 560) / 240) ** 2 + ((z - 380) / 300) ** 2));
  // the valley rises into side ridges
  const ax = Math.abs(x);
  h += 0.00008 * x * x * (1 - t * 0.6);
  h += 430 * smooth(640, 1250, ax) * (0.55 + 0.45 * ridged(x / 420, z / 520)) * (1.05 - t * 0.55);
  // gullies, rolls and small texture, quieter near the village
  const v = 1 - smooth(1850, 2050, z);
  h += (26 * fbm(x / 230, z / 300, 4) + 7 * fbm(x / 60, z / 70, 3)) * v;
  h += 30 * (ridged(x / 330 + 3.1, z / 420) - 0.45) * v * (0.4 + 0.6 * smooth(100, 500, ax));
  h += 1.2 * vnoise(x / 9, z / 9) * v;
  return h;
}

// ------------------------------------------------------------------ park profiles
for (const p of PARKS) {
  p.L = p.z1 - p.z0;
  const y0 = natural(p.cx, p.z0), y1 = natural(p.cx, p.z1);
  const s0 = -80, n = Math.ceil(p.L + 160);
  const A = new Float32Array(n + 1);
  let acc = 0;
  for (let i = 0; i <= n; i++) {
    const s = s0 + i;
    acc += smooth(6, 24, s) * (1 - smooth(p.L - 40, p.L - 12, s));
    A[i] = acc;
  }
  // the pistes roll: in every open stretch the hill first falls away, then eases off before the next jump or rail
  {
    const edges = [[-200, 24], [p.L - 30, p.L + 200]];
    for (const f of p.feats) edges.push([f.s - 26, f.s + (f.L || 0) + (f.gap || 0) + (f.len || 0) + (f.type === 'kick' || f.type === 'chalet' ? 46 : 8)]);
    if (p.pipe) edges.push([p.pipe.s0 - 40, p.pipe.s0 + p.pipe.len + 40]);
    edges.sort((a, b) => a[0] - b[0]);
    let end = edges[0][1];
    for (const [a, b] of edges.slice(1)) {
      const len = a - end;
      // adding this to the running total bends the profile but leaves both ends of the stretch where they were
      if (len > 34) for (let i = 0; i <= n; i++) { const t = (s0 + i - end) / len; if (t > 0 && t < 1) A[i] += Math.min(7, len * 0.055) * Math.sin(Math.PI * t) ** 2; }
      end = Math.max(end, b);
    }
  }
  const total = A[Math.round(p.L - s0)] || acc;
  p.prof = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) p.prof[i] = y0 - (y0 - y1) * (A[i] / total);
  p.profS0 = s0;
  p.y0 = y0; p.y1 = y1;
  p.grade = Math.atan((y0 - y1) / (p.L - 40)) * 180 / Math.PI;
  // pre-compute the shapes of the jumps
  for (const f of p.feats) {
    if (f.type === 'kick') {
      const th = f.theta * Math.PI / 180;
      f.R = f.L / Math.sin(th);
      f.hk = f.R * (1 - Math.cos(th));
      f.hd = f.hk * 0.9;
      f.tanr = Math.tan(f.rel * Math.PI / 180);
      f.landLen = f.hd / f.tanr;
      f.Wd = f.W + 6;
      f.side = Math.max(2, f.hd * 1.5);
      f.end = f.s + f.L + f.gap + f.landLen + 5;
    } else if (f.type === 'rail' || f.type === 'box') {
      f.end = f.s + f.len;
    } else if (f.type === 'chalet') {
      // the snow kicker: its lip stands a little above the ridge so the rider clears the gable
      const th = f.theta * Math.PI / 180;
      f.ridge0 = f.he0 + ROOF_T + f.rise;            // ridge above the snow at the uphill gable
      f.hk = f.ridge0 + (f.gap ? 0.5 : 0.3);
      f.R = f.hk / (1 - Math.cos(th));
      f.L = f.R * Math.sin(th);
      f.W = f.w + 1.6;                                // kicker width: covers the gable and the eaves
      f.hs = f.s + f.L + f.gap;                       // the uphill gable
      f.yEave = profile(p, f.hs) + f.he0;           // the house is level
      f.yRidge = f.yEave + ROOF_T + f.rise;
      f.yBase = profile(p, f.hs + f.len);           // the snow at the downhill gable
      // the drift below the downhill gable: the landing
      f.hd = Math.min(2.4, (f.yEave - f.yBase) * 0.7);
      f.tanr = Math.tan(f.rel * Math.PI / 180);
      f.landLen = f.hd / f.tanr;
      f.Wd = f.w + 2; f.side = 2.5;
      f.end = f.hs + f.len + f.landLen + 4;
    }
  }
  buildBends(p);
  p.jumps = p.feats.filter(f => f.type === 'kick' || f.type === 'chalet').length;
  p.rails = p.feats.filter(f => f.type === 'rail' || f.type === 'box').length;
}

// ------------------------------------------------------------------ winding centre lines
// The run swings left and right in the open stretches between features. Jumps, rails and the pipe sit on
// straight stretches, so their shapes stay exact; the centre line only moves sideways in between.
function buildBends(p) {
  const busy = [[-200, 26], [p.L - 30, p.L + 200]];
  for (const f of p.feats) {
    if (f.type === 'kick' || f.type === 'chalet') busy.push([f.s - 24, f.end]);
    else busy.push([f.s - (f.ramp || 3) - 4, f.end + 3]);
  }
  if (p.pipe) busy.push([p.pipe.s0 - 30, p.pipe.s0 + p.pipe.len + 26]);
  busy.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const b of busy) { const m = merged[merged.length - 1]; if (m && b[0] <= m[1]) m[1] = Math.max(m[1], b[1]); else merged.push([...b]); }
  p.bends = [];
  let off = 0, sign = (p.cx > 0 ? -1 : 1);
  const A = p.wind || 22;
  for (let i = 0; i < merged.length - 1; i++) {
    const a = merged[i][1], b = merged[i + 1][0], len = b - a;
    if (len < 14) continue;
    const want = sign * A;
    const k = p.windK || 0.3;
    const dx = clamp(want - off, -k * len, k * len);
    if (Math.abs(dx) < 2) continue;
    p.bends.push({ a, b, dx, from: off });
    off += dx; sign = -sign;
  }
  p.offMin = Math.min(0, ...p.bends.map(b => b.from + Math.min(0, b.dx)));
  p.offMax = Math.max(0, ...p.bends.map(b => b.from + Math.max(0, b.dx)));
}
/** sideways offset of a park's centre line at s metres down it */
export function offAt(p, s) {
  let o = 0;
  for (const b of p.bends) { if (s <= b.a) break; o += b.dx * smooth(b.a, b.b, s); }
  return o;
}
/** world x of a park's centre line at world z */
export function centerX(p, z) { return p.cx + offAt(p, z - p.z0); }

export function profile(p, s) {
  const u = s - p.profS0;
  if (u <= 0) return p.prof[0];
  const i = Math.floor(u);
  if (i >= p.prof.length - 1) return p.prof[p.prof.length - 1];
  const f = u - i;
  return p.prof[i] * (1 - f) + p.prof[i + 1] * f;
}

const sq = (x, k) => (x <= -k ? 0 : x >= k ? x : (x + k) * (x + k) / (4 * k)); // smooth max(x, 0)

/** height of a kicker's riding surface above the base line (0 outside) */
export function kickerHeight(f, s, d) {
  const u = s - f.s;
  if (u < 0 || u > f.L) return 0;
  const dd = Math.abs(d - f.d);
  const sw = Math.max(1, f.hk * 0.7);
  if (dd > f.W / 2 + sw) return 0;
  const k = f.R - Math.sqrt(Math.max(0, f.R * f.R - u * u));
  const lat = 1 - smooth(f.W / 2, f.W / 2 + sw, dd);
  return k * lat;
}

/** the snow table behind a kicker: deck, knuckle and landing */
function tableHeight(f, s, d) {
  const u = s - (f.s + f.L);
  if (u < -1.6 || u > f.gap + f.landLen + 4) return 0;
  const dd = Math.abs(d - f.d);
  if (dd > f.Wd / 2 + f.side) return 0;
  const lat = 1 - smooth(f.Wd / 2, f.Wd / 2 + f.side, dd);
  let h;
  if (u < 0) h = f.hd * smooth(-1.6, 0, u);
  else {
    const x = u - f.gap;
    h = f.hd - f.tanr * sq(x, 1.6);
    h = sq(h, 0.9);
  }
  return h * lat;
}

/** small snow ramp up to the start of a rail or box */
function rampHeight(f, s, d) {
  const u = s - (f.s - f.ramp);
  if (u < 0 || u > f.ramp) return 0;
  const hw = f.type === 'box' ? 0.75 : 0.6;
  const dd = Math.abs(d - f.d);
  if (dd > hw + 0.5) return 0;
  return (f.h - 0.04) * (u / f.ramp) * (1 - smooth(hw, hw + 0.5, dd));
}

function pipeDepth(pp, s, d) {
  const m = smooth(pp.s0 - 22, pp.s0, s) * (1 - smooth(pp.s0 + pp.len, pp.s0 + pp.len + 22, s));
  if (m <= 0) return 0;
  const t = Math.abs(d) - pp.F / 2;
  let c;
  const xa = pp.R * Math.sin(88 * Math.PI / 180);
  if (t <= 0) c = 0;
  else if (t < xa) c = pp.R - Math.sqrt(pp.R * pp.R - t * t);
  else {
    const ca = pp.R * (1 - Math.cos(88 * Math.PI / 180));
    c = Math.min(pp.H, ca + (t - xa) * 28.6);
  }
  return m * (pp.H - c);
}

/** top of the snow on a chalet's roof (world y), dd metres across from its ridge; walls at dd = w / 2 */
export function roofTop(f, dd) { return f.yEave + ROOF_T + f.rise * (1 - dd / (f.w / 2)); }

/** the drift below a chalet's downhill gable, above the base line */
function driftHeight(f, s, d) {
  const u = s - (f.hs + f.len);
  if (u < -0.4 || u > f.landLen + 3) return 0;
  const dd = Math.abs(d - f.d);
  if (dd > f.Wd / 2 + f.side) return 0;
  const lat = 1 - smooth(f.Wd / 2, f.Wd / 2 + f.side, dd);
  return sq(f.hd - f.tanr * sq(u, 1.2), 0.8) * lat;
}

/** park surface (base + features) at park coordinates */
export function parkSurface(p, s, d, withKickers = true) {
  let h = profile(p, s);
  let add = 0;
  for (const f of p.feats) {
    if (s < f.s - 4 || s > (f.end || f.s + 40)) continue;
    if (f.type === 'kick') {
      const t = tableHeight(f, s, d);
      const k = withKickers ? kickerHeight(f, s, d) : 0;
      add += Math.max(t, k);
    } else if (f.type === 'chalet') {
      // the kicker and the roof are their own meshes; the landing drift is part of the snow
      let k = driftHeight(f, s, d);
      if (withKickers) {
        k = Math.max(k, kickerHeight(f, s, d));
        const u = s - f.hs, dd = Math.abs(d - f.d);
        if (u >= 0 && u <= f.len && dd <= f.w / 2) k = Math.max(k, roofTop(f, dd) - h);
      }
      add += k;
    } else {
      add += rampHeight(f, s, d);
    }
  }
  if (p.pipe) h -= pipeDepth(p.pipe, s, d);
  return h + add;
}

/** which park (if any) influences this spot, with its blend weight */
export function parkAt(x, z) {
  for (const p of PARKS) {
    if (z < p.z0 - 34 || z > p.z1 + 44) continue;
    if (x < p.cx + p.offMin - p.hw - BLEND || x > p.cx + p.offMax + p.hw + BLEND) continue;
    const d = x - centerX(p, z);
    if (Math.abs(d) > p.hw + BLEND) continue;
    const wz = smooth(p.z0 - 34, p.z0 - 4, z) * (1 - smooth(p.z1 + 4, p.z1 + 44, z));
    const wx = 1 - smooth(p.hw, p.hw + BLEND, Math.abs(d));
    return { p, s: z - p.z0, d, w: wx * wz };
  }
  return null;
}

// ------------------------------------------------------------------ run fences
// Safety netting along both sides of every run, FENCE metres outside the groomed width, from just below the start to the finish area.
export const FENCE = 4;
export const fenceSpan = p => [p.z0 + 6, p.z1 - 24]; // open at the finish so you can skate to the lift
/** the run whose fence line is near (x, z), with the signed offset from its centre line and the fence's offset */
export function fenceAt(x, z) {
  for (const p of PARKS) {
    const [a, b] = fenceSpan(p);
    if (z < a || z > b) continue;
    const d = x - centerX(p, z), L = p.hw + FENCE;
    if (Math.abs(d) < L + 6) return { p, d, L };
  }
  return null;
}

export function height(x, z, withKickers = true) {
  const n = natural(x, z);
  const pa = parkAt(x, z);
  if (!pa || pa.w <= 0) return n;
  const ps = parkSurface(pa.p, pa.s, pa.d, withKickers);
  if (pa.w >= 1) return ps;
  return n + (ps - n) * pa.w;
}

const _n = new THREE.Vector3();
export function normalAt(x, z, out = _n, e = 0.08) {
  const hx = height(x + e, z) - height(x - e, z);
  const hz = height(x, z + e) - height(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

/** every rail and box on the mountain as a world-space segment (chalet ridges are 'roof' rails) */
export function allRails() {
  const out = [];
  for (const p of PARKS) for (const f of p.feats) {
    if (f.type === 'chalet') {
      const x = centerX(p, p.z0 + f.hs) + f.d;
      const a = new THREE.Vector3(x, f.yRidge + 0.04, p.z0 + f.hs + 0.3);
      const b = new THREE.Vector3(x, f.yRidge + 0.04, p.z0 + f.hs + f.len + 0.7);
      out.push({ a, b, type: 'roof', park: p, f, dir: b.clone().sub(a).normalize(), len: a.distanceTo(b) });
      continue;
    }
    if (f.type !== 'rail' && f.type !== 'box') continue;
    const x = centerX(p, p.z0 + f.s) + f.d;
    const a = new THREE.Vector3(x, profile(p, f.s) + f.h, p.z0 + f.s);
    const b = new THREE.Vector3(x, profile(p, f.s + f.len) + f.h, p.z0 + f.s + f.len);
    out.push({ a, b, type: f.type, park: p, f, dir: b.clone().sub(a).normalize(), len: a.distanceTo(b) });
  }
  return out;
}

// ------------------------------------------------------------------ snow material
/** past the resort the valley floor sinks into a sea of haze, the same haze the photographed ranges stand in */
export const MIST_GLSL = p => `{ float mist = smoothstep(1900.0, 3300.0, length(${p}.xz - vec2(0.0, 1024.0))); gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(uMist, 1.0)).rgb, mist); }`;
const SNOW_GLSL = /* glsl */`
float fh21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fvn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(fh21(i), fh21(i+vec2(1.0,0.0)), u.x), mix(fh21(i+vec2(0.0,1.0)), fh21(i+vec2(1.0,1.0)), u.x), u.y); }
float fsn(vec2 q){ return fvn(q*0.9)*0.5 + fvn(q*2.7)*0.3 + fvn(q*7.9)*0.2; }
`;

// photo textures (made with Higgsfield): groomed corduroy snow and Icelandic basalt, tiled in world space
const TEX = {};
/** 0 by day, 1 at night: floodlights on the groomed runs (set by the weather/time system) */
export const FLOOD = { value: 0 };
/** shadows of the whole forest, painted into one map when the trees are planted (world.js): red = shade on the sunny side
 * of nothing, i.e. a tree's cast shadow; green = the dim ground under the branches. Real shadow maps only reach a short way
 * round the rider, so this carries the long tree shadows across the pistes all the way down the mountain. */
const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
export const SHADE = { map: { value: blank }, k: { value: 1 }, c: { value: new THREE.Vector3(0, 1e6, 0) }, r: { value: 0 } };
export const texturesReady = (() => {
  const L = new THREE.TextureLoader();
  const one = (k, url, srgb = true) => L.loadAsync(url).then(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = k === 'cord' ? 16 : 4; TEX[k] = t; })
    .catch(() => { const t = new THREE.DataTexture(new Uint8Array(srgb ? [224, 224, 224, 255] : [128, 128, 255, 255]), 1, 1); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; TEX[k] = t; });
  return Promise.all([one('cord', 'tex/cord.jpg?v=16'), one('rock', 'tex/rock.jpg?v=16'), one('powder', 'tex/powder.jpg?v=16'), one('snowN', 'tex/powder_n.jpg?v=16', false), one('rockN', 'tex/rock_n.jpg?v=16', false)]);
})();

const SNOW_MEAN_GLSL = '#define SNOW_MEAN 0.79\n';
export function makeSnowMaterial(opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.cordTex = { value: TEX.cord };
    sh.uniforms.shadeTex = SHADE.map; sh.uniforms.shadeK = SHADE.k; sh.uniforms.shadeC = SHADE.c; sh.uniforms.shadeR = SHADE.r;
    sh.uniforms.rockTex = { value: TEX.rock };
    sh.uniforms.snowN = { value: TEX.snowN };
    sh.uniforms.powderTex = { value: TEX.powder };
    sh.uniforms.rockN = { value: TEX.rockN };
    sh.uniforms.uFlood = FLOOD; sh.uniforms.uMist = { value: skyHorizon };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 groom;\nvarying float vGroom;\nvarying float vLane;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvGroom = groom.x;\nvLane = groom.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', SNOW_MEAN_GLSL + '#include <common>\nuniform float uFlood;\nuniform sampler2D cordTex;\nuniform sampler2D shadeTex;\nuniform float shadeK, shadeR;\nuniform vec3 uMist;\nuniform vec3 shadeC;\nuniform sampler2D rockTex;\nuniform sampler2D snowN;\nuniform sampler2D powderTex;\nuniform sampler2D rockN;\nvarying float vGroom;\nvarying float vLane;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nfloat gRock;\nfloat gPiste;\n' + SNOW_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float slope = 1.0 - normalize(vWNrm).y;
          float n1 = fvn(vWPos.xz * 0.07) * 0.6 + fvn(vWPos.xz * 0.45) * 0.4;
          gRock = smoothstep(0.3, 0.42, slope + (n1 - 0.5) * 0.22) * (1.0 - smoothstep(0.15, 0.5, vGroom));
          float dist0 = length(cameraPosition - vWPos);
          // wind-packed snow: broad brightness changes, a touch bluer in hollows
          float drift = fvn(vWPos.xz * 0.012 + 11.0);
          vec3 snow = mix(vec3(0.88, 0.91, 0.96), vec3(0.95, 0.96, 0.98), drift * 0.7 + n1 * 0.3);
          // layered basalt: dark bands following the contours, lighter weathered faces, snow caught on ledges
          float band = fvn(vec2(vWPos.y * 0.45, (vWPos.x + vWPos.z) * 0.02));
          float face = fvn(vWPos.xz * 0.11 + vec2(vWPos.y * 0.05));
          vec3 rockC = mix(vec3(0.075, 0.072, 0.08), vec3(0.2, 0.19, 0.2), face * 0.7 + band * 0.3);
          rockC *= 0.8 + 0.35 * smoothstep(0.35, 0.65, band);
          float ledge = smoothstep(0.58, 0.72, fvn(vec2(vWPos.y * 0.9, (vWPos.x - vWPos.z) * 0.05) + 3.0));
          float far = smoothstep(150.0, 900.0, dist0);
          float caught = mix(ledge * (1.0 - smoothstep(0.42, 0.72, slope)), 0.35 * (1.0 - smoothstep(0.42, 0.72, slope)), far);
          // photo basalt up close, projected on the face's side, fading to the painted bands far away
          vec3 nn = normalize(vWNrm);
          vec3 rockT = rockC;
          if (gRock > 0.01) {
            vec3 tw = pow(abs(nn), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
            rockT = texture2D(rockTex, vWPos.zy / 16.0).rgb * tw.x + texture2D(rockTex, vWPos.xz / 16.0).rgb * tw.y + texture2D(rockTex, vWPos.xy / 16.0).rgb * tw.z;
          }
          rockT = mix(vec3(dot(rockT, vec3(0.333))), rockT, 0.45) * 0.6; // darker, colder basalt
          rockC = mix(rockC, rockT, 0.8 * (1.0 - smoothstep(250.0, 900.0, dist0)));
          rockC = mix(rockC, snow * 0.92, caught * 0.6);
          // the groomed piste: photographed corduroy whose ridges follow the run's bends, in 5.6 m wide groomer passes
          // with a soft seam between them. Off the piste: wind-worn powder.
          gPiste = smoothstep(0.9, 0.97, vGroom + (fvn(vWPos.xz * 0.7) - 0.5) * 0.05) * (1.0 - 0.85 * smoothstep(0.12, 0.3, slope));
          float sWild = dot(texture2D(powderTex, mat2(0.6, -0.8, 0.8, 0.6) * vWPos.xz / 5.0).rgb, vec3(0.333)) / SNOW_MEAN;
          snow *= mix(1.0, sWild, 0.3 * (1.0 - gPiste) * (1.0 - smoothstep(30.0, 200.0, dist0)));
          if (gPiste > 0.01) {
            float laneW = vLane / 5.6, pass = floor(laneW), pf = fract(laneW);
            float ph = fh21(vec2(pass, 3.7));
            vec2 cuv = vec2(-vLane / 2.0 + ph, vWPos.z / 3.4 + ph * 7.0);
            vec3 cordC = texture2D(cordTex, cuv).rgb / 0.61;
            float worn = smoothstep(0.42, 0.78, fvn(vec2(vLane * 0.35, vWPos.z * 0.05) + 5.0)); // skied-off patches
            float keep = mix(1.0, 0.35, worn);
            float fadeC = 1.0 - smoothstep(60.0, 260.0, dist0);
            snow *= mix(vec3(1.0), cordC, 0.62 * keep * gPiste * fadeC);
            snow *= 1.0 + gPiste * ((ph - 0.5) * 0.05 - 0.10 * (1.0 - smoothstep(0.0, 0.035, min(pf, 1.0 - pf))));
          }
          // beyond the resort the ground is forest: dark spruce broken by snowy clearings, blurring to one tone far away
          vec2 ot = max(vec2(-1152.0, -256.0) - vWPos.xz, vWPos.xz - vec2(1152.0, 2304.0));
          float outer = smoothstep(-20.0, 60.0, max(ot.x, ot.y)) * (1.0 - smoothstep(380.0, 620.0, vWPos.y));
          if (outer > 0.0) {
            float stand = smoothstep(0.34, 0.56, fvn(vWPos.xz * 0.0045 + 2.0) * 0.65 + fvn(vWPos.xz * 0.017) * 0.35);
            float crowns = mix(smoothstep(0.25, 0.7, fvn(vWPos.xz * 0.16)), 0.92, smoothstep(300.0, 1100.0, dist0));
            snow = mix(snow, vec3(0.085, 0.115, 0.125), outer * (0.35 + 0.65 * stand) * crowns * 0.95);
          }
          diffuseColor.rgb = mix(snow, rockC, gRock);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 q = vWPos.xz;
          float e = 0.12;
          float gx = fsn(q + vec2(e, 0.0)) - fsn(q - vec2(e, 0.0));
          float gz = fsn(q + vec2(0.0, e)) - fsn(q - vec2(0.0, e));
          float dist = length(cameraPosition - vWPos);
          float near = 1.0 - smoothstep(20.0, 140.0, dist);
          float k = mix(0.35, 0.9, gRock) * (0.35 + 0.65 * near);
          k *= mix(1.0, 0.45, gPiste);
          vec3 dN = vec3(-gx * k, 0.0, -gz * k);
          // photo detail from the Higgsfield snow and basalt: crystals and wind ripples up close, cracks in the rock faces
          vec2 sn = texture2D(snowN, vWPos.xz / 3.2).xy * 2.0 - 1.0;
          vec2 sn2 = texture2D(snowN, mat2(0.6, -0.8, 0.8, 0.6) * vWPos.xz / 0.9).xy * 2.0 - 1.0;
          float nearN = 1.0 - smoothstep(6.0, 60.0, dist);
          dN += vec3(sn.x + 0.6 * sn2.x, 0.0, -(sn.y + 0.6 * sn2.y)) * mix(0.42, 0.14, gPiste) * nearN * (1.0 - gRock);
          if (gRock > 0.01) {
            vec3 an = abs(normalize(vWNrm)); an = pow(an, vec3(4.0)); an /= (an.x + an.y + an.z);
            vec2 rx = texture2D(rockN, vWPos.zy / 16.0).xy * 2.0 - 1.0, ry = texture2D(rockN, vWPos.xz / 16.0).xy * 2.0 - 1.0, rz = texture2D(rockN, vWPos.xy / 16.0).xy * 2.0 - 1.0;
            vec3 rn = vec3(0.0, rx.y, rx.x) * an.x + vec3(ry.x, 0.0, ry.y) * an.y + vec3(rz.x, rz.y, 0.0) * an.z;
            dN += rn * 1.1 * gRock * (1.0 - smoothstep(60.0, 500.0, dist));
          }
          normal = normalize(normal + mat3(viewMatrix) * dN);
        }`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
        ${MIST_GLSL('vWPos')}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec2 suv = (vWPos.xz - vec2(${AREA.x0.toFixed(1)}, ${AREA.z0.toFixed(1)})) / vec2(${(AREA.x1 - AREA.x0).toFixed(1)}, ${(AREA.z1 - AREA.z0).toFixed(1)});
          if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
            vec2 sh2 = texture2D(shadeTex, suv).rg;
            float past = shadeR <= 0.0 ? 1.0 : smoothstep(shadeR * 0.8, shadeR * 0.97, length(vWPos.xz - shadeC.xz));
            reflectedLight.directDiffuse *= 1.0 - 0.88 * sh2.r * shadeK * past;
            reflectedLight.indirectDiffuse *= 1.0 - 0.45 * sh2.g;
          }
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 V = normalize(cameraPosition - vWPos);
          vec2 cell = floor(vWPos.xz * 26.0 + V.xz * 3.0);
          float r = fh21(cell);
          float dist = length(cameraPosition - vWPos);
          float sp = step(0.9965, r) * (1.0 - gRock) * (1.0 - smoothstep(5.0, 28.0, dist));
          totalEmissiveRadiance += vec3(0.9, 0.95, 1.0) * sp * 1.3;
          // floodlights: warm pools of light down the runs from masts every 40 m
          if (uFlood > 0.001) {
            float pool = 0.5 + 0.5 * cos(vWPos.z * 0.15708);
            float lit = smoothstep(0.05, 0.6, vGroom) * (0.1 + 0.32 * pool * pool) * (1.0 - smoothstep(250.0, 1400.0, dist));
            totalEmissiveRadiance += vec3(1.0, 0.85, 0.62) * uFlood * lit * (0.6 + 0.4 * diffuseColor.r);
          }
        }`);
  };
  mat.customProgramCacheKey = () => 'fonn-snow';
  return mat;
}

// ------------------------------------------------------------------ meshes
function gridGeometry(x0, z0, size, step, skip, skirt, fn, groomFn) {
  const n = Math.round(size / step);
  const verts = (n + 1) * (n + 1);
  const pos = new Float32Array(verts * 3);
  const groom = new Float32Array(verts * 2);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const k = j * (n + 1) + i;
    const x = x0 + i * step, z = z0 + j * step;
    pos[k * 3] = x; pos[k * 3 + 1] = fn(x, z); pos[k * 3 + 2] = z;
    if (groomFn) { const gr = groomFn(x, z); groom[k * 2] = gr[0]; groom[k * 2 + 1] = gr[1]; }
  }
  const idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (skip && skip(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step)) continue;
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  let P = pos, G = groom;
  if (skirt) {
    // a short curtain down from the edge hides cracks against neighbouring meshes of another resolution
    const edge = [];
    for (let i = 0; i <= n; i++) edge.push(i);
    for (let j = 1; j <= n; j++) edge.push(j * (n + 1) + n);
    for (let i = n - 1; i >= 0; i--) edge.push(n * (n + 1) + i);
    for (let j = n - 1; j >= 1; j--) edge.push(j * (n + 1));
    edge.push(0);
    const extra = edge.length;
    P = new Float32Array((verts + extra) * 3); P.set(pos);
    G = new Float32Array((verts + extra) * 2); G.set(groom);
    edge.forEach((v, i) => {
      P[(verts + i) * 3] = pos[v * 3]; P[(verts + i) * 3 + 1] = pos[v * 3 + 1] - skirt; P[(verts + i) * 3 + 2] = pos[v * 3 + 2];
      G[(verts + i) * 2] = groom[v * 2]; G[(verts + i) * 2 + 1] = groom[v * 2 + 1];
    });
    for (let i = 0; i < extra - 1; i++) {
      const a = edge[i], b = edge[i + 1], c = verts + i, d = verts + i + 1;
      idx.push(a, b, c, b, d, c, a, c, b, b, c, d); // both sides
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('groom', new THREE.BufferAttribute(G, 2));
  g.setIndex(idx);
  // normals from the exact height function (sharper than averaged triangle normals)
  const nrm = new Float32Array(P.length);
  const v = new THREE.Vector3();
  for (let k = 0; k < P.length / 3; k++) {
    const x = P[k * 3], z = P[k * 3 + 2];
    const e = Math.max(0.05, step * 0.5);
    const hx = fn(x + e, z) - fn(x - e, z), hz = fn(x, z + e) - fn(x, z - e);
    v.set(-hx, 2 * e, -hz).normalize();
    nrm[k * 3] = v.x; nrm[k * 3 + 1] = v.y; nrm[k * 3 + 2] = v.z;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

// how groomed the snow is here, and how far across the run (the groomer's lines follow the run's bends)
const groomAt = (x, z) => { const pa = parkAt(x, z); return pa ? [pa.w, pa.d] : [0, x]; };
const meshHeight = (x, z) => height(x, z, false);

// The ground mesh near the camera, as built: which 64 m cells are fine and at what step, and the coarse step elsewhere.
let MESH = null;
/** height of the snow as it is drawn near the camera (the mesh is flat between its grid points, so it sits a little
 * below the exact surface over knuckles and crests). Kickers are their own fine meshes, so they use the exact shape.
 * Anything laid on the snow, like ski tracks, should use this so it never hovers over the drawn ground. */
export function snowY(x, z) {
  const exact = height(x, z, true), ground = meshHeight(x, z);
  if (!MESH) return exact;
  const st = MESH.fine.get(Math.floor((x - AREA.x0) / 64) + ',' + Math.floor((z - AREA.z0) / 64));
  const step = st ? (MESH.low ? st * 2 : st) : MESH.coarse;
  const fx = (x - AREA.x0) / step, fz = (z - AREA.z0) / step;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const X = AREA.x0 + i * step, Z = AREA.z0 + j * step;
  // same split as gridGeometry: triangles (a, c, b) and (b, c, d)
  const ha = meshHeight(X, Z), hb = meshHeight(X + step, Z), hc = meshHeight(X, Z + step);
  const tri = u + v <= 1 ? ha + u * (hb - ha) + v * (hc - ha) : (() => { const hd = meshHeight(X + step, Z + step); return hd + (1 - u) * (hc - hd) + (1 - v) * (hb - hd); })();
  return tri + Math.max(0, exact - ground);
}

/** 64 m cells that need fine detail, with the step they need */
function fineCells() {
  const cells = new Map();
  for (const p of PARKS) {
    const x0 = Math.floor((p.cx + p.offMin - p.hw - 10 - AREA.x0) / 64), x1 = Math.floor((p.cx + p.offMax + p.hw + 10 - AREA.x0) / 64);
    const z0 = Math.floor((p.z0 - 30 - AREA.z0) / 64), z1 = Math.floor((p.z1 + 30 - AREA.z0) / 64);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      let step = 1;
      if (p.pipe) {
        const zz0 = AREA.z0 + j * 64, zz1 = zz0 + 64;
        if (zz1 > p.z0 + p.pipe.s0 - 30 && zz0 < p.z0 + p.pipe.s0 + p.pipe.len + 30) step = 0.5;
      }
      const key = i + ',' + j;
      cells.set(key, Math.min(step, cells.get(key) || 9));
    }
  }
  return cells;
}

/** build the whole mountain; onProgress(0..1). Yields to the browser between chunks.
 * Draw calls are what hurt tablets most, so the coarse ground is merged into big blocks, and the detailed park cells
 * only show near the camera; farther away each block of park cells is one merged, lighter mesh. Call lod(cameraPos) often. */
export async function buildTerrain(scene, quality, onProgress = () => {}) {
  const mat = makeSnowMaterial();
  const group = new THREE.Group();
  const fine = fineCells();
  const inFine = (x, z) => fine.has(Math.floor((x - AREA.x0) / 64) + ',' + Math.floor((z - AREA.z0) / 64));
  const CH = 256, BLOCK = 768;
  const coarse = quality === 'low' ? 8 : 4;
  const LODR = { low: 170, medium: 280, high: 420, ultra: 650 }[quality] || 420; // metres of full detail around the camera
  MESH = { fine, low: quality === 'low', coarse };
  const blockOf = (x, z) => Math.floor((x - AREA.x0) / BLOCK) + ',' + Math.floor((z - AREA.z0) / BLOCK);
  const jobs = [];
  for (let x = AREA.x0; x < AREA.x1; x += CH) for (let z = AREA.z0; z < AREA.z1; z += CH) jobs.push({ k: 'c', x, z });
  for (const [key, step] of fine) {
    const [i, j] = key.split(',').map(Number);
    jobs.push({ k: 'f', x: AREA.x0 + i * 64, z: AREA.z0 + j * 64, step: quality === 'low' ? step * 2 : step });
  }
  jobs.push({ k: 'o' });
  const mesh = g => { const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); return m; };
  const coarseG = new Map(), blocks = new Map(), cells = [];
  let done = 0, last = performance.now();
  for (const j of jobs) {
    if (j.k === 'c') {
      const b = blockOf(j.x, j.z);
      if (!coarseG.has(b)) coarseG.set(b, []);
      coarseG.get(b).push(gridGeometry(j.x, j.z, CH, coarse, inFine, 2, meshHeight, groomAt));
    } else if (j.k === 'f') {
      const hi = mesh(gridGeometry(j.x, j.z, 64, j.step, null, 1.2, meshHeight, groomAt));
      const loGeo = gridGeometry(j.x, j.z, 64, 4, null, 1.6, meshHeight, groomAt);
      const lo = mesh(loGeo);
      const b = blockOf(j.x, j.z);
      if (!blocks.has(b)) blocks.set(b, { geos: [], cells: [], m: null });
      blocks.get(b).geos.push(loGeo);
      const c = { x: j.x + 32, z: j.z + 32, hi, lo };
      hi.visible = lo.visible = false;
      blocks.get(b).cells.push(c); cells.push(c);
    } else mesh(outerGeometry());
    done++;
    if (performance.now() - last > 40) { onProgress(done / jobs.length); await new Promise(r => setTimeout(r, 0)); last = performance.now(); }
  }
  for (const list of coarseG.values()) { mesh(mergeGeometries(list)); list.forEach(g => g.dispose()); }
  for (const B of blocks.values()) { B.m = mesh(mergeGeometries(B.geos)); B.geos = null; }
  onProgress(1);
  scene.add(group);
  const lod = cam => {
    for (const B of blocks.values()) {
      let near = false;
      for (const c of B.cells) { c.d = Math.hypot(c.x - cam.x, c.z - cam.z) - 45; if (c.d < LODR) near = true; }
      B.m.visible = !near;
      for (const c of B.cells) { c.hi.visible = near && c.d < LODR; c.lo.visible = near && c.d >= LODR; }
    }
  };
  return { group, mat, lod, lodR: LODR };
}

/** the far ground all around, at low detail */
const OUT = { x0: -5200, z0: -4200, size: 10400, step: 80 };
const far = (x, z) => {
    const inside = x > AREA.x0 && x < AREA.x1 && z > AREA.z0 && z < AREA.z1;
    if (inside) return natural(x, z) - 4;
    const r = Math.hypot(x / 1.1, (z - 1000) / 1.4);
    let h = natural(clamp(x, -2400, 2400), clamp(z, -1500, 3000));
    h += 380 * smooth(1300, 2400, r) * (0.5 + 0.5 * ridged(x / 700, z / 700, 5));
    if (z > 2300 && Math.abs(x) < 1600) h = Math.min(h, natural(x, z) + 120 * smooth(2600, 4200, z) * ridged(x / 700, z / 700, 4));
    // past the foothills the ground sinks away under the photographed ranges (world.js), which make the skyline
    const rr = Math.hypot(x, z - 1024);
    return lerp(h, -80, smooth(2050, 2900, rr));
};
/** height of that far ground as drawn (flat between its grid points), so trees out there stand on it */
export function outerY(x, z) {
  const u = (x - OUT.x0) / OUT.step, v = (z - OUT.z0) / OUT.step, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const X = OUT.x0 + i * OUT.step, Z = OUT.z0 + j * OUT.step, S = OUT.step;
  const hb = far(X + S, Z), hc = far(X, Z + S);
  if (fu + fv <= 1) { const ha = far(X, Z); return ha + fu * (hb - ha) + fv * (hc - ha); }
  const hd = far(X + S, Z + S); return hd + (1 - fu) * (hc - hd) + (1 - fv) * (hb - hd);
}
function outerGeometry() {
  const { x0, z0, size, step } = OUT;
  return gridGeometry(x0, z0, size, step, (x, z) => (x > AREA.x0 + 40 && x < AREA.x1 - 40 && z > AREA.z0 + 40 && z < AREA.z1 - 40) || Math.hypot(x, z - 1024) > 3500, 0, far, null);
}

// ------------------------------------------------------------------ jump design speeds
// For every kicker: the take-off speed that puts a rider (with a normal pop) a third of the way down the landing.
// The rider physics uses it as a gentle speed check on the run-in, the way real riders scrub speed.
function flight(p, f, v, pop = 2.2) {
  const sl = f.s + f.L;
  const z0 = p.z0 + sl, x = centerX(p, p.z0 + f.s) + f.d;
  const y0 = profile(p, sl) + f.hk;
  const a = Math.atan2(profile(p, sl - 1) - profile(p, sl + 1), 2); // base slope, positive downhill
  const th = f.theta * Math.PI / 180 - a; // take-off angle above horizontal
  let vz = v * Math.cos(th), vy = v * Math.sin(th);
  // a normal pop off the lip
  vz += -Math.sin(th) * pop; vy += Math.cos(th) * pop;
  let z = z0, y = y0;
  for (let i = 0; i < 1200; i++) {
    const sp = Math.hypot(vz, vy), k = 0.0045 * sp;
    vz -= vz * k * 0.01; vy -= (9.81 + vy * k) * 0.01;
    z += vz * 0.01; y += vy * 0.01;
    if (i > 5 && y <= height(x, z)) return z - p.z0;
  }
  return 1e9;
}
function solveSpeed(p, f) {
  // a kicker wants you a third of the way down its landing with a normal pop; a chalet wants you rolling off the lip
  // (no pop) to come down near the middle of its ridge, so a pop sends you farther along it or right over the house
  const ch = f.type === 'chalet';
  const target = ch ? f.hs + f.len * 0.45 : f.s + f.L + f.gap + f.landLen * 0.38;
  let lo = 4, hi = 40;
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (flight(p, f, m, ch ? 0 : 2.2) < target) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
// (table gaps in parks.js were sized with this so each jump wants a natural speed for its size)
for (const p of PARKS) for (const f of p.feats) if (f.type === 'kick' || f.type === 'chalet') f.vDesign = solveSpeed(p, f);

// ------------------------------------------------------------------ chalets in the runs
// their footprints, for the walls: below the roof inside one of these is solid house
export const HOUSES = [];
for (const p of PARKS) for (const f of p.feats) if (f.type === 'chalet') {
  const x = centerX(p, p.z0 + f.hs) + f.d;
  HOUSES.push({ p, f, x, x0: x - f.w / 2, x1: x + f.w / 2, z0: p.z0 + f.hs, z1: p.z0 + f.hs + f.len });
}
/** the chalet whose walls stand at (x, z) (m: a margin round them), with the roof's height there, or null */
export function houseAt(x, z, m = 0) {
  for (const h of HOUSES) {
    if (x < h.x0 - m || x > h.x1 + m || z < h.z0 - m || z > h.z1 + m) continue;
    return { h, roof: roofTop(h.f, Math.min(h.f.w / 2, Math.abs(x - h.x))) };
  }
  return null;
}

/** the jump ahead of a rider on a park's line, if it is close */
export function jumpAhead(x, z) {
  const pa = parkAt(x, z);
  if (!pa || pa.w < 0.5) return null;
  for (const f of pa.p.feats) {
    if (f.type !== 'kick' && f.type !== 'chalet') continue;
    const u = pa.s - f.s;
    if (u > -55 && u < f.L && Math.abs(pa.d - f.d) < f.W / 2 + 3) return { f, u, p: pa.p };
  }
  return null;
}

/** in the superpipe: which wall a rider is over (+1 / -1), with the pipe's park, or null */
export function pipeWall(x, z) {
  for (const p of PARKS) {
    const pp = p.pipe;
    if (!pp) continue;
    const s = z - p.z0, d = x - centerX(p, z);
    if (s < pp.s0 || s > pp.s0 + pp.len) continue;
    const edge = pp.F / 2 + pp.R;
    if (Math.abs(d) > edge - 1.2 && Math.abs(d) < edge + 1.5) return { side: Math.sign(d), p, edge, d };
  }
  return null;
}
