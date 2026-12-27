import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { jetSpec, paintJet, CUT, EYE, DEG } from './jetTextures';
import type { Planform, JetSpec } from './jetTextures';
import { patchFog } from './atmosphere';

const V = () => new THREE.Vector3();
const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
export function sample(st: number[][], z: number): number[] {
  const n = st.length;
  let i = 0;
  while (i < n - 2 && z > st[i + 1][0]) i++;
  const t = Math.min(1, Math.max(0, (z - st[i][0]) / (st[i + 1][0] - st[i][0])));
  const a = st[Math.max(0, i - 1)], b = st[i], c = st[i + 1], d = st[Math.min(n - 1, i + 2)];
  const out = [z];
  for (let k = 1; k < b.length; k++) {
    let v = cr(a[k], b[k], c[k], d[k], t);
    const lo = Math.min(b[k], c[k]), hi = Math.max(b[k], c[k]), m = (hi - lo) * 0.12;
    v = Math.min(hi + m, Math.max(lo - m, v));
    out.push(k >= 2 && k <= 4 ? Math.max(0.004, v) : v);
  }
  return out;
}
function secPt(s: number[], th: number, out: THREE.Vector3, xOff = 0, sc = 1) {
  const c = Math.cos(th), sn = Math.sin(th);
  const e = 2 / (sn >= 0 ? s[5] : s[6]);
  return out.set(xOff + sc * s[2] * Math.sign(c) * Math.pow(Math.abs(c), e), s[1] + sc * (sn >= 0 ? s[3] : s[4]) * Math.sign(sn) * Math.pow(Math.abs(sn), e), s[0]);
}
const uvT = (x: number, z: number) => [0.25 + x / 28, (z + 10) / 20];
const uvS = (z: number, y: number, right: boolean) => [0.5 + (z + 10) / 40, (right ? 0.5 : 0) + (y + 2.5) / 10];

function loft(st: number[][], o: { segs: number; slices: number; xOff?: number; sa?: number; cut?: boolean; flip?: boolean; z0?: number; z1?: number; sc?: number }) {
  const sa = o.sa ?? 45 * DEG, sb = 45 * DEG, xOff = o.xOff ?? 0, sc = o.sc ?? 1;
  const sectors = [[-sb, sa, 1], [sa, Math.PI - sa, 0], [Math.PI - sa, Math.PI + sb, 2], [Math.PI + sb, 2 * Math.PI - sb, 3]];
  const zA = o.z0 ?? st[0][0], zB = o.z1 ?? st[st.length - 1][0];
  let zs: number[] = [];
  for (let i = 0; i <= o.slices; i++) zs.push(zA + (zB - zA) * i / o.slices);
  if (o.cut) { zs = zs.filter(z => Math.abs(z - CUT.z0) > 0.12 && Math.abs(z - CUT.z1) > 0.12); zs.push(CUT.z0, CUT.z1); zs.sort((a, b) => a - b); }
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const p = V(), a = V(), b = V(), c = V(), d = V();
  for (const [t0, t1, kind] of sectors) {
    const n = Math.max(2, Math.round(o.segs * (t1 - t0) / (2 * Math.PI)));
    const base = pos.length / 3;
    for (let i = 0; i < zs.length; i++) {
      const z = zs[i], s = sample(st, z), s0 = sample(st, z - 0.01), s1 = sample(st, z + 0.01);
      for (let j = 0; j <= n; j++) {
        const th = t0 + (t1 - t0) * j / n;
        secPt(s, th, p, xOff, sc);
        secPt(s, th - 0.01, a, xOff, sc); secPt(s, th + 0.01, b, xOff, sc); secPt(s0, th, c, xOff, sc); secPt(s1, th, d, xOff, sc);
        b.sub(a); d.sub(c); b.cross(d);
        if (b.lengthSq() < 1e-12) b.set(Math.cos(th), Math.sin(th), 0); b.normalize();
        if (o.flip) b.negate();
        pos.push(p.x, p.y, p.z); nor.push(b.x, b.y, b.z);
        const u = kind === 0 || kind === 3 ? uvT(p.x, p.z) : uvS(p.z, p.y, kind === 1);
        uv.push(u[0], u[1]);
      }
    }
    for (let i = 0; i < zs.length - 1; i++) {
      const zm = (zs[i] + zs[i + 1]) / 2;
      if (o.cut && kind === 0 && zm > CUT.z0 && zm < CUT.z1) continue;
      for (let j = 0; j < n; j++) {
        const A = base + i * (n + 1) + j, B = A + 1, C = A + n + 1, D = C + 1;
        if (o.flip) idx.push(A, C, B, B, C, D); else idx.push(A, B, C, B, D, C);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function pfPt(p: Planform, s: number, c: number, out: THREE.Vector3) {
  const le = p.root.le + (p.tip.le - p.root.le) * s, te = p.root.te + (p.tip.te - p.root.te) * s;
  out.set(p.root.x + (p.tip.x - p.root.x) * s, p.root.y + (p.tip.y - p.root.y) * s, le + (te - le) * c);
  return te - le;
}
function wingGeo(p: Planform, s0: number, s1: number, c0: number, c1: number, ns: number, nc: number) {
  const pos: number[] = [], idx: number[] = [];
  const ring: [number, number][] = [];
  for (let k = 0; k <= nc; k++) { let f = 1 - k / nc; if (c0 === 0) f = f * f; ring.push([c0 + (c1 - c0) * f, 1]); }
  for (let k = c0 === 0 ? 1 : 0; k <= nc; k++) { let f = k / nc; if (c0 === 0) f = f * f; ring.push([c0 + (c1 - c0) * f, -1]); }
  const K = ring.length, v = V();
  const pt = (s: number, k: number) => {
    const [c, sg] = ring[k];
    const ch = pfPt(p, s, c, v), t = p.tr + (p.tt - p.tr) * s;
    const yt = 5 * t * ch * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * c * c * c * c);
    v.y += sg * Math.max(yt, 0.004);
    return v;
  };
  for (let i = 0; i <= ns; i++) for (let k = 0; k < K; k++) { const q = pt(s0 + (s1 - s0) * i / ns, k); pos.push(q.x, q.y, q.z); }
  const closeTE = c1 < 0.999;
  for (let i = 0; i < ns; i++) for (let k = 0; k < (closeTE ? K : K - 1); k++) {
    const a = i * K + k, b = (i + 1) * K + k, c = i * K + (k + 1) % K, d = (i + 1) * K + (k + 1) % K;
    idx.push(a, b, c, b, d, c);
  }
  for (const end of [0, 1]) { // caps
    const base = pos.length / 3, s = end ? s1 : s0;
    for (let k = 0; k < K; k++) { const q = pt(s, k); pos.push(q.x, q.y, q.z); }
    for (let k = 0; k < nc; k++) {
      const a = base + k, b = base + k + 1, c = base + K - 1 - k, d = base + K - 2 - k;
      if (end) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function mirrorX(g: THREE.BufferGeometry) {
  const m = g.clone(); m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const ix = m.index;
  if (ix) { const a = ix.array as any; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } }
  else { // non-indexed: swap verts 1,2 of each tri for all attributes
    for (const name in m.attributes) { const at = m.attributes[name], n = at.itemSize, arr = at.array as any; for (let i = 0; i < at.count; i += 3) for (let k = 0; k < n; k++) { const t = arr[(i + 1) * n + k]; arr[(i + 1) * n + k] = arr[(i + 2) * n + k]; arr[(i + 2) * n + k] = t; } }
    for (const name in m.morphAttributes) for (const at of (m.morphAttributes as any)[name]) { const n = at.itemSize, arr = at.array as any; for (let i = 0; i < at.count; i += 3) for (let k = 0; k < n; k++) { const t = arr[(i + 1) * n + k]; arr[(i + 1) * n + k] = arr[(i + 2) * n + k]; arr[(i + 2) * n + k] = t; } }
  }
  return m;
}
function setUV(g: THREE.BufferGeometry, mode: 'top' | 'L' | 'R') {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const u = mode === 'top' ? uvT(p.getX(i), p.getZ(i)) : uvS(p.getZ(i), p.getY(i), mode === 'R'); uv[i * 2] = u[0]; uv[i * 2 + 1] = u[1]; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
function vc(g: THREE.BufferGeometry, r: number, gg: number, b: number) {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv');
  return g;
}
const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
const zCyl = (r0: number, r1: number, z0: number, z1: number, seg = 12, open = false) => new THREE.CylinderGeometry(r1, r0, z1 - z0, seg, 1, open).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);

export function rim(spec: JetSpec, z: number) { const p = secPt(sample(spec.fuselage, z), CUT.a, V()); return { bx: p.x, by: p.y }; }
const CAN = [[-6.75, 0], [-6.25, 0.3], [-5.6, 0.58], [-4.85, 0.7], [-4.0, 0.63], [-3.3, 0.43], [-2.75, 0.2]];
export function canopyGeo(spec: JetSpec, seg = 18, slices = 22, inset = 0) {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= slices; i++) {
    const z = CAN[0][0] + (CAN[CAN.length - 1][0] - CAN[0][0]) * i / slices;
    const r = rim(spec, z), H = sample(CAN, z)[1] - inset;
    for (let j = 0; j <= seg; j++) { const ph = Math.PI * j / seg; pos.push((r.bx - inset) * Math.cos(ph), r.by + Math.max(0, H) * Math.pow(Math.sin(ph), 0.85), z); }
  }
  for (let i = 0; i < slices; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export function canopyArc(spec: JetSpec, z: number, rad: number, inset = 0.0) {
  const r = rim(spec, z), H = sample(CAN, z)[1] - inset, pts: THREE.Vector3[] = [];
  for (let j = 0; j <= 14; j++) { const ph = Math.PI * j / 14; pts.push(new THREE.Vector3((r.bx - inset) * Math.cos(ph), r.by + H * Math.pow(Math.sin(ph), 0.85), z)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, rad, 5, false);
}
export function tubGeo(spec: JetSpec, floorY = -0.42) {
  const pos: number[] = [], idx: number[] = [], n = 8;
  for (let i = 0; i <= n; i++) {
    const z = CUT.z0 + (CUT.z1 - CUT.z0) * i / n, r = rim(spec, z), wx = Math.min(r.bx - 0.05, 0.56);
    pos.push(r.bx - 0.01, r.by, z, wx, r.by - 0.08, z, wx, floorY, z, -wx, floorY, z, -wx, r.by - 0.08, z, -r.bx + 0.01, r.by, z);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 5; j++) { const a = i * 6 + j, b = a + 1, c = a + 6, d = c + 1; idx.push(a, b, c, b, d, c); }
  // end walls
  const b0 = 0, b1 = n * 6;
  idx.push(b0, b0 + 4, b0 + 1, b0, b0 + 5, b0 + 4, b0 + 1, b0 + 3, b0 + 2, b0 + 1, b0 + 4, b0 + 3);
  idx.push(b1, b1 + 1, b1 + 4, b1, b1 + 4, b1 + 5, b1 + 1, b1 + 2, b1 + 3, b1 + 1, b1 + 3, b1 + 4);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const f = g.toNonIndexed(); f.computeVertexNormals(); return f;
}

function nozzleGeo(R1: number) {
  const N = 16, R0 = 0.6, L = 1.3, pos: number[] = [];
  const P = (r: number, a: number, z: number) => [r * Math.cos(a), r * Math.sin(a), z];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...b, ...d, ...c);
  for (let i = 0; i < N; i++) {
    const a0 = (i + 0.07) / N * Math.PI * 2, a1 = (i + 0.93) / N * Math.PI * 2, f0 = i / N * Math.PI * 2, f1 = (i + 1) / N * Math.PI * 2;
    quad(P(R0, a0, 0), P(R0, a1, 0), P(R1, a0, L), P(R1, a1, L));
    quad(P(R0 - 0.02, f0, 0), P(R0 - 0.02, f1, 0), P(R1 - 0.02, f0, L - 0.03), P(R1 - 0.02, f1, L - 0.03));
    quad(P(R0 - 0.05, f1, 0), P(R0 - 0.05, f0, 0), P(R1 - 0.05, f1, L - 0.03), P(R1 - 0.05, f0, L - 0.03));
    quad(P(R1 - 0.02, f0, L - 0.03), P(R1 - 0.02, f1, L - 0.03), P(R1 - 0.05, f0, L - 0.03), P(R1 - 0.05, f1, L - 0.03));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}
function missileGeo() {
  const n = 14, W = [0.74, 0.75, 0.76], parts = [
    vc(zCyl(0.07, 0.07, -0.95, 1.5, n), W[0], W[1], W[2]), vc(zCyl(0.071, 0.071, -1.2, -0.95, n), 0.2, 0.21, 0.22), vc(zCyl(0.0725, 0.0725, -0.55, -0.48, n, true), 0.62, 0.45, 0.04),
    vc(zCyl(0.0725, 0.0725, 0.2, 0.27, n, true), 0.42, 0.18, 0.05), vc(new THREE.SphereGeometry(0.071, n, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 2.1).translate(0, 0, -1.2), 0.03, 0.035, 0.05),
    vc(zCyl(0.055, 0.066, 1.5, 1.6, n, true), 0.09, 0.085, 0.08), vc(new THREE.CircleGeometry(0.055, n).translate(0, 0, 1.52), 0.015, 0.012, 0.01),
  ];
  const fin = (r0: number, r1: number, z0: number, zt: number, z1: number, a: number, c: number) => {
    const t = 0.006, p = [[r0, z0], [r1, zt], [r1, z1], [r0, z1]], pos: number[] = [];
    for (const s of [t, -t]) { const q = s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]; for (const i of q) pos.push(p[i][0], s, p[i][1]); }
    const e = [[0, 1], [1, 2], [2, 3]]; for (const [i, j] of e) { const A = p[i], B = p[j]; pos.push(A[0], t, A[1], B[0], t, B[1], B[0], -t, B[1], A[0], t, A[1], B[0], -t, B[1], A[0], -t, A[1]); }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return vc(g.rotateZ(a), c, c, c * 1.02);
  };
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; parts.push(fin(0.068, 0.34, 1.0, 1.22, 1.5, a, 0.6), fin(0.068, 0.24, -0.86, -0.66, -0.58, a, 0.55), fin(0.068, 0.13, -0.3, -0.1, 0.8, a, 0.66)); }
  return mergeGeometries(parts)!.scale(1.3, 1.3, 1.3);
}
/** six-barrel rotary cannon cluster, axis = Z, muzzles at -Z */
function gatlingGeo() {
  const g: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, x = Math.cos(a) * 0.078, y = Math.sin(a) * 0.078; g.push(flat(zCyl(0.024, 0.028, -1.55, 0, 8, true)).translate(x, y, 0), flat(zCyl(0.034, 0.034, -1.6, -1.42, 8, true)).translate(x, y, 0), flat(new THREE.CircleGeometry(0.02, 8).rotateY(Math.PI)).translate(x, y, -1.5)); }
  for (const z of [-1.22, -0.72, -0.2]) g.push(flat(zCyl(0.122, 0.122, z, z + 0.07, 12)));
  g.push(flat(zCyl(0.03, 0.03, -1.3, 0, 8)));
  g.forEach(q => q.deleteAttribute('uv'));
  return mergeGeometries(g)!.scale(1.75, 1.75, 1.6);
}
export const GUN = { x: 3.7, y: 0.6, z: -1.1, muzzle: -3.8 };

/** Airframe paint that can be scorched, holed and torn off. Uniforms are per aircraft. */
export function damageSkin(base: THREE.MeshStandardMaterial) {
  const m = base.clone(); m.onBeforeCompile = () => {};
  const u = { uDmg: { value: 0 }, uHits: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -99, 0, 0)) }, uCut: { value: new THREE.Vector2(1, 0) } };
  m.onBeforeCompile = (sh: any) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp; uniform float uDmg; uniform vec4 uHits[8]; uniform vec2 uCut; float dmgBare; float dmgHot;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        dmgBare = 0.0; dmgHot = 0.0;
        if (uDmg > 0.001) {
          vec2 dq = vLp.xz*0.31 + vLp.y*0.17;
          vec4 da = texture2D(uNoise, dq), db = texture2D(uNoise, dq*4.3);
          float dn = da.r*0.62 + db.a*0.38;
          if (uCut.y > 0.0) { float ce = uCut.y + (db.r - 0.5)*1.1 - vLp.x*uCut.x; if (ce < 0.0) discard; dmgBare = max(dmgBare, smoothstep(0.32, 0.0, ce)); dmgHot += smoothstep(0.13, 0.0, ce)*0.5; diffuseColor.rgb *= mix(0.22, 1.0, smoothstep(0.1, 1.5, ce)); }
          float wear = smoothstep(0.80 - uDmg*0.36, 0.86 - uDmg*0.36, dn);
          float scr = smoothstep(0.70, 0.76, texture2D(uNoise, vec2(vLp.x*2.7 + vLp.y*2.1, vLp.z*0.22)).r)*smoothstep(0.2, 0.7, uDmg);
          dmgBare = max(dmgBare, max(wear*0.85, scr));
          float soot = smoothstep(0.86 - uDmg*0.62, 1.12 - uDmg*0.62, da.a*0.7 + db.r*0.3 + smoothstep(-3.0, 7.0, vLp.z)*0.16*uDmg);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.33, 0.35), dmgBare*0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.011, 0.010), soot*0.9);
          for (int i = 0; i < 8; i++) {
            vec3 v = vLp - uHits[i].xyz; if (abs(v.y) > 8.0) continue;
            float r = length(v*vec3(1.0, 0.8, 1.0)) + (db.r - 0.5)*0.16;
            float st = exp(-dot(v.xy, v.xy)*7.0)*smoothstep(-0.15, 0.1, v.z)*smoothstep(2.6, 0.0, v.z);
            diffuseColor.rgb *= 1.0 - 0.85*max(st, smoothstep(0.75, 0.15, r));
            float ring = smoothstep(0.30, 0.22, r)*smoothstep(0.11, 0.17, r);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.46), ring*0.85); dmgBare = max(dmgBare, ring);
            diffuseColor.rgb *= smoothstep(0.09, 0.14, r); dmgHot += smoothstep(0.30, 0.10, r)*uHits[i].w;
          }
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.36, dmgBare);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.9, dmgBare*0.8);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(5.0, 1.3, 0.18)*dmgHot;');
  };
  patchFog(m); m.customProgramCacheKey = () => 'jetskin-dmg';
  return { mat: m, u };
}

const FLAME_VS = `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalMatrix*normal; vV = -mv.xyz; gl_Position = projectionMatrix*mv; }`;
const FLAME_FS = `uniform float uAB; uniform float uThr; uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h1(float n){ return fract(sin(n)*43758.5); } float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f*f*(3.0 - 2.0*f)); }
void main(){ float f = abs(dot(normalize(vN), normalize(vV)));
  if (vUv.x < 0.0) { gl_FragColor = vec4(mix(vec3(1.0,0.34,0.08), vec3(1.0,0.7,0.4), uAB)*(0.22*uThr + 7.0*uAB)*(0.3+0.7*f), 1.0); return; }
  float t = vUv.y; float fl = 0.72 + 0.5*n1(t*9.0 - uT*46.0); float core = pow(1.0 - t, 1.5);
  float dia = 0.42 + 1.5*pow(max(sin(t*21.0 + 1.0), 0.0), 3.0)*pow(1.0 - t, 1.6); // shock diamonds
  vec3 c = mix(vec3(1.0,0.30,0.05), vec3(0.62,0.72,1.0), smoothstep(0.35, 0.95, core))*(0.5 + 6.0*core)*dia*fl;
  gl_FragColor = vec4(c*pow(f, 1.5)*core*uAB*2.1, 1.0); }`;
const MUZ_FS = `uniform float uT; varying vec2 vUv; void main(){ vec2 q = vUv - 0.5; float a = atan(q.y, q.x), r = length(q)*2.0; float s = 0.45 + 0.55*pow(abs(sin(a*2.5 + uT*37.0)), 3.0); float g = max(0.0, 1.0 - r/s); gl_FragColor = vec4(vec3(1.0, 0.62, 0.22)*(g*g*22.0 + pow(max(0.0, 1.0 - r), 4.0)*18.0), 1.0); }`;

export interface JetAssets { spec: JetSpec; hi: THREE.Group; lo: THREE.Group; flameMat: THREE.ShaderMaterial; missile: THREE.Mesh; glassMat: THREE.Material; skinMat: THREE.MeshStandardMaterial; vcMat: THREE.Material; }

export function buildJetAssets(variant: number, texRes: number, aniso: number): JetAssets {
  const spec = jetSpec(variant);
  const tex = paintJet(spec, texRes, aniso);
  const skinMat = patchFog(new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: tex.orm, metalnessMap: tex.orm, roughness: 1, metalness: 1, envMapIntensity: 1.0 }));
  const metalMat = patchFog(new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.42, metalness: 0.95 }));
  const vcMat = patchFog(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 }));
  const glassMat = patchFog(new THREE.MeshStandardMaterial({ color: variant === 0 ? 0x3a2c12 : 0x14262c, roughness: 0.04, metalness: 1, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.6 }));
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const flameMat = new THREE.ShaderMaterial({ uniforms: { uAB: { value: 0 }, uThr: { value: 0.5 }, uT: { value: 0 } }, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, transparent: true });

  const gunMat = patchFog(new THREE.MeshStandardMaterial({ color: 0x5a5a5e, roughness: 0.34, metalness: 0.95, emissive: 0xff4a10, emissiveIntensity: 0 }));
  const muzMat = new THREE.ShaderMaterial({ uniforms: { uT: flameMat.uniforms.uT }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: MUZ_FS, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
  const build = (hiDetail: boolean) => {
    const root = new THREE.Group();
    const D = hiDetail ? 1 : 0.3;
    const skin: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [], vcs: THREE.BufferGeometry[] = [], lights: THREE.BufferGeometry[] = [], cock: THREE.BufferGeometry[] = [];
    const moving: [string, THREE.BufferGeometry, number[], number[]][] = [];
    const v0 = V(), v1 = V();
    // fuselage + nacelles
    skin.push(loft(spec.fuselage, { segs: Math.round(40 * D), slices: Math.round(56 * D), sa: CUT.a, cut: true }));
    for (const sg of [-1, 1]) {
      const x = sg * spec.nacX;
      skin.push(loft(spec.nacelle, { segs: Math.round(32 * D), slices: Math.round(26 * D), xOff: x }));
      if (hiDetail) {
        const z0 = spec.nacelle[0][0];
        const lip = [[z0, -0.3, 0.5, 0.52, 0.5, 7, 7], [z0 + 0.04, -0.3, 0.455, 0.475, 0.455, 7, 7]];
        skin.push(loft(lip, { segs: 32, slices: 1, xOff: x, flip: true }));
        vcs.push(vc(loft(spec.nacelle, { segs: 20, slices: 6, xOff: x, flip: true, sc: 0.91, z0: z0 + 0.04, z1: -0.8 }), 0.05, 0.05, 0.055));
        const fan = new THREE.CircleGeometry(0.56, 20).rotateY(Math.PI).translate(x, -0.24, -0.8);
        vcs.push(vc(fan, 0.02, 0.02, 0.022));
        for (let i = 0; i < 9; i++) vcs.push(vc(new THREE.BoxGeometry(0.5, 0.03, 0.02).translate(0.27, 0, 0).rotateZ(i / 9 * Math.PI * 2 + 0.2).translate(x, -0.24, -0.84), 0.12, 0.12, 0.13));
      } else vcs.push(vc(new THREE.CircleGeometry(0.48, 8).rotateY(Math.PI).translate(x, -0.3, spec.nacelle[0][0] + 0.02), 0.03, 0.03, 0.03));
    }
    // wings (box + fixed trailing bits + control surfaces)
    const ns = hiDetail ? 8 : 2, nc = hiDetail ? 9 : 3;
    const both = (g: THREE.BufferGeometry, arr: THREE.BufferGeometry[]) => { arr.push(setUV(g, 'top'), setUV(mirrorX(g), 'top')); };
    const W = spec.wing;
    both(wingGeo(W, 0, 1, 0, 0.74, ns, nc), skin);
    both(wingGeo(W, 0, 0.06, 0.74, 1, 1, 2), skin); both(wingGeo(W, 0.93, 1, 0.74, 1, 1, 2), skin);
    both(wingGeo(spec.lerx, 0, 1, 0, 1, hiDetail ? 4 : 1, hiDetail ? 6 : 2), skin);
    const surf = (name: string, p: Planform, s0: number, s1: number, c0: number, xf?: THREE.Matrix4, uvm: 'top' | 'side' = 'top') => {
      for (const sg of [1, -1]) {
        let g = wingGeo(p, s0, s1, c0, 1, hiDetail ? 3 : 1, hiDetail ? 4 : 2);
        pfPt(p, s0, c0 + (c0 === 0 ? 0.42 : 0), v0); pfPt(p, s1, c0 + (c0 === 0 ? 0.42 : 0), v1);
        if (c0 === 0) v1.z = v0.z; // all-moving: pivot on a lateral axis
        if (xf) { g.applyMatrix4(xf); v0.applyMatrix4(xf); v1.applyMatrix4(xf); }
        if (sg < 0) { g = mirrorX(g); v0.x *= -1; v1.x *= -1; }
        setUV(g, uvm === 'top' ? 'top' : sg > 0 ? 'R' : 'L');
        const ax = v1.clone().sub(v0).normalize();
        if (uvm === 'top' ? ax.x < 0 : ax.y < 0) ax.negate();
        moving.push([name + (sg > 0 ? 'R' : 'L'), g, v0.toArray(), ax.toArray()]);
      }
    };
    surf('flap', W, 0.06, 0.52, 0.74); surf('ail', W, 0.54, 0.93, 0.74);
    surf('stab', spec.stab, 0, 1, 0);
    // fins
    const finM = new THREE.Matrix4().makeTranslation(spec.finX, spec.finY, 0).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2 - spec.finCant));
    const F = spec.fin;
    for (const [s0, s1, c0, c1] of [[0, 1, 0, 0.68], [0, 0.1, 0.68, 1], [0.88, 1, 0.68, 1]]) {
      const g = wingGeo(F, s0, s1, c0, c1, c0 === 0 ? (hiDetail ? 5 : 2) : 1, c0 === 0 ? nc : 2).applyMatrix4(finM);
      skin.push(setUV(g, 'R'), setUV(mirrorX(g), 'L'));
    }
    surf('rud', F, 0.1, 0.88, 0.68, finM, 'side');
    if (variant === 1) { // ventral strakes
      const vp: Planform = { root: { x: 0, le: 5.6, te: 7.6, y: 0 }, tip: { x: 0.75, le: 6.6, te: 7.7, y: 0 }, tr: 0.04, tt: 0.03 };
      const g = wingGeo(vp, 0, 1, 0, 1, 1, 3).applyMatrix4(new THREE.Matrix4().makeTranslation(spec.nacX + 0.45, -0.5, 0).multiply(new THREE.Matrix4().makeRotationZ(-70 * DEG)));
      skin.push(setUV(g, 'R'), setUV(mirrorX(g), 'L'));
    }
    // air brake
    const brake = setUV(new THREE.BoxGeometry(1.0, 0.045, 2.3).translate(0, 0.79, 2.25), 'top');
    moving.push(['brake', brake, [0, 0.79, 1.1], [1, 0, 0]]);
    // canopy frame, cockpit tub, pilot
    if (hiDetail) {
      for (const z of [-5.78, -3.32]) vcs.push(vc(canopyArc(spec, z, 0.032), 0.1, 0.105, 0.11));
      for (const sg of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let z = -6.6; z <= -2.85; z += 0.25) { const r = rim(spec, z); pts.push(new THREE.Vector3(sg * r.bx, r.by + 0.01, z)); }
        vcs.push(vc(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.03, 5), 0.1, 0.105, 0.11));
      }
    }
    cock.push(vc(tubGeo(spec), 0.05, 0.055, 0.06));
    const hy = EYE.y + 0.02, hz = EYE.z + 0.1;
    cock.push(vc(new THREE.SphereGeometry(0.135, hiDetail ? 14 : 6, hiDetail ? 10 : 5).translate(0, hy, hz), 0.5, 0.52, 0.5));
    if (hiDetail) {
      cock.push(vc(new THREE.SphereGeometry(0.139, 12, 8, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.3).rotateX(-Math.PI / 2).translate(0, hy + 0.005, hz), 0.03, 0.03, 0.035));
      cock.push(vc(new THREE.BoxGeometry(0.1, 0.09, 0.09).translate(0, hy - 0.1, hz - 0.1), 0.12, 0.13, 0.12));
      cock.push(vc(new THREE.CapsuleGeometry(0.19, 0.3, 3, 8).translate(0, hy - 0.5, hz + 0.03), 0.22, 0.25, 0.17));
      cock.push(vc(new THREE.BoxGeometry(0.56, 0.16, 0.24).translate(0, hy - 0.3, hz + 0.03), 0.2, 0.23, 0.16));
      cock.push(vc(new THREE.BoxGeometry(0.46, 1.25, 0.12).translate(0, 0.33, hz + 0.3), 0.07, 0.07, 0.075));
      cock.push(vc(new THREE.BoxGeometry(0.3, 0.26, 0.14).translate(0, hy + 0.05, hz + 0.26), 0.09, 0.09, 0.09));
      cock.push(vc(new THREE.BoxGeometry(0.9, 0.05, 0.6).translate(0, rim(spec, -5.9).by - 0.02, -5.85), 0.03, 0.03, 0.035));
      cock.push(vc(new THREE.BoxGeometry(0.22, 0.2, 0.01).translate(0, EYE.y, -5.72), 0.25, 0.4, 0.3));
    }
    // nozzles + flames
    for (const sg of [-1, 1]) {
      const x = sg * spec.nacX;
      metal.push(flat(zCyl(0.615, 0.6, spec.nozZ - 0.05, spec.nozZ + 0.14, hiDetail ? 20 : 8, true)).translate(x, spec.nozY, 0));
      vcs.push(vc(new THREE.CircleGeometry(0.58, 12).translate(x, spec.nozY, spec.nozZ + 0.1), 0.02, 0.018, 0.016));
      const ng = nozzleGeo(0.4); ng.morphAttributes.position = [nozzleGeo(0.57).attributes.position];
      const nm = new THREE.Mesh(ng, metalMat); nm.name = 'noz' + (sg > 0 ? 'R' : 'L'); nm.position.set(x, spec.nozY, spec.nozZ + 0.1);
      if (hiDetail) root.add(nm); else { const sgeo = nozzleGeo(0.45); sgeo.translate(x, spec.nozY, spec.nozZ + 0.1); metal.push(sgeo); }
      const cone = new THREE.CylinderGeometry(0.06, 0.4, 1, 10, 4, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
      const disc = new THREE.CircleGeometry(0.5, 10); const du = disc.attributes.uv; for (let i = 0; i < du.count; i++) du.setXY(i, -1, 0);
      const fg = mergeGeometries([cone, disc])!;
      const fm = new THREE.Mesh(fg, flameMat); fm.name = 'flame' + (sg > 0 ? 'R' : 'L'); fm.position.set(x, spec.nozY, spec.nozZ + 0.35); fm.scale.set(1, 1, 4);
      root.add(fm);
    }
    // rotary cannons in shoulder fairings
    for (const sg of [-1, 1]) {
      const gx = sg * GUN.x;
      const n = hiDetail ? 20 : 6, pod = (r0: number, r1: number, z0: number, z1: number, open = false) => skin.push(setUV(zCyl(r0, r1, z0, z1, n, open).translate(gx, GUN.y, 0), 'top'));
      pod(0.24, 0.3, GUN.z, 0.1); pod(0.3, 0.3, 0.1, 1.5, true); pod(0.3, 0.05, 1.5, 3.3); skin.push(setUV(new THREE.BoxGeometry(0.14, 0.4, 2.2).translate(gx, GUN.y - 0.33, 0.9), 'top'));
      if (hiDetail) {
        const gm = new THREE.Mesh(gatlingGeo(), gunMat); gm.name = 'gun' + (sg > 0 ? 'R' : 'L'); gm.position.set(gx, GUN.y, GUN.z - 0.08); root.add(gm);
        const q = [new THREE.PlaneGeometry(1.5, 1.5), new THREE.PlaneGeometry(0.9, 2.6).rotateX(Math.PI / 2).translate(0, 0, -0.9), new THREE.PlaneGeometry(2.6, 0.9).rotateY(Math.PI / 2).translate(0, 0, -0.9)];
        const mz = new THREE.Mesh(mergeGeometries(q)!, muzMat); mz.name = 'muz' + (sg > 0 ? 'R' : 'L'); mz.position.set(gx, GUN.y, GUN.muzzle - 0.15); mz.visible = false; mz.renderOrder = 12; root.add(mz);
      }
    }
    // pylons, pitot, antennas, lights, gun
    spec.stations.forEach((s, i) => { for (const sg of [-1, 1]) vcs.push(vc(i === 0 ? new THREE.BoxGeometry(0.07, 0.08, 2.3).translate(sg * s[0], s[1] + 0.0, s[2]) : new THREE.BoxGeometry(0.07, 0.3, 1.5).translate(sg * s[0], s[1] + 0.22, s[2] + 0.1), 0.3, 0.32, 0.34)); });
    if (hiDetail) {
      const nose = spec.fuselage[0];
      metal.push(flat(zCyl(0.004, 0.018, nose[0] - 0.75, nose[0] + 0.1, 6)).translate(0, nose[1], 0));
      for (const [z, y, s] of [[-2.3, 0.86, 1], [0.6, 0.86, 1], [-1.2, -0.78, -1], [2.2, -0.7, -1]]) vcs.push(vc(new THREE.BoxGeometry(0.02, 0.26, 0.3).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, 0, 0, 0)).translate(0, y + s * 0.1, z), 0.16, 0.17, 0.18));
      vcs.push(vc(new THREE.CircleGeometry(0.07, 10).rotateY(Math.PI).translate(0.98, 0.3, -3.2), 0.01, 0.01, 0.01));
      const wt = V(); pfPt(W, 1, 0.5, wt);
      lights.push(vc(new THREE.SphereGeometry(0.05, 6, 4).translate(wt.x + 0.05, wt.y, wt.z), 0.2, 6, 0.6), vc(new THREE.SphereGeometry(0.05, 6, 4).translate(-wt.x - 0.05, wt.y, wt.z), 7, 0.25, 0.15));
      lights.push(vc(new THREE.SphereGeometry(0.045, 6, 4).translate(0, 0.08, spec.fuselage[spec.fuselage.length - 1][0]), 4, 4, 4));
      for (const sg of [-1, 1]) {
        lights.push(vc(new THREE.BoxGeometry(0.012, 0.07, 0.55).translate(sg * 0.6, 0.12, -7.3), 0.9, 1.3, 0.35));
        lights.push(vc(new THREE.BoxGeometry(0.012, 0.07, 0.6).translate(sg * (spec.nacX + 0.665), -0.05, 2.5), 0.9, 1.3, 0.35));
      }
    }
    const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string, parent: THREE.Object3D = root) => {
      if (!geos.length) return null;
      const m = new THREE.Mesh(mergeGeometries(geos.map(g => { const f = flat(g); if (mat !== skinMat) f.deleteAttribute('uv'); return f; }))!, mat);
      m.name = name; parent.add(m); return m;
    };
    if (!hiDetail) skin.push(...moving.map(q => q[1]));
    add(skin, skinMat, 'skin'); add(metal, metalMat, 'metal'); add(vcs, vcMat, 'vc'); add(lights, lightMat, 'lights');
    const ext = new THREE.Group(); ext.name = 'extCockpit'; root.add(ext); if (hiDetail) add(cock, vcMat, 'cock', ext);
    const can = new THREE.Mesh(canopyGeo(spec, hiDetail ? 18 : 6, hiDetail ? 22 : 7), glassMat); can.name = 'canopy'; can.renderOrder = 5; root.add(can);
    if (hiDetail) for (const [name, g, piv, ax] of moving) { const m = new THREE.Mesh(g, skinMat); m.name = name; m.userData.piv = piv; m.userData.ax = ax; m.matrixAutoUpdate = false; root.add(m); }
    if (hiDetail) { // retractable undercarriage for carrier launches
      const gear = new THREE.Group(); gear.name = 'gear';
      const gp: THREE.BufferGeometry[] = [];
      const wheel = (x: number, y: number, z: number, r: number) => { gp.push(vc(new THREE.CylinderGeometry(r, r, 0.13, 12).rotateZ(Math.PI / 2).translate(x, y, z), 0.015, 0.015, 0.015), vc(new THREE.CylinderGeometry(0.045, 0.055, 0.65, 8).translate(x, y + 0.38, z), 0.35, 0.36, 0.37)); };
      wheel(0, -0.95, -5.7, 0.22); for (const sg of [-1, 1]) wheel(sg * 1.35, -1.05, 0.9, 0.3);
      const gm = new THREE.Mesh(mergeGeometries(gp)!, vcMat); gear.add(gm); gear.visible = false; root.add(gear);
    }
    return root;
  };
  const missile = new THREE.Mesh(missileGeo(), vcMat);
  return { spec, hi: build(true), lo: build(false), flameMat, missile, glassMat, skinMat, vcMat };
}

const _ax = V(), _p = V(), _q = new THREE.Quaternion();
function setHinge(m: THREE.Object3D | undefined, ang: number) {
  if (!m) return;
  const piv = m.userData.piv, ax = m.userData.ax;
  _ax.set(ax[0], ax[1], ax[2]); _q.setFromAxisAngle(_ax, ang);
  _p.set(piv[0], piv[1], piv[2]).applyQuaternion(_q);
  m.matrix.makeRotationFromQuaternion(_q).setPosition(piv[0] - _p.x, piv[1] - _p.y, piv[2] - _p.z);
  m.matrixWorldNeedsUpdate = true;
}

export class JetVisual {
  group = new THREE.Group(); hi: THREE.Group; lo: THREE.Group; parts: Record<string, any> = {}; flameMat: THREE.ShaderMaterial;
  missiles: THREE.Mesh[] = []; ext: THREE.Object3D; canopy: THREE.Object3D; isHi = false;
  c = { pitch: 0, roll: 0, yaw: 0, noz: 0, brake: 0 };
  skin: ReturnType<typeof damageSkin>; nHit = 0; gunSpin = 0; gunHeat = 0; gunMat: THREE.MeshStandardMaterial | null = null; cutSide = 0;
  constructor(public assets: JetAssets) {
    this.hi = assets.hi.clone(true); this.lo = assets.lo.clone(true);
    this.flameMat = assets.flameMat.clone(); this.skin = damageSkin(assets.skinMat);
    for (const r of [this.hi, this.lo]) r.traverse((o: any) => {
      if (o.name.startsWith('flame')) o.material = this.flameMat; else if (o.material === assets.skinMat) o.material = this.skin.mat;
      else if (o.name === 'gunL' || o.name === 'gunR') { if (!this.gunMat) { this.gunMat = o.material.clone(); this.gunMat!.onBeforeCompile = o.material.onBeforeCompile; } o.material = this.gunMat; }
      else if (o.name.startsWith('muz')) { const m = o.material.clone(); m.uniforms.uT = this.flameMat.uniforms.uT; o.material = m; }
    });
    for (const n of ['flapL', 'flapR', 'ailL', 'ailR', 'stabL', 'stabR', 'rudL', 'rudR', 'brake', 'nozL', 'nozR', 'flameL', 'flameR', 'gunL', 'gunR', 'muzL', 'muzR']) this.parts[n] = this.hi.getObjectByName(n);
    this.parts.loFlames = [this.lo.getObjectByName('flameL'), this.lo.getObjectByName('flameR')];
    this.ext = this.hi.getObjectByName('extCockpit')!; this.canopy = this.hi.getObjectByName('canopy')!;
    assets.spec.stations.forEach(s => { for (const sg of [1, -1]) { const m = assets.missile.clone(); m.position.set(sg * s[0], s[1] - 0.1, s[2]); this.missiles.push(m); this.hi.add(m); } });
    this.group.add(this.hi, this.lo); this.hi.visible = false;
    this.animate(0, 0, 0, 0.6, 0, 0, 1, 0);
  }
  /** register a hit in airframe-local space (world-space offset from the jet centre is pulled onto the hull) */
  hit(local: THREE.Vector3, big: boolean) {
    const W = this.assets.spec.wing, l = local;
    l.z = Math.max(-7, Math.min(7.5, l.z)); const span = l.z > W.root.le ? W.root.x + (W.tip.x - W.root.x) * Math.max(0, Math.min(1, (l.z - W.root.le) / (W.tip.le - W.root.le))) : 1;
    l.x = Math.max(-span, Math.min(span, l.x)); l.y = Math.abs(l.x) > 1.9 ? 0.16 : Math.sign(l.y || 1) * 0.72;
    const h = this.skin.u.uHits.value[this.nHit++ % 8]; h.set(l.x, l.y, l.z, big ? 3 : 1.6); return l;
  }
  setDamage(hp: number) {
    this.skin.u.uDmg.value = Math.max(0, Math.min(1, 1 - hp / 100));
  }
  /** tear a wing: returns true the first time */
  tear(side: number, x: number) {
    const c = this.skin.u.uCut.value; const first = c.y === 0 || x < c.y - 0.5; if (c.y === 0) { c.x = side; this.cutSide = side; } c.y = c.y === 0 ? x : Math.min(c.y, x);
    this.missiles.forEach(m => { if (m.position.x * c.x > c.y) m.visible = false; }); const gn = this.parts[c.x > 0 ? 'gunR' : 'gunL']; if (gn && c.y < GUN.x + 0.2) gn.visible = false; return first;
  }
  setGear(on: boolean) { const g = this.hi.getObjectByName('gear'); if (g) g.visible = on; }
  repair() { this.skin.u.uCut.value.set(1, 0); if (this.parts.gunL) this.parts.gunL.visible = this.parts.gunR.visible = true; this.cutSide = 0; for (const h of this.skin.u.uHits.value) h.set(0, -99, 0, 0); }
  gun(firing: boolean, dt: number, side: number) {
    this.gunSpin += ((firing ? 1 : 0) - this.gunSpin) * Math.min(1, dt * (firing ? 9 : 2.2)); this.gunHeat = Math.max(0, Math.min(1, this.gunHeat + (firing ? 0.45 : -0.3) * dt));
    for (const h of this.skin.u.uHits.value) if (h.w > 0) h.w = Math.max(0, h.w - dt * 0.55);
    if (!this.isHi) return; const p = this.parts;
    if (p.gunL) { const w = this.gunSpin * 34 * dt; p.gunL.rotation.z += w; p.gunR.rotation.z -= w; this.gunMat!.emissiveIntensity = this.gunHeat * this.gunHeat * 0.6; }
    if (p.muzL) { p.muzL.visible = firing && side > 0; p.muzR.visible = firing && side < 0; const k = 0.7 + Math.random() * 0.7; p.muzL.scale.setScalar(k); p.muzR.scale.setScalar(k); p.muzL.rotation.z = p.muzR.rotation.z = Math.random() * 6; }
  }
  setHi(h: boolean) { if (h !== this.isHi) { this.isHi = h; this.hi.visible = h; this.lo.visible = !h; } }
  shadows(on: boolean) { this.hi.traverse((o: any) => { if (o.isMesh && !o.name.startsWith('flame') && !o.name.startsWith('muz') && o.name !== 'lights') { o.castShadow = on && o.name !== 'canopy'; o.receiveShadow = on; } }); }
  animate(pitch: number, roll: number, yaw: number, thr: number, ab: number, brake: number, dt: number, time: number) {
    const u = this.flameMat.uniforms; u.uAB.value = ab; u.uThr.value = thr; u.uT.value = time;
    const len = 1.5 + ab * 7.5;
    if (!this.isHi) { for (const f of this.parts.loFlames) if (f) { f.scale.z = len; f.visible = ab > 0.02; } return; }
    const c = this.c, k = Math.min(1, dt * 10);
    c.pitch += (pitch - c.pitch) * k; c.roll += (roll - c.roll) * k; c.yaw += (yaw - c.yaw) * k; c.brake += (brake - c.brake) * Math.min(1, dt * 3);
    const nz = ab > 0.05 ? 0.4 + ab * 0.6 : thr < 0.3 ? 0.8 - thr * 2 : 0;
    c.noz += (nz - c.noz) * Math.min(1, dt * 2.5);
    const p = this.parts;
    setHinge(p.stabR, -c.pitch * 0.38 + c.roll * 0.14); setHinge(p.stabL, -c.pitch * 0.38 - c.roll * 0.14);
    setHinge(p.ailR, -c.roll * 0.38); setHinge(p.ailL, c.roll * 0.38);
    setHinge(p.flapR, -c.roll * 0.16 + Math.max(0, c.pitch) * 0.2); setHinge(p.flapL, c.roll * 0.16 + Math.max(0, c.pitch) * 0.2);
    setHinge(p.rudR, c.yaw * 0.42 + c.brake * 0.3); setHinge(p.rudL, c.yaw * 0.42 - c.brake * 0.3);
    setHinge(p.brake, -c.brake * 0.8);
    for (const n of [p.nozL, p.nozR]) if (n && n.morphTargetInfluences) n.morphTargetInfluences[0] = c.noz;
    for (const f of [p.flameL, p.flameR]) if (f) f.scale.set(1 + ab * 0.25, 1 + ab * 0.25, len);
  }
}
