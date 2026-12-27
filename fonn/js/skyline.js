// The photoreal distance: a clear alpine sky and, round the whole horizon, photographed-looking ranges (made with
// Higgsfield, tex/peaks0-2.webp, cut out along their skylines). They sit on a cylinder that travels with the camera, so
// they stay as far away as real mountains. Three draw calls instead of 40,000 triangles, and the light follows the hour:
// alpenglow at sunset, moonlit blue at night, swallowed by cloud in a snowstorm.
import * as THREE from 'three';

const R = 9000;
const UNI = {
  uZen: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uSunD: { value: new THREE.Vector3(1, 0.4, 0.5).normalize() }, uDisc: { value: 1 },
  uLit: { value: new THREE.Color(1, 1, 1) }, uShd: { value: new THREE.Color(1, 1, 1) }, uHaze: { value: 0.1 }, uMist: { value: new THREE.Color() },
};

/** sky colours are written as they should look on screen, so they skip the film curve the snow goes through */
export function makePhotoSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: UNI, side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uZen, uMid, uHor, uGlow, uSunD; uniform float uDisc; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSunD), 0.0);
        vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.26, h));
        c = mix(c, uZen, smoothstep(0.16, 0.95, h));
        c += uGlow * (0.35 * pow(s, 5.0) * (1.0 - 0.6 * h) + 0.5 * pow(s, 60.0) + uDisc * (0.8 * pow(s, 900.0) + 6.0 * smoothstep(0.99985, 0.99995, s)));
        // a breath of noise so the gradient never bands
        c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 200.0;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(10000, 32, 16), mat);
  m.frustumCulled = false; m.renderOrder = -2;
  return m;
}

const tex = [];
export const skylineReady = Promise.all([0, 1, 2].map(i => new THREE.TextureLoader().loadAsync(`tex/peaks${i}.webp?v=18`).then(t => {
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; tex[i] = t;
}).catch(e => console.warn('skyline', i, e))));

/** arcs of the horizon: [centre angle, width] in degrees, 0 = down the valley, positive to the rider's left */
const ARCS = [[0, 128], [-122, 128], [122, 128]];
export function makeSkyline(scene) {
  const group = new THREE.Group();
  group.name = 'skyline';
  // back to front: the sides first, the big range down the valley over them
  for (const i of [2, 1, 0]) {
    if (!tex[i]) continue;
    const [c, w] = ARCS[i], n = 40, H = R * 0.42, pos = [], uv = [], idx = [];
    for (let k = 0; k <= n; k++) {
      const a = (c + w / 2 - w * k / n) * Math.PI / 180, x = Math.sin(a) * R, z = Math.cos(a) * R;
      pos.push(x, 0, z, x, H, z); uv.push(k / n, 0, k / n, 1);
      if (k < n) { const q = k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex[i] }, uMist: UNI.uMist, uLit: UNI.uLit, uShd: UNI.uShd, uHaze: UNI.uHaze },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p; }',
      fragmentShader: `uniform sampler2D map; uniform vec3 uMist, uLit, uShd; uniform float uHaze; varying vec2 vUv;
        void main(){
          vec4 t = texture2D(map, vUv);
          if (t.a < 0.01) discard;
          float l = dot(t.rgb, vec3(0.3, 0.6, 0.1));
          vec3 c = t.rgb * mix(uShd, uLit, smoothstep(0.08, 0.5, l));
          // haze pools in the valley and thins with height; at the foot it is the haze the ground sinks into (terrain.js)
          float hz = clamp(uHaze + pow(1.0 - smoothstep(0.02, 0.46, vUv.y), 1.7), 0.0, 1.0);
          c = mix(c, uMist, hz);
          gl_FragColor = vec4(c, t.a);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = true; m.renderOrder = -0.5 + (2 - i) * 0.01;
    group.add(m);
  }
  scene.add(group);
  return group;
}
export function placeSkyline(group, cam) {
  // the range's foot stands where the valley floor ends (80 m below zero, 3400 m out), so no empty band shows between them
  group.position.set(cam.x, cam.y - R * (0.015 + (Math.min(900, Math.max(0, cam.y)) + 80) / 3400), cam.z);
}

const c1 = new THREE.Color(), c2 = new THREE.Color();
const mix = (out, day, dusk, grey, night, low, over, n) => out.set(day).lerp(c1.set(dusk), low).lerp(c1.set(grey), over).lerp(c1.set(night), n);
/** low: how close the sun is to the horizon, over: how overcast, night: all 0..1. haze: extra murk in front of the ranges */
export function lightSky(sunDir, { low, over, night, haze }) {
  const u = UNI;
  mix(u.uZen.value, '#2a67b4', '#3f5d9c', '#a9b6c6', '#04070f', low, over, night);
  mix(u.uMid.value, '#6ba6dc', '#a596bd', '#bcc7d3', '#0a1122', low, over, night);
  mix(u.uHor.value, '#c3d8ec', '#f0bd9a', '#ccd4dd', '#16203a', low, over, night);
  // valley haze is a shade deeper than the sky above it, or it reads as a pale lake
  u.uMist.value.copy(u.uHor.value).multiplyScalar(0.7 + 0.3 * Math.max(over, night));
  u.uGlow.value.set('#fff0d8').lerp(c1.set('#ff9a4a'), low).multiplyScalar((1 - over * 0.85) * (1 - night));
  u.uSunD.value.copy(sunDir); u.uDisc.value = (1 - over) * (1 - night);
  u.uLit.value.set('#ffffff').lerp(c1.set('#ffb488'), low).lerp(c1.set('#d3d9e0'), over * 0.6).lerp(c2.setRGB(0.05, 0.065, 0.12), night);
  u.uShd.value.set('#ffffff').lerp(c1.set('#b39ccb'), low * 0.9).lerp(c1.set('#c9d0d9'), over * 0.5).lerp(c2.setRGB(0.03, 0.042, 0.09), night);
  u.uHaze.value = haze;
  return u;
}
export const valleyMist = UNI.uMist.value;
