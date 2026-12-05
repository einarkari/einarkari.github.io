// The five riding areas. Each one is an open world (about 1 km across) with a marked
// motocross loop plus free-ride ramps, hidden cash tokens and challenges.
export const GRAVITY = 11;

export const MAPS = [
  {
    id: 'clay', name: 'Red Clay Valley', level: 1, difficulty: 'Easy', seed: 1307,
    desc: 'Sun-baked red clay, round shade trees and a flowing loop with friendly tabletops.',
    terrain: { type: 'hills', amp: 16, scale: 330, amp2: 3.5, scale2: 70, flatten: 0.75 },
    colors: { grassA: '#4f6b2a', grassB: '#8c8d44', dirtA: '#8a3a1f', dirtB: '#c0643d', rock: '#7d5544', rockAmt: 0.5, snowH: 9999, dry: 0.25 },
    sky: { elevation: 46, azimuth: 205, turbidity: 5.5, rayleigh: 1.5, mie: 0.004, mieG: 0.82, exposure: 0.5, fog: '#bfd0e2', sun: '#fff1dc', sunI: 3.4, hemiSky: '#bcd4ff', hemiGround: '#6b4a32', hemiI: 0.75 },
    track: { rx: 250, rz: 175, cx: -20, cz: 10, pts: 13, wobble: 0.24, half: 5.2, avg: 13.5,
      pool: [{ t: 'table', H: 2.0, a: 25, v: 14 }, { t: 'double', H: 2.2, a: 27, v: 15 }, { t: 'rollers', A: 1.3, n: 3, l: 11 }, { t: 'table', H: 2.6, a: 27, v: 16 }, { t: 'whoops', A: 0.55, n: 8, l: 3.6 }, { t: 'step', H: 2.2, a: 29, v: 14, HL: 3.2 }] },
    ramps: [{ H: 3, a: 30, v: 15 }, { H: 3.5, a: 32, v: 16.5 }, { H: 4, a: 34, v: 18 }, { H: 5, a: 34, v: 20 }, { H: 3.5, a: 40, v: 16 }, { H: 6, a: 35, v: 22 }, { H: 2.6, a: 28, v: 14 }],
    trees: { type: 'broad', count: 2600, leaf: '#3d5a22', leaf2: '#6a7d2e', trunk: '#4b3a2c' },
    challenges: [
      { type: 'air', v: 1.5, reward: 400, label: 'Get 1.5 s of air in one jump' },
      { type: 'dist', v: 30, reward: 500, label: 'Jump 30 m in one go' },
      { type: 'trick', v: 'superman', reward: 400, label: 'Land a Superman' },
      { type: 'flip', v: 1, reward: 1200, label: 'Land a backflip' },
      { type: 'lap', v: 0, reward: 1000, label: 'Lap under {time}' },
      { type: 'tokens', v: 0, reward: 2000, label: 'Find all {n} cash tokens' },
    ],
  },
  {
    id: 'pine', name: 'Pine Ridge Sands', level: 1, difficulty: 'Medium', seed: 4242,
    desc: 'Deep sand between tall pines. Rollers, whoops and a fast triple to clear.',
    terrain: { type: 'dunes', amp: 13, scale: 260, amp2: 5, scale2: 55, flatten: 0.7 },
    colors: { grassA: '#56662f', grassB: '#8f8a52', dirtA: '#9c7d55', dirtB: '#cdb088', rock: '#8d7b62', rockAmt: 0.4, snowH: 9999, dry: 0.45 },
    sky: { elevation: 28, azimuth: 140, turbidity: 7, rayleigh: 1.8, mie: 0.005, mieG: 0.84, exposure: 0.48, fog: '#c7d3dc', sun: '#ffe7c4', sunI: 3.1, hemiSky: '#c3d6f0', hemiGround: '#7a6648', hemiI: 0.7 },
    track: { rx: 230, rz: 220, cx: 10, cz: -15, pts: 15, wobble: 0.3, half: 5.0, avg: 13,
      pool: [{ t: 'whoops', A: 0.75, n: 10, l: 3.4 }, { t: 'double', H: 2.6, a: 28, v: 16 }, { t: 'triple', H: 3.2, a: 30, v: 19 }, { t: 'rollers', A: 1.6, n: 4, l: 12 }, { t: 'table', H: 3, a: 28, v: 17 }, { t: 'step', H: 2.4, a: 30, v: 15, HL: 3.6 }] },
    ramps: [{ H: 3.5, a: 31, v: 16.5 }, { H: 4.5, a: 33, v: 18.5 }, { H: 6, a: 34, v: 22 }, { H: 4, a: 40, v: 17 }, { H: 7.5, a: 35, v: 24 }, { H: 5, a: 33, v: 20 }],
    trees: { type: 'pine', count: 3400, leaf: '#2f4a26', leaf2: '#4f6331', trunk: '#5a3f2b' },
    challenges: [
      { type: 'air', v: 2.2, reward: 600, label: 'Get 2.2 s of air' },
      { type: 'dist', v: 45, reward: 800, label: 'Jump 45 m' },
      { type: 'tricks', v: 2, reward: 900, label: '2 tricks in one jump' },
      { type: 'flip', v: 1, kind: 'front', reward: 1600, label: 'Land a frontflip' },
      { type: 'lap', v: 0, reward: 1400, label: 'Lap under {time}' },
      { type: 'tokens', v: 0, reward: 2500, label: 'Find all {n} cash tokens' },
    ],
  },
  {
    id: 'hills', name: 'Green Hill Freeride', level: 1, difficulty: 'Medium', seed: 9071,
    desc: 'Big rolling hills made for sending it. Hillside gaps and long, floaty drops.',
    terrain: { type: 'hills', amp: 34, scale: 300, amp2: 6, scale2: 80, flatten: 0.6 },
    colors: { grassA: '#557636', grassB: '#93934c', dirtA: '#6e5039', dirtB: '#9c7a59', rock: '#7c766a', rockAmt: 0.8, snowH: 9999, dry: 0.3 },
    sky: { elevation: 20, azimuth: 250, turbidity: 6.5, rayleigh: 2.0, mie: 0.005, mieG: 0.86, exposure: 0.5, fog: '#c9d2d8', sun: '#ffd9a8', sunI: 3.2, hemiSky: '#b9cdea', hemiGround: '#5b4a35', hemiI: 0.72 },
    track: { rx: 260, rz: 200, cx: 0, cz: 0, pts: 12, wobble: 0.26, half: 5.4, avg: 14,
      pool: [{ t: 'table', H: 2.6, a: 28, v: 16 }, { t: 'double', H: 3, a: 30, v: 18 }, { t: 'rollers', A: 2, n: 3, l: 14 }, { t: 'step', H: 2.6, a: 30, v: 16, HL: 4 }] },
    ramps: [{ H: 4, a: 32, v: 17.5 }, { H: 5, a: 33, v: 20 }, { H: 6.5, a: 35, v: 23 }, { H: 8, a: 35, v: 25 }, { H: 4.5, a: 40, v: 18 }, { H: 5.5, a: 33, v: 21 }, { H: 6, a: 36, v: 22 }],
    trees: { type: 'mixed', count: 2400, leaf: '#3a5424', leaf2: '#5f7330', trunk: '#4d3b2c' },
    challenges: [
      { type: 'air', v: 3, reward: 900, label: 'Get 3 s of air' },
      { type: 'dist', v: 55, reward: 1000, label: 'Jump 55 m' },
      { type: 'height', v: 12, reward: 900, label: 'Fly 12 m above the ground' },
      { type: 'flip', v: 1, reward: 1500, label: 'Land a backflip' },
      { type: 'score', v: 3000, reward: 1500, label: 'Score $3,000 in one jump' },
      { type: 'tokens', v: 0, reward: 3000, label: 'Find all {n} cash tokens' },
    ],
  },
  {
    id: 'canyon', name: 'Canyon Gaps', level: 5, difficulty: 'Hard', seed: 5150,
    desc: 'Desert mesas and huge gaps. Bring a big bike and commit, or eat dirt.',
    terrain: { type: 'canyon', amp: 10, scale: 300, amp2: 4, scale2: 60, flatten: 0.8, mesa: 34 },
    colors: { grassA: '#94824f', grassB: '#b89a64', dirtA: '#a9562f', dirtB: '#d38a55', rock: '#a65a3a', rockAmt: 1, snowH: 9999, dry: 0.8 },
    sky: { elevation: 58, azimuth: 170, turbidity: 9, rayleigh: 1.2, mie: 0.006, mieG: 0.8, exposure: 0.46, fog: '#dccbb4', sun: '#fff0d6', sunI: 3.8, hemiSky: '#cfdcf0', hemiGround: '#a0603c', hemiI: 0.8 },
    track: { rx: 210, rz: 180, cx: 0, cz: 20, pts: 12, wobble: 0.3, half: 5.2, avg: 15,
      pool: [{ t: 'triple', H: 3.6, a: 31, v: 21 }, { t: 'double', H: 3.2, a: 30, v: 19 }, { t: 'step', H: 3, a: 32, v: 18, HL: 4.6 }, { t: 'table', H: 3.6, a: 30, v: 20 }, { t: 'whoops', A: 0.9, n: 9, l: 3.8 }] },
    ramps: [{ H: 6, a: 34, v: 24 }, { H: 8, a: 35, v: 27 }, { H: 10, a: 34, v: 29 }, { H: 7, a: 40, v: 24 }, { H: 12, a: 33, v: 31, mega: true }, { H: 6.5, a: 34, v: 25 }],
    trees: { type: 'desert', count: 900, leaf: '#5d6b34', leaf2: '#8a8a48', trunk: '#6d5a40' },
    challenges: [
      { type: 'dist', v: 70, reward: 2000, label: 'Jump 70 m' },
      { type: 'air', v: 4, reward: 2000, label: 'Get 4 s of air' },
      { type: 'flip', v: 2, reward: 5000, label: 'Land a double backflip' },
      { type: 'tricks', v: 3, reward: 3000, label: '3 tricks in one jump' },
      { type: 'lap', v: 0, reward: 3000, label: 'Lap under {time}' },
      { type: 'tokens', v: 0, reward: 6000, label: 'Find all {n} cash tokens' },
    ],
  },
  {
    id: 'peak', name: 'Thunder Peak', level: 10, difficulty: 'Extreme', seed: 7777,
    desc: 'An alpine mountain at sunset. Massive downhill sends off the ridges and a mega ramp.',
    terrain: { type: 'mountain', amp: 30, scale: 260, amp2: 7, scale2: 70, flatten: 0.75, peak: 150 },
    colors: { grassA: '#3d5730', grassB: '#6d7442', dirtA: '#5b4535', dirtB: '#8a6a50', rock: '#6d6b69', rockAmt: 1, snowH: 95, dry: 0.2 },
    sky: { elevation: 13, azimuth: 285, turbidity: 8, rayleigh: 2.6, mie: 0.006, mieG: 0.9, exposure: 0.5, fog: '#c9b2a6', sun: '#ffb37a', sunI: 3.2, hemiSky: '#9fb3d6', hemiGround: '#4a3a30', hemiI: 0.78 },
    track: { rx: 200, rz: 150, cx: -40, cz: 120, pts: 12, wobble: 0.3, half: 5.2, avg: 15,
      pool: [{ t: 'triple', H: 3.8, a: 31, v: 21 }, { t: 'double', H: 3.4, a: 31, v: 20 }, { t: 'step', H: 3.2, a: 32, v: 18, HL: 5 }, { t: 'rollers', A: 2.2, n: 3, l: 14 }, { t: 'whoops', A: 1, n: 10, l: 4 }] },
    ramps: [{ H: 7, a: 34, v: 26 }, { H: 9, a: 35, v: 28 }, { H: 12, a: 33, v: 31, mega: true }, { H: 8, a: 40, v: 25 }, { H: 6, a: 34, v: 24 }, { H: 10, a: 36, v: 29 }, { H: 14, a: 34, v: 33, mega: true }],
    trees: { type: 'pine', count: 3000, leaf: '#26402a', leaf2: '#3f5733', trunk: '#4a3628' },
    challenges: [
      { type: 'dist', v: 90, reward: 4000, label: 'Jump 90 m' },
      { type: 'air', v: 5, reward: 4000, label: 'Get 5 s of air' },
      { type: 'flip', v: 2, kind: 'front', reward: 8000, label: 'Land a double frontflip' },
      { type: 'score', v: 12000, reward: 6000, label: 'Score $12,000 in one jump' },
      { type: 'lap', v: 0, reward: 5000, label: 'Lap under {time}' },
      { type: 'tokens', v: 0, reward: 10000, label: 'Find all {n} cash tokens' },
    ],
  },
];

/** approach speed (km/h, rounded) that carries you to the sweet spot of a jump */
export function recSpeed(spec) { return Math.round((Math.sqrt(spec.v * spec.v + 2 * GRAVITY * spec.H) + 1.2) * 3.6 / 5) * 5; }

export const SPONSORS = ['HANGTIME', 'ROOST ENERGY', 'CLAYWORKS', 'BRAAP OIL', 'SEND IT', 'TORQUE TIRES'];

// --- jump shapes --------------------------------------------------------------------
// A shape is { len, f(u) } where u runs along the jump in metres and f is extra height.

/**
 * kicker + (table deck | open gap | step-up) + landing. The landing follows the flight path of a
 * rider leaving the lip at speed v, measured from the lip height, so it works on sloped ground too.
 * abs(u, g, lipY) gives the surface height at distance u along the jump, where g is the natural
 * ground height there and lipY the height of the lip.
 */
export function jumpShape({ H, a, v, gap = false, HL = null, deck = null }) {
  const th = a * Math.PI / 180, tn = Math.tan(th);
  const R = v * v * Math.sin(2 * th) / GRAVITY; // range back to lip height
  const straight = 1.8; // last part of the kicker is a straight ramp so both wheels leave at the lip angle
  const H1 = Math.max(H * 0.35, H - straight * tn);
  const Lp = 2 * H1 / tn;
  const Ls = (H - H1) / tn;
  const Lk = Lp + Ls;
  const step = HL !== null;
  const hl = HL ?? H;
  const back = Math.max(2, H * 0.9);
  const face = Math.max(1.6, hl * 0.75);
  // riders hold the throttle up the face, so real launches come off a little faster than the approach
  // speed would give when coasting, and a touch flatter than the drawn lip; shape the landing for that
  const te = Math.tan(th * 0.94), Re = (v * 1.1) ** 2 * Math.sin(2 * th * 0.94) / GRAVITY;
  // Landing built from a family of launches: a slow launch (fLo) touches down at the top, a fast one (fHi)
  // near the bottom, each one on a slope close to its own flight path. Gaps get a landing a bit taller than
  // the lip so the speed window is wider; table tops stay flush with the lip.
  const open = gap || step;
  const apex = te * Re / 4, fLo = 0.9, fHi = 1.15;
  const Yt = open ? 0.3 * apex : 0, Yb = -0.9 * H;
  const LP = [];
  for (let k = 0; k <= 32; k++) {
    const f = fLo + (fHi - fLo) * k / 32, Rf = Re * f * f, y = Yt + (Yb - Yt) * k / 32;
    LP.push([(Rf + Math.sqrt(Rf * Rf - 4 * y * Rf / te)) / 2, y]);
  }
  const tail = (LP[31][1] - LP[32][1]) / (LP[32][0] - LP[31][0]);
  const landY = x => {
    if (x <= LP[0][0]) return Yt - 0.22;
    if (x >= LP[32][0]) return LP[32][1] - (x - LP[32][0]) * tail - 0.22;
    let k = 1; while (x > LP[k][0]) k++;
    const [x0, y0] = LP[k - 1], [x1, y1] = LP[k];
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0) - 0.22;
  };
  const xGround = LP[32][0] + (H * 0.1 + 0.3) / tail;
  const xg = step ? Math.max(R * 0.3, back + 1.5) : Math.max(R * 0.4, back + 1.5);
  const plateau = step ? xg + face + (deck ?? 9) : 0;
  const end = step ? plateau + (hl + 3) / Math.tan(0.42) : xGround + 10;
  const len = Lk + end;
  const r = 1.4;
  const soft = y => (y > r ? y : y < -r ? 0 : (y + r) * (y + r) / (4 * r));
  const kick = u => (u <= Lp ? H1 * (u / Lp) * (u / Lp) : H1 + (u - Lp) * tn);
  const abs = (u, g, lipY) => {
    if (u <= 0) return g;
    if (u <= Lk) return g + kick(u);
    const x = u - Lk;
    if (step) {
      const top = lipY + hl - H;
      if (x < back) return g + (lipY - g) * (1 - x / back);
      if (x < xg) return g;
      if (x < xg + face) { const t = (x - xg) / face; return g + (top - g) * Math.sin(t * Math.PI / 2); }
      if (x < plateau) return top;
      return g + soft(top - (x - plateau) * Math.tan(0.42) - g);
    }
    const land = lipY + landY(x);
    if (open && x < xg + face) {
      if (x < back) return g + (lipY - g) * (1 - x / back);
      if (x < xg) return g;
      const t = (x - xg) / face;
      return g + Math.max(0, (land - g) * Math.sin(t * Math.PI / 2));
    }
    return g + soft(land - g);
  };
  return { len, abs, R, lipAt: Lk, H, v, th, hl, jump: true };
}

export function bumpsShape({ A, n, l }) {
  const len = n * l;
  const f = u => (u <= 0 || u >= len) ? 0 : A * Math.pow(Math.sin(Math.PI * u / l), 2);
  return { len, abs: (u, g) => g + f(u), lipAt: 0, H: 0 };
}

export function featureShape(spec) {
  switch (spec.t) {
    case 'table': return jumpShape({ H: spec.H, a: spec.a, v: spec.v });
    case 'double': return jumpShape({ H: spec.H, a: spec.a, v: spec.v, gap: true });
    case 'triple': return jumpShape({ H: spec.H, a: spec.a, v: spec.v, gap: true });
    case 'step': return jumpShape({ H: spec.H, a: spec.a, v: spec.v, HL: spec.HL, deck: 10 });
    case 'rollers':
    case 'whoops': return bumpsShape(spec);
  }
  return { len: 10, f: () => 0 };
}
