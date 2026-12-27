export interface ControlOpts { assist: boolean; invertY: boolean; sens: number; aimAssist: number; autoGun: boolean; }
export function loadControls(touch: boolean): ControlOpts {
  const d: ControlOpts = { assist: true, invertY: false, sens: 1, aimAssist: 1, autoGun: touch };
  try { const s = localStorage.getItem('ss_ctl2'); if (s) return { ...d, ...JSON.parse(s) }; } catch { /* ignore */ }
  return d;
}
export function saveControls(c: ControlOpts) { try { localStorage.setItem('ss_ctl2', JSON.stringify(c)); } catch { /* ignore */ } }

/** Shared input state. Touch UI writes into `touch`; mouse deltas into `mx/my`; keyboard & gamepad are polled. */
export class Input {
  keys = new Set<string>(); edges = new Set<string>(); opts!: ControlOpts;
  touch = { active: false, x: 0, y: 0, yaw: 0, throttle: 0.8, fire: false, brake: false, boost: false, lookX: 0, lookY: 0, looking: false };
  /** stick: x right, y = nose up (+) */
  pitch = 0; roll = 0; yaw = 0; throttle = 0.8; fire = false; brake = false; boost = false; lookX = 0; lookY = 0;
  mx = 0; my = 0; mouseFire = false; mouseUsed = 0; usingTouch = false;
  private kd = (e: KeyboardEvent) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'ControlLeft'].includes(e.code)) e.preventDefault();
    if (!this.keys.has(e.code)) {
      const m: Record<string, string> = { KeyF: 'missile', Enter: 'missile', KeyT: 'target', Tab: 'target', KeyC: 'view', KeyV: 'view', KeyX: 'flare', KeyP: 'pause', Escape: 'pause', KeyR: 'nearest' };
      if (m[e.code]) this.edges.add(m[e.code]);
    }
    this.keys.add(e.code);
  };
  private ku = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private blur = () => { this.keys.clear(); this.mouseFire = false; };
  constructor() { window.addEventListener('keydown', this.kd); window.addEventListener('keyup', this.ku); window.addEventListener('blur', this.blur); }
  dispose() { window.removeEventListener('keydown', this.kd); window.removeEventListener('keyup', this.ku); window.removeEventListener('blur', this.blur); }
  press(name: string) { this.edges.add(name); }
  take(name: string) { return this.edges.delete(name); }
  /** raw look/aim motion in pixels, from a locked mouse or a thumb dragging the GUN button */
  aimMove(dx: number, dy: number, k: number) { this.mx += dx * k * this.opts.sens; this.my += dy * k * this.opts.sens * (this.opts.invertY ? 1 : -1); this.mouseUsed = 1.2; }
  update(dt: number) {
    const k = this.keys, t = this.touch, o = this.opts, as = o.assist;
    const ax = (p: string[], n: string[]) => (p.some(c => k.has(c)) ? 1 : 0) - (n.some(c => k.has(c)) ? 1 : 0);
    // Assisted: up = go up. Pro: classic pull-to-climb. The invert option flips either.
    const upSign = (as ? 1 : -1) * (o.invertY ? -1 : 1);
    let tp = ax(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) * upSign, tr = ax(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']), ty = ax(['KeyE'], ['KeyQ']);
    let fire = k.has('Space') || this.mouseFire || t.fire, brake = k.has('KeyB') || t.brake, boost = t.boost || k.has('KeyG'), analog = false;
    if (as) { if (k.has('ShiftLeft') || k.has('ShiftRight')) boost = true; if (k.has('ControlLeft') || k.has('ControlRight')) brake = true; }
    else { const d = ax(['ShiftLeft', 'ShiftRight', 'Equal'], ['ControlLeft', 'ControlRight', 'Minus']); if (d) t.throttle = Math.min(1, Math.max(0, t.throttle + d * dt * 0.8)); }
    if (t.active) { tp = -t.y * upSign; tr = t.x; analog = true; }
    if (t.yaw) ty = t.yaw;
    const gp = navigator.getGamepads ? navigator.getGamepads()[0] : null;
    if (gp && gp.connected) {
      const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : v), gx = dz(gp.axes[0] || 0), gy = dz(gp.axes[1] || 0), b = (i: number) => gp.buttons[i] && gp.buttons[i].pressed;
      if (gx || gy) { tr = gx; tp = -gy * upSign; analog = true; }
      ty = ty || dz(gp.axes[2] || 0); if (b(7)) fire = true; if (b(6)) brake = true; if (b(0)) boost = true;
      for (const [i, n] of [[1, 'missile'], [2, 'target'], [9, 'pause'], [3, 'view'], [4, 'flare'], [5, 'missile']] as [number, string][]) { const key = 'gp' + i; if (b(i)) { if (!k.has(key)) { k.add(key); this.edges.add(n); } } else k.delete(key); }
    }
    if (analog) {
      const m = Math.min(1, Math.hypot(tp, tr)), g = m > 0.05 ? Math.pow((m - 0.05) / 0.95, 1.35) / m : 0; // radial dead-zone + soft centre
      this.pitch = Math.max(-1, Math.min(1, tp * g * o.sens)); this.roll = Math.max(-1, Math.min(1, tr * g * o.sens));
    } else {
      const rate = (c: number, tg: number) => c + Math.max(-dt * (tg === 0 ? 7 : 4), Math.min(dt * (tg === 0 ? 7 : 4), tg - c));
      this.pitch = rate(this.pitch, tp); this.roll = rate(this.roll, tr);
    }
    this.yaw += (ty - this.yaw) * Math.min(1, dt * 8); this.mouseUsed = Math.max(0, this.mouseUsed - dt);
    this.throttle = as ? 0.84 : t.throttle; this.fire = fire; this.brake = brake; this.boost = boost;
    this.lookX = t.lookX; this.lookY = t.lookY;
    if (!t.looking) { t.lookX *= Math.max(0, 1 - dt * 4); t.lookY *= Math.max(0, 1 - dt * 4); }
  }
}
