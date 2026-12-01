// Online party races between friends. Browsers connect to each other directly (WebRTC through PeerJS);
// the free PeerJS cloud server only introduces them. The host's browser runs the party: it keeps the
// player list, passes car positions between guests and scores the cup (one race on each of the three maps).

const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const PREFIX = 'driftline-party-';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I mix-ups when reading a code aloud
export const MAX_PLAYERS = 6;
export const POINTS = [10, 7, 5, 3, 2, 1];
export const CUP_TRACKS = [0, 1, 2];
export const PARTY_COLORS = ['#ff6b1a', '#1e88e5', '#22a447', '#d4a000', '#e53935', '#8e44ad'];
export const FINISH_WAIT = 60; // seconds the others get after the first driver finishes
export const NEXT_WAIT = 15; // seconds between races
const LOAD_WAIT = 25;

export class PartyError extends Error {}

let peerLib = null;
function loadPeer() {
  if (!peerLib) {
    peerLib = new Promise((ok, fail) => {
      if (window.peerjs) { ok(window.peerjs); return; }
      const s = document.createElement('script');
      s.src = PEERJS;
      s.async = true;
      s.onload = () => (window.peerjs ? ok(window.peerjs) : fail(new Error('peerjs missing')));
      s.onerror = () => fail(new Error('peerjs failed to load'));
      document.head.appendChild(s);
    }).catch(e => { peerLib = null; throw new PartyError('Could not reach the party service. Check your internet and try again.'); });
  }
  return peerLib;
}

const clean = me => ({
  name: String(me.name || 'Player').trim().slice(0, 16) || 'Player',
  car: Math.max(0, Math.min(9, me.car | 0)),
  paint: Math.max(0, Math.min(31, me.paint | 0)),
  stripes: !!me.stripes,
});

function newCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)];
  return s;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function normCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); }

export class Party {
  constructor() {
    this.handlers = {};
    this._reset();
  }

  _reset() {
    this.peer = null;
    this.active = false;
    this.isHost = false;
    this.code = '';
    this.myId = '';
    this.conns = new Map(); // host: guest id -> connection
    this.hostConn = null; // guest: connection to the host
    this.players = [];
    this.opts = { laps: 2, traffic: true, police: true, upgrades: true };
    this.inCup = false;
    this.cup = null; // host only: scoring
    this.lastState = new Map(); // host: latest progress of every driver (for unfinished drivers at the end of a race)
  }

  on(type, fn) { (this.handlers[type] ||= []).push(fn); }
  _emit(type, ...args) { for (const fn of this.handlers[type] || []) { try { fn(...args); } catch (e) { console.error(e); } } }

  get me() { return this.players.find(p => p.id === this.myId) || null; }
  player(id) { return this.players.find(p => p.id === id) || null; }
  inviteLink() {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    u.searchParams.set('party', this.code);
    return u.toString();
  }

  // ------------------------------------------------------------ connecting
  _peerOpts() { return window.__PEER_OPTS || {}; } // tests point this at a local PeerServer

  async _open(id) {
    const { Peer } = await loadPeer();
    return new Promise((ok, fail) => {
      let done = false;
      const peer = id ? new Peer(id, this._peerOpts()) : new Peer(this._peerOpts());
      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        if (err) { peer.destroy(); fail(err); } else ok(peer);
      };
      const t = setTimeout(() => finish(new PartyError('The party service did not answer. Check your internet and try again.')), 15000);
      peer.on('open', () => finish(null));
      peer.on('error', e => finish(e));
    });
  }

  _watchPeer() {
    const peer = this.peer;
    // losing the introduction server doesn't drop friends already connected, but new friends can't join
    peer.on('disconnected', () => { setTimeout(() => { if (this.peer === peer && !peer.destroyed) peer.reconnect(); }, 1500); });
    peer.on('error', e => { if (e && e.type !== 'peer-unavailable') console.warn('Driftline party:', e.type || e); });
  }

  /** start a new party; this browser becomes the host */
  async create(me) {
    let peer = null, code = '';
    for (let i = 0; i < 5 && !peer; i++) {
      code = newCode();
      try { peer = await this._open(PREFIX + code); } catch (e) {
        if (e && e.type === 'unavailable-id') continue; // code taken: pick another
        throw e instanceof PartyError ? e : new PartyError('Could not create a party. Check your internet and try again.');
      }
    }
    if (!peer) throw new PartyError('Could not create a party. Try again.');
    this.peer = peer;
    this.code = code;
    this.myId = peer.id;
    this.isHost = true;
    this.active = true;
    this.players = [{ ...clean(me), id: peer.id, host: true, color: 0 }];
    peer.on('connection', c => this._onGuest(c));
    this._watchPeer();
    this._lobby();
  }

  /** join a friend's party by its code */
  async join(code, me) {
    code = normCode(code);
    if (code.length !== 5) throw new PartyError('A party code has 5 letters and numbers.');
    let peer;
    try { peer = await this._open(null); } catch (e) {
      throw e instanceof PartyError ? e : new PartyError('Could not reach the party service. Check your internet and try again.');
    }
    this.peer = peer;
    try {
      await new Promise((ok, fail) => {
        let done = false;
        const end = err => { if (done) return; done = true; clearTimeout(t); if (err) fail(err); else ok(); };
        const t = setTimeout(() => end(new PartyError('Could not connect to that party. Check the code. If it is right, one of you may be on a network that blocks game connections; try another Wi-Fi.')), 15000);
        peer.on('error', e => { if (e && e.type === 'peer-unavailable') end(new PartyError(`There is no party with the code ${code}. Check it and try again.`)); });
        const conn = peer.connect(PREFIX + code, { reliable: true });
        conn.on('open', () => conn.send({ t: 'hello', me: clean(me) }));
        conn.on('data', m => {
          if (!m || typeof m !== 'object') return;
          if (m.t === 'deny') end(new PartyError(m.why === 'full' ? `That party is full (${MAX_PLAYERS} drivers).` : 'That party is in the middle of a cup. Join when their three races are over.'));
          else if (m.t === 'welcome') {
            this.hostConn = conn;
            this.myId = peer.id;
            this.code = code;
            this.active = true;
            end(null);
          } else if (this.hostConn === conn) this._fromHost(m);
        });
        conn.on('close', () => {
          if (this.hostConn === conn) this._closed('The host closed the party.');
          else end(new PartyError('That party did not let you in. Try again.'));
        });
        conn.on('error', () => {});
      });
    } catch (e) {
      peer.destroy();
      this._reset();
      throw e;
    }
    this._watchPeer();
  }

  /** leave (as a guest) or close (as the host) the party */
  leave() {
    if (!this.active && !this.peer) return;
    const peer = this.peer;
    if (this.isHost) {
      this._broadcast({ t: 'close' });
      if (this.cup) for (const k of ['loadTimer', 'finTimer', 'nextTimer']) clearTimeout(this.cup[k]);
    } else if (this.hostConn) {
      try { this.hostConn.send({ t: 'bye' }); } catch (e) { /* ignore */ }
    }
    this._reset();
    setTimeout(() => { try { peer && peer.destroy(); } catch (e) { /* ignore */ } }, 300);
    this._emit('lobby');
  }

  _closed(why) {
    if (!this.active) return;
    const peer = this.peer;
    this._reset();
    try { peer && peer.destroy(); } catch (e) { /* ignore */ }
    this._emit('closed', why);
  }

  // ------------------------------------------------------------ host side
  _onGuest(conn) {
    conn.on('data', m => this._fromGuest(conn, m));
    conn.on('close', () => this._dropGuest(conn.peer));
    conn.on('error', () => {});
  }

  _fromGuest(conn, m) {
    if (!m || typeof m !== 'object') return;
    const id = conn.peer;
    if (m.t === 'hello') {
      if (this.conns.has(id)) return;
      const deny = why => { try { conn.send({ t: 'deny', why }); } catch (e) { /* ignore */ } setTimeout(() => conn.close(), 600); };
      if (this.inCup) return deny('busy');
      if (this.players.length >= MAX_PLAYERS) return deny('full');
      const used = new Set(this.players.map(p => p.color));
      let color = 0;
      while (used.has(color)) color++;
      this.conns.set(id, conn);
      this.players.push({ ...clean(m.me || {}), id, host: false, color });
      conn.send({ t: 'welcome', id });
      this._lobby();
      this._emit('joined', this.player(id));
      return;
    }
    if (!this.conns.has(id)) return;
    if (m.t === 'bye') { conn.close(); this._dropGuest(id); return; }
    if (m.t === 'me') {
      const p = this.player(id);
      if (p) { Object.assign(p, clean({ ...p, ...m.me })); this._lobby(); }
      return;
    }
    if (m.t === 's') {
      m.from = id;
      this._track(id, m);
      for (const [gid, c] of this.conns) if (gid !== id) this._send(c, m);
      this._emit('state', id, m);
      return;
    }
    if (m.t === 'loaded' || m.t === 'fin') this._cupMsg(id, m);
  }

  _dropGuest(id) {
    if (!this.conns.has(id) && !this.player(id)) return;
    const p = this.player(id);
    this.conns.delete(id);
    this.players = this.players.filter(q => q.id !== id);
    this.lastState.delete(id);
    this._broadcast({ t: 'left', id, name: p ? p.name : '' });
    this._emit('left', id, p ? p.name : '');
    if (this.inCup) {
      if (this.players.length < 2) this._cancelCup('Everyone else left the party, so the cup was stopped.');
      else this._checkRound();
    }
    this._lobby();
  }

  _send(conn, m) { try { if (conn.open) conn.send(m); } catch (e) { /* a guest that just dropped */ } }
  _broadcast(m) { for (const c of this.conns.values()) this._send(c, m); }

  _lobby() {
    if (this.isHost) this._broadcast({ t: 'lobby', players: this.players, opts: this.opts, inCup: this.inCup });
    this._emit('lobby');
  }

  setOpts(o) {
    if (!this.isHost || this.inCup) return;
    Object.assign(this.opts, o);
    this.opts.laps = Math.max(1, Math.min(3, this.opts.laps | 0));
    this._lobby();
  }

  // ------------------------------------------------------------ guest side
  _fromHost(m) {
    switch (m.t) {
      case 'lobby': this.players = m.players || []; this.opts = m.opts || this.opts; this.inCup = !!m.inCup; this._emit('lobby'); break;
      case 'round': this.inCup = true; this._emit('round', m); break;
      case 'go': this._emit('go', m); break;
      case 's': this._emit('state', m.from, m); break;
      case 'clock': this._emit('clock', m); break;
      case 'roundEnd': if (m.last) this.inCup = false; this._emit('roundEnd', m); break;
      case 'cancel': this.inCup = false; this._emit('cancel', m.why); break;
      case 'left': this._emit('left', m.id, m.name); break;
      case 'close': this._closed('The host closed the party.'); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ both
  /** change this driver's car / paint / name */
  updateMe(me) {
    if (!this.active) return;
    if (this.isHost) {
      const p = this.me;
      if (p) { Object.assign(p, clean({ ...p, ...me })); this._lobby(); }
    } else this._send(this.hostConn, { t: 'me', me });
  }

  /** this car's position and speed, several times a second during a race */
  sendState(a) {
    if (!this.active) return;
    const m = { t: 's', a };
    if (this.isHost) { m.from = this.myId; this._track(this.myId, m); this._broadcast(m); } else this._send(this.hostConn, m);
  }

  loaded(r) { this._mine({ t: 'loaded', r }); }
  finished(r, time) { this._mine({ t: 'fin', r, time }); }
  _mine(m) { if (this.isHost) this._cupMsg(this.myId, m); else if (this.hostConn) this._send(this.hostConn, m); }

  _track(id, m) { const a = m.a; if (a) this.lastState.set(id, { r: a[15], prog: a[7] }); }

  // ------------------------------------------------------------ the cup (host only)
  startCup() {
    if (!this.isHost || this.inCup || this.players.length < 2) return false;
    const ids = this.players.map(p => p.id);
    this.cup = { round: -1, points: {}, wins: {}, places: {}, names: {} };
    for (const p of this.players) { this.cup.points[p.id] = 0; this.cup.wins[p.id] = 0; this.cup.places[p.id] = []; this.cup.names[p.id] = p.name; }
    this.cup.ids = ids;
    this.inCup = true;
    this._lobby();
    this.nextRound();
    return true;
  }

  /** start the next race of the cup (also used by the host's "start now" button between races) */
  nextRound() {
    const c = this.cup;
    if (!this.isHost || !c || !this.inCup) return;
    if (c.round >= 0 && !c.ended) return; // a race is still running
    if (c.round >= CUP_TRACKS.length - 1) return;
    clearTimeout(c.nextTimer);
    c.round++;
    const ids = this.players.map(p => p.id);
    // first race: random grid; then the cup leader starts at the back
    const grid = c.round === 0 ? shuffle(ids.slice()) : ids.slice().sort((a, b) => (c.points[a] - c.points[b]) || (Math.random() - 0.5));
    c.loaded = new Set();
    c.fin = new Map();
    c.go = false;
    c.ended = false;
    for (const id of ids) this.lastState.set(id, { r: c.round, prog: -1e9 });
    const msg = { t: 'round', r: c.round, track: CUP_TRACKS[c.round], laps: this.opts.laps, opts: { ...this.opts }, grid, players: this.players.map(p => ({ ...p })) };
    this._broadcast(msg);
    c.loadTimer = setTimeout(() => this._go(), LOAD_WAIT * 1000);
    this._emit('round', msg);
  }

  _cupMsg(id, m) {
    const c = this.cup;
    if (!c || !this.inCup || m.r !== c.round || c.ended) return;
    if (m.t === 'loaded') {
      c.loaded.add(id);
      if (this.players.every(p => c.loaded.has(p.id))) this._go();
    } else if (m.t === 'fin' && !c.fin.has(id)) {
      c.fin.set(id, +m.time || 0);
      if (c.fin.size === 1 && this.players.length > 1) {
        c.finTimer = setTimeout(() => this._endRound(), FINISH_WAIT * 1000);
        const clock = { t: 'clock', r: c.round, left: FINISH_WAIT, by: id };
        this._broadcast(clock);
        this._emit('clock', clock);
      }
      this._checkRound();
    }
  }

  _checkRound() {
    const c = this.cup;
    if (!c || c.ended) return;
    if (!c.go) { if (this.players.every(p => c.loaded.has(p.id))) this._go(); return; }
    if (this.players.every(p => c.fin.has(p.id))) this._endRound();
  }

  _go() {
    const c = this.cup;
    if (!c || c.go || c.ended) return;
    c.go = true;
    clearTimeout(c.loadTimer);
    const m = { t: 'go', r: c.round };
    this._broadcast(m);
    this._emit('go', m);
  }

  _endRound() {
    const c = this.cup;
    if (!c || c.ended) return;
    c.ended = true;
    clearTimeout(c.finTimer);
    clearTimeout(c.loadTimer);
    const ids = this.players.map(p => p.id);
    const prog = id => { const s = this.lastState.get(id); return s && s.r === c.round ? s.prog : -1e9; };
    const done = ids.filter(id => c.fin.has(id)).sort((a, b) => c.fin.get(a) - c.fin.get(b));
    const rest = ids.filter(id => !c.fin.has(id)).sort((a, b) => prog(b) - prog(a));
    const order = [...done, ...rest].map((id, i) => ({ id, name: this.player(id).name, time: c.fin.has(id) ? c.fin.get(id) : null, pts: POINTS[i] ?? 0 }));
    order.forEach((o, i) => {
      c.points[o.id] = (c.points[o.id] || 0) + o.pts;
      (c.places[o.id] ||= []).push(i + 1);
      c.names[o.id] = o.name;
    });
    if (order[0]) c.wins[order[0].id] = (c.wins[order[0].id] || 0) + 1;
    const last = c.round >= CUP_TRACKS.length - 1;
    const msg = { t: 'roundEnd', r: c.round, order, standings: this._standings(), last, next: last ? null : CUP_TRACKS[c.round + 1], nextIn: last ? 0 : NEXT_WAIT };
    if (last) this.inCup = false;
    else c.nextTimer = setTimeout(() => this.nextRound(), NEXT_WAIT * 1000);
    this._broadcast(msg);
    this._emit('roundEnd', msg);
    if (last) this._lobby();
  }

  /** cup table: points, then race wins, then the better place in the latest race */
  _standings() {
    const c = this.cup;
    const ids = this.players.map(p => p.id);
    const lastPlace = id => { const pl = c.places[id] || []; return pl.length ? pl[pl.length - 1] : 99; };
    ids.sort((a, b) => (c.points[b] - c.points[a]) || (c.wins[b] - c.wins[a]) || (lastPlace(a) - lastPlace(b)));
    return ids.map(id => ({ id, name: c.names[id] || this.player(id)?.name || '?', pts: c.points[id] || 0, wins: c.wins[id] || 0, places: c.places[id] || [] }));
  }

  _cancelCup(why) {
    const c = this.cup;
    if (c) for (const k of ['loadTimer', 'finTimer', 'nextTimer']) clearTimeout(c[k]);
    this.cup = null;
    this.inCup = false;
    this._broadcast({ t: 'cancel', why });
    this._emit('cancel', why);
  }
}
