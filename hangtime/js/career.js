// Money, XP, levels, the garage catalogue (bikes, upgrades, riding gear) and the save file.

export const BIKES = [
  { id: 'rookie', name: 'Rookie 125', tag: '2-stroke · starter', price: 0, level: 1, accel: 9.5, top: 25, turn: 1.0, rot: 0.8, land: 0.0, sound: '2t', pitch: 1.25, color: '#ff6a00', fork: '#c9ccd2' },
  { id: 'viper', name: 'Viper 250F', tag: '4-stroke · light', price: 6000, level: 1, accel: 10.5, top: 27, turn: 1.08, rot: 0.92, land: 0.04, sound: '4t', pitch: 1.1, color: '#1f7bff', fork: '#d4a640' },
  { id: 'torque', name: 'Torque 350', tag: '4-stroke · all-rounder', price: 15000, level: 2, accel: 12.0, top: 30, turn: 1.1, rot: 1.0, land: 0.07, sound: '4t', pitch: 0.95, color: '#18b04a', fork: '#d4a640' },
  { id: 'apex', name: 'Apex 450F', tag: '4-stroke · big power', price: 32000, level: 4, accel: 13.6, top: 33, turn: 1.12, rot: 1.06, land: 0.1, sound: '4t', pitch: 0.82, color: '#e3262f', fork: '#d4a640' },
  { id: 'phantom', name: 'Phantom 450 Works', tag: 'Factory race bike', price: 60000, level: 6, accel: 15.2, top: 36, turn: 1.18, rot: 1.16, land: 0.14, sound: '4t', pitch: 0.86, color: '#16171c', fork: '#d4a640' },
  { id: 'volt', name: 'Volt-X Electric', tag: 'Electric · instant torque', price: 90000, level: 8, accel: 17.0, top: 38, turn: 1.22, rot: 1.25, land: 0.16, sound: 'ev', pitch: 1, color: '#f4f6f8', fork: '#4fd3ff' },
];

export const UPGRADES = [
  { id: 'engine', name: 'Engine', desc: 'Faster acceleration', max: 5 },
  { id: 'exhaust', name: 'Exhaust', desc: 'Higher top speed', max: 5 },
  { id: 'suspension', name: 'Suspension', desc: 'Softer, safer landings', max: 5 },
  { id: 'tires', name: 'Tires', desc: 'More grip in corners', max: 5 },
  { id: 'frame', name: 'Light frame', desc: 'Faster flips and spins', max: 5 },
];

export const PLASTICS = ['#ff6a00', '#e3262f', '#1f7bff', '#18b04a', '#ffd400', '#16171c', '#f4f6f8', '#9b3cff', '#00c2c7', '#ff4fa3'];

export function upgradePrice(bike, upg, lvl) {
  const tier = 1 + BIKES.findIndex(b => b.id === bike.id) * 0.5;
  return Math.round((600 + lvl * lvl * 450) * tier / 50) * 50;
}

// Riding gear. kit = jersey + pants.
export const GEAR = {
  helmet: [
    { id: 'h-white', name: 'Plain White', price: 0, c1: '#f2f3f5', c2: '#1b1d22' },
    { id: 'h-orange', name: 'Blaze', price: 800, c1: '#ff6a00', c2: '#16171c' },
    { id: 'h-blue', name: 'Ocean Stripe', price: 1200, c1: '#1f5bff', c2: '#ffffff' },
    { id: 'h-black', name: 'Stealth Matte', price: 2500, c1: '#1a1b20', c2: '#ff2a2a' },
    { id: 'h-gold', name: 'Champion Gold', price: 8000, c1: '#e8b730', c2: '#111111', level: 5 },
  ],
  kit: [
    { id: 'k-black', name: 'Basic Black', price: 0, c1: '#22242a', c2: '#3a3d46', c3: '#d0d3d8' },
    { id: 'k-orange', name: 'Roost Orange', price: 1500, c1: '#ff6a00', c2: '#1b1c21', c3: '#ffffff' },
    { id: 'k-blue', name: 'Factory Blue', price: 2500, c1: '#1f4fd8', c2: '#ffffff', c3: '#ff3b30' },
    { id: 'k-red', name: 'Clay Red', price: 3500, c1: '#c8231f', c2: '#f4f4f4', c3: '#16171c' },
    { id: 'k-camo', name: 'Forest Camo', price: 5000, c1: '#4d5b32', c2: '#2a301c', c3: '#c9b88a' },
    { id: 'k-neon', name: 'Neon Rush', price: 9000, c1: '#b6ff1a', c2: '#141414', c3: '#ff2ea6', level: 4 },
    { id: 'k-gold', name: 'Gold Legend', price: 20000, c1: '#f2c230', c2: '#141414', c3: '#ffffff', level: 8 },
  ],
  gloves: [
    { id: 'g-grey', name: 'Grey', price: 0, c1: '#8b8f98', c2: '#2b2d33' },
    { id: 'g-black', name: 'Black', price: 400, c1: '#1c1d22', c2: '#ff6a00' },
    { id: 'g-white', name: 'White', price: 600, c1: '#f0f0f2', c2: '#1f5bff' },
    { id: 'g-red', name: 'Red', price: 800, c1: '#d42a24', c2: '#f4f4f4' },
    { id: 'g-neon', name: 'Neon', price: 1500, c1: '#b6ff1a', c2: '#141414' },
  ],
  boots: [
    { id: 'b-black', name: 'Black', price: 0, c1: '#1d1e23', c2: '#8f939b' },
    { id: 'b-white', name: 'White', price: 900, c1: '#eceef1', c2: '#1d1e23' },
    { id: 'b-orange', name: 'Orange', price: 1400, c1: '#ff6a00', c2: '#1d1e23' },
    { id: 'b-blue', name: 'Blue', price: 1400, c1: '#1f5bff', c2: '#eceef1' },
  ],
  goggles: [
    { id: 'o-clear', name: 'Clear Lens', price: 0, lens: '#ffffff', tint: [1, 1, 1], strength: 0 },
    { id: 'o-smoke', name: 'Smoke Lens', price: 700, lens: '#3a3d44', tint: [0.92, 0.94, 0.98], strength: 0.18 },
    { id: 'o-orange', name: 'Orange Lens', price: 1200, lens: '#ff8a1a', tint: [1.08, 0.97, 0.82], strength: 0.28 },
    { id: 'o-blue', name: 'Blue Mirror', price: 1800, lens: '#2a7bff', tint: [0.9, 0.98, 1.1], strength: 0.25 },
    { id: 'o-gold', name: 'Gold Iridium', price: 3500, lens: '#ffc21a', tint: [1.1, 1.02, 0.84], strength: 0.3, level: 3 },
  ],
};
export const GEAR_SLOTS = [['helmet', 'Helmet'], ['kit', 'Jersey & pants'], ['gloves', 'Gloves'], ['boots', 'Boots'], ['goggles', 'Goggles']];

export const TRICKS = [
  { id: 'superman', name: 'Superman', key: 'Q', pad: 'A', level: 1, value: 260 },
  { id: 'nohander', name: 'No-Hander', key: 'E', pad: 'B', level: 1, value: 180 },
  { id: 'nacnac', name: 'Nac-Nac', key: 'F', pad: 'X', level: 2, value: 300 },
  { id: 'cancan', name: 'Can-Can', key: 'G', pad: 'Y', level: 3, value: 340 },
  { id: 'heelclicker', name: 'Heel Clicker', key: 'X', pad: 'RB', level: 5, value: 520 },
];

export function xpForLevel(l) { return 1500 + (l - 1) * 1000; } // XP needed to go from level l to l+1
export const MAX_LEVEL = 20;

const KEY = 'hangtime-save-v1';

export const fmtMoney = n => '$' + Math.round(n).toLocaleString('en-US');

export class Career {
  constructor() {
    this.data = this._load();
  }
  _fresh() {
    const bikes = {};
    bikes.rookie = { owned: true, up: { engine: 0, exhaust: 0, suspension: 0, tires: 0, frame: 0 }, color: BIKES[0].color };
    return {
      money: 1500, xp: 0, level: 1, bike: 'rookie', bikes,
      gearOwned: ['h-white', 'k-black', 'g-grey', 'b-black', 'o-clear'],
      gear: { helmet: 'h-white', kit: 'k-black', gloves: 'g-grey', boots: 'b-black', goggles: 'o-clear' },
      best: {}, done: {}, tokens: {}, lastMap: 'clay',
      stats: { jumps: 0, flips: 0, bestAir: 0, bestDist: 0, bestScore: 0 },
      settings: { quality: null, fov: 82, assist: 0.6, volume: 0.8, camera: 'fp', sens: 1, hour: null, weather: 'clear', clock: false },
      seenHelp: false,
    };
  }
  _load() {
    const base = this._fresh();
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return base;
      const d = JSON.parse(raw);
      return { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) }, stats: { ...base.stats, ...(d.stats || {}) }, gear: { ...base.gear, ...(d.gear || {}) } };
    } catch (e) { return base; }
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* private mode */ } }
  reset() { this.data = this._fresh(); this.save(); }

  get money() { return this.data.money; }
  get level() { return this.data.level; }
  bikeDef(id = this.data.bike) { return BIKES.find(b => b.id === id) || BIKES[0]; }
  bikeState(id = this.data.bike) { return this.data.bikes[id]; }

  /** final riding numbers for the current bike with its upgrades */
  spec() {
    const b = this.bikeDef(), s = this.bikeState();
    const u = s.up;
    return {
      ...b,
      accel: b.accel * (1 + u.engine * 0.07),
      top: b.top * (1 + u.exhaust * 0.045),
      landTol: 0.55 + b.land + u.suspension * 0.045,
      impact: 17 + u.suspension * 1.6 + b.land * 12,
      grip: b.turn * (1 + u.tires * 0.05),
      rot: b.rot * (1 + u.frame * 0.07),
      engBrake: b.sound === '2t' ? 0.3 : b.sound === 'ev' ? 0.7 : 0.6, // 4-strokes hold back more off the gas; EVs regen
      color: s.color,
    };
  }

  addMoney(n) { this.data.money += Math.round(n); }
  /** add XP; returns the number of levels gained */
  addXp(n) {
    const d = this.data; let gained = 0;
    d.xp += Math.round(n);
    while (d.level < MAX_LEVEL && d.xp >= xpForLevel(d.level)) { d.xp -= xpForLevel(d.level); d.level++; gained++; }
    return gained;
  }
  spend(n) { if (this.data.money < n) return false; this.data.money -= n; this.save(); return true; }
}
