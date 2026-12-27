// Gear catalogue, the daily shop, daily challenges and the player's saved progress.
import { DEFAULT_LOOK } from './skier.js?v=19';
import { rng } from './util.js?v=19';

export const SLOTS = [
  { id: 'skis', name: 'Skis & boards' }, { id: 'jacket', name: 'Jacket' }, { id: 'pants', name: 'Pants' },
  { id: 'helmet', name: 'Helmet' }, { id: 'goggles', name: 'Goggles' }, { id: 'gloves', name: 'Gloves' }, { id: 'poles', name: 'Poles' },
];

const J = (id, name, color, color2, style, price) => ({ id: 'j-' + id, slot: 'jacket', name, price, look: { color, color2, style } });
const Pn = (id, name, color, style, price) => ({ id: 'p-' + id, slot: 'pants', name, price, look: { color, style } });
const H = (id, name, color, style, price) => ({ id: 'h-' + id, slot: 'helmet', name, price, look: { color, style } });
const Gg = (id, name, frame, lens, price) => ({ id: 'g-' + id, slot: 'goggles', name, price, look: { frame, lens } });
const Gl = (id, name, color, price) => ({ id: 'gl-' + id, slot: 'gloves', name, price, look: { color } });
const Po = (id, name, color, price) => ({ id: 'po-' + id, slot: 'poles', name, price, look: { color } });
const S = (id, name, top, base, accent, pattern, label, stats, price, blurb) => ({ id: 's-' + id, slot: 'skis', name, price, look: { top, base, accent, pattern, label }, stats, blurb });

// snowboards sit in the same slot as skis: equipping one turns the rider into a snowboarder
const B = (id, name, top, base, accent, pattern, label, stats, price, blurb) => ({ id: 'b-' + id, slot: 'skis', board: true, name, price, look: { top, base, accent, pattern, label, kind: 'board' }, stats, blurb });

export const ITEMS = [
  B('fonn', 'Fönn Park Board', '#1d2330', '#e8402e', '#ff6a3d', 'stripe', 'FÖNN', { speed: 0.45, pop: 0.5, spin: 0.55, grip: 0.5 }, 0, 'A soft twin board for learning the park. Free for every rider.'),
  B('ash', 'Aska 154', '#d9d4cb', '#1b1d22', '#2b2f38', 'peaks', 'ASKA', { speed: 0.6, pop: 0.65, spin: 0.6, grip: 0.6 }, 2400, 'Medium flex twin that pops off anything.'),
  B('lava', 'Hraun Board Pro', '#141414', '#e8562a', '#ff7a3d', 'chevron', 'HRAUN', { speed: 0.75, pop: 0.75, spin: 0.6, grip: 0.7 }, 5200, 'Stiff and fast for the big tables.'),
  S('park100', 'Fönn Park 100', '#e8402e', '#16181c', '#ffffff', 'stripe', 'FÖNN', { speed: 0.45, pop: 0.5, spin: 0.5, grip: 0.5 }, 0, 'The all-rounder every rider starts on.'),
  S('jib88', 'Krummi Jib 88', '#111318', '#111318', '#d9dde3', 'flakes', 'KRUMMI', { speed: 0.35, pop: 0.6, spin: 0.75, grip: 0.4 }, 1800, 'Soft and short. Spins fast, presses easy.'),
  S('glacier', 'Jökull Twin', '#dfe9f2', '#1b4d7a', '#2f7dd1', 'peaks', 'JÖKULL', { speed: 0.6, pop: 0.6, spin: 0.55, grip: 0.6 }, 2600, 'A stiffer twin for bigger tables.'),
  S('lava', 'Hraun Pro', '#1a1a1a', '#e8562a', '#ff7a3d', 'chevron', 'HRAUN', { speed: 0.7, pop: 0.7, spin: 0.55, grip: 0.65 }, 4200, 'Stable at speed, pops hard off the lip.'),
  S('aurora', 'Norðurljós 104', '#0d2a2a', '#0d2a2a', '#5ee0b0', 'fade', 'AURORA', { speed: 0.65, pop: 0.75, spin: 0.75, grip: 0.6 }, 6500, 'Built for slopestyle: pop, spin and edge hold.'),
  S('puffin', 'Lundi Rocker', '#f4f1ea', '#222', '#f28c28', 'split', 'LUNDI', { speed: 0.5, pop: 0.55, spin: 0.7, grip: 0.45 }, 2200, 'Playful rocker that loves the jib garden.'),
  S('storm', 'Stormur 112', '#2a3140', '#121418', '#9fb3c8', 'stripe', 'STORMUR', { speed: 0.85, pop: 0.6, spin: 0.45, grip: 0.75 }, 5400, 'Charger. Fast and planted on steep lines.'),
  S('gold', 'Gullfoss LTD', '#c9a227', '#141414', '#fff3c4', 'peaks', 'GULLFOSS', { speed: 0.8, pop: 0.85, spin: 0.8, grip: 0.8 }, 12000, 'Limited run. The best ski on the mountain.'),

  J('charcoal', 'Kol Parka', '#2f2d2b', '#c4511f', 'band', 0),
  J('teal', 'Glacier Parka', '#1f7f7d', '#16191f', 'band', 0),
  J('ember', 'Ember Parka', '#d8452f', '#1b1d22', 'band', 900),
  J('snowdrift', 'Snowdrift Parka', '#eef1f4', '#7d8a99', 'band', 1100),
  J('moss', 'Moss Anorak', '#5f6b3a', '#2b2f20', 'shell', 900),
  J('midnight', 'Midnight Parka', '#1c2233', '#3f6fd8', 'band', 1200),
  J('lupine', 'Lupine Shell', '#7b5bd6', '#2a1f4d', 'shell', 1300),
  J('sand', 'Black Sand Shell', '#2a2a2c', '#c9a227', 'shell', 1000),
  J('rose', 'Rósa Puffer', '#ef9bb5', '#fff1f5', 'puffy', 1200),
  J('sun', 'Midnight Sun Parka', '#f5b72c', '#232323', 'band', 1400),
  J('ice', 'Ice Cave Shell', '#9fd8f2', '#2c5d7a', 'shell', 1100),
  J('olive', 'Hekla Puffer', '#7d8a5c', '#efe6d0', 'puffy', 1000),
  J('signal', 'Signal Shell', '#ff5a36', '#ffffff', 'plain', 1500),

  Pn('rust', 'Rust Pants', '#c4511f', 'baggy', 0),
  Pn('navy', 'Storm Navy Pants', '#2a3140', 'baggy', 0),
  Pn('black', 'Basalt Pants', '#17181c', 'baggy', 500),
  Pn('white', 'Whiteout Pants', '#e9edf1', 'baggy', 700),
  Pn('khaki', 'Tundra Pants', '#8c8263', 'baggy', 600),
  Pn('red', 'Lava Pants', '#b5312a', 'slim', 650),
  Pn('blue', 'Fjord Pants', '#3466a8', 'baggy', 600),
  Pn('grey', 'Slate Pants', '#5d6670', 'slim', 550),
  Pn('purple', 'Lupine Pants', '#4b3a7e', 'baggy', 700),
  Pn('pink', 'Rósa Pants', '#f2c6d3', 'baggy', 700),

  H('basalt', 'Basalt Helmet', '#1c1e22', 'helmet', 0),
  H('white', 'Glacier Helmet', '#eef1f4', 'helmet', 400),
  H('red', 'Signal Helmet', '#d8452f', 'helmet', 450),
  H('gold', 'Gold Helmet', '#c9a227', 'helmet', 900),
  H('mint', 'Mint Helmet', '#7fd4b5', 'helmet', 500),
  H('beanie-r', 'Red Beanie', '#c8322b', 'beanie', 300),
  H('beanie-g', 'Grey Beanie', '#7b828c', 'beanie', 300),
  H('beanie-y', 'Mustard Beanie', '#d9a12a', 'beanie', 350),

  Gg('silver', 'Silver Mirror', '#e9ecef', 'silver', 0),
  Gg('gold', 'Gold Mirror', '#1c1e22', 'gold', 500),
  Gg('blue', 'Fjord Mirror', '#ffffff', 'blue', 500),
  Gg('red', 'Fire Mirror', '#1c1e22', 'red', 500),
  Gg('green', 'Moss Mirror', '#2a2d33', 'green', 450),
  Gg('rose', 'Rose Lens', '#f4f1ea', 'rose', 450),
  Gg('smoke', 'Smoke Lens', '#141416', 'smoke', 300),

  Gl('black', 'Black Mitts', '#15171b', 0),
  Gl('tan', 'Leather Mitts', '#a8774a', 400),
  Gl('red', 'Red Mitts', '#c8322b', 300),
  Gl('white', 'White Mitts', '#eef1f4', 300),

  Po('alu', 'Alu Poles', '#b9c0c9', 0),
  Po('black', 'Carbon Poles', '#1b1d21', 400),
  Po('orange', 'Signal Poles', '#ff5a36', 350),
  Po('blue', 'Fjord Poles', '#2f7dd1', 350),

  // the Aurora set can't be bought: one piece for each day with an hour of play, in this order
  ...[
    Gl('aurora', 'Aurora Mitts', '#5ee0b0', 0),
    Po('aurora', 'Aurora Poles', '#5ee0b0', 0),
    Gg('aurora', 'Aurora Mirror', '#5ee0b0', 'green', 0),
    H('aurora', 'Aurora Helmet', '#123c3a', 'helmet', 0),
    Pn('aurora', 'Aurora Pants', '#102b33', 'baggy', 0),
    J('aurora', 'Aurora Parka', '#0f3b3d', '#5ee0b0', 'band', 0),
    S('auroranight', 'Aurora Night 106', '#0b1626', '#0b1626', '#5ee0b0', 'peaks', 'AURORA', { speed: 0.7, pop: 0.75, spin: 0.75, grip: 0.65 }, 0, 'Earned with time on the mountain, never sold.'),
  ].map(i => ({ ...i, earn: true })),
];
export const EARNED = ITEMS.filter(i => i.earn);
export const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));

// full looks: a set of matching pieces, cheaper together
export const LOOKS = [
  { id: 'l-ember', name: 'Ember', items: ['j-ember', 'p-black', 'h-red', 'g-red'], bg: '#5a2018' },
  { id: 'l-snowdrift', name: 'Snowdrift', items: ['j-snowdrift', 'p-white', 'h-white', 'g-silver'], bg: '#59636d' },
  { id: 'l-moss', name: 'Mosi', items: ['j-moss', 'p-khaki', 'h-beanie-g', 'g-green'], bg: '#3a4026' },
  { id: 'l-midnight', name: 'Midnight', items: ['j-midnight', 'p-navy', 'h-basalt', 'g-blue'], bg: '#1c2440' },
  { id: 'l-lupine', name: 'Lupína', items: ['j-lupine', 'p-purple', 'h-white', 'g-rose'], bg: '#3a2b63' },
  { id: 'l-sand', name: 'Black Sand', items: ['j-sand', 'p-black', 'h-gold', 'g-gold'], bg: '#2b2a24' },
  { id: 'l-rose', name: 'Rósa', items: ['j-rose', 'p-pink', 'h-white', 'g-rose'], bg: '#6b3446' },
  { id: 'l-sun', name: 'Midnight Sun', items: ['j-sun', 'p-black', 'h-beanie-y', 'g-gold'], bg: '#5e4510' },
  { id: 'l-ice', name: 'Ice Cave', items: ['j-ice', 'p-blue', 'h-white', 'g-blue'], bg: '#204a63' },
  { id: 'l-hekla', name: 'Hekla', items: ['j-olive', 'p-grey', 'h-beanie-r', 'g-smoke'], bg: '#3d4230' },
  { id: 'l-signal', name: 'Signal', items: ['j-signal', 'p-grey', 'h-red', 'g-silver'], bg: '#5d2414' },
  { id: 'l-teal', name: 'Glacier', items: ['j-teal', 'p-navy', 'h-mint', 'g-silver'], bg: '#174c4b' },
];
for (const L of LOOKS) L.price = Math.round(L.items.reduce((s, id) => s + ITEM[id].price, 0) * 0.8 / 50) * 50;

export const SKIN_TONES = ['#f1c7a8', '#e2a985', '#c98d68', '#a86f4c', '#7d4f35', '#5a3825'];

const STARTER = ['s-park100', 'b-fonn', 'j-charcoal', 'p-rust', 'j-teal', 'p-navy', 'h-basalt', 'g-blue', 'g-silver', 'gl-black', 'po-alu'];
const KEY = 'fonn.save.v1';

export function dayKey(d = new Date()) { return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
function daySeed(d = new Date()) { return d.getFullYear() * 1000 + d.getMonth() * 40 + d.getDate(); }

/** today's shop: 8 looks and 6 single items, the same for everyone on the same day */
export function todaysShop(d = new Date()) {
  const r = rng(daySeed(d));
  const looks = LOOKS.slice().sort(() => r() - 0.5).slice(0, 8);
  const singles = ITEMS.filter(i => i.price > 0 && i.slot !== 'skis').sort(() => r() - 0.5).slice(0, 6);
  return { looks, singles, skis: ITEMS.filter(i => i.slot === 'skis' && !i.earn) };
}

export const CHALLENGE_POOL = [
  { id: 'spin720', text: 'Land a 720 or bigger', goal: 1, reward: 300, test: e => e.type === 'air' && e.deg >= 720 },
  { id: 'back', text: 'Land 3 backflips', goal: 3, reward: 350, test: e => e.type === 'air' && e.flips >= 1 && !e.front },
  { id: 'rail50', text: 'Slide 50 m of rails and boxes', goal: 50, reward: 250, test: e => e.type === 'grind', amount: e => e.dist },
  { id: 'grab5', text: 'Land 5 grabs', goal: 5, reward: 200, test: e => e.type === 'air' && e.grab },
  { id: 'run5k', text: 'Score 5,000 in one run', goal: 1, reward: 400, test: e => e.type === 'run' && e.score >= 5000 },
  { id: 'cork', text: 'Land a cork', goal: 1, reward: 450, test: e => e.type === 'air' && /Cork|Rodeo|Misty/.test(e.name) },
  { id: 'pipe', text: 'Land 4 tricks in Hraun pipe', goal: 4, reward: 300, test: e => e.type === 'air' && e.park === 'pipe' },
  { id: 'bigair', text: 'Land a trick on Tindur big air', goal: 1, reward: 300, test: e => e.type === 'air' && e.park === 'bigair' && e.pts > 0 },
  { id: 'speed', text: 'Reach 90 km/h', goal: 1, reward: 200, test: e => e.type === 'speed' && e.kmh >= 90 },
  { id: 'lift', text: 'Ride 2 drag lifts to the top', goal: 2, reward: 150, test: e => e.type === 'lift' },
  { id: 'switch', text: 'Land 3 switch tricks', goal: 3, reward: 300, test: e => e.type === 'air' && /^Switch/.test(e.name) },
];

export function todaysChallenges(d = new Date()) {
  const r = rng(daySeed(d) + 77);
  return CHALLENGE_POOL.slice().sort(() => r() - 0.5).slice(0, 3);
}

// play time goals: minutes on the mountain or in town today, and the flakes for getting there.
// `gear` gives the next piece of the Aurora set, and the flakes only once the rider has the whole set
export const TIME_GOALS = [
  { min: 5, reward: 100 }, { min: 15, reward: 200 }, { min: 30, reward: 350 }, { min: 60, reward: 600, gear: true },
];

export class Career {
  constructor() {
    this.data = this._load();
    this.listeners = [];
    this._checkDay();
  }
  _fresh() {
    return {
      v: 1, uid: '', name: '', coins: 1500, owned: STARTER.slice(),
      equip: { skis: 's-park100', jacket: 'j-charcoal', pants: 'p-rust', helmet: 'h-basalt', goggles: 'g-blue', gloves: 'gl-black', poles: 'po-alu' },
      mig: 3,
      skin: 2,
      who: 0, // 0 = the man, 1 = the woman
      stats: { points: 0, tricks: 0, bestTrick: null, bestTrickPts: 0, airTime: 0, railDist: 0, distance: 0, topSpeed: 0, runs: 0, bails: 0 },
      best: {}, bestTrick: {}, lastPark: '', day: '', ch: {}, chDone: {},
      played: 0, playedGear: '', // seconds played today, and the piece of gear they earned
      settings: { quality: '', volume: 0.8, music: true, sens: 1, cam: 1 },
    };
  }
  _load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && d.v === 1) {
        const f = this._fresh();
        // new starter kit (Dec 2026): everyone gets it, and riders still in the old default outfit switch to it
        if ((d.mig || 0) < 2) {
          d.owned = [...new Set([...(d.owned || []), ...STARTER])];
          const e = d.equip || {};
          if (e.jacket === 'j-teal' && e.pants === 'p-navy') { e.jacket = 'j-charcoal'; e.pants = 'p-rust'; if (e.goggles === 'g-silver') e.goggles = 'g-blue'; }
          d.mig = 2;
        }
        if ((d.mig || 0) < 3) { d.owned = [...new Set([...(d.owned || []), 'b-fonn'])]; d.mig = 3; } // snowboards (Dec 2026)
        return { ...f, ...d, stats: { ...f.stats, ...d.stats }, settings: { ...f.settings, ...d.settings }, equip: { ...f.equip, ...d.equip } };
      }
    } catch (e) { /* fresh */ }
    return this._fresh();
  }
  _checkDay() {
    const k = dayKey();
    if (this.data.day !== k) { this.data.day = k; this.data.ch = {}; this.data.chDone = {}; this.data.played = 0; this.data.playedGear = ''; this.save(); }
  }
  onChange(fn) { this.listeners.push(fn); }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* private mode */ }
    for (const fn of this.listeners) fn(this.data);
  }
  /** replace everything (cloud save from an account) */
  adopt(d) {
    if (!d || d.v !== 1) return;
    const settings = this.data.settings; // graphics and sound belong to the device, not the account
    this.data = { ...this._fresh(), ...d, settings };
    this._checkDay(); this.save();
  }
  /** a clean guest game, after signing out of an account */
  reset() { this.adopt(this._fresh()); }
  /** remember a run if it beats the best on that park; trick = its best trick */
  best(park, score, trick) {
    if (!(score > (this.data.best[park] || 0))) return false;
    this.data.best[park] = score;
    this.data.bestTrick[park] = trick || '';
    return true;
  }

  owns(id) { return this.data.owned.includes(id); }
  buy(ids, price) {
    if (this.data.coins < price) return false;
    this.data.coins -= price;
    for (const id of ids) if (!this.owns(id)) this.data.owned.push(id);
    this.save();
    return true;
  }
  equip(id) { const it = ITEM[id]; if (!it || !this.owns(id)) return; this.data.equip[it.slot] = id; this.save(); }
  addCoins(n) { this.data.coins += Math.round(n); this.save(); }

  look(equip = this.data.equip, skin = this.data.skin, who = this.data.who) {
    const L = JSON.parse(JSON.stringify(DEFAULT_LOOK));
    L.skin = SKIN_TONES[skin] || L.skin;
    L.who = who ? 1 : 0;
    for (const s of SLOTS) { const it = ITEM[equip[s.id]]; if (it) L[s.id] = { ...L[s.id], ...it.look }; }
    return L;
  }
  skiStats() { const it = ITEM[this.data.equip.skis]; return it ? it.stats : { speed: 0.5, pop: 0.5, spin: 0.5, grip: 0.5 }; }

  /** seconds played today */
  playedToday() { this._checkDay(); return this.data.played; }
  /** the next piece of gear to earn, if any is left */
  nextGear() { return EARNED.find(i => !this.owns(i.id)); }
  /** add play time; returns the goals reached by it as { min, flakes, item }. The caller saves now and then, a reached goal is saved at once */
  play(sec) {
    this._checkDay();
    const from = this.data.played, to = this.data.played = from + sec;
    const done = [];
    for (const g of TIME_GOALS) {
      if (from >= g.min * 60 || to < g.min * 60) continue;
      const item = g.gear && this.nextGear();
      if (item) { this.data.owned.push(item.id); this.data.playedGear = item.id; } else this.data.coins += g.reward;
      done.push({ min: g.min, flakes: item ? 0 : g.reward, item });
    }
    if (done.length) this.save();
    return done;
  }

  /** progress the daily challenges with a game event; returns challenges completed by it */
  event(e) {
    this._checkDay();
    const done = [];
    for (const c of todaysChallenges()) {
      if (this.data.chDone[c.id] || !c.test(e)) continue;
      this.data.ch[c.id] = (this.data.ch[c.id] || 0) + (c.amount ? c.amount(e) : 1);
      if (this.data.ch[c.id] >= c.goal) { this.data.chDone[c.id] = true; this.data.coins += c.reward; done.push(c); }
    }
    this.save();
    return done;
  }
}
