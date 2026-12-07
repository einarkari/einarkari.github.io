// Sound: a sampled dirt bike engine (three real recordings, crossfaded and pitched with the revs),
// plus synthesised wind, tyres, landings, crashes and the cash register.
// Engine recordings (all CC0, from freesound.org):
//   idle  - "motorcycle dirt bike motocross start idle, rev, stop..." by kyles (#450034)
//   mid   - "S22-11 2-Stroke dirt bike; small motorcycle" by craigsmith (#675214)
//   high  - "YZ5hhh" by vumseplutten1709 (#430916)
const LAYERS = [{ id: 'idle', f0: 36.1 }, { id: 'mid', f0: 95.4 }, { id: 'high', f0: 224.6 }];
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
    // tyre skid under hard braking
    const sk = ctx.createBufferSource(); sk.buffer = nb; sk.loop = true; sk.playbackRate.value = 1.3;
    this.skidF = ctx.createBiquadFilter(); this.skidF.type = 'bandpass'; this.skidF.frequency.value = 1100; this.skidF.Q.value = 0.9;
    this.skidG = ctx.createGain(); this.skidG.gain.value = 0;
    sk.connect(this.skidF); this.skidF.connect(this.skidG); this.skidG.connect(this.out); sk.start();
    this.setBike(this.type, this.pitch || 1);
    this._loadSamples();
  }

  async _loadSamples() {
    const ctx = this.ctx;
    try {
      const bufs = await Promise.all(LAYERS.map(l => fetch(new URL(`../audio/${l.id}.wav`, import.meta.url)).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no)))));
      // throttle opens the sound up; off throttle it's muffled, like the real thing
      this.sTone = ctx.createBiquadFilter(); this.sTone.type = 'lowpass'; this.sTone.frequency.value = 2500; this.sTone.Q.value = 0.7;
      this.sBody = ctx.createBiquadFilter(); this.sBody.type = 'peaking'; this.sBody.frequency.value = 140; this.sBody.gain.value = 3; this.sBody.Q.value = 0.8;
      this.sOut = ctx.createGain(); this.sOut.gain.value = 0;
      this.sTone.connect(this.sBody); this.sBody.connect(this.sOut); this.sOut.connect(this.out);
      this.layers = LAYERS.map((l, i) => {
        const src = ctx.createBufferSource(); src.buffer = bufs[i]; src.loop = true;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(g); g.connect(this.sTone);
        src.start(ctx.currentTime, Math.random() * bufs[i].duration);
        return { ...l, src, g };
      });
      this.sampled = true;
    } catch (e) { this.sampled = false; /* keep the synth engine */ }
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
    const vol = active ? (ev || this.sampled ? 0 : 0.14 + load * 0.16) : 0;
    if (this.sampled) {
      // engine firing frequency: ~36 Hz at idle up to ~270 Hz at the limiter (2-strokes rev a bit higher)
      const rn = Math.min(1, Math.max(0, (rpm - 0.17) / 0.83)); // the game idles at rpm ~0.18
      const F = (36 + rn * (this.type === '2t' ? 240 : 205)) * (0.75 + this.pitch * 0.25);
      const sm = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
      const w = [1 - sm(48, 88, F), sm(48, 88, F) * (1 - sm(135, 195, F)), sm(135, 195, F)];
      this.layers.forEach((l, i) => {
        l.src.playbackRate.setTargetAtTime(F / l.f0, t, 0.05);
        l.g.gain.setTargetAtTime(Math.sqrt(w[i]), t, 0.06);
      });
      this.sTone.frequency.setTargetAtTime(1300 + load * 4200 + rpm * 1500, t, 0.06);
      this.sBody.gain.setTargetAtTime(this.type === '2t' ? 1 : 5, t, 0.2);
      this.sOut.gain.setTargetAtTime(active && !ev ? 0.3 + load * 0.28 + rpm * 0.12 : 0, t, 0.07);
    }
    this.eng.gain.setTargetAtTime(active ? 1 : 0, t, 0.1);
    this.am.gain.setTargetAtTime(vol * 2.2, t, k);
    this.g3.gain.setTargetAtTime(active && ev ? 0.03 + load * 0.05 : 0, t, k);
    this.wind.gain.setTargetAtTime(active ? Math.min(0.5, speed * speed * 0.0004 + (airborne ? 0.12 : 0)) : 0, t, 0.2);
    this.windF.frequency.setTargetAtTime(500 + speed * 25, t, 0.2);
    this.dirtG.gain.setTargetAtTime(active && !airborne ? Math.min(0.25, speed * 0.012) * (0.5 + onDirt * 0.5) : 0, t, 0.08);
  }

  /** steady rain hiss (0..1) */
  rain(v) {
    if (!this.ctx) return;
    if (!this.rainG) {
      const ctx = this.ctx, nb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      this.rainG = ctx.createGain(); this.rainG.gain.value = 0;
      src.connect(hp); hp.connect(lp); lp.connect(this.rainG); this.rainG.connect(this.out); src.start();
    }
    this.rainG.gain.setTargetAtTime(v * 0.16, this.ctx.currentTime, 0.5);
  }
  /** distant thunder: a low rolling rumble */
  thunder(delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + delay, len = 3.5;
    const nb = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = nb.getChannelData(0);
    let b = 0; for (let i = 0; i < d.length; i++) { b = b * 0.985 + (Math.random() * 2 - 1) * 0.15; d[i] = b; }
    const src = ctx.createBufferSource(); src.buffer = nb;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t + 0.08); g.gain.exponentialRampToValueAtTime(0.4, t + 0.8); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(lp); lp.connect(g); g.connect(this.out); src.start(t); src.stop(t + len);
  }

  /** 0..1 how hard the tyres are skidding */
  skid(v) { if (this.skidG) this.skidG.gain.setTargetAtTime(Math.min(0.35, v * 0.35), this.ctx.currentTime, 0.05); }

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
