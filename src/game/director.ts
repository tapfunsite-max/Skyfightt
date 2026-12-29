import * as THREE from 'three';
import type { Game } from './Game';
import type { OpDef, StageDef, UnitKind } from './ops';
import { MissionUnit, unitMaterials, orientUnit, shipWake } from './units';
import { Jet } from './sim';
import { JetVisual } from './jetModel';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
export interface OpUI { name: string; call: string; stage: number; stages: number; objective: string; value: number; total: number; elapsed: number; protect?: number; takeoff?: boolean; failed?: string; }

/** Runs staged campaign objectives and owns every non-aircraft combatant. */
export class MissionDirector {
  units: MissionUnit[] = []; stage = 0; stageKills = 0; stageUnits = 0; stageTime = 0; elapsed = 0; waveT = 0; transition = 0; uid = 1; jid = 100;
  mats = unitMaterials(); mother: MissionUnit | null = null; reinforce = 0; reinforceT = 0; aceWave = false; samWindow = 0; carrier: MissionUnit | null = null; completed = false;
  constructor(public g: Game, public def: OpDef) {
    if (def.protect) this.spawnMother();
    if (def.takeoff) this.placeCarrier();
    this.beginStage();
  }
  get current(): StageDef { return this.def.stages[this.stage]; }
  targets(team = 1) { return this.units.filter(u => u.alive && u.team === team && u.kind !== 'carrier'); }
  allTargets() { return this.units.filter(u => u.kind !== 'carrier' && (u.alive || u.sink > 0)); }
  spawnMother() {
    const u = new MissionUnit(this.uid++, 'mother', 0, 'ATLAS', this.mats), p = this.g.player;
    p.forward(_a); u.pos.copy(p.pos).addScaledVector(_a, 950); u.pos.y += 180; u.quat.copy(p.quat); u.vel.set(0, 0, -u.speed).applyQuaternion(u.quat); orientUnit(u);
    this.units.push(u); this.mother = u; this.g.scene.add(u.mesh);
  }
  placeCarrier() {
    let x = 0, z = 0; for (let r = 0; r < 9000; r += 500) { let found = false; for (let a = 0; a < 6.28; a += 0.5) { const xx = Math.cos(a) * r, zz = Math.sin(a) * r; if (this.g.hAt(xx, zz) < -20) { x = xx; z = zz; found = true; break; } } if (found) break; }
    const u = new MissionUnit(this.uid++, 'carrier', 0, 'CVN-81 RESOLUTE', this.mats); u.pos.set(x, 0, z); orientUnit(u); this.units.push(u); this.carrier = u; this.g.scene.add(u.mesh);
  }
  prepareTakeoff() {
    const c = this.carrier; if (!c) return; const p = this.g.player;
    p.pos.set(c.pos.x - 10, 19.85, c.pos.z + 128); p.quat.identity(); p.vel.set(0, 0, 0); p.speed = 0; p.onGround = true; p.groundY = 19.85; p.deckMinZ = c.pos.z - 158; p.omega.set(0, 0, 0); p.hp = 100; p.visual.setGear(true);
    this.g.aimDir.set(0, 0, -1); this.g.camQuat.copy(p.quat); this.g.msg('HOLD BOOST — ROTATE AT 210 KT', '#ffe27a');
  }
  landSpot(kind: UnitKind, i: number, n: number) {
    const g = this.g, p = g.player, ahead = p.forward(_a).clone(); ahead.y = 0; ahead.normalize(); const side = _b.set(-ahead.z, 0, ahead.x);
    const base = p.pos.clone().addScaledVector(ahead, 4300 + this.stage * 1300).addScaledVector(side, (i - (n - 1) / 2) * 700);
    let best = base.clone(), score = -1e9;
    for (let k = 0; k < 90; k++) {
      const q = base.clone(); q.x += (Math.random() - 0.5) * 2500; q.z += (Math.random() - 0.5) * 2500; const h = g.hAt(q.x, q.z), s = kind === 'tower' ? h - Math.abs(h - 240) * 0.3 : -Math.abs(h - 80);
      if (h > 8 && s > score) { score = s; best = q; }
    }
    best.y = Math.max(0, g.hAt(best.x, best.z)); return best;
  }
  seaSpot(i: number, n: number) {
    const g = this.g, p = g.player, f = p.forward(_a).clone(); f.y = 0; f.normalize(); const base = p.pos.clone().addScaledVector(f, 5200 + this.stage * 900); base.x += (i - (n - 1) / 2) * 1100;
    for (let k = 0; k < 100; k++) { const q = base.clone(); q.x += (Math.random() - 0.5) * 3500; q.z += (Math.random() - 0.5) * 3500; if (g.hAt(q.x, q.z) < -15) { q.y = 0; return q; } }
    base.y = 0; return base;
  }
  spawnUnit(kind: UnitKind, i: number, n: number) {
    const u = new MissionUnit(this.uid++, kind, 1, kind === 'ship' ? 'DESTROYER' : kind === 'tower' ? 'RADAR TOWER' : kind === 'sam' ? 'SAM BATTERY' : 'AA GUN', this.mats);
    if (kind === 'ship') { u.pos.copy(this.seaSpot(i, n)); u.speed = 7; u.vel.set(0, 0, -u.speed); }
    else u.pos.copy(this.landSpot(kind, i, n));
    (u as any).stage = this.stage; orientUnit(u); this.units.push(u); this.g.scene.add(u.mesh);
    if ((kind === 'tower' || kind === 'sam') && i < 4) { // real ground defence around every site
      for (let k = 0; k < 2; k++) { const aa = new MissionUnit(this.uid++, 'aa', 1, 'GROUND FIRE', this.mats); aa.pos.copy(u.pos); aa.pos.x += 35 + k * 25; aa.pos.z += k ? -28 : 24; aa.pos.y = Math.max(0, this.g.hAt(aa.pos.x, aa.pos.z)); (aa as any).stage = -1; orientUnit(aa); this.units.push(aa); this.g.scene.add(aa.mesh); }
    }
    return u;
  }
  spawnWave(n: number, ace = false) { this.reinforce += n; this.aceWave = this.aceWave || ace; this.pumpWave(true); }
  pumpWave(initial = false) {
    const g = this.g, p = g.player, f = p.forward(_a).clone(); f.y = 0; f.normalize(); const cap = 8 + Math.round(this.def.difficulty * 4);
    while (this.reinforce > 0 && g.jets.filter(j => j.alive && j.team === 1).length < cap) {
      const i = this.reinforce--, ace = this.aceWave; let j = g.jets.find(x => x.team === 1 && !x.alive && x.dying <= 0);
      if (!j && g.jets.length < 34) { j = new Jet(this.jid++, 1, 'BANDIT ' + this.jid); j.visual = new JetVisual(g.assets[1]); g.scene.add(j.visual.group); g.jets.push(j); }
      if (!j) { this.reinforce++; break; }
      j.alive = true; j.hp = 100; j.dying = 0; j.torn = 0; j.engFire = 0; j.omega.set(0, 0, 0); j.name = ace ? 'ACE ' + i : 'BANDIT ' + this.jid++; j.visual.repair(); j.visual.setDamage(100); j.visual.group.visible = true; j.missiles = 6; j.ammo = 12000; j.flares = 24; j.kills = 0; j.ai.gunT = 0; j.ai.burst = 0; j.ai.cool = 0;
      j.ai.skill = Math.min(1, 0.4 + this.def.difficulty * 0.48 + Math.random() * 0.16 + (ace ? 0.1 : 0));
      const side = (i % 2 ? 1 : -1) * (1 + Math.floor(i / 2) * 0.25); j.pos.copy(p.pos).addScaledVector(f, 8500 + i * 550); j.pos.x += _b.set(-f.z, 0, f.x).x * side * 1800; j.pos.z += _b.z * side * 1800; j.pos.y = Math.max(g.hAt(j.pos.x, j.pos.z) + 700, p.pos.y + (i % 3 - 1) * 400);
      j.quat.setFromUnitVectors(new THREE.Vector3(0, 0, -1), _c.copy(p.pos).sub(j.pos).normalize()); j.vel.copy(p.pos).sub(j.pos).normalize().multiplyScalar(340); j.speed = 340; j.mslCd = 12 + Math.random() * 12; // new arrivals fight with the cannon first, missiles stay in reserve
      j.target = this.mother && Math.random() < 0.65 ? this.mother : p;
      if (!initial) break;
    }
    if (initial) g.msg('AWACS: NEW BANDIT WAVE INBOUND', '#ffb15a');
  }
  beginStage() {
    const s = this.current; if (!s) return;
    this.stageKills = this.stageUnits = 0; this.stageTime = 0; this.waveT = 45;
    const pl = this.g.player; pl.missiles = Math.min(this.def.kind === 'naval' || this.def.kind === 'strike' ? 12 : 8, pl.missiles + 6); pl.ammo = Math.max(pl.ammo, 1200); pl.flares = Math.max(pl.flares, 30); // between-phase rearm keeps long sorties winnable
    if (this.stage > 0) this.g.msg('AWACS: REARM COMPLETE — NEXT PHASE', '#7fd4ff');
    if (s.kind === 'units') for (let i = 0; i < s.count; i++) this.spawnUnit(s.unit!, i, s.count);
    if (s.wave) this.spawnWave(s.wave, this.def.difficulty > 0.9 && this.stage > 0);
    if (s.kind === 'takeoff' && this.g.phase === 'playing') this.prepareTakeoff();
    this.g.msg(`OBJECTIVE: ${s.label}`, '#9dffb0');
  }
  onJetKilled(j: Jet) { if (this.completed || j.team !== 1) return; if (this.current?.kind === 'jets') this.stageKills++; }
  damageUnit(u: MissionUnit, dmg: number, by: any, p: THREE.Vector3, blast = false) {
    if (!u.alive || this.completed) return;
    if (by && !by.isPlayer) dmg *= u.team === 0 ? 0.8 : 0.5;
    u.hp -= dmg; this.g.fx.sparks(p, u.vel, blast ? 28 : 8, blast ? 2 : 1);
    if (by?.isPlayer) { this.g.hitT = this.g.time; this.g.audio.marker(); }
    if (u.hp <= 0) {
      u.alive = false; u.hp = 0; u.deadT = 0; u.sink = u.kind === 'ship' ? 35 : 0;
      this.g.fx.explosion(u.pos.clone().add(_a.set(0, u.kind === 'tower' ? 18 : 5, 0)), u.vel, u.kind === 'ship' ? 2.2 : u.kind === 'mother' ? 2.8 : 0.9);
      this.g.msg(`${by?.isPlayer ? 'YOU' : by?.name || 'VIPER'} destroyed ${u.name}`, by?.team === 0 ? '#9dffb0' : '#ff8a7a');
      if (u.kind === 'tower') { u.mesh.rotation.z = 0.35; u.mesh.position.y -= 4; }
      if ((u as any).stage === this.stage && this.current?.kind === 'units') this.stageUnits++;
      if (u === this.mother) this.fail('ATLAS WAS DESTROYED');
      for (const j of this.g.jets) if (j.target === u) j.target = null;
    }
  }
  fail(reason: string) { if (this.completed) return; this.completed = true; this.g.completeMission(false, reason); }
  unitAI(u: MissionUnit, dt: number) {
    const g = this.g; u.mslWarn = Math.max(0, u.mslWarn - dt); u.fireCd -= dt; u.samCd -= dt;
    for (const r of u.rotors) r.rotation.y += dt * (u.kind === 'tower' ? 0.45 : 0.9);
    const camD2 = u.pos.distanceToSquared(g.camera.position); u.mesh.visible = camD2 < (u.kind === 'aa' || u.kind === 'sam' ? 8e6 : 4e8);
    if (!u.alive) {
      u.deadT += dt;
      if (u.kind === 'ship' && u.sink > 0) { u.sink -= dt; u.pos.y -= dt * (u.deadT > 5 ? 0.6 : 0.1); u.mesh.rotation.z += dt * 0.012; if (u.deadT % 0.2 < dt) g.fx.emit(u.pos, 0, 7, 0, 3, 10, 32, 0.04, 0.04, 0.04, 1, 0.5); }
      if (u.deadT < 12 && Math.random() < dt * 8) g.fx.emit(u.pos.clone().add(_a.set((Math.random() - 0.5) * u.radius, 6, (Math.random() - 0.5) * u.radius)), 0, 8, 0, 3, 5, 20, 0.05, 0.045, 0.04, 1, 0.5);
      orientUnit(u); if (u.kind === 'tower') { u.mesh.rotation.z = 0.45; u.mesh.position.y -= 3; } return;
    }
    if (u.kind === 'ship') {
      u.pos.addScaledVector(u.vel, dt); u.wake += dt; if (u.wake > 0.18 && u.pos.distanceToSquared(g.camera.position) < 4e6) { u.wake = 0; shipWake(u, g.fx); }
    } else if (u.kind === 'mother') {
      const h = Math.max(g.hAt(u.pos.x, u.pos.z) + 1000, 1800); u.vel.y = THREE.MathUtils.clamp((h - u.pos.y) * 0.08, -25, 25); u.pos.addScaledVector(u.vel, dt);
    }
    orientUnit(u);
    if (u.team !== 1 || g.phase !== 'playing') return;
    const p = g.player; if (!p.alive) return; const d = u.pos.distanceTo(p.pos);
    if (u.samCd <= 0 && this.samWindow <= 0 && g.missiles.list.filter(m => m.active && m.owner?.isUnit).length < 3 && (u.kind === 'sam' || u.kind === 'tower' || u.kind === 'ship') && d < 7800) {
      this.samWindow = 3.2 - this.def.difficulty * 1.2;
      u.samCd = (u.kind === 'sam' ? 9 : 15) + Math.random() * 7; _a.copy(u.pos); _a.y += u.kind === 'tower' ? 32 : 6;
      // launch with a shallow upward rail orientation, then let the seeker take over
      const oldQ = u.quat.clone(); u.quat.setFromUnitVectors(new THREE.Vector3(0, 0, -1), _b.copy(p.pos).sub(u.pos).normalize()); g.missiles.launch(u as any, _c.set(0, 0, 0), p); u.quat.copy(oldQ);
      g.msg('SAM LAUNCH — DEFEND', '#ff6a5a');
    }
    if (u.fireCd <= 0 && d < (u.kind === 'ship' ? 2400 : 1700)) {
      u.fireCd = u.kind === 'ship' ? 0.09 : 0.12 + Math.random() * 0.15;
      const tof = d / 950; _a.copy(p.pos).addScaledVector(p.vel, tof * 0.85).sub(u.pos).normalize();
      const spread = u.kind === 'aa' ? 0.025 : 0.018; _a.x += (Math.random() - 0.5) * spread; _a.y += (Math.random() - 0.5) * spread; _a.z += (Math.random() - 0.5) * spread; _a.normalize();
      _b.copy(u.pos); _b.y += u.kind === 'tower' ? 28 : u.kind === 'ship' ? 12 : 4; _b.addScaledVector(_a, 5);
      g.tracers.fire(u as any, _b, _a.multiplyScalar(950).add(u.vel));
      if (u.kind === 'aa' && Math.random() < 0.2) g.fx.emit(_b, 0, 0, 0, 0.08, 1.5, 3, 20, 10, 3, 0, 0);
    }
  }
  update(dt: number) {
    if (this.completed) return;
    this.elapsed += dt; this.stageTime += dt; this.samWindow -= dt; this.reinforceT -= dt;
    if (this.reinforce > 0 && this.reinforceT <= 0) { this.reinforceT = 1.1; this.pumpWave(); if (!this.reinforce) this.aceWave = false; }
    for (const u of this.units) this.unitAI(u, dt);
    const s = this.current; if (!s) return;
    if (s.kind === 'survive') { this.waveT -= dt; if (this.waveT <= 0 && this.stageTime < s.count - 25) { this.waveT = 55; this.spawnWave(Math.min(4, s.wave || 3), this.def.difficulty > 0.9); } }
    if (this.transition > 0) { this.transition -= dt; if (this.transition <= 0) { this.stage++; this.beginStage(); } return; }
    let done = false;
    if (s.kind === 'jets') done = this.stageKills >= s.count;
    else if (s.kind === 'units') done = this.stageUnits >= s.count;
    else if (s.kind === 'survive') done = this.stageTime >= s.count && !!this.mother?.alive;
    else if (s.kind === 'takeoff') done = !this.g.player.onGround && this.g.player.pos.y > (this.carrier?.pos.y || 0) + 65;
    if (done) {
      if (this.stage >= this.def.stages.length - 1) { this.completed = true; this.g.completeMission(true); }
      else { this.transition = 2.5; this.g.banner = { text: 'OBJECTIVE COMPLETE', t: this.g.time, color: '#9dffb0' }; this.g.audio.chime(); }
    }
  }
  ui(): OpUI {
    const s = this.current; let v = 0, total = s?.count || 1;
    if (s?.kind === 'jets') v = this.stageKills; else if (s?.kind === 'units') v = this.stageUnits; else if (s?.kind === 'survive') v = Math.min(s.count, Math.floor(this.stageTime)); else if (s?.kind === 'takeoff') v = this.g.player.onGround ? 0 : 1;
    return { name: this.def.name, call: this.def.call, stage: this.stage + 1, stages: this.def.stages.length, objective: s?.label || 'Complete', value: v, total, elapsed: this.elapsed, protect: this.mother ? Math.max(0, Math.round(this.mother.hp / this.mother.maxHp * 100)) : undefined, takeoff: this.def.takeoff };
  }
  shift(dx: number, dz: number) { for (const u of this.units) { u.pos.x -= dx; u.pos.z -= dz; orientUnit(u); } }
}
