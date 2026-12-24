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

// ------------------------------------------------------------------ v3: the photoreal riders (models/rider/*.glb)
// Clothes and boots from Higgsfield image-to-3D, cut and re-dyed by fonn/blender/rider3/body.mjs. The skeleton is flat: 19 bones,
// all children of one node, each with no rotation in the bind pose, so a bone's matrix is simply (how its joint frame moved
// since the bind pose) x (its rest position). One rig drives a jacket, a pair of pants with boots, or both.
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class RiderBodyV3 {
  /** scene: a clone of a body model; joints: its rest joint positions (extras of the 'rider' node) */
  constructor(scene, joints) {
    this.root = scene;
    const J = this.J = {};
    for (const [k, p] of Object.entries(joints)) J[k] = V(...p);
    this.bones = {};
    scene.traverse(o => {
      if (o.isSkinnedMesh) { o.frustumCulled = false; this[o.name] = o; }   // this.jacket, this.pants
      if (o.isBone) { this.bones[o.name] = o; o.matrixAutoUpdate = false; }
    });
    // the game's hip centre sits 5 cm over the hip joints and the shoulders 56 cm over it; the models are a little shorter
    this.hipY = J.LeftUpLeg.y + 0.05;
    this.shX = J.LeftArm.x;
    this.up = 0.56 - (J.LeftArm.y - this.hipY);
    this.bind = {};
    for (const [S, side, s] of [['L', 'Left', 1], ['R', 'Right', -1]]) {
      const arm = J[side + 'Arm'], fore = J[side + 'ForeArm'], hand = J[side + 'Hand'], hip = J[side + 'UpLeg'], knee = J[side + 'Leg'], foot = J[side + 'Foot'], toe = J[side + 'ToeBase'];
      const ankle = knee.clone().lerp(foot, (knee.y - 0.1) / (knee.y - foot.y));   // the game's ankle is 10 cm over the sole
      const pair = (a, m, e, pole, l1, l2, n1, n2, k1, k2) => {
        const h = V().crossVectors(V().subVectors(e, a).normalize(), pole);
        for (const [k, name, p, q, len] of [[k1, n1, a, m, l1], [k2, n2, m, e, l2]]) {
          const d = V().subVectors(q, p), L = d.length();
          this.bind[k + S] = { bone: this.bones[side + name], at: p, inv: limbQ(d, h).invert(), axis: d.clone().divideScalar(L), stretch: len / L };
        }
      };
      pair(arm, fore, hand, V(s * 0.5, -0.4, -0.8), 0.29, 0.27, 'Arm', 'ForeArm', 'ua', 'fa');
      pair(hip, knee, ankle, V(s * 0.12, 0, 1), 0.46, 0.44, 'UpLeg', 'Leg', 'th', 'sh');
      this.bind['foot' + S] = { bone: this.bones[side + 'Foot'], at: V(ankle.x, 0, ankle.z), yaw: new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -Math.atan2(toe.x - foot.x, toe.z - foot.z)) };
    }
    this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._qT = new THREE.Quaternion(); this._qL = new THREE.Quaternion();
    this._h = V(); this._d = V(); this._hip = V(); this._S = new THREE.Matrix4(); this._one = V(1, 1, 1);
    this.dq = {};
    this.girth = 1;
    this.setGirth(1);
  }

  /** a slimmer build: limbs and chest scaled across, not along */
  setGirth(k) {
    this.girth = k;
    for (const b of Object.values(this.bind)) {
      if (!b.axis) continue;
      // scale = k across the limb, stretch along it, about the joint; then the bone's own rest position
      const { x, y, z } = b.axis, e = b.stretch - k;
      b.fit = new THREE.Matrix4().set(k + e * x * x, e * x * y, e * x * z, 0, e * x * y, k + e * y * y, e * y * z, 0, e * x * z, e * y * z, k + e * z * z, 0, 0, 0, 0, 1);
      b.fit.multiply(new THREE.Matrix4().makeTranslation(V().subVectors(this.J[b.bone.name], b.at)));
    }
  }

  torso(hip, q) { this._hip.copy(hip); this._qT.copy(q); }

  limb(upper, lower, side, A, mid, end, pole) {
    const h = this._h.crossVectors(this._d.subVectors(end, A).normalize(), pole);
    for (const [k, p, q] of [[upper + side, A, mid], [lower + side, mid, end]]) {
      const b = this.bind[k];
      limbQ(this._d.subVectors(q, p), h, this._q).multiply(b.inv);
      (this.dq[k] ||= new THREE.Quaternion()).copy(this._q);
      b.bone.matrix.compose(p, this._q, this._one).multiply(b.fit);
      b.bone.matrixWorldNeedsUpdate = true;
    }
  }

  /** pos: the sole under the ankle; q: the boot's turn */
  foot(side, pos, q) {
    const b = this.bind['foot' + side];
    b.bone.matrix.compose(pos, this._q.copy(q).multiply(b.yaw), this._one).multiply(this._S.makeTranslation(this._d.subVectors(this.J[b.bone.name], b.at)));
    b.bone.matrixWorldNeedsUpdate = true;
  }

  /** hips, spine and neck: after the legs. The pelvis turns part of the way with the thighs, the belly in between */
  spine(headQ) {
    const J = this.J, k = this.girth, legs = this._qL.copy(this.dq.thL).slerp(this.dq.thR, 0.5), z0 = J.LeftArm.z;
    const put = (name, t, up, w, toHead = 0) => {
      const b = this.bones[name], j = J[name], q = this._q2.copy(this._qT);
      if (t) q.slerp(legs, t); else if (toHead) q.slerp(headQ, toHead);
      const z = -J.Hips.z + (J.Hips.z - z0) * up;
      const at = toHead ? this._d.set(j.x * w, j.y - this.hipY + this.up, j.z + z).applyQuaternion(this._qT).add(this._hip) : this._d.set(0, 0, 0);
      if (toHead) b.matrix.compose(at, q, this._h.set(w, 1, w));
      else b.matrix.compose(this._hip, q, this._h.set(w, 1, w)).multiply(this._S.makeTranslation(j.x, j.y - this.hipY + this.up * up, j.z + z));
      b.matrixWorldNeedsUpdate = true;
    };
    const chest = 1 - (1 - k) * 0.8, waist = 1 - (1 - k), seat = waist;
    put('Hips', 0.2, 0, seat); put('Spine02', 0.12, 0.35, waist); put('Spine01', 0.03, 0.75, (waist + chest) / 2); put('Spine', 0, 1, chest);
    put('LeftShoulder', 0, 1, chest); put('RightShoulder', 0, 1, chest);
    put('neck', 0, 1, chest, 0.45);
  }
}

/** Colours for the v3 models. The base texture is neutral where cloth can be dyed (0.5 = the plain colour, folds darker or lighter);
 * the mask, stored in the emissive slot, says what each spot is: R = main, G = second colour, B = pants (or lips and lids on a face). */
export function dye(src, { skin = null, cloth = 0 } = {}) {
  const m = src.clone();
  const mask = src.userData.mask || (src.userData.mask = src.emissiveMap);
  mask.colorSpace = THREE.NoColorSpace;
  m.emissiveMap = null; m.emissive.set(0);
  const u = { uMask: { value: mask }, uA: { value: new THREE.Color('#888') }, uB: { value: new THREE.Color('#888') }, uC: { value: new THREE.Color('#888') }, uCloth: { value: new THREE.Vector2(cloth, cloth) } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uMask; uniform vec3 uA, uB, uC; uniform vec2 uCloth;')
      // woven cloth is duller than the glossy plastic the picture-to-3D models come with (x: jacket, y: pants)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uCloth.x > 0.0) roughnessFactor = mix(max(roughnessFactor, 0.6), k.b > 0.5 ? uCloth.y : uCloth.x, kw);')
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 k = texture2D(uMask, vMapUv).rgb; float kw = min(1.0, k.r + k.g + k.b);
      ${skin ? 'diffuseColor.rgb *= mix(vec3(1.0), uA, min(1.0, k.r + k.b * 0.7));'
    : 'diffuseColor.rgb = mix(diffuseColor.rgb, (uA * k.r + uB * k.g + uC * k.b) / max(0.01, k.r + k.g + k.b) * diffuseColor.r * 2.0, kw);'}`);
  };
  if (skin) {
    // the ski mask: cloth below a line that runs under the goggles and dips below the ears, with a fine rib, a hemmed edge and no face details
    const base = m.onBeforeCompile;
    m.onBeforeCompile = sh => {
      base(sh);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHead;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHead;')
        .replace('#include <map_fragment>', `float an = atan(abs(vHead.x), vHead.z + 0.012), edge = 0.02 - 0.056 * smoothstep(1.1, 1.55, an) - vHead.y;
      float cloth = smoothstep(0.0, max(fwidth(edge), 0.0004), edge);
      #include <map_fragment>`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float rib = sin(an * 170.0), fade = clamp(1.0 - fwidth(an) * 60.0, 0.0, 1.0);
      float hem = 1.0 - 0.45 * exp(-pow((edge - 0.008) / 0.0007, 2.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, uB * (1.0 + 0.16 * rib * fade) * hem + 0.004, cloth);
      roughnessFactor = mix(roughnessFactor, 0.92, cloth);`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, cloth));');
    };
  }
  m.customProgramCacheKey = () => skin ? 'fonn-skin-v3' : 'fonn-dye-v3';
  m.userData = { u };
  return m;
}
