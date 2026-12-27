// The ghost: your own best run on each slope, recorded ten times a second and ridden again beside you.
// Runs are kept on this device, one per slope.
import * as THREE from 'three';
import { clamp } from './util.js?v=19';

const KEY = 'fonn.ghost.v1.', STEP = 0.1, LONGEST = 240; // s
const Z = 2, SCORE = 14; // places in a sample (see rideState in main.js); the sample's time is added at the end

/** writes a run down while it is being ridden */
export class Recorder {
  constructor() { this.s = []; this.go = -1; this.next = 0; }
  /** @param t run time, moving = has set off, take = () => the rider's state */
  tick(t, moving, take) {
    if (this.go < 0) { if (!moving) return; this.go = this.next = t; }
    if (t < this.next || t - this.go > LONGEST) return;
    this.next += STEP;
    this.add(t, take());
  }
  add(t, a) { a.push(Math.round((t - this.go) * 100) / 100); this.s.push(a); }
}

export const ghosts = {
  load(park) { try { const g = JSON.parse(localStorage.getItem(KEY + park) || 'null'); return g && Array.isArray(g.s) && g.s.length > 5 ? g : null; } catch (e) { return null; } },
  /** keep a finished run if it beats the ghost: more points, or the same points in less time */
  offer(park, score, rec, time) {
    const old = this.load(park), t = time - rec.go;
    if (rec.go < 0 || t > LONGEST || rec.s.length < 6) return false;
    if (old && (score < old.score || (score === old.score && t >= old.t))) return false;
    try { localStorage.setItem(KEY + park, JSON.stringify({ score, t, s: rec.s })); } catch (e) { return false; } // full or private
    return true;
  },
  /** when someone signs out: the next person gets their own */
  clear() { try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) localStorage.removeItem(k); } catch (e) { /* private mode */ } },
};

/** see-through ice blue, brighter at the edges */
function ghostMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0x1f86e8, emissive: 0x1470d8, emissiveIntensity: 0.5, transparent: true, opacity: 0.6 });
  m.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float rim = 1.0 - abs(dot(normalize(vViewPosition), normalize(normal)));
      outgoingLight += vec3(0.3, 0.7, 1.0) * rim * rim * 0.7;
      diffuseColor.a *= 0.7 + 0.3 * rim;
      #include <opaque_fragment>`);
  };
  return m;
}

export class Ghost {
  /** @param sk a Skier of its own */
  constructor(sk) {
    this.sk = sk;
    this.mat = ghostMaterial();
    sk.root.visible = false;
    sk.root.userData.keep = true;
    this.run = null;
  }
  /** a new run began on this slope */
  start(park) { this.run = ghosts.load(park); this.i = this.j = 0; }
  stop() { this.run = null; this.sk.root.visible = false; }

  /** the two samples round a time: { a, b, k } or null once the ghost is long gone */
  at(t) {
    const s = this.run.s, T = s[0].length - 1;
    if (t > s[s.length - 1][T] + 1) return null;
    while (this.i < s.length - 2 && s[this.i + 1][T] <= t) this.i++;
    const a = s[this.i], b = s[this.i + 1];
    return { a, b, k: clamp((t - a[T]) / Math.max(0.01, b[T] - a[T]), 0, 1) };
  }
  /** the points the ghost had when it passed this far down the slope */
  scoreAt(z) {
    const s = this.run.s;
    while (this.j < s.length - 1 && s[this.j][Z] < z) this.j++;
    return s[this.j][SCORE];
  }
  /** parts of the rider load late and change with the outfit, so this runs every frame; near = metres from you or the camera */
  dress(near) {
    this.mat.opacity = 0.12 + 0.68 * clamp((near - 0.6) / 1.4, 0, 1); // fades away while it rides inside you or fills the screen
    this.sk.root.traverse(o => {
      if (!o.isMesh || (Array.isArray(o.material) ? o.material[0] : o.material)?.visible === false) return; // the old parts under the outfit stay hidden
      o.material = this.mat; o.castShadow = o.receiveShadow = false;
    });
  }
}
