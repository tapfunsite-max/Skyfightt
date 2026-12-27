import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere';
import { buildChunk } from './terrainGen';
import type { Gfx } from './settings';

export const ROOT = 16384;

interface Node {
  key: string; level: number; ix: number; iz: number; size: number; cx: number; cz: number;
  state: number; layer: number; hiT: THREE.Mesh | null; mesh: THREE.Mesh | null; trees: THREE.Mesh[]; last: number; minY: number; maxY: number; kids: Node[] | null; shown: boolean;
}

function terrainMaterial(N: number) {
  return new THREE.ShaderMaterial({
    uniforms: atmoUniforms({ uData: { value: null } }),
    vertexShader: /* glsl */`
      attribute vec2 aData; attribute vec2 aLoc; attribute float aLayer; varying vec3 vWp; varying vec2 vFo; varying vec3 vT;
      void main(){ vec4 wp = modelMatrix*vec4(position, 1.0); vWp = wp.xyz; vFo = aData; vT = vec3((aLoc + 0.5)/${(N + 1).toFixed(1)}, aLayer); gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: /* glsl */`
      precision highp sampler2DArray;
      ${ATMO_GLSL}
      uniform sampler2D uWaves; uniform float uDayK; uniform vec2 uOrg; uniform sampler2DArray uData;
      varying vec3 vWp; varying vec2 vFo; varying vec3 vT; vec4 vData; vec3 vN;
      // world coordinates that survive floating-origin shifts (shift is a multiple of 16384)
      float hash2(vec2 p){ p = fract(p*vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y)*p.x); }
      vec3 shadeWater(vec3 rd, float dist, float cs, float sunVis){
        float depth = max((0.5 - vData.b)*100.0, 0.0);
        vec2 p = vWp.xz;
        float t = uTime;
        vec2 pdx = dFdx(p)/64.0, pdy = dFdy(p)/64.0; vec4 w1 = vec4(0.5, 0.5, 0.1, 0.5);
        if (dist < 6000.0) w1 = mix(w1, textureGrad(uWaves, p/64.0 + t*vec2(0.034, 0.021), pdx, pdy), smoothstep(6000.0, 4500.0, dist));
        vec4 w2 = texture2D(uWaves, vec2(p.y, -p.x)/256.0 + t*vec2(-0.012, 0.016));
        vec4 w3 = texture2D(uWaves, p/1024.0 + t*vec2(0.0042, 0.0031));
        vec4 gust = texture2D(uNoise, p/8192.0 + t*0.0003);
        float calm = smoothstep(0.0, 9.0, depth)*(0.55 + 0.75*gust.r);
        float nf = 1.0/(1.0 + dist*0.0006);
        vec2 sl = ((w1.rg - 0.5)*0.5*nf + (w2.gr - 0.5)*vec2(-1.0, 1.0)*0.55 + (w3.rg - 0.5)*0.42)*calm;
        if (dist < 700.0) { vec4 w0 = textureGrad(uWaves, p/16.0 - t*vec2(0.05, 0.07), pdx*4.0, pdy*4.0); sl += (w0.rg - 0.5)*0.34*(1.0 - dist/700.0)*(0.4 + 0.6*calm); }
        vec3 N = normalize(vec3(-sl.x, 1.0, -sl.y));
        float hgt = (w2.a*0.55 + w3.a*0.45 - 0.5)*2.0*calm;
        float ndv = max(dot(-rd, N), 0.02);
        // grazing water sees mostly wave faces tilted toward the viewer: soften fresnel with distance
        float fres = 0.02 + 0.98*pow(1.0 - ndv, 5.0)/(1.0 + 0.6*calm);
        vec3 R = reflect(rd, N); R.y = abs(R.y) + 0.02; R = normalize(R);
        vec3 refl = atmoSky(R);
        vec2 cp = p + R.xz*(2500.0/max(R.y, 0.09)) + uCloudOff; // cheap mirrored cloud deck
        float cc = smoothstep(uCovT + 0.02, uCovT + 0.24, texture2D(uWeather, cp/${(65536).toFixed(1)}).r)*smoothstep(0.03, 0.2, R.y);
        refl = mix(refl, uSunColor*0.42 + uAmbSky*0.9, cc*0.62);
        vec3 L = uSunColor*max(uSunDir.y, 0.05)*sunVis + uAmbSky;
        // absorption through the water column down to a sandy bed, plus in-scatter
        vec2 cq = p/64.0 + sl*0.5; float caus = 0.4; if (depth < 9.0 && dist < 3000.0) caus = pow(textureGrad(uWaves, cq + t*0.03, pdx, pdy).a*textureGrad(uWaves, cq.yx*1.3 - t*0.02, pdy, pdx).a*2.6, 3.0);
        vec3 bed = vec3(0.50, 0.44, 0.32)*(0.75 + 0.5*caus*exp(-depth*0.3));
        vec3 ab = exp(-depth*vec3(0.42, 0.085, 0.06));
        vec3 deep = mix(vec3(0.004, 0.032, 0.062), vec3(0.008, 0.052, 0.066), gust.a);
        vec3 body = (bed*ab + mix(vec3(0.03, 0.24, 0.23), deep, 1.0 - exp(-depth*0.075))*(1.0 - ab))*L*0.62;
        // light transmitted through crests when looking toward the sun
        body += vec3(0.02, 0.19, 0.16)*uSunColor*sunVis*max(hgt, 0.0)*pow(max(dot(normalize(vec3(rd.x, 0.0, rd.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 3.0)*0.35*nf;
        vec3 col = mix(body, refl, fres);
        // energy-conserving glitter: lobe widens as waves fall below a pixel
        vec3 H = normalize(uSunDir - rd); float nh = max(dot(N, H), 0.0);
        float a2 = 0.0016 + min(dist*2.4e-6, 0.022); float dd = nh*nh*(a2 - 1.0) + 1.0;
        float D = a2/(3.14159*dd*dd); float fs = 0.02 + 0.98*pow(1.0 - max(dot(H, -rd), 0.0), 5.0);
        col += uSunColor*sunVis*min(D*fs*0.25/max(ndv*0.7 + 0.12, 0.1), 26.0);
        // whitecaps and advancing shore break
        float crest = smoothstep(0.62, 1.05, w2.b*0.6 + w3.b*0.5 + (w1.b - 0.3)*0.6)*smoothstep(0.42, 0.72, gust.r)*calm;
        float lace = texture2D(uNoise, p/16.0 + sl*0.6 + t*0.006).r;
        float brk = pow(0.5 + 0.5*sin(depth*2.1 + t*0.85 + (w3.a + gust.a)*9.0), 6.0)*smoothstep(5.5, 0.4, depth);
        float foam = clamp(crest*0.8 + brk*0.9 + smoothstep(0.9, 0.0, depth), 0.0, 1.0)*smoothstep(0.34, 0.7, lace*0.7 + w1.b*0.4);
        return mix(col, vec3(0.86, 0.9, 0.92)*L*0.75, foam*0.85);
      }
      void main(){
        vec4 dt = texture(uData, vec3(vT.xy, floor(vT.z + 0.5))); vec2 nxz = dt.rg*2.0 - 1.0; vN = vec3(nxz.x, sqrt(max(1.0 - dot(nxz, nxz), 0.01)), nxz.y); vData = vec4(vFo.x, dt.a, dt.b, vFo.y);
        vec3 rdv = vWp - cameraPosition; float dist = length(rdv); vec3 rd = rdv/dist;
        float shore = vData.b;
        float cs = cloudShadow(vWp);
        float sunVis = vData.g*cs;
        vec3 col;
        if (shore < 0.4995 && vWp.y < 0.6) col = shadeWater(rd, dist, cs, sunVis);
        else {
          float h = vWp.y;
          vec2 dx = dFdx(vWp.xz), dy = dFdy(vWp.xz); vec4 n1 = vec4(0.48, 0.5, 0.5, 0.48), nM = n1; // detail only where it can resolve
          if (dist < 7000.0) { float fk = smoothstep(7000.0, 5000.0, dist); n1 = mix(n1, textureGrad(uNoise, vWp.xz/32.0, dx/32.0, dy/32.0), fk); nM = mix(nM, textureGrad(uNoise, vWp.zx/128.0, dx.yx/128.0, dy.yx/128.0), fk); }
          vec4 n2 = texture2D(uNoise, vWp.xz/512.0);
          vec4 n3 = texture2D(uNoise, vWp.xz/4096.0);
          vec4 n0 = vec4(0.5);
          float nearK = clamp(1.0 - dist/1100.0, 0.0, 1.0);
          vec2 gx = dx/4.0, gy = dy/4.0;
          if (nearK > 0.0) n0 = mix(n0, textureGrad(uNoise, vWp.xz/4.0, gx, gy), nearK);
          float nf = 1.0/(1.0 + dist*0.0006);
          float steep = 1.0 - vN.y;
          vec2 bump = (n2.gb - 0.5)*0.55 + (nM.bg - 0.5)*0.5*nf + (n1.gb - 0.5)*0.55*nf + (n0.gb - 0.5)*0.4;
          vec3 N = normalize(vN + vec3(bump.x, 0.0, bump.y)*(0.55 + 1.5*smoothstep(0.08, 0.3, steep)));
          float slope = 1.0 - N.y;
          // meadow: moisture- and altitude-driven hue, dry patches, mottling
          float moist = n3.r*0.65 + n2.a*0.35;
          vec3 grass = mix(vec3(0.150, 0.138, 0.062), vec3(0.060, 0.092, 0.032), smoothstep(0.25, 0.7, moist));
          grass = mix(grass, vec3(0.19, 0.155, 0.075), smoothstep(700.0, 1500.0, h + n2.r*500.0)*0.8);
          grass *= (0.62 + 0.42*n1.r + 0.34*nM.a)*(0.82 + 0.36*n0.r);
          col = grass;
          // farmland: jittered parcels with crop rows, hedgerows and tracks
          if (vData.a > 0.01) {
            vec2 q = mat2(0.94, 0.342, -0.342, 0.94)*(vWp.xz + uOrg); q += (n3.gb - 0.5)*260.0;
            float lane = floor(q.x/230.0); vec2 c = vec2(lane, floor((q.y + hash2(vec2(lane, 3.0))*160.0)/150.0));
            vec2 fq = vec2(fract(q.x/230.0)*230.0, fract((q.y + hash2(vec2(lane, 3.0))*160.0)/150.0)*150.0);
            float r = hash2(c + 7.0), r2 = hash2(c + 91.0);
            vec3 crop = r < 0.3 ? vec3(0.27, 0.22, 0.105) : r < 0.55 ? vec3(0.082, 0.118, 0.040) : r < 0.75 ? vec3(0.145, 0.10, 0.06) : r < 0.9 ? vec3(0.13, 0.142, 0.058) : vec3(0.30, 0.265, 0.085);
            float rows = r2 < 0.5 ? fq.x : fq.y; float rf = clamp(1.0 - dist/1500.0, 0.0, 1.0);
            crop *= 0.88 + 0.14*sin(rows*1.5)*rf + 0.24*(nM.r - 0.4);
            float edge = min(min(fq.x, 230.0 - fq.x), min(fq.y, 150.0 - fq.y)); float px = dist*0.0022;
            crop = mix(crop, r2 > 0.62 ? vec3(0.26, 0.23, 0.18) : vec3(0.028, 0.05, 0.016), (1.0 - smoothstep(2.0, 4.5 + px, edge))*0.85/(1.0 + px*0.12));
            col = mix(col, crop, smoothstep(0.25, 0.6, vData.a + (n2.r - 0.5)*0.3)*0.95);
          }
          // forest: understory near, sculpted canopy far away
          float fm = smoothstep(0.26, 0.6, vData.r + (n2.r - 0.5)*0.32);
          if (fm > 0.0) {
            float crown = n1.a*0.6 + nM.r*0.4;
            vec3 fc = mix(vec3(0.014, 0.034, 0.012), vec3(0.042, 0.072, 0.018), smoothstep(0.3, 0.75, crown))*(0.7 + 0.6*n3.a);
            fc = mix(fc, vec3(0.06, 0.066, 0.02), smoothstep(0.62, 0.8, n2.a)*0.5);
            col = mix(col, fc, fm);
            N = normalize(N + vec3(n1.g - 0.5, 0.0, n1.b - 0.5)*fm*1.3*nf);
          }
          // rock with vertical projection and strata on cliffs
          float rockM = smoothstep(0.17, 0.33, steep + (n2.a - 0.5)*0.12 + (nM.r - 0.5)*0.12);
          rockM = max(rockM, smoothstep(1350.0, 2050.0, h + n3.a*500.0 + (nM.a - 0.5)*260.0));
          if (rockM > 0.002) {
            vec4 rk = vec4(n3.a*0.5 + n2.r*0.5, 0.5, 0.5, n2.a), rk2 = vec4(0.5);
            float rn = 1.0 - smoothstep(2500.0, 6500.0, dist); // cliff detail only where it resolves
            if (rn > 0.0) {
              vec2 ax = abs(vN.x) > abs(vN.z) ? vWp.zy : vWp.xy; vec2 ruv = ax*vec2(1.0, 0.6)/64.0;
              vec2 rg = fwidth(vWp.xz) + fwidth(vWp.yy); float lod = log2(max(max(rg.x, rg.y)*4.0, 1.0));
              rk = mix(rk, textureLod(uNoise, ruv, lod)*0.45 + textureLod(uNoise, ruv.yx*0.137 + n2.r*0.09, max(lod - 2.8, 0.0))*0.55, rn);
              rk2 = mix(rk2, textureLod(uNoise, ruv*5.3, lod + 2.4), rn);
            }
            float strat = 0.5 + 0.5*sin(h*0.043 + n2.r*9.0 + rk.r*3.0)*(1.0 - smoothstep(4000.0, 11000.0, dist)*0.8);
            vec3 rock = mix(vec3(0.105, 0.098, 0.092), vec3(0.265, 0.235, 0.20), rk.r*0.6 + strat*0.4);
            rock = mix(rock, vec3(0.20, 0.135, 0.085), smoothstep(0.55, 0.8, n3.r + (strat - 0.5)*0.3)*0.55);
            rock *= 0.45 + 0.65*rk2.r + 0.35*rk.a;
            rock = mix(rock, col, smoothstep(0.62, 0.8, N.y)*0.35*(1.0 - smoothstep(1300.0, 1800.0, h)));
            N = normalize(N + vec3(rk.g - 0.5, (rk.b - 0.5)*0.7, rk.g - 0.5)*0.9*rockM);
            col = mix(col, rock, rockM);
          }
          float sandM = 1.0 - smoothstep(0.518, 0.552, shore + (n2.r - 0.5)*0.03 + (n1.r - 0.5)*0.008);
          vec3 sand = vec3(0.47, 0.40, 0.275)*(0.78 + 0.3*n1.r + 0.2*n0.a);
          float wet = 1.0 - smoothstep(0.5, 0.512 + 0.004*sin(uTime*0.85 + n2.a*12.0), shore);
          col = mix(col, sand*mix(1.0, 0.42, wet), sandM);
          float snowN = (h - 1850.0 + n3.r*650.0 + n2.r*260.0 + (nM.r - 0.5)*160.0)/220.0;
          float snowM = smoothstep(0.0, 1.0, snowN)*(1.0 - smoothstep(0.34, 0.5, steep + (n1.r - 0.5)*0.12));
          col = mix(col, vec3(0.84, 0.88, 0.94)*(0.92 + 0.1*n1.a), snowM);
          N = normalize(mix(N, vN + vec3(bump.x, 0.0, bump.y)*0.35, snowM*0.7));
          float ndl = max(dot(N, uSunDir), 0.0);
          float cav = mix(1.0, 0.55 + 0.75*nM.r, 0.6)*mix(1.0, 0.72, fm);
          vec3 amb = mix(uAmbGround, uAmbSky, N.y*0.5 + 0.5)*(0.5 + 0.5*cs)*cav;
          vec3 bounce = uSunColor*0.035*max(uSunDir.y, 0.0)*(1.0 - N.y);
          vec3 light = uSunColor*ndl*sunVis + amb + bounce;
          vec3 H = normalize(uSunDir - rd);
          float sheen = pow(max(dot(N, H), 0.0), mix(18.0, 60.0, snowM))*(snowM*0.35 + wet*sandM*0.9 + 0.03);
          col = col*light + uSunColor*sunVis*sheen*0.35;
        }
        col = atmoFog(col, rd, dist, cameraPosition.y);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/** Procedurally painted foliage atlas: 4 species. Top row = side view, bottom row = seen from above. */
function foliageAtlas() {
  const C = 256, W = C * 4, Hh = C * 2, c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const x = c.getContext('2d', { willReadFrequently: true })!; let sd = 4711;
  const R = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
  const leaf = (px: number, py: number, r: number, l: number, warm: number) => {
    const a = R() * 6.28; x.fillStyle = `rgb(${(26 + warm * 26) * l | 0},${(50 + warm * 10) * l | 0},${(17 + warm * 2) * l | 0})`;
    x.beginPath(); x.ellipse(px, py, r, r * 0.55, a, 0, 6.283); x.fill();
  };
  for (let s = 0; s < 2; s++) { // conifers: drooping whorls painted back to front
    x.save(); x.beginPath(); x.rect(s * C, 0, C, C); x.clip();
    const cx = s * C + C / 2; x.fillStyle = '#2a1d13'; x.fillRect(cx - 4, C * 0.72, 8, C * 0.28);
    const tiers = s ? 15 : 19, w0 = s ? 0.40 : 0.33;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1), y0 = C * (0.93 - 0.88 * f), hw = C * w0 * Math.pow(1 - f, 0.85) + 5;
      for (let k = 0; k < 26; k++) {
        const u = (R() * 2 - 1), len = hw * (0.72 + R() * 0.36), ex = cx + u * len, dy = Math.abs(u) * hw * 0.42;
        const n = 7; for (let q = 0; q <= n; q++) { const v = q / n; leaf(cx + (ex - cx) * v + (R() - 0.5) * 5, y0 + dy * v * v + (R() - 0.5) * 7 - 3, 3 + R() * 3.2, (0.35 + 0.75 * v * v + 0.35 * f) * (0.75 + R() * 0.5), R() * 0.35); }
      }
    }
    x.restore();
  }
  for (let s = 2; s < 4; s++) { // broadleaf: clustered crown blobs, dark interior, bright rim
    x.save(); x.beginPath(); x.rect(s * C, 0, C, C); x.clip();
    const cx = s * C + C / 2; x.strokeStyle = '#33261a'; x.lineCap = 'round';
    x.lineWidth = 11; x.beginPath(); x.moveTo(cx, C); x.lineTo(cx, C * 0.5); x.stroke();
    x.lineWidth = 5; for (const [dx, dy] of [[-50, 0.42], [46, 0.4], [-22, 0.3], [28, 0.28]]) { x.beginPath(); x.moveTo(cx, C * 0.72); x.lineTo(cx + dx, C * dy); x.stroke(); }
    const blobs: number[][] = []; for (let b = 0; b < 17; b++) { const a = R() * 6.28, d = Math.sqrt(R()); blobs.push([cx + Math.cos(a) * d * C * 0.31, C * 0.42 + Math.sin(a) * d * C * (s === 2 ? 0.25 : 0.29), C * (0.09 + R() * 0.075)]); }
    blobs.sort((a, b) => b[1] - a[1]);
    for (const [bx, by, br] of blobs) for (let k = 0; k < 230; k++) { const a = R() * 6.28, d = Math.sqrt(R()) * br, lx = Math.cos(a) * d, ly = Math.sin(a) * d; const top = 0.5 - ly / br * 0.5; leaf(bx + lx, by + ly, 2.2 + R() * 2.8, (0.38 + 0.85 * top) * (0.78 + R() * 0.45) * (1.12 - by / C * 0.55), R() * 0.6 + (s === 3 ? 0.35 : 0)); }
    x.restore();
  }
  for (let s = 0; s < 4; s++) { // tops
    const cx = s * C + C / 2, cy = C * 1.5; x.save(); x.beginPath(); x.rect(s * C, C, C, C); x.clip();
    if (s < 2) for (let k = 0; k < 2600; k++) { const br = Math.floor(R() * 17), a = br / 17 * 6.28 + (R() - 0.5) * 0.26, d = Math.pow(R(), 0.7) * C * (0.34 + 0.06 * Math.sin(br * 2.4)); leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2.4 + R() * 3, (0.55 + 0.6 * (1 - d / C)) * (0.6 + R() * 0.7), R() * 0.3); }
    else for (let b = 0; b < 22; b++) { const a = R() * 6.28, d = Math.sqrt(R()) * C * 0.29, bx = cx + Math.cos(a) * d, by = cy + Math.sin(a) * d, br = C * (0.07 + R() * 0.07); for (let k = 0; k < 190; k++) { const q = R() * 6.28, e = Math.sqrt(R()) * br; leaf(bx + Math.cos(q) * e, by + Math.sin(q) * e, 2.2 + R() * 2.8, (1.35 - 0.8 * e / br) * (0.7 + R() * 0.45), R() * 0.6 + (s === 3 ? 0.35 : 0)); } }
    x.restore();
  }
  const im = x.getImageData(0, 0, W, Hh), d = im.data;
  for (let i = 0; i < W * Hh; i++) if (d[i * 4 + 3] < 40) { d[i * 4] = 24; d[i * 4 + 1] = 44; d[i * 4 + 2] = 16; }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), W, Hh, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 2; t.needsUpdate = true;
  return t;
}

function treeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: atmoUniforms({ tLeaf: { value: foliageAtlas() } }), side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${ATMO_GLSL}
      attribute vec4 aInst; attribute vec2 aSeed;
      varying vec3 vL; varying vec3 vA; varying vec3 vWp; varying vec2 vUv; varying vec3 vNn; varying float vF;
      void main(){
        float seed = fract(aSeed.x), sh = floor(aSeed.x)/15.0, sp = aSeed.y; bool con = sp < 1.5;
        float a = seed*6.2831, c = cos(a), s = sin(a);
        vec2 dim = con ? vec2(9.5, 19.0) : vec2(15.0, 14.0);
        vec3 p = position*vec3(dim.x, dim.y, dim.x)*aInst.w; p.y *= 0.82 + 0.42*fract(seed*7.31);
        p.xz = vec2(c*p.x - s*p.z, s*p.x + c*p.z);
        vec3 n = normal; if (normal.y < -0.5) n = vec3(0.0, 0.0, 1.0); n.xz = vec2(c*n.x - s*n.z, s*n.x + c*n.z);
        if (normal.y < -0.5) { vec3 c0 = (modelMatrix*vec4(aInst.xyz, 1.0)).xyz; vec2 tc = normalize(cameraPosition.xz - c0.xz + 1e-3); float hw = position.x*dim.x*aInst.w*(fract(seed*91.0) > 0.5 ? 1.0 : -1.0); p.xz = vec2(tc.y, -tc.x)*hw; n = vec3(tc.x, 0.0, tc.y); }
        float bend = position.y*position.y; p.xz += vec2(sin(uTime*1.7 + aInst.x*0.05), cos(uTime*1.3 + aInst.z*0.06))*bend*0.35;
        vec4 wp = modelMatrix*vec4(p + aInst.xyz, 1.0); vWp = wp.xyz;
        vec3 vd = normalize(cameraPosition - wp.xyz);
        vF = smoothstep(0.08, 0.32, abs(dot(vd, n))); // cards seen edge-on dissolve
        vNn = normalize(vec3(p.x, (position.y - 0.35)*dim.y*0.7, p.z) + vec3(0.0, 1.5, 0.0));
        float cs = cloudShadow(wp.xyz);
        vec3 tint = mix(vec3(0.62, 0.70, 0.62), vec3(1.12, 0.86, 0.60), fract(seed*13.7))*(con ? 0.92 : 1.1);
        vL = uSunColor*sh*cs*tint; vA = uAmbSky*(0.55 + 0.45*cs)*tint;
        vUv = vec2((uv.x + sp)*0.25, uv.y);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      ${ATMO_GLSL}
      uniform sampler2D tLeaf; varying vec3 vL; varying vec3 vA; varying vec3 vWp; varying vec2 vUv; varying vec3 vNn; varying float vF;
      void main(){
        vec4 t = texture2D(tLeaf, vUv);
        vec3 rdv = vWp - cameraPosition; float d = length(rdv); vec3 rd = rdv/d;
        if (t.a*(1.0 + min(d*0.0009, 1.4)) < 0.5 + 0.45*(1.0 - vF)) discard;
        vec3 alb = t.rgb*t.rgb*1.15;
        float nl = dot(normalize(vNn), uSunDir);
        float diff = max(nl*0.72 + 0.28, 0.0) + pow(max(dot(rd, uSunDir), 0.0), 4.0)*0.5; // wrap + leaf translucency
        vec3 c = alb*(vL*diff + vA*(0.55 + 0.45*vNn.y))*1.7;
        gl_FragColor = vec4(atmoFog(c, rd, d, cameraPosition.y), 1.0); }`,
  });
}
function houseMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: atmoUniforms(),
    vertexShader: /* glsl */`
      ${ATMO_GLSL}
      attribute vec4 aInst; attribute vec2 aSeed; varying vec3 vWp; varying vec3 vC; varying vec3 vP; varying vec3 vNn; varying float vS; varying vec3 vR;
      void main(){
        float seed = fract(aSeed.x), sh = floor(aSeed.x)/15.0; float tall = step(0.72, aSeed.y)*step(0.5, fract(seed*31.0));
        float a = floor(seed*4.0)*1.5708 + 0.12, c = cos(a), s = sin(a);
        vec3 dim = tall > 0.5 ? vec3(17.0, 24.0 + 30.0*fract(seed*17.0), 15.0) : vec3(9.0 + 6.0*fract(seed*9.0), 7.5, 8.0);
        vec3 p = position; if (tall > 0.5 && p.y > 0.61) { p.y = 0.62; } vP = p*dim; p *= dim*aInst.w; p.xz = vec2(c*p.x - s*p.z, s*p.x + c*p.z);
        vec3 n = normal; if (tall > 0.5 && uv.x > 0.5) n = vec3(0.0, 1.0, 0.0); vR = n; n.xz = vec2(c*n.x - s*n.z, s*n.x + c*n.z); vNn = n;
        vec4 wp = modelMatrix*vec4(p + aInst.xyz, 1.0); vWp = wp.xyz; vS = sh*cloudShadow(wp.xyz);
        float r = fract(seed*53.0); vec3 wall = mix(vec3(0.52, 0.48, 0.41), vec3(0.60, 0.57, 0.53), r); vec3 roof = r < 0.55 ? vec3(0.27, 0.09, 0.05) : vec3(0.12, 0.12, 0.135);
        vC = uv.x > 0.5 ? (tall > 0.5 ? vec3(0.22) : roof) : wall; vS = uv.x > 0.5 ? vS + 2.0 : vS;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      ${ATMO_GLSL}
      uniform float uDayK; varying vec3 vWp; varying vec3 vC; varying vec3 vP; varying vec3 vNn; varying float vS; varying vec3 vR;
      void main(){ bool roof = vS > 1.5; float sv = roof ? vS - 2.0 : vS; vec3 c = vC; vec3 e = vec3(0.0);
        vec3 rdv = vWp - cameraPosition; float d = length(rdv);
        if (!roof) { vec2 q = vec2(abs(vR.x) > 0.5 ? vP.z : vP.x, vP.y)/vec2(2.6, 3.0); vec2 f = abs(fract(q) - 0.5); float w = step(f.x, 0.24)*step(f.y, 0.27)*clamp(1.4 - d/1800.0, 0.0, 1.0);
          float on = step(0.45, fract(sin(dot(floor(q), vec2(12.9, 78.2)) + vP.x)*4375.5)); c = mix(c, vec3(0.05, 0.065, 0.08), w); e = vec3(1.0, 0.62, 0.25)*w*on*(1.0 - uDayK)*1.6; }
        c = c*(uSunColor*max(dot(vNn, uSunDir), 0.0)*sv + mix(uAmbGround, uAmbSky, vNn.y*0.5 + 0.5)) + e;
        gl_FragColor = vec4(atmoFog(c, rdv/d, d, cameraPosition.y), 1.0); }`,
  });
}

function buildTreeGeos() {
  const mk = (verts: number, tops: number[]) => {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    const quad = (P: number[][], n: number[], t: number[][]) => { const b = pos.length / 3; P.forEach((p, i) => { pos.push(...p); nor.push(...n); uv.push(...t[i]); }); idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); };
    for (const [i, y] of tops.entries()) { const s = [0.46, 0.33][i] ?? 0.3; quad([[-s, y, -s], [-s, y, s], [s, y, -s], [s, y, s]], [0, 1, 0], [[0.02, 0.51], [0.02, 0.99], [0.98, 0.51], [0.98, 0.99]]); }
    for (let k = 0; k < verts; k++) { const a = k * Math.PI / verts, c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5; quad([[-c, 0, -s], [c, 0, s], [-c, 1, -s], [c, 1, s]], [-Math.sin(a), 0, Math.cos(a)], [[0.01, 0.495], [0.99, 0.495], [0.01, 0.005], [0.99, 0.005]]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
  };
  const bill = () => { const g = mk(1, [0.5]), n = g.attributes.normal; for (let i = 4; i < 8; i++) n.setXYZ(i, 0, -1, 0); return g; };
  // house: walls + gable roof (uv.x = 1 marks roof)
  const P: number[] = [], Nn: number[] = [], T: number[] = [], w = 0.62;
  const tri = (a: number[], b: number[], c: number[], r: number) => { const u = new THREE.Vector3(...a as [number, number, number]), v = new THREE.Vector3(...b as [number, number, number]), q = new THREE.Vector3(...c as [number, number, number]); const n = v.clone().sub(u).cross(q.clone().sub(u)).normalize(); P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { Nn.push(n.x, n.y, n.z); T.push(r, 0); } };
  const qd = (a: number[], b: number[], c: number[], d: number[], r: number) => { tri(a, b, c, r); tri(a, c, d, r); };
  const h = 0.5; qd([-h, 0, h], [h, 0, h], [h, w, h], [-h, w, h], 0); qd([h, 0, -h], [-h, 0, -h], [-h, w, -h], [h, w, -h], 0); qd([h, 0, h], [h, 0, -h], [h, w, -h], [h, w, h], 0); qd([-h, 0, -h], [-h, 0, h], [-h, w, h], [-h, w, -h], 0);
  tri([h, w, h], [h, w, -h], [h, 1, 0], 0); tri([-h, w, -h], [-h, w, h], [-h, 1, 0], 0);
  qd([-h, w, h], [h, w, h], [h, 1, 0], [-h, 1, 0], 1); qd([h, w, -h], [-h, w, -h], [-h, 1, 0], [h, 1, 0], 1);
  const house = new THREE.BufferGeometry(); house.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); house.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); house.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
  return { hi: mk(3, [0.42, 0.68]), lo: bill(), house };
}

export class Terrain {
  group = new THREE.Group();
  nodes = new Map<string, Node>();
  mat: THREE.ShaderMaterial; data!: THREE.DataArrayTexture; free: number[] = []; N = 0;
  treeMat = treeMaterial();
  houseMat = houseMaterial();
  geos = buildTreeGeos();
  indexCache = new Map<number, THREE.BufferAttribute>();
  workers: Worker[] = [];
  pending = 0; nextId = 1; reqs = new Map<number, Node>();
  offX = 0; offZ = 0; frame = 0; wanted: Node[] = [];
  shown: Node[] = [];
  syncQueue: Node[] = [];
  stable = false; sun: number[];
  constructor(public gfx: Gfx, workers: Worker[], sun: THREE.Vector3, maxLayers = 256) {
    this.workers = workers; this.sun = [sun.x, sun.y, sun.z];
    this.N = gfx.terrainRes & ~1; this.mat = terrainMaterial(this.N);
    const V = this.N + 1, L = Math.min(maxLayers, gfx.viewRoots > 1 ? 720 : 480); this.data = new THREE.DataArrayTexture(new Uint8Array(V * V * 4 * L), V, V, L); this.data.minFilter = this.data.magFilter = THREE.LinearFilter; this.data.needsUpdate = true; this.mat.uniforms.uData.value = this.data;
    for (let i = L - 1; i >= 0; i--) this.free.push(i);
    for (const w of workers) {
      w.postMessage({ type: 'init', sun: this.sun });
      w.addEventListener('message', (e: MessageEvent) => { if (e.data.type === 'chunk') this.onChunk(e.data); });
    }
  }
  index(N: number) {
    let ib = this.indexCache.get(N);
    if (ib) return ib;
    const V = N + 1, idx: number[] = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * V + i, b = a + V, c = a + 1, d = b + 1;
      idx.push(a, b, c, c, b, d);
    }
    const base = V * V;
    const strip = (e: (i: number) => number, off: number) => {
      for (let i = 0; i < N; i++) {
        const a = e(i), b = e(i + 1), c = base + off + i, d = c + 1;
        idx.push(a, b, c, b, d, c, a, c, b, b, c, d);
      }
    };
    strip(i => i, 0); strip(i => N * V + i, V); strip(j => j * V, 2 * V); strip(j => j * V + N, 3 * V);
    ib = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    this.indexCache.set(N, ib);
    return ib;
  }
  node(level: number, ix: number, iz: number): Node {
    const key = level + '_' + ix + '_' + iz;
    let n = this.nodes.get(key);
    if (!n) {
      const size = ROOT / (1 << level);
      n = { key, level, ix, iz, size, cx: (ix + 0.5) * size, cz: (iz + 0.5) * size, state: 0, layer: -1, hiT: null, mesh: null, trees: [], last: 0, minY: 0, maxY: 0, kids: null, shown: false };
      this.nodes.set(key, n);
    }
    return n;
  }
  request(n: Node) {
    n.state = 1; n.layer = this.free.pop()!;
    const g = this.gfx;
    const treeLevel = g.treeDistance > 0 && g.treeDensity > 0 && (n.size <= 512 || (g.treeDistance > 1 && n.size <= 1024));
    const msg = { type: 'chunk', id: this.nextId++, cx: n.cx, cz: n.cz, size: n.size, N: this.N, trees: treeLevel ? g.treeDensity * (n.size <= 512 ? 1 : 0.4) : 0, spacing: 13 };
    this.reqs.set(msg.id, n);
    this.pending++;
    if (this.workers.length) this.workers[msg.id % this.workers.length].postMessage(msg);
    else this.syncQueue.push(Object.assign(n, { _msg: msg }) as any);
  }
  onChunk(d: any) {
    const n = this.reqs.get(d.id); this.reqs.delete(d.id); this.pending--;
    if (!n) return;
    const N = this.N >> 1, V = this.N + 1; (this.data.image.data as Uint8Array).set(d.tex, n.layer * V * V * 4); this.data.addLayerUpdate(n.layer); this.data.needsUpdate = true;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
    geo.setAttribute('aLoc', new THREE.BufferAttribute(d.loc, 2)); geo.setAttribute('aData', new THREE.BufferAttribute(d.col, 2, true));
    geo.setAttribute('aLayer', new THREE.BufferAttribute(new Int16Array(d.loc.length / 2).fill(n.layer), 1));
    geo.setIndex(this.index(N));
    const midY = (d.minY + d.maxY) / 2, rad = Math.sqrt(n.size * n.size * 0.5 + (d.maxY - d.minY) ** 2 * 0.25) + 20;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, midY, 0), rad);
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.matrixAutoUpdate = false; mesh.visible = false;
    n.mesh = mesh; n.minY = d.minY; n.maxY = d.maxY; n.state = 2;
    this.group.add(mesh);
    const addTrees = (arr: Float32Array, base: THREE.BufferGeometry, mat: THREE.Material) => {
      if (!arr.length) return null;
      const ig = new THREE.InstancedBufferGeometry();
      ig.setAttribute('position', base.attributes.position); ig.setAttribute('normal', base.attributes.normal); ig.setAttribute('uv', base.attributes.uv); ig.setIndex(base.index);
      const ib = new THREE.InstancedInterleavedBuffer(arr, 6);
      ig.setAttribute('aInst', new THREE.InterleavedBufferAttribute(ib, 4, 0));
      ig.setAttribute('aSeed', new THREE.InterleavedBufferAttribute(ib, 2, 4));
      ig.instanceCount = arr.length / 6;
      ig.boundingSphere = geo.boundingSphere;
      const tm = new THREE.Mesh(ig, mat);
      tm.matrixAutoUpdate = false; tm.visible = false;
      n.trees.push(tm); this.group.add(tm); return tm;
    };
    const hi = n.size <= 512;
    addTrees(d.con, this.geos.lo, this.treeMat);
    if (hi) { n.hiT = addTrees(d.con, this.geos.hi, this.treeMat); if (n.hiT) { const L = n.trees[0].geometry.attributes; n.hiT.geometry.setAttribute('aInst', L.aInst); n.hiT.geometry.setAttribute('aSeed', L.aSeed); } }
    addTrees(d.bro, this.geos.house, this.houseMat);
    this.place(n);
  }
  place(n: Node) {
    if (!n.mesh) return;
    n.mesh.position.set(n.cx - this.offX, 0, n.cz - this.offZ); n.mesh.updateMatrix(); n.mesh.matrixWorldNeedsUpdate = true;
    for (const t of n.trees) { t.position.copy(n.mesh.position); t.updateMatrix(); t.matrixWorldNeedsUpdate = true; }
  }
  shift(offX: number, offZ: number) {
    this.offX = offX; this.offZ = offZ;
    this.nodes.forEach(n => this.place(n));
  }
  dispose(n: Node) {
    if (n.layer >= 0) { this.free.push(n.layer); n.layer = -1; }
    if (n.mesh) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); }
    for (const t of n.trees) { this.group.remove(t); t.geometry.dispose(); }
    this.nodes.delete(n.key);
  }
  update(cam: THREE.Vector3, now: number) {
    this.frame++;
    if (this.syncQueue.length) { // no-worker fallback
      const n: any = this.syncQueue.shift();
      this.onChunk(buildChunk(n._msg, this.sun));
    }
    if (this.frame % 3 !== 1) return;
    const g = this.gfx;
    const wx = cam.x + this.offX, wz = cam.z + this.offZ, wy = cam.y;
    for (const n of this.shown) n.shown = false;
    const newShown: Node[] = [];
    this.wanted.length = 0;
    const K = g.lodFactor, minS = g.minChunk;
    const dist = (n: Node) => {
      const h = n.size / 2;
      const dx = Math.max(Math.abs(wx - n.cx) - h, 0), dz = Math.max(Math.abs(wz - n.cz) - h, 0);
      const dy = wy > n.maxY ? wy - n.maxY : wy < n.minY ? n.minY - wy : 0;
      return Math.sqrt(dx * dx + dz * dz + dy * dy);
    };
    const select = (n: Node) => {
      n.last = now;
      const d = dist(n);
      if (n.size > minS && d < n.size * K) {
        if (!n.kids) n.kids = [this.node(n.level + 1, n.ix * 2, n.iz * 2), this.node(n.level + 1, n.ix * 2 + 1, n.iz * 2), this.node(n.level + 1, n.ix * 2, n.iz * 2 + 1), this.node(n.level + 1, n.ix * 2 + 1, n.iz * 2 + 1)];
        let all = true;
        for (const k of n.kids) { k.last = now; if (k.state !== 2) { all = false; if (k.state === 0) { (k as any)._d = d; this.wanted.push(k); } } }
        if (all) { for (const k of n.kids) select(k); return; }
      }
      n.shown = true; newShown.push(n);
    };
    const rx = Math.floor(wx / ROOT), rz = Math.floor(wz / ROOT), R = g.viewRoots;
    let rootsReady = true;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const n = this.node(0, rx + i, rz + j);
      n.last = now;
      if (n.state === 2) select(n); else { rootsReady = false; if (n.state === 0) { (n as any)._d = 0; this.wanted.push(n); } }
    }
    for (const n of this.shown) if (!n.shown && n.mesh) { n.mesh.visible = false; for (const t of n.trees) t.visible = false; }
    for (const n of newShown) if (n.mesh) { n.mesh.visible = true; const near = n.hiT ? dist(n) < 420 : false; for (const t of n.trees) t.visible = true; if (n.hiT) { n.hiT.visible = near; n.trees[0].visible = !near; } }
    this.shown = newShown;
    // dispatch generation: coarse first, then nearest
    if (this.wanted.length) {
      this.wanted.sort((a: any, b: any) => (a.level - b.level) || (a._d - b._d));
      const maxP = Math.max(2, this.workers.length * 3);
      for (const n of this.wanted) { if (this.pending >= maxP || !this.free.length) break; if (n.state === 0) this.request(n); }
    }
    this.stable = rootsReady && this.wanted.length === 0 && this.pending === 0;
    if (this.frame % 90 === 1) {
      this.nodes.forEach(n => {
        if (n.state === 2 && now - n.last > 4 && !n.shown) {
          this.dispose(n);
        } else if (n.state === 0 && now - n.last > 4) this.nodes.delete(n.key);
      });
      // drop stale child links
      this.nodes.forEach(n => { if (n.kids && n.kids.some(k => this.nodes.get(k.key) !== k)) n.kids = null; });
    }
  }
  progress() { return this.stable ? 1 : Math.min(0.95, this.shown.length / 40); }
  destroy() { this.nodes.forEach(n => this.dispose(n)); this.mat.dispose(); this.data.dispose(); this.treeMat.dispose(); this.houseMat.dispose(); }
}
