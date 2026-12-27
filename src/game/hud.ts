import * as THREE from 'three';
import type { Game } from './Game';

const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _t = new THREE.Vector3();
const out = { x: 0, y: 0, ok: false };
const GREEN = '#7dffa0', RED = '#ff4d3d', CYAN = '#5fd0ff', AMBER = '#ffd24a';

export function drawHUD(g: Game) {
  const ctx = g.hudCtx, s = g.hudScale, W = g.w, H = g.h;
  ctx.setTransform(s, 0, 0, s, 0, 0); ctx.clearRect(0, 0, W, H);
  if (g.phase === 'streaming' || g.phase === 'loading') return;
  const p = g.player, cam = g.camera, time = g.time;
  const proj = (v: THREE.Vector3) => { _v.copy(v).project(cam); out.ok = _v.z > -1 && _v.z < 1 && Math.abs(_v.x) < 1.15 && Math.abs(_v.y) < 1.15; out.x = (_v.x * 0.5 + 0.5) * W; out.y = (-_v.y * 0.5 + 0.5) * H; return out; };
  const u = Math.max(0.75, Math.min(1.5, Math.min(W, H * 1.6) / 760));
  const fs = (n: number) => `${Math.round(n * u)}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.textBaseline = 'middle';
  const text = (t: string, x: number, y: number, c: string, size = 13, align: CanvasTextAlign = 'center', bold = true) => { ctx.font = (bold ? 'bold ' : '') + fs(size); ctx.textAlign = align; ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(t, x + 1, y + 1); ctx.fillStyle = c; ctx.fillText(t, x, y); };
  const cx = W / 2, cy = H * 0.47;

  // ---------- scoreboard, feed, banner (always) ----------
  const al = g.jets.filter(j => j.team === 0 && j.alive).length, en = g.jets.filter(j => j.team === 1 && j.alive).length;
  if (!g.tut) { ctx.fillStyle = 'rgba(6,12,20,0.45)'; ctx.beginPath(); (ctx as any).roundRect ? (ctx as any).roundRect(cx - 86 * u, 6, 172 * u, 26 * u, 6) : ctx.rect(cx - 86 * u, 6, 172 * u, 26 * u); ctx.fill(); }
  if (!g.tut) { text(`${al}`, cx - 22 * u, 6 + 13 * u, CYAN, 16); text('ALLIES', cx - 56 * u, 6 + 13 * u, CYAN, 9); text('—', cx, 6 + 13 * u, '#cfd8e3', 12); text(`${en}`, cx + 22 * u, 6 + 13 * u, RED, 16); text('HOSTILE', cx + 58 * u, 6 + 13 * u, RED, 9); } 
  let fy = 58 + 4 * u;
  for (const f of g.feed) { const a = time - f.t; if (a > 7) continue; ctx.globalAlpha = Math.min(1, 7 - a); text(f.text, W - 12, fy, f.color, 11, 'right'); fy += 16 * u; }
  ctx.globalAlpha = 1;
  const ba = time - g.banner.t;
  if (g.banner.text && ba < 3.5) { ctx.globalAlpha = Math.min(1, Math.min(ba * 4, 3.5 - ba)); text(g.banner.text, cx, H * 0.27, g.banner.color, 20); ctx.globalAlpha = 1; }
  if (!p.alive) return;

  p.forward(_f); _u.set(0, 1, 0).applyQuaternion(p.quat); _r.set(1, 0, 0).applyQuaternion(p.quat);
  const hdg = Math.atan2(_f.x, -_f.z), pitch = Math.asin(Math.max(-1, Math.min(1, _f.y)));
  ctx.strokeStyle = GREEN; ctx.fillStyle = GREEN; ctx.lineWidth = 1.6 * u;

  // ---------- conformal pitch ladder ----------
  const dir = (h: number, pt: number, o: THREE.Vector3) => o.set(Math.sin(h) * Math.cos(pt), Math.sin(pt), -Math.cos(h) * Math.cos(pt)).multiplyScalar(5000).add(cam.position);
  const p0 = Math.round(pitch * 57.2958 / 5) * 5;
  const as = g.input.opts.assist, touch = g.input.usingTouch;
  ctx.globalAlpha = as ? 0.42 : 0.85;
  for (let a = as ? 0 : p0 - 15; a <= (as ? 0 : p0 + 15); a += 5) {
    if (a > 90 || a < -90) continue;
    const pr = a * Math.PI / 180, wdt = (a === 0 ? 0.2 : 0.075) / Math.max(0.2, Math.cos(pr)), gap = (a === 0 ? 0.03 : 0.028) / Math.max(0.2, Math.cos(pr));
    const A = proj(dir(hdg - wdt, pr, _t)); const ax = A.x, ay = A.y, aok = A.ok;
    const B = proj(dir(hdg - gap, pr, _t)); const bx = B.x, by = B.y, bok = B.ok;
    const C = proj(dir(hdg + gap, pr, _t)); const c1x = C.x, c1y = C.y, cok = C.ok;
    const D = proj(dir(hdg + wdt, pr, _t)); const dx = D.x, dy = D.y, dok = D.ok;
    if (!(aok && bok && cok && dok)) continue;
    ctx.setLineDash(a < 0 ? [5 * u, 4 * u] : []);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.moveTo(c1x, c1y); ctx.lineTo(dx, dy); ctx.stroke();
    if (a !== 0) { text('' + Math.abs(a), ax - (bx - ax) * 0.18, ay - (by - ay) * 0.18, GREEN, 10); text('' + Math.abs(a), dx + (dx - c1x) * 0.18, dy + (dy - c1y) * 0.18, GREEN, 10); }
  }
  ctx.setLineDash([]); ctx.globalAlpha = 1;

  // ---------- gun cross + flight path marker ----------
  _t.set(0, 0.012, -1).applyQuaternion(p.quat).multiplyScalar(3000).add(p.pos);
  const bs = proj(_t);
  if (bs.ok) { const x = bs.x, y = bs.y, k = 7 * u; ctx.beginPath(); ctx.moveTo(x - k, y); ctx.lineTo(x - k * 0.35, y); ctx.moveTo(x + k * 0.35, y); ctx.lineTo(x + k, y); ctx.moveTo(x, y - k); ctx.lineTo(x, y - k * 0.35); ctx.moveTo(x, y + k * 0.35); ctx.lineTo(x, y + k); ctx.stroke(); }
  _t.copy(p.vel).normalize().multiplyScalar(3000).add(p.pos);
  const fp = proj(_t);
  if (fp.ok) { const x = fp.x, y = fp.y, k = 6 * u; ctx.beginPath(); ctx.arc(x, y, k, 0, 6.3); ctx.moveTo(x - k, y); ctx.lineTo(x - k * 2.4, y); ctx.moveTo(x + k, y); ctx.lineTo(x + k * 2.4, y); ctx.moveTo(x, y - k); ctx.lineTo(x, y - k * 1.9); ctx.stroke(); }

  // ---------- assisted steering reticle ----------
  if (as) { _t.copy(g.aimDir).multiplyScalar(3000).add(p.pos); const q = proj(_t); if (q.ok) { const k = 15 * u; ctx.globalAlpha = 0.9; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8 * u; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; ctx.beginPath(); ctx.arc(q.x, q.y, k, a - 0.42, a + 0.42); ctx.stroke(); } ctx.globalAlpha = 1; ctx.strokeStyle = GREEN; ctx.lineWidth = 1.6 * u; } }
  // ---------- hit marker / incoming fire direction ----------
  const ht = time - g.hitT, kt = time - g.killT;
  if ((ht < 0.18 || kt < 0.7) && bs.ok !== undefined) { proj(_t.set(0, 0.012, -1).applyQuaternion(p.quat).multiplyScalar(3000).add(p.pos)); const kl = kt < 0.7, a = 9 * u + (kl ? kt * 16 * u : 0), b = a + (kl ? 13 : 8) * u; ctx.strokeStyle = kl ? RED : '#fff'; ctx.lineWidth = (kl ? 3 : 2) * u; ctx.beginPath(); for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { ctx.moveTo(out.x + sx * a, out.y + sy * a); ctx.lineTo(out.x + sx * b, out.y + sy * b); } ctx.stroke(); ctx.strokeStyle = GREEN; ctx.lineWidth = 1.6 * u; }
  for (const h of g.hurtDirs) { const a = 1 - (time - h.t) / 1.3; if (a <= 0) continue; ctx.globalAlpha = a; ctx.strokeStyle = RED; ctx.lineWidth = 7 * u; ctx.beginPath(); ctx.arc(cx, H / 2, Math.min(W, H) * 0.3, h.a - Math.PI / 2 - 0.22, h.a - Math.PI / 2 + 0.22); ctx.stroke(); ctx.globalAlpha = 1; ctx.strokeStyle = GREEN; ctx.lineWidth = 1.6 * u; }

  // ---------- flight data ----------
  const kts = p.speed * 1.944, ft = p.pos.y * 3.281;
  const bxw = 62 * u, bxh = 22 * u, off = Math.min(W * (touch ? 0.17 : 0.24), 230 * u), lx = cx - off, rx = cx + off;
  ctx.strokeRect(lx - bxw, cy - bxh / 2, bxw, bxh); text(kts.toFixed(0), lx - 6 * u, cy, GREEN, 15, 'right');
  ctx.strokeRect(rx, cy - bxh / 2, bxw + 8 * u, bxh); text(ft.toFixed(0), rx + bxw + 2 * u, cy, GREEN, 15, 'right');
  text('M ' + p.mach.toFixed(2), lx - bxw, cy + 22 * u, GREEN, 11, 'left'); text('G ' + p.g.toFixed(1), lx - bxw, cy + 37 * u, p.g > 8 ? AMBER : GREEN, 11, 'left');
  if (!as) text('α ' + (p.alpha * 57.3).toFixed(0), lx - bxw, cy + 52 * u, GREEN, 11, 'left');
  text(p.ab > 0.3 ? 'AFTERBURNER' : 'THR ' + Math.round(p.thr / 0.92 * 100 > 100 ? 100 : p.thr / 0.92 * 100), lx - bxw, cy - 22 * u, p.ab > 0.3 ? AMBER : GREEN, 11, 'left');
  const vs = p.vel.y * 196.85; text((vs >= 0 ? '+' : '') + (vs / 1000).toFixed(1) + 'K', rx, cy + 22 * u, GREEN, 11, 'left');
  { const y = H - 30 * u, it: [string, number, boolean][] = [['GUN', p.ammo, p.ammo < 150], ['MSL', p.missiles, p.missiles < 2], ['FLR', p.flares, p.flares < 5]]; it.forEach(([n, v, w], i) => { const x = cx + (i - 1) * 62 * u; text(n, x - 5 * u, y, w ? AMBER : 'rgba(125,255,160,0.75)', 10, 'right'); text('' + v, x, y, w ? AMBER : GREEN, 14, 'left'); }); }
  // heading tape
  if (!g.tut) {
  const hd = ((hdg * 57.2958) + 360) % 360, ty = cy - Math.min(H * 0.3, 190 * u), tw = 150 * u;
  ctx.save(); ctx.beginPath(); ctx.rect(cx - tw, ty - 14 * u, tw * 2, 30 * u); ctx.clip();
  for (let d = Math.floor(hd / 5) * 5 - 30; d <= hd + 30; d += 5) {
    const x = cx + (d - hd) * tw / 30, dd = (d + 360) % 360;
    ctx.beginPath(); ctx.moveTo(x, ty + 4 * u); ctx.lineTo(x, ty + (dd % 10 === 0 ? 11 : 8) * u); ctx.stroke();
    if (dd % 10 === 0) text(dd % 90 === 0 ? 'NESW'[dd / 90] : ('' + dd / 10).padStart(2, '0'), x, ty - 4 * u, GREEN, 10);
  }
  ctx.restore();
  ctx.beginPath(); ctx.moveTo(cx, ty + 13 * u); ctx.lineTo(cx - 4 * u, ty + 19 * u); ctx.lineTo(cx + 4 * u, ty + 19 * u); ctx.closePath(); ctx.stroke();
  }
  // airframe
  const hw = 70 * u; ctx.strokeStyle = p.hp > 50 ? GREEN : p.hp > 25 ? AMBER : RED; ctx.fillStyle = ctx.strokeStyle; ctx.globalAlpha = 0.9;
  ctx.strokeRect(cx - hw, H - 16 * u, hw * 2, 6 * u); ctx.fillRect(cx - hw, H - 16 * u, hw * 2 * Math.max(0, p.hp) / 100, 6 * u); ctx.globalAlpha = 1;

  // ---------- contacts ----------
  const tgt = p.target;
  for (const j of g.jets) {
    if (j === p || !j.alive) continue;
    const d = j.pos.distanceTo(p.pos);
    if (d > 16000) continue;
    const q = proj(j.pos); if (!q.ok) continue;
    const x = q.x, y = q.y, sz = Math.max(7 * u, Math.min(34 * u, 9000 / d * u));
    if (j.team === p.team) {
      ctx.strokeStyle = CYAN; ctx.globalAlpha = 0.75; ctx.beginPath(); ctx.moveTo(x - sz * 0.6, y + sz * 0.7); ctx.lineTo(x, y + sz * 0.25); ctx.lineTo(x + sz * 0.6, y + sz * 0.7); ctx.stroke(); ctx.globalAlpha = 1;
    } else {
      const sel = j === tgt;
      ctx.strokeStyle = RED; ctx.lineWidth = (sel ? 2 : 1.4) * u;
      if (sel) {
        ctx.beginPath(); ctx.moveTo(x, y - sz); ctx.lineTo(x + sz, y); ctx.lineTo(x, y + sz); ctx.lineTo(x - sz, y); ctx.closePath(); ctx.stroke();
        text((d / 1000).toFixed(1) + ' km', x, y + sz + 10 * u, RED, 11); text(j.name, x, y - sz - 9 * u, RED, 10);
        if (p.lock > 0 && p.lock < 1) { ctx.strokeStyle = AMBER; ctx.beginPath(); ctx.arc(x, y, sz * (2.8 - p.lock * 1.6), 0, 6.3); ctx.stroke(); }
        else if (p.lock >= 1) { ctx.strokeStyle = RED; ctx.beginPath(); ctx.arc(x, y, sz * 1.25, 0, 6.3); ctx.stroke(); if ((time * 4) % 1 < 0.6) text('SHOOT', x, y + sz + 24 * u, RED, 13); }
      } else { ctx.globalAlpha = 0.7; const k = sz * 0.6, l = k * 0.45; ctx.beginPath(); for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { ctx.moveTo(x + sx * k, y + sy * (k - l)); ctx.lineTo(x + sx * k, y + sy * k); ctx.lineTo(x + sx * (k - l), y + sy * k); } ctx.stroke(); ctx.globalAlpha = 1; }
      ctx.lineWidth = 1.6 * u;
    }
  }
  if (g.ops) for (const un of g.ops.allTargets()) { // campaign ground, naval and support contacts
    if (!un.alive) continue; const d = un.pos.distanceTo(p.pos); if (d > 18000) continue; const q = proj(_t.copy(un.pos).add(_v.set(0, un.aimY || 0, 0))); if (!q.ok) continue;
    const x = q.x, y = q.y, sz = Math.max(8 * u, Math.min(30 * u, (un.radius || 10) * 1500 / d * u)), sel = un === tgt, hostile = un.team !== p.team;
    ctx.strokeStyle = hostile ? '#ffb45e' : CYAN; ctx.lineWidth = (sel ? 2.2 : 1.2) * u; ctx.beginPath(); ctx.moveTo(x, y - sz); ctx.lineTo(x + sz, y); ctx.lineTo(x, y + sz); ctx.lineTo(x - sz, y); ctx.closePath(); ctx.stroke();
    if (sel) { text(un.name, x, y - sz - 9 * u, ctx.strokeStyle, 10); text((d / 1000).toFixed(1) + ' km', x, y + sz + 10 * u, ctx.strokeStyle, 10); if (p.lock >= 1) text('SHOOT', x, y + sz + 23 * u, RED, 12); }
  }
  if (tgt && tgt.alive && g.track > 0.35 && !tgt.isUnit) { const q = proj(tgt.pos); if (q.ok) text(g.track > 0.85 ? 'TRACK •' : 'TRACK', q.x, q.y + 34 * u, '#ffffff', 9); }
  if (tgt && tgt.alive) {
    const d = tgt.pos.distanceTo(p.pos);
    // gun lead pipper
    if (d < 1900) {
      const tof = d / 1050;
      _t.copy(tgt.pos).addScaledVector(tgt.vel, tof).addScaledVector(p.vel, -tof); _t.y += 4.9 * tof * tof + (tgt.isUnit ? tgt.aimY || 0 : 0);
      const q = proj(_t);
      if (q.ok) { ctx.strokeStyle = d < 1200 ? AMBER : GREEN; ctx.lineWidth = 2.4 * u; ctx.beginPath(); ctx.arc(q.x, q.y, 11 * u, 0, 6.3); ctx.stroke(); ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(q.x, q.y, 1.6 * u, 0, 6.3); ctx.fill(); if (d < 1200) text('FIRE', q.x, q.y - 17 * u, AMBER, 9); }
    }
    // off-screen arrow
    const q = proj(tgt.pos);
    if (!q.ok || q.x < 0 || q.x > W || q.y < 0 || q.y > H) {
      _t.copy(tgt.pos).applyMatrix4(cam.matrixWorldInverse);
      const an = Math.atan2(-_t.y, _t.x), rr = Math.min(W, H) * 0.36;
      const x = cx + Math.cos(an) * rr * (W / H > 1.4 ? 1.35 : 1), y = H / 2 + Math.sin(an) * rr;
      ctx.save(); ctx.translate(x, y); ctx.rotate(an); ctx.fillStyle = RED; ctx.beginPath(); ctx.moveTo(14 * u, 0); ctx.lineTo(-6 * u, -8 * u); ctx.lineTo(-2 * u, 0); ctx.lineTo(-6 * u, 8 * u); ctx.closePath(); ctx.fill(); ctx.restore();
      text((d / 1000).toFixed(1), x - Math.cos(an) * 22 * u, y - Math.sin(an) * 22 * u, RED, 10);
    }
  }
  // ---------- warnings ----------
  const blink = (time * 5) % 1 < 0.6;
  let wy = H * 0.34;
  if (p.mslWarn > 0 && blink) { text('⚠ MISSILE — FLARES!', cx, wy, RED, 18); wy += 24 * u; }
  if (g.warnPull && blink) { text('PULL UP', cx, wy, RED, 20); wy += 24 * u; }
  if (p.stall > 0.4 && blink) { text('STALL', cx, wy, AMBER, 18); wy += 24 * u; }
  if (p.lockedBy > 0 && p.mslWarn <= 0) text('RWR: LOCKED', cx, H * 0.22, AMBER, 11);

  // ---------- radar ----------
  const R = Math.min(H * 0.15, 70 * u), ox = 14 + R, oy = 14 + R, range = 9000;
  ctx.fillStyle = 'rgba(4,14,10,0.5)'; ctx.beginPath(); ctx.arc(ox, oy, R, 0, 6.3); ctx.fill();
  ctx.strokeStyle = 'rgba(125,255,160,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ox, oy, R, 0, 6.3); ctx.moveTo(ox + R * 0.5, oy); ctx.arc(ox, oy, R * 0.5, 0, 6.3); ctx.moveTo(ox, oy - R); ctx.lineTo(ox, oy + R); ctx.moveTo(ox - R, oy); ctx.lineTo(ox + R, oy); ctx.stroke();
  const ch = Math.cos(hdg), sh = Math.sin(hdg);
  for (const j of g.jets) {
    if (j === p || !j.alive) continue;
    const dx = j.pos.x - p.pos.x, dz = j.pos.z - p.pos.z;
    let x = (dx * ch + dz * sh) / range, y = (-dx * sh + dz * ch) / range;
    const l = Math.hypot(x, y); if (l > 0.94) { x *= 0.94 / l; y *= 0.94 / l; }
    ctx.fillStyle = j.team === p.team ? CYAN : RED;
    const px = ox + x * R, py = oy + y * R, k = (j === tgt ? 4 : 2.6) * u;
    ctx.beginPath(); if (j.team === p.team) ctx.arc(px, py, k * 0.8, 0, 6.3); else { ctx.moveTo(px, py - k); ctx.lineTo(px + k, py + k); ctx.lineTo(px - k, py + k); ctx.closePath(); } ctx.fill();
    if (j === tgt) { ctx.strokeStyle = AMBER; ctx.strokeRect(px - k * 1.6, py - k * 1.6, k * 3.2, k * 3.2); }
  }
  for (const m of g.missiles.list) if (m.active && m.target === p) { const dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z; let x = (dx * ch + dz * sh) / range, y = (-dx * sh + dz * ch) / range; const l = Math.hypot(x, y); if (l > 0.94) { x *= 0.94 / l; y *= 0.94 / l; } ctx.fillStyle = blink ? '#fff' : RED; ctx.fillRect(ox + x * R - 2, oy + y * R - 2, 4, 4); }
  ctx.fillStyle = GREEN; ctx.beginPath(); ctx.moveTo(ox, oy - 5 * u); ctx.lineTo(ox + 4 * u, oy + 4 * u); ctx.lineTo(ox - 4 * u, oy + 4 * u); ctx.closePath(); ctx.fill();
}
