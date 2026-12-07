// The dirt bike and the rider, built from simple shapes. Bike-local space: +z forward, +y up,
// origin on the ground between the wheels. The rider is posed with two-bone IK so hands and
// boots stay on the grips and pegs, or fly off them during tricks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lerp, clamp } from './noise.js';

export const WHEELBASE = 1.48;
export const GRIP_L = new THREE.Vector3(0.4, 1.12, 0.45);
export const GRIP_R = new THREE.Vector3(-0.4, 1.12, 0.45);
export const PEG_L = new THREE.Vector3(0.2, 0.44, -0.12);
export const PEG_R = new THREE.Vector3(-0.2, 0.44, -0.12);
export const STEER_AXIS_TOP = new THREE.Vector3(0, 1.04, 0.43);
const FRONT_AXLE = new THREE.Vector3(0, 0.36, 0.74);

function textTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function tube(points, r, seg = 24, rs = 8) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, rs, false);
}

export class BikeModel {
  constructor(spec, number = 23) {
    this.root = new THREE.Group();      // follows the physics body (yaw/pitch/roll)
    this.body = new THREE.Group();      // whips and suspension bob
    this.root.add(this.body);
    this.number = number;
    this._mats(spec);
    this._build(spec);
  }

  _mats(spec) {
    this.plastic = new THREE.MeshPhysicalMaterial({ color: spec.color, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.18, side: THREE.DoubleSide });
    this.black = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.6 });
    this.rubber = new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.95 });
    this.metal = new THREE.MeshStandardMaterial({ color: '#c5c9cf', metalness: 1, roughness: 0.28 });
    this.dark = new THREE.MeshStandardMaterial({ color: '#2b2d33', metalness: 0.7, roughness: 0.4 });
    this.fork = new THREE.MeshStandardMaterial({ color: spec.fork, metalness: 1, roughness: 0.22 });
    this.chrome = new THREE.MeshStandardMaterial({ color: '#e8eaee', metalness: 1, roughness: 0.12 });
    this.spring = new THREE.MeshStandardMaterial({ color: spec.color === '#16171c' ? '#ff6a00' : '#ffcf1a', roughness: 0.4, metalness: 0.3 });
    this.seat = new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.75 });
  }

  setColor(c) {
    this.plastic.color.set(c);
    this._decal(c);
  }

  _decal(c) {
    const col = new THREE.Color(c);
    const dark = col.getHSL({}).l < 0.25;
    const lite = col.getHSL({}).l > 0.85;
    const ink = dark || !lite ? '#ffffff' : '#16171c';
    if (this.shroudTex) this.shroudTex.dispose();
    this.shroudTex = textTex(512, 256, (g, w, h) => {
      g.fillStyle = c; g.fillRect(0, 0, w, h);
      g.fillStyle = dark ? '#ff6a00' : '#16171c';
      g.beginPath(); g.moveTo(0, h * 0.62); g.lineTo(w, h * 0.35); g.lineTo(w, h * 0.55); g.lineTo(0, h * 0.85); g.fill();
      g.fillStyle = ink; g.font = 'italic 900 92px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('HANGTIME', w / 2, h * 0.34, w - 40);
    });
    this.shroudMat.map = this.shroudTex; this.shroudMat.needsUpdate = true;
  }

  _build(spec) {
    const B = this.body;
    // ---- wheels
    this.wheelF = this._wheel(0.36, 0.062);
    this.wheelF.position.copy(FRONT_AXLE);
    this.wheelR = this._wheel(0.35, 0.075);
    this.wheelR.position.set(0, 0.35, -0.74);
    B.add(this.wheelR);

    // ---- steering assembly (rotates about the steering axis)
    this.steer = new THREE.Group();
    this.steer.position.copy(STEER_AXIS_TOP);
    const axis = FRONT_AXLE.clone().sub(STEER_AXIS_TOP).normalize();
    this.steerAxis = axis.clone().negate();
    B.add(this.steer);
    const toS = v => v.clone().sub(STEER_AXIS_TOP);
    this.wheelF.position.copy(toS(FRONT_AXLE));
    this.steer.add(this.wheelF);
    // fork legs
    const forkLen = FRONT_AXLE.distanceTo(STEER_AXIS_TOP) + 0.12;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), axis);
    for (const s of [-1, 1]) {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, forkLen * 0.55, 12), this.fork);
      upper.quaternion.copy(q);
      upper.position.copy(axis.clone().multiplyScalar(forkLen * 0.22)).add(new THREE.Vector3(s * 0.085, 0, 0));
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, forkLen * 0.5, 12), this.black);
      lower.quaternion.copy(q);
      lower.position.copy(axis.clone().multiplyScalar(forkLen * 0.68)).add(new THREE.Vector3(s * 0.085, 0, 0));
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.03, forkLen * 0.32, 0.075), this.plastic);
      guard.quaternion.copy(q);
      guard.position.copy(axis.clone().multiplyScalar(forkLen * 0.68)).add(new THREE.Vector3(s * 0.12, 0, 0.01));
      this.steer.add(upper, lower, guard);
    }
    // triple clamps
    for (const d of [-0.02, 0.17]) {
      const tc = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.035, 0.09), this.dark);
      tc.position.copy(axis.clone().multiplyScalar(d)); tc.quaternion.copy(q);
      this.steer.add(tc);
    }
    // handlebar
    const bar = tube([new THREE.Vector3(-0.41, 0.07, 0.03), new THREE.Vector3(-0.26, 0.07, 0.03), new THREE.Vector3(-0.12, 0.03, -0.01), new THREE.Vector3(0.12, 0.03, -0.01), new THREE.Vector3(0.26, 0.07, 0.03), new THREE.Vector3(0.41, 0.07, 0.03)], 0.0115, 40, 10);
    const barMat = new THREE.MeshStandardMaterial({ color: '#25262b', metalness: 0.75, roughness: 0.3 });
    const barMesh = new THREE.Mesh(bar, barMat);
    this.steer.add(barMesh);
    // bar pad with brand
    const padTex = textTex(512, 64, (g, w, h) => {
      g.fillStyle = '#121316'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff6a00'; g.font = 'italic 900 44px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HANGTIME', w / 2, h / 2 + 2);
    });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 14, 1, false), new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.7 }));
    pad.rotation.z = Math.PI / 2; pad.rotation.x = -0.2;
    pad.position.set(0, 0.075, 0.0);
    this.steer.add(pad);
    // grips, levers, master cylinders
    for (const s of [-1, 1]) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.13, 12), this.rubber);
      grip.rotation.z = Math.PI / 2; grip.position.set(s * 0.37, 0.07, 0.03);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.012, 12), new THREE.MeshStandardMaterial({ color: '#ff6a00', roughness: 0.5 }));
      cap.rotation.z = Math.PI / 2; cap.position.set(s * 0.44, 0.07, 0.03);
      const perch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.05), this.dark);
      perch.position.set(s * 0.25, 0.08, 0.04);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.02), this.metal);
      lever.position.set(s * 0.33, 0.08, 0.1); lever.rotation.y = s * 0.12;
      this.steer.add(grip, cap, perch, lever);
    }
    const resv = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.04), new THREE.MeshStandardMaterial({ color: '#ff6a00', roughness: 0.5 }));
    resv.position.set(-0.24, 0.115, 0.05);
    this.steer.add(resv);
    // number plate + front fender
    const plateTex = textTex(256, 256, (g, w, h) => {
      g.fillStyle = '#f2f3f5'; g.beginPath(); g.moveTo(20, 30); g.lineTo(236, 30); g.lineTo(220, 240); g.lineTo(36, 240); g.fill();
      g.fillStyle = '#16171c'; g.font = '900 128px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(this.number), w / 2, 140);
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.3), new THREE.MeshStandardMaterial({ map: plateTex, transparent: true, alphaTest: 0.5, roughness: 0.6, side: THREE.DoubleSide }));
    plate.position.copy(axis.clone().multiplyScalar(0.12)).add(new THREE.Vector3(0, 0, 0.07));
    plate.rotation.x = -0.45;
    this.steer.add(plate);
    // front fender: a curved, tapered plastic strip above the wheel with a long beak
    const fpts = [], N = 22;
    for (let i = 0; i <= N; i++) {
      const t = i / N, a = -0.5 + t * 1.5;
      const rr = 0.46 + Math.max(0, t - 0.6) * 0.12;
      fpts.push([Math.sin(a) * rr, Math.cos(a) * rr - 0.04, 0.085 - t * 0.035]);
    }
    const fpos = [], fidx = [];
    fpts.forEach(([z, y, w], i) => { fpos.push(-w, y, z, w, y, z, -w * 0.9, y + 0.025, z, w * 0.9, y + 0.025, z); if (i) { const a = (i - 1) * 4, b = i * 4; fidx.push(a, b, a + 1, a + 1, b, b + 1, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2, a, a + 2, b, a + 2, b + 2, b, a + 1, b + 1, a + 3, a + 3, b + 1, b + 3); } });
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3)); fg.setIndex(fidx); fg.computeVertexNormals();
    const fender = new THREE.Mesh(fg, this.plastic);
    fender.position.copy(toS(FRONT_AXLE));
    this.steer.add(fender);
    this.steerBase = this.steer.quaternion.clone();

    // ---- frame, engine, swingarm
    const frameMat = new THREE.MeshStandardMaterial({ color: '#2a2c31', metalness: 0.7, roughness: 0.35 });
    for (const s of [-1, 1]) {
      B.add(new THREE.Mesh(tube([new THREE.Vector3(s * 0.04, 1.0, 0.38), new THREE.Vector3(s * 0.12, 0.85, 0.05), new THREE.Vector3(s * 0.13, 0.6, -0.15), new THREE.Vector3(s * 0.1, 0.42, -0.22)], 0.022), frameMat));
      B.add(new THREE.Mesh(tube([new THREE.Vector3(s * 0.11, 0.86, 0.0), new THREE.Vector3(s * 0.1, 0.92, -0.45), new THREE.Vector3(s * 0.09, 0.96, -0.72)], 0.014), frameMat));
    }
    B.add(new THREE.Mesh(tube([new THREE.Vector3(0, 0.97, 0.37), new THREE.Vector3(0, 0.6, 0.38), new THREE.Vector3(0, 0.3, 0.2), new THREE.Vector3(0, 0.24, -0.05)], 0.02), frameMat));
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.42), this.dark);
    engine.position.set(0, 0.42, 0.03);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: '#8d9198', metalness: 0.8, roughness: 0.35 }));
    head.position.set(0, 0.65, 0.12); head.rotation.x = -0.35;
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 20), new THREE.MeshStandardMaterial({ color: '#b0b4ba', metalness: 0.9, roughness: 0.3 }));
    cover.rotation.z = Math.PI / 2; cover.position.set(-0.13, 0.4, 0.05);
    B.add(engine, head, cover);
    // radiator shrouds with graphics
    this.shroudMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    for (const s of [-1, 1]) {
      const mx = s > 0 ? -1 : 1; // mirror the outline on the left side so the decal still reads front to back
      const sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.lineTo(0.42 * mx, 0.1); sh.quadraticCurveTo(0.5 * mx, 0.2, 0.45 * mx, 0.28); sh.lineTo(0.05 * mx, 0.26); sh.quadraticCurveTo(-0.05 * mx, 0.12, 0, 0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        const u = (p.getX(i) * mx + 0.05) / 0.55;
        // only the outer face carries the graphics; the inner face samples the plain background
        if (p.getZ(i) < 0.004) uv.setXY(i, 0.02, 0.02); else uv.setXY(i, s > 0 ? 1 - u : u, p.getY(i) / 0.3);
      }
      const m = new THREE.Mesh(g, this.shroudMat);
      m.rotation.order = 'YXZ';
      m.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
      m.rotation.z = -0.12 * mx;
      m.position.set(s * 0.15, 0.66, 0.32);
      B.add(m);
    }
    this._decal(spec.color);
    // radiators behind the shrouds
    for (const s of [-1, 1]) { const rad = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.2), this.dark); rad.position.set(s * 0.13, 0.72, 0.28); B.add(rad); }
    // tank and seat
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.22, 6, 14), this.plastic);
    tank.rotation.x = Math.PI / 2 - 0.15; tank.position.set(0, 0.92, 0.18); tank.scale.set(1.1, 1, 0.8);
    const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.72, 6, 14), this.seat);
    seat.rotation.x = Math.PI / 2 + 0.06; seat.position.set(0, 0.98, -0.33); seat.scale.set(1.15, 1, 0.55);
    B.add(tank, seat);
    // side panels and rear fender
    for (const s of [-1, 1]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.42), this.plastic); sp.position.set(s * 0.13, 0.84, -0.5); sp.rotation.x = 0.18; B.add(sp); }
    const rf = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.62), this.plastic);
    rf.position.set(0, 0.98, -0.88); rf.rotation.x = -0.22;
    B.add(rf);
    // exhaust: header out of the head, wraps to the right side, silencer under the seat
    const ex = tube([new THREE.Vector3(0, 0.66, 0.24), new THREE.Vector3(-0.06, 0.55, 0.42), new THREE.Vector3(-0.16, 0.38, 0.32), new THREE.Vector3(-0.17, 0.5, -0.05), new THREE.Vector3(-0.17, 0.72, -0.38)], 0.026, 40, 10);
    B.add(new THREE.Mesh(ex, this.chrome));
    const muf = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.45, 16), new THREE.MeshStandardMaterial({ color: '#a9adb3', metalness: 0.9, roughness: 0.25 }));
    muf.rotation.x = Math.PI / 2 - 0.25; muf.position.set(-0.17, 0.78, -0.6);
    B.add(muf);
    // swingarm (pivots with suspension) + shock
    this.swing = new THREE.Group();
    this.swing.position.set(0, 0.48, -0.2);
    for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.07, 0.6), new THREE.MeshStandardMaterial({ color: '#9ca1a8', metalness: 0.9, roughness: 0.3 })); arm.position.set(s * 0.09, -0.07, -0.28); arm.rotation.x = 0.23; this.swing.add(arm); }
    B.add(this.swing);
    const coil = [];
    for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 2 * 9; coil.push(new THREE.Vector3(Math.cos(a) * 0.04, i / 60 * 0.28, Math.sin(a) * 0.04)); }
    const shock = new THREE.Mesh(tube(coil, 0.008, 160, 5), this.spring);
    shock.position.set(0, 0.5, -0.32); shock.rotation.x = -0.4;
    B.add(shock);
    // foot pegs
    for (const p of [PEG_L, PEG_R]) { const peg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.05), this.metal); peg.position.copy(p).add(new THREE.Vector3(0, -0.02, 0)); B.add(peg); }
    // chain
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 4, 30), this.dark);
    chain.scale.set(1, 1, 3.4); chain.rotation.y = Math.PI / 2; chain.position.set(0.11, 0.38, -0.38);
    B.add(chain);

    B.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  _wheel(R, tw) {
    const g = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(R - tw * 0.8, tw, 12, 48), this.rubber);
    tire.rotation.y = Math.PI / 2;
    g.add(tire);
    // knobbies
    const knobs = [];
    const n = 44;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      for (const side of [-1, 0, 1]) {
        if (side !== 0 && i % 2) continue;
        if (side === 0 && !(i % 2)) continue;
        const k = new THREE.BoxGeometry(0.03, 0.022, 0.034);
        k.translate(side * tw * 0.6, R - 0.006, 0);
        k.rotateX(a);
        knobs.push(k);
      }
    }
    g.add(new THREE.Mesh(mergeGeometries(knobs), this.rubber));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R - tw * 1.7, 0.012, 6, 40), new THREE.MeshStandardMaterial({ color: '#1c1d21', metalness: 0.8, roughness: 0.3 }));
    rim.rotation.y = Math.PI / 2;
    g.add(rim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 14), this.metal);
    hub.rotation.z = Math.PI / 2;
    g.add(hub);
    const sp = [];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2, s = i % 2 ? 1 : -1;
      const c = new THREE.CylinderGeometry(0.0025, 0.0025, R - tw * 1.7 - 0.04, 3);
      c.translate(0, (R - tw * 1.7) / 2 + 0.02, 0); c.rotateZ(s * 0.12); c.rotateX(a);
      sp.push(c);
    }
    g.add(new THREE.Mesh(mergeGeometries(sp), this.metal));
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.006, 24), new THREE.MeshStandardMaterial({ color: '#b9bdc3', metalness: 1, roughness: 0.35 }));
    disc.rotation.z = Math.PI / 2; disc.position.x = 0.06;
    g.add(disc);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const spinner = new THREE.Group();
    spinner.add(g);
    return spinner;
  }

  /** per-frame visual state: wheel spin, steering, suspension */
  animate(dt, { speed, steer, compress, frontDrop = 0 }) {
    const spin = speed * dt / 0.35;
    this.wheelF.children[0].rotation.x += spin;
    this.wheelR.children[0].rotation.x += spin;
    this.steer.quaternion.copy(this.steerBase).multiply(new THREE.Quaternion().setFromAxisAngle(this.steerAxis.clone().applyQuaternion(this.steerBase.clone().invert()), steer));
    this.wheelR.position.y = 0.35 + compress * 0.08;
    this.swing.rotation.x = -compress * 0.12;
    this.wheelF.position.copy(FRONT_AXLE).sub(STEER_AXIS_TOP).addScaledVector(this.steerAxis, compress * 0.1 + frontDrop);
  }
}

// ------------------------------------------------------------------ rider
const UP = new THREE.Vector3(0, 1, 0);

// A rigged, photo-textured rider (made from a generated photo with image-to-3D and auto-rigging).
// When it loads, the rider uses it and drives its skeleton from the same poses as before;
// if it fails to load, the simple built-in rider is used instead.
let RIDER_GLTF = null;
export async function loadRiderModel(url) {
  try { RIDER_GLTF = await new GLTFLoader().loadAsync(url); } catch (e) { console.warn('rider model failed to load, using the simple rider', e); }
}
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
const linLum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

export class Rider {
  constructor(gear) {
    this.root = new THREE.Group();
    this.mats = {
      jersey: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      jersey2: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      pants: new THREE.MeshStandardMaterial({ roughness: 0.8 }),
      glove: new THREE.MeshStandardMaterial({ roughness: 0.75 }),
      glove2: new THREE.MeshStandardMaterial({ roughness: 0.75 }),
      boot: new THREE.MeshStandardMaterial({ roughness: 0.55 }),
      boot2: new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.3 }),
      helmet: new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
      helmet2: new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1 }),
      lens: new THREE.MeshPhysicalMaterial({ roughness: 0.05, metalness: 0.6 }),
      knee: new THREE.MeshStandardMaterial({ color: '#1c1d21', roughness: 0.5 }),
    };
    const M = this.mats;
    const limb = (r, len, mat) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 12), mat); m.castShadow = true; return m; };
    this.torso = new THREE.Group();
    const chest = limb(0.16, 0.32, M.jersey); chest.scale.set(1.15, 1, 0.75);
    this.torso.add(chest);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 16), M.jersey2); stripe.scale.set(1.15, 1, 0.76); stripe.position.y = 0.06;
    this.torso.add(stripe);
    this.head = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), M.helmet); shell.scale.set(1, 1.05, 1.18);
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 10), M.helmet2); chin.scale.set(1.1, 0.8, 1.2); chin.position.set(0, -0.1, 0.12);
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.16), M.helmet2); peak.position.set(0, 0.09, 0.18); peak.rotation.x = -0.25;
    const gog = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.04), M.lens); gog.position.set(0, -0.005, 0.165);
    this.head.add(shell, chin, peak, gog);
    this.head.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.root.add(this.torso, this.head);
    this.arms = [1, -1].map(s => ({ up: limb(0.056, 0.24, M.jersey), lo: limb(0.047, 0.24, M.jersey2), hand: this._hand(s),
      sh: new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 10), M.jersey), el: new THREE.Mesh(new THREE.SphereGeometry(0.053, 12, 8), M.jersey2) }));
    this.legs = [0, 1].map(() => ({ up: limb(0.075, 0.33, M.pants), lo: limb(0.062, 0.3, M.pants), knee: new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M.knee), foot: this._boot() }));
    for (const a of this.arms) { a.sh.castShadow = a.el.castShadow = true; this.root.add(a.up, a.lo, a.hand, a.sh, a.el); }
    for (const l of this.legs) this.root.add(l.up, l.lo, l.knee, l.foot);
    this.fp = false;
    if (RIDER_GLTF) this._initReal(RIDER_GLTF.scene);
    this.setGear(gear);
  }

  _initReal(model) {
    this.real = model;
    this.root.add(model);
    model.updateMatrixWorld(true);
    const B = {};
    model.traverse(o => {
      if (o.isBone) B[o.name] = o;
      if (o.isSkinnedMesh) { this.realMesh = o; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
    });
    this.B = B;
    // rest pose in rider space: each bone's orientation and the direction to its child joint
    const R = this.rest = {};
    for (const n in B) R[n] = { q: B[n].getWorldQuaternion(new THREE.Quaternion()), p: B[n].getWorldPosition(new THREE.Vector3()), lq: B[n].quaternion.clone() };
    const link = (a, b) => { const d = R[b].p.clone().sub(R[a].p); R[a].len = d.length(); R[a].dir = d.normalize(); };
    [['Hips', 'Spine02'], ['Spine02', 'Spine01'], ['Spine01', 'Spine'], ['Spine', 'neck'], ['neck', 'Head'], ['Head', 'head_end']].forEach(([a, b]) => link(a, b));
    for (const L of ['Left', 'Right']) { link(L + 'Arm', L + 'ForeArm'); link(L + 'ForeArm', L + 'Hand'); link(L + 'UpLeg', L + 'Leg'); link(L + 'Leg', L + 'Foot'); link(L + 'Foot', L + 'ToeBase'); }
    // the glove model's fingers bend, so the scanned hands fold away into the wrists
    B.LeftHand.scale.setScalar(0.05); B.RightHand.scale.setScalar(0.05);
    // and the articulated gloves are sized to the scanned sleeves
    for (const a of this.arms) { a.hand.scale.setScalar(1.18); a.hand.wrist.multiplyScalar(1.18); }
    // the simple body is no longer drawn; only its articulated gloves stay
    this.torso.visible = this.head.visible = false;
    for (const a of this.arms) a.up.visible = a.lo.visible = a.sh.visible = a.el.visible = false;
    for (const l of this.legs) l.up.visible = l.lo.visible = l.knee.visible = l.foot.visible = false;
    // recolour the orange of the scanned kit and helmet to the gear picked in the shop
    const mat = this.realMesh.material;
    mat.roughness = 1; mat.envMapIntensity = 0.9;
    const geo = this.realMesh.geometry; geo.computeBoundingBox();
    const bb = geo.boundingBox;
    this.recolor = { uKit: { value: new THREE.Color() }, uHelmet: { value: new THREE.Color() }, uY0: { value: bb.min.y }, uY1: { value: bb.max.y } };
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.recolor);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vRestY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestY = position.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRestY; uniform vec3 uKit, uHelmet; uniform float uY0, uY1;')
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 c = diffuseColor.rgb;
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn) / max(mx, 1e-4);
  // orange: red well above green, green above blue
  float orange = smoothstep(0.35, 0.6, sat) * smoothstep(0.08, 0.25, c.r - c.g) * step(c.b, c.g + 0.02);
  float h = (vRestY - uY0) / (uY1 - uY0);
  vec3 target = mix(uKit, uHelmet, smoothstep(0.79, 0.82, h));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(c, target * (l / 0.313), orange);
}`);
    };
    mat.needsUpdate = true;
  }
  /**
   * A gloved hand with a thumb and four fingers, each finger bending at three knuckles.
   * Local frame: +z points to the fingertips, +y is the back of the hand, the origin is the
   * centre of the handlebar grip. s = +1 for the left hand, -1 for the right.
   */
  _hand(s) {
    const M = this.mats, g = new THREE.Group();
    const seg = (r, len, mat) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), mat); m.rotation.x = Math.PI / 2; m.position.z = len / 2; m.castShadow = true; return m; };
    // a rounded palm, a hard knuckle guard on the back and a padded strip over the knuckles
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), M.glove); palm.scale.set(0.046, 0.021, 0.05); palm.position.set(0, 0.026, -0.04);
    const armour = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.glove2); armour.scale.set(0.036, 0.016, 0.036); armour.position.set(0, 0.04, -0.045);
    const knuck = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.062, 3, 8), M.glove2); knuck.rotation.z = Math.PI / 2; knuck.position.set(0, 0.036, -0.004);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.047, 0.055, 12), M.glove2); cuff.rotation.x = Math.PI / 2; cuff.position.set(0, 0.03, -0.1);
    for (const m of [palm, armour, knuck, cuff]) { m.castShadow = true; g.add(m); }
    g.fingers = [];
    const lens = [0.95, 1.0, 0.95, 0.78];
    for (let k = 0; k < 4; k++) {
      // index finger on the thumb side (towards the middle of the bike), little finger on the outside
      const x = -s * (0.031 - k * 0.0205), L = lens[k];
      const ph = [0.032 * L, 0.023 * L, 0.018 * L];
      const base = new THREE.Group(); base.position.set(x, 0.026, -0.004); g.add(base);
      let parent = base; const joints = [base];
      ph.forEach((len, n) => {
        parent.add(seg(0.0118 - n * 0.0008, len, M.glove));
        if (n < 2) { const j = new THREE.Group(); j.position.z = len; parent.add(j); joints.push(j); parent = j; }
      });
      g.fingers.push(joints);
    }
    const tb = new THREE.Group(); tb.position.set(-s * 0.038, 0.016, -0.052); g.add(tb);
    tb.add(seg(0.0125, 0.03, M.glove));
    const tj = new THREE.Group(); tj.position.z = 0.03; tb.add(tj); tj.add(seg(0.0115, 0.024, M.glove));
    g.thumb = [tb, tj]; g.side = s;
    g.wrist = new THREE.Vector3(0, 0.03, -0.1);
    return g;
  }
  /** close the hand round the grip (open = 0) or spread it out flat (open = 1) */
  _curl(h, open) {
    const c = 1 - open;
    h.fingers.forEach((j, k) => {
      j[0].rotation.set(1.3 * c + 0.1, (k - 1.5) * 0.12 * open * h.side, 0);
      j[1].rotation.x = 1.35 * c + 0.12;
      j[2].rotation.x = 0.95 * c + 0.08;
    });
    // the thumb hooks under the bar from the inside when gripping
    h.thumb[0].rotation.set(lerp(1.25, 0.25, open), -h.side * lerp(0.35, 0.95, open), 0, 'YXZ');
    h.thumb[1].rotation.x = -0.5 * c + 0.1;
  }
  _boot() {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.3, 12), this.mats.boot); shaft.position.y = 0.15;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.25), this.mats.boot); foot.position.set(0, 0.0, 0.06);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.1), this.mats.boot2); buckle.position.set(0, 0.2, 0.02);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.025, 0.26), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.9 })); sole.position.set(0, -0.045, 0.06);
    g.add(shaft, foot, buckle, sole);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return g;
  }

  setGear({ helmet, kit, gloves, boots, goggles }) {
    const M = this.mats;
    if (this.recolor) { this.recolor.uKit.value.set(kit.c1); this.recolor.uHelmet.value.set(helmet.c1); }
    M.helmet.color.set(helmet.c1); M.helmet2.color.set(helmet.c2);
    M.jersey.color.set(kit.c1); M.jersey2.color.set(kit.c2); M.pants.color.set(kit.c1).lerp(new THREE.Color(kit.c2), 0.35);
    M.glove.color.set(gloves.c1); M.glove2.color.set(gloves.c2);
    M.boot.color.set(boots.c1); M.boot2.color.set(boots.c2);
    M.lens.color.set(goggles.lens);
  }

  /** hide the head and chest when the camera sits inside them */
  setFirstPerson(on) {
    this.fp = on;
    if (this.real) {
      // fold the head away so the camera isn't inside the helmet
      this.B.Head.scale.setScalar(on ? 0.01 : 1);
      return;
    }
    this.head.visible = !on;
    this.torso.visible = !on;
    for (const a of this.arms) a.sh.visible = !on;
  }

  /**
   * Place every limb from a pose (bike-local points):
   * { hip, chest, head, hands:[L,R], feet:[L,R] }
   */
  /** turn a bone so it points along dir (rider space), with the least twist away from its rest pose */
  _aim(name, dir) {
    const b = this.B[name], r = this.rest[name];
    _q1.setFromUnitVectors(r.dir, _v0.copy(dir).normalize());
    _q2.copy(this._rootQ).multiply(_q1).multiply(r.q);
    b.parent.getWorldQuaternion(_q3).invert();
    b.quaternion.copy(_q3).multiply(_q2);
    b.updateMatrixWorld(true);
  }
  _jp(name, out) { return this.root.worldToLocal(this.B[name].getWorldPosition(out)); }

  _poseReal(P) {
    const B = this.B, R = this.rest, root = this.root;
    root.updateWorldMatrix(true, false);
    this._rootQ = root.getWorldQuaternion(this._rootQ || new THREE.Quaternion());
    // pelvis on the seat, spine along the torso, head up and looking ahead
    const hips = B.Hips;
    _v1.copy(P.hip).add(_v2.set(0, 0.06, 0));
    root.localToWorld(_v1); hips.parent.worldToLocal(_v1); hips.position.copy(_v1);
    const torso = _v1.copy(P.chest).sub(P.hip).normalize();
    this._aim('Hips', _v2.copy(torso).add(UP).normalize());
    this._aim('Spine02', torso); this._aim('Spine01', torso); this._aim('Spine', torso);
    const neck = _v2.copy(P.head).sub(P.chest).normalize().add(UP).normalize();
    this._aim('neck', neck);
    this._aim('Head', _v2.set(0, 1, 0.12).add(_v0.copy(P.head).sub(P.chest).multiplyScalar(0.8)).normalize());
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1, L = s > 0 ? 'Left' : 'Right';
      // arm: shoulder to wrist, the glove gripping where the pose puts the hand
      const a = this.arms[i], H = P.hands[i];
      const sh = this._jp(L + 'Arm', new THREE.Vector3());
      const pole = _v2.set(s * 0.9, 0.12, -0.4);
      let target = H, elbow;
      for (let it = 0; it < 2; it++) {
        elbow = ik(sh, target, R[L + 'Arm'].len, R[L + 'ForeArm'].len, pole);
        handBasis(a.hand, H.clone().sub(elbow).normalize(), (this.open || 0) < 0.5);
        target = a.hand.wrist.clone().applyQuaternion(a.hand.quaternion).add(H);
      }
      this._aim(L + 'Arm', elbow.clone().sub(sh));
      this._aim(L + 'ForeArm', target.clone().sub(elbow));
      a.hand.position.copy(H);
      this._curl(a.hand, this.open || 0);
      // leg: hip to ankle, the ball of the foot on the peg
      const hp = this._jp(L + 'UpLeg', new THREE.Vector3());
      const ankle = P.feet[i].clone().add(_v1.set(0, 0.1, -0.085));
      const knee = ik(hp, ankle, R[L + 'UpLeg'].len, R[L + 'Leg'].len, _v2.set(s * 0.35, 0.15, 1));
      this._aim(L + 'UpLeg', knee.clone().sub(hp));
      this._aim(L + 'Leg', ankle.clone().sub(knee));
      this._aim(L + 'Foot', R[L + 'Foot'].dir);
    }
  }

  pose(P) {
    if (this.real) { this._poseReal(P); return; }
    // torso: capsule from hips to chest
    const mid = P.hip.clone().add(P.chest).multiplyScalar(0.5);
    this.torso.position.copy(mid);
    this.torso.quaternion.setFromUnitVectors(UP, P.chest.clone().sub(P.hip).normalize());
    this.head.position.copy(P.head);
    this.head.quaternion.setFromUnitVectors(UP, P.head.clone().sub(P.chest).normalize());
    const shoulderW = 0.2, hipW = 0.11;
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.torso.quaternion);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      // in first person the shoulders sit just behind and below the eyes, out of view, so the arms
      // always come in from the edge of the screen and never float loose when the pose moves
      const sh = this.fp
        ? P.cam.clone().add(new THREE.Vector3(s * 0.19, -0.2, -0.15))
        : P.chest.clone().addScaledVector(side, s * shoulderW).add(new THREE.Vector3(0, 0.04, 0));
      const a = this.arms[i];
      // elbows up and out, the way riders hold the bars. Solve the arm to the wrist: aim the hand
      // along the forearm with its palm on the grip, find where that puts the wrist, and solve again.
      const pole = new THREE.Vector3(s * 0.9, 0.12, -0.4), H = P.hands[i];
      let target = H, elbow;
      for (let it = 0; it < 2; it++) {
        elbow = ik(sh, target, 0.31, 0.31, pole);
        handBasis(a.hand, H.clone().sub(elbow).normalize(), (this.open || 0) < 0.5);
        target = a.hand.wrist.clone().applyQuaternion(a.hand.quaternion).add(H);
      }
      place(a.up, sh, elbow); place(a.lo, elbow, target);
      a.sh.position.copy(sh); a.el.position.copy(elbow);
      a.hand.position.copy(H);
      this._curl(a.hand, this.open || 0);
      const hp = P.hip.clone().addScaledVector(side, s * hipW);
      const l = this.legs[i];
      const knee = ik(hp, P.feet[i], 0.44, 0.44, new THREE.Vector3(s * 0.25, 0.1, 1));
      place(l.up, hp, knee); place(l.lo, knee, P.feet[i].clone().add(new THREE.Vector3(0, 0.22, 0)));
      l.knee.position.copy(knee);
      l.foot.position.copy(P.feet[i]);
      const dir = knee.clone().sub(P.feet[i]); dir.x *= 0.3;
      l.foot.quaternion.setFromUnitVectors(UP, dir.normalize());
    }
  }
}

/** orient a hand: fingers along the forearm, knuckles across the bars, back of the hand up */
const _hb = new THREE.Matrix4(), _hx = new THREE.Vector3(), _hy = new THREE.Vector3();
const _hz = new THREE.Vector3();
function handBasis(hand, f, grip) {
  if (grip) {
    // on the bars the knuckles line up with the grip and the wrist bends to suit the forearm
    _hx.set(1, 0, 0);
    _hz.copy(f); _hz.x = 0;
    if (_hz.lengthSq() < 1e-3) _hz.set(0, 0, 1);
    _hz.normalize();
  } else {
    _hz.copy(f);
    _hx.set(1, 0, 0).addScaledVector(f, -f.x);
    if (_hx.lengthSq() < 1e-3) _hx.set(0, 0, 1).addScaledVector(f, -f.z);
    _hx.normalize();
  }
  _hy.crossVectors(_hz, _hx);
  hand.quaternion.setFromRotationMatrix(_hb.makeBasis(_hx, _hy, _hz));
}

/** two-bone IK: returns the middle joint between a and c, bending toward pole */
function ik(a, c, l1, l2, pole) {
  const ac = c.clone().sub(a);
  let d = ac.length();
  const dn = ac.clone().divideScalar(d || 1);
  d = clamp(d, 0.05, l1 + l2 - 0.001);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const pn = pole.clone().sub(dn.clone().multiplyScalar(pole.dot(dn))).normalize();
  return a.clone().addScaledVector(dn, x).addScaledVector(pn, y);
}
function place(mesh, a, b) {
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  const d = b.clone().sub(a);
  const len = d.length();
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
  const base = mesh.geometry.parameters;
  const full = base.length + base.radius * 2;
  mesh.scale.set(1, Math.max(0.3, (len + base.radius * 1.2) / full), 1);
}

// ------------------------------------------------------------------ poses
const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const POSES = {
  ride: { hip: V(0, 1.0, -0.22), chest: V(0, 1.38, 0.0), head: V(0, 1.58, 0.1), hands: [GRIP_L, GRIP_R], feet: [PEG_L, PEG_R], cam: V(0, 1.5, 0.1), camPitch: 0, camRoll: 0 },
  sit: { hip: V(0, 1.02, -0.3), chest: V(0, 1.4, -0.12), head: V(0, 1.6, -0.02), hands: [GRIP_L, GRIP_R], feet: [PEG_L, PEG_R], cam: V(0, 1.52, -0.02), camPitch: 0, camRoll: 0 },
  superman: { hip: V(0, 1.42, -0.55), chest: V(0, 1.42, -0.08), head: V(0, 1.5, 0.12), hands: [GRIP_L, GRIP_R], feet: [V(0.22, 1.5, -1.25), V(-0.22, 1.46, -1.2)], cam: V(0, 1.62, -0.05), camPitch: -0.32, camRoll: 0 },
  nohander: { hip: V(0, 1.08, -0.24), chest: V(0, 1.46, -0.06), head: V(0, 1.66, 0.02), hands: [V(0.42, 1.74, 0.5), V(-0.42, 1.74, 0.5)], feet: [PEG_L, PEG_R], cam: V(0, 1.56, 0.02), camPitch: 0.06, camRoll: 0 },
  nacnac: { hip: V(-0.18, 1.15, -0.3), chest: V(-0.12, 1.45, -0.05), head: V(-0.14, 1.62, 0.08), hands: [GRIP_L, GRIP_R], feet: [V(-0.62, 1.05, -0.75), PEG_R], cam: V(-0.12, 1.55, 0.05), camPitch: -0.08, camRoll: -0.22 },
  cancan: { hip: V(0.06, 1.12, -0.25), chest: V(0.04, 1.44, -0.03), head: V(0.04, 1.62, 0.08), hands: [GRIP_L, GRIP_R], feet: [V(-0.5, 0.9, 0.38), PEG_R], cam: V(0.04, 1.53, 0.06), camPitch: -0.12, camRoll: 0.1 },
  heelclicker: { hip: V(0, 1.12, -0.42), chest: V(0, 1.42, -0.2), head: V(0, 1.6, -0.1), hands: [GRIP_L, GRIP_R], feet: [V(0.08, 1.28, 0.78), V(-0.08, 1.28, 0.78)], cam: V(0, 1.55, -0.12), camPitch: -0.05, camRoll: 0 },
};

/** blend: base pose -> trick pose by w (0..1) */
export function blendPose(a, b, w, out) {
  out = out || { hip: V(0, 0, 0), chest: V(0, 0, 0), head: V(0, 0, 0), hands: [V(0, 0, 0), V(0, 0, 0)], feet: [V(0, 0, 0), V(0, 0, 0)], cam: V(0, 0, 0), camPitch: 0, camRoll: 0 };
  for (const k of ['hip', 'chest', 'head', 'cam']) out[k].copy(a[k]).lerp(b[k], w);
  for (let i = 0; i < 2; i++) { out.hands[i].copy(a.hands[i]).lerp(b.hands[i], w); out.feet[i].copy(a.feet[i]).lerp(b.feet[i], w); }
  out.camPitch = lerp(a.camPitch, b.camPitch, w); out.camRoll = lerp(a.camRoll, b.camRoll, w);
  return out;
}
export function clonePose(p) { return blendPose(p, p, 0); }
