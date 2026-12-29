import * as THREE from 'three';
import type { JetVisual } from './jetModel';

const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _vl = new THREE.Vector3(), _vd = new THREE.Vector3(), _ld = new THREE.Vector3();
const _F = new THREE.Vector3(), _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _ax = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _gun = new THREE.Vector3();
export const MASS = 19000, WING = 56, G0 = 9.81;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Weapons doctrine: the cannon is the primary weapon out to SPRAY_RANGE, missiles are a long-range answer only. */
const SPRAY_RANGE = 4200, MSL_MIN = 1600, MSL_MAX = 5200;
export function updateTurn(st: TurnRequest, roll: number, pitch: number, mx: number, my: number, sens: number, dt: number) {
  if (Math.hypot(roll, pitch) > 0.02) { // stick / keys: absolute while held
    st.x = roll * TURN_YAW; st.y = pitch * TURN_PITCH; st.held = true; st.mouse = false; return;
  }
  if (mx || my) { // mouse: winds the virtual stick up as you drag
    st.x = clamp(st.x + mx * MOUSE_GAIN * sens, -TURN_YAW, TURN_YAW);
    st.y = clamp(st.y + my * MOUSE_GAIN * sens, -TURN_PITCH, TURN_PITCH);
    st.held = false; st.mouse = true; return;
  }
  // hands off: a held stick recentres briskly, a mouse flick holds its turn for a moment and then levels out.
  // The small deadzone matters: the soft-centre curve means a tenth of a request is still a big bank angle,
  // so without it the jet would keep flying a lazy circle instead of rolling level.
  // a released stick levels the wings briskly; a mouse flick carries its turn a little longer before levelling
  const k = Math.max(0, 1 - dt * (st.mouse ? MOUSE_RECENTRE : STICK_RELEASE));
  st.x *= k; st.y *= k; st.held = false;
  if (Math.abs(st.x) < DEADZONE * TURN_YAW) st.x = 0;
  if (Math.abs(st.y) < DEADZONE * TURN_PITCH) st.y = 0;
}
/** Assisted-flight limits: how far the controls may ask the nose to move, and how far the jet may bank.
 *  Everything the instructor does is bounded by these, so the aircraft can never roll like a wheel. */
export const TURN_YAW = 0.55, TURN_PITCH = 0.45, MAX_BANK = 1.48, CURVE = 0.55;
/** Mouse winding of the virtual stick: how fast a drag winds it up, how fast it recentres once idle,
 *  and how fast a *held* stick snaps back to level when the player lets go. */
// steering feel: a mouse stroke winds a virtual stick that holds its turn for a moment, a released key levels
// the wings briskly, and the handledness curve keeps a little slop around centre so the jet flies straight
export const MOUSE_GAIN = 2.8, MOUSE_RECENTRE = 1.0, STICK_RELEASE = 2.4, DEADZONE = 0.1;
// turn authority: bank limit, response curve, and how hard the turn pulls / how much sink it will spend to
// keep that pull from turning into a climb
export const TURN_RATE = 1.35; // rad/s at full deflection (~77 deg/s) -- arcade authority
export interface TurnRequest { x: number; y: number; held: boolean; mouse: boolean }

export class Jet {
  pos = new THREE.Vector3(); vel = new THREE.Vector3(); quat = new THREE.Quaternion(); omega = new THREE.Vector3();
  ctrl = { pitch: 0, roll: 0, yaw: 0, thr: 0.8, brake: 0, fire: false, missile: false, flare: false, boost: false };
  agile = 18; drone = false; onGround = false; groundY = 0; deckMinZ = -1e9; hurtT = -9; trailL = -1; trailR = -1; gunSide = 1; torn = 0; engFire = 0;
  thr = 0.8; ab = 0; hp = 100; alive = true; dying = 0; isPlayer = false;
  g = 1; alpha = 0; beta = 0; speed = 250; mach = 0.7; qd = 0; stall = 0;
  gunCd = 0; ammo = 900; missiles = 6; mslCd = 0; flares = 24; flareCd = 0;
  target: any = null; lock = 0; lockedBy = 0; mslWarn = 0;
  kills = 0; visual!: JetVisual; ai = { t: 0, retarget: 0, evade: 0, evadeDir: 1, jink: 0, noise: new THREE.Vector3(), skill: 0.7, mode: '', gunT: 0, burst: 0, cool: 0 };
  smokeAcc = 0; lastHitBy: any = null;
  constructor(public id: number, public team: number, public name: string) {}

  step(dt: number) {
    if (this.onGround) { // carrier deck roll: thrust, wheel drag, rotation at safe speed
      const c = this.ctrl, thrT = c.boost ? 1 : c.thr; this.thr += clamp(thrT - this.thr, -dt, dt * 1.6); this.ab += clamp((this.thr > 0.93 ? 1 : 0) - this.ab, -dt * 3, dt * 4);
      const acc = (150000 * Math.min(this.thr / 0.92, 1) + this.ab * 520000) / MASS - 2.2 - c.brake * 28;
      this.speed = Math.max(0, this.speed + acc * dt); this.pos.addScaledVector(_f.set(0, 0, -1).applyQuaternion(this.quat), this.speed * dt); this.pos.y = this.groundY;
      this.vel.set(0, 0, -this.speed).applyQuaternion(this.quat); this.g = 1; this.alpha = this.beta = 0; this.gunCd -= dt; this.mslCd -= dt;
      if (this.speed > 103 && c.pitch > 0.2) { this.onGround = false; this.vel.y = 6; this.visual.setGear(false); }
      else if (this.pos.z < this.deckMinZ) { this.onGround = false; this.visual.setGear(false); }
      return;
    }
    const q = this.quat;
    _f.set(0, 0, -1).applyQuaternion(q); _u.set(0, 1, 0).applyQuaternion(q); _r.set(1, 0, 0).applyQuaternion(q);
    const V = Math.max(this.vel.length(), 1);
    _qi.copy(q).invert(); _vl.copy(this.vel).applyQuaternion(_qi);
    const fwdSpd = Math.max(-_vl.z, 1);
    const alpha = Math.atan2(-_vl.y, fwdSpd), beta = Math.atan2(_vl.x, fwdSpd);
    const rho = 1.225 * Math.exp(-Math.max(this.pos.y, 0) / 9000), qd = 0.5 * rho * V * V;
    const mach = V / (340 - 0.004 * Math.min(this.pos.y, 11000));
    const c = this.ctrl;
    // engine
    const thrT = this.alive ? (c.boost ? 1 : c.brake ? Math.min(c.thr, 0.25) : c.thr) : 0;
    this.thr += clamp(thrT - this.thr, -dt * 1.3, dt * 1.6);
    const abT = this.thr > 0.93 && this.alive ? 1 : 0;
    this.ab += clamp(abT - this.ab, -dt * 3, dt * 4);
    const dens = 0.5 + 0.5 * rho / 1.225;
    const T = (150000 * Math.min(this.thr / 0.92, 1) + this.ab * 520000) * dens * (1 + 0.22 * Math.min(mach, 1.6));
    // aero coefficients
    const aS = 0.36, aa = Math.abs(alpha);
    const cl = this.isPlayer ? 4.6 : 3.7; let CL = aa < aS ? cl * alpha : Math.sign(alpha) * cl * aS * Math.max(0.5, 1 - (aa - aS) * 1.5) * Math.max(0, Math.cos(alpha));
    if (!this.alive) CL *= 0.25;
    const wave = 0.022 * clamp((mach - 0.9) / 0.25, 0, 1) + 0.045 * clamp((mach - 1.25) / 0.35, 0, 1);
    const sa = Math.sin(alpha);
    const CD = 0.0185 + wave + (this.isPlayer ? 0.05 : 0.09) * CL * CL + c.brake * 0.1 + 0.9 * sa * sa * (aa > 0.25 ? 1 : aa * 4) + (this.alive ? 0 : 0.05);
    const lift = qd * WING * CL, drag = qd * WING * CD, sideF = -qd * WING * 1.3 * beta;
    _vd.copy(this.vel).multiplyScalar(1 / V);
    _ld.crossVectors(_r, _vd).normalize();
    _F.copy(_f).multiplyScalar(T).addScaledVector(_ld, lift).addScaledVector(_vd, -drag).addScaledVector(_r, sideF);
    _F.multiplyScalar(1 / MASS); _F.y -= G0;
    this.vel.addScaledVector(_F, dt); this.pos.addScaledVector(this.vel, dt);
    const gNow = lift / (MASS * G0);
    this.g += (gNow - this.g) * Math.min(1, dt * 8);
    this.alpha = alpha; this.beta = beta; this.speed = V; this.mach = mach; this.qd = qd;
    this.stall = clamp((aa - 0.3) / 0.12, 0, 1) * clamp(1.4 - V / 120, 0, 1) + clamp((95 - V) / 30, 0, 1);
    // rotation (fly-by-wire rate command with AoA / G limiters)
    let auth = clamp(qd / 8500, 0, 1); auth = auth * (2 - auth);
    const o = this.omega;
    if (this.alive) {
      let pc = c.pitch;
      const gRate = (this.gMax() * G0) / Math.max(V, 90);
      if (pc > 0) { pc *= clamp((0.37 - alpha) / 0.1, 0, 1); pc *= clamp(1 - (gNow - this.gMax()) * 0.5, 0, 1); }
      else { pc *= clamp((alpha + 0.2) / 0.1, 0, 1); pc *= clamp(1 + (gNow + 3.2) * 0.6, 0, 1); }
      let tp = pc * Math.min(1.5, gRate * 1.35) * auth;
      tp += -alpha * (1 - auth) * 1.8 - (aa > 0.4 ? Math.sign(alpha) * (aa - 0.4) * 3 : 0);
      const tr = (-c.roll * 4.3 + this.torn * 0.22) * auth;
      const ty = -c.yaw * 0.45 * auth - beta * 3.2 * clamp(qd / 2500, 0, 1);
      o.x += (tp - o.x) * Math.min(1, dt * 7); o.z += (tr - o.z) * Math.min(1, dt * 9); o.y += (ty - o.y) * Math.min(1, dt * 5);
    } else { // dead: tumbling wreck
      o.x += (-alpha * 1.2 - o.x) * Math.min(1, dt * 1.5); o.z += (this.ai.evadeDir * 2.6 - o.z) * Math.min(1, dt * 0.8); o.y += (-beta * 2 - o.y) * Math.min(1, dt * 2);
    }
    const ang = o.length() * dt;
    if (ang > 1e-6) { _ax.copy(o).normalize(); _dq.setFromAxisAngle(_ax, ang); q.multiply(_dq).normalize(); }
    this.gunCd -= dt; this.mslCd -= dt; this.flareCd -= dt;
  }
  /** the player's jet out-turns the opposition; aces come close */
  gMax() { return this.isPlayer ? this.agile : 8.3 + this.ai.skill * 5.2; }
  forward(out: THREE.Vector3) { return out.set(0, 0, -1).applyQuaternion(this.quat); }
}

const _pp = new THREE.Vector3(), _ds = new THREE.Vector3(), _lo = new THREE.Vector3(), _dl = new THREE.Vector3();
const _up = new THREE.Vector3(), _rt = new THREE.Vector3(), _fw = new THREE.Vector3();
const _yq = new THREE.Quaternion(), _upAxis = new THREE.Vector3(0, 1, 0);
/** Fly-to-direction instructor: banks, pulls and levels so the nose converges on `aim` (unit, world space). */
export function steerTo(j: Jet, aim: THREE.Vector3, gain = 1) {
  const c = j.ctrl, f = _a.set(0, 0, -1).applyQuaternion(j.quat), V = Math.max(j.speed, 90);
  _qi.copy(j.quat).invert(); _lo.copy(aim).applyQuaternion(_qi);
  const off = Math.atan2(Math.hypot(_lo.x, _lo.y), -_lo.z);
  _pp.copy(aim).addScaledVector(f, -aim.dot(f)); if (_pp.lengthSq() < 1e-8) _pp.set(0, 0, 0); else _pp.normalize();
  _ds.copy(_pp).multiplyScalar(Math.min(off * 2.8, 0.75) * V / G0); _ds.y += 1;      // lift vector we want, in g
  if (_ds.y < 0.25 && off < 0.55) _ds.y = 0.25;                                        // small push-overs stay upright
  _dl.copy(_ds).applyQuaternion(_qi); const re = Math.atan2(_dl.x, _dl.y);
  c.roll = clamp(re * 1.35 * Math.min(1, 0.25 + Math.hypot(_dl.x, _dl.y)) + j.omega.z * 0.22, -1, 1);
  if (off < 0.1) c.roll *= 0.72; // stop tiny aiming corrections becoming a rolling spiral
  const pe = Math.atan2(_lo.y, Math.max(-_lo.z, 0.12)), al = clamp(Math.cos(re) * 1.2, 0, 1);
  c.pitch = clamp(pe * 4.6 * gain * (off < 0.12 ? 1 : 0.2 + 0.8 * al), -0.7, 1);
  c.yaw = clamp(_lo.x * 3.2 * gain, -1, 1) * (off < 0.3 ? 1 : 0.35);
}

/** Current bank angle in radians: 0 = wings level, + = right wing down, beyond +-pi/2 = inverted. */
export function bankOf(j: Jet) {
  return Math.atan2(-_rt.set(1, 0, 0).applyQuaternion(j.quat).y, _up.set(0, 1, 0).applyQuaternion(j.quat).y);
}
/** The aim point the assisted instructor is flying toward: this is what the camera and the gun pipper use.
 *  Heading is measured from the nose (so a request can never point behind the jet) and the vertical from
 *  level flight (so banking alone can never turn a turn into a climbing spiral). */
export function aimFromRequest(j: Jet, turnX: number, turnY: number, out: THREE.Vector3) {
  j.forward(_fw);
  // vertical follows the flight path (so the chase camera rides the climb) but is level-referenced, so a
  // banked turn is a *turn* and not a corkscrew
  const vh = Math.hypot(j.vel.x, j.vel.z), fp = Math.atan2(j.vel.y, Math.max(vh, 1));
  const yaw = Math.atan2(_fw.x, -_fw.z) + turnX, pit = clamp(fp * 0.8 + turnY, -0.95, 1.0);
  return out.set(Math.sin(yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(yaw) * Math.cos(pit));
}
/** Assisted flight law. The control input asks for a *turn rate* (lateral) and a *flight-path angle*
 *  (vertical). The wings roll into the turn for the look of it, but the turn itself is flown by rotating the
 *  aircraft and its flight path about the vertical at the requested rate -- crisp, predictable, always level,
 *  and it cannot wind up, roll past the bank limit or spiral. Hands-off it flies straight and level.
 *  `out` receives the aim point for the camera / pipper / aim assist. */
export function flyAssisted(j: Jet, turnX: number, turnY: number, out: THREE.Vector3, dt = 1 / 60) {
  const c = j.ctrl;
  const bank = bankOf(j);
  // soft-centre response with a deadzone: tiny requests mean wings-level, and it eases in from there
  const t = clamp(turnX / TURN_YAW, -1, 1), a = Math.max(0, (Math.abs(t) - DEADZONE) / (1 - DEADZONE));
  const f = Math.sign(t) * Math.pow(a, CURVE); // -1..1 turn demand
  const want = f * MAX_BANK;
  const wWant = clamp((want - bank) * 3.6, -1.8, 1.8), wNow = -j.omega.z; // rad/s of bank, current and wanted
  c.roll = clamp((wWant + (wWant - wNow) * 2.2) / 4.3, -1, 1);
  // pitch holds a flight-path angle, with a little bank-carry so the nose comes round with the bank
  const fpWant = clamp(turnY, -1, 1) * 0.5;
  const fpNow = Math.asin(clamp(j.vel.y / Math.max(j.speed, 1), -1, 1));
  c.pitch = clamp((fpWant - fpNow) * 3.4 + 0.5 * (1 - Math.cos(bank)), -0.85, 1);
  c.yaw = 0;
  // the turn itself: yaw the whole jet (and its velocity) about the vertical at the requested rate. Rotating
  // the velocity too keeps the nose and the flight path together, so there is no skid and no climb.
  const ang = f * TURN_RATE * clamp((j.speed - 45) / 85, 0, 1) * dt; // no pirouettes on the runway
  if (ang) {
    _yq.setFromAxisAngle(_upAxis, -ang);
    j.quat.premultiply(_yq);
    const vx = j.vel.x, vz = j.vel.z, cs = Math.cos(ang), sn = Math.sin(ang);
    j.vel.x = vx * cs - vz * sn; j.vel.z = vx * sn + vz * cs;
    j.omega.y *= 0.4; // the assist owns the turn, so the yaw damper must not add to it
  }
  aimFromRequest(j, turnX, turnY, out);
}

/** AI pilot: target selection, pursuit geometry, defensive breaks, terrain avoidance. */
export function aiThink(j: Jet, dt: number, jets: Jet[], heightAt: (x: number, z: number) => number, time: number, difficulty: number, units: any[] = []) {
  const ai = j.ai, c = j.ctrl;
  if (j.drone) { // training target: lazy weave
    _b.copy(j.vel); _b.y = 0; _b.normalize(); const w = Math.sin(time * 0.35) * 0.12, h = Math.max(0, heightAt(j.pos.x + j.vel.x * 6, j.pos.z + j.vel.z * 6)) + 420;
    _c.set(_b.x - _b.z * w, clamp((h - j.pos.y) / 900, -0.15, 0.4), _b.z + _b.x * w).normalize(); steerTo(j, _c); c.thr = j.speed < 215 ? 0.9 : 0.3; c.fire = c.missile = c.flare = false; return;
  }
  ai.t -= dt; ai.retarget -= dt;
  if (ai.retarget <= 0 || !j.target || !j.target.alive) {
    ai.retarget = 3 + Math.random() * 4;
    let best: Jet | null = null, bs = 1e18;
    for (const e of jets) {
      if (e.team === j.team || !e.alive) continue;
      let s = e.pos.distanceToSquared(j.pos);
      let n = 0; for (const k of jets) if (k !== j && k.team === j.team && k.alive && k.target === e) n++;
      s *= 1 + n * 0.9;
      if (e.isPlayer) s *= 0.95 - difficulty * 0.4;
      if (e === j.target) s *= 0.6;
      if (s < bs) { bs = s; best = e; }
    }
    for (const u of units) if (u.alive && u.team !== j.team) { let s = u.pos.distanceToSquared(j.pos) * (u.kind === 'mother' ? 0.45 : 1.4); if (u === j.target) s *= 0.6; if (s < bs) { bs = s; best = u; } }
    j.target = best;
  }
  const fwd = j.forward(_a);
  const gnd = heightAt(j.pos.x, j.pos.z);
  const look = 5;
  const gndAhead = heightAt(j.pos.x + j.vel.x * look, j.pos.z + j.vel.z * look);
  const agl = j.pos.y - Math.max(gnd, 0), aglAhead = j.pos.y + j.vel.y * look - Math.max(gndAhead, 0);
  const aim = _b; let wantSpeed = 310; let fire = false, shoot = false; ai.mode = 'pursue';
  const t = j.target;
  // threat check
  let threat: Jet | null = null;
  for (const e of jets) {
    if (e.team === j.team || !e.alive || e.target !== j) continue;
    const d = e.pos.distanceTo(j.pos);
    if (d < 1300) { _c.copy(j.pos).sub(e.pos).normalize(); if (e.forward(_ld).dot(_c) > 0.9 && fwd.dot(_c) > 0.2) { threat = e; break; } }
  }
  if (ai.evade > 0) ai.evade -= dt;
  if ((threat || j.mslWarn > 0) && ai.evade <= 0 && Math.random() < dt * (0.35 + difficulty)) { ai.evade = 1.6 + Math.random() * 1.6; ai.evadeDir = Math.random() < 0.5 ? -1 : 1; }
  if (j.mslWarn > 0 && j.flareCd <= 0 && j.flares > 0 && Math.random() < dt * 2.5) c.flare = true; else c.flare = false;
  if (t) {
    _c.copy(t.pos).sub(j.pos);
    const dist = _c.length();
    const tof = Math.min(dist / 1050, 2); // real shell flight time, so the lead is a firing solution and not an approximation
    // the intercept point the nose must point at: lead the target, cancel own motion, add shell drop
    const sol = _gun.copy(t.pos).addScaledVector(t.vel, tof).addScaledVector(j.vel, -tof).sub(j.pos);
    sol.y += 4.9 * tof * tof;
    if (sol.lengthSq() < 1e-6) sol.copy(fwd); else sol.normalize();
    const solOff = Math.acos(clamp(fwd.dot(sol), -1, 1)); // nose error against the true solution, noise free
    ai.jink += dt;
    if (ai.jink > 0.6) { ai.jink = 0; ai.noise.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar((1.25 - ai.skill) * (0.085 - difficulty * 0.035)); }
    // wander is damped once the solution is tight — otherwise every burst flies wide by half the noise angle
    aim.copy(sol).addScaledVector(ai.noise, solOff < 0.14 ? 0.3 : 1).normalize();
    // ---- cannon first, and constantly: pilots hose the gun at anything roughly ahead, lined up or not ----
    const cone = clamp(0.17 + dist * 0.00026, 0.17, 0.95); // ~10 deg up close, ~55 deg at 3 km: suppressive fire
    const spraying = dist < SPRAY_RANGE && solOff < cone && j.ammo > 0;
    ai.gunT = spraying ? Math.min(2, ai.gunT + dt) : Math.max(0, ai.gunT - dt * 2.5);
    if (spraying && ai.gunT > 0.02) { // near-continuous bursts: the sky is full of tracer, hits are a bonus
      if (ai.burst > 0) { ai.burst -= dt; fire = true; if (ai.burst <= 0) ai.cool = 0.05 + Math.random() * 0.16; }
      else if ((ai.cool -= dt) <= 0) ai.burst = 1.2 + Math.random() * 1.4;
    } else { ai.burst = 0; ai.cool = Math.max(0, ai.cool - dt); }
    if (fire) ai.mode = 'guns';
    // ---- missiles: patient, long range only, never while the cannon is doing the work ----
    j.lock = solOff < 0.3 && dist < 6000 ? j.lock + dt : 0;
    const lockNeed = 4.4 + (1 - ai.skill) * 3.6;
    if (j.lock > lockNeed && dist > MSL_MIN && dist < MSL_MAX && solOff < 0.16 && j.mslCd <= 0 && j.missiles > 0 && ai.gunT < 0.25) shoot = true;
    const closure = -(_c.normalize().dot(_vl.copy(t.vel).sub(j.vel)));
    wantSpeed = dist < 600 ? clamp(t.speed + 15, 190, 400) : dist < 2600 ? 265 : 390;
    if (spraying) wantSpeed = clamp(t.speed + 20 + Math.max(0, dist - 320) * 0.07, 200, 420); // hold the saddle instead of blowing through
    c.brake = dist < 500 && closure > 60 ? 1 : 0;
    // merge avoidance
    if (dist < 160) { aim.add(_c.set(0, 1, 0).applyQuaternion(j.quat).multiplyScalar(1.2)).normalize(); }
  } else { aim.copy(fwd); aim.y = 0; aim.normalize(); j.lock = 0; }
  if (ai.evade > 0) { // break turn
    ai.mode = 'evade';
    _c.set(ai.evadeDir, 0.25, 0).applyQuaternion(j.quat); _c.y += 0.15;
    aim.copy(fwd).multiplyScalar(0.3).add(_c).normalize(); wantSpeed = 360; fire = false;
  }
  // altitude limits & terrain avoidance override
  if (j.pos.y > 8500) aim.y -= 0.5;
  const danger = Math.min(agl, aglAhead);
  const minAgl = 320 + j.speed * 0.9;
  if (danger < minAgl) {
    const k = clamp(1 - danger / minAgl, 0, 1);
    aim.multiplyScalar(1 - k).add(_c.set(fwd.x * 0.5, 1, fwd.z * 0.5).normalize().multiplyScalar(k * 2)).normalize();
    if (k > 0.35) { fire = false; ai.mode = 'terrain'; }
  }
  if (j.speed < 150 && ai.mode !== 'terrain') { aim.y -= 0.25; aim.normalize(); }
  // steering
  _qi.copy(j.quat).invert(); _c.copy(aim).applyQuaternion(_qi);
  const offAng = Math.atan2(Math.hypot(_c.x, _c.y), -_c.z);
  let rollErr = Math.atan2(_c.x, _c.y);
  if (offAng < 0.06) { // nearly on target: fine control, keep wings where they are-ish
    rollErr = clamp(_c.x * 6, -0.5, 0.5);
    c.pitch = clamp(_c.y * 9, -0.6, 1);
    c.yaw = clamp(_c.x * 8, -1, 1);
  } else {
    if (_c.y < 0 && offAng < 0.35) rollErr = clamp(_c.x * 3, -0.6, 0.6); // small negative-g corrections instead of rolling inverted
    const pe = Math.atan2(_c.y, Math.max(-_c.z, 0.05));
    const al = Math.cos(clamp(rollErr, -1.57, 1.57));
    c.pitch = clamp(offAng < 0.35 ? pe * 4 : (al > 0.3 ? offAng * 3 * al : 0.1), -0.5, 1) * (0.72 + ai.skill * 0.28);
    c.yaw = clamp(_c.x * 2, -1, 1) * 0.5;
  }
  c.pitch = Math.min(c.pitch, clamp((j.speed - 135) / 110, 0.22, 1)); // energy management: unload when slow
  c.roll = clamp(rollErr * 2.2 - j.omega.z * -0.12, -1, 1);
  c.thr = j.speed < wantSpeed - 15 ? 1 : j.speed > wantSpeed + 25 ? 0.35 : 0.85;
  if (ai.mode === 'terrain' || ai.evade > 0) c.thr = 1;
  c.fire = fire; c.missile = shoot; c.boost = c.thr === 1 && (j.speed < wantSpeed - 60 || ai.evade > 0);
}
