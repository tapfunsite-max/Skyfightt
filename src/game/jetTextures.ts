import * as THREE from 'three';

export const DEG = Math.PI / 180;
export const CUT = { z0: -6.15, z1: -3.3, a: 50 * DEG };
export const EYE = new THREE.Vector3(0, 0.9, -4.72);

export interface Planform { root: { x: number; le: number; te: number; y: number }; tip: { x: number; le: number; te: number; y: number }; tr: number; tt: number; }

export function jetSpec(v: number) {
  const A = v === 0;
  return {
    variant: v,
    // [z, y, halfWidth, heightTop, heightBottom, expTop, expBottom]
    fuselage: [
      [-9.75, A ? -0.06 : -0.16, 0.012, 0.012, 0.012, 2, 2],
      [-9.45, A ? -0.055 : -0.15, 0.12, 0.1, 0.1, 2, 2],
      [-8.7, A ? -0.04 : -0.12, 0.3, 0.25, 0.26, A ? 1.75 : 2, 2.1],
      [-7.7, -0.01, 0.5, 0.41, 0.43, A ? 1.7 : 2, 2.2],
      [-6.7, 0.02, 0.68, 0.54, 0.56, A ? 1.75 : 2.1, 2.3],
      [-5.6, 0.03, 0.82, 0.62, 0.68, 2.1, 2.5],
      [-4.4, 0.03, 0.9, 0.66, 0.76, 2.2, 2.6],
      [-3.2, 0.03, 0.98, 0.82, 0.8, 2.3, 2.8],
      [-1.6, 0.03, 1.05, 0.9, 0.8, 2.4, 3],
      [0.5, 0.03, 1.1, 0.84, 0.78, 2.5, 3],
      [3.0, 0.03, 1.02, 0.7, 0.7, 2.5, 2.8],
      [5.5, 0.04, 0.78, 0.52, 0.52, 2.3, 2.4],
      [7.6, 0.05, 0.42, 0.34, 0.33, 2.1, 2.1],
      [A ? 8.9 : 9.9, 0.06, 0.16, 0.16, 0.15, 2, 2],
      [A ? 9.3 : 10.5, 0.06, 0.012, 0.012, 0.012, 2, 2],
    ],
    nacelle: [
      [-3.55, -0.3, 0.5, 0.52, 0.5, 7, 7],
      [-2.4, -0.28, 0.55, 0.56, 0.54, 6, 6],
      [0.0, -0.2, 0.63, 0.62, 0.62, 4.5, 5],
      [3.0, -0.1, 0.66, 0.66, 0.66, 3, 3.4],
      [5.5, -0.04, 0.64, 0.64, 0.64, 2.2, 2.4],
      [7.0, -0.02, 0.61, 0.61, 0.61, 2, 2],
      [7.7, -0.02, 0.6, 0.6, 0.6, 2, 2],
    ],
    nacX: 1.32, nozZ: 7.7, nozY: -0.02,
    wing: { root: { x: 1.7, le: A ? -2.6 : -2.1, te: A ? 3.55 : 3.3, y: 0.14 }, tip: { x: A ? 6.6 : 7.0, le: A ? 1.95 : 2.5, te: A ? 3.05 : 4.0, y: 0.06 }, tr: 0.046, tt: 0.032 } as Planform,
    stab: { root: { x: 1.85, le: 5.3, te: 8.25, y: -0.04 }, tip: { x: 4.45, le: A ? 7.75 : 7.6, te: A ? 8.75 : 9.0, y: -0.08 }, tr: 0.04, tt: 0.03 } as Planform,
    fin: { root: { x: 0, le: 4.4, te: 7.9, y: 0 }, tip: { x: A ? 2.75 : 3.1, le: A ? 6.9 : 6.7, te: A ? 8.5 : 8.0, y: 0 }, tr: 0.045, tt: 0.03 } as Planform,
    finCant: (A ? 25 : 4) * DEG, finX: A ? 1.55 : 1.42, finY: 0.42,
    lerx: { root: { x: 0.7, le: A ? -6.6 : -5.6, te: -1.4, y: 0.16 }, tip: { x: 1.72, le: A ? -2.62 : -2.12, te: -1.4, y: 0.14 }, tr: 0.022, tt: 0.03 } as Planform,
    stations: A ? [[6.42, 0.0, 2.6], [4.6, -0.3, 1.7], [3.1, -0.3, 0.9]] : [[7.06, 0.02, 3.3], [4.9, -0.3, 2.3], [3.3, -0.3, 1.3]], // missile hardpoints x,y,z (right side)
  };
}
export type JetSpec = ReturnType<typeof jetSpec>;

function rng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** Paints albedo, normal and roughness/metalness atlas for a jet variant. */
export function paintJet(spec: JetSpec, S: number, maxAniso: number) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cA = mk(), cH = mk(), cR = mk();
  const a = cA.getContext('2d')!, h = cH.getContext('2d')!, r = cR.getContext('2d')!;
  const A = spec.variant === 0;
  const R = rng(A ? 11 : 29);
  const top = (x: number, z: number): [number, number] => [(0.25 + x / 28) * S, (1 - (z + 10) / 20) * S];
  const side = (z: number, y: number, right: boolean): [number, number] => [(0.5 + (z + 10) / 40) * S, (1 - ((right ? 0.5 : 0) + (y + 2.5) / 10)) * S];
  const m = S / 20; // px per metre (top, z axis) – side region uses S/40 on z, S/10 on y
  // ---- base paint ----
  const pal = A ? ['#6d747b', '#555c64', '#7d848a'] : ['#5f7389', '#3d4f66', '#8b9aa6'];
  a.fillStyle = pal[0]; a.fillRect(0, 0, S, S);
  h.fillStyle = '#808080'; h.fillRect(0, 0, S, S);
  r.fillStyle = 'rgb(0,120,0)'; r.fillRect(0, 0, S, S); // G = roughness, B = metalness
  // camo blobs (top region)
  const blob = (ctx: CanvasRenderingContext2D, cx: number, cy: number, rad: number, col: string, angular: boolean) => {
    ctx.fillStyle = col; ctx.beginPath();
    const n = angular ? 5 + ((R() * 3) | 0) : 14;
    for (let i = 0; i < n; i++) {
      const an = i / n * Math.PI * 2, rr = rad * (0.55 + R() * 0.75);
      const px = cx + Math.cos(an) * rr, py = cy + Math.sin(an) * rr * 1.5;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  };
  a.save(); a.filter = A ? `blur(${S / 90}px)` : 'none';
  for (let i = 0; i < 26; i++) blob(a, R() * S * 0.5, R() * S, S * (0.03 + R() * 0.05), pal[1 + (i % 2)], !A);
  for (let i = 0; i < 22; i++) blob(a, S * 0.5 + R() * S * 0.5, R() * S, S * (0.02 + R() * 0.04), pal[1 + (i % 2)], !A);
  a.restore();
  // radome + anti-glare panel
  const poly = (ctx: CanvasRenderingContext2D, pts: [number, number][], fill?: string, stroke?: string, lw = 1) => {
    ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  };
  const radome = A ? '#4b5056' : '#d8dcd9';
  poly(a, [top(-1, -10), top(1, -10), top(1, -8.05), top(-1, -8.05)], radome);
  for (const rt of [false, true]) poly(a, [side(-10, -1, rt), side(-8.05, -1, rt), side(-8.05, 1, rt), side(-10, 1, rt)], radome);
  poly(a, [top(-0.3, -8.0), top(0.3, -8.0), top(0.42, -6.3), top(-0.42, -6.3)], '#1c1e20'); // anti-glare
  // heat-stained bare metal around engines / tail
  const metalRect = (pts: [number, number][]) => { poly(a, pts, '#4a4640'); poly(r, pts, 'rgb(0,95,235)'); };
  metalRect([top(-2.1, 6.9), top(2.1, 6.9), top(2.1, 8.4), top(-2.1, 8.4)]);
  for (const rt of [false, true]) metalRect([side(6.9, -0.8, rt), side(8.4, -0.8, rt), side(8.4, 0.75, rt), side(6.9, 0.75, rt)]);
  // ---- panel lines ----
  const lw = Math.max(1, S / 1024);
  const line = (p0: [number, number], p1: [number, number], w = 1, dark = 0.55) => {
    a.strokeStyle = `rgba(12,14,16,${dark})`; a.lineWidth = lw * w; a.beginPath(); a.moveTo(p0[0], p0[1]); a.lineTo(p1[0], p1[1]); a.stroke();
    h.strokeStyle = '#2a2a2a'; h.lineWidth = lw * w * 1.3; h.beginPath(); h.moveTo(p0[0], p0[1]); h.lineTo(p1[0], p1[1]); h.stroke();
  };
  const rivets = (p0: [number, number], p1: [number, number], step: number) => {
    const d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), n = Math.floor(d / step);
    a.fillStyle = 'rgba(15,16,18,0.45)'; h.fillStyle = '#5c5c5c';
    for (let i = 1; i < n; i++) { const t = i / n, x = p0[0] + (p1[0] - p0[0]) * t, y = p0[1] + (p1[1] - p0[1]) * t; a.fillRect(x, y, lw, lw); h.fillRect(x, y, lw * 1.2, lw * 1.2); }
  };
  const pf = (p: Planform, s: number, c: number, sign: number): [number, number] => {
    const x = p.root.x + (p.tip.x - p.root.x) * s, le = p.root.le + (p.tip.le - p.root.le) * s, te = p.root.te + (p.tip.te - p.root.te) * s;
    return top(x * sign, le + (te - le) * c);
  };
  const surf = (p: Planform, flaps: number[][]) => {
    for (const sg of [-1, 1]) {
      for (const c of [0.12, 0.3, 0.5, 0.74]) { line(pf(p, 0, c, sg), pf(p, 1, c, sg)); rivets(pf(p, 0, c + 0.02, sg), pf(p, 1, c + 0.02, sg), 5 * lw); }
      for (let s = 0.12; s < 1; s += 0.145) { line(pf(p, s, 0.02, sg), pf(p, s, 0.74, sg), 1, 0.4); rivets(pf(p, s + 0.012, 0.03, sg), pf(p, s + 0.012, 0.73, sg), 5 * lw); }
      for (const f of flaps) { line(pf(p, f[0], 0.74, sg), pf(p, f[0], 1, sg), 1.6, 0.8); line(pf(p, f[1], 0.74, sg), pf(p, f[1], 1, sg), 1.6, 0.8); line(pf(p, f[0], 0.74, sg), pf(p, f[1], 0.74, sg), 1.8, 0.8); }
      // leading edge wear
      a.strokeStyle = 'rgba(150,152,150,0.35)'; a.lineWidth = lw * 3; a.beginPath(); const l0 = pf(p, 0, 0.005, sg), l1 = pf(p, 1, 0.005, sg); a.moveTo(l0[0], l0[1]); a.lineTo(l1[0], l1[1]); a.stroke();
    }
  };
  surf(spec.wing, [[0.06, 0.52], [0.54, 0.93]]);
  surf(spec.stab, []);
  // fuselage frames & longerons (top region + sides)
  for (let z = -9; z < 9.5; z += 0.92) {
    line(top(-2.0, z), top(2.0, z), 1, 0.42); rivets(top(-2.0, z + 0.06), top(2.0, z + 0.06), 5 * lw);
    for (const rt of [false, true]) { line(side(z, -0.95, rt), side(z, 1.0, rt), 1, 0.42); }
  }
  for (const x of [-1.32, -0.55, 0, 0.55, 1.32]) line(top(x, -6), top(x, 8.5), 1, 0.4);
  for (const rt of [false, true]) for (const y of [-0.45, 0.0, 0.42]) { line(side(-9, y, rt), side(9, y, rt), 1, 0.4); rivets(side(-9, y + 0.05, rt), side(9, y + 0.05, rt), 6 * lw); }
  // access panels
  const panel = (p: [number, number], w: number, hh: number) => {
    a.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + R() * 0.06})`; a.fillRect(p[0], p[1], w, hh);
    a.strokeStyle = 'rgba(12,14,16,0.5)'; a.lineWidth = lw; a.strokeRect(p[0], p[1], w, hh);
    h.strokeStyle = '#333'; h.lineWidth = lw * 1.2; h.strokeRect(p[0], p[1], w, hh);
    a.fillStyle = 'rgba(10,10,10,0.5)'; for (const [fx, fy] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) a.fillRect(p[0] + w * fx, p[1] + hh * fy, lw, lw);
  };
  for (let i = 0; i < 46; i++) panel(top((R() - 0.5) * 4, -7 + R() * 14), m * (0.2 + R() * 0.5), m * (0.2 + R() * 0.6));
  for (const rt of [false, true]) for (let i = 0; i < 34; i++) panel(side(-8 + R() * 16, -0.8 + R() * 1.4, rt), S / 40 * (0.3 + R() * 0.8), S / 10 * (0.1 + R() * 0.3));
  // fin panel lines (side region, fin spans y 0.4..3.4)
  const fp = spec.fin;
  const finPt = (s: number, c: number, rt: boolean): [number, number] => {
    const le = fp.root.le + (fp.tip.le - fp.root.le) * s, te = fp.root.te + (fp.tip.te - fp.root.te) * s;
    return side(le + (te - le) * c, spec.finY + s * fp.tip.x * Math.cos(spec.finCant), rt);
  };
  for (const rt of [false, true]) {
    for (const c of [0.15, 0.4, 0.68]) line(finPt(0, c, rt), finPt(1, c, rt), c === 0.68 ? 1.8 : 1, c === 0.68 ? 0.8 : 0.5);
    for (let s = 0.15; s < 1; s += 0.2) line(finPt(s, 0.03, rt), finPt(s, 0.68, rt), 1, 0.42);
    line(finPt(0.1, 0.68, rt), finPt(0.1, 1, rt), 1.6, 0.8); line(finPt(0.88, 0.68, rt), finPt(0.88, 1, rt), 1.6, 0.8);
    // fin tip band + dielectric cap
    poly(a, [finPt(0.9, 0, rt), finPt(1, 0, rt), finPt(1, 1, rt), finPt(0.9, 1, rt)], A ? '#2b3440' : '#d9dcd8');
    poly(a, [finPt(0.8, 0, rt), finPt(0.86, 0, rt), finPt(0.86, 1, rt), finPt(0.8, 1, rt)], A ? '#1d4f8f' : '#b8231f');
  }
  // ---- markings ----
  const insignia = (c: [number, number], rad: number) => {
    a.save(); a.translate(c[0], c[1]);
    if (A) {
      a.fillStyle = '#16233a'; a.beginPath(); a.arc(0, 0, rad, 0, 7); a.fill();
      a.fillStyle = '#b9c0c6'; a.beginPath(); a.arc(0, 0, rad * 0.72, 0, 7); a.fill();
      a.fillStyle = '#16233a'; a.beginPath(); a.moveTo(0, -rad * 0.62); a.lineTo(rad * 0.56, rad * 0.4); a.lineTo(0, rad * 0.1); a.lineTo(-rad * 0.56, rad * 0.4); a.closePath(); a.fill();
    } else {
      a.fillStyle = '#e9e6dc'; a.beginPath(); for (let i = 0; i < 10; i++) { const an = i * Math.PI / 5 - Math.PI / 2, rr = (i % 2 ? 0.46 : 1.12) * rad; a.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } a.closePath(); a.fill();
      a.fillStyle = '#b3201d'; a.beginPath(); for (let i = 0; i < 10; i++) { const an = i * Math.PI / 5 - Math.PI / 2, rr = (i % 2 ? 0.4 : 0.96) * rad; a.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } a.closePath(); a.fill();
    }
    a.restore();
  };
  const w = spec.wing;
  for (const sg of [-1, 1]) insignia(top(sg * (w.root.x + (w.tip.x - w.root.x) * 0.62), (w.root.le + w.tip.le) / 2 + 2.6), m * 0.55);
  const text = (str: string, p: [number, number], px: number, col: string, flip: boolean, sx = 1) => {
    a.save(); a.translate(p[0], p[1]); a.scale((flip ? -1 : 1) * sx, 1); a.fillStyle = col; a.font = `bold ${px}px Arial, Helvetica, sans-serif`; a.textAlign = 'center'; a.textBaseline = 'middle'; a.fillText(str, 0, 0); a.restore();
  };
  for (const rt of [false, true]) {
    insignia(side(A ? 1.2 : -1.0, 0.15, rt), S / 10 * 0.3 * 0.25 * 4);
    const fc = finPt(0.45, 0.42, rt);
    text(A ? 'TL' : '07', fc, S / 10 * 0.75, A ? '#20262d' : '#c22a25', rt, 0.3);
    text(A ? 'AF 37-094' : 'RF-92741', finPt(0.2, 0.45, rt), S / 10 * 0.22, A ? '#20262d' : '#1a2230', rt, 0.3);
    text(A ? '094' : '07', side(-7.3, -0.05, rt), S / 10 * (A ? 0.3 : 0.55), A ? '#20262d' : '#c22a25', rt, 0.3);
    // rescue arrow + stencils
    const ra = side(-5.2, 0.15, rt);
    a.fillStyle = '#c9a51a'; a.fillRect(ra[0] - S / 40 * 0.35, ra[1] - S / 10 * 0.03, S / 40 * 0.7, S / 10 * 0.06);
    text('RESCUE', [ra[0], ra[1]], S / 10 * 0.045, '#111', rt, 0.3);
    const dg = side(-3.9, -0.1, rt);
    poly(a, [[dg[0] - S / 40 * 0.3, dg[1] + S / 10 * 0.12], [dg[0] + S / 40 * 0.3, dg[1] + S / 10 * 0.12], [dg[0], dg[1] - S / 10 * 0.12]], '#a82420');
    text('DANGER', [dg[0], dg[1] + S / 10 * 0.06], S / 10 * 0.04, '#eee', rt, 0.3);
    for (let i = 0; i < 26; i++) { const p = side(-8 + R() * 15, -0.75 + R() * 1.3, rt); a.fillStyle = 'rgba(20,22,26,0.5)'; a.fillRect(p[0], p[1], S / 40 * (0.12 + R() * 0.3), lw * 1.5); a.fillRect(p[0], p[1] + lw * 3, S / 40 * (0.1 + R() * 0.2), lw * 1.2); }
  }
  for (let i = 0; i < 40; i++) { const p = top((R() - 0.5) * 11, -7 + R() * 15); a.fillStyle = 'rgba(20,22,26,0.45)'; a.fillRect(p[0], p[1], m * (0.08 + R() * 0.2), lw * 1.5); }
  // walkway / no-step lines on wing root
  for (const sg of [-1, 1]) { a.strokeStyle = 'rgba(20,22,26,0.5)'; a.lineWidth = lw * 2; a.setLineDash([lw * 8, lw * 5]); a.beginPath(); const p0 = top(sg * 2.3, -1.2), p1 = top(sg * 2.3, 3.2); a.moveTo(p0[0], p0[1]); a.lineTo(p1[0], p1[1]); a.stroke(); a.setLineDash([]); }
  // ---- weathering ----
  for (let i = 0; i < 260; i++) { // grime streaks running aft
    const inTop = R() < 0.55;
    const x = inTop ? R() * S * 0.5 : S * 0.5 + R() * S * 0.5, y = R() * S;
    const len = S * (0.01 + R() * 0.05);
    const g = inTop ? a.createLinearGradient(x, y, x, y - len) : a.createLinearGradient(x, y, x + len * 0.5, y);
    const al = 0.05 + R() * 0.12;
    g.addColorStop(0, `rgba(18,16,14,${al})`); g.addColorStop(1, 'rgba(18,16,14,0)');
    a.fillStyle = g;
    if (inTop) a.fillRect(x, y - len, lw * (1 + R() * 3), len); else a.fillRect(x, y, len * 0.5, lw * (1 + R() * 3));
  }
  for (let i = 0; i < 9000; i++) { const v = R(); a.fillStyle = v > 0.5 ? `rgba(255,255,255,${R() * 0.05})` : `rgba(0,0,0,${R() * 0.07})`; const sz = lw * (1 + R() * 5); a.fillRect(R() * S, R() * S, sz, sz); }
  for (let i = 0; i < 500; i++) { r.fillStyle = `rgba(0,${60 + R() * 150},0,0.25)`; const sz = S * (0.01 + R() * 0.04); r.fillRect(R() * S, R() * S, sz, sz * (0.3 + R())); }
  // soot behind engines
  const soot = a.createLinearGradient(0, top(0, 5.5)[1], 0, top(0, 8.6)[1]);
  soot.addColorStop(0, 'rgba(15,13,11,0)'); soot.addColorStop(1, 'rgba(15,13,11,0.5)');
  a.fillStyle = soot; a.fillRect(top(-2.2, 0)[0], top(0, 8.6)[1], top(2.2, 0)[0] - top(-2.2, 0)[0], top(0, 5.5)[1] - top(0, 8.6)[1]);
  // ---- normal map from height ----
  const NS = Math.min(S, 1024);
  const cn = document.createElement('canvas'); cn.width = cn.height = NS;
  const n = cn.getContext('2d')!; n.drawImage(cH, 0, 0, NS, NS);
  const img = n.getImageData(0, 0, NS, NS), d = img.data, src = new Uint8Array(NS * NS);
  for (let i = 0; i < NS * NS; i++) src[i] = d[i * 4];
  for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
    const i = y * NS + x;
    const dx = src[y * NS + Math.min(NS - 1, x + 1)] - src[y * NS + Math.max(0, x - 1)], dy = src[Math.min(NS - 1, y + 1) * NS + x] - src[Math.max(0, y - 1) * NS + x];
    d[i * 4] = Math.min(255, Math.max(0, 127.5 - dx * 1.1)); d[i * 4 + 1] = Math.min(255, Math.max(0, 127.5 + dy * 1.1)); d[i * 4 + 2] = 255; d[i * 4 + 3] = 255;
  }
  n.putImageData(img, 0, 0);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = maxAniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  return { map: tex(cA, true), normalMap: tex(cn, false), orm: tex(cR, false) };
}
