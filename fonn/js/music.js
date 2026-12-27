// The playlist: six drum and bass songs made for Fönn, one streaming <audio> element that goes through the
// game's own mixer (iPads ignore the volume of an <audio> element, so the level has to be set there).
export const TRACKS = [
  { id: 'powder-day', title: 'Powder Day' },
  { id: 'full-send', title: 'Full Send' },
  { id: 'northern-lights', title: 'Northern Lights' },
  { id: 'side-hit', title: 'Side Hit' },
  { id: 'summit-sunrise', title: 'Summit Sunrise' },
  { id: 'last-chair', title: 'Last Chair' },
];

export class Playlist {
  constructor() {
    this.i = Math.floor(Math.random() * TRACKS.length);
    this.on = false;
    this.fails = 0;
    this.listeners = [];
    const el = this.el = new Audio();
    el.preload = 'none';
    el.addEventListener('ended', () => this.next());
    el.addEventListener('playing', () => { this.fails = 0; });
    // a song that won't load is skipped; if none of them load, stay quiet
    el.addEventListener('error', () => { if (el.getAttribute('src') && ++this.fails < TRACKS.length) this.next(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) el.pause(); else this._play(); });
    // stopped from outside the game (a phone call, a headset button): carry on at the next tap
    el.addEventListener('pause', () => { if (this.on && !document.hidden && !el.ended) this.refused = true; });
    // browsers only start music after a tap or a key: try again on the next one if it was refused
    const retry = () => { if (this.refused) this._play(); };
    addEventListener('pointerup', retry); addEventListener('keydown', retry);
  }
  get track() { return TRACKS[this.i]; }
  onChange(fn) { this.listeners.push(fn); }
  _emit() { for (const fn of this.listeners) fn(); }

  /** route the songs into the mixer */
  connect(ctx, out) { ctx.createMediaElementSource(this.el).connect(out); this.ready = true; }

  set(on) {
    if (on === this.on) return;
    this.on = on;
    if (on) { this.fails = 0; this._play(); } else this.el.pause();
    this._emit();
  }
  next() { this._go(this.i + 1); }
  /** back to the start of the song, or to the one before if it only just began */
  prev() { if (this.el.currentTime > 4) this.el.currentTime = 0; else this._go(this.i - 1); }
  _go(i) {
    this.i = (i + TRACKS.length) % TRACKS.length;
    this._load();
    this._play();
    this._emit();
  }
  _load() { this.el.src = `audio/${this.track.id}.mp3?v=18`; }
  _play() {
    if (!this.on || !this.ready || document.hidden) return;
    if (!this.el.getAttribute('src')) this._load();
    this.refused = false;
    const p = this.el.play();
    if (p) p.catch(e => { if (e.name === 'NotAllowedError') this.refused = true; });
  }
}
