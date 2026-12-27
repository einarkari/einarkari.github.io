// All sound is made live with Web Audio: wind, carving snow, rails, landings, the lift and a calm lobby tune.
export class Sound {
  constructor() {
    this.ctx = null;
    this.vol = 0.8;
    this.musicOn = true;
  }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.vol; this.master.connect(c.destination);
    // one shared noise buffer
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 2.5; }
    this.noise = buf;
    const loop = (type, f, q, gain = 0) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.7 + Math.random() * 0.6;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = gain;
      s.connect(fl); fl.connect(g); g.connect(this.master); s.start();
      return { fl, g };
    };
    this.wind = loop('bandpass', 500, 0.6);
    this.carve = loop('bandpass', 2600, 0.9);
    this.skid = loop('bandpass', 1100, 0.7);
    this.grind = loop('bandpass', 3400, 6);
    this.hum = (() => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 52; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160; const g = c.createGain(); g.gain.value = 0; o.connect(f); f.connect(g); g.connect(this.master); o.start(); return { g }; })();
    this.musicGain = c.createGain(); this.musicGain.gain.value = 0; this.musicGain.connect(this.master);
    this._musicT = 0;
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  _set(node, v, t = 0.08) { if (node && this.ctx) node.gain.setTargetAtTime(v, this.ctx.currentTime, t); }

  /** called every frame while riding */
  ride({ speed = 0, ground = false, edge = 0, skid = 0, air = false, grind = 0, lift = false }) {
    if (!this.ctx) return;
    const s = Math.min(1.4, speed / 22);
    this._set(this.wind.g, 0.05 + s * s * (air ? 0.55 : 0.4));
    this.wind.fl.frequency.setTargetAtTime(300 + s * 900, this.ctx.currentTime, 0.2);
    this._set(this.carve.g, ground ? Math.min(0.5, s * (0.15 + edge * 0.5)) : 0, 0.05);
    this.carve.fl.frequency.setTargetAtTime(1800 + s * 1600, this.ctx.currentTime, 0.1);
    this._set(this.skid.g, ground ? Math.min(0.6, skid * s * 1.4) : 0, 0.05);
    this._set(this.grind.g, grind ? Math.min(0.35, 0.1 + s * 0.3) : 0, 0.03);
    this._set(this.hum.g, lift ? 0.05 : 0, 0.3);
  }
  quiet() { if (!this.ctx) return; for (const n of [this.wind, this.carve, this.skid, this.grind, this.hum]) this._set(n.g, 0, 0.1); }

  thump(power = 0.5) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500 + power * 600;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * power + 0.1, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + 0.4);
  }
  blip(freq = 660, dur = 0.08, type = 'sine', vol = 0.15) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  click() { this.blip(880, 0.05, 'triangle', 0.08); }
  trick(big = false) { this.blip(big ? 784 : 660, 0.12, 'triangle', 0.12); setTimeout(() => this.blip(big ? 1175 : 990, 0.18, 'triangle', 0.12), 90); }
  gate(n = 1) { this.blip(520 * Math.pow(1.0595, Math.min(12, n * 1.5)), 0.09, 'sine', 0.09); }
  coins() { this.blip(1320, 0.08, 'sine', 0.1); setTimeout(() => this.blip(1760, 0.14, 'sine', 0.1), 70); }
  bail() { this.blip(180, 0.3, 'sawtooth', 0.06); this.thump(0.9); }

  // a slow chord loop for the menus: original, generated on the fly
  music(on) {
    if (!this.ctx) return;
    this._musicWanted = on && this.musicOn;
    this.musicGain.gain.setTargetAtTime(this._musicWanted ? 0.12 : 0, this.ctx.currentTime, 0.8);
    if (this._musicWanted && !this._musicTimer) this._musicLoop();
  }
  _musicLoop() {
    const chords = [[57, 64, 67, 71], [53, 60, 64, 69], [48, 55, 59, 64], [55, 62, 66, 69]];
    let i = 0;
    const play = () => {
      if (!this._musicWanted) { this._musicTimer = 0; return; }
      const c = this.ctx, t = c.currentTime;
      for (const n of chords[i % chords.length]) {
        const o = c.createOscillator(); o.type = 'triangle';
        o.frequency.value = 440 * Math.pow(2, (n - 69) / 12);
        o.detune.value = (Math.random() - 0.5) * 8;
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
        o.connect(f); f.connect(g); g.connect(this.musicGain); o.start(t); o.stop(t + 4.8);
      }
      // a soft bell melody on top
      for (let k = 0; k < 3; k++) {
        const ch = chords[i % chords.length];
        const n = ch[(k * 2 + i) % 4] + 12;
        const tt = t + 0.6 + k * 1.2;
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 440 * Math.pow(2, (n - 69) / 12);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.08, tt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, tt + 1.6);
        o.connect(g); g.connect(this.musicGain); o.start(tt); o.stop(tt + 1.7);
      }
      i++;
      this._musicTimer = setTimeout(play, 4200);
    };
    play();
  }
}
