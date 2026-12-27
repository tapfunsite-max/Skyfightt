import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchFog } from './atmosphere';
import type { UnitKind } from './ops';

const geoBox = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r: number, h: number, x = 0, y = 0, z = 0, n = 10) => new THREE.CylinderGeometry(r, r, h, n).translate(x, y, z);
const V = new THREE.Vector3();
export interface UnitMats { hull: THREE.Material; deck: THREE.Material; dark: THREE.Material; glass: THREE.Material; sand: THREE.Material; light: THREE.Material; }
export function unitMaterials(): UnitMats {
  return {
    hull: patchFog(new THREE.MeshStandardMaterial({ color: 0x68716f, roughness: 0.62, metalness: 0.45 })),
    deck: patchFog(new THREE.MeshStandardMaterial({ color: 0x252b2c, roughness: 0.92, metalness: 0.05 })),
    dark: patchFog(new THREE.MeshStandardMaterial({ color: 0x242927, roughness: 0.66, metalness: 0.55 })),
    glass: patchFog(new THREE.MeshStandardMaterial({ color: 0x142c3a, roughness: 0.12, metalness: 0.85 })),
    sand: patchFog(new THREE.MeshStandardMaterial({ color: 0x655d46, roughness: 0.95 })),
    light: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.08) }),
  };
}
function mesh(parts: THREE.BufferGeometry[], mat: THREE.Material, parent: THREE.Object3D, name = '') {
  if (!parts.length) return null;
  const norm = parts.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); if (!q.attributes.normal) q.computeVertexNormals(); return q; });
  const m = new THREE.Mesh(mergeGeometries(norm)!, mat); m.name = name; parent.add(m); return m;
}

export class MissionUnit {
  isUnit = true; isPlayer = false; drone = true; alive = true; hp: number; maxHp: number; radius: number; speed = 0; aimY = 0;
  pos = new THREE.Vector3(); vel = new THREE.Vector3(); quat = new THREE.Quaternion(); mesh = new THREE.Group(); rotors: THREE.Object3D[] = [];
  fireCd = Math.random() * 2; samCd = 4 + Math.random() * 7; mslWarn = 0; lockedBy = 0; sink = 0; wake = 0; deadT = 0; target: any = null;
  constructor(public id: number, public kind: UnitKind | 'carrier', public team: number, public name: string, mats: UnitMats) {
    this.hp = this.maxHp = kind === 'ship' ? 520 : kind === 'mother' ? 800 : kind === 'tower' ? 190 : kind === 'sam' ? 130 : kind === 'carrier' ? 4000 : 80;
    this.aimY = kind === 'tower' ? 28 : kind === 'ship' ? 12 : kind === 'sam' ? 5 : kind === 'aa' ? 3 : 0;
    this.radius = kind === 'ship' ? 52 : kind === 'mother' ? 28 : kind === 'carrier' ? 110 : kind === 'tower' ? 18 : 9;
    buildModel(this, mats);
  }
  get center() { return this.pos; }
}

function buildModel(u: MissionUnit, m: UnitMats) {
  const g = u.mesh, hull: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], deck: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], sand: THREE.BufferGeometry[] = [];
  if (u.kind === 'tower') {
    sand.push(geoBox(18, 2, 18, 0, 1, 0), geoBox(7, 5, 8, 7, 2.5, 4));
    for (const x of [-4, 4]) for (const z of [-4, 4]) { dark.push(geoBox(0.6, 30, 0.6, x, 16, z)); for (let y = 4; y < 28; y += 6) dark.push(geoBox(0.3, 8.5, 0.3, x * 0.5, y, z).rotateZ(x > 0 ? 0.75 : -0.75)); }
    hull.push(geoBox(12, 1, 12, 0, 31, 0), geoBox(5, 3, 5, 0, 32.5, 0));
    const r = new THREE.Group(); r.position.y = 35; r.name = 'radar'; g.add(r); mesh([geoBox(15, 7, 0.6, 0, 2, 0), geoBox(0.7, 5, 0.7, 0, 0, 0)], m.hull, r);
    for (let i = -3; i <= 3; i++) mesh([geoBox(0.18, 6.4, 1.2, i * 2, 2, 0)], m.dark, r); u.rotors.push(r);
    mesh([new THREE.SphereGeometry(0.35, 8, 6).translate(0, 42, 0)], m.light, g);
  } else if (u.kind === 'sam') {
    hull.push(geoBox(3.4, 2.4, 10, 0, 2.2, 0), geoBox(3.3, 2.5, 3.4, 0, 3, -3.8));
    glass.push(geoBox(2.8, 0.9, 0.1, 0, 3.45, -5.52));
    for (const x of [-1.9, 1.9]) for (const z of [-3.5, 0, 3.4]) dark.push(new THREE.CylinderGeometry(0.8, 0.8, 0.55, 12).rotateZ(Math.PI / 2).translate(x, 1, z));
    const r = new THREE.Group(); r.position.set(0, 4, 2); r.rotation.x = -0.75; g.add(r); u.rotors.push(r);
    for (const x of [-1.15, -0.38, 0.38, 1.15]) mesh([new THREE.CylinderGeometry(0.32, 0.32, 7.5, 10).rotateX(Math.PI / 2).translate(x, 0, 0)], m.hull, r);
    dark.push(geoBox(0.4, 3, 0.4, 0, 4, -0.5)); const d = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1), m.hull); d.position.set(0, 5.5, -0.5); d.rotation.x = 0.4; g.add(d); u.rotors.push(d);
  } else if (u.kind === 'aa') {
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; sand.push(geoBox(2.4, 1.2, 1.2, Math.sin(a) * 5, 0.6, Math.cos(a) * 5).rotateY(a)); }
    hull.push(cyl(2, 1.2, 0, 1.2), geoBox(3.2, 1.4, 3, 0, 2.3, 0));
    const r = new THREE.Group(); r.position.y = 3; g.add(r); u.rotors.push(r);
    for (const x of [-0.45, 0.45]) mesh([new THREE.CylinderGeometry(0.13, 0.18, 6, 8).rotateX(Math.PI / 2).translate(x, 0.6, -2.7)], m.dark, r);
  } else if (u.kind === 'ship' || u.kind === 'carrier') {
    const C = u.kind === 'carrier', L = C ? 330 : 145, W = C ? 72 : 18, D = C ? 19 : 9;
    // faceted hull with a raked bow and narrowed stern
    const z0 = -L / 2, z1 = L / 2, ring = [[-W * 0.5, z1 * 0.82], [-W * 0.46, z0 * 0.45], [-W * 0.18, z0 * 0.88], [0, z0], [W * 0.18, z0 * 0.88], [W * 0.46, z0 * 0.45], [W * 0.5, z1 * 0.82], [W * 0.42, z1]];
    const p: number[] = [], idx: number[] = [];
    for (const y of [1, D]) for (const [x, z] of ring) p.push(x, y, z);
    for (let i = 0; i < 8; i++) { const a = i, b = (i + 1) % 8; idx.push(a, b, a + 8, b, b + 8, a + 8); }
    idx.push(8, 9, 10, 8, 10, 11, 8, 11, 12, 8, 12, 13, 8, 13, 14, 8, 14, 15);
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); hg.setIndex(idx); hg.computeVertexNormals(); hull.push(hg);
    deck.push(geoBox(W * 0.9, 0.5, L * 0.86, 0, D + 0.1, L * 0.03));
    if (C) {
      deck.push(geoBox(28, 0.12, L * 0.91, -10, D + 0.45, 0));
      for (let z = -140; z < 140; z += 18) hull.push(geoBox(0.7, 0.08, 9, -10, D + 0.53, z));
      for (const x of [-25, 5]) hull.push(geoBox(0.6, 0.08, 275, x, D + 0.53, 0));
      for (let i = 0; i < 3; i++) dark.push(geoBox(0.3, 0.25, 38, -21 + i * 10, D + 0.6, 60));
      hull.push(geoBox(13, 12, 34, 24, D + 6, 22), geoBox(11, 4, 18, 24, D + 14, 20));
      glass.push(geoBox(11.2, 1.2, 15, 24, D + 15, 17)); dark.push(cyl(0.4, 18, 24, D + 24, 25), geoBox(9, 0.6, 1, 24, D + 30, 25));
      for (let i = 0; i < 4; i++) hull.push(geoBox(6, 1, 10, -25 + i * 11, D + 0.8, 80 + i * 15));
    } else {
      hull.push(geoBox(13, 8, 34, 0, D + 4, 14), geoBox(10, 7, 18, 0, D + 10, 8), geoBox(7, 3, 9, 0, D + 14, 2));
      glass.push(geoBox(10.3, 1.2, 12, 0, D + 12, 4)); dark.push(cyl(0.45, 22, 0, D + 24, 15), geoBox(12, 0.5, 1.2, 0, D + 31, 15));
      for (const z of [-45, 48]) { hull.push(cyl(3, 2, 0, D + 1.4, z)); dark.push(new THREE.CylinderGeometry(0.3, 0.4, 11, 8).rotateX(Math.PI / 2).translate(0, D + 2.2, z - 5)); }
      for (let x = -4; x <= 4; x += 2) for (let z = -25; z < -6; z += 4) dark.push(geoBox(1.4, 0.5, 3, x, D + 0.8, z));
      const r = new THREE.Group(); r.position.set(0, D + 28, 15); g.add(r); mesh([geoBox(8, 4, 0.4)], m.hull, r); u.rotors.push(r);
    }
  } else if (u.kind === 'mother') {
    // four-engine command aircraft, 70 m span
    hull.push(new THREE.CylinderGeometry(3.1, 2.3, 54, 16).rotateX(Math.PI / 2).translate(0, 0, 2), new THREE.SphereGeometry(3.1, 16, 10).scale(1, 0.85, 1.8).translate(0, 0, -25));
    glass.push(new THREE.SphereGeometry(2.75, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1).rotateX(-Math.PI / 2).translate(0, 1.1, -26));
    for (const sg of [-1, 1]) {
      const wing = geoBox(31, 0.65, 8, sg * 17, 0, 0); const a = wing.attributes.position; for (let i = 0; i < a.count; i++) if (Math.abs(a.getX(i)) > 25) a.setZ(i, a.getZ(i) * 0.5 + 4); hull.push(wing);
      hull.push(geoBox(11, 0.5, 4, sg * 7, 1, 26));
      for (const x of [10, 20]) { dark.push(new THREE.CylinderGeometry(1.5, 1.7, 7, 12).rotateX(Math.PI / 2).translate(sg * x, -2, 1), cyl(1.2, 0.5, sg * x, -2, -2.8)); }
    }
    hull.push(geoBox(0.7, 13, 9, 0, 6, 25), new THREE.SphereGeometry(8, 16, 8).scale(1, 0.35, 1).translate(0, 4, 4));
    u.speed = 155;
  }
  mesh(hull, m.hull, g); mesh(dark, m.dark, g); mesh(deck, m.deck, g); mesh(glass, m.glass, g); mesh(sand, m.sand, g);
  g.traverse((o: any) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
}

export function orientUnit(u: MissionUnit) { u.mesh.position.copy(u.pos); u.mesh.quaternion.copy(u.quat); }
export function shipWake(u: MissionUnit, fx: { emit: Function }) {
  const back = V.set(0, 0, 1).applyQuaternion(u.quat); const p = u.pos.clone().addScaledVector(back, 65); p.y = 0.4;
  for (const sg of [-1, 1]) fx.emit(p, back.x * 4 + sg * 2, 1.5, back.z * 4, 3.5, 5, 20, 0.72, 0.8, 0.84, 1, 0.7, -0.4);
}
