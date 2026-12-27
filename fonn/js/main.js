// Fönn: boot and loading, the lodge (menus, shop, locker), the park map, riding, lifts, scoring and parties.
import * as THREE from 'three';
import { PARKS, SUMMIT } from './parks.js?v=19';
import { Atmos } from './atmos.js?v=19';
import { FLOOD, buildTerrain, height, natural, parkAt, profile, makeSnowMaterial, texturesReady, AREA, BOUNDS, centerX, normalAt, snowY } from './terrain.js?v=19';
import { treesReady, backdropReady, cardsReady, cardsOK, cardMeshes, skylineReady, buildBackdrop, makeSky, makeLights, buildForest, buildVillage, buildParks, lightSky, makeSkyline, placeSkyline, buildFences, DragLift, TreeGrid, nameTag, chaletGeometry, chaletMaterials, SUN_DIR, liftLineX } from './world.js?v=19';
import { Skier, SKIER_OPTS, DEFAULT_LOOK, kitReady, lookReady } from './skier.js?v=19';
import { buildTown, buildBar, Walker, BOUNDS as TOWN_BOUNDS, ROOM, BAR_DOOR_IN, STREET } from './town.js?v=19';
import { Gates } from './gates.js?v=19';
import { Life } from './life.js?v=19';
import { PoolGame } from './pool.js?v=19';
import { ChessTown, TABLES as CHESS_TABLES } from './chessgame.js?v=19';
import { loadPeople, Person, PEOPLE, townsName, townsLevel } from './people.js?v=19';
import { Rider } from './rider.js?v=19';
import { Tracks, Spray, Snowfall } from './fx.js?v=19';
import { Input } from './input.js?v=19';
import { Sound } from './audio.js?v=19';
import { Career, ITEMS, ITEM, LOOKS, SLOTS, SKIN_TONES, todaysShop, todaysChallenges, TIME_GOALS } from './career.js?v=19';
import { Account } from './account.js?v=19';
import { Board } from './board.js?v=19';
import { Ghost, Recorder, ghosts } from './ghost.js?v=19';
import { Party, PartyError, MAX_PLAYERS, PARTY_COLORS, normCode } from './party.js?v=19';
import { Thumbs } from './thumbs.js?v=19';
import { clamp, lerp, damp, fmtInt, wrapPi, rng, fbm, ridged } from './util.js?v=19';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
// iPadOS Safari reports itself as a Mac, so also look for a "Mac" with a touch screen
const isTablet = isTouch || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (isTouch) document.body.classList.add('touch');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const career = new Career();
const S = career.data.settings;
// pr = highest pixel ratio; dynamic resolution drops toward min when the frame rate sags
const QUALITY = { low: { pr: 1.5, min: 0.8, shadow: true, soft: false }, medium: { pr: 1.75, min: 0.9, shadow: true, soft: false }, high: { pr: 2, min: 1, shadow: true, soft: true }, ultra: { pr: 2.5, min: 1.25, shadow: true, soft: true } };
// update 5: tablets that saved a heavier setting before the iPad work get the light default once
if (isTablet && !S.tabletReset) { S.quality = ''; S.tabletReset = 1; career.save(); }
let quality = params.get('q') || S.quality || (isTablet ? 'low' : 'high');
if (!QUALITY[quality]) quality = 'high';
SKIER_OPTS.lite = quality === 'low';
const account = new Account();
const board = new Board(account);
const sound = new Sound();
sound.setVolume(S.volume);
sound.musicOn = S.music;
const input = new Input($('touch'));
const party = new Party();
const thumbs = new Thumbs();

// ------------------------------------------------------------------ renderer
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false });
const PR = { max: Math.min(devicePixelRatio, QUALITY[quality].pr), min: Math.min(devicePixelRatio, QUALITY[quality].min) };
PR.cur = PR.max;
renderer.setPixelRatio(PR.cur);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = QUALITY[quality].shadow;
renderer.shadowMap.type = QUALITY[quality].soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;

const W = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.15, 14000) };
const L = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 20000) };
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  for (const c of [W.camera, L.camera]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); }
});

let state = 'loading';
let paused = false;

// ------------------------------------------------------------------ loading screen
const TIPS = [
  'Hold Space to load your pop: the longer you hold, the higher you go. Full after 3 seconds.',
  'A and D spin you in the air. W and S flip you.',
  'Hold J, K, L or I in the air to grab your skis.',
  'Land a few tricks in a row for a combo multiplier.',
  'Slide onto a rail with a little pop. Turn sideways for a boardslide.',
  'Tired of the drag lift? Press F to skip the ride.',
  'Make a party with up to 10 friends from the lodge.',
  'Every trick earns flakes to spend in the shop.',
  'Lóðlína is the steepest line on the mountain. Bring speed control.',
  'Press S to dig in your edges and slow down.',
];
let tipTimer = 0;
(function flakes() {
  const el = $('loading');
  for (let i = 0; i < 26; i++) {
    const f = document.createElement('div');
    f.className = 'flake';
    const s = 2 + Math.random() * 4;
    Object.assign(f.style, { left: Math.random() * 100 + '%', width: s + 'px', height: s + 'px', animationDuration: 5 + Math.random() * 8 + 's', animationDelay: -Math.random() * 10 + 's', opacity: 0.4 + Math.random() * 0.5 });
    el.appendChild(f);
  }
  let t = 0;
  const tip = () => { $('ltip').textContent = TIPS[t++ % TIPS.length]; };
  tip();
  tipTimer = setInterval(tip, 3800);
})();
function progress(p, label) {
  $('lfill').style.width = Math.round(p * 100) + '%';
  $('lpc').textContent = `Loading ${Math.round(p * 100)}%`;
  if (label) $('lstat').textContent = label;
}
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// ------------------------------------------------------------------ the lodge (menu backdrop)
const LODGE_LIGHT = { low: 0.4, over: 0, night: 0, haze: 0.05 };
function buildLodge() {
  const sc = L.scene;
  const sun = new THREE.Vector3(0.84, 0.3, 0.45).normalize();
  L.sun = sun;
  const { env } = makeSky(sc, renderer, { photo: true, sunDir: sun, fog: 0xc9cfe6, fogDensity: 0.0014 });
  const range = makeSkyline(sc); // the big range stands behind the rider here
  range.rotation.y = Math.PI + 0.12; placeSkyline(range, { x: 0, y: 0, z: 0 });
  L.env = env;
  sc.environmentIntensity = 0.4;
  sc.add(new THREE.HemisphereLight(0xb7c4f2, 0xe6e4f0, 0.9));
  const key = new THREE.DirectionalLight(0xffd6b0, 3.6);
  key.position.copy(sun).multiplyScalar(40);
  key.castShadow = renderer.shadowMap.enabled;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 100 });
  key.shadow.bias = -0.0005;
  sc.add(key);
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.8); fill.position.set(3, 4, 8); sc.add(fill);
  // ground: a gentle slope rising behind the rider
  const g = new THREE.PlaneGeometry(600, 600, 120, 120);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const lh = (x, z) => (z < -30 ? Math.pow((-z - 30) / 140, 1.5) * 22 : 0) + fbm(x / 40, z / 40, 3) * 1.2 * clamp(Math.abs(z) / 20 + Math.abs(x) / 20, 0, 1) + (x > 20 ? (x - 20) * 0.08 : 0);
  for (let i = 0; i < p.count; i++) p.setY(i, lh(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  g.setAttribute('groom', new THREE.BufferAttribute(new Float32Array(p.count).fill(0.35), 1));
  const ground = new THREE.Mesh(g, makeSnowMaterial());
  ground.receiveShadow = true;
  sc.add(ground);
  // a pair of curving ski tracks leading off
  const trackMat = new THREE.MeshBasicMaterial({ color: 0xc7c9e6, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const off of [-0.35, 0.35, 1.6, 2.3]) {
    const pts = [];
    for (let t = 0; t <= 1; t += 0.02) { const x = 3 + off + Math.sin(t * 2.4) * 12 + t * 20, z = 3 - t * 60 + Math.cos(t * 3) * 3; pts.push(new THREE.Vector3(x, lh(x, z) + 0.03, z)); }
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.07, 3), trackMat);
    tube.scale.y = 0.3;
    sc.add(tube);
  }
  // snowy spruces: a few big ones close behind the rider, then the forest up the hill
  const r = rng(5), pines = [];
  const pine = (x, z, h) => pines.push({ x, y: lh(x, z) - 0.06 * h, z, h, w: h * (0.52 + r() * 0.1) * (r() < 0.5 ? -1 : 1), v: Math.floor(r() * 4), tint: 0.92 + r() * 0.14 });
  for (const [x, z, h] of [[-4.6, -4.5, 8.5], [-2.7, -8, 7.2], [2.6, -7, 7.8], [4.9, -5.5, 9], [-7.4, -8, 9.5], [7.6, -10, 8.6], [-5.4, -13, 8], [0.9, -15, 7], [5.6, -15, 9], [-1.6, -19, 8]]) pine(x, z, h);
  for (let i = 0; i < 900 && pines.length < 260; i++) {
    const x = (r() - 0.5) * 220, z = -16 - r() * 160;
    if (Math.abs(x) < 4 && z > -30) continue;
    if (x > 0 && x < 22 && z > -56 && z < -30) continue;
    pine(x, z, 5 + r() * 5);
  }
  if (cardsOK()) cardMeshes(sc, pines, quality);
  // the chalet, warm windows on
  const ch = new THREE.Mesh(chaletGeometry(9, 8, 6), chaletMaterials());
  ch.position.set(10, lh(10, -44) - 0.4, -44);
  ch.rotation.y = -0.45;
  ch.castShadow = true; ch.receiveShadow = true;
  sc.add(ch);
  const warm = new THREE.PointLight(0xffa860, 40, 22, 2); warm.position.set(8, 2.5, -37); sc.add(warm);
  // drag lift towers marching up the hill
  const blue = new THREE.MeshStandardMaterial({ color: 0x23324a, roughness: 0.5, metalness: 0.4 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc8322b, roughness: 0.6 });
  const cable = [];
  for (let i = 0; i < 9; i++) {
    const x = 16 + i * 6, z = -14 - i * 18, y = lh(x, z);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 6.5, 8), blue); t.position.set(x, y + 3.2, z);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.9, 8), red); c.position.set(x, y + 0.3, z);
    const a = new THREE.Mesh(new THREE.BoxGeometry(3, 0.16, 0.2), blue); a.position.set(x, y + 6.3, z); a.rotation.y = -0.3;
    sc.add(t, c, a);
    cable.push(new THREE.Vector3(x - 1.3, y + 6.1, z));
  }
  sc.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cable), 60, 0.02, 4), blue));
  L.snow = new Snowfall(sc, 900, 30);
  L.snow.mat.size = 0.05;
  // the rider, front and centre
  L.sk = new Skier(career.look());
  L.sk.setEnv(env);
  L.sk.pose({ mode: 'lobby', crouch: 0.04 });
  L.sk.update(1, true);
  sc.add(L.sk.root);
  L.camera.position.set(0, 1.0, 6.6);
  L.camera.lookAt(0, 1.1, 0);
  L.t = 0;
}

// ------------------------------------------------------------------ the mountain
const trees = new TreeGrid();
let lifts = [], life = null;
let rails = [];
let lights = null;
let me = null, rider = null, tracks = null, spray = null, wsnow = null;
let minimapImg = null;
let mapRuns = null;
let gates = null;

// coloured course ribbons drawn over the mountain on the park map
function buildMapRuns(sc) {
  const g = new THREE.Group();
  for (const p of PARKS) {
    const pos = [], idx = [];
    const n = Math.ceil((p.z1 - p.z0) / 8);
    const w = Math.max(14, p.hw * 0.9);
    for (let i = 0; i <= n; i++) {
      const z = p.z0 + (p.z1 - p.z0) * i / n;
      for (const sd of [-1, 1]) { const x = centerX(p, z) + sd * w; pos.push(x, height(x, z) + 3, z); }
      if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.4, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    m.userData.id = p.id; m.renderOrder = 5;
    g.add(m);
  }
  g.visible = false;
  sc.add(g);
  return g;
}

// ------------------------------------------------------------------ distance culling (tablets: fewer draw calls)
let terrain = null, backdrop = null, cullT = 0, atmos = null, fences = null, wxT = 0, forest = null, town = null, bar = null, npc = null, chess = null;
const PROPS = [];
const CULL = { low: 260, medium: 420, high: 650, ultra: 1e9 }[quality] || 650;
function collectProps(roots) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  const add = o => {
    if (o.isInstancedMesh || o.isLight || o.isPoints || !o.visible) return;
    box.setFromObject(o);
    if (box.isEmpty()) return;
    const r = box.getSize(v).length() / 2;
    if (r > 250) { for (const c of o.children) add(c); return; } // too big to cull whole: look inside
    const off = box.getCenter(new THREE.Vector3()).sub(o.getWorldPosition(v)); // geometry may sit away from the object's origin
    PROPS.push({ o, r, off, p: new THREE.Vector3() });
  };
  for (const root of roots) {
    if (root.isInstancedMesh || (root.geometry && root.geometry.isInstancedBufferGeometry) || !root.visible) continue; // the bar is hidden until you walk in
    if (root.children.length > 3) root.children.forEach(add); else add(root);
  }
}
function cullProps(cam) {
  for (const P of PROPS) { P.o.getWorldPosition(P.p).add(P.off); P.o.visible = P.p.distanceTo(cam) - P.r < CULL; }
}

async function buildMountain() {
  const sc = W.scene;
  const { env, sky } = makeSky(sc, renderer, { photo: true });
  W.env = env; W.sky = sky;
  lights = makeLights(sc, quality);
  if (!renderer.shadowMap.enabled) lights.sun.castShadow = false;
  progress(0.12, 'Shaping the mountain…');
  await frame();
  terrain = await buildTerrain(sc, quality, p => progress(0.12 + p * 0.5, 'Grooming the parks…'));
  progress(0.64, 'Raising the peaks…');
  await frame();
  backdrop = await buildBackdrop(sc, quality);
  progress(0.66, 'Building kickers and rails…');
  await frame();
  const before = new Set(sc.children);
  const pk = buildParks(sc, trees);
  fences = buildFences(sc);
  rails = pk.rails;
  progress(0.72, 'Planting the forest…');
  await frame();
  forest = buildForest(sc, quality, trees);
  progress(0.84, 'Lighting up the village…');
  await frame();
  buildVillage(sc, trees);
  town = buildTown(sc, trees);
  bar = buildBar(sc);
  lifts = PARKS.map(p => new DragLift(p, sc));
  collectProps(sc.children.filter(o => !before.has(o)));
  life = new Life(sc, { lifts, street: STREET, quality }); // after collectProps: the crowd moves, so it is never distance-culled
  tracks = new Tracks(sc, { surface: snowY, fade: Math.min(terrain.lodR, 220) });
  spray = new Spray(sc, quality === 'low' ? 1500 : 2400);
  spray.mat.uniforms.uSun.value = SUN_DIR; // atmos moves the sun; the spray glows when you look toward it
  wsnow = new Snowfall(sc, quality === 'low' ? 900 : isTouch ? 1300 : 2400, 50);
  const ov = params.has('time') || params.has('wx') || params.has('aurora') ? { hour: params.has('time') ? +params.get('time') : undefined, weather: params.get('wx') || undefined, aurora: params.has('aurora') ? +params.get('aurora') : undefined } : null;
  atmos = new Atmos({ scene: sc, sky, lights, renderer, snow: wsnow, sunDir: SUN_DIR, override: ov });
  atmos.floodMats.push(FLOOD);
  if (backdrop) atmos.skyline = backdrop.place;
  gates = new Gates(sc, { shadows: quality !== 'low' });
  me = new Skier(career.look());
  me.setEnv(env);
  me.root.userData.keep = true;
  bar.group.userData.keep = true;
  // Bjössi behind the bar
  const nl = JSON.parse(JSON.stringify(DEFAULT_LOOK));
  Object.assign(nl, { jacket: { color: '#e8e2d6', color2: '#9b2d24', style: 'shell' }, pants: { color: '#2b2d33', style: 'slim' }, helmet: { color: '#4a3020', style: 'beanie' }, skin: '#d8a27e' });
  npc = new Skier(nl, { shadows: true });
  npc.setEnv(env);
  npc.root.position.set(ROOM.x + ROOM.w / 2 - 3.4, 0, ROOM.z - 0.5);
  npc.root.rotation.y = -Math.PI / 2;
  bar.group.add(npc.root);
  sc.add(me.root);
  // outdoor chess tables on the main street; the townsfolk (photoreal people) load in the background
  chess = new ChessTown({ scene: sc, camera: W.camera, renderer, sound, me, quality });
  town.obstacles.push(...chess.obstacles);
  town.spots.push(...chess.spots);
  loadPeople('?v=19').then(tpls => {
    if (!tpls.length) return;
    life.usePeople(tpls, Person, sc, { shadows: quality !== 'low', name: townsName, level: townsLevel });
    for (const T of chess.tables) if (T.resident >= 0) {
      const tpl = tpls.find(t => t.def === PEOPLE[T.resident]);
      if (tpl) { const P = new Person(tpl); if (quality === 'low') P.root.traverse(o => { o.castShadow = false; }); chess.seatResident(T, P); T.residentP = P; }
    }
    for (const s of chess.spots) { const T = chess.tables[s.table]; s.label = T.residentP ? `Play chess with ${T.residentP.name}` : 'Sit down and wait for a chess partner'; }
  });
  rider = new Rider({ rails, trees, tracks, spray, sound, onLand, onGrind, onBail, onLiftEnd });
  (rider.stats = career.skiStats(), rider.board = career.look().skis.kind === 'board');
  liftBar = makeLiftBar();
  sc.add(liftBar);
  mapRuns = buildMapRuns(sc);
  progress(0.92, 'Drawing the trail map…');
  await frame();
  minimapImg = bakeMinimap();
  // warm up the shaders so the first frames on the hill don't stutter
  rider.spawn(centerX(PARKS[5], PARKS[5].z0 + 10), PARKS[5].z0 + 10, 0);
  placeChase(true);
  renderer.compile(sc, W.camera);
  progress(1, 'Ready');
}

// ------------------------------------------------------------------ boot
async function boot() {
  progress(0.02, 'Waxing skis…');
  try { await Promise.race([Promise.all([document.fonts.load('40px "Permanent Marker"'), document.fonts.load('600 16px "DM Sans"')]), new Promise(r => setTimeout(r, 3000))]); } catch (e) { /* draw with fallbacks */ }
  await account.init();
  if (account.user) await syncAccount();
  progress(0.05, 'Opening the lodge…');
  await frame();
  await Promise.all([texturesReady, skylineReady, lookReady(career.look()), treesReady, cardsReady, backdropReady]);
  buildLodge();
  await buildMountain();
  clearInterval(tipTimer);
  $('lstat').textContent = 'Fannfell is open';
  $('lpc').textContent = 'Ready';
  $('lfill').style.width = '100%';
  $('lgo').hidden = false;
  $('lgo').focus();
  const go = () => {
    if (state !== 'loading') return;
    sound.start();
    $('loading').classList.add('out');
    setTimeout(() => { $('loading').hidden = true; }, 700);
    showMenu('home');
    if (account.user && account.user.cloud && account.synced && !account.named) openSignIn(); // left before picking a rider name
    const code = normCode(params.get('party') || '');
    if (code.length === 5) { history.replaceState(null, '', location.pathname); pendingJoin = code; openParty(); }
  };
  $('lgo').onclick = go;
  addEventListener('keydown', e => { if (state === 'loading' && e.code === 'Enter' && !$('lgo').hidden) go(); });
  if (params.has('autostart')) go();
}

// ------------------------------------------------------------------ menu screens
let tab = 'home';
let preview = null; // look being tried on in the lodge
function showMenu(t = tab) {
  leaveTownMode(); endFinish();
  state = 'menu'; leaveMap();
  $('townBack').hidden = !townReturn;
  paused = false;
  input.enabled = false;
  document.body.classList.remove('riding');
  $('menu').hidden = false; $('parks').hidden = true; $('hud').hidden = true; $('pause').hidden = true;
  sound.quiet();
  sound.music(true);
  setTab(t);
  refreshTop();
}
function setTab(t) {
  tab = t;
  $('menu').classList.toggle('home', t === 'home');
  $('menu').classList.toggle('board', t === 'board');
  for (const b of document.querySelectorAll('.nav .tab')) b.classList.toggle('on', b.dataset.tab === t);
  for (const p of document.querySelectorAll('.page')) p.hidden = p.dataset.page !== t;
  preview = null;
  L.sk.setLook(career.look());
  if (t === 'home') renderHome();
  if (t === 'board') renderBoard();
  if (t === 'locker') renderLocker();
  if (t === 'shop') renderShop();
  if (t === 'profile') renderProfile();
}
for (const b of document.querySelectorAll('.nav .tab')) b.onclick = () => { sound.click(); setTab(b.dataset.tab); };

function refreshTop() {
  $('coins').textContent = fmtInt(career.data.coins);
  $('acctName').textContent = account.signedIn ? account.name : 'Sign in';
  const inParty = party.active;
  $('partyBadge').hidden = !inParty;
  $('partyBadge').textContent = party.players.length;
  $('modeSub').textContent = inParty ? (party.isHost ? `${party.players.length} riders · you pick the park` : `${party.players.length} riders · ${party.players.find(p => p.host)?.name || 'the host'} picks the park`) : 'Pick a run and drop in';
  $('partyCardT').textContent = inParty ? `Party ${party.code}` : 'Ride with friends';
  $('partyCardS').textContent = inParty ? `${party.players.length} of ${MAX_PLAYERS} riders` : (account.signedIn ? 'Parties of up to 10' : 'Sign in to make a party');
}
career.onChange(d => { if (state === 'menu') refreshTop(); account.saveCloud(d); });
account.onChange(() => {
  // signed out, here or in another tab: the next person on this device starts clean instead of with this rider's scores
  if (!account.user && account.fb && career.data.uid) { career.reset(); ghosts.clear(); wearLook(); }
  refreshTop(); if (state !== 'menu') return; if (tab === 'profile') renderProfile(); if (tab === 'home') renderHome(); if (tab === 'board') renderBoard();
});
addEventListener('online', () => { if (account.user) syncAccount(); });

function renderHome() {
  const ch = todaysChallenges();
  $('chal').innerHTML = ch.map(c => {
    const done = career.data.chDone[c.id];
    const p = Math.min(1, (career.data.ch[c.id] || 0) / c.goal);
    return `<div class="row ${done ? 'done' : ''}"><span>${esc(c.text)}</span><span class="coin">${c.reward}</span><span class="p"><i style="width:${p * 100}%"></i></span></div>`;
  }).join('');
  const played = career.playedToday() / 60, got = ITEM[career.data.playedGear], next = career.nextGear();
  $('timeNow').textContent = `${Math.floor(played)} min`;
  $('timeGoals').innerHTML = TIME_GOALS.map((g, i) => {
    const from = i ? TIME_GOALS[i - 1].min : 0, p = Math.max(0, Math.min(1, (played - from) / (g.min - from)));
    return `<div class="${p === 1 ? 'done' : ''}"><span class="p"><i style="width:${p * 100}%"></i></span><b>${g.min} min</b>${g.gear && (next || got) ? '<span>Gear</span>' : `<span class="coin">${g.reward}</span>`}</div>`;
  }).join('');
  $('timeGear').textContent = got ? `Earned: ${got.name}, in your locker${next ? `. Tomorrow: ${next.name}` : ''}` : next ? `60 min gear: ${next.name}` : '';
  renderTop3();
}

// ---------------- play time: counts on the mountain and in town, not in menus, on pause or when nobody has touched anything for 2 minutes
const IDLE = 120000;
let touched = performance.now();
for (const ev of ['keydown', 'pointerdown', 'pointermove', 'touchmove', 'wheel']) addEventListener(ev, () => { touched = performance.now(); }, { capture: true, passive: true });
function countPlay(sec) {
  if (paused || (state !== 'ride' && state !== 'town')) return;
  if (input.padActive()) touched = performance.now();
  if (performance.now() - touched > IDLE) return;
  for (const g of career.play(sec)) { toast(`${g.min} minutes played today · ${g.item ? `you earned the ${g.item.name}, see your locker` : `+${g.flakes} flakes`}`, 5000); sound.coins(); }
}

// ---------------- leaderboard: the top 10 on each slope, and the top 3 on the lobby's own card
const lastPark = () => parkById(career.data.lastPark) || parkById('slope');
const isMe = r => account.user && r.uid === account.user.uid;
let boardPark = null, top3For = '';
function renderTop3() {
  const row = (n, name, score, me) => `<div class="tr ${me ? 'me' : ''}"><i>${n}</i><span>${esc(name)}</span><b>${fmtInt(score)}</b></div>`;
  if (!board.online) { // no online board: the rider's own best slopes
    const own = PARKS.filter(p => career.data.best[p.id]).sort((a, b) => career.data.best[b.id] - career.data.best[a.id]).slice(0, 3);
    $('top3T').textContent = 'Your best runs';
    $('top3').innerHTML = own.map((p, i) => row(i + 1, p.name, career.data.best[p.id])).join('') || '<p>Finish a slope to set your first score.</p>';
    return;
  }
  const p = lastPark(), key = top3For = p.id;
  $('top3T').textContent = `Top 3 on ${p.name}`;
  if (!$('top3').firstChild) $('top3').innerHTML = '<p>Loading…</p>';
  board.top(p.id).then(rows => {
    if (top3For !== key) return;
    $('top3').innerHTML = rows.slice(0, 3).map((r, i) => row(i + 1, isMe(r) ? 'You' : r.name, r.score, isMe(r))).join('') || '<p>No scores here yet. Be the first.</p>';
  }).catch(() => { if (top3For === key) $('top3').innerHTML = '<p>Can’t reach the leaderboard right now.</p>'; });
}
function openBoard(p) { boardPark = p || lastPark(); showMenu('board'); }
async function renderBoard() {
  const p = boardPark = boardPark || lastPark();
  $('bdTabs').innerHTML = PARKS.map(q => `<button data-p="${q.id}" class="${q === p ? 'on' : ''}"><i style="background:${q.color}"></i><span>${esc(q.name)}<small>${esc(q.sub)}</small></span></button>`).join('');
  for (const b of $('bdTabs').children) b.onclick = () => { sound.click(); boardPark = parkById(b.dataset.p); renderBoard(); };
  const tabs = $('bdTabs'), on = tabs.querySelector('.on');
  tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - 60; // on a phone the slopes sit in a row that scrolls
  $('bdName').textContent = p.name;
  const row = (n, name, sub, score, me) => `<div class="rw ${me ? 'me' : 'p' + n}"><b class="mk">${n}</b><span>${esc(name)}<small>${esc(sub || '')}</small></span><b class="mk s">${fmtInt(score)}</b></div>`;
  const mine = career.data.best[p.id] || 0, list = $('bdList'), foot = $('bdFoot');
  foot.innerHTML = '';
  if (!board.online) {
    list.innerHTML = `<p class="msg">The online leaderboard isn’t open yet. Your best runs are kept on this device.</p>${mine ? row('', 'You', career.data.bestTrick[p.id], mine, true) : ''}`;
    return;
  }
  list.innerHTML = '<p class="msg">Loading…</p>';
  try {
    const rows = await board.top(p.id);
    if (boardPark !== p) return;
    list.innerHTML = rows.map((r, i) => row(i + 1, isMe(r) ? 'You' : r.name, r.trick, r.score, isMe(r))).join('') || '<p class="msg">Nobody has a score on this slope yet. Finish a run to be the first.</p>';
    if (!account.signedIn) {
      foot.innerHTML = `<span>${mine ? `Your best here is ${fmtInt(mine)}. ` : ''}Sign in to put your runs on the board.</span><button class="cta sm"><span>Sign in</span><span class="arr">↗</span></button>`;
      foot.querySelector('button').onclick = () => { sound.click(); openSignIn(); };
    } else if (mine && !rows.some(isMe)) {
      const n = await board.rank(p.id, mine);
      if (boardPark === p) foot.innerHTML = row(n, 'You', career.data.bestTrick[p.id], mine, true);
    }
  } catch (e) {
    if (boardPark !== p) return;
    list.innerHTML = '<p class="msg">Can’t reach the leaderboard right now.</p><button class="btn">Try again</button>';
    list.querySelector('button').onclick = () => renderBoard();
  }
}
/** put every best run of this rider on the board (after signing in, or a new name) */
async function postBests() {
  try {
    const put = await Promise.all(PARKS.filter(p => career.data.best[p.id]).map(p => board.submit(p.id, career.data.best[p.id], career.data.bestTrick[p.id])));
    if (put.some(Boolean) && state === 'menu') { if (tab === 'home') renderTop3(); if (tab === 'board') renderBoard(); }
  } catch (e) { console.warn('leaderboard', e); }
}

// ---------------- music player: in the lobby and on the pause screen
function renderPlayers() {
  const pl = sound.playlist, on = sound.musicOn;
  for (const el of document.querySelectorAll('.player')) {
    el.classList.toggle('off', !on);
    el.querySelector('span').lastChild.textContent = pl.track.title;
    el.querySelector('em').textContent = on ? 'Now playing' : 'Paused';
    el.querySelector('[data-m=play]').setAttribute('aria-label', on ? 'Pause music' : 'Play music');
  }
}
function setMusicOn(on) { S.music = on; sound.setMusic(on); career.save(); renderPlayers(); }
for (const el of document.querySelectorAll('.player')) {
  const ic = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  el.innerHTML = `<i class="eq"><b></b><b></b><b></b><b></b></i><span><em></em>-</span>
    <button data-m="prev" aria-label="Previous song">${ic('M7 5 V19 M19 5 L10 12 L19 19 Z')}</button>
    <button data-m="play">${ic('M9 5 V19 M15 5 V19').replace('<svg', '<svg class="pa"')}${ic('M8 5 L19 12 L8 19 Z').replace('<svg', '<svg class="pl"')}</button>
    <button data-m="next" aria-label="Next song">${ic('M17 5 V19 M5 5 L14 12 L5 19 Z')}</button>`;
  el.onclick = e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    if (b.dataset.m === 'play') { setMusicOn(!sound.musicOn); return; }
    if (!sound.musicOn) setMusicOn(true);
    sound.playlist[b.dataset.m]();
  };
}
sound.playlist.onChange(renderPlayers);
renderPlayers();

$('rideBtn').onclick = () => { sound.click(); showParks(); };
$('partyCard').onclick = () => { sound.click(); openParty(); };
$('lockerCard').onclick = () => { sound.click(); setTab('locker'); };
$('boardCard').onclick = () => { sound.click(); openBoard(); };
$('top3Card').onclick = () => { sound.click(); openBoard(); };
$('coins').onclick = () => { sound.click(); setTab('shop'); };
$('brand').onclick = () => { sound.click(); setTab('home'); };
$('acctBtn').onclick = () => { sound.click(); if (account.signedIn) setTab('profile'); else openSignIn(); };
$('partyBtn').onclick = () => { sound.click(); if (!$('drawer').hidden) closeDrawer(); else openParty(); };
$('settingsBtn').onclick = () => { sound.click(); openSettings(); };
for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => { sound.click(); ({ howto: openHowTo, settings: openSettings, credits: openCredits })[b.dataset.open](); };

// ---------------- locker
let lockerSlot = 'skis';
function renderLocker() {
  $('slots').innerHTML = SLOTS.map(s => `<button data-s="${s.id}" class="${s.id === lockerSlot ? 'on' : ''}">${s.name}</button>`).join('');
  for (const b of $('slots').children) b.onclick = () => { lockerSlot = b.dataset.s; renderLocker(); };
  const items = ITEMS.filter(i => i.slot === lockerSlot);
  const owned = items.filter(i => career.owns(i.id)), locked = items.filter(i => !career.owns(i.id));
  $('owned').innerHTML = [...owned, ...locked].map(i => `<button data-id="${i.id}" class="${career.data.equip[i.slot] === i.id ? 'on' : ''} ${career.owns(i.id) ? '' : 'lock'}" title="${esc(i.name)}"><img alt=""><span>${esc(i.name)}${career.owns(i.id) ? '' : ' · ' + (i.earn ? '60 min' : fmtInt(i.price))}</span></button>`).join('');
  for (const b of $('owned').children) {
    const it = ITEM[b.dataset.id];
    const look = career.look({ ...career.data.equip, [it.slot]: it.id });
    thumbs.get('w-' + it.id + '-' + (career.data.who ? 'w' : 'm') + career.data.skin + '-' + JSON.stringify(career.data.equip), look, it.slot === 'skis' ? 'skis' : 'body').then(u => { const img = b.querySelector('img'); if (img) img.src = u; });
    b.onclick = () => {
      sound.click();
      if (!career.owns(it.id) && it.earn) { toast('Can’t be bought. Play 60 minutes in a day to earn the next Aurora piece', 4500); return; }
      if (!career.owns(it.id)) { openBuy({ kind: 'item', item: it }); return; }
      career.equip(it.id);
      L.sk.setLook(career.look());
      if (me) me.setLook(career.look());
      rider && (rider.stats = career.skiStats(), rider.board = career.look().skis.kind === 'board');
      party.updateMe(meInfo());
      renderLocker();
    };
  }
  $('who').innerHTML = ['Man', 'Woman'].map((n, i) => `<button class="${(career.data.who ? 1 : 0) === i ? 'on' : ''}" data-i="${i}"><img alt=""><span>${n}</span></button>`).join('');
  for (const b of $('who').children) {
    const i = +b.dataset.i, look = career.look(undefined, undefined, i);
    thumbs.get('f-' + i + career.data.skin + '-' + JSON.stringify(career.data.equip), look, 'face').then(u => { const img = b.querySelector('img'); if (img) img.src = u; });
    b.onclick = () => { sound.click(); career.data.who = i; career.save(); L.sk.setLook(career.look()); me && me.setLook(career.look()); party.updateMe(meInfo()); renderLocker(); };
  }
  $('skins').innerHTML = SKIN_TONES.map((c, i) => `<button style="background:${c}" class="${career.data.skin === i ? 'on' : ''}" data-i="${i}" aria-label="Skin tone ${i + 1}"></button>`).join('');
  for (const b of $('skins').children) b.onclick = () => { career.data.skin = +b.dataset.i; career.save(); L.sk.setLook(career.look()); me && me.setLook(career.look()); party.updateMe(meInfo()); renderLocker(); };
  const sk = ITEM[career.data.equip.skis];
  const bar = (n, v) => `<div><div class="stat" style="border:0;padding:0"><span>${n}</span><b>${Math.round(v * 10)}</b></div><div style="height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden"><div style="height:100%;width:${v * 100}%;background:var(--cream)"></div></div></div>`;
  $('skiStats').innerHTML = `<div class="caps">On your feet</div><div class="mk" style="font-size:30px">${esc(sk.name)}</div><div style="color:var(--dim);font-size:14px">${esc(sk.blurb || '')}</div>${bar('Speed', sk.stats.speed)}${bar('Pop', sk.stats.pop)}${bar('Spin', sk.stats.spin)}${bar('Edge grip', sk.stats.grip)}`;
}

// ---------------- shop
function renderShop() {
  const shop = todaysShop();
  const card = (o) => {
    const owned = o.kind === 'look' ? o.look.items.every(id => career.owns(id)) : career.owns(o.item.id);
    const name = o.kind === 'look' ? o.look.name : o.item.name;
    const price = o.kind === 'look' ? o.look.price : o.item.price;
    const label = o.kind === 'look' ? `Look · ${o.look.items.length} pieces` : SLOTS.find(s => s.id === o.item.slot).name;
    const bg = o.kind === 'look' ? o.look.bg : o.item.slot === 'skis' ? '#3a2422' : '#262a36';
    const st = o.kind === 'item' && o.item.stats ? `<div class="bars">${['speed', 'pop', 'spin', 'grip'].map(k => `<div>${k}<i><b style="width:${o.item.stats[k] * 100}%"></b></i></div>`).join('')}</div>` : '';
    return `<button class="item ${o.kind === 'item' && o.item.slot === 'skis' ? 'skis' : ''}" style="background:radial-gradient(circle at 50% 40%, ${bg}, #17191f 75%)" data-k="${o.kind}" data-id="${o.kind === 'look' ? o.look.id : o.item.id}"><img alt=""><span class="price coin">${price ? fmtInt(price) : 'Free'}<small>${o.kind === 'look' ? 'LOOK' : ''}</small></span><span class="new ${owned ? 'own' : ''}">${owned ? 'OWNED' : 'NEW'}</span>${st}<span class="nm"><div class="caps">${esc(label)}</div><div class="mk">${esc(name)}</div></span></button>`;
  };
  $('shopLooks').innerHTML = shop.looks.map(l => card({ kind: 'look', look: l })).join('');
  $('shopGear').innerHTML = shop.singles.map(i => card({ kind: 'item', item: i })).join('');
  $('shopSkis').innerHTML = shop.skis.map(i => card({ kind: 'item', item: i })).join('');
  for (const b of document.querySelectorAll('#shopScroll .item')) {
    const o = b.dataset.k === 'look' ? { kind: 'look', look: LOOKS.find(l => l.id === b.dataset.id) } : { kind: 'item', item: ITEM[b.dataset.id] };
    const look = lookFor(o);
    thumbs.get('s-' + b.dataset.id + '-' + (career.data.who ? 'w' : 'm') + career.data.skin, look, o.kind === 'item' && o.item.slot === 'skis' ? 'skis' : 'body').then(u => { const img = b.querySelector('img'); if (img) img.src = u; });
    b.onclick = () => { sound.click(); openBuy(o); };
  }
  const tick = () => {
    const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
    const s = Math.max(0, (mid - now) / 1000);
    $('shopTimer').textContent = `${Math.floor(s / 3600)}H ${Math.floor((s % 3600) / 60)}M`;
  };
  tick();
  clearInterval(renderShop.t); renderShop.t = setInterval(tick, 30000);
}
function lookFor(o) {
  const eq = { ...career.data.equip };
  if (o.kind === 'look') for (const id of o.look.items) eq[ITEM[id].slot] = id;
  else eq[o.item.slot] = o.item.id;
  return career.look(eq);
}
function openBuy(o) {
  const ids = o.kind === 'look' ? o.look.items : [o.item.id];
  const missing = ids.filter(id => !career.owns(id));
  const price = o.kind === 'look' ? (missing.length === ids.length ? o.look.price : missing.reduce((s, id) => s + ITEM[id].price, 0)) : o.item.price;
  const name = o.kind === 'look' ? o.look.name : o.item.name;
  const can = career.data.coins >= price;
  const owned = missing.length === 0;
  modal(`<div class="caps">${o.kind === 'look' ? 'Full look' : SLOTS.find(s => s.id === o.item.slot).name}</div>
    <div class="mk">${esc(name)}</div>
    <img id="buyImg" alt="" style="width:100%;aspect-ratio:1/0.82;object-fit:contain;border-radius:10px;background:radial-gradient(circle at 50% 40%, #3a3f50, #17191f 75%)">
    ${o.kind === 'look' ? `<p>${ids.map(id => esc(ITEM[id].name) + (career.owns(id) ? ' ✓' : '')).join(' · ')}</p>` : `<p>${esc(o.item.blurb || '')}</p>`}
    ${owned ? '<button class="cta sm" id="buyWear"><span>Wear it</span><span class="arr">↗</span></button>' :
    `<button class="cta sm" id="buyGo" ${can ? '' : 'disabled'}><span>${can ? 'Buy and wear' : 'Need ' + fmtInt(price - career.data.coins) + ' more'}</span><span class="coin" style="font-family:var(--body);font-size:18px">${fmtInt(price)}</span></button>`}
    <button class="btn" id="buyClose">Close</button>`);
  thumbs.get('b-' + (o.kind === 'look' ? o.look.id : o.item.id) + '-' + (career.data.who ? 'w' : 'm') + career.data.skin, lookFor(o), o.kind === 'item' && o.item.slot === 'skis' ? 'skis' : 'body').then(u => { const i = $('buyImg'); if (i) i.src = u; });
  const wear = () => { for (const id of ids) career.equip(id); L.sk.setLook(career.look()); me && me.setLook(career.look()); rider && (rider.stats = career.skiStats(), rider.board = career.look().skis.kind === 'board'); party.updateMe(meInfo()); };
  if ($('buyGo')) $('buyGo').onclick = () => { if (career.buy(ids, price)) { sound.coins(); wear(); closeModal(); toast(`${name} is yours`); if (tab === 'shop') renderShop(); else if (tab === 'locker') renderLocker(); } };
  if ($('buyWear')) $('buyWear').onclick = () => { wear(); closeModal(); toast(`Wearing ${name}`); if (tab === 'locker') renderLocker(); };
  $('buyClose').onclick = closeModal;
}

// ---------------- profile
function renderProfile() {
  const st = career.data.stats;
  const row = (a, b) => `<div class="stat"><span>${a}</span><b>${b}</b></div>`;
  const acct = account.signedIn
    ? `<div class="caps">Signed in${account.user.cloud ? '' : ' on this device'}</div><div class="mk" style="font-size:40px">${esc(account.name)}</div>
       <div class="row" style="display:flex;gap:8px"><input id="pfName" placeholder="Rider name" value="${esc(account.name)}" maxlength="16"><button class="btn" id="pfSave">Rename</button></div>
       <button class="btn" id="pfOut">Sign out</button>`
    : `<div class="caps">Not signed in</div><div class="mk" style="font-size:40px">Guest rider</div><p style="margin:0;color:var(--dim)">Sign in to make parties and ride with your friends.</p><button class="cta sm" id="pfIn"><span>Sign in</span><span class="arr">↗</span></button>`;
  const best = PARKS.map(p => row(`${esc(p.name)} <span style="color:var(--dim)">${esc(p.sub)}</span>`, career.data.best[p.id] ? fmtInt(career.data.best[p.id]) : '–')).join('');
  $('profilePanel').innerHTML = `${acct}<div style="overflow-y:auto;display:grid;gap:8px;margin-top:6px">
    <div class="caps" style="margin-top:8px">Stats</div>
    ${row('Points', fmtInt(st.points))}${row('Tricks landed', fmtInt(st.tricks))}${row('Best trick', st.bestTrick ? esc(st.bestTrick) + ' · ' + fmtInt(st.bestTrickPts) : '–')}
    ${row('Air time', (st.airTime | 0) + ' s')}${row('Rails slid', (st.railDist | 0) + ' m')}${row('Distance skied', (st.distance / 1000).toFixed(1) + ' km')}${row('Top speed', Math.round(st.topSpeed * 3.6) + ' km/h')}${row('Bails', st.bails)}
    <div class="caps" style="margin-top:8px">Best runs</div>${best}</div>`;
  if ($('pfIn')) $('pfIn').onclick = () => openSignIn();
  if ($('pfOut')) $('pfOut').onclick = async () => { if (party.active) party.leave(); await account.signOut(); renderProfile(); refreshTop(); };
  if ($('pfSave')) $('pfSave').onclick = () => { if (!account.rename($('pfName').value)) { toast('Use at least 2 letters'); return; } party.updateMe(meInfo()); career.save(); postBests(); toast('Name saved'); };
}

// ------------------------------------------------------------------ modals
function modal(html) { $('mbox').innerHTML = html; $('modal').hidden = false; }
function closeModal() { $('modal').hidden = true; $('mbox').innerHTML = ''; }
$('modal').addEventListener('pointerdown', e => { if (e.target === $('modal')) closeModal(); });
function toast(t, ms = 2600) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), ms);
}

function openHowTo() {
  const k = (a, b) => `<span>${a.split(' ').map(x => `<span class="key">${x}</span>`).join(' ')}</span><span>${b}</span>`;
  modal(`<div class="mk">How to ride</div>
    <div class="help">
      ${k('A D', 'Turn on the snow · spin in the air')}
      ${k('W', 'Tuck for speed · front flip in the air')}
      ${k('S', 'Dig in and slow down · back flip in the air')}
      ${k('SPACE', 'Hold to load up (the meter fills in 3 s), let go to pop')}
      ${k('J K L I', 'Grabs: Mute, Safety, Japan, Tail (Shift = Safety)')}
      ${k('E', 'Ride the drag lift')}
      ${k('F', 'Skip the lift ride')}
      ${k('R', 'Back to the top of the park')}
      ${k('ESC', 'Menu')}
    </div>
    <p>Land with your skis pointing down the hill (forwards or switch) and your feet under you. Link tricks within three seconds for a combo. Slide rails by popping onto them; turn sideways for a boardslide. In Bærinn, hit the snow kickers onto the chalets and ride the roof ridge. On a phone: stick on the left, Jump and Grab on the right.</p>
    <button class="btn" onclick="document.getElementById('modal').hidden=true">Got it</button>`);
}
function openCredits() {
  modal(`<div class="mk">Credits</div>
    <p>Fönn is made by Einar Kári for einarkari.com. Built with three.js.</p>
    <p>The rider's clothes and gear and the snowy spruce trees are modelled in Blender. Snow, rock, fabric, bark, wood and corrugated iron textures are generated with Higgsfield.</p>
    <p>Fonts: Permanent Marker (Apache 2.0) and DM Sans (Open Font License). The songs are made with ElevenLabs Music on Higgsfield. Every other sound is made live in your browser.</p>
    <p>Parties travel through free public message relays (EMQX and HiveMQ).</p>
    <button class="btn" onclick="document.getElementById('modal').hidden=true">Close</button>`);
}
function openSettings() {
  modal(`<div class="mk">Settings</div>
    <div class="range"><span>Graphics</span><select id="stQ">${['low', 'medium', 'high', 'ultra'].map(q => `<option value="${q}" ${q === quality ? 'selected' : ''}>${q[0].toUpperCase() + q.slice(1)}${q === 'low' ? ' (best for iPad)' : ''}</option>`).join('')}</select></div>
    <div class="range"><span>Volume</span><input type="range" id="stV" min="0" max="1" step="0.05" value="${S.volume}" style="padding:0"></div>
    <div class="range"><span>Music</span><select id="stM"><option value="1" ${S.music ? 'selected' : ''}>On</option><option value="0" ${S.music ? '' : 'selected'}>Off</option></select></div>
    <div class="range"><span>Ghost</span><select id="stGh"><option value="1" ${S.ghost === false ? '' : 'selected'}>On</option><option value="0" ${S.ghost === false ? 'selected' : ''}>Off</option></select></div>
    <div class="range"><span>Camera</span><select id="stC"><option value="0.8" ${S.cam == 0.8 ? 'selected' : ''}>Close</option><option value="1" ${S.cam == 1 ? 'selected' : ''}>Normal</option><option value="1.3" ${S.cam == 1.3 ? 'selected' : ''}>Far</option></select></div>
    <p id="stNote" style="color:var(--dim);font-size:14px"></p>
    <button class="btn" id="stClose">Done</button>`);
  $('stV').oninput = e => { S.volume = +e.target.value; sound.setVolume(S.volume); career.save(); };
  $('stM').onchange = e => setMusicOn(e.target.value === '1');
  $('stGh').onchange = e => { S.ghost = e.target.value === '1'; if (!S.ghost && ghost) ghost.stop(); career.save(); };
  $('stC').onchange = e => { S.cam = +e.target.value; career.save(); };
  $('stQ').onchange = e => { S.quality = e.target.value; career.save(); $('stNote').innerHTML = 'New graphics settings apply after a reload. <button class="btn" onclick="location.reload()">Reload now</button>'; };
  $('stClose').onclick = closeModal;
}

// ---------------- signing in: the rider on the left, the form on the right (over the lobby or the finish screen)
let signing = false;
function closeSignIn() { signing = false; $('signin').hidden = true; $('signin').innerHTML = ''; document.body.classList.remove('signing'); }
/** @param after called once signed in; @param mode 'up' = new account, 'in' = existing one */
function openSignIn(after, mode = 'up') {
  signing = true;
  document.body.classList.add('signing');
  const el = $('signin'), cloud = account.cloud, pickName = cloud && account.signedIn; // signed in with Google, no rider name yet
  const arrow = '<svg viewBox="0 0 24 24"><path d="M6 18 L18 6 M8 6 H18 V16"/></svg>';
  const field = (id, ph, type, auto, more = '') => `<input id="${id}" type="${type}" placeholder="${ph}" aria-label="${ph}" autocomplete="${auto}" ${more}>`;
  const nameField = field('siName', 'Rider name', 'text', 'nickname', 'maxlength="16"');
  const text = !cloud ? ['Pick a rider name', 'Friends see it in parties and above your head on the mountain. Your profile is kept on this device.', 'Sign in']
    : pickName ? ['Pick a rider name', 'This is the name everyone sees on the leaderboard and on the mountain.', 'Save name']
      : mode === 'up' ? ['Join the leaderboard', 'Sign in and your best run on every slope counts. Your gear and flakes follow you to any device.', 'Create account']
        : ['Welcome back', 'Sign in with the email you used before.', 'Sign in'];
  el.innerHTML = `<form class="sg" novalidate>
    <h2 class="mk">${text[0]}</h2><p>${text[1]}</p>
    ${cloud && !pickName ? '<button type="button" class="gb" id="siG"><svg viewBox="0 0 24 24"><path fill="#4285F4" d="M23 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.4z"/><path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3a11.5 11.5 0 0 0 10.2 6.3z"/><path fill="#FBBC05" d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z"/><path fill="#EA4335" d="M12 5.1c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 6.8l3.8 3C6.5 7.1 9 5.1 12 5.1z"/></svg>Continue with Google</button><div class="or">or use your email</div>' : ''}
    ${!cloud || pickName || mode === 'up' ? nameField : ''}
    ${cloud && !pickName ? field('siEmail', 'Email', 'email', 'email') + field('siPass', 'Password', 'password', mode === 'up' ? 'new-password' : 'current-password') : ''}
    <div class="err" id="siErr" role="alert"></div>
    <button class="cta" id="siGo"><span>${text[2]}</span>${arrow}</button>
    <div class="lnk">${cloud && !pickName ? `<button type="button" id="siSwap">${mode === 'up' ? 'I already have an account' : 'Make a new account'}</button>` : ''}<button type="button" id="siX">${pickName ? 'Sign out' : 'Keep playing as a guest'}</button></div>
  </form>`;
  el.hidden = false;
  let busy = false;
  const run = async fn => {
    if (busy) return;
    busy = true; $('siErr').textContent = ''; $('siGo').disabled = true;
    try {
      await fn();
      if (signing && account.user.cloud) await fetchSave();
      if (!signing) { if (account.user && account.user.cloud) account.signOut(); return; } // went back to being a guest meanwhile
      if (account.user.cloud && !account.named) { openSignIn(after); return; }
      closeSignIn(); ownGame(); refreshTop();
      postBests();
      party.updateMe(meInfo());
      toast(`Welcome, ${account.name}`);
      if (after) after();
    } catch (e) { if ($('siErr')) { $('siErr').textContent = account.errorText(e); $('siGo').disabled = false; } } finally { busy = false; }
  };
  el.firstChild.onsubmit = e => {
    e.preventDefault(); sound.click();
    const v = id => $(id) ? $(id).value : '';
    run(async () => {
      if (!cloud) account.signInLocal(v('siName'));
      else if (pickName) { if (!account.rename(v('siName'))) throw new Error('Pick a rider name with at least 2 letters.'); }
      else if (mode === 'up') await account.signUp(v('siName'), v('siEmail'), v('siPass'));
      else await account.signInEmail(v('siEmail'), v('siPass'));
    });
  };
  if ($('siG')) $('siG').onclick = () => run(() => account.signInGoogle());
  if ($('siSwap')) $('siSwap').onclick = () => openSignIn(after, mode === 'up' ? 'in' : 'up');
  $('siX').onclick = () => { closeSignIn(); pendingJoin = ''; if (account.user && account.user.cloud) account.signOut(); };
  if (!isTouch) el.querySelector('input').focus();
}
/** the account's saved game replaces the guest's, but keeps any better runs just made as a guest */
async function fetchSave() {
  if (account.synced) return;
  const d = await account.loadSave();
  if (!account.synced) return;
  if (career.data.uid && career.data.uid !== account.user.uid) { career.reset(); ghosts.clear(); } // somebody else's game
  const here = career.data;
  if (!d) return; // a new account carries on with the game played so far
  // runs this account made here that never reached the cloud: the game on this device is the newer one
  if (here.uid && here.stats.points > ((d.stats || {}).points || 0)) return;
  career.adopt(d);
  for (const id in here.best) career.best(id, here.best[id], (here.bestTrick || {})[id]);
  wearLook();
}
/** from here on the game on this device belongs to the account, and is saved to it */
function ownGame() { career.data.uid = account.user.cloud ? account.user.uid : ''; career.save(); }
/** at the start, or back online: fetch the save of a rider who is already signed in */
async function syncAccount() {
  if (!account.user.cloud || account.synced) return;
  try { await fetchSave(); if (account.synced && account.named) { ownGame(); postBests(); } } catch (e) { /* offline */ }
}
function wearLook() {
  if (L.sk) L.sk.setLook(career.look());
  if (me) me.setLook(career.look());
  if (rider) { rider.stats = career.skiStats(); rider.board = career.look().skis.kind === 'board'; }
}

// ------------------------------------------------------------------ party
let pendingJoin = '';
const remotes = new Map();
function meInfo() { return { name: account.name, equip: career.data.equip, skin: career.data.skin, who: career.data.who ? 1 : 0, score: session.score }; }

function openParty() {
  if (account.signedIn && account.cloud && !account.synced) { syncAccount().then(() => { if (account.synced) openParty(); else toast('No connection. Check your internet and try again.'); }); return; }
  if (!account.signedIn || (account.cloud && !account.named)) { openSignIn(() => openParty()); return; }
  $('drawer').hidden = false;
  renderDrawer();
  if (pendingJoin && !party.active) { const c = pendingJoin; pendingJoin = ''; joinParty(c); }
}
function closeDrawer() { $('drawer').hidden = true; }
let partyBusy = '';
// lobby updates arrive often: only rebuild the drawer when what it shows changed, so buttons stay clickable
let drawerHTML = '', drawerChanged = false;
function setDrawer(html) {
  drawerChanged = html !== drawerHTML || !$('drawer').firstChild;
  if (drawerChanged) { drawerHTML = html; $('drawer').innerHTML = html; }
}
function renderDrawer() {
  const d = $('drawer');
  if (d.hidden) return;
  if (!party.active) {
    setDrawer(`<div class="mk">Party</div><p style="margin:0;color:var(--dim)">Ride the mountain with up to ${MAX_PLAYERS} friends. Make a party and send them the code.</p>
      <button class="cta sm" id="pdCreate" ${partyBusy ? 'disabled' : ''}><span>Make a party</span><span class="arr">↗</span></button>
      <div class="caps" style="margin-top:6px">Join a friend</div>
      <div style="display:flex;gap:8px"><input id="pdCode" placeholder="Party code" maxlength="5" style="text-transform:uppercase;font-weight:700;letter-spacing:.15em"><button class="btn" id="pdJoin" ${partyBusy ? 'disabled' : ''}>Join</button></div>
      <div class="err" id="pdErr" style="color:#ff8a73;font-weight:600">${esc(partyBusy)}</div>
      <button class="btn" id="pdClose">Close</button>`);
    if (!drawerChanged) return;
    $('pdCreate').onclick = createParty;
    $('pdJoin').onclick = () => joinParty($('pdCode').value);
    $('pdCode').onkeydown = e => { if (e.key === 'Enter') joinParty($('pdCode').value); };
  } else {
    const host = party.players.find(p => p.host);
    setDrawer(`<div class="mk">Party</div><div class="code">${esc(party.code)}</div>
      <button class="btn" id="pdCopy">Copy invite link</button>
      <div class="caps">${party.players.length} of ${MAX_PLAYERS} riders</div>
      <div class="members">${party.players.map(p => `<div><i style="background:${PARTY_COLORS[p.color % PARTY_COLORS.length]}"></i>${esc(p.name)}${p.id === party.myId ? ' (you)' : ''}<small>${p.host ? 'Host' : ''}</small></div>`).join('')}</div>
      ${party.isHost ? `<button class="cta sm" id="pdPick"><span>Pick a park for everyone</span><span class="arr">↗</span></button>` : `<p style="margin:0;color:var(--dim)">${esc(host ? host.name : 'The host')} picks the park. You can ride anywhere on the mountain meanwhile.</p>`}
      <button class="btn" id="pdLeave">${party.isHost ? 'Close the party' : 'Leave the party'}</button>
      <button class="btn" id="pdClose">Close</button>`);
    if (!drawerChanged) return;
    $('pdCopy').onclick = async () => { try { await navigator.clipboard.writeText(party.inviteLink()); toast('Invite link copied'); } catch (e) { toast(party.inviteLink(), 6000); } };
    if ($('pdPick')) $('pdPick').onclick = () => { closeDrawer(); showParks(); };
    $('pdLeave').onclick = () => { party.leave(); clearRemotes(); renderDrawer(); refreshTop(); };
  }
  $('pdClose').onclick = closeDrawer;
}
async function createParty() {
  partyBusy = 'Making a party…'; renderDrawer();
  try { await party.create(meInfo()); partyBusy = ''; sound.coins(); } catch (e) { partyBusy = e instanceof PartyError ? e.message : 'Could not make a party. Try again.'; }
  renderDrawer(); refreshTop();
  if (partyBusy) setTimeout(() => { partyBusy = ''; renderDrawer(); }, 5000);
}
async function joinParty(code) {
  code = normCode(code);
  if (code.length !== 5) { partyBusy = 'A party code has 5 letters and numbers.'; renderDrawer(); partyBusy = ''; return; }
  partyBusy = `Looking for party ${code}…`; renderDrawer();
  try {
    await party.join(code, meInfo(), (s, host) => { if (s === 'found') { partyBusy = `Found ${host || 'the party'}. Joining…`; renderDrawer(); } });
    partyBusy = ''; sound.coins(); toast(`You joined party ${code}`);
  } catch (e) { partyBusy = e instanceof PartyError ? e.message : 'Could not join that party.'; }
  renderDrawer(); refreshTop();
  if (partyBusy) { const b = partyBusy; setTimeout(() => { if (partyBusy === b) { partyBusy = ''; renderDrawer(); } }, 7000); }
}
party.on('lobby', () => { renderDrawer(); refreshTop(); syncRemotes(); renderRoster(); if (state === 'parks') renderParkLabels(); });
party.on('joined', p => { feed(`${p.name} joined the party`, PARTY_COLORS[p.color % 10]); sound.blip(880, 0.1); });
party.on('left', (id, name) => { feed(`${name} left the party`); dropRemote(id); });
party.on('closed', why => { clearRemotes(); toast(why, 5000); renderDrawer(); refreshTop(); renderRoster(); });
party.on('ride', (parkId, mine) => {
  if (mine) return;
  const p = PARKS.find(x => x.id === parkId) || null;
  const host = party.players.find(x => x.host);
  toast(`${host ? host.name : 'The host'} picked ${p ? p.name : 'the summit'}`);
  closeModal(); closeDrawer();
  goRide(parkId);
});
party.on('state', (id, m) => {
  const r = remotes.get(id);
  if (!r || !Array.isArray(m.a)) return;
  r.samples.push({ t: performance.now(), a: m.a });
  r.place = +m.a[0] > 2500 ? 'bar' : 'out';
  if (r.samples.length > 12) r.samples.shift();
  r.score = +m.a[14] || 0;
});
party.on('event', (id, m) => {
  const p = party.player(id), e = m.e || {};
  if (!p) return;
  const col = PARTY_COLORS[p.color % 10];
  if (e.k === 'pool') { if (e.to === party.myId) onPoolMsg(id, e); return; }
  if (e.k === 'town') { feed(`${p.name} ${e.bar ? 'went into Kráin' : 'is walking around town'}`, col); return; }
  if (e.k === 'trick') feed(`${p.name}: ${String(e.name).slice(0, 40)} +${fmtInt(e.pts | 0)}`, col);
  else if (e.k === 'bail') feed(`${p.name} bailed`, col);
  else if (e.k === 'park') feed(`${p.name} dropped into ${String(e.name).slice(0, 20)}`, col);
});

function syncRemotes() {
  const ids = new Set(party.players.filter(p => p.id !== party.myId).map(p => p.id));
  for (const id of [...remotes.keys()]) if (!ids.has(id)) dropRemote(id);
  for (const p of party.players) {
    if (p.id === party.myId) continue;
    let r = remotes.get(p.id);
    const key = JSON.stringify(p.equip) + p.skin + (p.who | 0) + p.name + p.color;
    if (r && r.key === key) continue;
    if (!r) {
      const sk = new Skier(career.look(p.equip || {}, p.skin, p.who | 0));
      sk.setEnv(W.env);
      sk.root.visible = false;
      sk.root.userData.keep = true;
      W.scene.add(sk.root);
      r = { sk, samples: [], score: 0, key: '', tag: null };
      remotes.set(p.id, r);
    } else sk_setLook(r, p);
    r.key = key;
    r.name = p.name; r.color = PARTY_COLORS[p.color % 10];
    if (r.tag) { r.sk.root.remove(r.tag); r.tag.material.map.dispose(); }
    r.tag = nameTag(p.name, r.color);
    r.tag.position.set(0, 2.25, 0);
    r.sk.root.add(r.tag);
  }
}
function sk_setLook(r, p) { r.sk.setLook(career.look(p.equip || {}, p.skin, p.who | 0)); }
function dropRemote(id) { const r = remotes.get(id); if (!r) return; W.scene.remove(r.sk.root); remotes.delete(id); renderRoster(); }
function clearRemotes() { for (const id of [...remotes.keys()]) dropRemote(id); }

const MODES = ['ground', 'air', 'grind', 'lift', 'crash', 'walk', 'sit'];
const _qs = new THREE.Quaternion();
const GRAB_CODES = [null, 'mute', 'safety', 'japan', 'tail'];
let sendT = 0;
function sendState(dt) {
  if (!party.active || (state !== 'ride' && state !== 'town')) return;
  sendT -= dt;
  if (sendT > 0) return;
  sendT = 0.1;
  if (state === 'town') {
    const p = walker.pos, h = walker.heading, sp = walker.moved || 0;
    _qs.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, h);
    const r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000;
    party.sendState([r2(p.x), r2(p.y), r2(p.z), r3(_qs.x), r3(_qs.y), r3(_qs.z), r3(_qs.w), r2(Math.sin(h) * sp), 0, r2(Math.cos(h) * sp), MODES.indexOf(walker.sitting ? 'sit' : 'walk'), 0, 0, 0, session.score]);
    return;
  }
  party.sendState(rideState(session.score));
}
/** the rider right now, as other screens (and the ghost) need it to draw them */
function rideState(score) {
  const p = rider.pos, q = rider.q, v = rider.vel;
  const r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000;
  const pose = me.p;
  return [r2(p.x), r2(p.y), r2(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w), r2(v.x), r2(v.y), r2(v.z), MODES.indexOf(rider.state), Math.round(pose.crouch * 100), GRAB_CODES.indexOf(rider.air && rider.air.grab), Math.round(rider.edge * 100), score];
}
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
function updateRemotes(dt) {
  const now = performance.now(), t = now - 140;
  for (const r of remotes.values()) {
    const S2 = r.samples;
    const myPlace = state === 'town' && place === 'bar' ? 'bar' : 'out';
    if (!S2.length || now - S2[S2.length - 1].t > 6000 || (state !== 'ride' && state !== 'town') || (r.place || 'out') !== myPlace) { r.sk.root.visible = false; continue; }
    r.sk.root.visible = true;
    let a = S2[0], b = S2[0];
    for (let i = 0; i < S2.length - 1; i++) if (S2[i].t <= t && S2[i + 1].t >= t) { a = S2[i]; b = S2[i + 1]; break; }
    if (t > S2[S2.length - 1].t) { a = b = S2[S2.length - 1]; }
    const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    showState(r, a.a, b.a, k, dt, a === b ? Math.min(0.25, (t - a.t) / 1000) : 0); // a little extrapolation when late
  }
}
/** draw a rider somewhere between two states */
function showState(r, A, B, k, dt, ex = 0) {
  r.sk.root.position.set(lerp(A[0], B[0], k) + A[7] * ex, lerp(A[1], B[1], k) + A[8] * ex, lerp(A[2], B[2], k) + A[9] * ex);
  _qa.set(A[3], A[4], A[5], A[6]).normalize(); _qb.set(B[3], B[4], B[5], B[6]).normalize();
  r.sk.root.quaternion.slerpQuaternions(_qa, _qb, k);
  const mode = MODES[B[10]] || 'ground', grab = GRAB_CODES[B[12]] || null;
  if (mode === 'walk' || mode === 'sit') {
    // on foot in town: step in time with how fast they move
    const sp = Math.hypot(B[7], B[9]);
    r.gait = (r.gait || 0) + sp * dt / (0.75 + 0.12 * sp) * Math.PI;
    r.sk.pose(mode === 'sit' ? { mode: 'sit', stride: 0, armL: null, armR: null, legTuck: 0, flail: 0 } : { mode: 'walk', gait: r.gait, stride: Math.min(1.25, sp / 1.7), armL: null, armR: null, legTuck: 0, flail: 0, skiPitch: 0, skiYaw: 0, skiRoll: 0, lean: 0, side: 0, twist: 0, head: 0 });
    r.sk.update(dt);
    return;
  }
  if (mode === 'crash') r.sk.root.position.sub(_cv2.set(0, 0.85, 0).applyQuaternion(r.sk.root.quaternion));
  const P = { mode: mode === 'lift' ? 'lift' : 'ski', crouch: (B[11] || 30) / 100, side: (B[13] || 0) / 100 * 0.45, twist: -(B[13] || 0) / 100 * 0.3, legTuck: mode === 'air' ? (grab ? 1 : 0.35) : 0, flail: mode === 'crash' ? (Math.hypot(B[7], B[8], B[9]) < 2.5 ? 0.12 : 1) : mode === 'grind' ? 0.32 : 0, armL: null, armR: null, skiPitch: 0, skiYaw: 0 };
  if (grab) { const g = { mute: { armR: [0.12, 0.54, 0.34] }, safety: { armR: [-0.21, 0.55, 0.04] }, japan: { armR: [0.13, 0.6, 0.22], skiPitch: 0.55 }, tail: { armL: [0.17, 0.74, -0.38], skiPitch: -0.5 } }[grab]; if (g.armR) P.armR = new THREE.Vector3(...g.armR); if (g.armL) P.armL = new THREE.Vector3(...g.armL); P.skiPitch = g.skiPitch || 0; }
  r.sk.pose(P);
  r.sk.update(dt);
}

// ---------------- the ghost: your best run on this slope, beside you
let ghost = null, ghostSaid = null;
function startGhost(p) {
  run.rec = new Recorder(); run.s0 = rider.pos.z;
  if (S.ghost === false) return;
  if (!ghost) { ghost = new Ghost(new Skier(career.look(), { shadows: false })); W.scene.add(ghost.sk.root); }
  ghost.start(p.id);
  const look = career.look(), key = JSON.stringify(look); // same skis and build as you
  if (ghost.run && key !== ghost.key) { ghost.sk.setLook(look); ghost.key = key; }
}
function updateGhost(dt) {
  const rec = state === 'ride' && run && run.rec;
  if (rec) rec.tick(run.t, rider.speed > 2.5 || rider.pos.z - run.s0 > 2, () => rideState(run.score));
  const at = rec && ghost && ghost.run && ghost.at(rec.go < 0 ? 0 : run.t - rec.go); // it waits at the top until you set off
  if (ghost) ghost.sk.root.visible = !!at;
  if (at) {
    showState(ghost, at.a, at.b, at.k, dt);
    const g = ghost.sk.root.position;
    ghost.dress(Math.min(g.distanceTo(rider.pos), g.distanceTo(W.camera.position) / 2));
  }
  let say = '';
  if (rec && ghost && ghost.run) {
    const d = run.score - ghost.scoreAt(rider.pos.z);
    say = d > 0 ? `You lead by ${fmtInt(d)}` : d < 0 ? `Ghost leads by ${fmtInt(-d)}` : 'Level with your ghost';
  }
  if (say === ghostSaid) return;
  ghostSaid = say;
  $('ghost').hidden = !say; $('ghost').textContent = say;
}
function renderRoster() {
  const el = $('roster');
  if (!party.active) { el.innerHTML = ''; return; }
  const rows = party.players.map(p => ({ name: p.name, color: PARTY_COLORS[p.color % 10], score: p.id === party.myId ? session.score : (remotes.get(p.id)?.score || 0), me: p.id === party.myId }));
  rows.sort((a, b) => b.score - a.score);
  el.innerHTML = rows.map(r => `<div style="${r.me ? 'outline:1px solid rgba(255,255,255,.4)' : ''}"><i style="background:${r.color}"></i>${esc(r.name)}<b>${fmtInt(r.score)}</b></div>`).join('');
}
function feed(text, color = '#ff5a36') {
  const d = document.createElement('div');
  d.textContent = text;
  d.style.borderLeftColor = color;
  $('feed').prepend(d);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 6000);
}

// ------------------------------------------------------------------ park map
let selPark = null;
const SUMMIT_PARK = { id: 'summit', name: 'Toppurinn', sub: 'Summit free ride', level: 'Free ride', color: '#ffffff', blurb: 'The very top of Fannfell. Ski anywhere you like: trees, gullies, the open bowl, then drop into any park on the way down.' };
function leaveMap() { renderer.toneMappingExposure = 0.9; if (mapRuns) mapRuns.visible = false; }
function showParks() {
  leaveTownMode(); townReturn = null; endFinish();
  state = 'parks';
  input.enabled = false;
  closeModal();
  $('menu').hidden = true; $('hud').hidden = true; $('parks').hidden = false; $('pause').hidden = true;
  document.body.classList.remove('riding');
  sound.music(true);
  W.scene.fog.density = 0.00006;
  renderer.toneMappingExposure = 0.78;
  if (mapRuns) mapRuns.visible = true;
  me.root.visible = false;
  selPark = selPark || PARKS[2];
  renderParkLabels();
  renderPinfo();
  aerialT = 0;
}
$('parksBack').onclick = () => { sound.click(); W.scene.fog.density = 0.0003; me.root.visible = true; showMenu('home'); };
function parkAnchor(p) {
  if (p.id === 'summit') return new THREE.Vector3(SUMMIT.x, natural(SUMMIT.x, SUMMIT.z) + 30, SUMMIT.z);
  const s = p.L * ({ plumb: 0.5, bigair: 0.25, pipe: 0.4, slope: 0.3, jib: 0.4, yard: 0.4 }[p.id] || 0.35);
  return new THREE.Vector3(centerX(p, p.z0 + s), profile(p, s) + 22, p.z0 + s);
}
let labelHTML = [];
function renderParkLabels() {
  const all = [...PARKS, SUMMIT_PARK];
  const html = all.map(p => {
    const here = [...remotes.entries()].filter(([, r]) => r.park === p.id).map(([, r]) => r.color);
    if (party.active && rider && rideParkId === p.id) here.unshift(PARTY_COLORS[(party.me?.color || 0) % 10]);
    const sub = here.length ? `${here.length} riding here` : (p.id === 'summit' ? 'Free ride' : p.pipe ? `${p.level} · Superpipe` : `${p.level} · ${p.jumps} jump${p.jumps === 1 ? "" : "s"} · ${p.rails} rail${p.rails === 1 ? "" : "s"}`);
    return `<button class="plabel ${selPark && selPark.id === p.id ? 'on' : ''}" data-id="${p.id}"><div class="mk">${esc(p.name)}</div><div class="s">${esc(sub)}</div>${here.length ? `<div class="who">${here.map(c => `<i style="background:${c}"></i>`).join('')}</div>` : ''}</button>`;
  });
  // patch labels in place: party updates arrive often and a rebuilt button can swallow a click
  const box = $('plabels');
  if (box.children.length !== html.length) { box.innerHTML = html.join(''); labelHTML = html; }
  else html.forEach((h, i) => {
    if (labelHTML[i] === h) return;
    const old = box.children[i], st = old.getAttribute('style');
    old.outerHTML = h;
    if (st) box.children[i].setAttribute('style', st);
    labelHTML[i] = h;
  });
  if (mapRuns) for (const m of mapRuns.children) m.material.opacity = selPark && selPark.id === m.userData.id ? 0.75 : 0.35;
  for (const b of box.children) b.onclick = () => { sound.click(); selPark = all.find(p => p.id === b.dataset.id); renderParkLabels(); renderPinfo(); };
}
function renderPinfo() {
  const p = selPark;
  if (!p) { $('pinfo').hidden = true; return; }
  const meta = p.id === 'summit' ? 'The whole mountain · 6 parks below' : `${p.jumps} jump${p.jumps === 1 ? "" : "s"} · ${p.rails} rail${p.rails === 1 ? "" : "s"}${p.pipe ? ' · 6.7 m pipe' : ''} · ${p.L} m · ${Math.round(p.grade)}°`;
  const best = career.data.best[p.id];
  let buttons;
  if (party.active && party.isHost) buttons = `<button class="cta sm" id="piGo"><span>Ride with party (${party.players.length})</span><span class="arr">↗</span></button>`;
  else if (party.active) buttons = `<button class="cta sm" id="piGo"><span>Ride here</span><span class="arr">↗</span></button><div style="color:var(--dim);font-size:13px">Your party sees you wherever you ride on the mountain.</div>`;
  else buttons = `<button class="cta sm" id="piGo"><span>Ride solo</span><span class="arr">↗</span></button>`;
  $('pinfo').hidden = false;
  $('pinfo').innerHTML = `<span class="lvl" style="background:${p.color}">${esc(p.level)}</span><div class="mk" style="margin-top:8px">${esc(p.name)}</div><div class="caps" style="margin-top:2px">${esc(p.sub)}</div>
    <div class="meta">${meta}</div><p>${esc(p.blurb)}</p>${best ? `<p style="color:var(--gold)">Your best run: ${fmtInt(best)}</p>` : ''}<div class="row2">${buttons}</div>`;
  $('piGo').onclick = () => {
    sound.click();
    if (party.active && party.isHost) party.ride(p.id);
    goRide(p.id);
  };
}
let aerialT = 0;
const MAPCAM = { p: [200, 420, 3500], t: [180, 420, 900], fov: 40, sw: 70 };
function aerialCamera(dt) {
  aerialT += dt;
  const c = W.camera;
  const M = window.__mapCam || MAPCAM;
  const sw = Math.sin(aerialT * 0.05) * M.sw;
  c.position.set(M.p[0] + sw, M.p[1], M.p[2]);
  c.fov = M.fov; c.updateProjectionMatrix();
  c.lookAt(M.t[0] + sw * 0.3, M.t[1], M.t[2]);
  // labels follow their parks on screen
  const all = [...PARKS, SUMMIT_PARK];
  const v = new THREE.Vector3();
  const els = $('plabels').children;
  // place each label above its park, then nudge overlapping labels apart and stretch their pins
  const L = [];
  for (let i = 0; i < all.length && i < els.length; i++) {
    v.copy(parkAnchor(all[i])).project(c);
    const ax = (v.x + 1) / 2 * innerWidth, ay = (1 - v.y) / 2 * innerHeight;
    L.push({ el: els[i], ax, ay, x: ax, y: ay - 10, w: els[i].offsetWidth, h: els[i].offsetHeight, vis: v.z < 1 });
  }
  const top = Math.min(innerHeight * 0.16, 110);
  for (let it = 0; it < 4; it++) {
    L.sort((a, b) => a.y - b.y);
    for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) {
      const a = L[j], b = L[i];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 6 && b.y - a.y < b.h + 6) {
        // push the upper one up if there is room, otherwise the lower one down
        if (a.y - b.h - 6 > top + a.h) a.y = b.y - b.h - 6; else b.y = a.y + b.h + 6;
      }
    }
  }
  // no room above or below: stand them side by side
  for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) {
    const a = L[i].x < L[j].x ? L[i] : L[j], b = a === L[i] ? L[j] : L[i], gap = (a.w + b.w) / 2 + 6 - (b.x - a.x);
    if (gap > 0 && Math.abs(a.y - b.y) < a.h + 4) { a.x -= gap / 2; b.x += gap / 2; }
  }
  for (const l of L) {
    l.el.style.left = l.x + 'px';
    l.el.style.top = l.y + 'px';
    l.el.style.setProperty('--pin', Math.max(8, l.ay - l.y) + 'px');
    l.el.style.display = l.vis ? '' : 'none';
  }
  lights.follow(new THREE.Vector3(0, 300, 900));
}

// ------------------------------------------------------------------ riding
let rideParkId = null;
const session = { score: 0, coins: 0 };
let combo = null;
let run = null;
let runAway = 0;
let trickT = 0;
let liftBar = null;
let chaseYaw = 0, camRoll = 0;
let lastSpeedEvent = 0;

// friends in a party start side by side at the gate instead of inside each other
function spawnAt(p) {
  const c = party.active && party.me ? party.me.color % 10 : 2;
  const dx = ((c % 5) - 2) * 3.2, dz = -Math.floor(c / 5) * 3.5;
  if (p) rider.spawn(centerX(p, p.z0 + 10) + dx, p.z0 + 10 + dz, 0); else rider.spawn(SUMMIT.x + dx, SUMMIT.z + dz, 0);
}
function parkById(id) { return PARKS.find(p => p.id === id) || null; }
function goRide(parkId) {
  rideParkId = parkId;
  const p = parkById(parkId);
  townReturn = null;
  fadeThen(() => {
    leaveTownMode(); endFinish();
    W.scene.fog.density = 0.0003;
    me.root.visible = true;
    me.setLook(career.look());
    (rider.stats = career.skiStats(), rider.board = career.look().skis.kind === 'board');
    spawnAt(p);
    placeChase(true);
    combo = null; run = null; gateRow = 0; cullT = 0;
    state = 'ride'; leaveMap();
    paused = false; rider.frozen = false; // a party host can pick a park while you are paused
    input.enabled = true;
    input.clearHits();
    $('menu').hidden = true; $('parks').hidden = true; $('hud').hidden = false; $('summary').hidden = true; $('liftui').hidden = true; $('pause').hidden = true;
    document.body.classList.add('riding');
    $('hudPark').textContent = p ? p.name : SUMMIT_PARK.name;
    sound.music(false);
    party.sendEvent({ k: 'park', name: p ? p.name : SUMMIT_PARK.name });
    renderRoster();
    updateScore();
  });
}
function fadeThen(fn) {
  $('fade').classList.add('on');
  setTimeout(() => { fn(); setTimeout(() => $('fade').classList.remove('on'), 60); }, 360);
}
function respawn() {
  const p = parkById(rideParkId);
  bankCombo();
  run = null; gateRow = 0;
  fadeThen(() => { endFinish(); spawnAt(p); placeChase(true); $('liftui').hidden = true; });
}

function onLand(e) {
  const st = career.data.stats;
  st.airTime += e.air;
  if (run && e.air > 0.45) { run.air += e.air; run.jumps++; }
  if (e.trick) {
    addTrick(e.trick.name, e.trick.pts, e.trick.big, { grab: e.trick.grab, air: e.trick.pts - e.trick.grab });
    const deg = (e.trick.name.match(/(\d{3,4})/) || [0, 0])[1] | 0;
    const flips = /Double|Triple/.test(e.trick.name) ? 2 : /flip|Cork|Rodeo|Misty/.test(e.trick.name) ? 1 : 0;
    challengeEvent({ type: 'air', name: e.trick.name, deg, flips, front: /Front|Misty/.test(e.trick.name), grab: /Mute|Safety|Japan|Tail/.test(e.trick.name), park: currentParkId(), pts: e.trick.pts });
  }
}
function onGrind(res) {
  career.data.stats.railDist += res.dist;
  addTrick(res.name, res.pts, false, { rail: res.pts });
  challengeEvent({ type: 'grind', dist: res.dist });
}
// ---------------- yard sale: on a hard fall the skis come off and tumble down the hill on their own
const yard = [];
const _cv2 = new THREE.Vector3();
function yardSale() {
  clearYard();
  me.root.updateMatrixWorld(true);
  for (const s of ['L', 'R']) {
    const src = me.parts['ski' + s];
    const m = new THREE.Mesh(src.geometry, src.material);
    m.castShadow = true;
    src.getWorldPosition(m.position); src.getWorldQuaternion(m.quaternion);
    const r = () => Math.random() - 0.5;
    const vel = rider.vel.clone().multiplyScalar(0.55 + Math.random() * 0.3).add(new THREE.Vector3(r() * 4, 2.5 + Math.random() * 3, r() * 4));
    const w = new THREE.Vector3(r() * 14, r() * 10, r() * 14);
    W.scene.add(m);
    yard.push({ m, vel, w, rest: false });
    src.visible = false;
  }
}
function clearYard() {
  for (const y of yard) W.scene.remove(y.m);
  yard.length = 0;
  if (me) { me.parts.skiL.visible = me.parts.skiR.visible = !me.isBoard; }
}
const _yq = new THREE.Quaternion(), _yn = new THREE.Vector3(), _ym = new THREE.Matrix4(), _yf = new THREE.Vector3(), _yl = new THREE.Vector3();
function updateYardSale(dt) {
  if (!yard.length) return;
  if (rider.state !== 'crash') { clearYard(); return; }
  for (const y of yard) {
    if (y.rest) continue;
    const p = y.m.position, v = y.vel;
    v.y -= 9.81 * dt;
    p.addScaledVector(v, dt);
    const h = height(p.x, p.z);
    if (p.y < h + 0.03) {
      p.y = h + 0.03;
      const n = normalAt(p.x, p.z, _yn);
      const vn = v.dot(n);
      if (vn < 0) v.addScaledVector(n, -vn * (vn < -3 ? 1.3 : 1));
      if (vn < -3 && spray) spray.emit(p, v.clone().multiplyScalar(0.2), 8, 1.5, 1.5, 0.22);
      const sp = v.length();
      v.multiplyScalar(Math.max(0, 1 - (sp > 0 ? (0.5 * 9.81 * dt) / sp : 1)));
      y.w.multiplyScalar(Math.exp(-5 * dt));
      // lie flat on the snow
      _yf.set(0, 0, 1).applyQuaternion(y.m.quaternion); _yf.addScaledVector(n, -_yf.dot(n)).normalize();
      _yl.crossVectors(n, _yf).normalize();
      _ym.makeBasis(_yl, n, _yf); _yq.setFromRotationMatrix(_ym);
      y.m.quaternion.slerp(_yq, 1 - Math.exp(-8 * dt));
      if (sp < 0.2 && y.w.length() < 0.3) y.rest = true;
    }
    const wl = y.w.length();
    if (wl > 1e-3) { _yq.setFromAxisAngle(_yn.copy(y.w).divideScalar(wl), wl * dt); y.m.quaternion.premultiply(_yq); }
  }
}

function onBail(why, info = {}) {
  if (info.ejected) yardSale();
  career.data.stats.bails++;
  if (combo) showTrick({ n: 'Bail!', p: why ? why : 'Combo lost', c: combo ? `${fmtInt(combo.pts)} lost` : '' }, true);
  else showTrick({ n: 'Bail!', p: why || '', c: '' }, true);
  combo = null; gateRow = 0;
  party.sendEvent({ k: 'bail' });
}
function onLiftEnd(L) {
  $('liftui').hidden = true;
  liftBar.visible = false;
  challengeEvent({ type: 'lift' });
}
function currentParkId() { const pa = parkAt(rider.pos.x, rider.pos.z); return pa && pa.w > 0.5 ? pa.p.id : null; }

/** what a combo's points came from, for the run summary */
function share(parts) { const s = combo.parts || (combo.parts = {}); for (const k in parts) s[k] = (s[k] || 0) + parts[k]; }
function addTrick(name, pts, big, parts) {
  if (!combo) combo = { names: [], pts: 0, n: 0, t: 0 };
  share(parts);
  combo.names.push(name);
  combo.pts += pts;
  combo.n++;
  combo.t = 3.2;
  const st = career.data.stats;
  st.tricks++;
  if (pts > st.bestTrickPts) { st.bestTrickPts = pts; st.bestTrick = name; }
  if (run) run.tricks.push({ name, pts });
  showTrick({ n: name, p: '+' + fmtInt(pts), c: combo.n > 1 ? `Combo x${Math.min(8, combo.n)} · ${fmtInt(combo.pts)}` : '' });
  sound.trick(big);
  party.sendEvent({ k: 'trick', name, pts });
}
/** slalom gates: each one made keeps the combo alive and adds a few points, more for every gate in a row */
let gateRow = 0;
function passGates(x0, z0) {
  if (rider.pos.z - z0 > 5 || rider.pos.z <= z0) return; // teleports and going uphill don't count
  const c = Gates.crossed(x0, z0, rider.pos.x, rider.pos.z);
  if (!c) return;
  if (!c.hit) { gateRow = 0; return; }
  gateRow++;
  const pts = 20 + 5 * Math.min(8, gateRow - 1);
  if (!combo) combo = { names: [], pts: 0, n: 0, t: 0, gates: 0 };
  // gates count toward the multiplier one step for every three, so tricks still pay best
  combo.gates = (combo.gates || 0) + 1;
  combo.pts += pts;
  share({ gate: pts });
  if (run) run.gates++;
  if (combo.n === 0 || combo.gates % 3 === 0) combo.n++;
  combo.t = Math.max(combo.t, 3.2);
  showTrick({ n: gateRow > 1 ? `Gate x${gateRow}` : 'Gate', p: '+' + fmtInt(pts), c: combo.n > 1 ? `Combo x${Math.min(8, combo.n)} · ${fmtInt(combo.pts)}` : '' });
  sound.gate(gateRow);
}
function bankCombo() {
  if (!combo) return;
  const total = combo.pts * Math.min(8, combo.n);
  session.score += total;
  if (run) {
    run.score += total;
    for (const k in combo.parts) run.parts[k] += combo.parts[k] * Math.min(8, combo.n);
    run.bestCombo = Math.max(run.bestCombo, Math.min(8, combo.n));
  }
  career.data.stats.points += total;
  const coins = total / 20;
  session.coins += coins;
  career.addCoins(coins);
  if (combo.n > 1) showTrick({ n: `Combo x${Math.min(8, combo.n)}`, p: '+' + fmtInt(total), c: `+${fmtInt(coins)} flakes` });
  else $('hudCoins').textContent = `+${fmtInt(coins)} flakes`;
  combo = null;
  sound.coins();
  updateScore();
}
function updateScore() {
  $('hudScore').textContent = fmtInt(session.score);
  party.updateMe && party.active && Math.random() < 0.05 && party.updateMe(meInfo());
  renderRoster();
}
function showTrick(t, bail = false) {
  const el = $('trick');
  el.className = 'trick' + (bail ? ' bail' : '');
  el.innerHTML = `<div class="n">${esc(t.n)}</div>${t.p ? `<div class="p">${esc(t.p)}</div>` : ''}${t.c ? `<div class="c">${esc(t.c)}</div>` : ''}`;
  void el.offsetWidth;
  el.classList.add('pop');
  trickT = 2.6;
}
function challengeEvent(e) {
  const done = career.event(e);
  for (const c of done) { toast(`Challenge done: ${c.text} · +${c.reward} flakes`, 4000); sound.coins(); }
}

function trackRun(dt) {
  const pa = parkAt(rider.pos.x, rider.pos.z);
  const inCore = pa && Math.abs(pa.d) < pa.p.hw + 6 && pa.w > 0.3;
  if (!run && inCore && pa.s > 4 && pa.s < 60 && (rider.state === 'ground' || rider.state === 'air')) {
    run = { park: pa.p, score: 0, tricks: [], t: 0, top: 0, air: 0, jumps: 0, gates: 0, bestCombo: 1, parts: { air: 0, grab: 0, rail: 0, gate: 0 } };
    endFinish();
    startGhost(pa.p);
  }
  if (!run) return;
  run.t += dt; run.top = Math.max(run.top, rider.speed);
  if (inCore && pa.p === run.park) {
    runAway = 0;
    if (pa.s > run.park.L - 20) finishRun();
  } else if ((runAway += dt) > 4) run = null;
}
function finishRun() {
  bankCombo();
  rider.autoStop = true; // hockey stop and stand at the bottom
  const r = run; run = null;
  const p = r.park;
  if (r.rec.go >= 0) { r.rec.add(r.t, rideState(r.score)); ghosts.offer(p.id, r.score, r.rec, r.t); }
  career.data.stats.runs++;
  const prevBest = career.data.best[p.id] || 0;
  const best = r.tricks.slice().sort((a, b) => b.pts - a.pts)[0];
  career.best(p.id, r.score, best && best.name);
  career.data.lastPark = p.id;
  career.save();
  challengeEvent({ type: 'run', score: r.score, park: p.id });
  r.posted = r.score > prevBest ? board.submit(p.id, r.score, best && best.name) : Promise.resolve(false);
  r.posted.catch(e => console.warn('leaderboard', e));
  summaryPark = p;
  // let the hockey stop play out, then cut to the finish screen
  clearTimeout(finishT);
  finishT = setTimeout(() => { if (summaryPark === p && state === 'ride') fadeThen(() => { if (summaryPark === p && state === 'ride') showFinish(r, best, prevBest); }); }, 1500);
}

// ---------------- the finish screen: the rider among the trees, skis in hand, and the run in numbers
let finishT = 0, finish = false;
const mmss = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function showFinish(r, best, prevBest) {
  const p = r.park, s = r.parts, pb = r.score > prevBest && r.score > 0;
  finish = true; rider.frozen = true;
  document.body.classList.add('finish');
  L.sk.setLook(career.look());
  L.sk.pose({ mode: 'lobby', crouch: 0.04 }); L.sk.update(1, true);
  sound.quiet(); sound.music(true);
  toggleBigMap(false); input.release();
  const row = (n, v, sub) => `<div class="r"><span>${n}${sub ? `<small>${sub}</small>` : ''}</span><b class="mk">+${fmtInt(v)}</b></div>`;
  const stat = (n, v, u) => `<div><div class="caps">${n}</div><b class="mk">${v}</b>${u ? `<i>${u}</i>` : ''}</div>`;
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const el = $('summary');
  el.innerHTML = `<div class="fin">
    <div class="caps">${esc(p.name)} · ${esc(p.sub)}</div>
    <h2 class="mk">Run complete</h2>
    <div class="top">
      <div class="tot"><div class="caps">Total score</div><div class="mk big ${r.score > 99999 ? 'long' : ''}" id="finTotal">0</div>
        <div class="pb caps ${pb ? 'new' : ''}">${pb ? '<svg viewBox="0 0 24 24"><path d="M6 18 L18 6 M8 6 H18 V16"/></svg>New personal best' : `Personal best ${fmtInt(Math.max(prevBest, r.score))}`}</div></div>
      <div class="rows">
        ${row('Tricks &amp; airtime', s.air, r.bestCombo > 1 ? `best combo x${r.bestCombo}` : '')}${row('Grabs', s.grab)}${row('Rails &amp; slides', s.rail)}${row('Gates', s.gate, r.gates ? n(r.gates, 'gate') + ' made' : '')}
      </div>
    </div>
    <div class="nums">${stat('Run time', mmss(r.t))}${stat('Top speed', Math.round(r.top * 3.6), 'km/h')}${stat('Airtime', r.air.toFixed(1), 's')}${stat('Landed', r.jumps, r.jumps === 1 ? 'jump' : 'jumps')}</div>
    <div class="bt"><span class="caps">Best trick</span><span class="nm">${best ? esc(best.name) : 'No tricks this run'}</span>${best ? `<b class="mk">+${fmtInt(best.pts)}</b>` : ''}</div>
    <button class="again" id="smSkip"><svg viewBox="0 0 24 24"><path d="M3 7 L21 3 M12 5 V9 M6 9 H18 A2 2 0 0 1 20 11 V18 A2 2 0 0 1 18 20 H6 A2 2 0 0 1 4 18 V11 A2 2 0 0 1 6 9 Z M4 14 H20 M12 9 V14"/></svg><span class="mk">Ride again</span><span class="k">F</span><svg viewBox="0 0 24 24"><path d="M6 18 L18 6 M8 6 H18 V16"/></svg></button>
    <div class="btns">
      <button id="smLift"><svg viewBox="0 0 24 24"><path d="M4 20 L20 4 M12 12 V18 M8 18 H16"/></svg>Ride the lift <span class="k">E</span></button>
      ${account.signedIn ? '' : '<button id="smSign"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21 C5 15 19 15 20 21"/></svg>Sign in to save</button>'}
      <button id="smBoard"><svg viewBox="0 0 24 24"><path d="M7 4 H17 V10 A5 5 0 0 1 7 10 Z M7 6 H3 C3 10 5 11 7 11 M17 6 H21 C21 10 19 11 17 11 M12 15 V19 M8 20 H16"/></svg>Leaderboard</button>
      <button id="smParks"><svg viewBox="0 0 24 24"><path d="M3 6 L9 4 L15 6 L21 4 V18 L15 20 L9 18 L3 20 Z M9 4 V18 M15 6 V20"/></svg>Change park</button>
      <button id="smLobby"><svg viewBox="0 0 24 24"><path d="M2 20 L9 7 L13 13 L15.5 10 L22 20 Z"/></svg>Lobby</button>
    </div>
  </div>`;
  el.hidden = false; el.scrollTop = 0;
  $('smLift').onclick = () => { sound.click(); rideLiftFromEnd(p, false); };
  $('smSkip').onclick = () => { sound.click(); rideLiftFromEnd(p, true); };
  $('smParks').onclick = () => { sound.click(); showParks(); };
  $('smBoard').onclick = () => { sound.click(); openBoard(p); };
  // a run that made it onto the board says where
  r.posted.then(async ok => { if (!ok) return; const k = await board.rank(p.id, r.score), pb = el.querySelector('.pb'); if (finish && pb && k <= 10) pb.lastChild.textContent = `New personal best · number ${k} on the leaderboard`; }).catch(() => {});
  $('smLobby').onclick = () => { sound.click(); showMenu('home'); };
  if ($('smSign')) $('smSign').onclick = () => { sound.click(); openSignIn(() => { if ($('smSign')) $('smSign').remove(); }); };
  // the total counts up
  const t0 = performance.now(), tick = () => {
    const f = $('finTotal'); if (!f || !finish) return;
    const k = Math.min(1, (performance.now() - t0) / 900);
    f.textContent = fmtInt(r.score * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(tick);
  };
  tick();
}
/** back to the mountain, from wherever the finish screen was left */
function endFinish() {
  clearTimeout(finishT);
  summaryPark = null;
  $('summary').hidden = true;
  if (!finish) return;
  finish = false; rider.frozen = paused;
  document.body.classList.remove('finish');
  if (state === 'ride') sound.music(false);
}
/** the rider in the lodge. side = in the left half, beside a page of numbers or a form; home = beside the lobby menu */
function drawLodge(dt, view) {
  L.t += dt;
  lightSky(L.sun, LODGE_LIGHT); // the mountain shares this sky and sets it again when you go out
  renderer.toneMappingExposure = 0.9;
  const locker = view === 'locker', cam = L.camera, aspect = innerWidth / innerHeight, wide = innerWidth > 820 && aspect > 1;
  L.sk.pose({ mode: 'lobby', crouch: 0.04 + Math.sin(L.t * 1.3) * 0.015, head: Math.sin(L.t * 0.3) * (locker ? 0.25 : 0.2) });
  L.sk.update(dt);
  L.sk.root.rotation.y = locker ? Math.sin(L.t * 0.2) * 0.08 : 0.12 + Math.sin(L.t * 0.2) * 0.05;
  if (!L.lockCam) {
    const sway = Math.sin(L.t * 0.07);
    let shift = 0;
    if (locker) { cam.position.set(sway * 0.25, 1.0, 6.6); cam.lookAt(0, 1.12, 0); }
    else if (view === 'home') {
      cam.position.set(sway * 0.12, 1.2, wide ? 4.05 : 6.6); cam.lookAt(0, wide ? 1.03 : 0.75, 0);
      // on a narrower screen the menu needs more of the width, so the rider moves over to the right
      if (wide) shift = -clamp((1.78 - aspect) * 0.2, 0, 0.07);
    } else {
      cam.position.set(sway * 0.12, 1.25, wide ? 3.6 : 5.2); cam.lookAt(0, wide ? 1.12 : 0.7, 0);
      if (wide) shift = 0.25;
    }
    if (shift) cam.setViewOffset(innerWidth, innerHeight, innerWidth * shift, 0, innerWidth, innerHeight); else if (cam.view && cam.view.enabled) cam.clearViewOffset();
  }
  L.snow.update(dt, cam.position);
  renderer.render(L.scene, cam);
}
let summaryPark = null;
function liftOf(p) { return lifts.find(l => l.park === p); }
function rideLiftFromEnd(p, skip) {
  if (!p || summaryPark !== p) return; // pressed twice
  summaryPark = null;
  const L2 = liftOf(p);
  fadeThen(() => {
    endFinish();
    if (skip) { spawnAt(p); challengeEvent({ type: 'lift' }); }
    else { rider.pos.set(L2.trackX, height(L2.trackX, L2.zBottom), L2.zBottom); startLift(L2); }
    placeChase(true);
  });
}
function startLift(L2) {
  bankCombo();
  clearTimeout(finishT); summaryPark = null; // took the lift before the finish screen came up
  rider.startLift(L2);
  $('liftui').hidden = false;
  $('liftui').querySelector('.mk').textContent = `${L2.park.name} drag lift`;
  liftBar.visible = true;
}
function skipLift() {
  if (rider.state !== 'lift') return;
  fadeThen(() => { rider.endLift(); placeChase(true); });
}
$('skipLift').onclick = skipLift;

function makeLiftBar() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.5 });
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6), mat);
  rod.geometry.translate(0, -0.5, 0);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.8, 8), mat);
  bar.rotation.z = Math.PI / 2;
  g.add(rod, bar);
  g.userData = { rod, bar };
  g.visible = false;
  return g;
}
function updateLiftBar() {
  if (rider.state !== 'lift') { liftBar.visible = false; return; }
  const L2 = rider.lift.L;
  const top = new THREE.Vector3(L2.trackX, L2.cableY(rider.pos.z), rider.pos.z);
  const bot = rider.pos.clone().add(new THREE.Vector3(0, 0.72, 0.28));
  const { rod, bar } = liftBar.userData;
  rod.position.copy(top);
  const d = bot.clone().sub(top);
  rod.scale.y = d.length();
  rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize());
  bar.position.copy(bot);
}

function nearLift() { return lifts.find(l => l.nearBottom(rider.pos)); }

const _cv = new THREE.Vector3(), _ct = new THREE.Vector3();
const _lastP = new THREE.Vector3(1e9, 0, 0);
let parkNameT = 0;
function placeChase(snap = false, dt = 0.016) {
  // a teleport (respawn, test hook) snaps the camera instead of flying it across the map
  if (_lastP.distanceToSquared(rider.pos) > 900) snap = true;
  _lastP.copy(rider.pos);
  const v = rider.vel;
  const sp = Math.hypot(v.x, v.z);
  let yaw = sp > 2.5 ? Math.atan2(v.x, v.z) : (rider.switch ? rider.heading + Math.PI : rider.heading);
  if (rider.state === 'crash') yaw = chaseYaw;
  if (snap) chaseYaw = yaw;
  else chaseYaw += wrapPi(yaw - chaseYaw) * (1 - Math.exp(-(rider.state === 'air' ? 2.2 : 4) * dt));
  // close behind the rider so they fill a good part of the screen (Settings > Camera scales it)
  const dist = 3.5 * S.cam + Math.min(1.4, sp * 0.035), hgt = 1.95 * S.cam + Math.min(0.6, sp * 0.015);
  _cv.set(rider.pos.x - Math.sin(chaseYaw) * dist, rider.pos.y + hgt, rider.pos.z - Math.cos(chaseYaw) * dist);
  // on the lift, sit off to the park side so the towers don't sweep through the view
  if (rider.state === 'lift' && rider.lift) { _cv.x -= rider.lift.L.side * 3.2; _cv.y += 0.8; }
  const g = height(_cv.x, _cv.z) + 1.1;
  if (_cv.y < g) _cv.y = g;
  if (snap) W.camera.position.copy(_cv); else W.camera.position.lerp(_cv, 1 - Math.exp(-7 * dt));
  const cg = height(W.camera.position.x, W.camera.position.z) + 0.8;
  if (W.camera.position.y < cg) W.camera.position.y = cg;
  _ct.set(rider.pos.x + Math.sin(chaseYaw) * 1.7, rider.pos.y + 1.25, rider.pos.z + Math.cos(chaseYaw) * 1.7);
  W.camera.lookAt(_ct);
  // lean a little with the rider in a carved turn
  camRoll = damp(camRoll, rider.state === 'ground' ? rider.edge * Math.min(1, sp / 12) * 0.07 : 0, 5, dt || 0.016);
  W.camera.rotateZ(-camRoll);
  const fov = 56 + Math.min(10, sp * 0.35);
  W.camera.fov = damp(W.camera.fov, fov, 3, dt || 0.016);
  W.camera.updateProjectionMatrix();
}

function ride(dt) {
  const inp = input.read();
  // keys
  if (signing) input.clearHits(); // the form over the finish screen has the keyboard
  if (input.hit('Escape') || input.hit('KeyP')) { togglePause(); return; }
  if (input.hit('KeyR')) respawn();
  if (input.hit('KeyM') && !finish) toggleBigMap();
  if (input.hit('KeyF')) { if (rider.state === 'lift') skipLift(); else if (summaryPark) rideLiftFromEnd(summaryPark, true); }
  const near = rider.state === 'ground' && rider.speed < 6 ? nearLift() : null;
  let use = input.hit('KeyE');
  if (use && finish) { rideLiftFromEnd(summaryPark, false); use = false; }
  else if (use && near) { startLift(near); use = false; }
  else if (use && summaryPark) { rideLiftFromEnd(summaryPark, false); use = false; }
  input.hit('Space');
  input.hit('KeyK');
  const gx = rider.pos.x, gz = rider.pos.z;
  rider.update(dt, inp);
  if (rider.state === 'ground' || rider.state === 'air') passGates(gx, gz);
  // pose and place the model
  const P = rider.poseFor(inp);
  me.pose(P);
  me.update(dt);
  me.root.position.copy(rider.pos);
  me.root.quaternion.copy(rider.q);
  // in a crash the physics follows the body's centre, not the feet
  if (rider.state === 'crash') me.root.position.sub(_cv2.set(0, 0.85, 0).applyQuaternion(rider.q));
  updateYardSale(dt);
  // a hockey stop swings the skis across the hill
  if (rider.state === 'ground' && rider.skid > 0.3 && (inp.y < -0.3 || rider.autoStop)) {
    _qa.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rider.skid * 0.9 * (rider.edge >= 0 ? 1 : -1));
    me.root.quaternion.premultiply(_qa);
  }
  if (combo && rider.state === 'ground') { combo.t -= dt; if (combo.t <= 0) bankCombo(); }
  if (rider.state === 'lift' && combo) bankCombo();
  trackRun(dt);
  // HUD
  const sp = rider.speed;
  const kmh = sp * 3.6;
  $('hudSpeed').textContent = `${Math.round(kmh)} km/h`;
  updateHold();
  $('hudAlt').textContent = `${fmtInt(rider.pos.y + 420)} m`;
  if (kmh > 90 && performance.now() - lastSpeedEvent > 5000) { lastSpeedEvent = performance.now(); challengeEvent({ type: 'speed', kmh }); }
  career.data.stats.topSpeed = Math.max(career.data.stats.topSpeed, sp);
  if (trickT > 0 && (trickT -= dt) <= 0) $('trick').innerHTML = '';
  if ((parkNameT -= dt) <= 0) {
    parkNameT = 0.5;
    const pa = parkAt(rider.pos.x, rider.pos.z);
    const nm = pa && pa.w > 0.5 ? pa.p.name : 'Fannfell';
    if ($('hudPark').textContent !== nm) $('hudPark').textContent = nm;
  }
  // prompts
  const pr = $('prompt');
  const TB = TOWN_BOUNDS, inTownNow = !near && rider.state === 'ground' && rider.speed < 6 && rider.pos.x > TB.x0 && rider.pos.x < TB.x1 && rider.pos.z > TB.z0 - 4 && rider.pos.z < TB.z1;
  if (near && rider.state === 'ground') { pr.hidden = false; pr.innerHTML = `<span class="key">E</span> Ride the ${esc(near.park.name)} drag lift`; pr.onclick = () => startLift(near); }
  else if (inTownNow) { pr.hidden = false; pr.innerHTML = `<span class="key">E</span> Take your skis off and walk around town`; pr.onclick = () => walkIntoTown(); }
  else pr.hidden = true;
  if (inTownNow && use) walkIntoTown();
  if (rider.state === 'lift') {
    const L2 = rider.lift.L;
    const left = Math.max(0, (L2.len - rider.lift.u) / L2.speed);
    $('liftBar').style.width = (rider.lift.u / L2.len * 100) + '%';
    $('liftTime').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  }
  updateLiftBar();
  // sound
  if (!finish) sound.ride({ speed: sp, ground: rider.state === 'ground', edge: Math.abs(rider.edge), skid: rider.skid, air: rider.state === 'air', grind: rider.state === 'grind', lift: rider.state === 'lift' });
  placeChase(false, dt);
  lights.follow(rider.pos);
  sendState(dt);
  mapT += dt; if (mapT > 1 / 12) { mapT = 0; drawMinimap(); } // canvas 2D is costly on tablets; 12 Hz is plenty
  if (Math.random() < dt * 0.5) { career.data.stats.distance = (career.data.stats.distance || 0); }
}
// the jump meter: shows once jump has been held a moment, fills over CHARGE_T seconds and says MAX when full
let holdShown = false, holdC = -1;
const tjumpEl = document.querySelector('#touch .tjump');
function updateHold() {
  const c = rider.state === 'crash' || rider.state === 'lift' ? 0 : rider.charge;
  const show = c > 0.02 && rider.holdT > 0.12;
  if (show !== holdShown) { $('hold').hidden = !show; holdShown = show; }
  const q = Math.round(c * 100) / 100;
  if (q === holdC) return;
  holdC = q;
  const max = q >= 1;
  $('holdBar').style.transform = `scaleX(${q})`;
  $('hold').classList.toggle('max', max);
  $('holdL').textContent = max ? 'Max' : 'Hold';
  if (tjumpEl) { tjumpEl.style.setProperty('--c', q); tjumpEl.classList.toggle('max', max); }
}
let lastDist = 0;
setInterval(() => {
  if (!rider) return;
  const d = rider.distance - lastDist; lastDist = rider.distance;
  career.data.stats.distance += d;
  if (state === 'ride' || state === 'town') career.save();
  if (party.active) { party.updateMe(meInfo()); renderRoster(); }
}, 5000);

function togglePause() {
  if (state !== 'ride' && state !== 'town') return;
  paused = !paused;
  $('pause').hidden = !paused;
  $('pRespawn').hidden = state === 'town';
  $('pTown').hidden = state === 'town';
  $('pResume').querySelector('span').textContent = state === 'town' ? 'Back to town' : 'Keep riding';
  rider.frozen = paused || finish;
  input.enabled = !paused;
  if (paused) sound.quiet();
}
$('hudMenu').onclick = () => togglePause();
$('pResume').onclick = () => togglePause();
$('pRespawn').onclick = () => { togglePause(); respawn(); };
$('pParks').onclick = () => { togglePause(); rider.frozen = false; bankCombo(); showParks(); };
$('pHow').onclick = () => openHowTo();
$('pSettings').onclick = () => openSettings();
$('pLobby').onclick = () => { togglePause(); rider.frozen = false; bankCombo(); showMenu('home'); };
$('pTown').onclick = () => { togglePause(); rider.frozen = false; bankCombo(); enterTown(); };
$('townCard').onclick = () => { sound.click(); enterTown(); };
$('townBack').onclick = () => { sound.click(); enterTown(townReturn); };
addEventListener('keydown', e => {
  // hit() uses the key up here, so the next frame doesn't act on the same press again
  if (e.code === 'Escape' && signing) { input.hit('Escape'); $('siX').click(); }
  else if (e.code === 'Escape' && !$('modal').hidden) { input.hit('Escape'); closeModal(); }
  else if (e.code === 'Escape' && (state === 'ride' || state === 'town') && paused) { input.hit('Escape'); togglePause(); }
  else if (e.code === 'Enter' && !signing && state === 'menu' && tab === 'home' && $('modal').hidden && $('drawer').hidden && !document.activeElement.closest('button, a, input')) showParks();
});

// ------------------------------------------------------------------ town: walk about, the bar, pool, the shop
const walker = new Walker();
let place = 'street', townReturn = null, townYaw = 0;
const TOWN_SPAWN = { x: 318, z: 2078, heading: Math.PI / 2 };
const outdoorVis = new Map();
const pool = new PoolGame($('pool'));
function setOutdoors(on) {
  if (!on) {
    outdoorVis.clear();
    for (const c of W.scene.children) { if (c.userData.keep || c.isLight || c === lights.sun.target) continue; outdoorVis.set(c, c.visible); c.visible = false; }
    bar.group.visible = true;
  } else {
    for (const [c, v] of outdoorVis) c.visible = v;
    outdoorVis.clear();
    bar.group.visible = false;
  }
}
function setTouchLabels(townMode) {
  document.querySelector('#touch .tgrab').textContent = townMode ? 'Run' : 'Grab';
  document.querySelector('#touch .tlift').textContent = townMode ? 'Use' : 'Lift';
}
function leaveTownMode() {
  if (pool.open_) pool.close(true);
  if (chess && chess.open_) { chess.resign(true); chess.close(true); }
  if (place === 'bar') { setOutdoors(true); place = 'street'; }
  document.body.classList.remove('intown', 'inbar');
  setTouchLabels(false);
  $('prompt').hidden = true;
}
function enterTown(at = null) {
  const p = at || TOWN_SPAWN;
  townReturn = null;
  fadeThen(() => {
    leaveTownMode();
    place = 'street';
    endFinish();
    walker.spawn(p.x, height(p.x, p.z), p.z, p.heading ?? Math.PI / 2);
    me.root.visible = true;
    me.setLook(career.look());
    me.pose(walker.pose()); me.update(0.016, true);
    townCam(true);
    state = 'town'; leaveMap();
    paused = false;
    W.scene.fog.density = 0.0003;
    input.enabled = true;
    input.clearHits();
    $('menu').hidden = true; $('parks').hidden = true; $('hud').hidden = false; $('summary').hidden = true; $('liftui').hidden = true; $('pause').hidden = true;
    document.body.classList.add('riding', 'intown');
    setTouchLabels(true);
    $('hudPark').textContent = 'Þorpið';
    sound.music(false); sound.quiet();
    party.sendEvent({ k: 'town' });
    renderRoster();
  });
}
function walkIntoTown() {
  const z = clamp(rider.pos.z, TOWN_BOUNDS.z0 + 1, TOWN_BOUNDS.z1 - 1);
  bankCombo();
  enterTown({ x: rider.pos.x, z, heading: rider.heading });
}
function barLights() {
  lights.hemi.color.set('#ffe2bf'); lights.hemi.groundColor.set('#5a3a24'); lights.hemi.intensity = 1.25;
  lights.sun.color.set('#ffd9aa'); lights.sun.intensity = 1.5;
  SUN_DIR.set(0.25, 0.92, 0.3).normalize();
  W.scene.environmentIntensity = 0.4;
  W.scene.fog.density = 0;
  renderer.toneMappingExposure = 1.0;
}
function enterBar() {
  fadeThen(() => {
    place = 'bar';
    setOutdoors(false);
    walker.spawn(BAR_DOOR_IN.x, 0, BAR_DOOR_IN.z, BAR_DOOR_IN.heading);
    townCam(true);
    document.body.classList.add('inbar');
    $('hudPark').textContent = 'Kráin';
    barLights();
    party.sendEvent({ k: 'town', bar: 1 });
  });
}
function exitBar() {
  fadeThen(() => {
    place = 'street';
    setOutdoors(true);
    document.body.classList.remove('inbar');
    const s = town.spots.find(q => q.kind === 'bar');
    walker.spawn(s.x, height(s.x, s.z - 0.4), s.z - 0.4, Math.PI);
    townCam(true);
    $('hudPark').textContent = 'Þorpið';
  });
}
const _tc = new THREE.Vector3();
function townCam(snap = false, dt = 0.016) {
  const inBar = place === 'bar';
  if (snap) townYaw = walker.heading;
  else townYaw += wrapPi(walker.heading - townYaw) * (1 - Math.exp(-(walker.speed < -0.1 ? 0.6 : 3.2) * dt));
  const dist = inBar ? 2.6 : 3.4, hgt = inBar ? 1.7 : 1.85;
  const head = _tc.set(walker.pos.x, walker.pos.y + 1.5, walker.pos.z);
  _cv.set(walker.pos.x - Math.sin(townYaw) * dist, walker.pos.y + hgt, walker.pos.z - Math.cos(townYaw) * dist);
  if (inBar) {
    const b = bar.bounds;
    _cv.x = clamp(_cv.x, b.x0 - 0.15, b.x1 + 0.15); _cv.z = clamp(_cv.z, b.z0 - 0.15, b.z1 + 0.15); _cv.y = Math.min(_cv.y, ROOM.h - 0.35);
  } else {
    // don't end up inside a house: slide the camera in towards the walker
    for (let k = 0; k < 8 && town.obstacles.some(o => o.r === undefined && _cv.x > o.x0 && _cv.x < o.x1 && _cv.z > o.z0 && _cv.z < o.z1); k++) _cv.lerp(head, 0.22);
    const g = height(_cv.x, _cv.z) + 0.6; if (_cv.y < g) _cv.y = g;
  }
  if (snap) W.camera.position.copy(_cv); else W.camera.position.lerp(_cv, 1 - Math.exp(-8 * dt));
  _ct.set(walker.pos.x + Math.sin(townYaw) * 1.2, walker.pos.y + (inBar ? 1.2 : 1.35), walker.pos.z + Math.cos(townYaw) * 1.2);
  W.camera.lookAt(_ct);
  W.camera.fov = damp(W.camera.fov, inBar ? 66 : 58, 3, dt || 0.016);
  W.camera.updateProjectionMatrix();
}
function useSpot(s) {
  sound.click();
  if (s.kind === 'bar') enterBar();
  else if (s.kind === 'exit') exitBar();
  else if (s.kind === 'shop' || s.kind === 'locker') { townReturn = { x: s.x, z: s.z + 0.6, heading: 0 }; const back = townReturn; showMenu(s.kind); townReturn = back; $('townBack').hidden = false; }
  else if (s.kind === 'kiosk') showParks();
  else if (s.kind === 'stool') { walker.sitting = s.stool; walker.pos.set(s.stool.x, 0, s.stool.z); walker.heading = s.stool.heading; }
  else if (s.kind === 'pool') openPoolMenu(s);
  else if (s.kind === 'chess') openChess(s.table, null);
  else if (s.kind === 'challenge') { const k = chessFree(); if (k >= 0) openChess(k, s.walker); }
}
function standUp() {
  const st = walker.sitting; walker.sitting = null;
  walker.pos.x -= Math.sin(st.heading) * 0.7; walker.pos.z -= Math.cos(st.heading) * 0.7;
}
function townTick(dt) {
  if (pool.open_) { me.pose(walker.pose()); me.update(dt); return; }
  if (chess && chess.open_) { chessTick(dt); return; }
  const inp = input.read();
  if (input.hit('Escape') || input.hit('KeyP')) { togglePause(); return; }
  if (input.hit('KeyM') && place === 'street') toggleBigMap();
  const run = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight') || input.touch.grab || Math.hypot(input.touch.x, input.touch.y) > 0.93;
  if (walker.sitting && (Math.abs(inp.x) > 0.3 || Math.abs(inp.y) > 0.3 || inp.jump)) standUp();
  const env = place === 'bar' ? { ground: () => 0, bounds: bar.bounds, obstacles: bar.obstacles } : { ground: height, bounds: TOWN_BOUNDS, obstacles: town.obstacles, grid: trees };
  walker.update(dt, inp, env, run);
  me.pose(walker.pose());
  me.update(dt);
  me.root.position.copy(walker.pos);
  me.root.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, walker.heading);
  // something to use nearby?
  const spots = place === 'bar' ? bar.spots : town.spots;
  let near = null, nd = 1e9;
  if (!walker.sitting) for (const s of spots) { const d = Math.hypot(s.x - walker.pos.x, s.z - walker.pos.z); if (d < s.r && d < nd) { nd = d; near = s; } }
  // anyone walking past can be asked for a game of chess
  if (!near && !walker.sitting && place === 'street' && life && life.persons && chessFree() >= 0) {
    const n = life.nearest(walker.pos.x, walker.pos.z);
    if (n.i >= 0 && n.d < 1.9) { const P = life.walkers[n.i].person; near = { kind: 'challenge', walker: n.i, label: `Ask ${P.name} for a game of chess` }; }
  }
  const pr = $('prompt');
  if (near) { pr.hidden = false; pr.innerHTML = `<span class="key">E</span> ${esc(near.label)}`; pr.onclick = () => useSpot(near); }
  else if (walker.sitting) { pr.hidden = false; pr.innerHTML = 'Move to stand up'; pr.onclick = () => standUp(); }
  else pr.hidden = true;
  if (input.hit('KeyE') && near) useSpot(near);
  input.hit('Space'); input.hit('KeyK'); input.hit('KeyR'); input.hit('KeyF');
  townCam(false, dt);
  lights.follow(walker.pos);
  // the minimap and the party follow the walker
  rider.pos.copy(walker.pos); rider.vel.set(0, 0, 0); rider.heading = walker.heading;
  sendState(dt);
  if (place === 'street') { mapT += dt; if (mapT > 1 / 8) { mapT = 0; drawMinimap(); } }
  else {
    const t = performance.now() / 1000;
    bar.update(t);
    npc.pose({ mode: 'walk', stride: 0, gait: 0, head: Math.sin(t * 0.37) * 0.55, armL: null, armR: null, legTuck: 0, flail: 0 });
    npc.update(dt);
  }
}
// pool
let poolPeer = null, poolInv = null;
function poolSend(to, m) { party.sendEvent({ k: 'pool', to, ...m }, 1); }
function poolSfx(kind, p) {
  if (kind === 'cue') sound.blip(240 + p * 120, 0.05, 'triangle', 0.12);
  else if (kind === 'click') sound.blip(1500, 0.03, 'sine', 0.08);
  else if (kind === 'pocket') sound.blip(150, 0.14, 'sine', 0.14);
  else if (kind === 'win') sound.coins();
  else if (kind === 'lose') sound.blip(200, 0.3, 'triangle', 0.08);
}
function openPoolMenu(s) {
  const friends = party.active ? [...remotes.entries()].filter(([, r]) => r.place === 'bar' && r.sk.root.visible).map(([id, r]) => ({ id, name: r.name })) : [];
  modal(`<div class="mk">Pool</div>
    <p style="color:var(--dim);margin:6px 0 14px">Eight-ball. Pot all of your group (solids or stripes), then the black. Win 80 flakes against Bjössi the barman, 150 against a friend.</p>
    <button class="cta sm" id="poolCpu"><span>Play Bjössi</span><span class="arr">↗</span></button>
    ${friends.map(f => `<button class="btn" data-ch="${esc(f.id)}">Challenge ${esc(f.name)}</button>`).join('')}
    ${party.active && !friends.length ? '<p class="caps" style="margin-top:10px">Friends in your party who come into Kráin can play you too.</p>' : ''}
    ${!party.active ? '<p class="caps" style="margin-top:10px">Make a party to play your friends.</p>' : ''}
    <button class="btn" id="poolNo">Not now</button>`);
  $('poolCpu').onclick = () => { closeModal(); startPool({ mode: 'cpu', mine: 0, names: [account.name || 'You', 'Bjössi'] }, s); };
  $('poolNo').onclick = () => closeModal();
  for (const b of document.querySelectorAll('[data-ch]')) b.onclick = () => {
    const id = b.dataset.ch, p = party.player(id);
    closeModal();
    poolInv = { id, spot: s };
    poolSend(id, { op: 'invite' });
    toast(`You challenged ${p ? p.name : 'your friend'}. Waiting for an answer…`, 4000);
  };
}
function onPoolMsg(from, e) {
  const p = party.player(from), name = p ? p.name : 'Your friend';
  if (e.op === 'invite') {
    if (state !== 'town' || pool.open_ || paused) { poolSend(from, { op: 'busy' }); return; }
    modal(`<div class="mk">Pool?</div><p style="margin:8px 0 14px">${esc(name)} challenges you to a game of pool at Kráin.</p>
      <button class="cta sm" id="poolAcc"><span>Play</span><span class="arr">↗</span></button><button class="btn" id="poolDec">No thanks</button>`);
    $('poolAcc').onclick = () => {
      closeModal();
      poolSend(from, { op: 'accept' });
      const go = () => startPool({ mode: 'friend', mine: 1, peer: from, names: [name, account.name || 'You'] }, bar.spots.find(q => q.kind === 'pool'));
      if (place !== 'bar') { enterBar(); setTimeout(go, 450); } else go();
    };
    $('poolDec').onclick = () => { closeModal(); poolSend(from, { op: 'decline' }); };
  } else if (e.op === 'accept') {
    if (poolInv && poolInv.id === from) { const s = poolInv.spot; poolInv = null; startPool({ mode: 'friend', mine: 0, peer: from, names: [account.name || 'You', name] }, s); }
  } else if (e.op === 'decline' || e.op === 'busy') {
    if (poolInv && poolInv.id === from) { poolInv = null; toast(e.op === 'busy' ? `${name} is busy right now` : `${name} said no this time`); }
  } else if (poolPeer === from) pool.remote(e);
}
function startPool(o, spot) {
  poolPeer = o.peer || null;
  // stand at the table so friends in the bar see you playing
  if (spot && place === 'bar') { walker.sitting = null; walker.pos.set(spot.x - 1.75, 0, spot.z); walker.heading = Math.PI / 2; me.root.position.copy(walker.pos); me.root.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, walker.heading); }
  input.enabled = false;
  $('hud').hidden = true;
  document.body.classList.add('inpool');
  pool.open({
    mode: o.mode, mine: o.mine, names: o.names, sfx: poolSfx,
    send: m => { if (poolPeer) poolSend(poolPeer, m); },
    onEnd: r => {
      poolPeer = null;
      input.enabled = true; input.clearHits();
      $('hud').hidden = state !== 'town' && state !== 'ride';
      document.body.classList.remove('inpool');
      if (!r.quit && !r.left && r.winner === r.mine) { const n = r.mode === 'cpu' ? 80 : 150; career.addCoins(n); toast(`You won at pool: +${n} flakes`); sound.coins(); }
    },
  });
}

// ------------------------------------------------------------------ chess in town
/** the free table nobody lives at, if nobody is playing there */
function chessFree() { const k = chess ? chess.tables.findIndex(T => T.resident < 0 && !T.npc) : -1; return k; }
let chessWalker = -1;
function openChess(k, walkerI) {
  const T = chess.tables[k];
  let person = T.residentP || null, arriving = false;
  if (!person) {
    // a passer-by: the one you asked, or whoever is nearest, walks over and sits down
    if (!life || !life.persons) { toast('Nobody about right now'); return; }
    const n = walkerI ?? life.nearest(T.x, T.z).i;
    if (n < 0) { toast('Nobody about right now'); return; }
    chessWalker = n;
    person = life.claim(n);
    arriving = true;
  }
  fadeThen(() => {
    // sit down at the white end of the table
    const pr = chess.playerRoot(T);
    walker.sitting = { x: pr.x, z: pr.z, heading: pr.heading, chess: true };
    walker.pos.set(pr.x, T.y + 0.46 - 0.8, pr.z); walker.heading = pr.heading;
    me.root.position.copy(walker.pos);
    me.root.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, walker.heading);
    input.enabled = false;
    $('prompt').hidden = true;
    chess.start({
      table: k, person, level: person.level, names: [account.name || 'You', person.name], arriving,
      onEnd: (r) => {
        input.enabled = true; input.clearHits();
        walker.sitting = null;
        walker.pos.set(pr.x - 0.75, height(pr.x - 0.75, pr.z), pr.z);
        if (arriving) { T.npc = null; if (chessWalker >= 0) life.release(chessWalker); chessWalker = -1; }
        townCam(true);
        if (r.win) { const n = [60, 90, 140, 220][r.level] || 100; career.addCoins(n); toast(`You beat ${r.name} at chess: +${n} flakes`); sound.coins(); }
        else if (r.draw) { career.addCoins(25); toast(`Draw with ${r.name}: +25 flakes`); }
      },
    });
    chess.camera_(0.016);
  });
}
function chessTick(dt) {
  if (input.hit('Escape')) { chess.resign(true); chess.close(); return; }
  input.hit('KeyE'); input.hit('Space'); input.hit('KeyP');
  me.root.position.copy(walker.pos);
  me.root.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, walker.heading);
  chess.camera_(dt);
  lights.follow(walker.pos);
  rider.pos.copy(walker.pos); rider.vel.set(0, 0, 0); rider.heading = walker.heading;
  sendState(dt);
}

// ------------------------------------------------------------------ trail map
// One detailed map of the whole mountain is baked at load. The corner minimap shows a zoomed window of it that
// follows you; M (or tapping the minimap) opens the full map with every park, lift and friend on it.
const MAP = { x0: -1100, x1: 1100, z0: -200, z1: 2250 };
const MAPPX = 1.6; // metres per baked pixel
function bakeMinimap() {
  const W2 = Math.round((MAP.x1 - MAP.x0) / MAPPX), H2 = Math.round((MAP.z1 - MAP.z0) / MAPPX);
  const c = document.createElement('canvas'); c.width = W2; c.height = H2;
  const g = c.getContext('2d');
  const img = g.createImageData(W2, H2);
  const light = new THREE.Vector3(-0.45, 0.7, 0.55).normalize();
  const st = 2; // sample every 2 px, fill 2x2
  for (let j = 0; j < H2; j += st) for (let i = 0; i < W2; i += st) {
    const x = MAP.x0 + i * MAPPX, z = MAP.z0 + j * MAPPX;
    const h = natural(x, z), hx = natural(x + 4, z) - h, hz = natural(x, z + 4) - h;
    const n = new THREE.Vector3(-hx, 4, -hz).normalize();
    const sh = clamp(n.dot(light), 0, 1), slope = 1 - n.y;
    let r = 196 + sh * 58, gg = 206 + sh * 48, bb = 226 + sh * 29;
    if (slope > 0.36) { const k = clamp((slope - 0.36) * 5, 0, 1) * 0.7; r = lerp(r, 70 + sh * 60, k); gg = lerp(gg, 72 + sh * 58, k); bb = lerp(bb, 80 + sh * 55, k); }
    // contour lines every 50 m
    if (Math.abs(((h + 1000) % 50) - 25) > 24.2) { r *= 0.86; gg *= 0.87; bb *= 0.9; }
    for (let dj = 0; dj < st; dj++) for (let di = 0; di < st; di++) {
      const k = ((j + dj) * W2 + i + di) * 4;
      img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = bb; img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const X = x => (x - MAP.x0) / MAPPX, Z = z => (z - MAP.z0) / MAPPX;
  // forest
  for (const cell of trees.cells.values()) for (const t of cell) {
    if (t[2] > 3) { g.fillStyle = 'rgba(112,72,48,0.95)'; g.fillRect(X(t[0]) - 4, Z(t[1]) - 3, 8, 6); } // chalets
    else { g.fillStyle = t[2] < 0.3 ? 'rgba(120,110,90,0.5)' : 'rgba(30,64,48,0.6)'; g.beginPath(); g.arc(X(t[0]), Z(t[1]), 1.4, 0, 7); g.fill(); }
  }
  for (const p of PARKS) {
    // the winding run
    g.beginPath();
    for (let z = p.z0; z <= p.z1; z += 6) g.lineTo(X(centerX(p, z) - p.hw), Z(z));
    for (let z = p.z1; z >= p.z0; z -= 6) g.lineTo(X(centerX(p, z) + p.hw), Z(z));
    g.closePath();
    g.fillStyle = p.color + '55'; g.fill();
    g.strokeStyle = p.color; g.lineWidth = 2; g.stroke();
    // jumps: take-off and landing
    for (const f of p.feats) {
      const cx = centerX(p, p.z0 + f.s);
      if (f.type === 'kick') {
        g.fillStyle = '#ffffff'; g.fillRect(X(cx + f.d - f.W / 2), Z(p.z0 + f.s), f.W / MAPPX, f.L / MAPPX);
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(X(cx + f.d - f.Wd / 2), Z(p.z0 + f.s + f.L + f.gap), f.Wd / MAPPX, f.landLen / MAPPX);
      } else if (f.type === 'chalet') {
        g.fillStyle = '#ffffff'; g.fillRect(X(cx + f.d - f.W / 2), Z(p.z0 + f.s), f.W / MAPPX, f.L / MAPPX);
        g.fillStyle = '#6b4a30'; g.fillRect(X(cx + f.d - f.w / 2), Z(p.z0 + f.hs), f.w / MAPPX, f.len / MAPPX);
      } else {
        g.strokeStyle = '#20242e'; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(X(cx + f.d), Z(p.z0 + f.s)); g.lineTo(X(cx + f.d), Z(p.z0 + f.s + f.len)); g.stroke();
      }
    }
    if (p.pipe) { g.fillStyle = 'rgba(40,60,90,0.45)'; g.fillRect(X(centerX(p, p.z0 + p.pipe.s0) - p.pipe.F / 2 - p.pipe.R), Z(p.z0 + p.pipe.s0), (p.pipe.F + 2 * p.pipe.R) / MAPPX, p.pipe.len / MAPPX); }
    // drag lift
    g.strokeStyle = 'rgba(20,24,40,0.9)'; g.lineWidth = 2; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(X(liftLineX(p)), Z(p.z1 - 4)); g.lineTo(X(liftLineX(p)), Z(p.z0 + 6)); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#20242e'; g.fillRect(X(liftLineX(p)) - 4, Z(p.z1 - 4) - 4, 8, 8); g.fillRect(X(liftLineX(p)) - 4, Z(p.z0 + 6) - 4, 8, 8);
  }
  return c;
}
function drawNames(g, toPx, px) {
  g.font = `700 ${px}px "Permanent Marker", sans-serif`; g.textAlign = 'center'; g.lineWidth = px * 0.28; g.lineJoin = 'round';
  const label = (t, x, z, col) => { const [a, b] = toPx(x, z); g.strokeStyle = 'rgba(15,18,26,0.85)'; g.strokeText(t, a, b); g.fillStyle = col || '#fff'; g.fillText(t, a, b); };
  for (const p of PARKS) label(p.name, centerX(p, p.z0), p.z0 - 14);
  label('Toppurinn', SUMMIT.x - 60, SUMMIT.z - 30);
  label('Þorpið', 120, 2112);
}
function drawRiders(g, toPx, scale) {
  const dot = (x, z, col, r) => { const [px, py] = toPx(x, z); g.fillStyle = col; g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.arc(px, py, r, 0, 7); g.fill(); g.stroke(); };
  for (const r of remotes.values()) if (r.sk.root.visible) dot(r.sk.root.position.x, r.sk.root.position.z, r.color, 6 * scale);
  // you: an arrow pointing where you're heading
  const [px, py] = toPx(rider.pos.x, rider.pos.z);
  const v = rider.vel, yaw = state === 'town' ? walker.heading : Math.hypot(v.x, v.z) > 1.5 ? Math.atan2(v.x, v.z) : rider.heading;
  g.save(); g.translate(px, py); g.rotate(-yaw);
  const k = 9 * scale;
  g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(0, k * 1.3); g.lineTo(k * 0.8, -k * 0.8); g.lineTo(0, -k * 0.3); g.lineTo(-k * 0.8, -k * 0.8); g.closePath(); g.fill(); g.stroke();
  g.restore();
}
function drawMinimap() {
  const c = $('minimap'), g = c.getContext('2d');
  const Wc = c.width, Hc = c.height, span = 420; // metres across the minimap
  const sc = Wc / (span / MAPPX);
  const ahead = state === 'town' ? 0 : 40;
  const cx = (rider.pos.x - MAP.x0) / MAPPX, cz = (rider.pos.z - MAP.z0) / MAPPX + ahead / MAPPX; // look a bit ahead (downhill)
  g.fillStyle = '#c9d3e2'; g.fillRect(0, 0, Wc, Hc);
  g.save(); g.translate(Wc / 2, Hc / 2); g.scale(sc, sc); g.translate(-cx, -cz);
  g.drawImage(minimapImg, 0, 0);
  g.restore();
  const mp = (x, z) => [Wc / 2 + ((x - MAP.x0) / MAPPX - cx) * sc, Hc / 2 + ((z - MAP.z0) / MAPPX - cz) * sc];
  drawNames(g, mp, 26);
  drawRiders(g, mp, 1.4);
  if (!$('bigmap').hidden) drawBigMap();
}
const BIG = { x0: -760, x1: 640, z0: -120, z1: 2150 }; // the part of the map with all the parks
function drawBigMap() {
  const c = $('bigmapC'), g = c.getContext('2d');
  const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  const s = Math.min(c.width / (BIG.x1 - BIG.x0), c.height / (BIG.z1 - BIG.z0)); // px per metre
  const ox = (c.width - (BIG.x1 - BIG.x0) * s) / 2, oy = (c.height - (BIG.z1 - BIG.z0) * s) / 2;
  g.fillStyle = '#c9d3e2'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(minimapImg, (BIG.x0 - MAP.x0) / MAPPX, (BIG.z0 - MAP.z0) / MAPPX, (BIG.x1 - BIG.x0) / MAPPX, (BIG.z1 - BIG.z0) / MAPPX, ox, oy, (BIG.x1 - BIG.x0) * s, (BIG.z1 - BIG.z0) * s);
  const mp = (x, z) => [ox + (x - BIG.x0) * s, oy + (z - BIG.z0) * s];
  drawNames(g, mp, 17 * dpr);
  // friends' names next to their dots
  g.font = `700 ${12 * dpr}px "DM Sans", sans-serif`; g.textAlign = 'left';
  for (const rm of remotes.values()) if (rm.sk.root.visible) { const [a, b] = mp(rm.sk.root.position.x, rm.sk.root.position.z); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 3; g.strokeText(rm.name, a + 9 * dpr, b + 4 * dpr); g.fillText(rm.name, a + 9 * dpr, b + 4 * dpr); }
  drawRiders(g, mp, 1.3 * dpr);
}
function toggleBigMap(show = $('bigmap').hidden) {
  $('bigmap').hidden = !show;
  if (show) drawBigMap();
}
$('minimap').addEventListener('click', () => toggleBigMap(true));
$('bigmapX').onclick = () => toggleBigMap(false);
$('bigmap').addEventListener('click', e => { if (e.target === $('bigmap')) toggleBigMap(false); });

// ------------------------------------------------------------------ main loop
let last = performance.now();
let fpsT = 0, fpsN = 0, mapT = 0;
const PROF = { n: 0, ride: 0, misc: 0, render: 0 }; // ms totals for profiling
// dynamic resolution: average the frame time over ~1.5 s, then step the pixel ratio down when slow, up when there is headroom
const DYN = { t: 0, n: 0, hold: 3 };
function dynRes(dt) {
  if (params.get('dyn') === '0' || document.hidden) return;
  DYN.t += dt; DYN.n++;
  if (DYN.t < 1.5) return;
  const fps = DYN.n / DYN.t; DYN.t = 0; DYN.n = 0;
  if (DYN.hold > 0) { DYN.hold--; return; } // ignore the first seconds (shader compiles, loading)
  let next = PR.cur;
  if (fps < 48) next = Math.max(PR.min, PR.cur - (fps < 35 ? 0.15 : 0.08));
  else if (fps > 58) next = Math.min(PR.max, PR.cur + 0.05);
  if (Math.abs(next - PR.cur) > 0.01) { PR.cur = next; renderer.setPixelRatio(PR.cur); renderer.setSize(innerWidth, innerHeight, false); }
}
window.__fonn = { ghosts, get ghost() { return ghost; }, get run() { return run; }, board, sound, openSignIn, openBoard, get life() { return life; }, get tracks() { return tracks; }, centerX, toggleBigMap, get state() { return state; }, get lobby() { return L; }, get W() { return W; }, get rider() { return rider; }, get party() { return party; }, career, account, remotes, PARKS, goRide, showParks, showMenu, startLift, skipLift, get session() { return session; }, input, height, get fps() { return fpsN; }, get pr() { return { ...PR, dyn: { ...DYN } }; }, get quality() { return quality; }, get atmos() { return atmos; }, renderer, prof: PROF, enterTown, enterBar, exitBar, walker, get place() { return place; }, get town() { return town; }, get bar() { return bar; }, pool, get chess() { return chess; }, openChess, get persons() { return life && life.persons; }, get forest() { return forest; }, get terrain() { return terrain; }, get backdrop() { return backdrop; } };
const _chessC = new THREE.Vector3(385, 0, 2078);
function loop(now) {
  requestAnimationFrame(loop);
  const real = (now - last) / 1000, dt = Math.min(0.1, real);
  last = now;
  countPlay(Math.max(0, Math.min(1, real))); // a hidden tab stops the loop, so a long gap is not play
  fpsT += dt; if (fpsT > 1) { fpsN = Math.round(fpsN * 0 + 1 / dt); fpsT = 0; }
  if (state === 'loading') return;
  dynRes(dt);
  if (state === 'menu') { drawLodge(dt, signing ? 'side' : tab === 'home' ? 'home' : 'locker'); return; }
  for (const l of lifts) l.update(dt);
  if (life && !(state === 'town' && place === 'bar')) life.update(dt, state === 'town' ? walker.pos : rider && rider.pos, W.camera.position);
  if (chess && (state === 'town' ? place === 'street' : state === 'ride') && Math.hypot(W.camera.position.x - _chessC.x, W.camera.position.z - _chessC.z) < 220) chess.update(dt, W.camera.position);
  spray.update(dt);
  const outside = state === 'parks' || state === 'ride' || (state === 'town' && place === 'street');
  if (atmos && outside) {
    atmos.update(W.camera.position, { mapView: state === 'parks' });
    if (gates) gates.update(performance.now() / 1000);
    const lk = 1 - 0.7 * atmos.night - 0.45 * atmos.low - 0.12 * (1 - atmos.day) * (1 - atmos.night);
    tracks.setLight(lk); spray.mat.uniforms.tint.value = lk;
    if (fences) fences.lamps.color.set(0x8a8f96).lerp(new THREE.Color(0xfff1c8), atmos.night).multiplyScalar(1 + atmos.night * 1.5);
    wxT -= dt; if (wxT < 0) { wxT = 1; const el = $('hudWx'); if (el) el.textContent = atmos.label(); }
  }
  cullT -= dt;
  if (cullT < 0 && terrain && outside) {
    cullT = 0.2;
    terrain.lod(W.camera.position);
    if (state === 'ride' || state === 'town') cullProps(W.camera.position); else for (const P of PROPS) P.o.visible = true;
  }
  if (town && atmos) town.update(atmos.night);
  if (state === 'parks') {
    aerialCamera(dt);
    updateGhost(dt);
    renderer.render(W.scene, W.camera);
    return;
  }
  if (state === 'town') {
    if (!paused) townTick(dt);
    else if (input.hit('Escape')) togglePause();
    updateRemotes(dt);
    updateGhost(dt);
    if (place === 'street') wsnow.update(dt, W.camera.position);
    else barLights();
    if (window.__camFace !== undefined) { const h = me.parts.head.getWorldPosition(new THREE.Vector3()), a = me.root.rotation.y + window.__camFace; W.camera.position.set(h.x + Math.sin(a) * 0.42, h.y + 0.02, h.z + Math.cos(a) * 0.42); W.camera.lookAt(h); } // screenshot tests
    if (chess && chess.open_) chess.render(renderer, W.scene);
    else if (!pool.open_) renderer.render(W.scene, W.camera);
    return;
  }
  if (state === 'ride') {
    const t0 = performance.now();
    if (!paused) ride(dt);
    else if (input.hit('Escape')) togglePause();
    const t1 = performance.now();
    updateRemotes(dt);
    updateGhost(dt);
    wsnow.update(dt, W.camera.position);
    const t2 = performance.now();
    if (window.__cam) { const [a, d, h, ly = 0.9] = window.__cam, q = me.root.position; W.camera.position.set(q.x + Math.sin(a) * d, q.y + h, q.z + Math.cos(a) * d); W.camera.lookAt(q.x, q.y + ly, q.z); } // screenshot tests
    if (window.__camAbs) { const c = window.__camAbs; W.camera.position.set(c[0], c[1], c[2]); W.camera.lookAt(c[3], c[4], c[5]); }
    if (finish) drawLodge(dt, 'side'); else renderer.render(W.scene, W.camera);
    const t3 = performance.now();
    PROF.n++; PROF.ride += t1 - t0; PROF.misc += t2 - t1; PROF.render += t3 - t2;
  }
}
requestAnimationFrame(loop);
boot().catch(e => {
  console.error(e);
  $('lstat').textContent = 'Something went wrong while loading. Reload the page to try again.';
});
