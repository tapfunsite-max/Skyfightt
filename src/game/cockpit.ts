import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { JetSpec } from './jetTextures';
import { canopyGeo, tubGeo, rim } from './jetModel';
import { U } from './atmosphere';
import type { Jet } from './sim';

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const Y = V3(0, 1, 0);
function col(g: THREE.BufferGeometry, c: number[]) {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g;
}
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, c: number[], seg = 8, ball = true) {
  const d = b.clone().sub(a), len = d.length();
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r1, r0, len, seg, 1, true)];
  if (ball) parts.push(new THREE.SphereGeometry(r0, seg, 6).translate(0, -len / 2, 0), new THREE.SphereGeometry(r1, seg, 6).translate(0, len / 2, 0));
  const g = mergeGeometries(parts.map(p => { const f = p.index ? p.toNonIndexed() : p; f.deleteAttribute('uv'); return f; }))!;
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return col(g, c);
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number[], rx = 0) => col(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), c);

const GLOVE = [0.105, 0.104, 0.078], LEATHER = [0.036, 0.033, 0.03], SUIT = [0.092, 0.098, 0.056], GSUIT = [0.08, 0.095, 0.052], DARK = [0.024, 0.025, 0.027], GREY = [0.066, 0.07, 0.075];

const blobG = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: number[], ry = 0) => col(new THREE.SphereGeometry(1, 12, 9).scale(sx, sy, sz).rotateY(ry).translate(x, y, z), c);
/** Right hand gripping a vertical grip (axis = local Y, forward = -Z). Built from overlapping flesh-like volumes. */
function handGeos() {
  const rho = 0.034, P = (deg: number, y: number, r = rho) => V3(r * Math.cos(deg * Math.PI / 180), y, -r * Math.sin(deg * Math.PI / 180));
  const finger = (y: number, k: number, r: number) => {
    const a = [4, 74, 142, 202].map(d => d * k), gs: THREE.BufferGeometry[] = [], q = a.map((d, i) => P(d, y - i * 0.0025, rho + [0.011, 0.006, 0.002, -0.002][i]));
    for (let i = 0; i < 3; i++) gs.push(limb(q[i], q[i + 1], r - i * 0.0008, r - (i + 1) * 0.0008, i === 2 ? LEATHER : GLOVE, 10));
    gs.push(blobG(q[0].x + 0.003, q[0].y, q[0].z, r * 1.12, r * 1.02, r * 1.2, LEATHER)); // knuckle guard
    gs.push(blobG(q[1].x, q[1].y, q[1].z, r * 1.06, r * 0.9, r * 1.06, LEATHER));
    return gs;
  };
  const ys = [0.036, 0.0125, -0.011, -0.0335], main: THREE.BufferGeometry[] = [];
  for (let i = 1; i < 4; i++) main.push(...finger(ys[i], 1 - i * 0.03, 0.0125 - (i === 3 ? 0.0015 : 0)));
  for (let i = 0; i < 4; i++) { const a = P(4, ys[i], rho + 0.012), b = V3(0.054, ys[i] * 0.5 - 0.005, 0.098); main.push(limb(a, b, 0.0135, 0.018, GLOVE, 10)); if (i < 3) main.push(limb(V3(a.x + 0.012, (ys[i] + ys[i + 1]) / 2, 0.012), V3(b.x + 0.015, (ys[i] + ys[i + 1]) / 4 - 0.005, 0.085), 0.0022, 0.0022, LEATHER, 5)); }
  main.push(blobG(0.045, 0, 0.055, 0.018, 0.042, 0.05, GLOVE), blobG(0.024, 0.026, 0.058, 0.02, 0.022, 0.036, GLOVE, -0.35)); // palm + thenar
  main.push(limb(V3(0.054, -0.005, 0.092), V3(0.06, -0.012, 0.16), 0.031, 0.036, GLOVE, 14));
  main.push(col(new THREE.TorusGeometry(0.034, 0.0065, 6, 18).scale(1, 1.05, 1.5).translate(0.056, -0.007, 0.118), LEATHER), box(0.012, 0.024, 0.022, 0.09, -0.006, 0.118, [0.16, 0.16, 0.15]));
  main.push(col(new THREE.TorusGeometry(0.04, 0.008, 6, 18).translate(0.06, -0.012, 0.162), SUIT));
  const thumb = [limb(V3(0.026, 0.036, 0.046), V3(0.006, 0.056, 0.022), 0.0155, 0.0135, GLOVE, 10), limb(V3(0.006, 0.056, 0.022), V3(-0.01, 0.066, -0.008), 0.0135, 0.0115, LEATHER, 10), blobG(0.006, 0.057, 0.022, 0.0145, 0.0135, 0.0145, LEATHER)];
  return { main: mergeGeometries(main)!, index: mergeGeometries(finger(ys[0], 1, 0.0125))!, thumb: mergeGeometries(thumb)! };
}

function drawPanelAtlas() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S * 2;
  const x = c.getContext('2d')!; x.scale(2, 2);
  let seed = 7; const R = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  x.fillStyle = '#1b1d1f'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 5000; i++) { x.fillStyle = `rgba(${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},${R() > 0.5 ? 255 : 0},0.02)`; x.fillRect(R() * S, R() * S, 2, 2); }
  const label = (t: string, px: number, py: number, s = 9, colr = '#cfd3cf') => { x.fillStyle = colr; x.font = `bold ${s}px Arial`; x.textAlign = 'center'; x.fillText(t, px, py); };
  const screw = (px: number, py: number) => { x.fillStyle = '#0a0a0a'; x.beginPath(); x.arc(px, py, 3, 0, 7); x.fill(); x.strokeStyle = '#3a3a3a'; x.lineWidth = 1; x.beginPath(); x.moveTo(px - 2, py - 1); x.lineTo(px + 2, py + 1); x.stroke(); };
  const bezel = (bx: number, by: number, w: number, h: number) => {
    x.fillStyle = '#0c0d0e'; x.fillRect(bx - 16, by - 16, w + 32, h + 32); x.strokeStyle = '#34383a'; x.lineWidth = 2; x.strokeRect(bx - 16, by - 16, w + 32, h + 32);
    x.fillStyle = '#020303'; x.fillRect(bx, by, w, h);
    for (let i = 0; i < 5; i++) for (const [ox, oy] of [[bx + w * (i + 0.5) / 5, by - 9], [bx + w * (i + 0.5) / 5, by + h + 9], [bx - 9, by + h * (i + 0.5) / 5], [bx + w + 9, by + h * (i + 0.5) / 5]]) { x.fillStyle = '#2c2f31'; x.fillRect(ox - 6, oy - 4, 12, 8); x.fillStyle = '#4a4e50'; x.fillRect(ox - 5, oy - 4, 10, 2); }
    for (const [ox, oy] of [[-12, -12], [w + 12, -12], [-12, h + 12], [w + 12, h + 12]]) screw(bx + ox, by + oy);
  };
  const gauge = (gx: number, gy: number, r: number, name: string) => {
    x.fillStyle = '#060606'; x.beginPath(); x.arc(gx, gy, r, 0, 7); x.fill(); x.strokeStyle = '#484c4e'; x.lineWidth = 3; x.stroke();
    x.strokeStyle = '#d8dad6'; x.lineWidth = 1.5;
    for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283, l = i % 3 === 0 ? 0.72 : 0.84; x.beginPath(); x.moveTo(gx + Math.cos(a) * r * 0.94, gy + Math.sin(a) * r * 0.94); x.lineTo(gx + Math.cos(a) * r * l, gy + Math.sin(a) * r * l); x.stroke(); }
    const a = R() * 6.283; x.strokeStyle = '#fff'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + Math.cos(a) * r * 0.7, gy + Math.sin(a) * r * 0.7); x.stroke();
    label(name, gx, gy + r * 0.5, 8);
  };
  // main panel: top half (1024 x 512)
  bezel(60, 150, 250, 250); bezel(387, 190, 250, 270); bezel(714, 150, 250, 250);
  x.fillStyle = '#0c0d0e'; x.fillRect(402, 20, 220, 130); x.strokeStyle = '#34383a'; x.strokeRect(402, 20, 220, 130);
  x.fillStyle = '#12301a'; x.fillRect(416, 30, 192, 34); label('124.850  TCN 47X', 512, 53, 16, '#6dff8a');
  for (let i = 0; i < 12; i++) { const kx = 420 + (i % 6) * 32, ky = 74 + Math.floor(i / 6) * 36; x.fillStyle = '#2b2e30'; x.fillRect(kx, ky, 26, 28); x.fillStyle = '#44484a'; x.fillRect(kx, ky, 26, 4); label('' + ((i + 1) % 10), kx + 13, ky + 21, 12); }
  gauge(110, 80, 44, 'KTS'); gauge(215, 80, 44, 'ALT'); gauge(315, 90, 34, 'VVI'); gauge(712, 90, 34, 'AOA'); gauge(810, 80, 44, 'RPM'); gauge(915, 80, 44, 'FTIT');
  for (let i = 0; i < 12; i++) { const on = R() > 0.75; x.fillStyle = on ? '#c98a12' : '#241d0e'; x.fillRect(60 + (i % 6) * 44, 440 + Math.floor(i / 6) * 30, 40, 26); label(['ENG', 'HYD', 'OIL', 'FUEL', 'ELEC', 'OXY', 'CADC', 'NWS', 'HOOK', 'SEC', 'FLCS', 'ECM'][i], 80 + (i % 6) * 44, 457 + Math.floor(i / 6) * 30, 8, on ? '#201500' : '#5b4a22'); }
  for (let i = 0; i < 10; i++) { const kx = 730 + (i % 5) * 46, ky = 440 + Math.floor(i / 5) * 32; x.fillStyle = '#0a0a0a'; x.beginPath(); x.arc(kx + 12, ky + 12, 11, 0, 7); x.fill(); x.strokeStyle = '#5a5e60'; x.lineWidth = 2; x.stroke(); label(['MSL', 'GUN', 'RDR', 'ECM', 'IFF', 'NAV', 'TGT', 'FLR', 'CHF', 'JETT'][i], kx + 12, ky + 36 > 500 ? ky - 3 : ky - 3, 8); }
  label('MASTER ARM', 512, 480, 10, '#e6c14a'); x.fillStyle = '#7b1512'; x.fillRect(487, 486, 50, 20);
  // consoles: bottom half, two 512 squares
  for (const ox of [0, 512]) {
    x.strokeStyle = '#3a3e40'; x.lineWidth = 2;
    for (let r = 0; r < 4; r++) {
      const py = 512 + 14 + r * 124; x.strokeRect(ox + 12, py, 488, 112);
      const kind = (r + (ox ? 1 : 0)) % 3;
      for (let i = 0; i < 8; i++) {
        const px = ox + 44 + i * 60, cy = py + 60;
        if (kind === 0) { x.fillStyle = '#090909'; x.beginPath(); x.arc(px, cy, 17, 0, 7); x.fill(); x.strokeStyle = '#55595b'; x.stroke(); x.strokeStyle = '#ddd'; x.beginPath(); const a = R() * 6; x.moveTo(px, cy); x.lineTo(px + Math.cos(a) * 15, cy + Math.sin(a) * 15); x.stroke(); x.strokeStyle = '#3a3e40'; }
        else if (kind === 1) { x.fillStyle = '#0a0a0a'; x.fillRect(px - 9, cy - 16, 18, 32); x.fillStyle = '#b9bcba'; x.fillRect(px - 4, cy - (R() > 0.5 ? 14 : -2), 8, 12); }
        else { x.fillStyle = R() > 0.7 ? '#2f6b34' : '#26292b'; x.fillRect(px - 16, cy - 12, 32, 24); x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(px - 16, cy - 12, 32, 5); }
        label(['PWR', 'TEST', 'AUX', 'BIT', 'MODE', 'SEL', 'DIM', 'VOL', 'CH', 'SQL', 'ANT', 'FEED'][(i + r * 3) % 12], px, py + 100, 9);
      }
      label(['COMM', 'LIGHTING', 'FUEL', 'ECS', 'AVIONICS POWER', 'SENSOR', 'ENGINE', 'FLT CONTROL'][r + (ox ? 4 : 0)], ox + 256, py + 22, 11, '#e2e4e0');
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class Cockpit {
  group = new THREE.Group(); glassGroup = new THREE.Group();
  stick = new THREE.Group(); throttle = new THREE.Group(); indexR: THREE.Mesh; thumbR: THREE.Mesh; warn: THREE.Mesh[] = []; crack = { value: 0 }; pedals: THREE.Mesh[] = [];
  arms: THREE.Mesh[] = []; mfd: { c: HTMLCanvasElement; x: CanvasRenderingContext2D; t: THREE.CanvasTexture }[] = [];
  hudCorners = [V3(-0.1, 0.775, -5.47), V3(0.1, 0.775, -5.47), V3(0.1, 1.01, -5.56), V3(-0.1, 1.01, -5.56)];
  wristR = V3(0.06, -0.012, 0.16); wristL = V3(-0.06, -0.012, 0.16); handR = new THREE.Group(); handL = new THREE.Group();
  tick = 0; s = { p: 0, r: 0, t: 0.8, y: 0, trig: 0 };
  constructor(spec: JetSpec) {
    const g = this.group;
    // woven-cloth / worn-paint micro detail from the shared noise, so nothing reads as flat plastic
    const micro = (m: THREE.MeshStandardMaterial, f: number) => { m.onBeforeCompile = (sh: any) => { sh.uniforms.uNoise = U.uNoise; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp; uniform sampler2D uNoise;').replace('#include <color_fragment>', `#include <color_fragment>\n{ vec2 q = vLp.xz*${f.toFixed(1)} + vLp.y*vec2(${(f * 0.7).toFixed(1)}, ${(f * 0.9).toFixed(1)}); vec4 n = texture2D(uNoise, q), n2 = texture2D(uNoise, q*0.13); diffuseColor.rgb *= 0.55 + 0.55*n.r + 0.35*n2.a; }`); }; m.customProgramCacheKey = () => 'ck' + f; return m; };
    const vcMat = micro(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, envMapIntensity: 1.25 }), 3);
    const st: THREE.BufferGeometry[] = [], lit: THREE.BufferGeometry[] = [];
    st.push(col(tubGeo(spec, -0.5), [0.035, 0.037, 0.04]));
    const rb = rim(spec, -5.5).by;
    // consoles, panel body, glareshield
    for (const sg of [-1, 1]) { st.push(box(0.27, 0.6, 1.45, sg * 0.435, -0.085, -4.85, GREY)); st.push(box(0.05, 0.14, 1.45, sg * 0.545, 0.285, -4.85, GREY)); }
    st.push(box(1.12, 0.74, 0.1, 0, 0.3, -5.5, GREY));
    st.push(box(0.36, 0.5, 0.36, 0, -0.2, -5.34, GREY)); // centre pedestal
    st.push(box(1.16, 0.035, 0.74, 0, 0.7, -5.79, DARK, 0.06));
    st.push(col(new THREE.CylinderGeometry(0.03, 0.03, 1.16, 8).rotateZ(Math.PI / 2).translate(0, 0.688, -5.42), DARK));
    for (const sg of [-1, 1]) st.push(box(0.03, 0.2, 0.74, sg * 0.57, 0.62, -5.79, DARK));
    st.push(box(1.1, 0.04, 0.5, 0, rb + 0.03, -3.6, DARK)); // rear deck
    // HUD projector + frame
    st.push(box(0.2, 0.07, 0.24, 0, 0.745, -5.6, DARK));
    for (const sg of [-1, 1]) { st.push(limb(V3(sg * 0.105, 0.76, -5.465), V3(sg * 0.105, 1.015, -5.563), 0.006, 0.006, DARK, 5)); st.push(limb(V3(sg * 0.105, 0.76, -5.6), V3(sg * 0.105, 0.9, -5.52), 0.005, 0.005, DARK, 5)); }
    // warning lights on the glareshield lip + knobs & switches for relief
    let sd = 3; const R = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
    for (let i = 0; i < 26; i++) { const sg = i % 2 ? 1 : -1, px = sg * (0.34 + R() * 0.2), pz = -5.45 + R() * 1.05; st.push(R() > 0.5 ? col(new THREE.CylinderGeometry(0.011, 0.013, 0.022, 8).translate(px, 0.226, pz), [0.03, 0.03, 0.03]) : box(0.008, 0.028, 0.008, px, 0.23, pz, [0.6, 0.6, 0.58], (R() - 0.5) * 0.9)); }
    for (let i = 0; i < 8; i++) st.push(col(new THREE.CylinderGeometry(0.012, 0.014, 0.02, 8).rotateX(Math.PI / 2).translate(-0.4 + (i % 4) * 0.045 + (i > 3 ? 0.62 : 0), 0.1, -5.44), [0.03, 0.03, 0.03]));
    const PZ = -5.447, btn = (x: number, y: number, w: number, h: number, c: number[] | null) => { st.push(box(w, h, 0.012, x, y, PZ + 0.005, [0.05, 0.052, 0.055])); if (c) lit.push(box(w * 0.62, h * 0.3, 0.002, x, y, PZ + 0.0125, c)); };
    const AMB = [0.9, 0.55, 0.12], GRN = [0.2, 0.95, 0.4], WHT = [0.62, 0.68, 0.62];
    for (const [cx, cy, h] of [[-0.2675, 0.412, 0.132], [0, 0.29, 0.138], [0.2775, 0.412, 0.132]]) for (let i = 0; i < 5; i++) { const o = (i - 2) * h * 0.38, e = h + 0.0125; btn(cx + o, cy + e, 0.024, 0.014, WHT); btn(cx + o, cy - e, 0.024, 0.014, WHT); btn(cx - e, cy + o, 0.014, 0.022, WHT); btn(cx + e, cy + o, 0.014, 0.022, WHT); }
    for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) btn(-0.0845 + i * 0.0338, 0.563 - r * 0.037, 0.026, 0.028, i === 5 ? AMB : GRN);
    for (const sg of [-1, 1]) { // console switchgear around each hand
      for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) { const x = sg * (0.335 + i * 0.054), z = -5.4 + r * 0.05; st.push(box(0.04, 0.02, 0.036, x, 0.224, z, [0.05, 0.052, 0.055])); lit.push(box(0.027, 0.002, 0.012, x, 0.2352, z, (r + i) % 5 === 0 ? AMB : (r * 3 + i) % 4 === 0 ? GRN : WHT)); }
      for (let i = 0; i < 5; i++) { const x = sg * (0.33 + i * 0.045); st.push(col(new THREE.CylinderGeometry(0.0095, 0.012, 0.008, 10).translate(x, 0.221, -4.86), [0.3, 0.3, 0.3]), limb(V3(x, 0.224, -4.86), V3(x, 0.25, -4.86 + (i % 2 ? 0.012 : -0.012)), 0.004, 0.0052, [0.55, 0.55, 0.53], 8)); }
      for (let i = 0; i < 3; i++) { const x = sg * 0.52, z = -5.2 + i * 0.075; st.push(col(new THREE.CylinderGeometry(0.02, 0.024, 0.026, 16).translate(x, 0.23, z), [0.035, 0.035, 0.038])); lit.push(box(0.003, 0.002, 0.018, x, 0.2438, z - 0.008, WHT)); }
    }
    st.push(limb(V3(-0.47, 0.34, PZ), V3(-0.47, 0.3, -5.36), 0.007, 0.007, [0.35, 0.35, 0.35], 8), col(new THREE.TorusGeometry(0.021, 0.009, 8, 18).rotateY(Math.PI / 2).translate(-0.47, 0.292, -5.345), [0.75, 0.73, 0.68])); // gear lever
    st.push(box(0.036, 0.05, 0.02, 0.47, 0.31, PZ + 0.008, [0.55, 0.05, 0.03])); // guarded master arm
    for (let i = 0; i < 3; i++) st.push(box(0.012, 0.05, 0.004, 0.458 + i * 0.012, 0.31, PZ + 0.019, i % 2 ? [0.02, 0.02, 0.02] : [0.7, 0.55, 0.05]));
    lit.push(box(1.0, 0.004, 0.004, 0, 0.672, -5.44, [0.05, 0.22, 0.12])); // panel flood strip under the glareshield
    for (const x of [-0.355, -0.305]) st.push(box(0.012, 0.004, 0.32, x, 0.2505, -5.14, [0.01, 0.01, 0.01])); // throttle slots
    st.push(box(0.13, 0.045, 0.16, 0.3, 0.236, -5.18, GREY), box(0.12, 0.034, 0.36, -0.33, 0.232, -5.14, GREY)); // raised control plinths
    for (const sg of [-1, 1]) { // sidewall structure: ribs, cable looms, map light, placards
      for (let i = 0; i < 7; i++) st.push(box(0.02, 0.2, 0.022, sg * 0.555, 0.34, -5.35 + i * 0.2, [0.05, 0.053, 0.058]));
      for (let i = 0; i < 2; i++) st.push(limb(V3(sg * 0.543, 0.385 + i * 0.022, -5.4), V3(sg * 0.543, 0.37 + i * 0.022, -4.2), 0.007, 0.007, i ? [0.16, 0.13, 0.05] : [0.03, 0.03, 0.03], 6, false));
      for (let i = 0; i < 4; i++) { st.push(box(0.012, 0.055, 0.11, sg * 0.548, 0.315, -5.25 + i * 0.2, [0.03, 0.032, 0.035])); lit.push(box(0.002, 0.006, 0.07, sg * 0.541, 0.328, -5.25 + i * 0.2, WHT), box(0.002, 0.008, 0.014, sg * 0.541, 0.306, -5.28 + i * 0.2, i % 2 ? GRN : AMB)); }
    }
    // pilot: survival vest, buckles, oxygen hose and a helmet visible when looking back
    st.push(box(0.32, 0.34, 0.09, 0, 0.37, -4.76, [0.14, 0.15, 0.085]));
    for (const sg of [-1, 1]) { st.push(box(0.04, 0.28, 0.025, sg * 0.105, 0.43, -4.82, [0.24, 0.23, 0.15]), box(0.055, 0.038, 0.018, sg * 0.105, 0.32, -4.84, [0.48, 0.47, 0.4]), box(0.07, 0.09, 0.025, sg * 0.1, 0.2, -4.82, [0.08, 0.09, 0.05])); }
    st.push(col(new THREE.TorusGeometry(0.13, 0.012, 6, 20, Math.PI * 1.3).rotateZ(0.4).translate(0.02, 0.46, -4.84), [0.03, 0.03, 0.03]));
    st.push(col(new THREE.SphereGeometry(0.145, 18, 12).scale(1, 1.08, 1.03).translate(0, 0.94, -4.34), [0.48, 0.49, 0.45]));
    st.push(col(new THREE.SphereGeometry(0.148, 18, 10, 0, Math.PI * 2, Math.PI * 0.29, Math.PI * 0.34).rotateX(-Math.PI / 2).translate(0, 0.945, -4.355), [0.025, 0.035, 0.045]));
    st.push(box(0.105, 0.085, 0.085, 0, 0.845, -4.46, [0.12, 0.14, 0.13]), col(new THREE.TorusGeometry(0.075, 0.012, 6, 18, Math.PI).rotateZ(Math.PI).translate(0, 0.82, -4.51), [0.04, 0.04, 0.04]));
    st.push(box(0.06, 0.11, 0.025, -0.2, 0.48, -4.72, [0.04, 0.06, 0.04]), box(0.04, 0.07, 0.012, -0.2, 0.48, -4.74, [0.45, 0.32, 0.06]));
    st.push(box(0.13, 0.008, 0.18, 0.2, 0.183, -5.02, [0.58, 0.55, 0.42], 0.27));
    for (let i = 0; i < 5; i++) st.push(box(0.095, 0.002, 0.004, 0.2, 0.207 + i * 0.009, -5.07 + i * 0.021, [0.12, 0.16, 0.18], 0.27));
    // seat (sides + headrest) and ejection handle
    st.push(box(0.5, 1.2, 0.1, 0, 0.3, -4.36, [0.05, 0.05, 0.055]), box(0.3, 0.28, 0.12, 0, 1.0, -4.42, [0.07, 0.07, 0.07]), box(0.48, 0.08, 0.46, 0, -0.14, -4.62, [0.1, 0.11, 0.08]));
    st.push(col(new THREE.TorusGeometry(0.045, 0.011, 6, 14).rotateX(Math.PI / 2 - 0.5).translate(0, -0.06, -4.86), [0.75, 0.6, 0.05]));
    // pilot body: torso, harness, legs, boots
    st.push(limb(V3(0, 0.12, -4.6), V3(0, 0.56, -4.6), 0.17, 0.19, SUIT, 10));
    st.push(box(0.36, 0.1, 0.2, 0, 0.62, -4.6, SUIT));
    for (const sg of [-1, 1]) {
      st.push(limb(V3(sg * 0.1, 0.3, -4.72), V3(sg * 0.14, 0.66, -4.66), 0.022, 0.022, [0.2, 0.19, 0.13], 5, false));
      st.push(limb(V3(sg * 0.11, -0.02, -4.62), V3(sg * 0.2, 0.1, -5.06), 0.095, 0.075, GSUIT, 10));
      st.push(limb(V3(sg * 0.2, 0.1, -5.06), V3(sg * 0.2, -0.33, -5.36), 0.07, 0.055, GSUIT, 10));
      st.push(box(0.1, 0.085, 0.24, sg * 0.2, -0.39, -5.43, [0.04, 0.04, 0.04], -0.35));
      if (sg > 0) st.push(box(0.12, 0.012, 0.1, sg * 0.2, 0.172, -5.0, [0.24, 0.235, 0.21], 0.27)); // kneeboard
    }
    st.push(col(new THREE.TorusGeometry(0.2, 0.012, 5, 16, Math.PI).translate(0, 0.42, -4.74).rotateX(0), [0.2, 0.19, 0.13]));
    // mirrors on the canopy bow
    const mirG: THREE.BufferGeometry[] = [];
    for (const a of [-0.55, 0, 0.55]) { const r2 = rim(spec, -5.78); mirG.push(new THREE.BoxGeometry(0.11, 0.045, 0.012).rotateZ(-a * 1.1).translate(Math.sin(a) * r2.bx * 0.86, r2.by + 0.575 * Math.cos(a) - 0.03, -5.74)); }
    const mir = new THREE.Mesh(mergeGeometries(mirG)!, new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.03 }));
    g.add(mir);
    const body = new THREE.Mesh(mergeGeometries(st)!, vcMat); g.add(body); g.add(new THREE.Mesh(mergeGeometries(lit)!, new THREE.MeshBasicMaterial({ vertexColors: true })));
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.024, 0.008).translate([-0.2, -0.14, 0.14, 0.2][i], 0.679, -5.405), new THREE.MeshBasicMaterial({ color: 0x120606 })); this.warn.push(m); g.add(m); }
    // textured panel + console tops
    const atlas = drawPanelAtlas();
    const pm = new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.7, envMapIntensity: 1.2, metalness: 0.1 });
    const plane = (w: number, h: number, u0: number, v0: number, u1: number, v1: number) => { const p = new THREE.PlaneGeometry(w, h); const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i)); return p; };
    const pg = [plane(1.08, 0.54, 0, 0.5, 1, 1).translate(0, 0.385, -5.448)];
    pg.push(plane(0.26, 1.2, 0, 0, 0.5, 0.5).rotateX(-Math.PI / 2).translate(-0.435, 0.2165, -4.86), plane(0.26, 1.2, 0.5, 0, 1, 0.5).rotateX(-Math.PI / 2).translate(0.435, 0.2165, -4.86));
    g.add(new THREE.Mesh(mergeGeometries(pg)!, pm));
    // MFD screens (live)
    const scr = [[-0.2675, 0.412, 0.132], [0, 0.29, 0.138], [0.2775, 0.412, 0.132]];
    for (let i = 0; i < 3; i++) {
      const c = document.createElement('canvas'); c.width = c.height = 256; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.mfd.push({ c, x: c.getContext('2d')!, t });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(scr[i][2] * 2, scr[i][2] * 2).translate(scr[i][0], scr[i][1], -5.446), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.5, 1.5, 1.5) }));
      g.add(m);
    }
    // stick
    const BLK = [0.032, 0.032, 0.035];
    const sgm: THREE.BufferGeometry[] = [limb(V3(0, 0, 0), V3(0, 0.12, 0), 0.015, 0.014, [0.09, 0.09, 0.095], 10), col(new THREE.CylinderGeometry(0.03, 0.052, 0.05, 16, 3).translate(0, 0.02, 0), [0.02, 0.02, 0.02]), col(new THREE.TorusGeometry(0.043, 0.006, 6, 18).rotateX(Math.PI / 2).translate(0, 0.012, 0), [0.03, 0.03, 0.03])];
    const gripTop = [limb(V3(0, -0.07, 0), V3(0, 0.06, -0.002), 0.024, 0.022, BLK, 14), blobG(-0.002, 0.082, -0.004, 0.029, 0.026, 0.032, BLK), col(new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 12).translate(-0.013, 0.108, -0.012), [0.75, 0.04, 0.03]), col(new THREE.CylinderGeometry(0.006, 0.0085, 0.016, 8).translate(0.012, 0.106, 0.004), [0.42, 0.42, 0.42]), col(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 8).translate(-0.004, 0.106, 0.016), [0.75, 0.6, 0.08]), box(0.012, 0.034, 0.012, 0, 0.034, -0.028, [0.65, 0.05, 0.03]), col(new THREE.TorusGeometry(0.028, 0.004, 5, 14).rotateX(Math.PI / 2).translate(0, -0.066, 0), [0.1, 0.1, 0.1])];
    const gripM = new THREE.Matrix4().makeTranslation(0, 0.185, 0).multiply(new THREE.Matrix4().makeRotationX(-0.2));
    for (const p of gripTop) sgm.push(p.applyMatrix4(gripM));
    this.stick.add(new THREE.Mesh(mergeGeometries(sgm)!, vcMat));
    this.stick.position.set(0.3, 0.255, -5.18);
    const hg = handGeos();
    const hm = micro(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 1.5 }), 9);
    this.handR.applyMatrix4(gripM); this.handR.add(new THREE.Mesh(hg.main, hm));
    this.indexR = new THREE.Mesh(hg.index, hm); this.thumbR = new THREE.Mesh(hg.thumb, hm); this.handR.add(this.indexR, this.thumbR);
    this.stick.add(this.handR); g.add(this.stick);
    // throttle (left console)
    const tg: THREE.BufferGeometry[] = [box(0.022, 0.13, 0.03, -0.02, 0.06, 0, [0.1, 0.1, 0.105]), box(0.022, 0.13, 0.03, 0.03, 0.06, 0, [0.1, 0.1, 0.105]), limb(V3(-0.055, 0.135, 0), V3(0.075, 0.135, 0), 0.024, 0.024, BLK, 14), box(0.012, 0.012, 0.02, 0.088, 0.142, -0.012, [0.75, 0.6, 0.08]), col(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 10).rotateZ(Math.PI / 2).translate(0.096, 0.13, 0.006), [0.6, 0.05, 0.03])];
    this.throttle.add(new THREE.Mesh(mergeGeometries(tg)!, vcMat));
    const flip = (geo: THREE.BufferGeometry) => { const m = geo.clone().applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); const p = m.attributes; for (const k in p) { const at = p[k], n = at.itemSize, a = at.array as any; for (let i = 0; i < at.count; i += 3) for (let j = 0; j < n; j++) { const t = a[(i + 1) * n + j]; a[(i + 1) * n + j] = a[(i + 2) * n + j]; a[(i + 2) * n + j] = t; } } return m; };
    this.handL.add(new THREE.Mesh(mergeGeometries([flip(hg.main), flip(hg.index), flip(hg.thumb)])!, hm));
    this.handL.position.set(0.008, 0.137, 0); this.handL.rotation.order = 'ZXY'; this.handL.rotation.set(0.12, 0, -Math.PI / 2 - 0.12);
    this.throttle.add(this.handL); this.throttle.position.set(-0.33, 0.25, -5.0); g.add(this.throttle);
    // arms (IK driven)
    for (let i = 0; i < 4; i++) { const r0 = i % 2 ? 0.047 : 0.058, r1 = i % 2 ? 0.04 : 0.047; const ag = limb(V3(0, -0.5, 0), V3(0, 0.5, 0), r0, r1, SUIT, 10); const m = new THREE.Mesh(ag, vcMat); this.arms.push(m); g.add(m); }
    // HUD combiner glass + canopy interior glass (separate transparent pass)
    const hc = this.hudCorners;
    const hgeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([...hc[0].toArray(), ...hc[1].toArray(), ...hc[2].toArray(), ...hc[0].toArray(), ...hc[2].toArray(), ...hc[3].toArray()], 3));
    hgeo.computeVertexNormals();
    this.glassGroup.add(new THREE.Mesh(hgeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.5, 0.35), transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide })));
    const cg = new THREE.Mesh(canopyGeo(spec, 18, 22, 0.012), new THREE.ShaderMaterial({
      uniforms: { uSunDir: U.uSunDir, uSunColor: U.uSunColor, uCrack: this.crack },
      vertexShader: `varying vec3 vW; varying vec3 vN; varying vec3 vP; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz - cameraPosition; vN = normalize(mat3(modelMatrix)*normal); vP = position; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform float uCrack; uniform vec3 uSunDir; uniform vec3 uSunColor; varying vec3 vW;
        float crackAt(vec3 v, vec3 c, float R, float s){ vec3 t = normalize(cross(c, vec3(0.0, 1.0, 0.0))), b = cross(t, c); vec2 p = vec2(dot(v, t), dot(v, b))/max(dot(v, c), 0.1); float r = length(p); if (r > R) return 0.0; float a = atan(p.y, p.x)*1.75 + s + 0.16*sin(r*46.0 + s*3.0) + 0.07*sin(r*120.0); float sp = 1.0 - smoothstep(0.0, 0.0035/max(r, 0.012) + 0.008, abs(fract(a) - 0.5)); float rg = 1.0 - smoothstep(0.0, 0.0022, abs(r - 0.05 - 0.012*sin(floor(a)*7.0 + s)) - 0.0004); rg += 1.0 - smoothstep(0.0, 0.002, abs(r - 0.12 - 0.03*sin(floor(a)*5.0 + s))); return (sp*smoothstep(R, R*0.4, r) + rg*0.6*step(r, R*0.7) + smoothstep(0.02, 0.006, r)*1.4); } varying vec3 vN; varying vec3 vP;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
        void main(){ vec3 v = normalize(vW); float nv = abs(dot(v, vN));
          float fres = pow(1.0 - nv, 3.0);
          float sun = max(dot(v, uSunDir), 0.0);
          vec2 q = vP.xz*vec2(1400.0, 60.0) + vP.y*vec2(300.0, 900.0); float scr = pow(h(floor(q)), 40.0)*0.6 + pow(h(floor(q.yx*1.3 + 3.0)), 40.0)*0.6;
          vec3 c = vec3(0.5, 0.6, 0.7)*fres*0.09 + uSunColor*(pow(sun, 24.0)*0.03 + pow(sun, 10.0)*scr*0.25 + pow(sun, 400.0)*0.3);
          if (uCrack > 0.01) { vec3 e = normalize(vP - vec3(0.0, 0.93, -4.59)); float k = crackAt(e, normalize(vec3(-0.42, 0.12, -0.9)), 0.42*min(uCrack*2.0, 1.0), 0.3); if (uCrack > 0.4) k += crackAt(e, normalize(vec3(0.36, 0.3, -0.88)), 0.5*(uCrack - 0.2), 1.9); if (uCrack > 0.7) k += crackAt(e, normalize(vec3(0.1, 0.42, -0.9)), 0.36, 4.1); c += (vec3(0.5) + uSunColor*0.12)*min(k, 1.0)*0.75; }
          gl_FragColor = vec4(c, 1.0); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.BackSide,
    }));
    this.glassGroup.add(cg);
    this.update(0.016, 0, 0, 0, 0.8, false);
  }
  setLayers(shadows: boolean) {
    this.group.traverse((o: any) => { o.layers.set(1); if (o.isMesh) { o.castShadow = shadows; o.receiveShadow = shadows; if (shadows) o.layers.enable(3); } });
    this.glassGroup.traverse(o => o.layers.set(2));
  }
  update(dt: number, pitch: number, roll: number, yaw: number, thr: number, trig: boolean, launch = false, pl?: Jet, time = 0) {
    const s = this.s, k = Math.min(1, dt * 12);
    s.p += (pitch - s.p) * k; s.r += (roll - s.r) * k; s.y += (yaw - s.y) * k; s.t += (thr - s.t) * Math.min(1, dt * 6); s.trig += ((trig ? 1 : 0) - s.trig) * Math.min(1, dt * 25);
    this.stick.rotation.set(s.p * 0.27, 0, -s.r * 0.3); this.stick.position.x = 0.3 + (trig ? Math.sin(time * 190) * 0.0012 : 0);
    this.thumbR.rotation.x += ((launch ? -0.34 : 0) - this.thumbR.rotation.x) * Math.min(1, dt * 30);
    if (pl) { const bl = (time * 5) % 1 < 0.55, on = [pl.mslWarn > 0 && bl, pl.hp < 45 && bl, pl.engFire > 0 && bl, pl.lock >= 1], c = [[7, 0.5, 0.2], [6, 3, 0.3], [7, 0.4, 0.1], [0.5, 5, 1]]; this.warn.forEach((m, i) => { const q = on[i] ? c[i] : [0.05, 0.02, 0.018]; (m.material as THREE.MeshBasicMaterial).color.setRGB(q[0], q[1], q[2]); }); this.crack.value = pl.hp < 65 ? (65 - pl.hp) / 60 : 0; }
    this.throttle.position.z = -5.03 - s.t * 0.22;
    this.indexR.rotation.y = s.trig * 0.2;
    this.group.updateMatrixWorld(true);
    // two-bone IK for both arms, in cockpit-local space
    const inv = _m.copy(this.group.matrixWorld).invert();
    const solve = (sh: THREE.Vector3, hand: THREE.Group, wl: THREE.Vector3, pole: THREE.Vector3, up: THREE.Mesh, fore: THREE.Mesh) => {
      const w = _w.copy(wl).applyMatrix4(hand.matrixWorld).applyMatrix4(inv);
      const L1 = 0.33, L2 = 0.3;
      const d = _d.copy(w).sub(sh); const dl = Math.min(d.length(), L1 + L2 - 0.005); d.normalize();
      const a = (L1 * L1 - L2 * L2 + dl * dl) / (2 * dl), hh = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      const perp = _p.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
      const e = _e.copy(sh).addScaledVector(d, a).addScaledVector(perp, hh);
      place(up, sh, e); place(fore, e, w);
    };
    solve(_sR, this.handR, this.wristR, _poleR, this.arms[0], this.arms[1]);
    solve(_sL, this.handL, this.wristL, _poleL, this.arms[2], this.arms[3]);
  }
  drawMFD(player: Jet, jets: Jet[], time: number) {
    const i = this.tick++ % 3, m = this.mfd[i], x = m.x, S = 256;
    x.fillStyle = '#020a05'; x.fillRect(0, 0, S, S); x.strokeStyle = '#35e06a'; x.fillStyle = '#35e06a'; x.lineWidth = 1.5; x.font = 'bold 13px monospace'; x.textAlign = 'left';
    const fwd = player.forward(_w); const hdg = Math.atan2(fwd.x, -fwd.z);
    if (i === 0) { // tactical situation
      x.fillText('TSD  20NM', 8, 16);
      for (const r of [50, 100]) { x.beginPath(); x.arc(128, 200, r, Math.PI, 2 * Math.PI); x.globalAlpha = 0.4; x.stroke(); x.globalAlpha = 1; }
      x.beginPath(); x.moveTo(128, 192); x.lineTo(122, 208); x.lineTo(134, 208); x.closePath(); x.fill();
      const c = Math.cos(hdg), sn = Math.sin(hdg);
      for (const j of jets) {
        if (j === player || !j.alive) continue;
        const dx = j.pos.x - player.pos.x, dz = j.pos.z - player.pos.z;
        const rx = dx * c + dz * sn, ry = -dx * sn + dz * c;
        const px = 128 + rx / 120, py = 200 + ry / 120;
        if (px < 4 || px > 252 || py < 22 || py > 250) continue;
        x.fillStyle = j.team === player.team ? '#39c8ff' : '#ff4a3a';
        if (j.team === player.team) { x.beginPath(); x.arc(px, py, 4, 0, 7); x.fill(); } else { x.beginPath(); x.moveTo(px, py - 6); x.lineTo(px + 5, py + 4); x.lineTo(px - 5, py + 4); x.closePath(); x.fill(); }
        if (j === player.target) { x.strokeStyle = '#ffe24a'; x.strokeRect(px - 9, py - 9, 18, 18); x.strokeStyle = '#35e06a'; }
      }
    } else if (i === 1) { // attitude
      const up = _d.set(0, 1, 0).applyQuaternion(player.quat), rt = _p.set(1, 0, 0).applyQuaternion(player.quat);
      const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y))), rollA = Math.atan2(rt.y, up.y);
      x.save(); x.translate(128, 128); x.rotate(-rollA); x.translate(0, pitch * 160);
      x.fillStyle = '#12508c'; x.fillRect(-300, -600, 600, 600); x.fillStyle = '#5a3a1a'; x.fillRect(-300, 0, 600, 600);
      x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.beginPath(); x.moveTo(-300, 0); x.lineTo(300, 0); x.stroke();
      for (let p = -80; p <= 80; p += 10) { if (!p) continue; const yy = -p * Math.PI / 180 * 160; x.beginPath(); x.moveTo(-28, yy); x.lineTo(28, yy); x.stroke(); x.fillText('' + Math.abs(p), 32, yy + 4); }
      x.restore();
      x.strokeStyle = '#ffe24a'; x.lineWidth = 3; x.beginPath(); x.moveTo(88, 128); x.lineTo(112, 128); x.lineTo(128, 140); x.lineTo(144, 128); x.lineTo(168, 128); x.stroke();
      x.fillStyle = '#000'; x.fillRect(0, 0, 256, 24); x.fillStyle = '#35e06a'; x.fillText('HDG ' + (((hdg * 180 / Math.PI) + 360) % 360).toFixed(0).padStart(3, '0') + '   ' + (player.speed * 1.944).toFixed(0) + ' KT', 8, 16);
    } else { // engine / stores
      x.fillText('ENG / STORES', 8, 16);
      for (let e = 0; e < 2; e++) { const v = player.thr * 0.85 + player.ab * 0.15; x.strokeRect(30 + e * 60, 40, 30, 110); x.fillStyle = player.ab > 0.3 ? '#ffb13a' : '#35e06a'; x.fillRect(30 + e * 60, 150 - 110 * v, 30, 110 * v); x.fillStyle = '#35e06a'; x.fillText((v * 100 + Math.sin(time * 3 + e) * 0.6).toFixed(0) + '%', 28 + e * 60, 168); }
      x.fillText('GUN ' + player.ammo, 150, 60); x.fillText('AAM ' + player.missiles, 150, 84); x.fillText('FLR ' + player.flares, 150, 108);
      x.fillText('G ' + player.g.toFixed(1), 150, 132); x.fillText('AOA ' + (player.alpha * 57.3).toFixed(0), 150, 156);
      x.fillStyle = player.hp > 50 ? '#35e06a' : '#ff4a3a'; x.fillText('AIRFRAME ' + Math.max(0, player.hp).toFixed(0) + '%', 30, 210); x.strokeStyle = x.fillStyle; x.strokeRect(30, 220, 196, 14); x.fillRect(30, 220, 196 * Math.max(0, player.hp) / 100, 14);
    }
    m.t.needsUpdate = true;
  }
}
const _m = new THREE.Matrix4(), _w = V3(0, 0, 0), _d = V3(0, 0, 0), _p = V3(0, 0, 0), _e = V3(0, 0, 0), _q = new THREE.Quaternion();
const _sR = V3(0.215, 0.63, -4.6), _sL = V3(-0.215, 0.63, -4.6), _poleR = V3(0.75, -0.8, 0.5), _poleL = V3(-0.75, -0.8, 0.5);
function place(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  _d.copy(b).sub(a); const l = _d.length();
  m.position.copy(a).add(b).multiplyScalar(0.5); m.scale.set(1, l, 1);
  m.quaternion.copy(_q.setFromUnitVectors(Y, _d.multiplyScalar(1 / l)));
}
