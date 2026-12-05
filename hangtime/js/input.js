// Keyboard, gamepad and touch merged into one control state.
import { TRICKS } from './career.js';

const TRICK_KEYS = { KeyQ: 'superman', KeyE: 'nohander', KeyF: 'nacnac', KeyG: 'cancan', KeyX: 'heelclicker', Digit1: 'superman', Digit2: 'nohander', Digit3: 'nacnac', Digit4: 'cancan', Digit5: 'heelclicker' };
const PAD_TRICKS = { 0: 'superman', 1: 'nohander', 2: 'nacnac', 3: 'cancan', 5: 'heelclicker' };

export class Input {
  constructor(touchRoot) {
    this.keys = new Set();
    this.actions = new Set();
    this.touch = {};
    this.pointers = new Map();
    this.usingTouch = false;
    this.padPrev = [];
    this.touchRoot = touchRoot;
    const actionKeys = { Escape: 'pause', KeyP: 'pause', KeyC: 'camera', KeyR: 'reset', KeyM: 'mute', KeyT: 'track' };
    window.addEventListener('keydown', e => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat && actionKeys[e.code]) this.actions.add(actionKeys[e.code]);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.pointers.clear(); this._recalc(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.keys.clear(); this.pointers.clear(); this._recalc(); } });

    if (touchRoot) {
      // rebuild the pressed set from the full finger list on every event, so nothing can stick
      const fromTouches = e => {
        if (touchRoot.hidden) return;
        if (e.cancelable && touchRoot.contains(e.target)) e.preventDefault();
        this.usingTouch = true;
        this.pointers.clear();
        for (const t of e.touches) { const c = this._ctlAt(t.clientX, t.clientY); if (c) this.pointers.set('t' + t.identifier, c); }
        this._recalc();
      };
      for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) window.addEventListener(t, fromTouches, { passive: false, capture: true });
      const fromPointer = e => {
        if (e.pointerType === 'touch' && 'ontouchstart' in window) return;
        e.preventDefault();
        if (e.type === 'pointerup' || e.type === 'pointercancel' || e.type === 'lostpointercapture') this.pointers.delete(e.pointerId);
        else if (e.type === 'pointerdown' || e.buttons) { const c = this._ctlAt(e.clientX, e.clientY); if (c) this.pointers.set(e.pointerId, c); else this.pointers.delete(e.pointerId); }
        this._recalc();
      };
      for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) touchRoot.addEventListener(t, fromPointer, { passive: false });
      touchRoot.addEventListener('contextmenu', e => e.preventDefault());
    }
  }
  _ctlAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const b = el && el.closest('[data-ctl]');
    return b && this.touchRoot.contains(b) ? b.dataset.ctl : null;
  }
  _recalc() {
    const next = {};
    for (const c of this.pointers.values()) {
      if (c === 'pause' || c === 'camera' || c === 'reset') { if (!this.touch[c]) this.actions.add(c); }
      next[c] = true;
    }
    this.touch = next;
    if (this.touchRoot) this.touchRoot.querySelectorAll('[data-ctl]').forEach(b => b.classList.toggle('on', !!next[b.dataset.ctl]));
  }
  consume(a) { if (this.actions.has(a)) { this.actions.delete(a); return true; } return false; }

  read() {
    const k = this.keys, t = this.touch;
    let steer = 0, throttle = 0, brake = 0, leanBack = false, leanFwd = false, leanAxis = 0;
    if (k.has('KeyA') || k.has('ArrowLeft') || t.left) steer -= 1;
    if (k.has('KeyD') || k.has('ArrowRight') || t.right) steer += 1;
    if (k.has('KeyW') || k.has('ArrowUp') || t.gas) throttle = 1;
    if (k.has('KeyS') || k.has('ArrowDown') || t.brake) brake = 1;
    if (k.has('Space') || t.back) leanBack = true;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || t.fwd) leanFwd = true;
    const tricks = {};
    for (const tr of TRICKS) tricks[tr.id] = !!t[tr.id];
    for (const code in TRICK_KEYS) if (k.has(code)) tricks[TRICK_KEYS[code]] = true;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.15) steer += (ax - Math.sign(ax) * 0.15) / 0.85;
      const ry = p.axes[3] || 0;
      if (Math.abs(ry) > 0.2) leanAxis += ry; // pull back = lean back
      const ly = p.axes[1] || 0;
      if (Math.abs(ly) > 0.5 && Math.abs(ax) < 0.5) leanAxis += ly * 0.8;
      const b = i => (p.buttons[i] ? (p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0)) : 0);
      throttle = Math.max(throttle, b(7));
      brake = Math.max(brake, b(6));
      if (b(4) > 0.5) leanBack = true;
      for (const i in PAD_TRICKS) if (b(+i) > 0.5) tricks[PAD_TRICKS[i]] = true;
      if (p.buttons[14] && p.buttons[14].pressed) steer -= 1;
      if (p.buttons[15] && p.buttons[15].pressed) steer += 1;
      if (p.buttons[12] && p.buttons[12].pressed) leanFwd = true;
      if (p.buttons[13] && p.buttons[13].pressed) leanBack = true;
      const prev = this.padPrev[p.index] || [];
      const edge = (i, act) => { if (p.buttons[i] && p.buttons[i].pressed && !prev[i]) this.actions.add(act); };
      edge(9, 'pause'); edge(11, 'camera'); edge(8, 'reset'); edge(10, 'camera');
      this.padPrev[p.index] = p.buttons.map(x => x.pressed);
    }
    steer = Math.max(-1, Math.min(1, steer));
    leanAxis = Math.max(-1, Math.min(1, leanAxis));
    return { steer, throttle, brake, leanBack, leanFwd, leanAxis, tricks };
  }
}
