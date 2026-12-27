// Parties: ride the mountain with up to 10 friends. Every player connects out to a public message relay
// (MQTT over a secure WebSocket), so it works on phone networks and home Wi-Fi that block direct connections.
// The host's browser keeps the player list and picks the park; rider positions and tricks go straight from
// each player to everyone else through the relay. Adapted from Driftline's party system.

const MQTT_JS = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js';
// two independent public relays; the first letter of a party code says which one the party is on
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const brokers = () => window.__PARTY_BROKERS || BROKERS; // tests use a local relay
const TOPIC = code => `fonn/party/v1/${code}`;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I mix-ups when reading a code aloud
export const MAX_PLAYERS = 10;
export const PARTY_COLORS = ['#ff5a36', '#3aa0ff', '#5ee0b0', '#ffb020', '#c77dff', '#ff6fa8', '#9fd36a', '#6fe3ff', '#f4f1ea', '#ff9f43'];
const BEAT = 2500; // heartbeat interval (ms)
const LOST = 40000; // nothing heard for this long: the other side is gone
const FIND_WAIT = 8000; // no sign of the party at all within this time: wrong code
const HOST_WAIT = 180000; // the party exists but the host's game is away: keep asking this long
const STALE = 30 * 60000; // a party note older than this was left behind by a game that closed without saying so
export const NET_VERSION = 1; // everyone needs the same party version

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
  name: String(me.name || 'Rider').replace(/[<>]/g, '').trim().slice(0, 16) || 'Rider',
  equip: (me.equip && typeof me.equip === 'object') ? Object.fromEntries(Object.entries(me.equip).slice(0, 8).map(([k, v]) => [String(k).slice(0, 12), String(v).slice(0, 24)])) : {},
  skin: Math.max(0, Math.min(5, me.skin | 0)),
  who: me.who ? 1 : 0,
  score: Math.max(0, Math.min(1e9, +me.score || 0)),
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
    this.park = null;
    this.rideN = 0;
    this._seenRide = 0;
    this._join = null;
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
    const payload = gone ? '' : JSON.stringify({ t: 'info', v: NET_VERSION, host: (this.me || {}).name || '', n: this.players.length, at: Date.now(), from: this.myId });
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
    if (sub === 's' || sub === 'e') { // a rider position or a trick (from anyone)
      if (this.isHost) this.seen.set(m.from, Date.now());
      if (this.active) this._emit(sub === 's' ? 'state' : 'event', m.from, m);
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
        this._broadcast(this._lobbyMsg());
        if (++this._beats % 4 === 0) this._announce();
        const lost = LOST;
        for (const p of this.players.slice()) if (p.id !== this.myId && now - (this.seen.get(p.id) || now) > lost) this._dropGuest(p.id);
      } else {
        this._pub('h', { t: 'ping' }, 0);
        if (now - this.hostSeen > LOST) this._closed('Lost the connection to the host.');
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
    try { await this._sub(['h', 's', 'e']); } catch (e) { client.end(true); this._reset(); throw new PartyError('Could not create a party. Try again.'); }
    this.isHost = true;
    this.active = true;
    this.players = [{ ...clean(me), id: this.myId, host: true, color: 0 }];
    this.park = null;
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
        const msg = (why, host) => why === 'full' ? `That party is full (${MAX_PLAYERS} riders).`
          : why === 'busy' ? 'That party is busy. Try again in a moment.'
            : why === 'version' ? `${host || 'The host'} has a different version of Fönn. Both of you reload the page, then make a new party.`
              : why === 'away' ? `${host || 'The host'}'s game did not answer. Ask them to open Fönn, then press Join again.`
                : why === 'cancel' ? ''
                  : `No party found with the code ${code}. Check the code with the host. If it is right, the host's game may be an older version: both of you reload the page, then make a new party.`;
        this._join = {
          me: clean(me),
          info: m => {
            if (found) return;
            if (!m.at || Date.now() - m.at > STALE) return; // left behind by a closed game
            found = true;
            if ((m.v | 0) !== NET_VERSION) { this._join.fail('version', m.host); return; }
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
        this._sub(['i', 'a', `u/${this.myId}`, 's', 'e']).then(hello, () => this._join && this._join.fail('none'));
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
  _lobbyMsg() { return { t: 'lobby', players: this.players, park: this.park, rideN: this.rideN }; }

  _fromGuest(id, m) {
    if (!id) return;
    if (m.t === 'hello') {
      const known = this.player(id);
      if (known) { this._pub(`u/${id}`, { t: 'welcome' }); return; } // a repeated hello
      const deny = why => this._pub(`u/${id}`, { t: 'deny', why });
      if ((m.v | 0) !== NET_VERSION) return deny('version');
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
    }
  }

  _dropGuest(id) {
    const p = this.player(id);
    if (!p) return;
    this.players = this.players.filter(q => q.id !== id);
    this.seen.delete(id);
    this._broadcast({ t: 'left', id, name: p.name });
    this._emit('left', id, p.name);
    this._lobby();
  }

  _lobby() {
    if (this.isHost) { this._broadcast(this._lobbyMsg()); this._announce(); }
    this._emit('lobby');
  }

  /** host: take everyone to a park */
  ride(park) {
    if (!this.isHost) return;
    this.park = park;
    this.rideN++;
    this._seenRide = this.rideN;
    this._lobby();
    this._emit('ride', park, true);
  }

  // ------------------------------------------------------------ guest side
  _fromHost(m) {
    switch (m.t) {
      case 'lobby': {
        this.players = m.players || [];
        this.park = m.park || null;
        this.rideN = m.rideN | 0;
        if (!this.player(this.myId)) { this._closed('The host removed you from the party (connection lost).'); return; }
        this._emit('lobby');
        if (this.park && this.rideN !== this._seenRide) { this._seenRide = this.rideN; this._emit('ride', this.park, false); }
        break;
      }
      case 'left': if (m.id !== this.myId) this._emit('left', m.id, m.name); break;
      case 'close': this._closed('The host closed the party.'); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ both
  /** change this rider's look / name / score */
  updateMe(me) {
    if (!this.active) return;
    if (this.isHost) {
      const p = this.me;
      if (p) { Object.assign(p, clean({ ...p, ...me })); this._lobby(); }
    } else this._pub('h', { t: 'me', me });
  }

  /** this rider's position, several times a second */
  sendState(a) { if (this.active) this._pub('s', { t: 's', a }, 0); }

  /** a trick, a bail, a chat line: shown to everyone */
  sendEvent(e, qos = 0) { if (this.active) this._pub('e', { t: 'e', e }, qos); }
}
