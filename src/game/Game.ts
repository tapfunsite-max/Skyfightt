import * as THREE from 'three';
// @ts-ignore vite inline worker
import TerrainWorker from './terrainWorker?worker&inline';
import { U, ATMO_GLSL, atmoUniforms, setSun, bakeSkyLUT, createSky, buildEnvMap } from './atmosphere';
import { Terrain, ROOT } from './terrain';
import { heightAt, forestAt, genCloudNoise, genWeather, genDetailNoise, genWaves } from './terrainGen';
import { Post } from './post';
import { buildJetAssets, JetVisual, GUN } from './jetModel';
import type { JetAssets } from './jetModel';
import { EYE } from './jetTextures';
import { Cockpit } from './cockpit';
import { Jet, aiThink, flyAssisted, updateTurn, TURN_YAW, TURN_PITCH } from './sim';
import type { TurnRequest } from './sim';
import { Particles, Tracers, Missiles, Trails, Debris, Sparks, MachFX } from './fx';
import { Tutorial } from './tutorial';
import type { TutState } from './tutorial';
import { drawHUD } from './hud';
import type { Input } from './input';
import type { GameAudio } from './audio';
import { TIMES } from './settings';
import { MissionDirector } from './director';
import type { OpUI } from './director';
import { opById, RADIO } from './ops';
import { Radio } from './radio';
import type { Gfx, Mission } from './settings';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();
const _m = new THREE.Matrix4(), _qi = new THREE.Quaternion(), _lo = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
export interface UIState { phase: string; progress: number; allies: number; enemies: number; kills: number; canTakeover: boolean; fps: number; scale: number; tut?: TutState; hp: number; op?: OpUI; cine?: { title: string; sub: string; speaker: string; line: string; t: number }; result?: { won: boolean; reason: string; time: number; kills: number }; }

export class Game {
  renderer!: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, 1, 2, 60000); nearCam = new THREE.PerspectiveCamera(62, 1, 0.05, 60);
  post!: Post; terrain!: Terrain; fx!: Particles; tracers!: Tracers; missiles!: Missiles; cockpit!: Cockpit; sun!: THREE.DirectionalLight;
  jets: Jet[] = []; player!: Jet; assets: JetAssets[] = []; workers: Worker[] = [];
  view: 'chase' | 'cockpit' = 'chase'; phase = 'loading'; progress = 0; paused = false;
  time = 0; last = 0; raf = 0; offX = 24000; offZ = -6000; disposed = false;
  feed: { text: string; t: number; color: string }[] = []; banner = { text: '', t: 0, color: '#fff' };
  camQuat = new THREE.Quaternion(); camPos = new THREE.Vector3(); shake = 0; gLoc = 0; flash = 0; deadT = 0; warnPull = false;
  hudCtx: CanvasRenderingContext2D; fpsAvg = 60; dynScale = 1; dynT = 0; frameAcc = 0; lastUI = ''; lockTone = 0; w = 1; h = 1; hudScale = 1;
  windX = 0; windZ = 0; ft = 0.016; dtR = 0.0167;
  ops: MissionDirector | null = null; radio: Radio | null = null; movieKey = -1; introT = 0; cineK = -1; cineAnchor = new THREE.Vector3(); result: { won: boolean; reason: string; time: number; kills: number } | null = null; track = 0; turn: TurnRequest = { x: 0, y: 0, held: false, mouse: false };
  trails!: Trails; debris!: Debris; tut: Tutorial | null = null; motes!: THREE.LineSegments; aimDir = new THREE.Vector3(0, 0, -1); hurt = 0; hitT = -9; killT = -9; hurtDirs: { a: number; t: number }[] = []; nearT = 0; flakT = 3; lcT = 9; lcSide = 1; boostK = 0; wasBoost = false; camDist = 17; mach = new Map<object, { fx: MachFX; acc: number; k: number; pm: number }>(); mouseCam = 0; agl = 1000;
  trigCam = new THREE.PerspectiveCamera(5, 1, 0.01, 0.02); trigRT = new THREE.WebGLRenderTarget(1, 1);
  layerize(o: THREE.Object3D, layer: number) { o.traverse((c: any) => { c.layers.set(layer); if (c.castShadow) c.layers.enable(3); }); }
  constructor(public canvas: HTMLCanvasElement, public hudCanvas: HTMLCanvasElement, public gfx: Gfx, public mission: Mission, public input: Input, public audio: GameAudio, public onUI: (s: UIState) => void) {
    this.hudCtx = hudCanvas.getContext('2d')!;
    this.trigCam.position.set(0, -1e6, 0); this.trigCam.layers.set(3); this.trigCam.updateMatrixWorld();
  }
  ui() {
    const s: UIState = { phase: this.phase, progress: Math.round(this.progress * 100) / 100, allies: this.jets.filter(j => j.team === 0 && j.alive).length, enemies: this.jets.filter(j => j.team === 1 && j.alive).length, kills: this.jets.filter(j => j.team === 0).reduce((n, j) => n + (j.isPlayer ? j.kills : 0), 0), canTakeover: this.phase === 'dead' && this.deadT > 2 && this.jets.some(j => j.team === 0 && j.alive), fps: Math.round(this.fpsAvg), scale: Math.round(this.dynScale * this.gfx.renderScale * 100), tut: this.tut ? this.tut.state() : undefined, hp: this.player ? Math.round(this.player.hp) : 100, op: this.ops?.ui(), cine: this.phase === 'intro' ? this.cineInfo() : undefined, result: this.result || undefined };
    const k = JSON.stringify(s); if (k !== this.lastUI) { this.lastUI = k; this.onUI(s); }
  }
  async init() {
    const g = this.gfx; if (this.mission.attract) g.fpsCap = 30; // cinematic menu motion at half the battery cost
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!this.disposed) { this.setPaused(true); this.onLost?.(); } });
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    r.autoClear = false; r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = g.shadows > 0; r.shadowMap.autoUpdate = false; r.shadowMap.type = THREE.PCFShadowMap;
    const tod = TIMES[this.mission.time];
    setSun(tod.elev, tod.az); bakeSkyLUT();
    U.uCovT.value = [0.72, 0.56, 0.44, 0.3][this.mission.clouds];
    U.uViewDist.value = (g.viewRoots + 0.45) * ROOT;
    this.progress = 0.05; this.ui();
    // workers + noise textures
    let noise: { n3: Uint8Array; w: Uint8Array; d: Uint8Array; v: Uint8Array };
    try {
      const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2));
      for (let i = 0; i < n; i++) this.workers.push(new TerrainWorker());
      noise = await new Promise((res, rej) => {
        const w = this.workers[0];
        const h = (e: MessageEvent) => { if (e.data.type === 'noise') { w.removeEventListener('message', h); res(e.data); } };
        w.addEventListener('message', h); w.addEventListener('error', rej, { once: true });
        w.postMessage({ type: 'noise', s3: 64, sw: 256, sd: 256 });
      });
    } catch {
      this.workers.forEach(w => w.terminate()); this.radio?.stop(); this.workers = [];
      noise = { n3: genCloudNoise(48), w: genWeather(256), d: genDetailNoise(256), v: genWaves(256) };
    }
    if (this.disposed) return;
    this.progress = 0.3; this.ui();
    const s3 = Math.round(Math.cbrt(noise.n3.length / 4));
    const n3 = new THREE.Data3DTexture(noise.n3, s3, s3, s3); n3.format = THREE.RGBAFormat; n3.minFilter = n3.magFilter = THREE.LinearFilter; n3.wrapS = n3.wrapT = n3.wrapR = THREE.RepeatWrapping; n3.needsUpdate = true;
    const mk2 = (d: Uint8Array, mips: boolean) => { const t = new THREE.DataTexture(d, 256, 256, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips; t.needsUpdate = true; return t; };
    U.uWeather.value = mk2(noise.w, false); U.uNoise.value = mk2(noise.d, true); U.uWaves.value = mk2(noise.v, true); U.uWaves.value.anisotropy = 4;
    (U.uNoise.value as THREE.Texture).anisotropy = Math.min(4, r.capabilities.getMaxAnisotropy());
    this.post = new Post(r, g, n3);
    await new Promise(res => setTimeout(res, 20));
    // scene
    const sc = this.scene;
    sc.environment = buildEnvMap(r);
    const sunC = U.uSunColor.value as THREE.Vector3, mx = Math.max(sunC.x, sunC.y, sunC.z);
    this.sun = new THREE.DirectionalLight(new THREE.Color(sunC.x / mx, sunC.y / mx, sunC.z / mx), mx * Math.PI);
    this.sun.layers.enableAll(); this.sun.castShadow = g.shadows > 0;
    const ms = g.shadows > 1 ? 2048 : 1024; this.sun.shadow.mapSize.set(ms, ms); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.015;
    sc.add(this.sun, this.sun.target);
    const sky = createSky(); sky.layers.set(0); sc.add(sky);
    this.terrain = new Terrain(g, this.workers, U.uSunDir.value, r.getContext().getParameter((r.getContext() as WebGL2RenderingContext).MAX_ARRAY_TEXTURE_LAYERS) || 256); this.terrain.shift(this.offX, this.offZ); sc.add(this.terrain.group);
    this.fx = new Particles(Math.round(5000 * g.particles)); sc.add(this.fx.points); this.fx.streaks = new Sparks(g.particles < 1 ? 500 : 1100); sc.add(this.fx.streaks.mesh);
    this.trails = new Trails(g.particles < 1 ? 40 : 72); sc.add(this.trails.mesh); this.makeMotes();
    this.tracers = new Tracers(); sc.add(this.tracers.mesh);
    this.progress = 0.4; this.ui();
    await new Promise(res => setTimeout(res, 20));
    const aniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.assets = [buildJetAssets(0, g.textureRes, aniso), buildJetAssets(1, g.textureRes, aniso)];
    this.missiles = new Missiles(sc, this.assets[0].missile, this.fx, this.trails); this.missiles.onIgnite = m => { const d = m.pos.distanceTo(this.camera.position); if (m.owner.isPlayer) { this.audio.ignite(); this.shake = Math.min(1.2, this.shake + 0.55); } else if (d < 1500) this.audio.missile(300 / Math.max(300, d)); };
    this.debris = new Debris(sc, this.assets[0].vcMat, g.particles < 1 ? 20 : 40);
    this.cockpit = new Cockpit(this.assets[0].spec);
    this.progress = 0.55; this.ui();
    // spawn the strike package; campaign waves are added by the mission director
    const diff = this.mission.difficulty, op = opById(this.mission.opId);
    const tut = !!this.mission.tutorial; let base = 900;
    const counts = tut ? [1, 1] : op ? [op.allies, Math.max(2, Math.ceil(op.enemies * 0.5))] : [10, 10];
    const sep = this.mission.attract ? 3600 : op ? 12500 : 15000;
    for (let z = 1500; z > -8000; z -= 500) for (let x = -900; x <= 900; x += 450) base = Math.max(base, this.hAt(x, z) + 520); base = Math.min(base, 2600);
    for (let t = 0; t < 2; t++) for (let i = 0; i < counts[t]; i++) {
      const j = new Jet(t * 10 + i, t, t === 0 ? (i === 0 ? 'YOU' : 'VIPER ' + (i + 1)) : tut ? 'DRONE' : 'BANDIT ' + (i + 1));
      const lx = ((i % 5) - 2) * 75, lz = Math.floor(i / 5) * 130 + Math.abs((i % 5) - 2) * 45;
      j.pos.set(t === 0 ? lx + 150 : -lx, base + (i % 3) * 40 + t * 160, t === 0 ? lz : -sep - lz); j.drone = tut && t === 1;
      if (t === 0 && i === 0) { j.pos.set(0, base, 60); }
      if (this.mission.attract && t === 1 && i < 3) { j.pos.set((i - 1) * 360, base + (i - 1) * 120, -650 - i * 240); j.vel.set(0, 0, 320); }
      if (t === 1) j.quat.setFromAxisAngle(WORLD_UP, Math.PI);
      j.vel.set(0, 0, t === 0 ? -310 : 310); j.speed = 310;
      j.ai.skill = Math.min(1, (t === 1 ? 0.38 + diff * 0.5 : 0.43) + Math.random() * 0.16);
      j.mslCd = t === 0 && i === 0 ? 0 : 8 + Math.random() * 14;
      if (t === 1 || i > 0) j.ammo = 12000; // AI pilots fight with the cannon first; they need the rounds to do it
      j.ai.evadeDir = Math.random() < 0.5 ? -1 : 1;
      j.visual = new JetVisual(this.assets[t]); sc.add(j.visual.group);
      this.jets.push(j);
    }
    if (tut) { this.tut = new Tutorial(this); this.jets[1].pos.z -= 30000; }
    this.tracers.near = d => { if (this.time - this.nearT > 0.09) { this.nearT = this.time; this.audio.zip(); this.shake = Math.min(1, this.shake + 0.22 * (1 - d / 45)); } };
    this.setPlayer(this.jets[0]);
    if (op) this.ops = new MissionDirector(this, op);
    if (this.mission.attract) this.player.isPlayer = false;
    this.radio = new Radio(this.audio);
    this.camPos.copy(this.player.pos).add(_a.set(0, 5, 17)); this.camQuat.copy(this.player.quat);
    this.camera.position.copy(this.camPos);
    this.resize();
    this.camPos.copy(this.player.pos); this.camera.position.copy(this.player.pos).add(new THREE.Vector3(30, 6, 20));
    this.phase = 'streaming';
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }
  setPlayer(j: Jet) {
    if (this.player) { this.player.isPlayer = false; this.player.visual.shadows(false); }
    this.player = j; j.isPlayer = true; j.name = 'YOU';
    j.visual.setHi(true); j.visual.shadows(this.gfx.shadows > 0);
    j.visual.hi.add(this.cockpit.group, this.cockpit.glassGroup);
    this.cockpit.setLayers(this.gfx.shadows > 0);
    this.applyView();
  }
  applyView() {
    const ck = this.view === 'cockpit' && this.player.alive, v = this.player.visual;
    for (const j of this.jets) if (j !== this.player) { j.visual.hi.traverse(o => o.layers.set(0)); j.visual.ext.visible = true; j.visual.canopy.visible = true; }
    this.layerize(v.hi, ck ? 1 : 0);
    v.ext.visible = !ck; v.canopy.visible = !ck;
    this.cockpit.group.visible = ck; this.cockpit.glassGroup.visible = ck;
    this.cockpit.setLayers(this.gfx.shadows > 0);
    this.camera.near = ck ? 9 : 2; this.camera.updateProjectionMatrix();
  }
  toggleView() { this.view = this.view === 'chase' ? 'cockpit' : 'chase'; this.applyView(); }
  resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    if (!w || !h || !this.renderer || !this.post) return;
    this.w = w; this.h = h;
    let dpr = Math.min(window.devicePixelRatio || 1, 2); const cap = this.input.usingTouch ? 1.35e6 : 3.7e6; dpr = Math.min(dpr, Math.sqrt(cap / (w * h))); // cap pixels, not quality
    this.renderer.setPixelRatio(dpr * this.gfx.renderScale * this.dynScale);
    this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.setSize(Math.max(2, s.x), Math.max(2, s.y));
    this.camera.aspect = this.nearCam.aspect = w / h; this.camera.updateProjectionMatrix(); this.nearCam.updateProjectionMatrix();
    this.hudScale = Math.min(dpr, 1.6);
    this.hudCanvas.width = Math.round(w * this.hudScale); this.hudCanvas.height = Math.round(h * this.hudScale);
  };
  applyGfx(g: Gfx) {
    if (this.mission.attract) g.fpsCap = Math.min(g.fpsCap || 30, 30);
    const shadowChange = (g.shadows > 0) !== (this.gfx.shadows > 0);
    Object.assign(this.gfx, g);
    if (!this.renderer) return;
    this.post.gfx = this.gfx; this.post.buildMaterials();
    U.uViewDist.value = (g.viewRoots + 0.45) * ROOT;
    this.renderer.shadowMap.enabled = g.shadows > 0; this.sun.castShadow = g.shadows > 0;
    if (shadowChange) { this.scene.traverse((o: any) => { if (o.material && o.material.isMeshStandardMaterial) o.material.needsUpdate = true; }); this.player.visual.shadows(g.shadows > 0); this.cockpit.setLayers(g.shadows > 0); }
    this.dynScale = 1; this.resize();
  }
  msg(text: string, color = '#e8f0ff') { this.feed.push({ text, t: this.time, color }); if (this.feed.length > 5) this.feed.shift(); }
  completeMission(won: boolean, reason = '') {
    if (this.phase === 'won' || this.phase === 'lost') return;
    this.phase = won ? 'won' : 'lost'; this.result = { won, reason: reason || (won ? 'ALL OBJECTIVES COMPLETE' : 'STRIKE PACKAGE LOST'), time: this.ops?.elapsed || this.time, kills: this.player?.kills || 0 };
    this.banner = { text: won ? 'MISSION ACCOMPLISHED' : 'MISSION FAILED', t: this.time + 1e6, color: won ? '#9dffb0' : '#ff8a7a' };
    this.input.mouseFire = false; this.radio?.stop(); if (document.pointerLockElement) document.exitPointerLock();
    if (won && this.mission.opId) try { const k = 'ss_ops', v = JSON.parse(localStorage.getItem(k) || '{}'); const old = v[this.mission.opId]; if (!old || this.result.time < old) { v[this.mission.opId] = Math.round(this.result.time); localStorage.setItem(k, JSON.stringify(v)); } } catch { /* storage optional */ }
  }
  introLines() { const op = opById(this.mission.opId), call = op?.call || 'VIPER'; if (!op) return RADIO; const last = op.kind === 'strike' ? 'Ground radar is active. Expect SAMs and ground fire — commit on my mark.' : op.kind === 'naval' ? 'The fleet is weapons hot. Watch the CIWS — commit on my mark.' : op.kind === 'escort' ? 'Atlas is your responsibility. Nothing gets through — weapons free.' : op.kind === 'carrier' ? 'Resolute has turned into the wind. Launch on my mark — weapons free.' : 'Bandits are painting us. Commit on my mark — weapons free.'; return [['AWACS', `${call} flight, check in. Combat spread, hold formation.`], ['LEAD', `${call} copies. Package is airborne, weapons are hot.`], ['WINGMAN', 'Two is visual. Keep it tight, watch the low sun.'], ['AWACS', last]]; }
  cineInfo() { const op = opById(this.mission.opId), i = Math.min(3, Math.floor(this.introT / 3)), r = this.introLines()[i]; return { title: op ? `OPERATION ${String(op.id).padStart(2, '0')} — ${op.name.toUpperCase()}` : 'OPERATION — TEN AGAINST TEN', sub: op ? `${op.region.toUpperCase()}  /  ${op.call} FLIGHT` : 'MERIDIAN STRAIT  /  VIPER FLIGHT', speaker: r[0], line: r[1], t: this.introT }; }
  updateIntro(dt: number) {
    this.introT += dt; this.time += dt; U.uTime.value = this.time;
    const k = Math.min(3, Math.floor(this.introT / 3)); if (k !== this.cineK) { this.cineK = k; this.radio?.say(this.introLines()[k][1]); }
    if (this.cineAnchor.lengthSq() === 0) this.cineAnchor.copy(this.player.pos);
    this.cineAnchor.z -= 310 * dt;
    let n = 0; for (const j of this.jets) if (j.team === 0) {
      const row = Math.floor((n + 1) / 2), sg = n === 0 ? 0 : n % 2 ? -1 : 1, ox = n === 0 ? 0 : sg * (58 + row * 26), oz = n === 0 ? 0 : row * 78 + 35;
      j.pos.copy(this.cineAnchor).add(_a.set(ox, (n % 3) * 14, oz)); j.quat.identity(); j.vel.set(0, 0, -310); j.speed = 310; j.visual.group.position.copy(j.pos); j.visual.group.quaternion.copy(j.quat); n++;
    } else { j.pos.addScaledVector(j.vel, dt); }
    if (this.introT >= 12) this.finishIntro();
  }
  finishIntro() { if (this.phase !== 'intro') return; this.phase = 'playing'; this.introT = 12; this.radio?.stop(); if (this.ops?.def.takeoff) this.ops.prepareTakeoff(); this.banner = { text: 'WEAPONS FREE', t: this.time, color: '#ffe27a' }; }
  movieCamera(dt: number) {
    const cam = this.camera; let subject = this.player, shot = 0, phaseT = 0;
    if (this.phase === 'intro') { shot = Math.min(3, Math.floor(this.introT / 3)); phaseT = (this.introT % 3) / 3; }
    else { const alive = this.jets.filter(j => j.alive); if (!alive.length) return; shot = Math.floor(this.time / 3.8) % 4; subject = alive[Math.floor(this.time / 3.8) % alive.length]; phaseT = (this.time % 3.8) / 3.8; }
    const q = subject.quat, t = this.phase === 'intro' ? this.introT : this.time;
    const offsets = this.phase === 'intro' ? [[150, 25, 80], [0, 15, -150], [15, 2.5, 17], [0, 70, 260]] : [[18, 4.5, 25], [14, 2.5, -42], [-9, 1.8, 15], [0, 30, 34]], o = offsets[shot];
    _a.set(o[0] * (shot === 0 ? 1 + phaseT * 0.25 : 1), o[1], o[2] + phaseT * (shot === 1 ? 16 : -4)).applyQuaternion(q).add(subject.pos);
    if (this.phase === 'attract' && shot === 3) _a.set(Math.sin(t * 0.25) * 34, 10, Math.cos(t * 0.25) * 34).add(subject.pos);
    const key = (this.phase === 'intro' ? 100 : 0) + shot + this.jets.indexOf(subject) * 8;
    if (key !== this.movieKey) { this.movieKey = key; cam.position.copy(_a); } else cam.position.lerp(_a, Math.min(1, dt * 10));
    cam.up.copy(WORLD_UP);
    if (this.phase === 'intro') { if (shot === 2 && this.jets[1]) _b.copy(this.jets[1].pos); else _b.copy(this.cineAnchor).add(_c.set(0, 0, 72)); }
    else { _b.copy(subject.pos).addScaledVector(subject.vel, 0.035); }
    cam.lookAt(_b); cam.fov = this.phase === 'intro' ? [38, 36, 54, 40][shot] : shot === 1 ? 50 : 56;
    const gh = Math.max(0, this.hAt(cam.position.x, cam.position.z)); if (cam.position.y < gh + 8) cam.position.y = gh + 8;
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); this.nearCam.fov = cam.fov; this.nearCam.position.copy(cam.position); this.nearCam.quaternion.copy(cam.quaternion); this.nearCam.updateProjectionMatrix(); this.nearCam.updateMatrixWorld(true);
  }
  damageAny(j: any, dmg: number, by: any, p: THREE.Vector3, blast = false) { if (j.isUnit) this.ops?.damageUnit(j, dmg, by, p, blast); else this.damage(j, dmg, by, p, blast); }
  makeMotes() { // air rushing past: GPU-wrapped streaks, no CPU cost
    const n = this.gfx.particles < 1 ? 120 : 260, P = new Float32Array(n * 6), E = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); P.set([x, y, z, x, y, z], i * 6); E[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aE', new THREE.BufferAttribute(E, 1));
    const m = new THREE.ShaderMaterial({ uniforms: atmoUniforms({ uC: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() }, uA: { value: 0 } }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `${ATMO_GLSL} attribute float aE; uniform vec3 uC; uniform vec3 uV; uniform float uA; varying vec3 vC; void main(){ vec3 p = (fract(position - uC/90.0) - 0.5)*90.0; float d = length(p); p += uV*aE; vC = (uSunColor*0.09 + uAmbSky*0.25)*uA*smoothstep(45.0, 25.0, d)*smoothstep(3.0, 9.0, d)*(1.0 - aE*0.85); gl_Position = projectionMatrix*viewMatrix*vec4(p + cameraPosition, 1.0); }`,
      fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }' });
    this.motes = new THREE.LineSegments(g, m); this.motes.frustumCulled = false; this.motes.renderOrder = 8; this.scene.add(this.motes);
  }
  damage(j: Jet, dmg: number, by: Jet | null, p: THREE.Vector3, blast = false) {
    if (!j.alive) return;
    if (j.isPlayer) dmg *= this.tut ? 0.15 : 0.42 + 0.33 * this.mission.difficulty;
    if (by && !by.isPlayer) dmg *= j.isPlayer ? 0.8 : 0.68;
    const before = j.hp; j.hp -= dmg; j.lastHitBy = by; j.hurtT = this.time;
    // place the wound on the hull, then throw sparks and skin from exactly there
    _q.copy(j.quat).invert(); const loc = _c.copy(p).sub(j.pos).applyQuaternion(_q).clone(); if (!blast) loc.set((Math.random() - 0.5) * 7, loc.y, -3 + Math.random() * 9); else loc.multiplyScalar(0.35);
    j.visual.hit(loc, blast); j.visual.setDamage(j.hp); const wp = loc.clone().applyQuaternion(j.quat).add(j.pos);
    this.fx.sparks(wp, j.vel, blast ? 34 : 13, blast ? 1.8 : 1); if (blast || Math.random() < 0.3) this.debris.spawn(wp, j.vel, blast ? 5 : 1, blast ? 60 : 26, blast);
    const cross = (h: number) => before > h && j.hp <= h, W = j.visual.assets.spec.wing.tip.x;
    if (cross(48) || cross(22)) { const sd = j.torn || (loc.x < 0 ? -1 : 1); j.torn = sd; if (j.visual.tear(sd, j.hp <= 22 ? W * 0.52 : W * 0.78)) { _a.set(sd * W * 0.8, 0, 2.5).applyQuaternion(j.quat).add(j.pos); this.debris.spawn(_a, j.vel, 7, 40, true); this.fx.sparks(_a, j.vel, 30, 1.6); if (j.isPlayer) { this.msg('WING DAMAGE', '#ff8a5a'); this.audio.explosion(0.4); } } }
    if (cross(30)) { j.engFire = 1; if (j.isPlayer) this.msg('ENGINE FIRE', '#ff6a3a'); }
    if (j.isPlayer) {
      this.hurt = Math.min(1, this.hurt + (blast ? 0.8 : 0.3)); this.shake = Math.min(1.6, this.shake + (blast ? 1.2 : 0.45)); this.audio.hit(); try { navigator.vibrate?.(blast ? 90 : 25); } catch { /* unsupported */ }
      if (by) { _b.copy(by.pos).sub(j.pos).applyQuaternion(_q.copy(this.camera.quaternion).invert()); this.hurtDirs.push({ a: Math.atan2(_b.x, -_b.z), t: this.time }); if (this.hurtDirs.length > 6) this.hurtDirs.shift(); }
    } else if (by && by.isPlayer) { this.hitT = this.time; this.audio.marker(); }
    if (j.hp <= 0) this.kill(j, by);
  }
  kill(j: Jet, by: Jet | null) {
    if (!j.alive) return;
    j.alive = false; j.dying = 14; j.hp = 0; j.ai.evadeDir = Math.random() < 0.5 ? -1 : 1; j.engFire = 0;
    this.fx.explosion(j.pos, j.vel, 1); this.debris.spawn(j.pos, j.vel, 12, 80, true); j.visual.setDamage(0); j.torn = j.torn || j.ai.evadeDir; j.visual.tear(j.torn, 1.75);
    const d = j.pos.distanceTo(this.camera.position);
    this.audio.explosion(Math.min(1, 600 / Math.max(d, 100))); if (d < 500) this.shake = Math.min(1.5, this.shake + (1 - d / 500));
    if (by) { by.kills++; this.msg(`${by.name}  ✕  ${j.name}`, by.team === 0 ? '#7fd4ff' : '#ff8a7a'); if (by.isPlayer) { this.killT = this.time; if (!this.tut) this.banner = { text: 'SPLASH ' + ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'][Math.min(9, by.kills - 1)] + '!', t: this.time, color: '#9dffb0' }; } }
    else this.msg(`${j.name} crashed`, '#ffd27a');
    for (const o of this.jets) if (o.target === j) { o.target = null; o.lock = 0; }
    this.ops?.onJetKilled(j);
    if (this.tut) { if (j.isPlayer) this.respawn(); return; }
    if (this.mission.attract) return;
    if (this.ops) { if (j.isPlayer) { this.phase = 'dead'; this.deadT = 0; this.applyView(); if (document.pointerLockElement) document.exitPointerLock(); } if (!this.jets.some(x => x.team === 0 && x.alive)) this.completeMission(false, 'ALL FRIENDLY AIRCRAFT LOST'); return; }
    if (j.isPlayer) { this.phase = 'dead'; this.deadT = 0; this.applyView(); }
    const al = this.jets.filter(x => x.team === 0 && x.alive).length, en = this.jets.filter(x => x.team === 1 && x.alive).length;
    if (en === 0 && this.phase !== 'lost') this.completeMission(true, 'AIR SUPERIORITY ACHIEVED');
    else if (al === 0) this.completeMission(false, 'ALL FRIENDLY AIRCRAFT LOST');
  }
  /** flight school only: put the student back in the air */
  respawn() {
    const p = this.player; p.alive = true; p.dying = 0; p.hp = 100; p.torn = 0; p.visual.repair(); p.visual.setDamage(100); p.visual.group.visible = true;
    p.pos.y = Math.max(0, this.hAt(p.pos.x, p.pos.z)) + 900; p.quat.identity(); p.vel.set(0, 0, -300); p.omega.set(0, 0, 0); this.aimDir.set(0, 0, -1); this.msg('Careful! Back in the air.', '#ffe27a');
  }
  trainingMissile() {
    const p = this.player, d = this.jets[1]; p.forward(_a); _b.copy(p.pos).addScaledVector(_a, -1900); _b.y += 120; d.alive = false; d.pos.copy(_b); d.quat.copy(p.quat); d.vel.copy(p.vel); d.dying = 0; d.visual.group.visible = false;
    this.missiles.launch(d, _c.set(0, 0, 0), p); this.msg('MISSILE LAUNCH DETECTED', '#ff6a5a');
  }
  takeover() {
    const c = this.jets.filter(j => j.team === 0 && j.alive).sort((a, b) => a.pos.distanceToSquared(this.player.pos) - b.pos.distanceToSquared(this.player.pos))[0];
    if (!c) return;
    this.setPlayer(c); c.hp = Math.max(c.hp, 70); c.torn = 0; c.engFire = 0; c.visual.repair(); c.visual.setDamage(c.hp); c.forward(this.aimDir); c.missiles = Math.max(c.missiles, 4); this.phase = 'playing'; this.gLoc = 0;
    this.camQuat.copy(c.quat); this.camPos.copy(c.pos); this.input.touch.throttle = c.thr;
  }
  cycleTarget(nearest: boolean) {
    const p = this.player, f = p.forward(_a);
    const en: any[] = [...this.jets.filter(j => j.team !== p.team && j.alive), ...(this.ops?.targets(p.team === 0 ? 1 : 0) || [])];
    if (!en.length) { p.target = null; return; }
    const score = (j: any) => { _b.copy(j.pos).sub(p.pos); const d = _b.length(); return nearest ? d : Math.acos(Math.max(-1, Math.min(1, _b.multiplyScalar(1 / d).dot(f)))) + d / 20000; };
    en.sort((a, b) => score(a) - score(b));
    const i = en.indexOf(p.target as Jet);
    p.target = nearest || i < 0 ? en[0] : en[(i + 1) % en.length]; p.lock = 0;
  }
  fireGun(j: Jet) {
    if (j.gunCd > 0 || j.ammo <= 0) return;
    if (j.visual.gunSpin < 0.55 && j.isPlayer) return; // barrels must spin up first
    j.gunCd = j.isPlayer ? 0.034 : 0.052; j.ammo--; j.gunSide = -j.gunSide;
    const sx = j.gunSide * GUN.x, sp = j.isPlayer ? 0.0035 : 0.009 - j.ai.skill * 0.0045;
    _a.set(sx, GUN.y, GUN.muzzle).applyQuaternion(j.quat).add(j.pos);
    _b.set(-sx / 750 + (Math.random() - 0.5) * sp, 0.012 - GUN.y / 750 + (Math.random() - 0.5) * sp, -1).normalize().applyQuaternion(j.quat).multiplyScalar(1050).add(j.vel);
    this.tracers.fire(j, _a, _b);
    if (j.visual.isHi) { // muzzle gas + ejected brass
      if (j.ammo % 2) this.fx.emit(_a, j.vel.x * 0.93, j.vel.y * 0.93, j.vel.z * 0.93, 0.35, 0.5, 2.4, 0.42, 0.4, 0.38, 1, 1);
      _c.set(sx + j.gunSide * 0.3, GUN.y, 0).applyQuaternion(j.quat).add(j.pos); const r = _b.set(j.gunSide * -7, 5, 4).applyQuaternion(j.quat); this.fx.emit(_c, j.vel.x * 0.985 + r.x, j.vel.y * 0.985 + r.y, j.vel.z * 0.985 + r.z, 0.55, 0.16, 0.16, 5, 3.2, 1, 0, 0.3, -9.8);
    }
    if (j.isPlayer) { this.audio.gun(1); this.shake = Math.min(1, this.shake + 0.05); }
    else { const d = j.pos.distanceToSquared(this.camera.position); if (d < 640000) this.audio.gun(0.3); }
  }
  fireMissile(j: Jet, target: any) {
    if (j.mslCd > 0 || j.missiles <= 0) return;
    const m = j.visual.missiles.find(x => x.visible) || j.visual.missiles[0], loc = _a.copy(m.position); m.visible = false;
    if (!this.missiles.launch(j, loc, target)) return;
    j.missiles--; j.mslCd = j.isPlayer ? 0.7 : 15 - this.mission.difficulty * 4 + Math.random() * 10; // AI keeps its missiles in reserve
    if (j.isPlayer) { this.audio.clunk(); this.lcT = 0; this.lcSide = Math.sign(loc.x); this.msg(target ? 'FOX 2' : 'FOX 2 — NO LOCK', '#ffe27a'); }
    else if (target && target.isPlayer) this.msg('MISSILE LAUNCH DETECTED', '#ff6a5a');
  }
  /** Assisted flight: the controls ask for a *bounded* turn ahead of the nose and the instructor flies it as a
   *  coordinated, bank-limited turn. Nothing here can spin the aircraft: the request is measured from the nose
   *  (so it can never sit behind the jet), it is clamped (so it can never ask for a rolling reversal), the roll
   *  channel holds a bank angle instead of a roll rate, and the request self-centres when the player lets go. */
  assist(p: Jet, dt: number) {
    const inp = this.input, c = p.ctrl, A = this.aimDir, o = inp.opts, f = p.forward(_a), sm = Math.hypot(inp.roll, inp.pitch);
    // ---- turn request: stick / keys are absolute, the mouse winds a virtual stick that recentres on its own ----
    updateTurn(this.turn, inp.roll, inp.pitch, inp.mx, inp.my, o.sens, dt);
    inp.mx = inp.my = 0;
    const t = p.target; let onT = false;
    if (t && t.alive && o.aimAssist > 0) { // aim assist: nudge the turn request toward the gun solution
      const d = t.pos.distanceTo(p.pos); if (d < 2300) {
        const tof = d / 1050; _b.copy(t.pos).addScaledVector(t.vel, tof).addScaledVector(p.vel, -tof).sub(p.pos); _b.y += 4.9 * tof * tof - 0.012 * d + (t.isUnit ? t.aimY || 0 : 0); _b.normalize();
        const a = _b.angleTo(f), R = 0.11 + o.aimAssist * 0.055;
        const eligible = a < R && d < 1900; this.track = THREE.MathUtils.clamp(this.track + dt * (eligible ? 0.85 + o.aimAssist * 0.35 : -1.8), 0, 1);
        if (this.track > 0) { // a small, breakable pull — never a snap, and never enough to spin the jet
          const authority = this.track * (o.aimAssist > 1 ? 0.72 : 0.48) * Math.max(0.12, 1 - Math.max(sm, inp.mouseUsed > 0 ? 0.7 : 0) * 0.8);
          const pull = Math.min(0.055, authority * (1 - a / R * 0.45) * 0.12);
          _qi.copy(p.quat).invert(); _lo.copy(_b).applyQuaternion(_qi);
          const k = pull * dt * 8; // per second, so the pull is a gentle lean and not a snap
          this.turn.x = THREE.MathUtils.clamp(this.turn.x + Math.atan2(_lo.x, Math.max(-_lo.z, 0.05)) * k, -TURN_YAW, TURN_YAW);
          this.turn.y = THREE.MathUtils.clamp(this.turn.y + Math.asin(THREE.MathUtils.clamp(_lo.y, -1, 1)) * k, -TURN_PITCH, TURN_PITCH);
        }
        onT = _b.angleTo(f) < 0.013 + 3.5 / d && d < 1350 && this.track > 0.3;
      }
    }
    flyAssisted(p, this.turn.x, this.turn.y, A, dt);
    // terrain guard: never let a relaxed stick fly into the ground
    let need = -9; for (const s of [0.8, 1.7, 2.8, 4.2]) { const h = Math.max(0, this.hAt(p.pos.x + p.vel.x * s, p.pos.z + p.vel.z * s)); need = Math.max(need, Math.atan2(h + 38 - p.pos.y, p.speed * s) + (s < 2 ? 0.1 : 0.02)); }
    const fp = Math.asin(THREE.MathUtils.clamp(p.vel.y / Math.max(p.speed, 1), -1, 1));
    if (fp < need) c.pitch = Math.max(c.pitch, THREE.MathUtils.clamp((need - fp) * 3.2, 0, 1)); // pull out of the dirt
    if (inp.yaw) c.yaw = Math.max(-1, Math.min(1, c.yaw + inp.yaw)); // Q/E is rudder now, never a continuous roll
    if (t && t.alive && !c.boost && !inp.brake) { // hold a firing position instead of overshooting
      const d = t.pos.distanceTo(p.pos), be = _b.copy(t.pos).sub(p.pos).multiplyScalar(1 / Math.max(d, 1)).dot(f);
      if (d < 1500 && be > 0.6) { const w = t.speed + 20 + Math.max(0, d - 350) * 0.09; c.thr = p.speed > w ? 0.25 : 0.9; if (p.speed > w + 45) c.brake = 1; } else if (be < 0 && d < 3000) c.thr = p.speed > 260 ? 0.4 : 0.9;
    }
    if (o.autoGun && onT) c.fire = true;
    if (!t || !t.alive || o.aimAssist <= 0) this.track = Math.max(0, this.track - dt * 2);
  }
  dirT = 4;
  /** Combat director: keeps a rotating pack hunting the player so there is always someone to fight or shake. */
  director(dt: number) {
    const p = this.player; if (this.tut || !p.alive) return; this.dirT -= dt; if (this.dirT > 0) return; this.dirT = 1.5;
    const en = this.jets.filter(j => j.alive && j.team !== p.team), want = Math.min(en.length, 2 + Math.round(this.mission.difficulty * 2)), on = en.filter(j => j.target === p).length;
    if (on < want) en.filter(j => j.target !== p).sort((a, b) => a.pos.distanceToSquared(p.pos) - b.pos.distanceToSquared(p.pos)).slice(0, want - on).forEach(j => { j.target = p; j.ai.retarget = 7 + Math.random() * 5; });
  }
  flak(dt: number) {
    const p = this.player; if (this.tut || !p.alive || this.phase !== 'playing' || p.pos.y > 3200) return; this.flakT -= dt; if (this.flakT > 0) return;
    this.flakT = (0.16 + Math.random() * 1.1) * (1.5 - this.mission.difficulty * 0.7) + (Math.random() < 0.2 ? 2.5 : 0);
    _a.copy(p.pos).addScaledVector(p.vel, 0.35 + Math.random() * 0.5).add(_b.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(260)); const R = Math.random;
    this.fx.emit(_a, 0, 0, 0, 0.1, 12, 26, 26, 17, 8, 0, 0); for (let i = 0; i < 9; i++) this.fx.emit(_a, (R() - 0.5) * 34, (R() - 0.5) * 34, (R() - 0.5) * 34, 2 + R() * 2.2, 6, 20 + R() * 12, 0.045, 0.042, 0.04, 1, 2.2, 0.5);
    for (let i = 0; i < 8; i++) this.fx.emit(_a, (R() - 0.5) * 170, (R() - 0.5) * 170, (R() - 0.5) * 170, 0.4, 0.9, 0.2, 24, 12, 4, 0, 1);
    const d = _a.distanceTo(p.pos); this.audio.explosion(Math.min(0.5, 50 / d)); this.shake = Math.min(1.2, this.shake + Math.max(0, 0.6 - d / 260)); if (d < 42) this.damage(p, 9, null, _a.clone());
  }
  simulate(dt: number) {
    if (this.phase === 'intro') { this.updateIntro(dt); return; }
    const inp = this.input, p = this.player;
    this.time += dt; U.uTime.value = this.time;
    this.windX += dt * 9; this.windZ += dt * 4;
    inp.update(dt);
    if (inp.take('view')) this.toggleView();
    if (p.alive && (this.phase === 'playing' || this.phase === 'won')) {
      const c = p.ctrl;
      c.thr = inp.throttle; c.brake = inp.brake ? 1 : 0; c.fire = inp.fire; c.boost = inp.boost;
      p.agile = inp.opts.assist ? 18 : 12;
      if (inp.opts.assist) this.assist(p, dt); else { c.pitch = inp.pitch; c.roll = inp.roll; c.yaw = inp.yaw; inp.mx = inp.my = 0; p.forward(this.aimDir); }
      if (c.boost && !this.wasBoost) { this.audio.boost(); this.shake = Math.min(1.2, this.shake + 0.5); } this.wasBoost = c.boost;
      if (inp.take('target')) this.cycleTarget(false);
      if (inp.take('nearest')) this.cycleTarget(true);
      if (!p.target || !p.target.alive) this.cycleTarget(false);
      const t = p.target;
      if (t) {
        _a.copy(t.pos).sub(p.pos); const d = _a.length(); const off = Math.acos(Math.max(-1, Math.min(1, _a.multiplyScalar(1 / d).dot(p.forward(_b)))));
        p.lock = off < 0.45 && d < 6000 ? Math.min(1, p.lock + dt / 0.9) : Math.max(0, p.lock - dt * 2);
        if (p.lock >= 1) t.lockedBy = 0.3;
      }
      if (inp.take('missile')) this.fireMissile(p, p.lock >= 1 ? p.target : null);
      if (inp.take('flare') && p.flares > 0) { p.flares--; this.missiles.flare(p); this.audio.clunk(); }
    } else { inp.take('target'); inp.take('missile'); inp.take('flare'); inp.take('nearest'); }
    this.warnPull = false;
    for (const j of this.jets) {
      if (!j.alive && j.dying <= 0) continue;
      j.mslWarn = Math.max(0, j.mslWarn - dt); j.lockedBy = Math.max(0, j.lockedBy - dt);
      if (j.alive && !j.isPlayer) {
        aiThink(j, dt, this.jets, this.hAt, this.time, this.mission.difficulty, this.ops ? this.ops.targets(j.team === 0 ? 1 : 0) : []);
        if (j.ctrl.missile) this.fireMissile(j, j.target);
        if (j.ctrl.flare && j.flareCd <= 0 && j.flares > 0) { j.flares--; j.flareCd = 0.7; this.missiles.flare(j); }
      }
      const firing = j.alive && j.ctrl.fire && j.ammo > 0; j.visual.gun(firing, dt, j.gunSide); if (firing) this.fireGun(j);
      j.step(dt);
      const gh = Math.max(0, this.hAt(j.pos.x, j.pos.z));
      if (j.alive) {
        if (j.pos.y < gh + 3) { j.pos.y = gh + 3; this.kill(j, j.lastHitBy); j.dying = 0.01; }
        if (j.isPlayer) { const la = Math.max(0, this.hAt(j.pos.x + j.vel.x * 4, j.pos.z + j.vel.z * 4)); this.warnPull = !j.onGround && (j.pos.y + j.vel.y * 4 < la + 60 || j.pos.y - gh < 120); }
        if (j.engFire > 0 && j.visual.isHi) { const e = j.visual.assets.spec; for (let k = 0; k < 2; k++) { _a.set(j.torn * e.nacX, 0.4 + Math.random() * 0.3, 3.5 + Math.random() * 3).applyQuaternion(j.quat).add(j.pos); this.fx.emit(_a, j.vel.x * 0.93, j.vel.y * 0.93, j.vel.z * 0.93, 0.22, 1.1, 2.6, 15, 5.5, 1, 0, 1); } }
        if (j.torn && j.visual.isHi && Math.random() < 0.35) { const x = j.visual.skin.u.uCut.value.y; _a.set(j.torn * x, 0.1, 2).applyQuaternion(j.quat).add(j.pos); this.fx.sparks(_a, j.vel, 2, 0.5); }
        if (j.hp < 60) { j.smokeAcc += dt * (j.hp < 30 ? 38 : 16); while (j.smokeAcc > 1) { j.smokeAcc--; this.fx.emit(j.pos, j.vel.x * 0.3, j.vel.y * 0.3 + 2, j.vel.z * 0.3, 2.5, 3, 14, 0.1, 0.1, 0.1, 1, 1, 1); } }
        { // wingtip vapour ribbons under load, thin condensation otherwise at speed
          const on = (j.g > 4.2 || j.g < -2.5) && j.pos.distanceToSquared(this.camera.position) < 9e6, w = j.visual.assets.spec.wing.tip;
          for (const sg of [-1, 1]) { const key = sg < 0 ? 'trailL' : 'trailR'; if (on && !(j.torn === sg)) { _a.set(sg * w.x, w.y, w.te).applyQuaternion(j.quat).add(j.pos); j[key] = j[key] < 0 ? this.trails.begin(j, _a, 0.09, 0.42, 1.5, 0.62, 0) : this.trails.push(j[key], j, _a, 16); } else j[key] = -1; }
          if (j.g > 8 && j.visual.isHi && Math.random() < 0.8) { _a.set((Math.random() - 0.5) * 5, 0.7, 0.5 + Math.random() * 2).applyQuaternion(j.quat).add(j.pos); this.fx.emit(_a, j.vel.x * 0.96, j.vel.y * 0.96, j.vel.z * 0.96, 0.16, 1.4, 3.4, 0.5, 0.52, 0.55, 1, 0); }
        }
        { // transonic shock: vapour shell on the airframe and pressure ripples trailing off the burners
          let m = this.mach.get(j);
          if (!m) { const fx = new MachFX(); j.visual.group.add(fx.mesh); m = { fx, acc: 0, k: 0, pm: j.mach }; this.mach.set(j, m); }
          const near = j.pos.distanceToSquared(this.camera.position) < 1.6e7;
          m.k = m.fx.update(near ? j.ab : 0, j.mach, dt, this.time);
          if (near && m.pm < 1 && j.mach >= 1 && j.ab > 0.4) { // go through the barrier: a shove and a boom
            if (j.isPlayer) { this.shake = Math.min(1.2, this.shake + 0.25); this.audio.boost(); }
          }
          m.pm = j.mach;
          if (j.isPlayer && this.view === 'cockpit') m.fx.mesh.visible = false; // don't shroud the cockpit view
          if (m.k > 0.06 && this.gfx.particles > 0) {
            m.acc += dt * (7 + 16 * m.k);
            while (m.acc > 1) {
              m.acc -= 1;
              const R = Math.random, br = 0.5 + 0.5 * m.k;
              _a.set((R() - 0.5) * 3, (R() - 0.5) * 2, 1.5 + R() * 4).applyQuaternion(j.quat).add(j.pos);
              this.fx.emit(_a, j.vel.x * 0.16, j.vel.y * 0.16, j.vel.z * 0.16, 0.42 + R() * 0.3, 9 * br, 85 * br, 0.72, 0.86, 1.0, 2, 1.6, 0);
            }
          }
        }
        if (j.isPlayer) { this.agl = j.pos.y - gh; if (this.agl < 55 && Math.random() < 0.9) { const sea = this.hAt(j.pos.x, j.pos.z) < 0, k = 1 - this.agl / 60; for (const sg of [-1, 1]) { _a.set(j.pos.x + (Math.random() - 0.5) * 8 + sg * 4, gh + 0.5, j.pos.z + (Math.random() - 0.5) * 8); this.fx.emit(_a, j.vel.x * 0.12 + sg * 12, 14 * k + Math.random() * 9, j.vel.z * 0.12, 1.1 + Math.random() * 0.6, 2, 13, sea ? 0.8 : 0.4, sea ? 0.85 : 0.34, sea ? 0.88 : 0.25, 1, 1.4, -9); } } }
      } else {
        j.dying -= dt;
        _a.copy(j.pos);
        this.fx.emit(_a, j.vel.x * 0.4, j.vel.y * 0.4, j.vel.z * 0.4, 0.5, 5, 12, 10, 4.5, 1, 0, 1, 0);
        this.fx.emit(_a, j.vel.x * 0.25, j.vel.y * 0.25 + 3, j.vel.z * 0.25, 4, 5, 26, 0.07, 0.065, 0.06, 1, 0.8, 1);
        if (j.pos.y < gh + 3 || j.dying <= 0) { j.dying = 0; j.pos.y = Math.max(j.pos.y, gh + 2); this.fx.explosion(j.pos, _b.set(0, 20, 0), 1.6); j.visual.group.visible = false; const d = j.pos.distanceTo(this.camera.position); this.audio.explosion(Math.min(1, 500 / Math.max(d, 100))); }
      }
    }
    this.tracers.update(dt, this.camera.position, this.jets, this.hAt, (j, by, pt) => this.damageAny(j, (6 + Math.random() * 5) * (by.isPlayer ? 1 : 0.62), by, pt), pt => { this.fx.emit(pt, 0, 12, 0, 0.8, 2, 9, 0.5, 0.45, 0.35, 1, 2, 0); }, this.ops?.targets() || []);
    this.missiles.update(dt, this.hAt, (j, by, pt, dmg) => this.damageAny(j, dmg * (by.isPlayer ? 1.6 : 1), by, pt, true));
    this.debris.update(dt, this.fx); this.flak(dt); this.director(dt); if (this.phase === 'playing' || this.phase === 'dead') this.ops?.update(dt); this.tut?.update(dt); this.fx.time = this.time; this.trails.update(this.time); this.fx.streaks.update(this.time); this.lcT += dt; this.hurt = Math.max(0, this.hurt - dt * 1.6);
    if (this.mission.attract) for (const j of this.jets) if (!j.alive && j.dying <= 0) { // endless menu battle
      j.alive = true; j.hp = 100; j.torn = 0; j.engFire = 0; j.visual.repair(); j.visual.setDamage(100); j.visual.group.visible = true; j.pos.set((Math.random() - 0.5) * 5000, 1800 + Math.random() * 1600, this.player.pos.z + (j.team ? -7000 : 5000)); j.vel.set(0, 0, j.team ? 320 : -320); j.quat.setFromAxisAngle(WORLD_UP, j.team ? Math.PI : 0); j.target = null;
    }
    if (this.phase === 'dead') this.deadT += dt;
    // G effects
    const gg = p.alive ? p.g : 1;
    this.gLoc = Math.max(0, Math.min(0.85, this.gLoc + (gg > 11 && !this.input.opts.assist ? (gg - 11) * 0.14 : -0.5) * dt));
    this.flash = Math.max(0, this.flash - dt * 1.5); this.shake = Math.max(0, this.shake - dt * 2.5);
    // floating origin
    if (Math.abs(p.pos.x) > 10000 || Math.abs(p.pos.z) > 10000) {
      const dx = Math.round(p.pos.x / ROOT) * ROOT || Math.sign(p.pos.x) * ROOT * (Math.abs(p.pos.x) > 10000 ? 1 : 0), dz = Math.round(p.pos.z / ROOT) * ROOT || Math.sign(p.pos.z) * ROOT * (Math.abs(p.pos.z) > 10000 ? 1 : 0);
      this.offX += dx; this.offZ += dz;
      for (const j of this.jets) { j.pos.x -= dx; j.pos.z -= dz; }
      this.missiles.shift(dx, dz); this.ops?.shift(dx, dz); this.trails.shift(dx, dz); this.fx.streaks.shift(dx, dz); this.debris.shift(dx, dz); this.tut?.shift(dx, dz); this.tracers.shift(dx, dz); this.fx.shift(dx, dz); this.terrain.shift(this.offX, this.offZ);
      this.camPos.x -= dx; this.camPos.z -= dz; this.post.shift(dx, dz);
    }
  }
  hAt = (x: number, z: number) => heightAt(x + this.offX, z + this.offZ);
  forestAt = (x: number, z: number) => forestAt(x + this.offX, z + this.offZ, this.hAt(x, z), 1);
  updateCamera(dt: number) {
    if (this.phase === 'intro' || this.phase === 'attract') { this.movieCamera(dt); return; }
    const p = this.player, cam = this.camera, inp = this.input, ck = this.view === 'cockpit' && p.alive, as = inp.opts.assist;
    this.boostK += (p.ab - this.boostK) * Math.min(1, dt * 5); const low = Math.max(0, 1 - this.agl / 320) * Math.min(1, p.speed / 350);
    const sh = this.shake * 0.013 + p.ab * 0.0016 + low * 0.0022 + p.stall * 0.006 + Math.max(0, Math.abs(p.g) - 6) * 0.0007;
    const rush = Math.max(0, Math.min(1, (p.speed - 260) / 260));
    if (ck) {
      const L = inp.opts.assist ? Math.max(-0.22, Math.min(0.22, _b.copy(this.aimDir).applyQuaternion(_q2.copy(p.quat).invert()).x * 0.3)) : 0; // lean into turns
      this.headL = (this.headL || 0) + (L - (this.headL || 0)) * Math.min(1, dt * 4);
      _e.set(inp.lookY * 1.1 - 0.235 - Math.max(0, p.g - 1) * 0.003, -inp.lookX * 2.4 - this.headL, 0, 'YXZ'); _q.setFromEuler(_e);
      cam.quaternion.copy(p.quat).multiply(_q);
      _a.copy(EYE); _a.y += 0.03 - Math.min(0.05, Math.max(-0.02, (p.g - 1) * 0.004)); _a.z += 0.13 + Math.abs(inp.lookX) * 0.05 + p.ab * 0.02; _a.x += Math.sin(-inp.lookX * 2.4) * -0.05;
      cam.position.copy(_a.applyQuaternion(p.quat)).add(p.pos); cam.fov = 71 + this.boostK * 6;
    } else if (p.alive || p.dying > 0) {
      const f = p.forward(_a).clone(), up = _b.set(0, 1, 0).applyQuaternion(p.quat).clone(); this.mouseCam += ((inp.mouseUsed > 0 ? 1 : 0) - this.mouseCam) * Math.min(1, dt * 3);
      if (p.alive) {
        const dir = as ? f.clone().lerp(this.aimDir, 0.3 + 0.5 * this.mouseCam).normalize() : f, u = (as ? up.lerp(WORLD_UP, 0.62) : up.lerp(WORLD_UP, 0.2)); if (Math.abs(dir.y) > 0.93) u.copy(_c.set(0, 1, 0).applyQuaternion(this.camQuat));
        _m.lookAt(_c.set(0, 0, 0), dir, u.normalize()); _q.setFromRotationMatrix(_m);
        this.camQuat.slerp(_q, 1 - Math.exp(-dt * 5.5));
      }
      _e.set(-inp.lookY * 1.2, -inp.lookX * 3, 0, 'YXZ'); _q.copy(this.camQuat).multiply(_q2.setFromEuler(_e));
      const lc = this.lcT < 1.15 ? Math.sin(Math.PI * Math.min(1, this.lcT / 1.15)) : 0; // drop and slide out to frame a missile leaving its rail
      this.camDist += ((p.alive ? 16.5 + this.boostK * 5.5 + rush * 1.5 : 55) - this.camDist) * Math.min(1, dt * 3.5);
      _a.set(this.lcSide * lc * 5.5, 4.1 - lc * 3.6, this.camDist).applyQuaternion(_q).add(p.pos); cam.position.copy(_a);
      cam.quaternion.copy(_q); if (Math.abs(inp.lookX) + Math.abs(inp.lookY) > 0.02) { cam.up.set(0, 1, 0).applyQuaternion(_q); cam.lookAt(p.pos); } else cam.quaternion.multiply(_q2.setFromEuler(_e.set(-0.035 + lc * 0.09, this.lcSide * lc * 0.17, 0)));
      cam.fov = 62 + this.boostK * 13 + rush * 9;
      const gh = this.hAt(cam.position.x, cam.position.z); if (cam.position.y < Math.max(0, gh) + 4) cam.position.y = Math.max(0, gh) + 4;
    } else { const a = this.time * 0.15; cam.position.set(p.pos.x + Math.cos(a) * 180, p.pos.y + 90, p.pos.z + Math.sin(a) * 180); cam.up.copy(WORLD_UP); cam.lookAt(p.pos); cam.fov = 60; }
    if (sh > 0.0001 && !this.paused) { const T = this.time * 38, n = (o: number) => Math.sin(T + o) * 0.6 + Math.sin(T * 1.73 + o * 2.1) * 0.4; _e.set(n(0) * sh, n(3) * sh, n(7) * sh * 1.3); cam.quaternion.multiply(_q.setFromEuler(_e)); }
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    this.nearCam.fov = cam.fov; this.nearCam.position.copy(cam.position); this.nearCam.quaternion.copy(cam.quaternion); this.nearCam.updateProjectionMatrix(); this.nearCam.updateMatrixWorld(true);
    const mu = (this.motes.material as THREE.ShaderMaterial).uniforms; mu.uC.value.set((((cam.position.x + this.offX) % 90) + 90) % 90, ((cam.position.y % 90) + 90) % 90, (((cam.position.z + this.offZ) % 90) + 90) % 90); mu.uV.value.copy(p.vel).multiplyScalar(-0.016 - this.boostK * 0.018); mu.uA.value = p.alive ? 0.25 + rush * 0.9 + this.boostK * 0.9 : 0;
  }
  headL = 0; onLost: (() => void) | null = null;
  syncVisuals(dt: number) {
    const cp = this.camera.position;
    for (const j of this.jets) {
      const v = j.visual; if (!v.group.visible) continue;
      v.group.position.copy(j.pos); v.group.quaternion.copy(j.quat);
      v.setHi(j.isPlayer || j.pos.distanceToSquared(cp) < (v.isHi ? 420 * 420 : 380 * 380));
      const c = j.ctrl;
      v.animate(j.alive ? c.pitch : 0.4, j.alive ? c.roll : 0.7, j.alive ? c.yaw : 0, j.thr, j.ab, c.brake, dt, this.time);
    }
    const p = this.player, ck = this.view === 'cockpit' && p.alive;
    if (ck) {
      this.cockpit.update(dt, p.ctrl.pitch, p.ctrl.roll, p.ctrl.yaw, p.ab > 0.05 ? 0.86 + p.ab * 0.14 : p.thr * 0.86, p.ctrl.fire, this.lcT < 0.3, p, this.time);
      this.frameAcc++; if (this.frameAcc % 4 === 0 || this.frameAcc < 8) this.cockpit.drawMFD(p, this.jets, this.time);
    }
    if (this.gfx.shadows > 0) {
      const s = this.sun, d = U.uSunDir.value as THREE.Vector3, ext = ck ? 2.6 : 12;
      _a.copy(ck ? _b.copy(EYE).applyQuaternion(p.quat).add(p.pos) : p.pos);
      s.target.position.copy(_a); s.position.copy(_a).addScaledVector(d, 40); s.target.updateMatrixWorld();
      const sc = s.shadow.camera; if (sc.right !== ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 5; sc.far = 80; sc.updateProjectionMatrix(); }
    }
  }
  render() {
    const r = this.renderer, gl = r.getContext(), p = this.player;
    const ck = this.view === 'cockpit' && p.alive;
    const ps = this.post.shared;
    ps.uWOff.value.set(((this.offX % 65536) + 65536) % 65536, 0, ((this.offZ % 65536) + 65536) % 65536);
    ps.uWind.value.set(this.windX / 4096, 0, this.windZ / 4096);
    U.uOrg.value.set(((this.offX % 131072) + 131072) % 131072, ((this.offZ % 131072) + 131072) % 131072);
    U.uCloudOff.value.set(ps.uWOff.value.x + this.windX, ps.uWOff.value.z + this.windZ);
    ps.uExposure.value = TIMES[this.mission.time].exposure * (ck ? 1.06 : 1);
    ps.uBlackout.value = this.gLoc; ps.uRedout.value = Math.max(this.hurt * 0.75, p.alive && p.g < -3 && !this.input.opts.assist ? Math.min(0.6, (-p.g - 3) * 0.3) : 0, p.alive && p.hp < 30 ? 0.12 + 0.1 * Math.sin(this.time * 6) : 0); ps.uFlash.value = this.flash;
    this.scene.updateMatrixWorld();
    gl.depthRange(0, 1);
    if (this.gfx.shadows > 0) { // shadow pass via a trigger camera that sees nothing but selects caster layer 3
      r.shadowMap.needsUpdate = true; r.setRenderTarget(this.trigRT); r.render(this.scene, this.trigCam); r.shadowMap.needsUpdate = false;
    }
    r.setRenderTarget(this.post.sceneRT); r.setClearColor(0x000000, 1); r.clear(true, true, false);
    if (ck) { gl.depthRange(0, 0.05); this.nearCam.layers.set(1); r.render(this.scene, this.nearCam); }
    gl.depthRange(0.05, 1); this.camera.layers.set(0); r.render(this.scene, this.camera);
    if (ck) { gl.depthRange(0, 0.05); this.nearCam.layers.set(2); r.render(this.scene, this.nearCam); }
    gl.depthRange(0, 1);
    this.post.selfR = ck ? 0.001 : this.camDist + 12; this.post.radial = p.alive ? p.ab * 0.09 : 0;
    this.post.render(this.camera, this.camera.near, this.camera.far, this.dtR);
  }
  frame = (tms: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const cap = this.gfx.fpsCap;
    let dtReal = (tms - this.last) / 1000;
    if (cap > 0 && dtReal < 1 / cap - 0.0045) return; // also stops 120 Hz phones burning battery
    this.last = tms;
    this.ft += (dtReal - this.ft) * 0.05; this.fpsAvg = 1 / Math.max(this.ft, 0.001);
    const dt = Math.min(0.05, Math.max(0.001, dtReal));
    this.dtR = dt;
    if (this.phase === 'streaming') {
      this.terrain.update(this.camera.position, tms / 1000);
      this.progress = 0.55 + 0.45 * this.terrain.progress();
      if (this.terrain.stable) { this.phase = this.mission.attract ? 'attract' : this.tut ? 'playing' : 'intro'; this.banner = { text: this.tut ? '' : 'BANDITS INBOUND — WEAPONS FREE', t: this.time, color: '#ffe27a' }; }
      this.ui(); return;
    }
    if (!this.paused) {
      const steps = dt > 0.025 ? 2 : 1;
      for (let i = 0; i < steps; i++) this.simulate(dt / steps);
      this.updateCamera(dt);
      this.syncVisuals(dt);
    }
    this.terrain.update(this.camera.position, tms / 1000);
    const fovS = this.post.h / (2 * Math.tan(this.camera.fov * Math.PI / 360));
    this.fx.update(this.time, fovS);
    this.render();
    if (this.phase === 'attract' || this.phase === 'intro') this.hudCtx.clearRect(0, 0, this.hudCanvas.width, this.hudCanvas.height); else drawHUD(this);
    const p = this.player;
    this.audio.update(this.paused ? 0 : p.thr, this.paused ? 0 : p.ab, p.speed, p.g, this.view === 'cockpit', p.alive && p.target ? p.lock : 0, p.alive && p.mslWarn > 0, this.time);
    // dynamic resolution
    if (this.gfx.dynamicRes && !this.paused) {
      this.dynT += dtReal;
      if (this.dynT > 1.2) {
        this.dynT = 0;
        const target = cap > 0 && cap < 50 ? cap : 60, fps = this.fpsAvg;
        let ns = this.dynScale;
        if (fps < target * 0.82) ns = Math.max(0.6, ns - 0.1); else if (fps > target * 0.97 && ns < 1) ns = Math.min(1, ns + 0.05);
        if (ns !== this.dynScale) { this.dynScale = ns; this.resize(); }
      }
    }
    this.ui();
  };
  setPaused(p: boolean) { this.paused = p; this.last = performance.now(); }
  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf);
    this.workers.forEach(w => w.terminate());
    try { this.terrain?.destroy(); this.post?.dispose(); this.renderer?.dispose(); this.renderer?.forceContextLoss(); } catch { /* ignore */ }
  }
}
