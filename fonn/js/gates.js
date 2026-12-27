// Giant-slalom gates on the open stretches of every run: pairs of flag panels, red and blue by turns, set left and right
// of the fall line so the good line is a string of wide carved turns. Three draw calls for the whole mountain.
import * as THREE from 'three';
import { PARKS } from './parks.js?v=19';
import { height, centerX } from './terrain.js?v=19';

const HALF = 5.2;   // half the opening
const PW = 1.5;     // a panel's width between its two poles
export const GATES = [];
for (const p of PARKS) {
  // stretches with nothing built in them
  const busy = [[-50, 30], [p.L - 34, p.L + 50]];
  for (const f of p.feats) busy.push([f.s - (f.type === 'kick' || f.type === 'chalet' ? 34 : 12), (f.end || f.s + (f.len || 10)) + (f.type === 'kick' || f.type === 'chalet' ? 14 : 6)]);
  if (p.pipe) busy.push([p.pipe.s0 - 26, p.pipe.s0 + p.pipe.len + 24]);
  busy.sort((a, b) => a[0] - b[0]);
  let end = busy[0][1], k = 0;
  const free = [];
  for (const b of busy.slice(1)) { if (b[0] - end >= 4) free.push([end, b[0]]); end = Math.max(end, b[1]); }
  for (const [a, b] of free) {
    const n = Math.max(1, Math.floor((b - a) / 30) + 1), step = n > 1 ? (b - a) / (n - 1) : 0;
    for (let i = 0; i < n; i++, k++) {
      const s = n > 1 ? a + step * i : (a + b) / 2, d = (k % 2 ? -1 : 1) * Math.min(7, p.hw * 0.18), z = p.z0 + s;
      GATES.push({ p, z, x: centerX(p, z) + d, red: k % 2 === 0, k });
    }
  }
}

function flagTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128);
  // woven cloth, a hem, and the mountain mark (white where the cloth's colour is not multiplied: kept in alpha)
  for (let y = 0; y < 128; y += 2) { g.fillStyle = `rgba(0,0,0,${0.03 + 0.03 * Math.random()})`; g.fillRect(0, y, 256, 1); }
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, 256, 5); g.fillRect(0, 123, 256, 5);
  const im = g.getImageData(0, 0, 256, 128);
  const m = document.createElement('canvas'); m.width = 256; m.height = 128;
  const h = m.getContext('2d'); h.fillStyle = '#fff';
  h.beginPath(); h.moveTo(76, 94); h.lineTo(112, 40); h.lineTo(130, 66); h.lineTo(144, 50); h.lineTo(180, 94); h.closePath(); h.fill();
  const md = h.getImageData(0, 0, 256, 128).data;
  for (let i = 0; i < 256 * 128; i++) im.data[i * 4 + 3] = md[i * 4 + 3] > 128 ? 60 : 255;
  const t = new THREE.DataTexture(new Uint8Array(im.data.buffer), 256, 128); t.flipY = true;
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export class Gates {
  constructor(scene, { shadows = true } = {}) {
    this.time = { value: 0 };
    const n = GATES.length * 2;
    const poleG = new THREE.CylinderGeometry(0.022, 0.026, 2.1, 6); poleG.translate(0, 0.85, 0);
    const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ roughness: 0.45 }), n * 2);
    const flagG = new THREE.PlaneGeometry(PW, 0.78, 8, 2);
    const mat = new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.75, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uT = this.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        // cloth held at both poles, bellying in the wind between them
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.31;
          float hold = cos(position.x / ${PW.toFixed(2)} * 3.14159);
          transformed.z += hold * (0.07 + 0.05 * sin(uT * 5.0 + ph + position.x * 5.0) + 0.02 * sin(uT * 13.0 + ph * 2.0 + position.y * 6.0));`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', 'vec4 ft = texture2D(map, vMapUv); diffuseColor.rgb *= ft.rgb;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(0.92), diffuseColor.rgb, smoothstep(0.5, 0.8, ft.a));');
    };
    const flags = new THREE.InstancedMesh(flagG, mat, n);
    const M = new THREE.Matrix4(), red = new THREE.Color('#d8301c'), blue = new THREE.Color('#1747b4');
    let i = 0;
    for (const G of GATES) for (const side of [-1, 1]) {
      const x = G.x + side * (HALF + PW / 2);
      const ya = height(x - PW / 2, G.z), yb = height(x + PW / 2, G.z), col = G.red ? red : blue;
      poles.setMatrixAt(i * 2, M.makeTranslation(x - PW / 2, ya, G.z)); poles.setMatrixAt(i * 2 + 1, M.makeTranslation(x + PW / 2, yb, G.z));
      poles.setColorAt(i * 2, col); poles.setColorAt(i * 2 + 1, col);
      // the cloth hangs parallel to the snow
      M.makeRotationZ(Math.atan2(yb - ya, PW)).setPosition(x, (ya + yb) / 2 + 1.38, G.z);
      flags.setMatrixAt(i, M); flags.setColorAt(i, col);
      i++;
    }
    for (const m of [poles, flags]) { m.castShadow = shadows; m.frustumCulled = false; scene.add(m); }
    this.near = null;
  }
  update(t) { this.time.value = t % 1000; }
  /** did the step from (x0, z0) to (x1, z1) cross a gate line? returns { gate, hit } or null */
  static crossed(x0, z0, x1, z1) {
    if (z1 <= z0) return null;
    for (const G of GATES) {
      if (G.z <= z0 || G.z > z1) continue;
      const t = (G.z - z0) / (z1 - z0), x = x0 + (x1 - x0) * t;
      if (Math.abs(x - centerX(G.p, G.z)) > G.p.hw + 4) continue;
      return { gate: G, hit: Math.abs(x - G.x) < HALF };
    }
    return null;
  }
}
