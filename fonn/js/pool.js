// Pool at Kráin: eight-ball on a 2D table drawn over the game. Play the computer, or a friend in your party.
// The physics uses only + - * / and sqrt with a fixed step, so the same shot plays out the same on every device;
// in a friend game each shot is sent as (cue position, direction, power) and the shooter's end state is sent
// after it as a check.
const L = 2.24, W = 1.12, R = 0.0286, D = 2 * R;
const STEP = 1 / 480, MAXV = 5.6;
const POCKETS = [[-0.012, -0.012, 0.072], [L / 2, -0.03, 0.064], [L + 0.012, -0.012, 0.072], [-0.012, W + 0.012, 0.072], [L / 2, W + 0.03, 0.064], [L + 0.012, W + 0.012, 0.072]];
const COLORS = ['#f6f4ee', '#f2c12e', '#2c5fb8', '#d23b2c', '#6b2d86', '#ef7d22', '#2a8a4a', '#8a1f1f', '#141414', '#f2c12e', '#2c5fb8', '#d23b2c', '#6b2d86', '#ef7d22', '#2a8a4a', '#8a1f1f'];
const RACK = [1, 9, 2, 10, 8, 3, 4, 11, 5, 12, 13, 6, 14, 7, 15];
const groupOf = id => (id >= 1 && id <= 7 ? 'solid' : id >= 9 ? 'stripe' : null);
const HEAD = [L * 0.25, W / 2], FOOT = [L * 0.73, W / 2];

export function newTable() {
  const balls = [];
  for (let i = 0; i < 16; i++) balls.push({ id: i, x: 0, y: 0, vx: 0, vy: 0, in: false });
  balls[0].x = HEAD[0]; balls[0].y = HEAD[1];
  let k = 0;
  for (let r = 0; r < 5; r++) for (let j = 0; j <= r; j++) {
    const b = balls[RACK[k++]];
    b.x = FOOT[0] + r * (D * 0.8661 + 0.0003); b.y = FOOT[1] + (j - r / 2) * (D + 0.0004);
  }
  return { balls, turn: 0, groups: [null, null], open: true, inHand: false, broke: false, winner: -1, shot: 0, msg: '' };
}

/** run the table until everything stops (or n steps); returns { pocketed: [ids], first: id|null } via the state's .ev */
export function stepTable(st, n) {
  const B = st.balls, ev = st.ev;
  for (let s = 0; s < n; s++) {
    let moving = false;
    for (const b of B) {
      if (b.in || (b.vx === 0 && b.vy === 0)) continue;
      moving = true;
      b.x += b.vx * STEP; b.y += b.vy * STEP;
      // rolling friction plus a little drag
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      const dec = (0.42 + sp * 0.12) * STEP;
      if (sp <= dec || sp < 0.004) { b.vx = 0; b.vy = 0; } else { const k = (sp - dec) / sp; b.vx *= k; b.vy *= k; }
      // pockets
      for (const p of POCKETS) {
        const dx = b.x - p[0], dy = b.y - p[1];
        if (dx * dx + dy * dy < p[2] * p[2]) { b.in = true; b.vx = 0; b.vy = 0; ev.pocketed.push(b.id); break; }
      }
      if (b.in) continue;
      // cushions, open at the pocket mouths
      const nearCornerX = b.x < 0.085 || b.x > L - 0.085, nearCornerY = b.y < 0.085 || b.y > W - 0.085;
      const nearSide = b.x > L / 2 - 0.062 && b.x < L / 2 + 0.062;
      if (!nearCornerY) {
        if (b.x < R && b.vx < 0) { b.x = R + (R - b.x); b.vx = -b.vx * 0.76; b.vy *= 0.96; }
        else if (b.x > L - R && b.vx > 0) { b.x = L - R - (b.x - (L - R)); b.vx = -b.vx * 0.76; b.vy *= 0.96; }
      }
      if (!nearCornerX && !nearSide) {
        if (b.y < R && b.vy < 0) { b.y = R + (R - b.y); b.vy = -b.vy * 0.76; b.vx *= 0.96; }
        else if (b.y > W - R && b.vy > 0) { b.y = W - R - (b.y - (W - R)); b.vy = -b.vy * 0.76; b.vx *= 0.96; }
      }
      // anything that slips past the rails goes in the nearest pocket
      if (b.x < -0.08 || b.x > L + 0.08 || b.y < -0.08 || b.y > W + 0.08) { b.in = true; b.vx = 0; b.vy = 0; ev.pocketed.push(b.id); }
    }
    // ball against ball
    for (let i = 0; i < 16; i++) {
      const a = B[i]; if (a.in) continue;
      for (let j = i + 1; j < 16; j++) {
        const b = B[j]; if (b.in) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 >= D * D || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const push = (D - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (vn > 0) {
          const im = vn * 0.97;
          a.vx -= im * nx; a.vy -= im * ny; b.vx += im * nx; b.vy += im * ny;
          moving = true;
        }
        if (ev.first === null && (a.id === 0 || b.id === 0)) ev.first = a.id === 0 ? b.id : a.id;
      }
    }
    if (!moving) return false;
  }
  return true;
}

export function shoot(st, cx, cy, dx, dy, power) {
  const c = st.balls[0];
  c.in = false; c.x = cx; c.y = cy;
  const l = Math.sqrt(dx * dx + dy * dy) || 1;
  const v = Math.max(0.05, Math.min(1, power)) * MAXV;
  c.vx = dx / l * v; c.vy = dy / l * v;
  st.ev = { pocketed: [], first: null };
  st.shot++;
  st.inHand = false;
}

const left = (st, p) => st.balls.filter(b => !b.in && groupOf(b.id) === st.groups[p]).length;

/** apply the rules after a shot; same result on every device */
export function resolve(st) {
  const p = st.turn, o = 1 - p, ev = st.ev, wasBreak = !st.broke;
  st.broke = true;
  const cueIn = ev.pocketed.includes(0), eightIn = ev.pocketed.includes(8);
  const objs = ev.pocketed.filter(id => id !== 0 && id !== 8);
  const mine = st.groups[p];
  const clearedBefore = mine && st.balls.filter(b => groupOf(b.id) === mine && !b.in).length === 0 && !objs.some(id => groupOf(id) === mine);
  let foul = cueIn || ev.first === null;
  if (!foul && mine && ev.first !== null) foul = clearedBefore ? ev.first !== 8 : groupOf(ev.first) !== mine;
  if (!foul && !mine && ev.first === 8 && !wasBreak) foul = true;
  st.msg = '';
  if (eightIn) {
    if (wasBreak) {
      // the eight on the break comes back to the foot spot
      const e = st.balls[8]; e.in = false; e.x = FOOT[0]; e.y = FOOT[1]; spotFree(st, e);
      st.msg = 'The 8 went down on the break: it goes back on the spot';
    } else {
      st.winner = clearedBefore && !foul ? p : o;
      st.msg = st.winner === p ? 'pots the 8 and wins!' : (clearedBefore ? 'scratched on the 8' : 'potted the 8 too early');
      return;
    }
  }
  if (st.open && !foul && objs.length) {
    const g = groupOf(objs[0]);
    st.groups[p] = g; st.groups[o] = g === 'solid' ? 'stripe' : 'solid'; st.open = false;
    st.msg = `takes ${g === 'solid' ? 'solids' : 'stripes'}`;
  }
  const potOwn = st.groups[p] ? objs.some(id => groupOf(id) === st.groups[p]) : objs.length > 0;
  if (cueIn) { const c = st.balls[0]; c.in = false; c.x = HEAD[0]; c.y = HEAD[1]; spotFree(st, c); }
  if (foul) { st.turn = o; st.inHand = true; st.msg = cueIn ? 'Scratch: ball in hand' : ev.first === null ? 'Missed everything: ball in hand' : 'Wrong ball first: ball in hand'; }
  else if (!potOwn) st.turn = o;
}
function spotFree(st, b) {
  for (let k = 0; k < 40; k++) {
    if (!st.balls.some(o => o !== b && !o.in && (o.x - b.x) ** 2 + (o.y - b.y) ** 2 < D * D)) return;
    b.x -= D * 1.05; if (b.x < R) { b.x = L - R; }
  }
}
export function snapshot(st) { return { b: st.balls.map(b => [b.x, b.y, b.in ? 1 : 0]), turn: st.turn, groups: st.groups, open: st.open, inHand: st.inHand, broke: st.broke, winner: st.winner, shot: st.shot, msg: st.msg }; }
export function restore(st, s) {
  s.b.forEach((v, i) => { const b = st.balls[i]; b.x = +v[0]; b.y = +v[1]; b.in = !!v[2]; b.vx = 0; b.vy = 0; });
  Object.assign(st, { turn: s.turn | 0, groups: s.groups, open: !!s.open, inHand: !!s.inHand, broke: !!s.broke, winner: s.winner | 0, shot: s.shot | 0, msg: String(s.msg || '').slice(0, 80) });
}

// ------------------------------------------------------------------ the computer player
function clearPath(st, ax, ay, bx, by, skip) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  for (const b of st.balls) {
    if (b.in || skip.includes(b.id)) continue;
    let t = l2 ? ((b.x - ax) * dx + (b.y - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t - b.x, py = ay + dy * t - b.y;
    if (px * px + py * py < D * D * 0.98) return false;
  }
  return true;
}
function bestShot(st, p, cx, cy) {
  const g = st.groups[p];
  let targets = st.balls.filter(b => !b.in && b.id !== 0 && b.id !== 8 && (!g || groupOf(b.id) === g));
  if (!targets.length) targets = [st.balls[8]];
  let best = null;
  for (const t of targets) for (const pk of POCKETS) {
    let ux = pk[0] - t.x, uy = pk[1] - t.y; const dp = Math.sqrt(ux * ux + uy * uy); ux /= dp; uy /= dp;
    const gx = t.x - ux * D, gy = t.y - uy * D;
    let ax = gx - cx, ay = gy - cy; const dc = Math.sqrt(ax * ax + ay * ay); if (dc < 1e-4) continue; ax /= dc; ay /= dc;
    const cos = ax * ux + ay * uy;
    if (cos < 0.3) continue;
    if (!clearPath(st, cx, cy, gx, gy, [0, t.id]) || !clearPath(st, t.x, t.y, pk[0], pk[1], [0, t.id])) continue;
    const score = cos * cos * cos / (1 + 0.6 * dc + 0.8 * dp);
    if (!best || score > best.score) best = { score, dx: ax, dy: ay, power: Math.min(0.95, 0.22 + (dc * 0.5 + dp) * 0.32 / cos), t };
  }
  return best;
}
export function cpuShot(st, skill = 0.75) {
  const p = st.turn;
  let c = st.balls[0], cx = c.x, cy = c.y;
  let best = bestShot(st, p, cx, cy);
  if (st.inHand) {
    // ball in hand: try a few places for the cue ball and keep the easiest shot
    for (let i = 0; i < 60; i++) {
      const x = R + 0.02 + Math.random() * (L - 2 * R - 0.04), y = R + 0.02 + Math.random() * (W - 2 * R - 0.04);
      if (st.balls.some(b => b.id && !b.in && (b.x - x) ** 2 + (b.y - y) ** 2 < D * D * 1.4)) continue;
      const s = bestShot(st, p, x, y);
      if (s && (!best || s.score > best.score)) { best = s; cx = x; cy = y; }
    }
  }
  if (!best) {
    // no clean pot: hit the nearest legal ball softly
    const g = st.groups[p];
    let ts = st.balls.filter(b => !b.in && b.id && b.id !== 8 && (!g || groupOf(b.id) === g)); if (!ts.length) ts = [st.balls[8]];
    ts.sort((a, b) => ((a.x - cx) ** 2 + (a.y - cy) ** 2) - ((b.x - cx) ** 2 + (b.y - cy) ** 2));
    const t = ts[0];
    best = { dx: t.x - cx, dy: t.y - cy, power: 0.45 };
  }
  if (!st.broke) best = { dx: FOOT[0] - cx, dy: FOOT[1] - cy + (Math.random() - 0.5) * 0.02, power: 1 };
  const err = (1 - skill) * 0.05 * (Math.random() * 2 - 1);
  const ca = Math.cos(err), sa = Math.sin(err);
  return { x: cx, y: cy, dx: best.dx * ca - best.dy * sa, dy: best.dx * sa + best.dy * ca, p: best.power };
}

// ------------------------------------------------------------------ the screen
export class PoolGame {
  constructor(root) {
    this.root = root;
    root.innerHTML = `<div class="ptop"><div class="pl" id="pl0"></div><div class="pmsg" id="pmsg"></div><div class="pl r" id="pl1"></div></div>
      <canvas id="pcv"></canvas><div class="phint" id="phint"></div><button class="btn pquit" id="pquit">Leave the table</button>`;
    this.cv = root.querySelector('#pcv'); this.g = this.cv.getContext('2d');
    this.aim = { dx: 1, dy: 0 }; this.power = 0; this.drag = null;
    root.querySelector('#pquit').onclick = () => this.close(true);
    const pt = e => { const r = this.cv.getBoundingClientRect(); return [(e.clientX - r.left) * this.dpr, (e.clientY - r.top) * this.dpr]; };
    this.cv.addEventListener('pointerdown', e => { e.preventDefault(); this.cv.setPointerCapture(e.pointerId); this._down(...pt(e)); });
    this.cv.addEventListener('pointermove', e => { if (this.drag) this._move(...pt(e)); });
    const up = e => { if (this.drag) this._up(...pt(e)); };
    this.cv.addEventListener('pointerup', up); this.cv.addEventListener('pointercancel', up);
    addEventListener('resize', () => this.open_ && this._layout());
  }

  /** opts: { mode: 'cpu' | 'friend', mine: 0 | 1, names: [a, b], send(msg), onEnd(result) } */
  open(opts) {
    Object.assign(this, { mode: opts.mode, mine: opts.mine | 0, names: opts.names, send: opts.send || (() => {}), onEnd: opts.onEnd || (() => {}), sfx: opts.sfx || (() => {}) });
    this.st = newTable();
    this.rolling = false; this.acc = 0; this.cpuT = 0; this.pending = []; this.waitSync = false; this.left = false; this.pendingSync = null;
    this.open_ = true; this.root.hidden = false;
    this.aim = { dx: 1, dy: 0 }; this.power = 0;
    this._layout();
    this._hud('Break!');
    this.t0 = performance.now();
    const loop = t => { if (!this.open_) return; this._tick(Math.min(0.05, (t - (this.last || t)) / 1000)); this.last = t; this._draw(); requestAnimationFrame(loop); };
    this.last = 0; requestAnimationFrame(loop);
  }
  close(byMe = false) {
    if (!this.open_) return;
    this.open_ = false; this.root.hidden = true;
    const unfinished = this.st.winner < 0;
    if (byMe && unfinished && this.mode === 'friend') this.send({ op: 'quit' });
    this.onEnd({ quit: byMe && unfinished, left: !!this.left, winner: this.st.winner, mine: this.mine, mode: this.mode });
  }

  _layout() {
    const dpr = Math.min(2, devicePixelRatio || 1); this.dpr = dpr;
    const r = this.cv.getBoundingClientRect();
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    const bar = 70 * dpr, pad = 26 * dpr;
    const aw = this.cv.width - bar - pad * 3, ah = this.cv.height - pad * 2;
    const s = Math.min(aw / (L + 0.24), ah / (W + 0.24));
    this.S = s; this.ox = pad + (aw - (L + 0.24) * s) / 2 + 0.12 * s; this.oy = pad + (ah - (W + 0.24) * s) / 2 + 0.12 * s;
    this.bar = { x: this.cv.width - bar - pad, y: pad + ah * 0.12, w: bar * 0.62, h: ah * 0.76 };
  }
  _tp(px, py) { return [(px - this.ox) / this.S, (py - this.oy) / this.S]; }
  myTurn() { return this.st.winner < 0 && !this.rolling && this.st.turn === this.mine && !this.waitSync; }

  _down(px, py) {
    if (!this.myTurn()) return;
    const B = this.bar;
    if (px > B.x - 20 && px < B.x + B.w + 30 && py > B.y - 30 && py < B.y + B.h + 30) { this.drag = { kind: 'power', y0: py }; this.power = 0; return; }
    const [x, y] = this._tp(px, py), c = this.st.balls[0];
    if (this.st.inHand && (x - c.x) ** 2 + (y - c.y) ** 2 < (R * 3) ** 2) { this.drag = { kind: 'place' }; return; }
    this.drag = { kind: 'aim' }; this._aimAt(x, y);
  }
  _move(px, py) {
    const d = this.drag; if (!d) return;
    if (d.kind === 'power') { this.power = Math.max(0, Math.min(1, (py - d.y0) / (this.bar.h * 0.9))); return; }
    const [x, y] = this._tp(px, py);
    if (d.kind === 'place') {
      const c = this.st.balls[0], nx = Math.max(R, Math.min(L - R, x)), ny = Math.max(R, Math.min(W - R, y));
      if (!this.st.balls.some(b => b.id && !b.in && (b.x - nx) ** 2 + (b.y - ny) ** 2 < D * D)) { c.x = nx; c.y = ny; }
      return;
    }
    this._aimAt(x, y);
  }
  _up() {
    const d = this.drag; this.drag = null;
    if (d && d.kind === 'power') {
      if (this.power > 0.04) this._fire(this.power);
      this.power = 0;
    }
  }
  _aimAt(x, y) { const c = this.st.balls[0]; const dx = x - c.x, dy = y - c.y, l = Math.sqrt(dx * dx + dy * dy); if (l > 0.01) this.aim = { dx: dx / l, dy: dy / l }; }

  _fire(p) {
    const c = this.st.balls[0];
    const shot = { x: c.x, y: c.y, dx: this.aim.dx, dy: this.aim.dy, p };
    if (this.mode === 'friend') this.send({ op: 'shot', n: this.st.shot + 1, ...shot });
    this._play(shot, true);
  }
  _play(s, mine) {
    shoot(this.st, s.x, s.y, s.dx, s.dy, s.p);
    this.rolling = true; this.mineShot = mine; this.acc = 0;
    this.sfx('cue', s.p);
  }

  /** a message from the other player */
  remote(m) {
    if (!this.open_) return;
    if (m.op === 'quit') { this.st.msg = `${this.names[1 - this.mine]} left the table`; this._hud(); this.st.winner = this.st.winner < 0 ? this.mine : this.st.winner; this.left = true; return; }
    if (m.op === 'shot') { if (this.rolling) { this.pending.push(m); return; } this._play({ x: +m.x, y: +m.y, dx: +m.dx, dy: +m.dy, p: +m.p }, false); }
    if (m.op === 'sync') {
      if (this.rolling) { this.pendingSync = m; return; }
      if (m.s && (m.s.shot | 0) >= this.st.shot) { restore(this.st, m.s); this._hud(); }
      this.waitSync = false;
    }
  }

  _tick(dt) {
    const st = this.st;
    if (this.rolling) {
      this.acc += dt / STEP;
      let n = Math.floor(this.acc); this.acc -= n;
      const pre = st.ev.pocketed.length, preFirst = st.ev.first;
      const still = stepTable(st, Math.min(n, 2400));
      if (st.ev.first !== preFirst) this.sfx('click', 0.6);
      if (st.ev.pocketed.length > pre) this.sfx('pocket', 1);
      if (!still) {
        this.rolling = false;
        resolve(st);
        if (this.mode === 'friend') {
          if (this.mineShot) this.send({ op: 'sync', s: snapshot(st) });
          else if (this.pendingSync) { const m = this.pendingSync; this.pendingSync = null; this.remote(m); }
        }
        this._hud();
        if (st.winner >= 0) { this.sfx(st.winner === this.mine ? 'win' : 'lose', 1); }
        if (this.pending.length) { const m = this.pending.shift(); this.remote(m); }
      }
      return;
    }
    if (st.winner >= 0) return;
    if (this.mode === 'cpu' && st.turn === 1) {
      this.cpuT += dt;
      if (this.cpuT > 1.1) { this.cpuT = 0; const s = cpuShot(st); this.aim = { dx: s.dx, dy: s.dy }; this._play(s, false); }
      else if (this.cpuT > 0.4 && !this._cpuAim) { this._cpuAim = true; }
      return;
    }
    this._cpuAim = false;
  }

  _hud(extra) {
    const st = this.st, $ = id => this.root.querySelector('#' + id);
    for (const p of [0, 1]) {
      const g = st.groups[p];
      const n = g ? st.balls.filter(b => !b.in && groupOf(b.id) === g).length : 7;
      $('pl' + p).innerHTML = `<b>${esc(this.names[p])}</b><span>${g ? (g === 'solid' ? 'Solids' : 'Stripes') + ' · ' + n + ' left' : 'Open table'}</span>`;
      $('pl' + p).classList.toggle('on', st.turn === p && st.winner < 0);
    }
    const who = this.names[st.turn];
    let m;
    if (st.winner >= 0) m = `${this.names[st.winner]} wins!`;
    else m = (st.msg ? (st.msg.startsWith('takes') || st.msg.startsWith('pots') ? `${this.names[1 - st.turn] === who ? who : this.names[st.turn]} ${st.msg}` : st.msg) + ' · ' : '') + (st.turn === this.mine ? 'Your shot' : `${who} to shoot`);
    if (extra && !st.broke) m = `${this.names[0]} breaks`;
    $('pmsg').textContent = m;
    $('phint').textContent = st.winner >= 0 ? '' : st.turn === this.mine ? (st.inHand ? 'Ball in hand: drag the white ball, then aim.' : 'Drag on the table to aim. Pull the cue down on the right and let go to shoot.') : '';
    this.root.querySelector('#pquit').textContent = st.winner >= 0 ? 'Back to the bar' : 'Leave the table';
  }

  _draw() {
    const g = this.g, S = this.S, ox = this.ox, oy = this.oy, st = this.st;
    const X = x => ox + x * S, Y = y => oy + y * S;
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    // frame and felt
    const fr = 0.11 * S;
    g.fillStyle = '#3b2416'; rr(g, X(0) - fr, Y(0) - fr, L * S + fr * 2, W * S + fr * 2, fr * 0.5); g.fill();
    const wg = g.createLinearGradient(0, Y(0) - fr, 0, Y(W) + fr); wg.addColorStop(0, 'rgba(255,220,180,0.18)'); wg.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = wg; rr(g, X(0) - fr, Y(0) - fr, L * S + fr * 2, W * S + fr * 2, fr * 0.5); g.fill();
    const fg = g.createRadialGradient(X(L / 2), Y(W / 2), 10, X(L / 2), Y(W / 2), L * S * 0.6); fg.addColorStop(0, '#2a8a5f'); fg.addColorStop(1, '#17583c');
    g.fillStyle = fg; g.fillRect(X(0) - 0.02 * S, Y(0) - 0.02 * S, (L + 0.04) * S, (W + 0.04) * S);
    // diamonds and the head string
    g.fillStyle = '#e9dcc0';
    for (let i = 1; i < 8; i++) { if (i === 4) continue; dot(g, X(L * i / 8), Y(0) - fr * 0.55, 0.008 * S); dot(g, X(L * i / 8), Y(W) + fr * 0.55, 0.008 * S); }
    for (let i = 1; i < 4; i++) { dot(g, X(0) - fr * 0.55, Y(W * i / 4), 0.008 * S); dot(g, X(L) + fr * 0.55, Y(W * i / 4), 0.008 * S); }
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(HEAD[0]), Y(0)); g.lineTo(X(HEAD[0]), Y(W)); g.stroke();
    g.fillStyle = '#050505';
    for (const p of POCKETS) { const k = p[1] > 0 && p[1] < W ? 0 : 1; dot(g, X(p[0] + (p[0] <= 0 ? 0.01 : p[0] >= L ? -0.01 : 0) * k), Y(p[1] + (p[1] < 0 ? 0.012 : -0.012)), p[2] * S * 0.8); }
    // aim guide
    const c = st.balls[0], mine = this.myTurn();
    if ((mine || (this.mode === 'cpu' && st.turn === 1 && this._cpuAim)) && !this.rolling && st.winner < 0) {
      const hit = traceAim(st, c.x, c.y, this.aim.dx, this.aim.dy);
      g.setLineDash([6 * this.dpr, 6 * this.dpr]); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2 * this.dpr;
      g.beginPath(); g.moveTo(X(c.x), Y(c.y)); g.lineTo(X(hit.x), Y(hit.y)); g.stroke(); g.setLineDash([]);
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(X(hit.x), Y(hit.y), R * S, 0, 7); g.stroke();
      if (hit.ball) { g.strokeStyle = 'rgba(255,230,120,0.8)'; g.beginPath(); g.moveTo(X(hit.ball.x), Y(hit.ball.y)); g.lineTo(X(hit.ball.x + hit.nx * 0.25), Y(hit.ball.y + hit.ny * 0.25)); g.stroke(); }
      // the cue, pulled back by the power
      const back = (0.03 + this.power * 0.25) * S, len = 1.3 * S;
      const ax = -this.aim.dx, ay = -this.aim.dy, sx = X(c.x) + ax * (R * S + back), sy = Y(c.y) + ay * (R * S + back);
      g.lineCap = 'round';
      g.strokeStyle = '#d9b27a'; g.lineWidth = 0.018 * S; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + ax * len, sy + ay * len); g.stroke();
      g.strokeStyle = '#2a1a10'; g.lineWidth = 0.022 * S; g.beginPath(); g.moveTo(sx + ax * len * 0.6, sy + ay * len * 0.6); g.lineTo(sx + ax * len, sy + ay * len); g.stroke();
      g.strokeStyle = '#eef2f6'; g.lineWidth = 0.016 * S; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + ax * 0.02 * S, sy + ay * 0.02 * S); g.stroke();
    }
    // balls
    for (const b of st.balls) if (!b.in) drawBall(g, X(b.x), Y(b.y), R * S, b.id);
    // potted balls along the bottom
    const potted = st.balls.filter(b => b.in && b.id);
    let px = X(L / 2) - (potted.length - 1) * R * S * 0.9;
    for (const b of potted) { drawBall(g, px, Y(W) + fr + 0.07 * S, R * S * 0.8, b.id); px += R * S * 1.8; }
    // power bar
    const B = this.bar;
    if (mine) {
      g.fillStyle = 'rgba(255,255,255,0.08)'; rr(g, B.x, B.y, B.w, B.h, B.w / 2); g.fill();
      const ph = B.h * this.power;
      const pg = g.createLinearGradient(0, B.y, 0, B.y + B.h); pg.addColorStop(0, '#9fd36a'); pg.addColorStop(0.6, '#ffd166'); pg.addColorStop(1, '#ff5a36');
      g.fillStyle = pg; rr(g, B.x, B.y, B.w, Math.max(B.w, ph), B.w / 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = `${12 * this.dpr}px "DM Sans", Arial`; g.textAlign = 'center';
      g.fillText('PULL', B.x + B.w / 2, B.y - 10 * this.dpr);
      g.fillText('▼', B.x + B.w / 2, B.y + B.h + 18 * this.dpr);
    }
  }
}

function traceAim(st, x, y, dx, dy) {
  // first ball or cushion along the aim line
  let best = 9, ball = null;
  for (const b of st.balls) {
    if (b.in || b.id === 0) continue;
    const fx = b.x - x, fy = b.y - y, t = fx * dx + fy * dy;
    if (t <= 0) continue;
    const d2 = fx * fx + fy * fy - t * t;
    if (d2 > D * D) continue;
    const tt = t - Math.sqrt(D * D - d2);
    if (tt < best) { best = tt; ball = b; }
  }
  for (const [lim, v, p] of [[R, dx, x], [L - R, dx, x], [R, dy, y], [W - R, dy, y]]) {
    if (v === 0) continue;
    const t = (lim - p) / v;
    if (t > 0 && t < best) { best = t; ball = null; }
  }
  const hx = x + dx * best, hy = y + dy * best;
  if (ball) { const nx = ball.x - hx, ny = ball.y - hy, l = Math.sqrt(nx * nx + ny * ny) || 1; return { x: hx, y: hy, ball, nx: nx / l, ny: ny / l }; }
  return { x: hx, y: hy };
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function dot(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
function drawBall(g, x, y, r, id) {
  const col = COLORS[id], stripe = id >= 9;
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  g.fillStyle = stripe ? '#f6f4ee' : col; g.fillRect(x - r, y - r, r * 2, r * 2);
  if (stripe) { g.fillStyle = col; g.fillRect(x - r, y - r * 0.55, r * 2, r * 1.1); }
  if (id) { g.fillStyle = '#f6f4ee'; g.beginPath(); g.arc(x, y, r * 0.45, 0, 7); g.fill(); g.fillStyle = '#111'; g.font = `bold ${Math.round(r * 0.62)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(id), x, y + r * 0.04); }
  const sh = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05);
  sh.addColorStop(0, 'rgba(255,255,255,0.55)'); sh.addColorStop(0.35, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = sh; g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
