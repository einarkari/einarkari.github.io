// Synthesised sound: engine, wind, landings, crashes and the cash register.
export class Sound {
  constructor() { this.ctx = null; this.vol = 0.8; this.muted = false; this.type = '2t'; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.vol; this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.connect(this.master);
    this.out = comp;
    // engine
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    this.o3 = ctx.createOscillator(); this.o3.type = 'sine';
    const g1 = ctx.createGain(); g1.gain.value = 0.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    this.g3 = ctx.createGain(); this.g3.gain.value = 0;
    this.shaper = ctx.createWaveShaper(); this.shaper.curve = distCurve(18);
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 900; this.lp.Q.value = 2;
    this.am = ctx.createGain(); this.am.gain.value = 0.6;
    this.lfo = ctx.createOscillator(); this.lfo.type = 'square';
    this.lfoG = ctx.createGain(); this.lfoG.gain.value = 0.35;
    this.lfo.connect(this.lfoG); this.lfoG.connect(this.am.gain);
    this.eng = ctx.createGain(); this.eng.gain.value = 0;
    this.o1.connect(g1); this.o2.connect(g2); g1.connect(this.shaper); g2.connect(this.shaper);
    this.shaper.connect(this.lp); this.lp.connect(this.am); this.am.connect(this.eng);
    this.o3.connect(this.g3); this.g3.connect(this.eng);
    this.eng.connect(this.out);
    for (const o of [this.o1, this.o2, this.o3, this.lfo]) o.start();
    // wind
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    const wn = ctx.createBufferSource(); wn.buffer = nb; wn.loop = true;
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 700; this.windF.Q.value = 0.6;
    this.wind = ctx.createGain(); this.wind.gain.value = 0;
    wn.connect(this.windF); this.windF.connect(this.wind); this.wind.connect(this.out); wn.start();
    // tyre on dirt
    const dn = ctx.createBufferSource(); dn.buffer = nb; dn.loop = true; dn.playbackRate.value = 0.7;
    this.dirtF = ctx.createBiquadFilter(); this.dirtF.type = 'lowpass'; this.dirtF.frequency.value = 500;
    this.dirtG = ctx.createGain(); this.dirtG.gain.value = 0;
    dn.connect(this.dirtF); this.dirtF.connect(this.dirtG); this.dirtG.connect(this.out); dn.start();
    this.setBike(this.type, this.pitch || 1);
  }

  setBike(type, pitch = 1) { this.type = type; this.pitch = pitch; }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = this.muted ? 0 : v; }
  toggleMute() { this.muted = !this.muted; this.setVolume(this.vol); return this.muted; }

  /** rpm 0..1, load 0..1, speed m/s */
  engine(rpm, load, speed, airborne, onDirt, active = true) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.06;
    const ev = this.type === 'ev';
    const base = this.type === '2t' ? 42 : 30, span = this.type === '2t' ? 150 : 112;
    const f = (base + span * rpm) * this.pitch;
    this.o1.frequency.setTargetAtTime(f, t, k);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, k);
    this.lfo.frequency.setTargetAtTime(this.type === '2t' ? f : f * 0.5, t, k);
    this.o3.frequency.setTargetAtTime(220 + rpm * 1500, t, k);
    this.lp.frequency.setTargetAtTime(500 + load * 2600 + rpm * 900, t, k);
    const vol = active ? (ev ? 0 : 0.14 + load * 0.16) : 0;
    this.eng.gain.setTargetAtTime(active ? 1 : 0, t, 0.1);
    this.am.gain.setTargetAtTime(vol * 2.2, t, k);
    this.g3.gain.setTargetAtTime(active && ev ? 0.03 + load * 0.05 : 0, t, k);
    this.wind.gain.setTargetAtTime(active ? Math.min(0.5, speed * speed * 0.0004 + (airborne ? 0.12 : 0)) : 0, t, 0.2);
    this.windF.frequency.setTargetAtTime(500 + speed * 25, t, 0.2);
    this.dirtG.gain.setTargetAtTime(active && !airborne ? Math.min(0.25, speed * 0.012) * (0.5 + onDirt * 0.5) : 0, t, 0.08);
  }

  _burst(dur, freq, gain, type = 'lowpass') {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain(); const t = c.currentTime;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  thump(strength) { this._burst(0.25 + strength * 0.2, 180 + strength * 120, Math.min(1, 0.25 + strength * 0.6)); }
  crash() { this._burst(0.9, 900, 0.9); this._burst(0.5, 160, 1); }
  tone(freqs, dur = 0.12, type = 'triangle', gain = 0.18, gap = 0.07) {
    if (!this.ctx) return;
    const c = this.ctx;
    freqs.forEach((fq, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * gap;
      o.type = type; o.frequency.value = fq;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.02);
    });
  }
  cash() { this.tone([1318, 1760, 2093], 0.18, 'triangle', 0.16, 0.06); }
  trick() { this.tone([880, 1175], 0.12, 'square', 0.06, 0.05); }
  click() { this.tone([660], 0.05, 'square', 0.05); }
  token() { this.tone([988, 1318, 1568, 1976], 0.2, 'sine', 0.2, 0.07); }
  levelUp() { this.tone([523, 659, 784, 1046, 1318], 0.35, 'triangle', 0.2, 0.1); }
  fail() { this.tone([330, 247], 0.25, 'sawtooth', 0.06, 0.12); }
}

function distCurve(k) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; c[i] = (1 + k) * x / (1 + k * Math.abs(x)); }
  return c;
}
