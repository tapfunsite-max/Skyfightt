import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere';
import type { Jet } from './sim';

const STRIDE = 16;
export class Particles {
  points: THREE.Points; buf: Float32Array; ib: THREE.InterleavedBuffer; head = 0; cap: number; dirtyFrom = -1; dirtyCount = 0; mat: THREE.ShaderMaterial; time = 0;
  constructor(cap: number) {
    this.cap = cap; this.buf = new Float32Array(cap * STRIDE);
    for (let i = 0; i < cap; i++) this.buf[i * STRIDE + 6] = -1e5;
    this.ib = new THREE.InterleavedBuffer(this.buf, STRIDE); this.ib.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(this.ib, 3, 0));
    g.setAttribute('aVel', new THREE.InterleavedBufferAttribute(this.ib, 3, 3));
    g.setAttribute('aParam', new THREE.InterleavedBufferAttribute(this.ib, 4, 6));
    g.setAttribute('aColor', new THREE.InterleavedBufferAttribute(this.ib, 4, 10));
    g.setAttribute('aMisc', new THREE.InterleavedBufferAttribute(this.ib, 2, 14));
    this.mat = new THREE.ShaderMaterial({
      uniforms: atmoUniforms({ uT: { value: 0 }, uScale: { value: 500 } }),
      vertexShader: /* glsl */`
        ${ATMO_GLSL}
        attribute vec3 aVel; attribute vec4 aParam; attribute vec4 aColor; attribute vec2 aMisc;
        float vRs(float t, float k){ return k > 1.5 ? 1.0 - (1.0 - t)*(1.0 - t) : sqrt(t); }
        uniform float uT; uniform float uScale; varying vec4 vCol; varying float vK; varying vec3 vSun; varying vec3 vR;
        void main(){
          float age = uT - aParam.x; float t = age/aParam.y;
          if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
          float dr = aMisc.x;
          vec3 p = position + aVel*(dr > 0.0 ? (1.0 - exp(-dr*age))/dr : age) + vec3(0.0, aMisc.y*age*age*0.5, 0.0);
          vec4 mv = viewMatrix*vec4(p, 1.0);
          float d = length(mv.xyz);
          gl_Position = projectionMatrix*mv;
          gl_PointSize = min(mix(aParam.z, aParam.w, vRs(t, aColor.a))*uScale/max(d, 1.0), 900.0);
          float a = (1.0 - t)*smoothstep(0.0, 0.06, t);
          vec3 c = aColor.rgb;
          vK = aColor.a; float sd = fract(aParam.x*7.13 + aColor.r*3.7 + position.x*0.013); vR = vec3(sd, fract(sd*17.3), t);
          vSun = (viewMatrix*vec4(uSunDir, 0.0)).xyz;
          if (vK > 0.5 && vK < 1.5) c *= uSunColor*0.75 + uAmbSky*1.2; else if (vK < 0.5) a *= (1.0 - t);
          vec3 rd = (p - cameraPosition)/d;
          vec3 fc = atmoFog(c, rd, d, cameraPosition.y);
          if (vK < 0.5) fc = c*exp(-d*uFogDensity);
          vCol = vec4(fc, a);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uNoise; varying vec4 vCol; varying float vK; varying vec3 vSun; varying vec3 vR;
        void main(){
          vec2 q = gl_PointCoord - 0.5; q.y = -q.y; float r = length(q)*2.0;
          if (r > 1.0) discard;
          if (vK > 1.5) { float g = smoothstep(0.72, 0.9, r)*smoothstep(1.0, 0.92, r); gl_FragColor = vec4(vCol.rgb*g*vCol.a, 0.0); return; } // shock ring
          float an = vR.x*6.28 + vR.z*0.7; vec2 rq = mat2(cos(an), sin(an), -sin(an), cos(an))*q;
          vec4 n = texture2D(uNoise, rq*0.16 + vR.xy); vec4 n2 = texture2D(uNoise, rq*0.42 + vR.yx + vR.z*0.05);
          float body = 1.0 - r + (n.r*0.65 + n2.a*0.35 - 0.5)*1.1;
          if (vK > 0.5) {
            float a = smoothstep(0.12 + vR.z*0.25, 0.75, body)*vCol.a;
            vec3 nn = normalize(vec3(q*2.0 + (n2.gb - 0.5)*1.4, sqrt(max(0.0, 1.0 - r*r)) + 0.25));
            float l = 0.42 + 0.72*max(dot(nn, vSun)*0.6 + 0.4, 0.0);
            gl_FragColor = vec4(vCol.rgb*l*a, a);
          } else {
            float a = smoothstep(0.1, 0.8, body)*vCol.a;
            vec3 c = vCol.rgb*mix(vec3(1.0, 0.55, 0.3), vec3(1.0, 1.0, 0.95), smoothstep(0.35, 0.95, body)); // white-hot core, red rim
            gl_FragColor = vec4(c*a, 0.0);
          }
        }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 10;
  }
  /** k = 1 → alpha blended (smoke), k = 0 → additive (fire) */
  emit(p: THREE.Vector3, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, r: number, g: number, b: number, k: number, drag = 1, grav = 0) {
    const i = this.head * STRIDE, B = this.buf;
    B[i] = p.x; B[i + 1] = p.y; B[i + 2] = p.z; B[i + 3] = vx; B[i + 4] = vy; B[i + 5] = vz;
    B[i + 6] = this.time; B[i + 7] = life; B[i + 8] = s0; B[i + 9] = s1; B[i + 10] = r; B[i + 11] = g; B[i + 12] = b; B[i + 13] = k; B[i + 14] = drag; B[i + 15] = grav;
    if (this.dirtyFrom < 0) this.dirtyFrom = this.head;
    this.dirtyCount++;
    this.head = (this.head + 1) % this.cap;
  }
  update(time: number, scale: number) {
    this.time = time; this.mat.uniforms.uT.value = time; this.mat.uniforms.uScale.value = scale;
    if (this.dirtyCount > 0) {
      const ib: any = this.ib;
      if (ib.addUpdateRange && this.dirtyCount < this.cap) {
        const end = this.dirtyFrom + this.dirtyCount;
        if (end <= this.cap) ib.addUpdateRange(this.dirtyFrom * STRIDE, this.dirtyCount * STRIDE);
        else { ib.addUpdateRange(this.dirtyFrom * STRIDE, (this.cap - this.dirtyFrom) * STRIDE); ib.addUpdateRange(0, (end - this.cap) * STRIDE); }
      }
      this.ib.needsUpdate = true; this.dirtyFrom = -1; this.dirtyCount = 0;
    }
  }
  shift(dx: number, dz: number) {
    for (let i = 0; i < this.cap; i++) { this.buf[i * STRIDE] -= dx; this.buf[i * STRIDE + 2] -= dz; }
    const ib: any = this.ib; if (ib.clearUpdateRanges) ib.clearUpdateRanges();
    this.ib.needsUpdate = true; this.dirtyFrom = -1; this.dirtyCount = 0;
  }
  explosion(p: THREE.Vector3, v: THREE.Vector3, size: number) {
    const R = Math.random, dir = () => { const a = R() * 6.28, e = R() * 2 - 1, c = Math.sqrt(1 - e * e); return [Math.cos(a) * c, e, Math.sin(a) * c]; };
    this.emit(p, v.x, v.y, v.z, 0.13, 50 * size, 95 * size, 26, 20, 13, 0, 0);
    this.emit(p, v.x * 0.6, v.y * 0.6, v.z * 0.6, 0.45, 8 * size, 130 * size, 1.6, 1.3, 1.0, 2, 0);
    for (let i = 0; i < 24; i++) { const d = dir(), s = (8 + R() * 42) * size; this.emit(p, v.x * 0.5 + d[0] * s, v.y * 0.5 + d[1] * s, v.z * 0.5 + d[2] * s, 0.45 + R() * 0.75, 9 * size, 32 * size, 13, 5 + R() * 3, 1.3, 0, 2.6, 6); }
    for (let i = 0; i < 24; i++) { const d = dir(), s = (6 + R() * 30) * size, g = 0.03 + R() * 0.05; this.emit(p, v.x * 0.4 + d[0] * s, v.y * 0.4 + d[1] * s + 5, v.z * 0.4 + d[2] * s, 2.6 + R() * 4, 12 * size, 58 * size, g, g * 0.92, g * 0.86, 1, 1.2, 1.5); }
    for (let i = 0; i < 60; i++) { const d = dir(), s = (50 + R() * 190) * size; this.streaks.emit(p, v, d[0] * s, d[1] * s, d[2] * s, 0.5 + R() * 1.5, 0.1 * size + 0.05); }
    for (let i = 0; i < 5; i++) { const d = dir(), s = (50 + R() * 60) * size; for (let k = 0; k < 7; k++) this.emit(p, v.x * 0.5 + d[0] * s * (0.5 + k * 0.1), v.y * 0.5 + d[1] * s * (0.5 + k * 0.1), v.z * 0.5 + d[2] * s * (0.5 + k * 0.1), 1.2 + R(), 3 * size, 11 * size, 0.05, 0.045, 0.04, 1, 0.9, -9); }
  }
  streaks!: Sparks;
  /** cannon strike: white-hot spark fan, flash, paint smoke */
  sparks(p: THREE.Vector3, v: THREE.Vector3, n: number, k = 1) {
    const R = Math.random;
    this.emit(p, v.x, v.y, v.z, 0.06, 1.8 * k, 3.4 * k, 30, 22, 12, 0, 0);
    const ax = (R() - 0.5) * 34, ay = 8 + R() * 22, az = 14 + R() * 30;
    for (let i = 0; i < n * 2; i++) { const s = 16 + R() * R() * 90; this.streaks.emit(p, v, ax + (R() - 0.5) * s, ay + (R() - 0.5) * s, az + (R() - 0.5) * s, 0.16 + R() * 0.6, 0.022 + 0.02 * k); }
    this.emit(p, v.x * 0.9, v.y * 0.9, v.z * 0.9, 0.7, 1.2, 5 * k, 0.14, 0.13, 0.12, 1, 1);
  }
}

/** White-hot metal streaks: camera-facing quads integrated entirely on the GPU. */
export class Sparks {
  mesh: THREE.Mesh; n = 0; buf: Float32Array; ib: THREE.InterleavedBuffer; time = 0; mat: THREE.ShaderMaterial;
  constructor(public cap: number) {
    this.buf = new Float32Array(cap * 4 * 14); this.ib = new THREE.InterleavedBuffer(this.buf, 14); this.ib.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < cap * 4; i++) { this.buf[i * 14 + 9] = -1e5; this.buf[i * 14 + 10] = 1; }
    const g = new THREE.BufferGeometry(), idx: number[] = [], at = (n: string, k: number, o: number) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.ib, k, o)); at('position', 3, 0); at('aB', 3, 3); at('aV', 3, 6); at('aP', 3, 9); at('aC', 2, 12);
    for (let i = 0; i < cap; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3); g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aB; attribute vec3 aV; attribute vec3 aP; attribute vec2 aC; uniform float uT; varying vec3 vC; varying float vS;
        vec3 at(float a){ float k = (1.0 - exp(-1.6*a))/1.6; return position + aB*a*0.985 + aV*k - vec3(0.0, 11.0*a*a, 0.0); }
        void main(){ float age = uT - aP.x, t = age/aP.y; if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 h = at(age), rel = aV*exp(-1.6*age) - vec3(0.0, 22.0*age, 0.0); vec3 p = h - rel*min(age, 0.028)*aC.y; vec3 w = p - cameraPosition; float d = length(w);
          p += normalize(cross(rel, w) + vec3(1e-4))*aC.x*max(aP.z, d*0.0011); vS = aC.x; float f = fract(aP.x*91.7 + aV.x);
          vC = mix(vec3(26.0, 17.0, 8.0), vec3(12.0, 3.2, 0.5), t)*(1.0 - t*t)*(1.0 - aC.y*0.75)*(0.5 + f); gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.0); }`,
      fragmentShader: 'varying vec3 vC; varying float vS; void main(){ gl_FragColor = vec4(vC*(1.0 - vS*vS), 1.0); }' });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 12;
  }
  emit(p: THREE.Vector3, b: THREE.Vector3, x: number, y: number, z: number, life: number, w: number) {
    const i = this.n; this.n = (i + 1) % this.cap; for (let k = 0; k < 4; k++) this.buf.set([p.x, p.y, p.z, b.x, b.y, b.z, x, y, z, this.time, life, w, k & 1 ? 1 : -1, k >> 1], (i * 4 + k) * 14);
    this.ib.addUpdateRange(i * 56, 56); this.ib.needsUpdate = true;
  }
  update(t: number) { this.time = t; this.mat.uniforms.uT.value = t; }
  shift(dx: number, dz: number) { for (let i = 0; i < this.cap * 4; i++) { this.buf[i * 14] -= dx; this.buf[i * 14 + 2] -= dz; } this.ib.clearUpdateRanges(); this.ib.needsUpdate = true; }
}

/** Continuous smoke / vapour ribbons, expanded and faded on the GPU. */
const TN = 40, TF = 14;
export class Trails {
  mesh: THREE.Mesh; S: number; buf: Float32Array; ib: THREE.InterleavedBuffer; cur = 0; mat: THREE.ShaderMaterial; n: Int16Array; time = 0; owner: (object | null)[];
  constructor(slots: number) {
    this.S = slots; this.buf = new Float32Array(slots * TN * 2 * TF); this.n = new Int16Array(slots); this.owner = new Array(slots).fill(null);
    for (let i = 0; i < slots * TN * 2; i++) { this.buf[i * TF + 6] = -1e5; this.buf[i * TF + 11] = 1; }
    this.ib = new THREE.InterleavedBuffer(this.buf, TF); this.ib.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry(), idx: number[] = [], at = (n: string, k: number, o: number) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.ib, k, o));
    at('position', 3, 0); at('aT', 3, 3); at('aI', 3, 6); at('aK', 4, 9); at('aG', 1, 13);
    for (let s = 0; s < slots; s++) for (let i = 0; i < TN - 1; i++) { const a = (s * TN + i) * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: atmoUniforms({ uT: { value: 0 } }), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        ${ATMO_GLSL}
        attribute vec3 aT; attribute vec3 aI; attribute vec4 aK; attribute float aG; uniform float uT; varying vec4 vC; varying vec3 vU; varying float vG; varying vec3 vP;
        void main(){ float age = max(uT - aI.x, 0.0), t = age/aK.z;
          if (t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 w = position - cameraPosition; float d = length(w); vec3 sd = normalize(cross(aT, w) + vec3(1e-4));
          float wd = aK.x + aK.y*sqrt(age); wd = max(wd, d*0.0011);
          vec3 p = position + sd*aI.y*wd + vec3(0.0, age*0.6, 0.0); vP = p;
          vU = vec3(aI.z, aI.y, t); vC = vec4(uSunColor*0.62 + uAmbSky*1.15, aK.w*pow(1.0 - t, 1.4)*smoothstep(3.0, 60.0, d)); vG = aG*exp(-age*9.0);
          gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.0); }`,
      fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        varying vec4 vC; varying vec3 vU; varying float vG; varying vec3 vP;
        void main(){ float n = texture2D(uNoise, vec2(vU.x/110.0, vU.y*0.13 + vU.x/900.0)).r*0.6 + texture2D(uNoise, vec2(vU.x/34.0, vU.y*0.3)).a*0.4;
          float e = 1.0 - abs(vU.y); float a = smoothstep(0.0, 0.55, e + (n - 0.5)*(0.5 + vU.z))*vC.a*(0.65 + 0.7*n);
          vec3 r = vP - cameraPosition; float d = length(r);
          vec3 c = vC.rgb*(0.55 + 0.35*n + 0.25*vU.y)*0.82; c = atmoFog(c, r/d, d, cameraPosition.y);
          a = clamp(a, 0.0, 1.0); gl_FragColor = vec4(c*a + vec3(16.0, 6.0, 1.4)*vG*e*e, a); }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
  }
  begin(owner: object, p: THREE.Vector3, w0: number, w1: number, life: number, alpha: number, glow: number, dist = 0) {
    const s = this.cur; this.cur = (this.cur + 1) % this.S; this.owner[s] = owner; this.n[s] = 1;
    for (let i = 0; i < TN * 2; i++) { const o = (s * TN * 2 + i) * TF; this.buf.set([p.x, p.y, p.z, 0, 0, 1, this.time, i & 1 ? 1 : -1, dist, w0, w1, life, alpha, glow], o); }
    this.touch(s); return s;
  }
  touch(s: number) { this.ib.addUpdateRange(s * TN * 2 * TF, TN * 2 * TF); this.ib.needsUpdate = true; }
  /** advance head; commits a new segment every `seg` metres. Returns the slot (may chain to a fresh one). */
  push(s: number, owner: object, p: THREE.Vector3, seg: number): number {
    if (this.owner[s] !== owner) return -1; const B = this.buf, n = this.n[s], b = s * TN * 2 * TF, q = b + (n - 1) * 2 * TF;
    let tx = p.x - B[q], ty = p.y - B[q + 1], tz = p.z - B[q + 2]; const l = Math.hypot(tx, ty, tz); if (l < 0.01) return s; tx /= l; ty /= l; tz /= l;
    const dist = B[q + 8] + l;
    if (n === 1) for (let k = 0; k < 2; k++) { const o = q + k * TF; B[o + 3] = tx; B[o + 4] = ty; B[o + 5] = tz; }
    for (let i = n * 2; i < TN * 2; i++) { const o = b + i * TF; B[o] = p.x; B[o + 1] = p.y; B[o + 2] = p.z; B[o + 3] = tx; B[o + 4] = ty; B[o + 5] = tz; B[o + 6] = this.time; B[o + 8] = dist; }
    if (l > seg) { this.n[s]++; if (this.n[s] >= TN) { this.touch(s); this.owner[s] = null; return this.begin(owner, p, B[q + 9], B[q + 10], B[q + 11], B[q + 12], B[q + 13], dist); } }
    this.touch(s); return s;
  }
  update(time: number) { this.time = time; this.mat.uniforms.uT.value = time; }
  shift(dx: number, dz: number) { for (let i = 0; i < this.S * TN * 2; i++) { this.buf[i * TF] -= dx; this.buf[i * TF + 2] -= dz; } this.ib.clearUpdateRanges(); this.ib.needsUpdate = true; }
}

/** Torn airframe pieces */
export class Debris {
  list: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; life: number; hot: boolean }[] = []; i = 0;
  constructor(scene: THREE.Object3D, mat: THREE.Material, n: number) {
    const mk = (w: number, l: number, big: boolean) => {
      const g = new THREE.PlaneGeometry(w, l, 4, 5), p = g.attributes.position, c = new Float32Array(p.count * 3); let sd = w * 91 + l * 17; const R = () => (sd = (sd * 16807 + 11) % 2147483647) / 2147483647;
      for (let i = 0; i < p.count; i++) { const e = Math.abs(p.getX(i)) > w * 0.45 || Math.abs(p.getY(i)) > l * 0.45; p.setXYZ(i, p.getX(i) * (e ? 0.7 + R() * 0.5 : 1), p.getY(i) * (e ? 0.7 + R() * 0.5 : 1), (R() - 0.5) * 0.16 * w + p.getX(i) * p.getX(i) * 0.12); const k = R() < 0.4 ? 0.03 : big ? 0.24 : 0.16; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); g.computeVertexNormals(); return g;
    };
    const gs = [mk(0.7, 1.1, false), mk(1.1, 0.6, false), mk(0.4, 0.7, false), mk(2.6, 3.4, true)], m2 = (mat as THREE.MeshStandardMaterial).clone(); m2.onBeforeCompile = mat.onBeforeCompile; m2.side = THREE.DoubleSide;
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(gs[i % 8 === 7 ? 3 : i % 3], m2); m.visible = false; scene.add(m); this.list.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0, hot: false }); }
  }
  spawn(p: THREE.Vector3, v: THREE.Vector3, n: number, spread: number, hot: boolean) {
    for (let k = 0; k < n; k++) { const d = this.list[this.i = (this.i + 1) % this.list.length]; d.m.position.copy(p); d.m.visible = true; d.life = 2.5 + Math.random() * 2.5; d.hot = hot && k % 2 === 0; d.m.rotation.set(Math.random() * 6, Math.random() * 6, 0);
      d.v.copy(v).multiplyScalar(0.82 + Math.random() * 0.12); d.v.x += (Math.random() - 0.5) * spread; d.v.y += (Math.random() - 0.2) * spread; d.v.z += (Math.random() - 0.5) * spread; d.w.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22); }
  }
  update(dt: number, fx: Particles) { for (const d of this.list) { if (d.life <= 0) continue; d.life -= dt; if (d.life <= 0) { d.m.visible = false; continue; } d.v.multiplyScalar(1 - dt * 0.55); d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt; if (d.hot && Math.random() < 0.6) fx.emit(d.m.position, d.v.x * 0.5, d.v.y * 0.5, d.v.z * 0.5, 0.9, 1, 4.5, 0.06, 0.055, 0.05, 1, 1); } }
  shift(dx: number, dz: number) { for (const d of this.list) { d.m.position.x -= dx; d.m.position.z -= dz; } }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

export class Tracers {
  mesh: THREE.Mesh; max = 800; n = 0;
  p = new Float32Array(this.max * 3); v = new Float32Array(this.max * 3); life = new Float32Array(this.max); owner: (Jet | null)[] = new Array(this.max).fill(null);
  pos: Float32Array; attr: THREE.BufferAttribute;
  constructor() {
    this.pos = new Float32Array(this.max * 12);
    const g = new THREE.BufferGeometry(), idx: number[] = [], uv = new Float32Array(this.max * 8);
    for (let i = 0; i < this.max; i++) { idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3); uv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); }
    this.attr = new THREE.BufferAttribute(this.pos, 3); this.attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; void main(){ float a = (1.0 - abs(vUv.x - 0.5)*2.0); a *= a*smoothstep(0.0, 0.25, vUv.y); gl_FragColor = vec4(mix(vec3(20.0, 6.5, 1.2), vec3(30.0, 24.0, 14.0), pow(a, 2.0))*a, 1.0); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 11;
  }
  near: ((d: number) => void) | null = null;
  fire(owner: Jet, p: THREE.Vector3, v: THREE.Vector3) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p.set([p.x, p.y, p.z], i * 3); this.v.set([v.x, v.y, v.z], i * 3); this.life[i] = 1.6; this.owner[i] = owner;
  }
  update(dt: number, cam: THREE.Vector3, jets: Jet[], heightAt: (x: number, z: number) => number, onHit: (j: any, by: any, p: THREE.Vector3) => void, onGround: (p: THREE.Vector3) => void, units: any[] = []) {
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      _a.set(this.p[k], this.p[k + 1], this.p[k + 2]); _b.set(this.v[k], this.v[k + 1], this.v[k + 2]);
      this.v[k + 1] -= 9.8 * dt;
      _c.copy(_a).addScaledVector(_b, dt);
      let dead = (this.life[i] -= dt) <= 0;
      const own = this.owner[i]!;
      if (!dead) for (const j of jets) {
        if (j.team === own.team || (!j.alive && j.dying <= 0)) continue;
        // segment-sphere (relative motion)
        _d.copy(j.pos).sub(_a); const segL = _b.length() * dt; const t = Math.min(Math.max(_d.dot(_b) / (_b.lengthSq() * dt), 0), 1);
        _d.copy(_a).addScaledVector(_b, dt * t).sub(j.pos);
        const hr = own.isPlayer ? 90 : 52, d2 = _d.lengthSq();
        if (d2 < hr && segL > 0) { _a.addScaledVector(_b, dt * t); onHit(j, own, _a); dead = true; break; }
        if (j.isPlayer && d2 < 1600 && this.near) this.near(Math.sqrt(d2));
      }
      if (!dead) for (const u of units) {
        if (!u.alive || u.team === own.team) continue;
        _d.copy(u.pos); _d.y += u.aimY || 0; _d.sub(_a); const t = Math.min(Math.max(_d.dot(_b) / (_b.lengthSq() * dt), 0), 1); _d.copy(_a).addScaledVector(_b, dt * t).sub(u.pos);
        const rr = (u.radius || 10) * (u.kind === 'ship' || u.kind === 'mother' ? 0.75 : 0.55); if (_d.lengthSq() < rr * rr) { _a.addScaledVector(_b, dt * t); onHit(u, own, _a); dead = true; break; }
      }
      if (!dead && (i & 3) === 0 && _c.y < 2500 && _c.y < Math.max(0, heightAt(_c.x, _c.z))) { onGround(_c); dead = true; }
      if (dead) { const l = --this.n; this.p.copyWithin(k, l * 3, l * 3 + 3); this.v.copyWithin(k, l * 3, l * 3 + 3); this.life[i] = this.life[l]; this.owner[i] = this.owner[l]; i--; continue; }
      this.p[k] = _c.x; this.p[k + 1] = _c.y; this.p[k + 2] = _c.z;
    }
    // build camera-facing streaks
    const P = this.pos;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      _a.set(this.p[k], this.p[k + 1], this.p[k + 2]); _b.set(this.v[k], this.v[k + 1], this.v[k + 2]).normalize();
      _c.copy(_a).sub(cam); const dist = _c.length();
      _d.crossVectors(_b, _c).normalize().multiplyScalar(0.13 + dist * 0.0014);
      const L = 20 + dist * 0.012, o = i * 12;
      P[o] = _a.x - _b.x * L - _d.x; P[o + 1] = _a.y - _b.y * L - _d.y; P[o + 2] = _a.z - _b.z * L - _d.z;
      P[o + 3] = _a.x - _b.x * L + _d.x; P[o + 4] = _a.y - _b.y * L + _d.y; P[o + 5] = _a.z - _b.z * L + _d.z;
      P[o + 6] = _a.x - _d.x; P[o + 7] = _a.y - _d.y; P[o + 8] = _a.z - _d.z;
      P[o + 9] = _a.x + _d.x; P[o + 10] = _a.y + _d.y; P[o + 11] = _a.z + _d.z;
    }
    this.mesh.geometry.setDrawRange(0, this.n * 6);
    this.attr.needsUpdate = true;
  }
  shift(dx: number, dz: number) { for (let i = 0; i < this.n; i++) { this.p[i * 3] -= dx; this.p[i * 3 + 2] -= dz; } }
}

export interface Missile { active: boolean; lit: boolean; pos: THREE.Vector3; vel: THREE.Vector3; off: THREE.Vector3; drop: number; target: any; owner: any; age: number; mesh: THREE.Mesh; trail: number; roll: number; decoy: THREE.Vector3 | null; }
export interface Flare { pos: THREE.Vector3; vel: THREE.Vector3; life: number; team: number; trail: number; }
export const EJECT = 0.62;

export class Missiles {
  list: Missile[] = []; flares: Flare[] = []; onIgnite: ((m: Missile) => void) | null = null;
  constructor(public scene: THREE.Object3D, proto: THREE.Mesh, public fx: Particles, public trails: Trails) {
    for (let i = 0; i < 24; i++) { const mesh = proto.clone(); mesh.visible = false; scene.add(mesh); this.list.push({ active: false, lit: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), off: new THREE.Vector3(), drop: 0, target: null, owner: null as any, age: 0, mesh, trail: -1, roll: 0, decoy: null }); }
  }
  /** `local` is the pylon position in the launching jet's frame */
  launch(owner: any, local: THREE.Vector3, target: any) {
    const m = this.list.find(x => !x.active); if (!m) return null;
    m.active = true; m.lit = false; m.off.copy(local); m.drop = -3.2; m.target = target; m.owner = owner; m.age = 0; m.trail = -1; m.roll = 0; m.decoy = null; m.vel.copy(owner.vel);
    m.pos.copy(local).applyQuaternion(owner.quat).add(owner.pos); m.mesh.position.copy(m.pos); m.mesh.visible = true; m.mesh.quaternion.copy(owner.quat);
    if (owner.isUnit) { m.pos.y += owner.aimY || 0; if (target) { m.vel.copy(target.pos).sub(m.pos).normalize().multiplyScalar(280); m.mesh.quaternion.setFromUnitVectors(_a.set(0, 0, -1), _b.copy(m.vel).normalize()); } }
    _a.set(0, -9, 0).applyQuaternion(owner.quat).add(owner.vel); // ejector cartridge gas
    for (let k = 0; k < 7; k++) this.fx.emit(m.pos, _a.x + (Math.random() - 0.5) * 9, _a.y + (Math.random() - 0.5) * 5, _a.z + (Math.random() - 0.5) * 9, 0.4 + Math.random() * 0.3, 0.4, 2.6, 0.75, 0.75, 0.75, 1, 1.5);
    return m;
  }
  flare(j: Jet) {
    for (let k = 0; k < 4; k++) {
      const v = _a.set((k - 1.5) * 26, -24 - Math.random() * 10, 14).applyQuaternion(j.quat).add(j.vel);
      const f: Flare = { pos: j.pos.clone(), vel: v.clone(), life: 2.6 + Math.random() * 0.7, team: j.team, trail: -1 }; this.flares.push(f); f.trail = this.trails.begin(f, f.pos, 0.5, 2.4, 2.2, 0.55, 0.5);
    }
    for (const m of this.list) if (m.active && m.target === j && !m.decoy && Math.random() < (j.isPlayer ? 0.82 : 0.5)) m.decoy = this.flares[this.flares.length - 2].pos;
  }
  update(dt: number, heightAt: (x: number, z: number) => number, onHit: (j: any, by: any, p: THREE.Vector3, dmg: number) => void) {
    const fx = this.fx;
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i]; f.life -= dt; f.vel.multiplyScalar(1 - dt * 0.9); f.vel.y -= 9.8 * dt; f.pos.addScaledVector(f.vel, dt);
      fx.emit(f.pos, f.vel.x * 0.9, f.vel.y * 0.9, f.vel.z * 0.9, 0.12, 4 + Math.random() * 3, 2, 34, 25, 14, 0, 0, 0);
      if (Math.random() < 0.4) fx.emit(f.pos, f.vel.x * 0.4 + (Math.random() - 0.5) * 20, f.vel.y * 0.4, f.vel.z * 0.4 + (Math.random() - 0.5) * 20, 0.5, 0.7, 0.1, 26, 14, 5, 0, 1, -9);
      if (f.trail >= 0) f.trail = this.trails.push(f.trail, f, f.pos, 6);
      if (f.life <= 0) this.flares.splice(i, 1);
    }
    for (const m of this.list) {
      if (!m.active) continue;
      m.age += dt;
      if (!m.lit && m.owner.isUnit) m.age = EJECT; // ground launchers ignite vertically, with no aircraft rail drop
      if (!m.lit) { // rail-clear phase: falls away from the pylon in formation with the jet
        const o = m.owner; m.drop -= 9 * dt; m.off.y += m.drop * dt; m.off.x += Math.sign(m.off.x) * 0.8 * dt; m.off.z -= 1.5 * dt;
        m.pos.copy(m.off).applyQuaternion(o.quat).add(o.pos); m.vel.copy(o.vel); m.mesh.position.copy(m.pos); m.mesh.quaternion.copy(o.quat);
        if (m.age < EJECT && o.alive) continue;
        m.lit = true; _a.set(0, 0, 1).applyQuaternion(o.quat); m.vel.addScaledVector(_a, -25);
        m.trail = this.trails.begin(m, m.pos, 0.7, 3.4, 6.5, 0.92, 1.3);
        fx.emit(m.pos, o.vel.x, o.vel.y, o.vel.z, 0.12, 7, 15, 40, 26, 13, 0, 0);
        for (let k = 0; k < 16; k++) { const s = 30 + Math.random() * 70; fx.emit(m.pos, o.vel.x + _a.x * s + (Math.random() - 0.5) * 16, o.vel.y + _a.y * s + (Math.random() - 0.5) * 16, o.vel.z + _a.z * s + (Math.random() - 0.5) * 16, 0.6 + Math.random() * 0.9, 1.5, 10, 0.7, 0.68, 0.66, 1, 2.4); if (k % 2) fx.emit(m.pos, o.vel.x + _a.x * s, o.vel.y + _a.y * s, o.vel.z + _a.z * s, 0.25, 1.4, 0.4, 30, 14, 4, 0, 1); }
        this.onIgnite?.(m); continue;
      }
      const spd = m.vel.length(), dir = _a.copy(m.vel).multiplyScalar(1 / Math.max(spd, 1)), t = m.target, burn = m.age - EJECT;
      let aimP: THREE.Vector3 | null = null, tv: THREE.Vector3 | null = null;
      if (m.decoy) { aimP = m.decoy; if (m.decoy.distanceToSquared(m.pos) < 900 || m.age > 9) { m.decoy = null; m.target = null; } }
      else if (t && (t.alive || t.dying > 0)) { aimP = t.pos; tv = t.vel; }
      if (aimP && burn > 0.12) {
        _b.copy(aimP).sub(m.pos); if (t?.isUnit) _b.y += t.aimY || 0; const dist = _b.length();
        if (tv) { const cl = Math.max(200, spd - _c.copy(tv).dot(_b) / dist); _b.addScaledVector(tv, Math.min(dist / cl, 3.5)); }
        _b.normalize();
        if (dir.dot(_b) < 0.1) m.target = null;
        else {
          const gl = m.owner.isPlayer ? 42 : 25, maxTurn = (gl * 9.81 / Math.max(spd, 200)) * dt, ang = Math.acos(Math.min(1, dir.dot(_b)));
          if (ang > 1e-4) { _c.crossVectors(dir, _b).normalize(); dir.applyAxisAngle(_c, Math.min(ang, maxTurn)); }
        }
        if (t && !m.decoy && dist < (t.radius || 14) + spd * dt) { onHit(t, m.owner, m.pos, 60 + Math.random() * 30); this.kill(m, true); continue; }
        if (t && m.target === t) t.mslWarn = 0.4;
      }
      const boost = burn < 2.6 ? 330 : 0, ns = Math.max(150, spd + (boost - spd * spd * 0.00024 - (boost ? 0 : 12)) * dt);
      m.vel.copy(dir).multiplyScalar(ns); m.pos.addScaledVector(m.vel, dt); m.roll += dt * 5;
      m.mesh.position.copy(m.pos); _d.copy(m.pos).sub(dir); m.mesh.lookAt(_d); m.mesh.rotateZ(m.roll);
      if (boost > 0) {
        _d.copy(m.pos).addScaledVector(dir, -2.4); if (m.trail >= 0) m.trail = this.trails.push(m.trail, m, _d, 26);
        const f = 0.8 + Math.random() * 0.4; fx.emit(_d, m.vel.x, m.vel.y, m.vel.z, 0.035, 4.6 * f, 4 * f, 48, 30, 14, 0, 0); _d.addScaledVector(dir, -2.4); fx.emit(_d, m.vel.x * 0.97, m.vel.y * 0.97, m.vel.z * 0.97, 0.07, 3.4 * f, 1.2, 30, 11, 2.5, 0, 0);
      }
      if (m.age > 10 || m.pos.y < Math.max(0, heightAt(m.pos.x, m.pos.z))) this.kill(m, true);
    }
  }
  kill(m: Missile, boom: boolean) { m.active = false; m.mesh.visible = false; m.trail = -1; if (boom) { _d.copy(m.vel).multiplyScalar(0.12); this.fx.explosion(m.pos, _d, 0.5); } }
  shift(dx: number, dz: number) { for (const m of this.list) { m.pos.x -= dx; m.pos.z -= dz; } for (const f of this.flares) { f.pos.x -= dx; f.pos.z -= dz; } }
}

/** Transonic shock: a vapour shell that clings to the airframe with its apex at the nose, plus expanding
 *  pressure ripples behind it. Driven by the afterburner level and Mach number, so it blooms exactly as the
 *  jet goes through the barrier and fades once it is comfortably supersonic. */
export class MachFX {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial; i = 0;
  constructor() {
    const g = new THREE.ConeGeometry(1, 1, 44, 6, true);
    g.rotateX(-Math.PI / 2); // apex forward (-Z), base aft (+Z)
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uI: { value: 0 }, uT: { value: 0 } },
      vertexShader: /* glsl */`
        varying vec3 vN; varying vec3 vV; varying float vZ;
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          vZ = uv.y; // 0 at the apex, 1 at the open end
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform float uI; uniform float uT; varying vec3 vN; varying vec3 vV; varying float vZ;
        void main(){
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.1);
          float body = smoothstep(0.0, 0.3, vZ) * smoothstep(1.0, 0.66, vZ);
          float shimmer = 0.74 + 0.26 * sin(vZ * 22.0 - uT * 11.0);
          float a = rim * body * shimmer * uI;
          gl_FragColor = vec4(vec3(0.82, 0.92, 1.0) * a, a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; this.mesh.visible = false;
  }
  /** ab = afterburner 0..1, mach = current Mach. Returns the strength actually shown (0..1). */
  update(ab: number, mach: number, dt: number, time: number) {
    const bell = Math.max(0, 1 - Math.abs(mach - 1.04) / 0.55); // peaks as the jet goes through the barrier
    const over = Math.min(1, Math.max(0, (mach - 1.0) / 0.15)) * 0.45; // and a steady shell once supersonic
    const trans = Math.max(bell, over);
    const want = Math.min(1, Math.max(0, ab - 0.08) * 1.25) * trans;
    this.i += (want - this.i) * Math.min(1, dt * 7);
    this.mesh.visible = this.i > 0.015;
    if (this.mesh.visible) {
      const h = 9.5 + trans * 4.5, r = 1.9 + trans * 2.6; // hugs the fuselage, flares as the cone opens
      this.mesh.scale.set(r, r, h);
      this.mesh.position.set(0, 0.1, -5.3 + h * 0.5);
      this.mat.uniforms.uI.value = this.i * 0.9; this.mat.uniforms.uT.value = time;
    }
    return this.i;
  }
}
