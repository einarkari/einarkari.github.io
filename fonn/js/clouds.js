// A layer of drifting clouds over Fannfell: one dome round the camera, painted by a small fbm shader.
// The clouds take the sun's colour on the side that faces it (pink and gold at sunset) and the sky's
// colour underneath, thicken with the weather and go dark at night. One draw call.
import * as THREE from 'three';

const VS = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // on the far plane, behind everything
}`;

const FS = `
uniform float uTime, uCover, uNight, uOpacity;
uniform vec3 uSun, uSunC, uSkyC, uShadeC;
varying vec3 vDir;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
void main() {
  vec3 d = normalize(vDir);
  if (d.y < 0.0) discard;
  // project onto a flat cloud deck: far clouds bunch up near the horizon like real ones
  vec2 uv = d.xz / (d.y + 0.08) * 0.55 + vec2(uTime * 0.004, uTime * 0.0016);
  float base = fbm(uv);
  float shape = fbm(uv * 1.7 + base * 0.8 + 3.0);
  float c = smoothstep(1.0 - uCover, 1.15 - uCover * 0.6, shape * 0.6 + base * 0.55);
  // light: brighter and sun-coloured where the cloud faces the sun, a thin bright rim round the sun
  float toSun = max(dot(d, normalize(uSun)), 0.0);
  float thick = smoothstep(0.35, 1.0, fbm(uv * 1.7 + 7.0) * 0.6 + base * 0.6);
  vec3 lit = mix(uShadeC, uSunC, 0.35 + 0.45 * (1.0 - thick) + 0.4 * pow(toSun, 6.0));
  lit = mix(lit, uSkyC, 0.25);
  lit += uSunC * pow(toSun, 12.0) * 0.6 * (1.0 - thick);
  lit *= mix(1.0, 0.12, uNight);
  float fade = smoothstep(0.0, 0.12, d.y);   // thin out into the haze at the horizon
  float a = c * fade * uOpacity;
  gl_FragColor = vec4(lit, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Clouds {
  constructor(scene) {
    this.uni = {
      uTime: { value: 0 }, uCover: { value: 0.45 }, uNight: { value: 0 }, uOpacity: { value: 0.95 },
      uSun: { value: new THREE.Vector3(0, 0.3, 1) }, uSunC: { value: new THREE.Color('#ffd2a8') },
      uSkyC: { value: new THREE.Color('#9fb2e8') }, uShadeC: { value: new THREE.Color('#8c86a8') },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.BackSide });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }
  /** cover 0..1 (clear to overcast), low = how close the sun is to the horizon (0..1), night 0..1 */
  update(cam, sunDir, sunColor, { cover, low, night }) {
    const u = this.uni;
    u.uTime.value = (Date.now() / 1000) % 100000;
    u.uCover.value = cover;
    u.uNight.value = night;
    u.uSun.value.copy(sunDir);
    // sunset: gold on the lit side, lilac in the shade; midday: white tops, grey-blue undersides
    u.uSunC.value.copy(sunColor).lerp(_w.set('#ffffff'), 0.25 * (1 - low));
    u.uShadeC.value.set('#a4a7bf').lerp(_w.set('#8d7fa8'), low);
    this.mesh.position.copy(cam);
    this.mesh.visible = night < 0.97;
  }
}
const _w = new THREE.Color();
