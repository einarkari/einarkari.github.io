// Keyboard, gamepad and touch controls, folded into one set of axes and buttons.
export class Input {
  constructor(touchRoot) {
    this.keys = new Set();
    this.pressed = new Set();
    this.touch = { x: 0, y: 0, jump: false, grab: false };
    this.enabled = true;
    addEventListener('keydown', e => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    if (touchRoot) this._touch(touchRoot);
  }

  /** let go of everything: the touch controls went away under the fingers */
  release() { this.keys.clear(); if (this._drop) this._drop(); }

  _touch(root) {
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
    let id = null, cx = 0, cy = 0;
    const R = 56;
    stick.addEventListener('pointerdown', e => { id = e.pointerId; const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; stick.setPointerCapture(id); move(e); });
    const move = e => {
      if (e.pointerId !== id) return;
      let dx = (e.clientX - cx) / R, dy = (e.clientY - cy) / R;
      const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      this.touch.x = dx; this.touch.y = dy;
      knob.style.transform = `translate(${dx * R}px, ${dy * R}px)`;
    };
    stick.addEventListener('pointermove', move);
    const drop = () => { id = null; this.touch.x = this.touch.y = 0; knob.style.transform = ''; };
    const end = e => { if (e.pointerId === id) drop(); };
    stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    for (const [cls, key, code] of [['.tjump', 'jump', 'Space'], ['.tgrab', 'grab', 'KeyK']]) {
      const b = root.querySelector(cls);
      b.addEventListener('pointerdown', e => { e.preventDefault(); this.touch[key] = true; this.pressed.add(code); b.classList.add('on'); });
      const up = () => { this.touch[key] = false; b.classList.remove('on'); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    }
    this._drop = () => { drop(); this.touch.jump = this.touch.grab = false; for (const b of root.querySelectorAll('.on')) b.classList.remove('on'); };
    const lift = root.querySelector('.tlift');
    lift.addEventListener('pointerdown', e => { e.preventDefault(); this.pressed.add('KeyE'); });
  }

  /** read once per frame */
  read() {
    const k = c => this.keys.has(c);
    let x = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    let y = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    let jump = k('Space'), grab = null;
    if (k('KeyJ')) grab = 'mute'; else if (k('KeyK') || k('ShiftLeft') || k('ShiftRight')) grab = 'safety'; else if (k('KeyL')) grab = 'japan'; else if (k('KeyI')) grab = 'tail';
    // touch
    if (Math.abs(this.touch.x) > 0.15) x = this.touch.x;
    if (Math.abs(this.touch.y) > 0.25) y = -this.touch.y;
    if (this.touch.jump) jump = true;
    if (this.touch.grab) grab = Math.abs(this.touch.x) > 0.5 ? (this.touch.x < 0 ? 'mute' : 'japan') : this.touch.y > 0.5 ? 'tail' : 'safety';
    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.2) x = ax;
      if (Math.abs(ay) > 0.3) y = -ay;
      if (gp.buttons[0] && gp.buttons[0].pressed) jump = true;
      if (gp.buttons[2] && gp.buttons[2].pressed) grab = 'safety';
      if (gp.buttons[3] && gp.buttons[3].pressed) grab = 'mute';
      if (gp.buttons[1] && gp.buttons[1].pressed) grab = 'japan';
      if (gp.buttons[5] && gp.buttons[5].pressed) grab = 'tail';
      if (gp.buttons[4] && gp.buttons[4].pressed && !this._gpE) this.pressed.add('KeyE');
      this._gpE = gp.buttons[4] && gp.buttons[4].pressed;
      break;
    }
    if (!this.enabled) { x = 0; y = 0; jump = false; grab = null; }
    return { x, y, jump, grab };
  }

  /** is a gamepad being used right now? (it sends no events) */
  padActive() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) if (gp && (gp.axes.some(a => Math.abs(a) > 0.3) || gp.buttons.some(b => b.pressed))) return true;
    return false;
  }

  /** true once for each key press */
  hit(code) { if (this.pressed.has(code)) { this.pressed.delete(code); return true; } return false; }
  clearHits() { this.pressed.clear(); }
}
