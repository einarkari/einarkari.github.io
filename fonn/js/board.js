// The leaderboard: every signed-in rider's best run on each slope, kept in Firestore as
// fonnBoard/{slope}/runs/{rider}. The rules that guard it are in fonn/firebase/firestore.rules.
const FRESH = 30000; // ms before a list is fetched again

export class Board {
  constructor(account) { this.account = account; this.cache = new Map(); }
  /** false while there is no Firebase project behind the game */
  get online() { return !!this.account.fb; }
  _runs(park) { const { fs, db } = this.account.fb; return fs.collection(db, 'fonnBoard', park, 'runs'); }

  /** the ten best runs on a slope: [{ uid, name, score, trick }] */
  top(park) {
    const c = this.cache.get(park);
    if (c && performance.now() - c.t < FRESH) return c.p;
    const { fs } = this.account.fb;
    const p = fs.getDocsFromServer(fs.query(this._runs(park), fs.orderBy('score', 'desc'), fs.limit(10)))
      .then(s => s.docs.map(d => ({ uid: d.id, ...d.data() })));
    this.cache.set(park, { t: performance.now(), p });
    p.catch(() => this.cache.delete(park));
    return p;
  }
  /** where a score stands on a slope, 1 = the best */
  async rank(park, score) {
    const { fs } = this.account.fb;
    const s = await fs.getCountFromServer(fs.query(this._runs(park), fs.where('score', '>', score)));
    return s.data().count + 1;
  }
  /** put a run on the board if it beats the rider's own (or they changed their name) */
  async submit(park, score, trick) {
    const a = this.account;
    if (!this.online || !a.user || !a.user.cloud || !a.named || !(score > 0)) return false;
    const { fs } = a.fb, ref = fs.doc(this._runs(park), a.user.uid), name = a.user.name;
    const old = await fs.getDoc(ref);
    if (old.exists()) {
      const o = old.data();
      if (o.score > score || (o.score === score && o.name === name)) {
        if (o.name === name) return false;
        score = o.score; trick = o.trick;
      }
    }
    await fs.setDoc(ref, { name, score: Math.round(score), trick: String(trick || '').slice(0, 60), at: fs.serverTimestamp() });
    this.cache.delete(park);
    return true;
  }
}
