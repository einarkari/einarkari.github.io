// Signing in. With a Firebase config (firebase-config.js) riders get real accounts with cloud saves.
// Without one, signing in creates a rider profile on this device: a name and a private id, which is what
// parties need to tell friends apart.
import { FIREBASE_CONFIG } from './firebase-config.js?v=17';

const SDK = 'https://www.gstatic.com/firebasejs/12.19.0/';
const LOCAL = 'fonn.account.v1';
const ERRORS = {
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/email-already-in-use': 'There’s already an account with that email. Try signing in.',
  'auth/weak-password': 'Use a password with at least 6 characters.',
  'auth/missing-password': 'Type your password.',
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this page and try again.',
  'unavailable': 'No connection. Check your internet and try again.',
};

export function cleanName(s) { return String(s || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16); }

export class Account {
  constructor() {
    this.cloud = !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey);
    this.fb = null;
    this.user = null; // { uid, name, cloud }
    this.listeners = [];
    this.named = false;  // cloud riders: has picked the rider name others see
    this.synced = false; // cloud riders: the saved game has been fetched, so it is safe to write over it
    if (!this.cloud) {
      try { const u = JSON.parse(localStorage.getItem(LOCAL) || 'null'); if (u && u.uid && u.name) this.user = { ...u, cloud: false }; } catch (e) { /* none */ }
    }
  }
  get signedIn() { return !!this.user; }
  /** what others see: never the Google name of someone who hasn't picked a rider name yet */
  get name() { return !this.user ? 'Guest' : this.user.cloud && !this.named ? 'Rider' : this.user.name; }
  onChange(fn) { this.listeners.push(fn); }
  _emit() { for (const fn of this.listeners) fn(this.user); }
  errorText(e) { return (e && ERRORS[e.code]) || (e && e.message && !e.code ? e.message : 'Something went wrong. Please try again.'); }

  async init() {
    if (!this.cloud) return;
    try {
      const [app, auth, fs] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')]);
      const a = app.initializeApp(FIREBASE_CONFIG);
      this.fb = { auth, fs, A: auth.getAuth(a), db: fs.getFirestore(a) };
      if (FIREBASE_CONFIG.emulator) { auth.connectAuthEmulator(this.fb.A, 'http://127.0.0.1:9099', { disableWarnings: true }); fs.connectFirestoreEmulator(this.fb.db, '127.0.0.1', 8080); } // local tests
      await new Promise(res => {
        let first = true;
        auth.onAuthStateChanged(this.fb.A, u => {
          if (!u || !this.user || this.user.uid !== u.uid) { this.named = this.synced = false; this._data = null; }
          // a Google name is a real name: it is only a stand-in until the rider picks one (see named)
          this.user = u ? { uid: u.uid, name: cleanName(u.displayName) || 'Rider', cloud: true } : null;
          if (first) { first = false; res(); }
          this._emit();
        });
      });
    } catch (e) {
      console.warn('Fönn cloud accounts unavailable', e);
      this.cloud = false;
    }
  }

  /** device profile (no Firebase): just a name */
  signInLocal(name) {
    name = cleanName(name);
    if (name.length < 2) throw new Error('Pick a rider name with at least 2 letters.');
    const uid = (this.user && this.user.uid) || 'r' + Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
    this.user = { uid, name, cloud: false };
    try { localStorage.setItem(LOCAL, JSON.stringify({ uid, name })); } catch (e) { /* private mode */ }
    this._emit();
  }

  async signUp(name, email, password) {
    const { auth, A } = this.fb;
    name = cleanName(name);
    if (name.length < 2) throw new Error('Pick a rider name with at least 2 letters.');
    const cred = await auth.createUserWithEmailAndPassword(A, email.trim(), password);
    await auth.updateProfile(cred.user, { displayName: name });
    this.user = { uid: cred.user.uid, name, cloud: true };
    this.named = true;
    this._emit();
  }
  async signInEmail(email, password) { const { auth, A } = this.fb; await auth.signInWithEmailAndPassword(A, email.trim(), password); }
  async signInGoogle() { const { auth, A } = this.fb; await auth.signInWithPopup(A, new auth.GoogleAuthProvider()); }

  async signOut() {
    await Promise.race([this._write(), new Promise(r => setTimeout(r, 3000))]); // the last two seconds of play
    if (this.fb && this.user && this.user.cloud) await this.fb.auth.signOut(this.fb.A);
    try { localStorage.removeItem(LOCAL); } catch (e) { /* ignore */ }
    this.user = null;
    this.named = this.synced = false;
    this._emit();
  }

  /** @returns false when the name is too short */
  rename(name) {
    name = cleanName(name);
    if (!this.user || name.length < 2) return false;
    this.user.name = name;
    if (!this.user.cloud) try { localStorage.setItem(LOCAL, JSON.stringify({ uid: this.user.uid, name })); } catch (e) { /* ignore */ }
    else if (this.fb) { this.named = true; this.fb.auth.updateProfile(this.fb.A.currentUser, { displayName: name }).catch(() => {}); }
    this._emit();
    return true;
  }

  /** the saved game of a cloud account, or null for a new one */
  async loadSave() {
    if (!this.fb || !this.user || !this.user.cloud) return null;
    const { fs, db } = this.fb, uid = this.user.uid;
    const s = await fs.getDoc(fs.doc(db, 'fonn', uid));
    if (!this.user || this.user.uid !== uid) return null;
    this.synced = true;
    if (!s.exists()) return null;
    const d = s.data();
    if (d.named) { this.named = true; if (d.name && d.name !== this.user.name) { this.user.name = d.name; this._emit(); } }
    return d.save || null;
  }
  saveCloud(data) {
    if (!this.fb || !this.user || !this.user.cloud || !this.synced || !this.named) return;
    clearTimeout(this._t);
    this._data = data;
    this._t = setTimeout(() => this._write(), 2000);
  }
  /** send what is waiting to be saved */
  async _write() {
    clearTimeout(this._t);
    const save = this._data; this._data = null;
    if (!save || !this.user) return;
    const { fs, db } = this.fb;
    try { await fs.setDoc(fs.doc(db, 'fonn', this.user.uid), { save, name: this.user.name, named: this.named, at: fs.serverTimestamp() }); } catch (e) { console.warn('cloud save failed', e); }
  }
}
