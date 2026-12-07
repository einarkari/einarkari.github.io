// Hangtime MX: game setup, menus, the ride loop, cameras, scoring and the HUD.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { MAPS } from './maps.js';
import { Terrain, makeDetailTexture, makeTerrainMaterial, PLAY, HALF } from './terrain.js';
import { World } from './world.js';
import { Atmosphere, WEATHER } from './atmosphere.js';
import { BikeModel, Rider, loadRiderModel, POSES, blendPose, clonePose, GRIP_L, GRIP_R, PEG_L, PEG_R } from './models.js';
import { BikePhysics } from './bike.js';
import { Dust, GradeShader } from './fx.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { Career, BIKES, UPGRADES, PLASTICS, upgradePrice, GEAR, GEAR_SLOTS, TRICKS, xpForLevel, fmtMoney } from './career.js';
import { clamp, lerp } from './noise.js';

const $ = id => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
if (isTouch) document.body.classList.add('touch');

const QUALITY = {
  low: { pr: 1, shadow: 1024, shadowRange: 40, msaa: 0, bloom: false, grass: false, grassRadius: 0, grassCell: 2, trees: 0.45, terrainSteps: [2, 4, 8, 16], fogNear: 90, fogFar: 650 },
  medium: { pr: 1.25, shadow: 2048, shadowRange: 50, msaa: 0, bloom: false, grass: true, grassRadius: 30, grassCell: 1.7, trees: 0.7, terrainSteps: [1, 2, 4, 8], fogNear: 140, fogFar: 1000 },
  high: { pr: 1.5, shadow: 2048, shadowRange: 62, msaa: 4, bloom: true, grass: true, grassRadius: 44, grassCell: 1.35, trees: 1, terrainSteps: [1, 2, 4, 8], fogNear: 180, fogFar: 1500 },
  ultra: { pr: 2, shadow: 4096, shadowRange: 72, msaa: 4, bloom: true, grass: true, grassRadius: 58, grassCell: 1.12, trees: 1.3, terrainSteps: [1, 2, 4, 8], fogNear: 230, fogFar: 2000 },
};

const career = new Career();
const S = career.data.settings;
if (!S.quality) S.quality = isTouch ? 'medium' : 'ultra';
const sound = new Sound();
sound.setVolume(S.volume);
const input = new Input($('touch'));

// ------------------------------------------------------------------ renderer
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(S.fov, innerWidth / innerHeight, 0.05, 7000);
scene.add(camera);
let Q = QUALITY[S.quality];
let composer, gradePass, bloomPass;

function buildComposer() {
  if (composer) composer.dispose();
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = Q.shadow > 0;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Q.msaa });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = null;
  if (Q.bloom) {
    // high threshold with a soft knee: only the sun, coins and glints bloom (a threshold near sky brightness
    // lights up a hard-edged patch of sky)
    bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.35, 0.55, 1.6);
    bloomPass.highPassUniforms.smoothWidth.value = 0.6;
    composer.addPass(bloomPass);
  }
  gradePass = new ShaderPass(GradeShader);
  composer.addPass(gradePass);
  composer.addPass(new OutputPass());
}
function onResize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr));
  renderer.setSize(innerWidth, innerHeight, false);
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  composer.setPixelRatio(1);
  composer.setSize(size.x, size.y);
  if (gradePass) gradePass.uniforms.uAspect.value = innerWidth / innerHeight;
}
buildComposer();
addEventListener('resize', onResize);

const detailTex = makeDetailTexture(7);
// photographed ground textures (generated, made tileable); the terrain shader blends them per map
const photoTex = (() => {
  const L = new THREE.TextureLoader(), o = {};
  for (const n of ['dirt', 'grass', 'rock']) {
    const t = L.load(new URL(`../tex/${n}.jpg`, import.meta.url).href);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; o[n] = t;
  }
  return o;
})();

// ------------------------------------------------------------------ game state
const G = {
  state: 'loading', map: null, terrain: null, world: null, phys: null, dust: null,
  bike: null, rider: null, cam: S.camera || 'fp', menuAngle: 0, lap: null, fade: 0,
  crashCam: null, respawnAt: 0, hudT: 0, feedT: 0, sumT: 0, fps: [],
};
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
const UPV = new THREE.Vector3(0, 1, 0);

function gearSet() {
  const g = career.data.gear, f = (slot) => GEAR[slot].find(x => x.id === g[slot]) || GEAR[slot][0];
  return { helmet: f('helmet'), kit: f('kit'), gloves: f('gloves'), boots: f('boots'), goggles: f('goggles') };
}

function buildBike() {
  const spec = career.spec();
  if (G.bike) { G.bike.root.parent && G.bike.root.parent.remove(G.bike.root); G.bike.root.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  const bike = new BikeModel(spec, 23 + BIKES.findIndex(b => b.id === spec.id) * 11);
  if (!G.rider) G.rider = new Rider(gearSet());
  bike.root.add(G.rider.root);
  const mk = (parent, p) => { const o = new THREE.Object3D(); o.position.copy(p); parent.add(o); return o; };
  bike.grips = [mk(bike.steer, GRIP_L.clone().sub(bike.steer.position)), mk(bike.steer, GRIP_R.clone().sub(bike.steer.position))];
  bike.pegs = [mk(bike.body, PEG_L), mk(bike.body, PEG_R)];
  // headlight for dusk and night riding
  const hl = new THREE.SpotLight('#fff1dc', 0, 120, 0.72, 0.85, 1.4);
  hl.position.set(0, 1.0, 0.85); hl.target.position.set(0, -0.6, 16);
  bike.body.add(hl, hl.target); bike.headlight = hl;
  if (G.atmo) applyAtmosphere();
  scene.add(bike.root);
  G.bike = bike;
  sound.setBike(spec.sound, spec.pitch);
  applyCamMode();
}

function applyCamMode() {
  if (G.rider) G.rider.setFirstPerson(G.cam === 'fp' && G.state === 'ride');
}

// ------------------------------------------------------------------ map loading
async function loadMap(id) {
  const map = MAPS.find(m => m.id === id) || MAPS[0];
  showScreen('loading');
  $('hud').hidden = true; $('touch').hidden = true;
  const bar = $('loadBar'), msg = $('loadMsg');
  const progress = (p, m) => { bar.style.width = Math.round(p * 100) + '%'; msg.textContent = m; };
  progress(0.02, 'Loading ' + map.name);
  G.loading = true;
  await new Promise(r => setTimeout(r, 30));
  if (G.atmo) { G.atmo.dispose(); G.atmo = null; }
  if (G.world) { G.world.dispose(); G.world = null; }
  if (G.terrain) { scene.remove(G.terrain.group); G.terrain.dispose(); }
  if (G.dust) { G.dust.dispose(); G.dust = null; }
  const terrain = new Terrain(map);
  await terrain.generate(progress);
  progress(0.75, 'Planting trees');
  await new Promise(r => setTimeout(r, 0));
  const mat = makeTerrainMaterial(map.colors, detailTex, renderer.capabilities.getMaxAnisotropy(), photoTex);
  scene.add(terrain.buildMeshes(mat, Q));
  G.terrainMat = mat;
  G.world = new World(scene, renderer, terrain, map, Q);
  progress(0.9, 'Polishing the bike');
  await new Promise(r => setTimeout(r, 0));
  G.map = map; G.terrain = terrain;
  G.phys = new BikePhysics(terrain, G.world);
  G.dust = new Dust(scene, new THREE.Color(map.colors.dirtB).lerp(new THREE.Color('#e8dccb'), 0.35));
  G.dust.setFog(scene.fog);
  renderer.toneMappingExposure = map.sky.exposure;
  G.atmo = new Atmosphere(scene, renderer, G.world, map, Q);
  applyAtmosphere();
  G.minimap = terrain.minimap(map.colors);
  // lap target from the track length
  const target = Math.ceil(terrain.track.len / map.track.avg / 5) * 5;
  G.lapTarget = target;
  G.world.setTokensTaken(career.data.tokens[map.id] || []);
  career.data.lastMap = map.id; career.save();
  if (!G.bike) buildBike();
  spawnAtStart();
  terrain.warm(G.phys.pos.x, G.phys.pos.z);
  G.world.update(0, G.phys.pos);
  // compile shaders up front so the first frames don't stutter
  renderer.compile(scene, camera);
  G.loading = false;
  progress(1, 'Ready');
}

function spawnAtStart() {
  const p = G.terrain.trackPose(16);
  G.phys.reset(p.x, p.z, p.yaw);
  G.lap = { started: false, t: 0, cp: 0, lastI: 16 };
  G.crashCam = null;
}

// ------------------------------------------------------------------ screens
const SCREENS = ['loading', 'title', 'maps', 'garage', 'settings', 'pause'];
let backTo = 'title';
function showScreen(name) {
  for (const s of SCREENS) $('scr-' + s).hidden = s !== name;
}
function setState(s, screen) {
  G.state = s;
  const riding = s === 'ride';
  $('hud').hidden = !riding;
  $('touch').hidden = !(riding && isTouch);
  showScreen(riding ? null : (screen || s));
  if (screen === 'title' || s === 'title') renderTitle();
  applyCamMode();
  if (!riding) { G.phys && (G.phys.events.length = 0); }
}
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { sound.click(); goBack(); }));
function goBack() {
  if (backTo === 'pause') { setState('pause', 'pause'); renderPause(); }
  else setState('title', 'title');
}

function renderTitle() {
  $('tMoney').textContent = fmtMoney(career.money);
  $('tLvl').textContent = 'LVL ' + career.level;
  $('tXp').style.width = (career.data.xp / xpForLevel(career.level) * 100) + '%';
}

$('btnRide').addEventListener('click', () => { sound.init(); startRide(); });
$('btnMaps').addEventListener('click', () => { sound.init(); sound.click(); backTo = 'title'; openMaps(); });
$('btnGarage').addEventListener('click', () => { sound.init(); sound.click(); backTo = 'title'; openGarage(); });
$('btnSettings').addEventListener('click', () => { sound.init(); sound.click(); backTo = 'title'; openSettings(); });

function startRide() {
  setState('ride');
  sound.init();
  if (!career.data.seenHelp) {
    career.data.seenHelp = true; career.save();
    toast(isTouch ? 'Hold <b>Gas</b> to ride · <b>Lean back</b> in the air to flip · follow the gold beams for cash' : 'Hold <b>W</b> to ride · <b>Space</b> in the air to flip · follow the gold beams for cash', 5);
  }
  buildHints();
}

// ---- maps
function openMaps() {
  setState('maps', 'maps');
  const wrap = $('mapCards'); wrap.innerHTML = '';
  for (const m of MAPS) {
    const locked = career.level < m.level;
    const done = m.challenges.filter((c, i) => career.data.done[m.id + ':' + i]).length;
    const toks = (career.data.tokens[m.id] || []).length;
    const best = career.data.best[m.id];
    const b = document.createElement('button');
    b.className = 'card' + (locked ? ' locked' : '') + (G.map && G.map.id === m.id ? ' sel' : '');
    const c = m.colors;
    b.innerHTML = `<div class="art" style="background:linear-gradient(180deg, ${m.sky.fog} 0%, ${m.sky.fog} 38%, ${c.grassB} 39%, ${c.grassA} 60%, ${c.dirtB} 61%, ${c.dirtA} 100%)"><em>${m.difficulty}</em></div>
      <div class="body"><h3>${m.name}</h3><p>${m.desc}</p>
      <div class="meta"><span>Challenges <b>${done}/${m.challenges.length}</b></span><span>Tokens <b>${toks}</b></span>${best ? `<span>Best lap <b>${fmtTime(best)}</b></span>` : ''}</div></div>
      ${locked ? `<div class="lock">🔒 Reach level ${m.level}</div>` : ''}`;
    b.addEventListener('click', async () => {
      if (locked) { sound.fail(); return; }
      sound.click();
      if (!G.map || G.map.id !== m.id) await loadMap(m.id);
      startRide();
    });
    wrap.appendChild(b);
  }
}

// ---- garage
let gTab = 'bikes';
function openGarage() {
  setState('garage', 'garage');
  G.phys && G.phys.reset(G.phys.pos.x, G.phys.pos.z, G.phys.yaw);
  renderGarage();
}
$('gTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; gTab = b.dataset.tab; sound.click(); renderGarage(); });

function statRow(name, v) { return `<span>${name}</span><div class="stat"><i style="width:${Math.round(clamp(v, 0.04, 1) * 100)}%"></i></div>`; }

function renderGarage() {
  document.querySelectorAll('#gTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === gTab));
  $('gMoney').textContent = fmtMoney(career.money);
  $('gLvl').textContent = 'LVL ' + career.level;
  const list = $('gList'); list.innerHTML = '';
  const d = career.data;
  if (gTab === 'bikes') {
    for (const b of BIKES) {
      const st = d.bikes[b.id];
      const owned = st && st.owned, cur = d.bike === b.id, locked = career.level < b.level;
      const el = document.createElement('div');
      el.className = 'item' + (cur ? ' cur' : '');
      let action;
      if (cur) action = '<span class="price" style="color:var(--good)">Riding</span>';
      else if (owned) action = '<button class="btn sm" data-act="use">Ride this</button>';
      else if (locked) action = `<span class="price" style="color:var(--mute)">🔒 Lvl ${b.level}</span>`;
      else action = `<button class="btn sm" data-act="buy" ${career.money < b.price ? 'disabled' : ''}>Buy ${fmtMoney(b.price)}</button>`;
      el.innerHTML = `<h4>${b.name}<small>${b.tag}</small></h4>${action}
        <div class="stats">${statRow('Power', (b.accel - 7) / 10.5)}${statRow('Top speed', (b.top - 20) / 19)}${statRow('Handling', (b.turn - 0.9) / 0.35)}${statRow('Flip speed', (b.rot - 0.7) / 0.6)}${statRow('Landings', (b.land + 0.02) / 0.18)}</div>`;
      if (owned) {
        const sw = document.createElement('div'); sw.className = 'swatches';
        for (const c of PLASTICS) {
          const s = document.createElement('button'); s.className = 'sw' + (st.color === c ? ' on' : ''); s.style.background = c; s.title = 'Paint';
          s.addEventListener('click', () => { st.color = c; career.save(); if (cur) G.bike.setColor(c); else { d.bike = b.id; buildBike(); } sound.click(); renderGarage(); });
          sw.appendChild(s);
        }
        el.appendChild(sw);
      }
      el.addEventListener('click', e => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'buy') {
          if (!career.spend(b.price)) return;
          d.bikes[b.id] = { owned: true, up: { engine: 0, exhaust: 0, suspension: 0, tires: 0, frame: 0 }, color: b.color };
          sound.cash(); toast(`Bought the <b>${b.name}</b>!`, 3, true);
        } else sound.click();
        d.bike = b.id; career.save(); buildBike(); renderGarage();
      });
      list.appendChild(el);
    }
  } else if (gTab === 'upgrades') {
    const b = career.bikeDef(), st = career.bikeState();
    const hdr = document.createElement('div'); hdr.style.cssText = 'color:var(--dim);font-size:13px'; hdr.innerHTML = `Upgrading your <b style="color:var(--ink)">${b.name}</b>`;
    list.appendChild(hdr);
    for (const u of UPGRADES) {
      const lvl = st.up[u.id];
      const price = lvl < u.max ? upgradePrice(b, u, lvl + 1) : 0;
      const el = document.createElement('div'); el.className = 'item';
      el.innerHTML = `<h4>${u.name}<small>${u.desc}</small></h4>${lvl >= u.max ? '<span class="price" style="color:var(--good)">Maxed</span>' : `<button class="btn sm" ${career.money < price ? 'disabled' : ''}>Buy ${fmtMoney(price)}</button>`}
        <div class="pips" style="grid-column:1/-1">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>`;
      const btn = el.querySelector('button');
      if (btn) btn.addEventListener('click', () => { if (!career.spend(price)) return; st.up[u.id]++; career.save(); sound.cash(); toast(`${u.name} upgraded to level ${st.up[u.id]}`, 2.5, true); renderGarage(); });
      list.appendChild(el);
    }
  } else {
    for (const [slot, label] of GEAR_SLOTS) {
      const sec = document.createElement('div'); sec.className = 'gear-slot';
      sec.innerHTML = `<h5>${label}</h5>`;
      const grid = document.createElement('div'); grid.className = 'gear-opts';
      for (const g of GEAR[slot]) {
        const owned = d.gearOwned.includes(g.id), on = d.gear[slot] === g.id, locked = !owned && g.level && career.level < g.level;
        const o = document.createElement('button'); o.className = 'gopt' + (on ? ' on' : '');
        const dot = slot === 'goggles' ? g.lens : `linear-gradient(135deg, ${g.c1} 55%, ${g.c2} 55%)`;
        o.innerHTML = `<i class="dot" style="background:${dot}"></i><span>${g.name}<small class="${owned ? 'own' : locked ? 'lockd' : ''}">${on ? 'Wearing' : owned ? 'Owned' : locked ? '🔒 Lvl ' + g.level : fmtMoney(g.price)}</small></span>`;
        o.addEventListener('click', () => {
          if (locked) { sound.fail(); return; }
          if (!owned) { if (!career.spend(g.price)) { sound.fail(); toast('Not enough cash yet', 2); return; } d.gearOwned.push(g.id); sound.cash(); }
          else sound.click();
          d.gear[slot] = g.id; career.save();
          G.rider.setGear(gearSet()); applyGoggles();
          renderGarage();
        });
        grid.appendChild(o);
      }
      sec.appendChild(grid); list.appendChild(sec);
    }
  }
}

// ---- settings
function openSettings() {
  setState('settings', 'settings');
  const segQ = $('sQuality'), segC = $('sCam');
  segQ.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.q === S.quality));
  segC.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c === G.cam));
  $('sFov').value = S.fov; $('oFov').textContent = S.fov + '°';
  $('sAssist').value = S.assist; $('oAssist').textContent = S.assist < 0.05 ? 'Off' : Math.round(S.assist * 100) + '%';
  $('sVol').value = S.volume; $('oVol').textContent = Math.round(S.volume * 100) + '%';
  renderAtmoUI();
}
$('sQuality').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || b.dataset.q === S.quality) return;
  S.quality = b.dataset.q; career.save(); Q = QUALITY[S.quality];
  buildComposer(); onResize();
  const back = backTo;
  if (G.map) await loadMap(G.map.id);
  backTo = back;
  openSettings();
});
$('sCam').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; G.cam = S.camera = b.dataset.c; career.save(); openSettings(); });
$('sFov').addEventListener('input', e => { S.fov = +e.target.value; $('oFov').textContent = S.fov + '°'; career.save(); });
$('sAssist').addEventListener('input', e => { S.assist = +e.target.value; $('oAssist').textContent = S.assist < 0.05 ? 'Off' : Math.round(S.assist * 100) + '%'; career.save(); });
$('sVol').addEventListener('input', e => { S.volume = +e.target.value; sound.setVolume(S.volume); $('oVol').textContent = Math.round(S.volume * 100) + '%'; career.save(); });
// ---- weather and time of day
function fmtHour(h) { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); }
function applyAtmosphere() {
  if (!G.atmo) return;
  G.atmo.set(S.hour ?? null, S.weather || 'clear');
  if (G.terrainMat) G.terrainMat.userData.uniforms.uWet.value = G.atmo.wet;
  sound.rain(G.atmo.W.rain);
  if (G.bike && G.bike.headlight) G.bike.headlight.intensity = G.atmo.day < 0.6 ? 70 * (1 - G.atmo.day / 0.6) : 0;
  G.dustAmt = 1 - G.atmo.wet * 0.75;
}
function renderAtmoUI() {
  $('sWeather').innerHTML = WEATHER.map(w => `<button data-w="${w.id}" class="${(S.weather || 'clear') === w.id ? 'on' : ''}">${w.name}</button>`).join('');
  $('sHour').value = S.hour ?? 12; $('oHour').textContent = S.hour == null ? "Map's own" : fmtHour(S.hour);
  $('sClock').textContent = 'Clock: ' + (S.clock ? 'running' : 'off');
}
$('sWeather').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.weather = b.dataset.w; career.save(); applyAtmosphere(); renderAtmoUI(); });
$('sHour').addEventListener('input', e => { S.hour = +e.target.value; $('oHour').textContent = fmtHour(S.hour); career.save(); applyAtmosphere(); });
$('sHourMap').addEventListener('click', () => { S.hour = null; career.save(); applyAtmosphere(); renderAtmoUI(); });
$('sClock').addEventListener('click', () => { S.clock = !S.clock; if (S.clock && S.hour == null) S.hour = 12; career.save(); applyAtmosphere(); renderAtmoUI(); });
$('sReset').addEventListener('click', async () => {
  if (!confirm('Reset all money, bikes, gear and level? This cannot be undone.')) return;
  career.reset(); Object.assign(S, career.data.settings);
  G.rider.setGear(gearSet()); buildBike();
  await loadMap('clay');
  setState('title', 'title');
});

// ---- pause
function pause() { if (G.state !== 'ride') return; setState('pause', 'pause'); renderPause(); }
function renderPause() {
  $('pMap').textContent = G.map.name;
  const box = $('pChal');
  let html = '<h4>Challenges</h4>';
  G.map.challenges.forEach((c, i) => {
    const ok = career.data.done[G.map.id + ':' + i];
    html += `<div class="${ok ? 'ok' : ''}"><i>${ok ? '✓' : ''}</i><span>${chalLabel(c)}</span><b>${fmtMoney(c.reward)}</b></div>`;
  });
  const toks = (career.data.tokens[G.map.id] || []).length;
  html += `<div style="background:none;padding:6px 0 0;color:var(--dim)">Cash tokens found: <b style="color:var(--gold);margin-left:4px">${toks} / ${G.terrain.tokens.length}</b></div>`;
  if (career.data.best[G.map.id]) html += `<div style="background:none;padding:0;color:var(--dim)">Best lap: <b style="color:var(--ink);margin-left:4px">${fmtTime(career.data.best[G.map.id])}</b></div>`;
  box.innerHTML = html;
}
$('pResume').addEventListener('click', () => { sound.click(); setState('ride'); });
$('pTrack').addEventListener('click', () => { sound.click(); toTrack(); setState('ride'); });
$('pStart').addEventListener('click', () => { sound.click(); spawnAtStart(); setState('ride'); });
$('pGarage').addEventListener('click', () => { sound.click(); backTo = 'pause'; openGarage(); });
$('pMaps').addEventListener('click', () => { sound.click(); backTo = 'pause'; openMaps(); });
$('pSettings').addEventListener('click', () => { sound.click(); backTo = 'pause'; openSettings(); });
$('pQuit').addEventListener('click', () => { sound.click(); backTo = 'title'; spawnAtStart(); setState('title', 'title'); });

function chalLabel(c) {
  return c.label.replace('{time}', fmtTime(G.lapTarget)).replace('{n}', G.terrain.tokens.length);
}
function fmtTime(t) { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + s.toFixed(1).padStart(4, '0'); }

// ------------------------------------------------------------------ HUD helpers
function toast(html, secs = 3, good = false) {
  const el = document.createElement('div'); el.className = 'toast' + (good ? ' good' : ''); el.innerHTML = html;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), secs * 1000);
  while ($('toasts').children.length > 2) $('toasts').firstChild.remove();
}
function feed(html, cls = '') {
  const f = $('hFeed');
  const el = document.createElement('div'); el.className = cls; el.innerHTML = html;
  f.appendChild(el);
  while (f.children.length > 4) f.firstChild.remove();
  G.feedT = 2.4;
}
function buildHints() {
  const h = $('hints');
  h.innerHTML = `<span><kbd>Space</kbd> backflip</span><span><kbd>Shift</kbd> frontflip</span>` + TRICKS.map(t => `<span class="${career.level < t.level ? 'lock' : ''}"><kbd>${t.key}</kbd> ${t.name}${career.level < t.level ? ' · lvl ' + t.level : ''}</span>`).join('') + `<span><kbd>A</kbd><kbd>D</kbd> whip</span>`;
  const tt = $('touchTricks'); tt.innerHTML = '';
  TRICKS.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'tbtn trk' + (career.level < t.level ? ' lock' : '');
    b.dataset.ctl = t.id; b.textContent = t.name.replace('Heel Clicker', 'Heel').replace('No-Hander', 'No-hand');
    // a row (two on narrow screens) above the steering buttons, clear of the money and level readout
    const per = innerWidth < 600 ? 3 : 5, row = Math.floor(i / per), col = i % per;
    b.style.bottom = `calc(${120 + row * 48}px + var(--sb))`;
    b.style.left = `calc(${18 + col * 70}px + var(--sl))`;
    tt.appendChild(b);
  });
}
function applyGoggles() {
  const g = gearSet().goggles;
  gradePass.uniforms.uTint.value.set(...g.tint);
  gradePass.uniforms.uTintAmt.value = g.strength > 0 ? 1 : 0;
}

// ------------------------------------------------------------------ ride logic
function toTrack() {
  const { i } = G.terrain.nearestTrack(G.phys.pos.x, G.phys.pos.z);
  // back up to a flat spot before any jump
  let j = i;
  for (let k = 0; k < 400; k++) { const q = (j - 1 + G.terrain.track.n) % G.terrain.track.n; if (Math.abs(G.terrain.track.prof[q]) < 0.05 && Math.abs(G.terrain.track.prof[(q + 20) % G.terrain.track.n]) < 0.05) { j = q; break; } j = q; }
  const p = G.terrain.trackPose(j);
  G.phys.reset(p.x, p.z, p.yaw);
  G.crashCam = null;
  if (G.lap) { G.lap.lastI = j; }
}
function respawn() {
  const s = G.phys.safe;
  G.phys.reset(s.x, s.z, s.yaw);
  G.crashCam = null;
  $('crash').hidden = true;
  gradePass.uniforms.uRed.value = 0;
}

function landScore(e) {
  const base = Math.round(e.dist * 5 + e.height * 16 + e.airT * 45);
  let flipPts = 0, names = [];
  if (e.flips) {
    const per = e.back ? 900 : 1050;
    flipPts = Math.round(per * e.flips * (1 + 0.6 * (e.flips - 1)));
    names.push((e.flips === 2 ? 'Double ' : e.flips === 3 ? 'Triple ' : e.flips > 3 ? e.flips + 'x ' : '') + (e.back ? 'Backflip' : 'Frontflip'));
  }
  const trickPts = e.tricks.reduce((s, t) => s + t.pts, 0);
  const mult = (e.perfect ? 1.2 : 1) * (1 + 0.25 * (Math.min(e.combo, 9) - 1));
  return { total: Math.round((base + flipPts + trickPts) * mult), mult, names };
}

function checkChallenges(kind, e, score) {
  const m = G.map;
  m.challenges.forEach((c, i) => {
    const key = m.id + ':' + i;
    if (career.data.done[key]) return;
    let ok = false;
    if (kind === 'land') {
      if (c.type === 'air') ok = e.airT >= c.v;
      else if (c.type === 'dist') ok = e.dist >= c.v;
      else if (c.type === 'height') ok = e.height >= c.v;
      else if (c.type === 'flip') ok = e.flips >= c.v && (c.kind === 'front' ? !e.back : e.back);
      else if (c.type === 'trick') ok = e.tricks.some(t => t.id === c.v);
      else if (c.type === 'tricks') ok = e.tricks.length + (e.flips ? 1 : 0) >= c.v;
      else if (c.type === 'score') ok = score >= c.v;
    } else if (kind === 'lap' && c.type === 'lap') ok = e <= G.lapTarget;
    else if (kind === 'token' && c.type === 'tokens') ok = (career.data.tokens[m.id] || []).length >= G.terrain.tokens.length;
    if (ok) {
      career.data.done[key] = true;
      reward(c.reward, 0.6);
      toast(`✓ Challenge done: ${chalLabel(c)} <b>+${fmtMoney(c.reward)}</b>`, 4.5, true);
      sound.cash();
    }
  });
}

function reward(money, xpMul = 1) {
  career.addMoney(money);
  const before = career.level;
  const gained = career.addXp(money * xpMul);
  career.save();
  if (gained) levelUp(before, career.level);
}

function levelUp(from, to) {
  sound.levelUp();
  const items = [];
  for (let l = from + 1; l <= to; l++) {
    for (const m of MAPS) if (m.level === l) items.push(`New map: <b>${m.name}</b>`);
    for (const b of BIKES) if (b.level === l && l > 1) items.push(`New bike in the shop: <b>${b.name}</b>`);
    for (const t of TRICKS) if (t.level === l) items.push(`New trick: <b>${t.name}</b> (${t.key})`);
    for (const slot in GEAR) for (const g of GEAR[slot]) if (g.level === l) items.push(`New gear: <b>${g.name}</b>`);
  }
  if (!items.length) items.push('Keep sending it!');
  $('luTitle').textContent = 'Level ' + to;
  $('luList').innerHTML = items.map(i => `<li>${i}</li>`).join('');
  $('levelUp').hidden = false;
  buildHints();
  if (G.state === 'ride') { G.state = 'levelup'; }
}
$('luOk').addEventListener('click', () => { $('levelUp').hidden = true; sound.click(); if (G.state === 'levelup') G.state = 'ride'; });

function handleEvents() {
  const ph = G.phys;
  for (const e of ph.events) {
    if (e.type === 'flipping') { feed(`${e.n > 1 ? e.n + 'x ' : ''}${e.back ? 'Backflip' : 'Frontflip'}!`, 'flip'); sound.trick(); }
    else if (e.type === 'trick') { feed(`${e.name}<b>+${fmtMoney(e.pts)}</b>`); sound.trick(); }
    else if (e.type === 'land') {
      sound.thump(clamp(e.impact / 14, 0.1, 1));
      G.dust.burst(ph.pos.x, ph.pos.y, ph.pos.z, 26, 4 + e.impact * 0.3, 2.2, 1.3, 1.6);
      G.shake = Math.min(1, e.impact / 16);
      const sc = landScore(e);
      const st = career.data.stats;
      st.jumps++; st.flips += e.flips; st.bestAir = Math.max(st.bestAir, e.airT); st.bestDist = Math.max(st.bestDist, e.dist); st.bestScore = Math.max(st.bestScore, sc.total);
      const bits = [`${e.airT.toFixed(1)} s air`, `${Math.round(e.dist)} m`];
      if (e.perfect) bits.push('Perfect landing');
      if (e.combo > 1) bits.push(`Combo x${(1 + 0.25 * (Math.min(e.combo, 9) - 1)).toFixed(2).replace(/0$/, '')}`);
      const title = sc.names.length ? sc.names.join(' + ') : e.airT > 2.5 ? 'Huge air' : e.airT > 1.4 ? 'Big air' : 'Air';
      $('hSummary').innerHTML = `<div class="summary"><small>${title} · ${bits.join(' · ')}</small>+${fmtMoney(sc.total)}</div>`;
      G.sumT = 3;
      sound.cash();
      reward(sc.total);
      checkChallenges('land', e, sc.total);
      $('hCombo').textContent = e.combo > 1 ? `COMBO x${e.combo}` : '';
    } else if (e.type === 'crash') {
      sound.crash();
      $('crash').hidden = false; $('crashWhy').textContent = e.why;
      G.dust.burst(ph.pos.x, ph.pos.y, ph.pos.z, 50, 7, 3, 1.6, 2);
      gradePass.uniforms.uRed.value = 0.0;
      G.respawnAt = 2.6;
      // the camera flies off on its own
      G.crashCam = { p: camera.position.clone(), v: new THREE.Vector3(ph.vx * 0.75, Math.max(ph.vy, 0) * 0.5 + 3.5, ph.vz * 0.75), w: new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 7), q: camera.quaternion.clone() };
      $('hCombo').textContent = '';
      $('hFeed').innerHTML = '';
    }
  }
  ph.events.length = 0;
}

function updateLap(dt) {
  const tr = G.terrain.track, L = G.lap, p = G.phys.pos;
  // follow the nearest track sample from the last one
  let best = L.lastI, bd = 1e9;
  for (let k = -60; k <= 60; k += 2) { const i = (L.lastI + k + tr.n) % tr.n; const d = (tr.x[i] - p.x) ** 2 + (tr.z[i] - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
  if (bd > 40 * 40) { const r = G.terrain.nearestTrack(p.x, p.z); best = r.i; bd = r.d * r.d; }
  const onTrack = bd < (tr.half + 6) ** 2;
  if (L.started) L.t += dt;
  if (onTrack) {
    const prev = L.lastI;
    const q = Math.floor(best / tr.n * 4);
    if (L.started && q === L.cp + 1) L.cp = q;
    // crossing the start line forwards
    if (prev > tr.n * 0.9 && best < tr.n * 0.1 || (!L.started && prev < 8 && best >= 8 && best < 60)) {
      if (L.started && L.cp >= 3) {
        const t = L.t;
        const bestT = career.data.best[G.map.id];
        const isBest = !bestT || t < bestT;
        if (isBest) career.data.best[G.map.id] = t;
        const pay = 300 + Math.round(Math.max(0, G.lapTarget * 1.4 - t) * 8);
        toast(`Lap ${fmtTime(t)}${isBest ? ' · <b>New best!</b>' : ''} <b>+${fmtMoney(pay)}</b>`, 4, true);
        reward(pay);
        checkChallenges('lap', t);
      }
      L.started = true; L.t = 0; L.cp = 0;
    }
    L.lastI = best;
  } else if (bd < 60 * 60) L.lastI = best;
}

function updateTokens() {
  const p = G.phys.pos, taken = career.data.tokens[G.map.id] || (career.data.tokens[G.map.id] = []);
  for (const t of G.world.tokenObjs) {
    if (!t.mesh.visible) continue;
    const dx = t.x - p.x, dy = t.y - (p.y + 1.2), dz = t.z - p.z;
    if (dx * dx + dy * dy + dz * dz < 3.2 * 3.2) {
      t.mesh.visible = false; taken.push(t.i);
      sound.token();
      const amount = 250 + G.map.level * 50;
      toast(`Cash token <b>+${fmtMoney(amount)}</b> · ${taken.length}/${G.terrain.tokens.length}`, 3, true);
      reward(amount);
      checkChallenges('token');
    }
  }
}

// ------------------------------------------------------------------ per-frame visuals
const poseTmp = clonePose(POSES.ride), poseBase = clonePose(POSES.ride), poseTrick = clonePose(POSES.ride);
const bodyM = new THREE.Matrix4();
function updateBikeVisual(dt, inp) {
  const ph = G.phys, bike = G.bike;
  const spec = career.spec();
  bike.root.position.copy(ph.pos);
  tmpE.set(-ph.pitch, ph.yaw, ph.roll, 'YXZ');
  bike.root.quaternion.setFromEuler(tmpE);
  // body: whip (about the seat) and wheelie (about the rear tyre)
  const whip = ph.crashed ? 0 : ph.whip, wh = ph.crashed ? 0 : ph.wheelie;
  tmpE.set(-wh, whip * 0.85, whip * 0.5, 'YXZ');
  bike.body.quaternion.setFromEuler(tmpE);
  const pivot = tmpV.set(0, lerp(0.05, 0.95, clamp(Math.abs(whip) * 3, 0, 1)), lerp(-0.74, -0.2, clamp(Math.abs(whip) * 3, 0, 1)));
  bike.body.position.copy(pivot).sub(pivot.clone().applyQuaternion(bike.body.quaternion));
  bike.body.position.y -= ph.compress * 0.05 + (ph.dive || 0) * 0.04;
  if (ph.dive > 0.01 && ph.grounded) { tmpQ.setFromAxisAngle(tmpV2.set(1, 0, 0), ph.dive * 0.07); bike.body.quaternion.premultiply(tmpQ); }
  bike.animate(dt, { speed: ph.grounded ? ph.spd : (inp.throttle ? 30 : 8), steer: ph.grounded ? -inp.steer * clamp(1 - Math.abs(ph.spd) / 20, 0.15, 1) * 0.42 : 0, compress: ph.compress });
  bike.root.updateMatrixWorld(true);

  // rider pose
  const slow = ph.grounded && Math.abs(ph.spd) < 2.5 && !ph.crashed;
  G.sitW = lerp(G.sitW || 0, slow ? 1 : 0, 1 - Math.exp(-dt * 3));
  blendPose(POSES.ride, POSES.sit, G.sitW, poseBase);
  for (let i = 0; i < 2; i++) {
    bike.grips[i].getWorldPosition(poseBase.hands[i]); bike.root.worldToLocal(poseBase.hands[i]);
    bike.pegs[i].getWorldPosition(poseBase.feet[i]); bike.root.worldToLocal(poseBase.feet[i]);
  }
  let best = null, bw = 0;
  for (const t of TRICKS) if (ph.trickW[t.id] > bw) { bw = ph.trickW[t.id]; best = t.id; }
  let P = poseBase, openHands = 0;
  if (best && bw > 0.001) {
    const T = POSES[best];
    bodyM.compose(bike.body.position, bike.body.quaternion, bike.body.scale);
    for (const k of ['hip', 'chest', 'head', 'cam']) poseTrick[k].copy(T[k]);
    for (let i = 0; i < 2; i++) {
      poseTrick.hands[i].copy(T.hands[i] === GRIP_L || T.hands[i] === GRIP_R ? poseBase.hands[i] : tmpV2.copy(T.hands[i]).applyMatrix4(bodyM));
      poseTrick.feet[i].copy(T.feet[i] === PEG_L || T.feet[i] === PEG_R ? poseBase.feet[i] : tmpV2.copy(T.feet[i]).applyMatrix4(bodyM));
    }
    poseTrick.camPitch = T.camPitch; poseTrick.camRoll = T.camRoll;
    const e = bw * bw * (3 - 2 * bw);
    P = blendPose(poseBase, poseTrick, e, poseTmp);
    // let go of the bars (and open the hands) only once they're well clear of them
    if (best === 'nohander') openHands = clamp((e - 0.25) / 0.5, 0, 1);
  }
  G.rider.open = openHands;
  // soak up landings, lean back with the flip input
  const c = ph.compress;
  const lb = !ph.grounded ? ((inp.leanBack ? 1 : 0) - (inp.leanFwd ? 1 : 0) + inp.leanAxis) : 0;
  if (P !== poseTmp) { blendPose(P, P, 0, poseTmp); P = poseTmp; }
  P.hip.y -= c * 0.2; P.chest.y -= c * 0.16; P.head.y -= c * 0.14; P.cam.y -= c * 0.14;
  // under braking the body pitches forward with the fork and the rider braces back against it
  const dv = ph.grounded ? (ph.dive || 0) : 0;
  P.cam.y -= dv * 0.06; P.cam.z += dv * 0.03; P.camPitch -= dv * 0.05; P.hip.z -= dv * 0.06;
  P.chest.z -= clamp(lb, -1, 1) * 0.08; P.head.z -= clamp(lb, -1, 1) * 0.08; P.cam.z -= clamp(lb, -1, 1) * 0.06;
  G.rider.pose(P);
  return P;
}

const camQ = new THREE.Quaternion(), camP = new THREE.Vector3();
let camInit = false;
function updateCamera(dt, P) {
  const ph = G.phys;
  let fovTarget = S.fov;
  if (G.crashCam) {
    const c = G.crashCam;
    c.v.y -= 11 * dt; c.p.addScaledVector(c.v, dt);
    const gy = G.terrain.heightAt(c.p.x, c.p.z) + 0.35;
    if (c.p.y < gy) { c.p.y = gy; c.v.y = Math.abs(c.v.y) * 0.35; c.v.x *= 0.55; c.v.z *= 0.55; c.w.multiplyScalar(0.55); }
    if (G.cam === 'fp') {
      const ang = c.w.length();
      if (ang > 0.001) { tmpQ.setFromAxisAngle(tmpV.copy(c.w).normalize(), ang * dt); c.q.premultiply(tmpQ); }
      c.w.multiplyScalar(Math.exp(-dt * 0.8));
      camera.position.copy(c.p); camera.quaternion.copy(c.q);
    } else {
      camera.lookAt(ph.pos.x, ph.pos.y + 0.6, ph.pos.z);
    }
    return;
  }
  if (G.cam === 'fp') {
    const shake = (G.shake || 0);
    tmpV.copy(P.cam);
    if (ph.grounded) {
      const s = Math.min(1, Math.abs(ph.spd) / 25) * 0.006 + shake * 0.03;
      tmpV.x += (Math.random() - 0.5) * s; tmpV.y += (Math.random() - 0.5) * s;
    }
    bike_localToWorld(tmpV);
    tmpE.set(-ph.pitch, ph.yaw, ph.roll * 0.45 + P.camRoll, 'YXZ');
    tmpQ.setFromEuler(tmpE);
    const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.13 + P.camPitch - (G.sitW || 0) * 0.02, Math.PI, 0, 'YXZ'));
    tmpQ.multiply(look);
    if (!camInit) { camQ.copy(tmpQ); camP.copy(tmpV); camInit = true; }
    camQ.slerp(tmpQ, 1 - Math.exp(-dt * (ph.air ? 22 : 16)));
    camP.copy(tmpV); // the eyes ride with the bike; smoothing here would leave the arms behind in a flip
    camera.position.copy(camP); camera.quaternion.copy(camQ);
    fovTarget = S.fov + clamp(Math.hypot(ph.vx, ph.vz) * 3.6 * 0.07, 0, 14);
  } else {
    const hs = Math.hypot(ph.vx, ph.vz);
    const dir = tmpV2.set(Math.sin(ph.yaw), 0, Math.cos(ph.yaw));
    if (!ph.grounded && hs > 3) dir.set(ph.vx / hs, 0, ph.vz / hs);
    const want = tmpV.copy(ph.pos).addScaledVector(dir, -5.6).add(new THREE.Vector3(0, 2.3, 0));
    const gy = G.terrain.heightAt(want.x, want.z) + 1.0;
    if (want.y < gy) want.y = gy;
    if (!camInit) { camP.copy(want); camInit = true; }
    camP.lerp(want, 1 - Math.exp(-dt * 5));
    camera.position.copy(camP);
    camera.lookAt(ph.pos.x, ph.pos.y + 1.1, ph.pos.z);
    fovTarget = S.fov - 6 + clamp(hs * 3.6 * 0.05, 0, 10);
  }
  camera.fov = lerp(camera.fov, fovTarget, 1 - Math.exp(-dt * 3));
  camera.updateProjectionMatrix();
  G.shake = Math.max(0, (G.shake || 0) - dt * 2.5);
}
function bike_localToWorld(v) { return G.bike.root.localToWorld(v); }

function menuCamera(dt) {
  const ph = G.phys;
  G.menuAngle += dt * (G.state === 'garage' ? 0.12 : 0.07);
  const garage = G.state === 'garage';
  const r = garage ? 3.4 : 4.6, h = garage ? 1.35 : 1.9;
  const a = ph.yaw + 0.9 + G.menuAngle;
  const target = tmpV.set(ph.pos.x, ph.pos.y + 0.85, ph.pos.z);
  camera.position.set(ph.pos.x + Math.sin(a) * r, ph.pos.y + h, ph.pos.z + Math.cos(a) * r);
  const gy = G.terrain.heightAt(camera.position.x, camera.position.z) + 0.6;
  if (camera.position.y < gy) camera.position.y = gy;
  camera.lookAt(target);
  // shift the bike to the open side of the screen
  const wide = innerWidth > 760;
  const off = garage ? (wide ? 0.22 : 0) : (wide ? -0.18 : 0);
  const offY = garage && !wide ? 0.18 : 0;
  camera.setViewOffset(innerWidth, innerHeight, off * innerWidth, offY * innerHeight, innerWidth, innerHeight);
  camera.fov = garage ? 42 : 50; camera.updateProjectionMatrix();
  camInit = false;
}

function emitDust(dt, inp) {
  const ph = G.phys, d = G.dust;
  sound.skid(ph.grounded && !ph.crashed ? (ph.skid || 0) : 0);
  if (!ph.grounded || ph.crashed) return;
  if (ph.skid > 0.05) {
    // a skidding rear tyre drags up a low cloud
    G.skidAcc = (G.skidAcc || 0) + ph.skid * 70 * dt;
    const fx = Math.sin(ph.yaw), fz = Math.cos(ph.yaw);
    for (; G.skidAcc > 1; G.skidAcc--) d.emit(ph.pos.x - fx * 0.75 + (Math.random() - 0.5) * 0.4, ph.pos.y + 0.05, ph.pos.z - fz * 0.75 + (Math.random() - 0.5) * 0.4, fx * ph.spd * 0.35 + (Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 0.7, fz * ph.spd * 0.35 + (Math.random() - 0.5) * 1.2, 0.4 + Math.random() * 0.5, 1 + Math.random() * 0.8, 0.38, 2.6);
  }
  const sp = Math.abs(ph.spd);
  const dirt = G.terrain.dirtAt(ph.pos.x, ph.pos.z);
  const rate = (sp > 2 ? (inp.throttle * 40 + sp * 1.6) : 0) * (0.25 + dirt * 0.75) * (G.dustAmt ?? 1); // wet ground throws far less dust
  G.dustAcc = (G.dustAcc || 0) + rate * dt;
  const fx = Math.sin(ph.yaw), fz = Math.cos(ph.yaw);
  while (G.dustAcc > 1) {
    G.dustAcc -= 1;
    const back = 0.8;
    const x = ph.pos.x - fx * back + (Math.random() - 0.5) * 0.3, z = ph.pos.z - fz * back + (Math.random() - 0.5) * 0.3;
    const kick = 2 + sp * 0.25 * inp.throttle;
    d.emit(x, ph.pos.y + 0.1, z, -fx * kick + (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 1.8 * inp.throttle, -fz * kick + (Math.random() - 0.5) * 1.5, 0.35 + Math.random() * 0.6, 1.2 + Math.random(), 0.42, 2.4);
  }
}

// ------------------------------------------------------------------ minimap
function drawMinimap() {
  const cv = $('minimap'), ctx = cv.getContext('2d'), W = cv.width, R = W / 2;
  const ph = G.phys;
  ctx.save();
  ctx.clearRect(0, 0, W, W);
  ctx.beginPath(); ctx.arc(R, R, R, 0, 7); ctx.clip();
  ctx.fillStyle = '#20232a'; ctx.fillRect(0, 0, W, W);
  const scale = R / 85; // 85 px of the 2 m/px picture = 170 m radius
  ctx.translate(R, R);
  const a = Math.atan2(Math.cos(ph.yaw), Math.sin(ph.yaw));
  ctx.rotate(-Math.PI / 2 - a);
  ctx.scale(scale, scale);
  ctx.translate(-(ph.pos.x + HALF) / 2, -(ph.pos.z + HALF) / 2);
  ctx.drawImage(G.minimap, 0, 0);
  for (const t of G.world.tokenObjs) {
    if (!t.mesh.visible) continue;
    ctx.fillStyle = '#ffc61a'; ctx.strokeStyle = '#3a2a00'; ctx.lineWidth = 1 / scale * 2;
    ctx.beginPath(); ctx.arc((t.x + HALF) / 2, (t.z + HALF) / 2, 5 / scale * 1.4, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  // player arrow
  ctx.fillStyle = '#ff6a00'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(R, R - 16); ctx.lineTo(R + 11, R + 12); ctx.lineTo(R, R + 6); ctx.lineTo(R - 11, R + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
}

/** tell the rider the speed to hit when lined up with a free-ride ramp */
function rampHint() {
  const ph = G.phys, el = $('hRamp');
  let txt = '';
  if (ph.grounded && !ph.crashed) {
    const fx = Math.sin(ph.yaw), fz = Math.cos(ph.yaw);
    for (const r of G.terrain.ramps) {
      const kx = r.lipX - r.dx * r.shape.lipAt, kz = r.lipZ - r.dz * r.shape.lipAt;
      const along = (ph.pos.x - kx) * r.dx + (ph.pos.z - kz) * r.dz;
      const lat = Math.abs((ph.pos.x - kx) * r.dz - (ph.pos.z - kz) * r.dx);
      if (along < -75 || along > r.shape.lipAt || lat > r.corridor.half + 4 || fx * r.dx + fz * r.dz < 0.8) continue;
      const kmh = Math.hypot(ph.vx, ph.vz) * 3.6, want = r.kmh;
      const cls = kmh < want * 0.93 ? 'slow' : kmh > want * 1.08 ? 'fast' : 'ok';
      txt = `<span class="${cls}">${cls === 'slow' ? 'Faster' : cls === 'fast' ? 'Too fast' : 'Send it!'} · aim for ${want} km/h</span>`;
      break;
    }
  }
  if (el.innerHTML !== txt) el.innerHTML = txt;
}

function updateHud(dt) {
  G.hudT -= dt;
  const ph = G.phys;
  if (G.hudT <= 0) {
    G.hudT = 0.1;
    $('hMoney').textContent = fmtMoney(career.money);
    $('hLvl').textContent = 'LVL ' + career.level;
    $('hXp').style.width = (career.data.xp / xpForLevel(career.level) * 100) + '%';
    $('hSpeed').textContent = Math.round(Math.hypot(ph.vx, ph.vz) * 3.6);
    $('hBike').textContent = career.bikeDef().name;
    $('hMap').textContent = G.map.name;
    const toks = (career.data.tokens[G.map.id] || []).length;
    $('hTokens').textContent = `$ ${toks}/${G.terrain.tokens.length}`;
    const L = G.lap;
    $('hLap').innerHTML = L && L.started ? `LAP ${fmtTime(L.t)}<span>${career.data.best[G.map.id] ? 'BEST ' + fmtTime(career.data.best[G.map.id]) : 'TARGET ' + fmtTime(G.lapTarget)}</span>` : '';
    $('hAir').textContent = ph.air && ph.airT > 0.35 ? `AIR ${ph.airT.toFixed(1)} s` : '';
    $('hBound').hidden = !(Math.abs(ph.pos.x) > PLAY - 15 || Math.abs(ph.pos.z) > PLAY - 15);
    rampHint();
    drawMinimap();
  }
  if (G.feedT > 0) { G.feedT -= dt; if (G.feedT <= 0) $('hFeed').innerHTML = ''; }
  if (G.sumT > 0) { G.sumT -= dt; if (G.sumT <= 0) $('hSummary').innerHTML = ''; }
}

// ------------------------------------------------------------------ main loop
const FIXED = 1 / 120;
let acc = 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!G.terrain || G.loading || G.state === 'loading') return;
  const ph = G.phys;
  const riding = G.state === 'ride';
  const spec = career.spec();
  // actions
  if (input.consume('pause')) { if (riding) pause(); else if (G.state === 'pause') setState('ride'); }
  if (input.consume('mute')) { const m = sound.toggleMute(); riding && toast(m ? 'Sound off' : 'Sound on', 1.5); }
  const camAct = input.consume('camera');
  if (riding && camAct) { G.cam = G.cam === 'fp' ? 'tp' : 'fp'; S.camera = G.cam; career.save(); camInit = false; applyCamMode(); }
  if (riding && input.consume('reset')) { if (ph.crashed) respawn(); else respawn(); }
  if (riding && input.consume('track')) toTrack();

  let inp = riding ? input.read() : { steer: 0, throttle: 0, brake: 0, leanBack: false, leanFwd: false, leanAxis: 0, tricks: {} };
  if (riding) {
    if (camera.view && camera.view.enabled) camera.clearViewOffset();
    acc += dt;
    const opts = { assist: S.assist, level: career.level };
    if (G.freeze) acc = 0;
    while (acc >= FIXED) { ph.step(FIXED, inp, spec, opts); acc -= FIXED; }
    handleEvents();
    if (ph.crashed) {
      G.respawnAt -= dt;
      if (G.respawnAt < 0.35) $('fade').style.opacity = 1;
      if (G.respawnAt <= 0) { respawn(); $('fade').style.opacity = 0; }
    }
    updateLap(dt);
    updateTokens();
    emitDust(dt, inp);
  } else {
    acc = 0;
    if (G.state === 'title' || G.state === 'garage' || G.state === 'maps' || G.state === 'settings') ph.step(FIXED, inp, spec, { assist: 0, level: 1 });
    ph.events.length = 0;
  }
  const P = updateBikeVisual(dt, inp);
  if (riding || G.state === 'pause' || G.state === 'levelup') { if (riding) updateCamera(dt, P); }
  else menuCamera(dt);
  G.terrain.update(camera.position.x, camera.position.z);
  G.world.update(dt, ph.pos);
  if (G.atmo) {
    // with the clock running, one game hour passes every real minute
    if (S.clock && S.hour != null && G.state === 'ride') { S.hour = (S.hour + dt / 60) % 24; G.clockT = (G.clockT || 0) + dt; if (G.clockT > 2) { G.clockT = 0; applyAtmosphere(); } }
    const a = G.atmo.update(dt, camera.position);
    if (a.bolt) sound.thunder(0.6 + Math.random() * 2.5);
    gradePass.uniforms.uFlash.value = a.flash * 0.25;
  }
  G.dust.update(dt);
  if (riding) { updateHud(dt); G.rideT = (G.rideT || 0) + dt; $('hints').style.opacity = G.rideT < 14 || input.keys.has('KeyH') ? 1 : 0; }
  // engine sound
  const hs = Math.hypot(ph.vx, ph.vz);
  const ratio = clamp(Math.abs(ph.spd || 0) / spec.top, 0, 1);
  const gearPos = ratio * 4.6;
  let rpm = ph.grounded ? 0.18 + 0.82 * (gearPos < 1 ? gearPos : 0.45 + 0.55 * (gearPos % 1)) : (inp.throttle ? 1 : 0.35);
  if (ph.grounded && inp.throttle && ratio < 0.05) rpm = 0.6;
  G.rpm = lerp(G.rpm || 0.2, rpm, 1 - Math.exp(-dt * (ph.grounded ? 8 : 4)));
  sound.engine(G.rpm, inp.throttle, hs, !ph.grounded, G.terrain.dirtAt(ph.pos.x, ph.pos.z), (riding || G.state === 'title') && !ph.crashed);
  // grade
  const gp = gradePass.uniforms;
  gp.uSpeed.value = riding && G.cam === 'fp' ? clamp((hs - 12) / 25, 0, 1) : 0;
  gp.uGoggle.value = riding && G.cam === 'fp' && !G.crashCam ? 1 : 0;
  gp.uVig.value = riding ? 0.3 : 0.45;
  composer.render(dt);
  // fps watch: suggest a lower setting if things crawl
  if (riding) {
    G.fps.push(dt); if (G.fps.length > 240) G.fps.shift();
    if (!G.warnedFps && G.fps.length === 240) { const avg = G.fps.reduce((a, b) => a + b) / 240; if (avg > 1 / 26 && S.quality !== 'low') { G.warnedFps = true; toast('Running slow? Try a lower <b>Graphics</b> setting in Settings.', 6); } }
  }
}

// ------------------------------------------------------------------ boot
(async function boot() {
  try {
    $('loadMsg') && ($('loadMsg').textContent = 'Loading rider…');
    await loadRiderModel(new URL('../models/rider.glb', import.meta.url).href);
    await loadMap(career.data.lastMap && MAPS.find(m => m.id === career.data.lastMap && m.level <= career.level) ? career.data.lastMap : 'clay');
    applyGoggles();
    onResize();
    setState('title', 'title');
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    $('loadMsg').textContent = 'Something went wrong while loading: ' + err.message;
  }
})();
window.__hangtime = {
  G, career, camera, renderer, scene, sound, setState, loadMap, applyAtmosphere, passes: () => ({ composer, bloomPass, gradePass }),
  // test hook: run the physics for a while with fixed inputs
  simulate(secs, inp = {}) {
    const base = { steer: 0, throttle: 0, brake: 0, leanBack: false, leanFwd: false, leanAxis: 0, tricks: {} };
    for (let i = 0; i < secs * 120; i++) G.phys.step(FIXED, { ...base, ...(typeof inp === 'function' ? inp(G.phys) : inp) }, career.spec(), { assist: S.assist, level: career.level });
    handleEvents();
  },
};
