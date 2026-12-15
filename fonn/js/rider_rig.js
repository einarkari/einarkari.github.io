// Drives rider_v2.glb (the skinned parka and pants) from the same joints js/skier.js already works out with its IK.
// Ported from the Unreal game's FonnPuppet.cpp. Root space is the rider's: +Z ski tips, +Y up, +X the rider's left.
//
//   const body = new RiderBodyV2((await new GLTFLoader().loadAsync('models/rider_v2.glb')).scene);   // one per rider; SkeletonUtils.clone for more
//   this.body.add(body.root);
//   // in Skier._apply(), after the torso basis m4:     body.torso(hipC, new THREE.Quaternion().setFromRotationMatrix(m4));
//   // after each leg's Skier.ik(hj, foot, ..., pole):   body.limb('th', 'sh', s, hj, ikOut.mid, ikOut.end, pole);
//   // after each arm's Skier.ik(sh, hand, ..., elbowPole): body.limb('ua', 'fa', s, sh, ikOut.mid, ikOut.end, elbowPole);
//
// Hide these rigid parts, the clothes replace them: torso band zip collar pelvis hood extras gaiter, and for L and R
// shoulder pcuff ua fa cuff th sh. Keep head, helmet, goggles, hands, boots, skis and poles.
import * as THREE from 'three';

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);

/** limb frame: Y runs back up the limb, X is the hinge, so the cloth does not twist as the limb swings */
export function limbQ(dir, hinge, out = new THREE.Quaternion()) {
  Y.copy(dir).normalize().negate();
  X.copy(hinge).addScaledVector(Y, -hinge.dot(Y)).normalize();
  Z.crossVectors(X, Y);
  return out.setFromRotationMatrix(M.makeBasis(X, Y, Z));
}

/** pull the top of the pants in under the jacket's hem, so they do not poke through when the rider stands straight (once per geometry) */
function tuck(pants, jacket) {
  if (pants.userData.tucked) return;
  pants.userData.tucked = true;
  jacket.computeBoundingBox();
  const hem = jacket.boundingBox.min.y, p = pants.attributes.position, n = pants.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getY(i) - hem) / 0.07)), d = 0.045 * t * t * (3 - 2 * t);
    if (d) p.setXYZ(i, p.getX(i) - n.getX(i) * d, p.getY(i), p.getZ(i) - n.getZ(i) * d);
  }
  p.needsUpdate = true;
}

/** the parka's hem hangs over the seat of the pants, so it follows the thighs more than the chest does. As modelled it
 * was mostly on the torso bone, and in a tuck the back of the hem swung up and out behind the rider like a bustle.
 * Give the lower jacket the thighs' weight (most at the back), split left and right (once per geometry). */
function hemToThighs(mesh) {
  const geo = mesh.geometry;
  if (geo.userData.hem) return;
  geo.userData.hem = true;
  const B = mesh.skeleton.bones.map(b => b.name), iT = B.indexOf('torso'), iL = B.indexOf('thL'), iR = B.indexOf('thR');
  if (iT < 0 || iL < 0 || iR < 0) return;
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, p = geo.attributes.position;
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > 1.0 || Math.abs(x) > 0.34) continue;
    // only cloth on the torso and thighs (not the sleeves)
    let th = 0, ok = true;
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(i, k), w = sw.getComponent(i, k);
      if (w < 1e-4) continue;
      if (b === iL || b === iR) th += w; else if (b !== iT) ok = false;
    }
    if (!ok) continue;
    const want = ss(1.0, 0.74, y) * (0.55 + 0.37 * ss(-0.02, -0.12, z));
    const t = Math.max(th, want), left = ss(-0.05, 0.05, x);
    si.setXYZW(i, iT, iL, iR, iT);
    sw.setXYZW(i, 1 - t, t * left, t * (1 - left), 0);
  }
  si.needsUpdate = true; sw.needsUpdate = true;
}

export class RiderBodyV2 {
  constructor(scene) {
    this.root = scene;
    scene.updateMatrixWorld(true);
    const inv = scene.matrixWorld.clone().invert();
    this.bones = {};
    scene.traverse(o => {
      if (o.isSkinnedMesh) { o.frustumCulled = false; o.castShadow = true; this[o.name] = o; }   // this.jacket, this.pants
      if (o.isBone) this.bones[o.name] = { bone: o, rest: inv.clone().multiply(o.matrixWorld) };
    });
    tuck(this.pants.geometry, this.jacket.geometry);
    hemToThighs(this.jacket);
    // bind pose, the numbers in build_rider2.py: arms 40 degrees out from the body, legs 8
    const v = (x, y, z) => new THREE.Vector3(x, y, z), bind = { torso: [v(0, 0.98, 0), new THREE.Quaternion()] };
    for (const [S, s] of [['L', 1], ['R', -1]]) {
      const a = 40 * Math.PI / 180, l = 8 * Math.PI / 180;
      const ad = v(s * Math.sin(a), -Math.cos(a), 0), ld = v(s * Math.sin(l), -Math.cos(l), 0), sh = v(s * 0.2275, 1.54, 0), hj = v(s * 0.095, 0.93, 0);
      const aq = limbQ(ad, v().crossVectors(ad, v(s * 0.8, -0.6, -0.5))), lq = limbQ(ld, v().crossVectors(ld, v(s * 0.12, 0, 1)));
      bind['ua' + S] = [sh, aq]; bind['fa' + S] = [sh.clone().addScaledVector(ad, 0.29), aq];
      bind['th' + S] = [hj, lq]; bind['sh' + S] = [hj.clone().addScaledVector(ld, 0.46), lq];
    }
    for (const [k, [p, q]] of Object.entries(bind)) {
      const b = this.bones[k];
      b.offset = new THREE.Matrix4().compose(p, q, ONE).invert().multiply(b.rest);               // bone as seen from its joint frame
      b.parentInv = inv.clone().multiply(b.bone.parent.matrixWorld).invert();
      b.bone.matrixAutoUpdate = false;
    }
    this._q = new THREE.Quaternion(); this._h = new THREE.Vector3(); this._d = new THREE.Vector3();
  }
  _set(name, pos, q) {
    const b = this.bones[name];
    b.bone.matrix.compose(pos, q, ONE).multiply(b.offset).premultiply(b.parentInv);
    b.bone.matrixWorldNeedsUpdate = true;
  }
  torso(hip, q) { this._set('torso', hip, q); }
  /** upper, lower: 'th','sh' or 'ua','fa'. A = hip or shoulder, mid = knee or elbow, end = ankle or wrist, pole = the IK pole */
  limb(upper, lower, side, A, mid, end, pole) {
    const h = this._h.crossVectors(this._d.subVectors(end, A).normalize(), pole);
    this._set(upper + side, A, limbQ(this._d.subVectors(mid, A), h, this._q));
    this._set(lower + side, mid, limbQ(this._d.subVectors(end, mid), h, this._q));
  }
}

/** Locker colours: R of the mask = chest and sleeve band, G = dark trim, B = crease shading / 1.3. Replaces the baked default colours. */
export function recolour(mesh, maskTex, { main, band = main, trim = '#252528' }) {
  maskTex.flipY = false; maskTex.colorSpace = THREE.NoColorSpace;
  const u = { uMask: { value: maskTex }, uMain: { value: new THREE.Color(main) }, uBand: { value: new THREE.Color(band) }, uTrim: { value: new THREE.Color(trim) } };
  mesh.material = mesh.material.clone();
  mesh.material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uMask; uniform vec3 uMain, uBand, uTrim;')
      .replace('#include <map_fragment>', 'vec3 k = texture2D(uMask, vMapUv).rgb; diffuseColor.rgb = mix(mix(uMain, uBand, k.r), uTrim, k.g) * k.b * 1.3;');
  };
  mesh.material.customProgramCacheKey = () => 'fonn-cloth-v2';
  return u;
}
