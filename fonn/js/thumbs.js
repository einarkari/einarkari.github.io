// Product shots for the shop and locker: the rider rendered in a small studio, cached as images.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Skier, lookReady } from './skier.js?v=15';

export class Thumbs {
  constructor(w = 300, h = 250) {
    this.w = w; this.h = h;
    this.cache = new Map();
    this.queue = [];
    this.r = null;
  }
  _init() {
    if (this.r) return;
    const c = document.createElement('canvas');
    c.width = this.w; c.height = this.h;
    this.r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.r.setPixelRatio(1);
    this.r.setSize(this.w, this.h, false);
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.7;
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 3, 3);
    const rim = new THREE.DirectionalLight(0xbfd6ff, 1.4); rim.position.set(-3, 2, -2);
    this.scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x444455, 0.6));
    this.sk = new Skier(undefined, { shadows: false });
    this.sk.pose({ mode: 'lobby', crouch: 0.05 });
    this.sk.update(1, true);
    this.sk.setEnv(this.scene.environment);
    this.scene.add(this.sk.root);
    this.cam = new THREE.PerspectiveCamera(26, this.w / this.h, 0.1, 50);
  }
  /** a data URL of the rider wearing `look`; framing: 'body', 'skis' or 'face' */
  get(key, look, framing = 'body') {
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key));
    return new Promise(res => { this.queue[framing === 'face' ? 'unshift' : 'push']({ key, look, framing, res }); this._pump(); });
  }
  _pump() {
    if (this._busy) return;
    this._busy = true;
    const step = async () => {
      const job = this.queue.shift();
      if (!job) { this._busy = false; return; }
      if (this.cache.has(job.key)) { job.res(this.cache.get(job.key)); requestAnimationFrame(step); return; }
      await lookReady(job.look);
      this._init();
      this.sk.setLook(job.look);
      this.sk.update(0, true);
      this.sk.root.rotation.y = job.framing === 'skis' ? -0.9 : -0.42;
      if (job.framing === 'skis') { this.cam.position.set(-0.2, 1.0, 3.3); this.cam.lookAt(-0.35, 0.92, 0); }
      else if (job.framing === 'face') { this.cam.position.set(0.12, 1.8, 1.15); this.cam.lookAt(0, 1.74, 0); }
      else { this.cam.position.set(0.1, 1.1, 5.4); this.cam.lookAt(-0.05, 0.86, 0); }
      this.r.render(this.scene, this.cam);
      const url = this.r.domElement.toDataURL('image/png');
      this.cache.set(job.key, url);
      job.res(url);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
