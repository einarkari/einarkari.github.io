// Signing in. With a Firebase config (firebase-config.js) riders get real accounts with cloud saves.
// Without one, signing in creates a rider profile on this device: a name and a private id, which is what
// parties need to tell friends apart.
import { FIREBASE_CONFIG } from './firebase-config.js?v=11';

const SDK = 'https://www.gstatic.com/firebasejs/12.19.0/';
const LOCAL = 'fonn.account.v1';
const ERRORS = {
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/email-already-in-use': 'There’s already an account with that email. Try signing in.',
  'auth/weak-password': 'Use a password with at least 6 characters.',
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
};

export function cleanName(s) { return String(s || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16); }

export class Account {
  constructor() {
    this.cloud = !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey);
    this.fb = null;
    this.user = null; // { uid, name, cloud }
    this.listeners = [];
    if (!this.cloud) {
      try { const u = JSON.parse(localStorage.getItem(LOCAL) || 'null'); if (u && u.uid && u.name) this.user = { ...u, cloud: false }; } catch (e) { /* none */ }
    }
  }
  get signedIn() { return !!this.user; }
  get name() { return this.user ? this.user.name : 'Guest'; }
  onChange(fn) { this.listeners.push(fn); }
  _emit() { for (const fn of this.listeners) fn(this.user); }
  errorText(e) { return (e && ERRORS[e.code]) || (e && e.message && !e.code ? e.message : 'Something went wrong. Please try again.'); }

  async init() {
    if (!this.cloud) return;
    try {
      const [app, auth, fs] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')]);
      const a = app.initializeApp(FIREBASE_CONFIG);
      this.fb = { auth, fs, A: auth.getAuth(a), db: fs.getFirestore(a) };
      await new Promise(res => {
        let first = true;
        auth.onAuthStateChanged(this.fb.A, u => {
          this.user = u ? { uid: u.uid, name: cleanName(u.displayName || (u.email || '').split('@')[0]) || 'Rider', cloud: true } : null;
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
    const cred = await auth.createUserWithEmailAndPassword(A, email.trim(), password);
    await auth.updateProfile(cred.user, { displayName: cleanName(name) });
    this.user = { uid: cred.user.uid, name: cleanName(name), cloud: true };
    this._emit();
  }
  async signInEmail(email, password) { const { auth, A } = this.fb; await auth.signInWithEmailAndPassword(A, email.trim(), password); }
  async signInGoogle() { const { auth, A } = this.fb; await auth.signInWithPopup(A, new auth.GoogleAuthProvider()); }

  async signOut() {
    if (this.fb && this.user && this.user.cloud) await this.fb.auth.signOut(this.fb.A);
    try { localStorage.removeItem(LOCAL); } catch (e) { /* ignore */ }
    this.user = null;
    this._emit();
  }

  rename(name) {
    name = cleanName(name);
    if (!this.user || name.length < 2) return;
    this.user.name = name;
    if (!this.user.cloud) try { localStorage.setItem(LOCAL, JSON.stringify({ uid: this.user.uid, name })); } catch (e) { /* ignore */ }
    else if (this.fb) this.fb.auth.updateProfile(this.fb.A.currentUser, { displayName: name }).catch(() => {});
    this._emit();
  }

  async loadSave() {
    if (!this.fb || !this.user || !this.user.cloud) return null;
    const { fs, db } = this.fb;
    const s = await fs.getDoc(fs.doc(db, 'fonn', this.user.uid));
    return s.exists() ? s.data().save : null;
  }
  saveCloud(data) {
    if (!this.fb || !this.user || !this.user.cloud) return;
    clearTimeout(this._t);
    this._t = setTimeout(() => {
      const { fs, db } = this.fb;
      fs.setDoc(fs.doc(db, 'fonn', this.user.uid), { save: data, name: this.user.name, at: fs.serverTimestamp() }, { merge: true }).catch(e => console.warn('cloud save failed', e));
    }, 2000);
  }
}
