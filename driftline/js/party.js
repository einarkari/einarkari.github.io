// Online party races between friends. Every player connects out to a public message relay (MQTT over a
// secure WebSocket), so it works on phone networks and home Wi-Fi that block direct connections between
// devices. The host's browser runs the party: it keeps the player list and scores the cup (one race on each
// of the three maps). Car positions go straight from each player to everyone else through the relay.

const MQTT_JS = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js';
// two independent public relays; the first letter of a party code says which one the party is on
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const brokers = () => window.__PARTY_BROKERS || BROKERS; // tests use a local relay
const TOPIC = code => `driftline/party/v2/${code}`;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I mix-ups when reading a code aloud
export const MAX_PLAYERS = 6;
export const POINTS = [10, 7, 5, 3, 2, 1];
export const CUP_TRACKS = [0, 1, 2];
export const PARTY_COLORS = ['#ff6b1a', '#1e88e5', '#22a447', '#d4a000', '#e53935', '#8e44ad'];
export const FINISH_WAIT = 60; // seconds the others get after the first driver finishes
export const NEXT_WAIT = 15; // seconds between races
const LOAD_WAIT = 25;
const BEAT = 2500; // heartbeat interval (ms)
const LOST = 30000; // nothing heard for this long: the other side is gone
const LOST_LOBBY = 120000; // waiting in the lobby, a phone may be away longer (sending the code, screen locked)
const FIND_WAIT = 8000; // no sign of the party at all within this time: wrong code
const HOST_WAIT = 180000; // the party exists but the host's game is away (app switched, screen locked): keep asking this long
const STALE = 30 * 60000; // a party note older than this was left behind by a game that closed without saying so
export const NET_VERSION = 3; // both players need the same party version

export class PartyError extends Error {}

let lib = null;
function loadMqtt() {
  if (!lib) {
    lib = new Promise((ok, fail) => {
      if (window.mqtt && window.mqtt.connect) { ok(window.mqtt); return; }
      const s = document.createElement('script');
      s.src = MQTT_JS;
      s.async = true;
      s.onload = () => (window.mqtt && window.mqtt.connect ? ok(window.mqtt) : fail(new Error('mqtt missing')));
      s.onerror = () => fail(new Error('mqtt failed to load'));
      document.head.appendChild(s);
    }).catch(() => { lib = null; throw new PartyError('Could not load the party service. Check your internet and try again.'); });
  }
  return lib;
}

const clean = me => ({
  name: String(me.name || 'Player').trim().slice(0, 16) || 'Player',
  car: Math.max(0, Math.min(9, me.car | 0)),
  paint: Math.max(0, Math.min(31, me.paint | 0)),
  stripes: !!me.stripes,
});

const rand = n => { let s = ''; for (let i = 0; i < n; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)]; return s; };
function newCode(broker, n) {
  for (;;) { const c = rand(5); if (ALPHA.indexOf(c[0]) % n === broker) return c; }
}
const brokerOf = code => ALPHA.indexOf(code[0]) % brokers().length;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function normCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); }

export class Party {
  constructor() {
    this.handlers = {};
    this._reset();
    // closing or reloading the tab: tell the others right away instead of letting them time out
    window.addEventListener('pagehide', e => { if (this.active && !e.persisted) this.leave(); });
    let hiddenAt = 0;
    const back = () => { if (hiddenAt) { const away = Date.now() - hiddenAt; hiddenAt = 0; this._resume(away); } };
    document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else back(); });
    window.addEventListener('pageshow', e => { if (e.persisted) { hiddenAt = hiddenAt || Date.now() - 5000; back(); } });
    window.addEventListener('online', () => this._resume(5000));
  }

  _reset() {
    if (this._beat) clearInterval(this._beat);
    this._beat = 0;
    this._beats = 0;
    this.url = '';
    this.topics = null;
    this.client = null;
    this.base = '';
    this.active = false;
    this.isHost = false;
    this.code = '';
    this.myId = '';
    this.seen = new Map(); // host: guest id -> last time heard
    this.hostSeen = 0;
    this.players = [];
    this.opts = { laps: 2, traffic: true, police: true, upgrades: true };
    this.inCup = false;
    this.cup = null; // host only: scoring
    this.lastState = new Map(); // host: latest progress of every driver (for unfinished drivers at the end of a race)
    this._join = null;
    this._lastRound = -1;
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

  // ------------------------------------------------------------ the relay
  async _connect(url, id = 'dl' + rand(12)) {
    const mqtt = await loadMqtt();
    return new Promise((ok, fail) => {
      let done = false;
      const client = mqtt.connect(url, { clientId: id, clean: true, connectTimeout: 9000, reconnectPeriod: 0, keepalive: 20, protocolVersion: 4 });
      const end = err => {
        if (done) return;
        done = true;
        clearTimeout(t);
        if (err) { try { client.end(true); } catch (e) { /* ignore */ } fail(err); } else ok(client);
      };
      const t = setTimeout(() => end(new Error('timeout')), 10000);
      client.once('connect', () => {
        client.options.reconnectPeriod = 1500; // from now on, reconnect by itself (phones dropping off Wi-Fi, apps switched)
        end(null);
      });
      client.once('error', e => end(e || new Error('error')));
      client.once('close', () => end(new Error('closed')));
    });
  }

  _use(client, code, url) {
    this.client = client;
    this.url = url;
    this.code = code;
    this.base = TOPIC(code);
    this.myId = client.options.clientId;
    client.on('message', (topic, payload) => {
      let m;
      try { m = JSON.parse(payload.toString()); } catch (e) { return; }
      if (!m || typeof m !== 'object' || m.from === this.myId) return;
      this._onMessage(topic.slice(this.base.length + 1), m);
    });
    client.on('reconnect', () => this._emit('net', 'reconnecting'));
    client.on('connect', () => {
      this._grace();
      if (this.isHost && this.active) { this._announce(); this._lobby(); }
      this._emit('net', 'ok');
    });
  }

  // after being away (app switched, screen locked, connection lost) nobody gets dropped right away:
  // everyone gets a fresh chance to be heard from
  _grace() {
    const now = Date.now();
    for (const id of this.seen.keys()) this.seen.set(id, now);
    this.hostSeen = now;
  }

  // back on the page after a while: phones often leave a dead connection behind that still looks open,
  // or none at all, so start a fresh one right away (same player id, same party)
  _resume(awayMs) {
    this._grace();
    if (this.client && awayMs >= 3000) this._fresh();
  }

  // heartbeat: not connected and the library is not trying either: start a fresh connection
  _revive() {
    const c = this.client;
    if (c && !c.connected && !c.reconnecting) this._fresh();
  }

  async _fresh() {
    if (this._freshing || !this.client || !this.url) return;
    this._freshing = true;
    const old = this.client, code = this.code, url = this.url, id = this.myId;
    old.removeAllListeners('message');
    old.removeAllListeners('connect');
    old.removeAllListeners('reconnect');
    old.options.reconnectPeriod = 0;
    try { old.end(true); } catch (e) { /* already gone */ }
    this._emit('net', 'reconnecting');
    let client = null;
    try { client = await this._connect(url, id); } catch (e) { /* the heartbeat tries again */ }
    this._freshing = false;
    if (!client) return;
    if (this.client !== old || this.code !== code) { client.end(true); return; } // left the party meanwhile
    this._use(client, code, url);
    try { await this._sub(this.topics || []); } catch (e) { /* resubscribes when it reconnects */ }
    this._grace();
    if (this.isHost && this.active) { this._announce(); this._lobby(); }
    if (this._join) this._pub('h', { t: 'hello', v: NET_VERSION, me: this._join.me }); // still joining: ask again now
    this._emit('net', 'ok');
  }

  // the host keeps a note on the relay saying the party exists. The relay hands it to anyone who joins later,
  // so a friend can tell a wrong code from a host whose game is away for a moment.
  _announce(gone = false) {
    if (!this.client || !this.isHost) return;
    const payload = gone ? '' : JSON.stringify({ t: 'info', v: NET_VERSION, host: (this.me || {}).name || '', n: this.players.length, inCup: this.inCup, at: Date.now(), from: this.myId });
    try { this.client.publish(`${this.base}/i`, payload, { qos: 1, retain: true }); } catch (e) { /* offline */ }
  }

  _sub(topics) {
    this.topics = topics;
    return new Promise((ok, fail) => this.client.subscribe(topics.map(t => `${this.base}/${t}`), { qos: 1 }, e => (e ? fail(e) : ok())));
  }

  _pub(topic, m, qos = 1) {
    if (!this.client) return;
    m.from = this.myId;
    try { this.client.publish(`${this.base}/${topic}`, JSON.stringify(m), { qos }); } catch (e) { /* offline: dropped */ }
  }

  _broadcast(m) { this._pub('a', m); }

  _onMessage(sub, m) {
    if (sub === 's') { // a car position (from anyone)
      if (this.isHost) { this.seen.set(m.from, Date.now()); this._track(m.from, m); }
      if (this.active) this._emit('state', m.from, m);
      return;
    }
    if (this.isHost) { if (sub === 'h') this._fromGuest(m.from, m); return; }
    if (sub === 'i') { if (this._join && m.t === 'info') this._join.info(m); return; }
    if (sub === 'a' || sub === `u/${this.myId}`) {
      if (this._join) {
        if (m.t === 'welcome') this._join.ok();
        else if (m.t === 'deny') this._join.fail(m.why);
        if (sub !== 'a') return;
      }
      if (!this.active) return;
      this.hostSeen = Date.now();
      this._fromHost(m);
    }
  }

  _startBeat() {
    this._beat = setInterval(() => {
      const now = Date.now();
      this._revive();
      if (this.isHost) {
        this._broadcast({ t: 'lobby', players: this.players, opts: this.opts, inCup: this.inCup });
        if (++this._beats % 4 === 0) this._announce();
        const lost = this.inCup ? LOST : LOST_LOBBY;
        for (const p of this.players.slice()) if (p.id !== this.myId && now - (this.seen.get(p.id) || now) > lost) this._dropGuest(p.id);
      } else {
        this._pub('h', { t: 'ping' }, 0);
        if (now - this.hostSeen > (this.inCup ? LOST : LOST_LOBBY)) this._closed('Lost the connection to the host.');
      }
    }, BEAT);
  }

  /** start a new party; this browser becomes the host */
  async create(me) {
    const list = brokers();
    let client = null, bi = 0;
    const first = Math.floor(Math.random() * list.length); // spread parties over both relays
    for (let k = 0; k < list.length && !client; k++) {
      bi = (first + k) % list.length;
      try { client = await this._connect(list[bi]); } catch (e) { /* try the other relay */ }
    }
    if (!client) throw new PartyError('Could not reach the party service. Check your internet and try again.');
    this._use(client, newCode(bi, list.length), list[bi]);
    try { await this._sub(['h', 's']); } catch (e) { client.end(true); this._reset(); throw new PartyError('Could not create a party. Try again.'); }
    this.isHost = true;
    this.active = true;
    this.players = [{ ...clean(me), id: this.myId, host: true, color: 0 }];
    this._announce();
    this._startBeat();
    this._lobby();
  }

  /** join a friend's party by its code. onStatus('found', hostName) is called once the party is seen. */
  async join(code, me, onStatus = () => {}) {
    code = normCode(code);
    if (code.length !== 5 || ALPHA.indexOf(code[0]) < 0) throw new PartyError('A party code has 5 letters and numbers.');
    let client;
    try { client = await this._connect(brokers()[brokerOf(code)]); } catch (e) {
      throw new PartyError('Could not reach the party service. Check your internet and try again.');
    }
    this._use(client, code, brokers()[brokerOf(code)]);
    try {
      await new Promise((ok, fail) => {
        const hello = () => this._pub('h', { t: 'hello', v: NET_VERSION, me: clean(me) });
        const iv = setInterval(hello, 2000);
        let t = setTimeout(() => this._join && this._join.fail('none'), FIND_WAIT);
        let found = false;
        const msg = (why, host) => why === 'full' ? `That party is full (${MAX_PLAYERS} drivers).`
          : why === 'busy' ? 'That party is in the middle of a cup. Join when their three races are over.'
            : why === 'version' ? `${host || 'The host'} has a different version of Driftline. Both of you reload the page (close the tab and open einarkari.com/driftline again), then make a new party.`
              : why === 'away' ? `${host || 'The host'}'s game did not answer. Ask them to open Driftline on the party screen, then press Join again.`
                : why === 'cancel' ? ''
                  : `No party found with the code ${code}. Check the code with the host. If it is right, the host's game may be an older version: both of you reload the page, then make a new party.`;
        this._join = {
          me: clean(me),
          info: m => {
            if (found) return;
            if (!m.at || Date.now() - m.at > STALE) return; // left behind by a closed game
            found = true;
            if ((m.v | 0) !== NET_VERSION) { this._join.fail('version', m.host); return; }
            if (m.inCup) { this._join.fail('busy'); return; }
            clearTimeout(t);
            t = setTimeout(() => this._join && this._join.fail('away', m.host), HOST_WAIT);
            onStatus('found', m.host || '');
          },
          ok: () => { clearInterval(iv); clearTimeout(t); this._join = null; ok(); },
          fail: (why, host) => {
            clearInterval(iv); clearTimeout(t); this._join = null;
            fail(new PartyError(msg(why, host)));
          },
        };
        this._sub(['i', 'a', `u/${this.myId}`, 's']).then(hello, () => this._join && this._join.fail('none'));
      });
    } catch (e) {
      try { client.end(true); } catch (x) { /* ignore */ }
      this._reset();
      throw e instanceof PartyError ? e : new PartyError('Could not join that party. Try again.');
    }
    this.active = true;
    this.hostSeen = Date.now();
    this._startBeat();
  }

  /** stop trying to join */
  cancelJoin() { if (this._join) this._join.fail('cancel'); }

  /** leave (as a guest) or close (as the host) the party */
  leave() {
    if (!this.client) return;
    const client = this.client;
    if (this.isHost) {
      this._broadcast({ t: 'close' });
      this._announce(true);
      if (this.cup) for (const k of ['loadTimer', 'finTimer', 'nextTimer']) clearTimeout(this.cup[k]);
    } else this._pub('h', { t: 'bye' });
    this._reset();
    setTimeout(() => { try { client.end(); } catch (e) { /* ignore */ } }, 400);
    this._emit('lobby');
  }

  _closed(why) {
    if (!this.active) return;
    const client = this.client;
    this._reset();
    try { client && client.end(true); } catch (e) { /* ignore */ }
    this._emit('closed', why);
  }

  // ------------------------------------------------------------ host side
  _fromGuest(id, m) {
    if (!id) return;
    if (m.t === 'hello') {
      const known = this.player(id);
      if (known) { this._pub(`u/${id}`, { t: 'welcome' }); return; } // a repeated hello
      const deny = why => this._pub(`u/${id}`, { t: 'deny', why });
      if ((m.v | 0) !== NET_VERSION) return deny('version');
      if (this.inCup) return deny('busy');
      if (this.players.length >= MAX_PLAYERS) return deny('full');
      const used = new Set(this.players.map(p => p.color));
      let color = 0;
      while (used.has(color)) color++;
      this.players.push({ ...clean(m.me || {}), id, host: false, color });
      this.seen.set(id, Date.now());
      this._pub(`u/${id}`, { t: 'welcome' });
      this._lobby();
      this._emit('joined', this.player(id));
      return;
    }
    if (!this.player(id)) return;
    this.seen.set(id, Date.now());
    if (m.t === 'bye') { this._dropGuest(id); return; }
    if (m.t === 'me') {
      const p = this.player(id);
      Object.assign(p, clean({ ...p, ...m.me }));
      this._lobby();
      return;
    }
    if (m.t === 'loaded' || m.t === 'fin') this._cupMsg(id, m);
  }

  _dropGuest(id) {
    const p = this.player(id);
    if (!p) return;
    this.players = this.players.filter(q => q.id !== id);
    this.seen.delete(id);
    this.lastState.delete(id);
    this._broadcast({ t: 'left', id, name: p.name });
    this._emit('left', id, p.name);
    if (this.inCup) {
      if (this.players.length < 2) this._cancelCup('Everyone else left the party, so the cup was stopped.');
      else this._checkRound();
    }
    this._lobby();
  }

  _lobby() {
    if (this.isHost) { this._broadcast({ t: 'lobby', players: this.players, opts: this.opts, inCup: this.inCup }); this._announce(); }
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
      case 'lobby': {
        this.players = m.players || [];
        this.opts = m.opts || this.opts;
        this.inCup = !!m.inCup;
        if (!this.player(this.myId)) { this._closed('The host removed you from the party (connection lost).'); return; }
        this._emit('lobby');
        break;
      }
      case 'round': if (m.r === this._lastRound) return; this._lastRound = m.r; this.inCup = true; this._emit('round', m); break;
      case 'go': this._emit('go', m); break;
      case 'clock': this._emit('clock', m); break;
      case 'roundEnd': if (m.last) this.inCup = false; this._emit('roundEnd', m); break;
      case 'cancel': this.inCup = false; this._emit('cancel', m.why); break;
      case 'left': if (m.id !== this.myId) this._emit('left', m.id, m.name); break;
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
    } else this._pub('h', { t: 'me', me });
  }

  /** this car's position and speed, several times a second during a race */
  sendState(a) {
    if (!this.active) return;
    const m = { t: 's', a };
    if (this.isHost) this._track(this.myId, m);
    this._pub('s', m, 0);
  }

  loaded(r) { this._mine({ t: 'loaded', r }); }
  finished(r, time) { this._mine({ t: 'fin', r, time }); }
  _mine(m) { if (this.isHost) this._cupMsg(this.myId, m); else this._pub('h', m); }

  _track(id, m) { const a = m.a; if (Array.isArray(a)) this.lastState.set(id, { r: a[15], prog: a[7] }); }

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
