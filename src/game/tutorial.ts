import * as THREE from 'three';
import type { Game } from './Game';

export interface TutState { i: number; n: number; title: string; body: string; p: number; hint: string; done: boolean; }
const V = new THREE.Vector3(), A = new THREE.Vector3();

/** Scripted flight school: one skill at a time, each finished by actually doing it. */
export class Tutorial {
  i = 0; t = 0; p = 0; ok = 0; rings: THREE.Mesh[] = []; ring = 0; mat: THREE.MeshBasicMaterial; hold = 0; fired = false; done = false; flareBase = 0;
  constructor(public g: Game) {
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 4.5, 2.2), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    const geo = new THREE.TorusGeometry(75, 2.6, 6, 48);
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(geo, this.mat); m.visible = false; g.scene.add(m); this.rings.push(m); }
  }
  steps() {
    const tch = this.g.input.usingTouch, as = this.g.input.opts.assist;
    return [
      { title: 'STEER', body: tch ? 'Slide your left thumb anywhere on the left side. Push where you want to go; the jet banks and levels itself. Fly through 4 rings.' : as ? 'Move the mouse, or use W A S D, to point where you want to go. The jet banks and levels itself. Fly through 4 rings.' : 'Pro flight model: S pulls up, W pushes down, A / D roll. Fly through 4 rings.', hint: 'stick' },
      { title: 'AFTERBURNER', body: (tch ? 'Hold BOOST' : as ? 'Hold SHIFT' : 'Hold G') + ' to light both afterburners. Reach 800 knots.', hint: 'boost' },
      { title: 'AIR BRAKE', body: (tch ? 'Hold BRAKE' : as ? 'Hold CTRL' : 'Hold B') + ' to slow down. Slower jets turn tighter. Drop below 480 knots.', hint: 'brake' },
      { title: 'CANNONS', body: (tch ? 'Hold GUN' : 'Hold SPACE or the left mouse button') + ' while the round pipper sits over the drone. Shred it.', hint: 'gun' },
      { title: 'MISSILES', body: 'Keep the drone near the middle until the ring turns red and says SHOOT, then ' + (tch ? 'tap MSL.' : 'press F or right-click.'), hint: 'msl' },
      { title: 'FLARES', body: 'A missile is chasing you! ' + (tch ? 'Tap FLARE' : 'Press X') + ' when the warning sounds, and turn hard.', hint: 'flare' },
      { title: 'COCKPIT', body: (tch ? 'Tap VIEW' : 'Press C') + ' to climb inside. Drag the screen' + (tch ? '' : ' (or hold the middle mouse button)') + ' to look around.', hint: 'view' },
    ];
  }
  state(): TutState { const s = this.steps(), c = s[Math.min(this.i, s.length - 1)]; return { i: this.i, n: s.length, title: this.done ? 'YOU ARE COMBAT READY' : c.title, body: this.done ? 'That is everything you need. Good hunting, pilot.' : c.body, p: Math.round(this.p * 50) / 50, hint: this.done ? '' : c.hint, done: this.done }; }
  placeRing(k: number, from: THREE.Vector3, dir: THREE.Vector3) {
    const m = this.rings[k], yaw = Math.atan2(dir.x, -dir.z) + (k % 2 ? 0.32 : -0.28);
    m.position.set(from.x + Math.sin(yaw) * 950, 0, from.z - Math.cos(yaw) * 950); m.position.y = Math.max(this.g.hAt(m.position.x, m.position.z), 0) + 330 + (k % 2) * 130; m.position.y = Math.max(m.position.y, from.y - 160);
    m.lookAt(from); m.visible = true;
  }
  drone(dist: number, spd: number) {
    const g = this.g, d = g.jets[1], p = g.player; p.forward(A); A.y = 0; A.normalize();
    d.pos.copy(p.pos).addScaledVector(A, dist); d.pos.y = Math.max(p.pos.y, Math.max(0, g.hAt(d.pos.x, d.pos.z)) + 450); d.quat.setFromUnitVectors(V.set(0, 0, -1), A); d.vel.copy(A).multiplyScalar(spd);
    d.alive = true; d.dying = 0; d.hp = 100; d.visual.group.visible = true; d.visual.repair(); d.visual.setDamage(100); d.omega.set(0, 0, 0); p.target = d; p.lock = 0;
  }
  next() { this.ok = 1.1; this.g.audio.chime(); }
  begin() {
    const g = this.g; this.t = 0; this.p = 0; this.hold = 0; this.fired = false;
    if (this.i === 3) this.drone(650, 190); if (this.i === 4) this.drone(2600, 220); if (this.i === 5) this.flareBase = g.player.flares = 24;
    if (this.i >= this.steps().length) { this.done = true; }
  }
  update(dt: number) {
    const g = this.g, pl = g.player; this.t += dt; pl.hp = Math.max(pl.hp, 45); this.mat.opacity = 0.65 + 0.25 * Math.sin(g.time * 5);
    if (this.done) return;
    if (this.ok > 0) { this.ok -= dt; this.p = 1; if (this.ok <= 0) { this.i++; this.begin(); } return; }
    if (this.i === 0) {
      if (this.t <= dt * 1.5) { let f = pl.pos.clone(); const d = pl.forward(new THREE.Vector3()); for (let k = 0; k < 4; k++) { this.placeRing(k, f, d); d.copy(this.rings[k].position).sub(f); f = this.rings[k].position.clone(); } }
      const r = this.rings[this.ring]; V.copy(pl.pos).sub(r.position); const dist = V.length();
      if (dist < 105) { r.visible = false; this.ring++; g.audio.chime(); g.fx.emit(r.position, 0, 0, 0, 0.5, 60, 240, 0.4, 2.4, 1.2, 2, 0); if (this.ring >= 4) this.next(); }
      else if (dist > 260 && pl.forward(A).dot(V) > 0 && dist < 1500) { // missed: bring the course back in front
        let f = pl.pos.clone(); const d = A.clone(); for (let k = this.ring; k < 4; k++) { this.placeRing(k, f, d); d.copy(this.rings[k].position).sub(f); f = this.rings[k].position.clone(); }
      }
      this.p = this.ring / 4; this.rings.forEach((q, k) => q.scale.setScalar(k === this.ring ? 1 + 0.05 * Math.sin(g.time * 6) : 0.8));
    } else if (this.i === 1) { this.p = Math.max(0, Math.min(1, (pl.speed * 1.944 - 550) / 250)); if (pl.speed * 1.944 > 800) this.next(); }
    else if (this.i === 2) { this.p = Math.max(0, Math.min(1, (780 - pl.speed * 1.944) / 300)); if (pl.speed * 1.944 < 480) this.next(); }
    else if (this.i === 3 || this.i === 4) {
      const d = g.jets[1]; this.p = this.i === 3 ? 1 - d.hp / 100 : d.alive ? pl.lock * 0.7 : 1; pl.missiles = Math.max(pl.missiles, 2); pl.ammo = 900;
      if (this.i === 3) { pl.mslCd = 1; } if (!d.alive) this.next(); else if (d.pos.distanceTo(pl.pos) > 6500) this.drone(this.i === 3 ? 650 : 2600, 200);
    } else if (this.i === 5) {
      if (this.t > 1.5 && !g.missiles.list.some(m => m.active && m.target === pl)) { if (this.fired && pl.flares < this.flareBase) this.next(); else { this.fired = true; g.trainingMissile(); } }
      this.p = pl.flares < this.flareBase ? 0.7 : 0.1;
    } else if (this.i === 6) { if (g.view === 'cockpit') this.hold += dt; this.p = Math.min(1, this.hold / 4); if (this.hold > 4) this.next(); }
  }
  shift(dx: number, dz: number) { for (const r of this.rings) { r.position.x -= dx; r.position.z -= dz; } }
}
