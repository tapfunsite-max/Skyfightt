// Pure procedural generation (no three.js) – shared by main thread and worker.
/* eslint-disable */
const TAB = new Float32Array(256);
const P = new Uint8Array(512);
(function seed() {
  let s = 90210;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const p: number[] = [];
  for (let i = 0; i < 256; i++) { TAB[i] = rnd(); p.push(i); }
  for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
})();

const _n = [0, 0, 0];
function noised(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const dux = 30 * fx * fx * (fx * (fx - 2) + 1), duz = 30 * fz * fz * (fz * (fz - 2) + 1);
  const X = ix & 255, Z = iz & 255;
  const a = TAB[P[X + P[Z]]], b = TAB[P[X + 1 + P[Z]]], c = TAB[P[X + P[Z + 1]]], d = TAB[P[X + 1 + P[Z + 1]]];
  const k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  _n[0] = a + k1 * ux + k2 * uz + k4 * ux * uz;
  _n[1] = dux * (k1 + k4 * uz);
  _n[2] = duz * (k2 + k4 * ux);
}
function vnoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const X = ix & 255, Z = iz & 255;
  const a = TAB[P[X + P[Z]]], b = TAB[P[X + 1 + P[Z]]], c = TAB[P[X + P[Z + 1]]], d = TAB[P[X + 1 + P[Z + 1]]];
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x: number, z: number, oct: number) {
  let a = 0, b = 0.5, t = 0;
  for (let i = 0; i < oct; i++) {
    a += b * vnoise(x, z); t += b; b *= 0.5;
    const nx = 1.6 * x - 1.2 * z + 17.3, nz = 1.2 * x + 1.6 * z - 9.1; x = nx; z = nz;
  }
  return a / t;
}
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function heightAt(x: number, z: number, oct = 9): number {
  const cont = fbm(x / 30000 + 3.3, z / 30000 + 1.7, 3);
  const mt = fbm(x / 11000 + 7.3, z / 11000 - 3.1, 3);
  const land = sstep(0.4, 0.58, cont);
  const mount = sstep(0.43, 0.68, mt) * land;
  let px = x / 4200, pz = z / 4200, a = 0, b = 1, dx = 0, dz = 0;
  for (let i = 0; i < oct; i++) {
    noised(px, pz);
    dx += _n[1]; dz += _n[2];
    a += b * _n[0] / (1 + dx * dx + dz * dz);
    b *= 0.5;
    const nx = 1.6 * px - 1.2 * pz, nz = 1.2 * px + 1.6 * pz; px = nx; pz = nz;
  }
  let h = (cont - 0.47) * 1500 + a * (170 + 2700 * mount) - 125;
  // lakes carved into the plains
  const lk = fbm(x / 5200 - 11.0, z / 5200 + 4.0, 2);
  h -= sstep(0.66, 0.8, lk) * 160 * (1 - mount);
  const ah = Math.abs(h);
  return h * ah / (ah + 10);
}

/** 0..1 farmland, and 0..1 town core */
export function farmAt(x: number, z: number, h: number, ny: number): number {
  if (h < 5 || h > 520 || ny < 0.95) return 0;
  const v = fbm(x / 3400 - 70.2, z / 3400 + 31.7, 2);
  return sstep(0.5, 0.6, v) * sstep(5, 12, h) * (1 - sstep(380, 520, h)) * sstep(0.95, 0.985, ny);
}
function townAt(x: number, z: number) { return sstep(0.66, 0.72, fbm(x / 3400 - 70.2, z / 3400 + 31.7, 2)); }

export function forestAt(x: number, z: number, h: number, ny: number): number {
  if (h < 2.5 || h > 2000 || ny < 0.78) return 0;
  const f = fbm(x / 1700 + 40.5, z / 1700 - 20.25, 3);
  let d = sstep(0.4, 0.56, f);
  d *= 1 - 0.92 * farmAt(x, z, h, ny);
  d *= sstep(2.5, 14, h) * (1 - sstep(1500, 2000, h)) * sstep(0.78, 0.9, ny);
  return d;
}

function ihash(x: number, y: number, s: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function sunShadow(x: number, h: number, z: number, sun: number[]) {
  let s = 1;
  let t = 50;
  for (let i = 0; i < 6; i++) {
    const hs = heightAt(x + sun[0] * t, z + sun[2] * t, 5);
    const v = (h + 4 + sun[1] * t - hs) / (t * 0.1);
    if (v < s) s = v;
    if (s <= 0) return 0;
    t *= 2.2;
  }
  return s;
}

export interface ChunkReq { id: number; cx: number; cz: number; size: number; N: number; trees: number; spacing: number; }

export function buildChunk(r: ChunkReq, sun: number[]) {
  const { cx, cz, size, N } = r;
  const M = N + 3, step = size / N, x0 = cx - size / 2, z0 = cz - size / 2;
  const hs = new Float32Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) hs[j * M + i] = heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);
  // N = shading-data resolution (texture), G = mesh resolution (half)
  const V = N + 1, G = N >> 1, VG = G + 1, vc = VG * VG + 4 * VG;
  const pos = new Float32Array(vc * 3), loc = new Int16Array(vc * 2), col = new Uint8Array(vc * 2), tex = new Uint8Array(V * V * 4);
  const shGrid = new Float32Array(V * V);
  let minY = 1e9, maxY = -1e9;
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const k = j * V + i, c = (j + 1) * M + i + 1, h = hs[c];
    let nx = hs[c - 1] - hs[c + 1], ny = 2 * step, nz = hs[c - M] - hs[c + M];
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= l; ny *= l; nz *= l;
    const wx = x0 + i * step, wz = z0 + j * step;
    let sh = shGrid[k] = (i | j) & 1 ? -1 : sunShadow(wx, Math.max(h, 0), wz, sun); // half-rate shadows, filled in below
    if (sh < 0) sh = 0;
    tex[k * 4] = 127.5 + nx * 127.5; tex[k * 4 + 1] = 127.5 + nz * 127.5; tex[k * 4 + 2] = Math.min(1, Math.max(0, 0.5 + h / 100)) * 255;
    if (!((i | j) & 1)) {
      const g = (j >> 1) * VG + (i >> 1), y = h > 0 ? h : 0;
      pos[g * 3] = i * step - size / 2; pos[g * 3 + 1] = y; pos[g * 3 + 2] = j * step - size / 2; loc[g * 2] = i; loc[g * 2 + 1] = j;
      col[g * 2] = forestAt(wx, wz, h, ny) * 255; col[g * 2 + 1] = farmAt(wx, wz, h, ny) * 255;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const k = j * V + i;
    if ((i | j) & 1) { const i0 = i & 1 ? i - 1 : i, i1 = i & 1 ? i + 1 : i, j0 = j & 1 ? j - 1 : j, j1 = j & 1 ? j + 1 : j; shGrid[k] = (shGrid[j0 * V + i0] + shGrid[j0 * V + i1] + shGrid[j1 * V + i0] + shGrid[j1 * V + i1]) / 4; }
    tex[k * 4 + 3] = shGrid[k] * 255;
  }
  // skirts
  const skirt = size * 0.04 + 6;
  let k = VG * VG;
  const edge = (src: number) => { pos[k * 3] = pos[src * 3]; pos[k * 3 + 1] = pos[src * 3 + 1] - skirt; pos[k * 3 + 2] = pos[src * 3 + 2]; loc[k * 2] = loc[src * 2]; loc[k * 2 + 1] = loc[src * 2 + 1]; col[k * 2] = col[src * 2]; col[k * 2 + 1] = col[src * 2 + 1]; k++; };
  for (let i = 0; i < VG; i++) edge(i);
  for (let i = 0; i < VG; i++) edge(G * VG + i);
  for (let j = 0; j < VG; j++) edge(j * VG);
  for (let j = 0; j < VG; j++) edge(j * VG + G);

  // trees
  let con = new Float32Array(0), bro = new Float32Array(0); // con = all trees, bro = buildings
  if (r.trees > 0) {
    const sp = r.spacing;
    const a: number[] = [], b: number[] = [];
    const g0x = Math.floor(x0 / sp) - 1, g1x = Math.floor((x0 + size) / sp), g0z = Math.floor(z0 / sp) - 1, g1z = Math.floor((z0 + size) / sp);
    for (let gz = g0z; gz <= g1z; gz++) for (let gx = g0x; gx <= g1x; gx++) {
      const r3 = ihash(gx, gz, 3);
      if (r3 > r.trees) continue;
      const wx = (gx + ihash(gx, gz, 1)) * sp, wz = (gz + ihash(gx, gz, 2)) * sp;
      const st2 = step * 2, fx = (wx - x0) / st2, fz = (wz - z0) / st2;
      if (fx < 0 || fz < 0 || fx >= G || fz >= G) continue;
      const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
      const c = (iz * 2 + 1) * M + ix * 2 + 1;
      const h00 = hs[c], h10 = hs[c + 2], h01 = hs[c + 2 * M], h11 = hs[c + 2 * M + 2];
      // match triangle split (a,b,c)=(i,j),(i,j+1),(i+1,j)
      const h = tx + tz <= 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
      const sx = (h10 - h00) / st2, sz = (h01 - h00) / st2;
      const ny = 1 / Math.sqrt(1 + sx * sx + sz * sz);
      const f = forestAt(wx, wz, h, ny);
      if (r3 > f * r.trees) continue;
      const r4 = ihash(gx, gz, 4), r5 = ihash(gx, gz, 5);
      const pc = sstep(250, 1000, h + (r5 - 0.5) * 300) * 0.9 + 0.08;
      const sc = (0.7 + r5 * 0.65) * (size > 512 ? 1.22 : 1);
      const sh = shGrid[Math.min(N, Math.round(fz * 2)) * V + Math.min(N, Math.round(fx * 2))];
      a.push(wx - cx, h - 0.4, wz - cz, sc, r4 * 0.999 + Math.floor(sh * 15), (r4 < pc ? 0 : 2) + (r5 > 0.5 ? 1 : 0));
    }
    // settlements: houses on a jittered street grid
    const bs = 38, h0x = Math.ceil(x0 / bs), h1x = Math.floor((x0 + size) / bs), h0z = Math.ceil(z0 / bs), h1z = Math.floor((z0 + size) / bs);
    if (townAt(cx, cz) + townAt(x0, z0) + townAt(x0 + size, z0) + townAt(x0, z0 + size) + townAt(x0 + size, z0 + size) > 0)
      for (let gz = h0z; gz < h1z; gz++) for (let gx = h0x; gx < h1x; gx++) {
        if (((gx % 5) + 5) % 5 === 0 || ((gz % 4) + 4) % 4 === 0) continue; // streets
        const wx = (gx + 0.25 + ihash(gx, gz, 11) * 0.5) * bs, wz = (gz + 0.25 + ihash(gx, gz, 12) * 0.5) * bs;
        const t = townAt(wx, wz); if (ihash(gx, gz, 13) > t * 0.85) continue;
        const ix = Math.min(N - 1, Math.max(0, Math.floor((wx - x0) / step))), iz = Math.min(N - 1, Math.max(0, Math.floor((wz - z0) / step)));
        const c = (iz + 1) * M + ix + 1, lo = Math.min(hs[c], hs[c + 1], hs[c + M], hs[c + M + 1]), hiY = Math.max(hs[c], hs[c + 1], hs[c + M], hs[c + M + 1]);
        if (lo < 6 || hiY - lo > step * 0.12 || lo > 500) continue;
        b.push(wx - cx, lo - 0.8, wz - cz, 0.8 + ihash(gx, gz, 14) * 0.6, ihash(gx, gz, 15) * 0.999 + Math.floor(shGrid[iz * V + ix] * 15), ihash(gx, gz, 16) * t);
      }
    con = new Float32Array(a); bro = new Float32Array(b);
  }
  return { id: r.id, pos, loc, col, tex, con, bro, minY: minY - 1, maxY: maxY + 30 };
}

// ---------- Tileable noise textures ----------
function makeRng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** periodic 3D value noise lattice */
function lattice3(period: number, rng: () => number) {
  const g = new Float32Array(period * period * period);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x: number, y: number, z: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    const x0 = ((ix % period) + period) % period, x1 = (x0 + 1) % period;
    const y0 = ((iy % period) + period) % period, y1 = (y0 + 1) % period;
    const z0 = ((iz % period) + period) % period, z1 = (z0 + 1) % period;
    const pp = period * period;
    const a = g[z0 * pp + y0 * period + x0], b = g[z0 * pp + y0 * period + x1], c = g[z0 * pp + y1 * period + x0], d = g[z0 * pp + y1 * period + x1];
    const e = g[z1 * pp + y0 * period + x0], f = g[z1 * pp + y0 * period + x1], gg = g[z1 * pp + y1 * period + x0], h = g[z1 * pp + y1 * period + x1];
    const l0 = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    const l1 = e + (f - e) * fx + (gg - e) * fy + (e - f - gg + h) * fx * fy;
    return l0 + (l1 - l0) * fz;
  };
}
/** periodic worley: returns 1 - F1 (bright cell centres) */
function worley3(period: number, rng: () => number) {
  const n = period * period * period;
  const pts = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pts[i] = rng();
  return (x: number, y: number, z: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      const wx = ((cx % period) + period) % period, wy = ((cy % period) + period) % period, wz = ((cz % period) + period) % period;
      const k = ((wz * period + wy) * period + wx) * 3;
      const ex = cx + pts[k] - x, ey = cy + pts[k + 1] - y, ez = cz + pts[k + 2] - z;
      const d = ex * ex + ey * ey + ez * ez;
      if (d < best) best = d;
    }
    return 1 - Math.min(1, Math.sqrt(best));
  };
}
const remap = (v: number, a: number, b: number, c: number, d: number) => c + (Math.min(Math.max(v, a), b) - a) / (b - a) * (d - c);

export function genCloudNoise(S: number) {
  const rng = makeRng(4242);
  const p1 = lattice3(4, rng), p2 = lattice3(8, rng), p3 = lattice3(16, rng);
  const w1 = worley3(3, rng), w2 = worley3(6, rng), w3 = worley3(12, rng), w4 = worley3(24, rng);
  const out = new Uint8Array(S * S * S * 4);
  let k = 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, w = z / S;
    const per = p1(u * 4, v * 4, w * 4) * 0.55 + p2(u * 8, v * 8, w * 8) * 0.3 + p3(u * 16, v * 16, w * 16) * 0.15;
    const a = w1(u * 3, v * 3, w * 3), b = w2(u * 6, v * 6, w * 6), c = w3(u * 12, v * 12, w * 12), d = w4(u * 24, v * 24, w * 24);
    const wf = a * 0.6 + b * 0.28 + c * 0.12;
    const pw = remap(per * 1.15, (1 - wf) * 0.75, 1, 0, 1);
    const hi = b * 0.5 + c * 0.32 + d * 0.18;
    out[k++] = Math.min(255, pw * 255);
    out[k++] = hi * 255;
    out[k++] = per * 255;
    out[k++] = 255;
  }
  return out;
}

/** tileable 2D fbm with period (lattice) */
function lattice2(period: number, rng: () => number) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const x0 = ((ix % period) + period) % period, x1 = (x0 + 1) % period, y0 = ((iy % period) + period) % period, y1 = (y0 + 1) % period;
    const a = g[y0 * period + x0], b = g[y0 * period + x1], c = g[y1 * period + x0], d = g[y1 * period + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}
function fbmTile(S: number, base: number, oct: number, seed: number) {
  const rng = makeRng(seed);
  const ls: any[] = [];
  for (let o = 0; o < oct; o++) ls.push(lattice2(base << o, rng));
  const out = new Float32Array(S * S);
  let mn = 1e9, mx = -1e9;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let a = 0, amp = 0.5;
    for (let o = 0; o < oct; o++) { a += amp * ls[o](x / S * (base << o), y / S * (base << o)); amp *= 0.5; }
    out[y * S + x] = a; if (a < mn) mn = a; if (a > mx) mx = a;
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) / (mx - mn);
  return out;
}

export function genWeather(S: number) {
  const a = fbmTile(S, 3, 5, 77), b = fbmTile(S, 5, 3, 991), c = fbmTile(S, 16, 3, 5);
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    out[i * 4] = a[i] * 255; out[i * 4 + 1] = b[i] * 255; out[i * 4 + 2] = c[i] * 255; out[i * 4 + 3] = 255;
  }
  return out;
}

/** terrain detail noise: R = fbm, G/B = derivative (normal), A = second fbm */
export function genDetailNoise(S: number) {
  const a = fbmTile(S, 8, 5, 31337), b = fbmTile(S, 16, 4, 1234);
  const out = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const dx = a[y * S + ((x + 1) % S)] - a[y * S + ((x + S - 1) % S)];
    const dy = a[((y + 1) % S) * S + x] - a[((y + S - 1) % S) * S + x];
    out[i * 4] = a[i] * 255;
    out[i * 4 + 1] = Math.min(255, Math.max(0, 127.5 + dx * 900));
    out[i * 4 + 2] = Math.min(255, Math.max(0, 127.5 + dy * 900));
    out[i * 4 + 3] = b[i] * 255;
  }
  return out;
}

/** Tileable ocean surface from a directional wave spectrum: RG = slope, B = crest/foam, A = height */
export function genWaves(S: number) {
  const rng = makeRng(777), H = new Float32Array(S * S), X = new Float32Array(S * S), Z = new Float32Array(S * S);
  for (let w = 0; w < 72; w++) {
    const k = 2 + Math.pow(rng(), 1.7) * 34, th = 0.5 + (rng() + rng() + rng() - 1.5) * 1.5;
    const kx = Math.round(Math.cos(th) * k), kz = Math.round(Math.sin(th) * k), kk = Math.hypot(kx, kz); if (kk < 1) continue;
    const amp = Math.pow(kk, -1.35), ph = rng() * 6.283, f = 6.28318 / S;
    // separable evaluation: sin(a+b) = sin a cos b + cos a sin b
    const sx = new Float32Array(S), cx = new Float32Array(S), sz = new Float32Array(S), cz = new Float32Array(S);
    for (let i = 0; i < S; i++) { sx[i] = Math.sin(kx * i * f + ph); cx[i] = Math.cos(kx * i * f + ph); sz[i] = Math.sin(kz * i * f); cz[i] = Math.cos(kz * i * f); }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const s = sx[i] * cz[j] + cx[i] * sz[j], c = cx[i] * cz[j] - sx[i] * sz[j], n = j * S + i;
      H[n] += amp * (s + 0.22 * (s * s * 2 - 1)); const d = amp * c * (1 + 0.88 * s); X[n] += d * kx; Z[n] += d * kz;
    }
  }
  const out = new Uint8Array(S * S * 4); let mh = 0, md = 0;
  for (let i = 0; i < S * S; i++) { mh = Math.max(mh, Math.abs(H[i])); md = Math.max(md, Math.abs(X[i]), Math.abs(Z[i])); }
  for (let i = 0; i < S * S; i++) {
    out[i * 4] = 127.5 + 127 * X[i] / md; out[i * 4 + 1] = 127.5 + 127 * Z[i] / md;
    out[i * 4 + 2] = Math.max(0, Math.min(1, (H[i] / mh - 0.2) * 1.6)) * 255; out[i * 4 + 3] = 127.5 + 127 * H[i] / mh;
  }
  return out;
}
