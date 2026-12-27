import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms, CLOUD_BASE, CLOUD_TOP, WEATHER_SCALE } from './atmosphere';
import type { Gfx } from './settings';

const VS = /* glsl */`
uniform mat4 uInvVP; varying vec2 vUv; varying vec3 vRd;
void main(){ vUv = position.xy*0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0);
  vec4 w = uInvVP*vec4(position.xy, 1.0, 1.0); vRd = w.xyz/w.w; }`;

const DEPTH_GLSL = /* glsl */`
uniform sampler2D tDepth; uniform float uNear; uniform float uFar; uniform vec3 uCamFwd;
// returns ray distance; 0 = near pass (cockpit); 1e9 = sky
float sceneDistance(float d, vec3 rd){
  if (d < 0.05) return 0.0;
  float zn = (d - 0.05)/0.95;
  if (zn > 0.999995) return 1.0e9;
  float ndc = zn*2.0 - 1.0;
  float vz = 2.0*uNear*uFar/(uFar + uNear - ndc*(uFar - uNear));
  return vz/max(dot(rd, uCamFwd), 0.05);
}`;

const CLOUD_FS = /* glsl */`
precision highp sampler3D;
${ATMO_GLSL}
${DEPTH_GLSL}
uniform sampler3D uNoise3; uniform vec3 uCamPos; uniform vec3 uWOff; uniform vec3 uWind; uniform vec2 uHist; uniform vec2 uOfs;
uniform vec3 uRd0; uniform vec3 uRdX; uniform vec3 uRdY; uniform float uSeed;
const float BASE = ${CLOUD_BASE.toFixed(1)}; const float TOP = ${CLOUD_TOP.toFixed(1)}; const float MAXD = 48000.0;
// returns < 0 where the column is guaranteed empty, so the march can leap
float density(vec3 p, float detail, out float hf){
  hf = (p.y - BASE)/(TOP - BASE);
  if (hf < 0.0 || hf > 1.0) return -1.0;
  vec2 wp = p.xz + uWOff.xz;
  vec4 w = texture2D(uWeather, wp/${WEATHER_SCALE.toFixed(1)});
  float cov = smoothstep(uCovT - 0.06, uCovT + 0.24, w.r + (w.b - 0.5)*0.24);
  if (cov <= 0.0) return -1.0;
  float topH = 0.2 + 0.8*pow(w.g, 1.3)*cov;           // flat fair-weather cumulus up to towering congestus
  if (hf > topH) return -1.0;
  float rel = hf/topH;
  float prof = smoothstep(0.0, 0.10, rel)*(1.0 - smoothstep(0.5, 1.0, rel));
  vec3 q = vec3(wp.x, p.y*1.25, wp.y)/4096.0 + uWind;
  vec4 n = texture(uNoise3, q);
  float shape = n.r*0.86 + n.g*0.24;
  float low = texture(uNoise3, q*vec3(2.3, 2.0, 2.3) + 0.37).r;
  shape = shape*0.62 + low*0.44;
  float d = (shape*(0.45 + 0.85*prof) - (0.86 - cov*0.50))/0.34;
  if (d <= 0.0) return 0.0;
  if (detail > 0.0) {
    vec3 cq = q*5.0 + uWind*2.0 + (n.gbr - 0.5)*0.35;  // curl-like domain warp
    float hi = texture(uNoise3, cq).g;
    float e = mix(hi, 1.0 - hi, smoothstep(0.0, 0.35, rel)); // wisps at the base, cauliflower on top
    float er = e*0.5;
    if (detail > 1.0) er += (1.0 - texture(uNoise3, cq*3.7).g)*0.16;
    d = (d - er)/(1.0 - er);
  }
  return clamp(d, 0.0, 1.0)*(0.55 + 0.75*rel);
}
float hgp(float mu, float g){ return (1.0 - g*g)/pow(1.0 + g*g - 2.0*g*mu, 1.5); }
void main(){
  vec2 uv = (floor(gl_FragCoord.xy)*2.0 + uOfs + 0.5)/uHist;
  vec3 rd = normalize(uRd0 + uRdX*uv.x + uRdY*uv.y);
  vec2 tx = 0.75/uHist;
  float dz = max(max(texture2D(tDepth, uv + tx).x, texture2D(tDepth, uv - tx).x), max(texture2D(tDepth, uv + vec2(tx.x, -tx.y)).x, texture2D(tDepth, uv + vec2(-tx.x, tx.y)).x));
  float sd = sceneDistance(dz, rd);
  vec4 res = vec4(0.0, 0.0, 1.0, 0.0);
  float tB = (BASE - uCamPos.y)/rd.y, tT = (TOP - uCamPos.y)/rd.y;
  float t0 = max(min(tB, tT), 0.0), t1 = min(max(tB, tT), min(sd, MAXD));
  if (t1 > t0 && sd > 0.0) {
    float jit = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uSeed);
    float mu = dot(rd, uSunDir);
    vec3 ph = vec3(min(hgp(mu, 0.78), 7.0)*0.8 + 0.25, hgp(mu, 0.38)*0.45, hgp(mu, -0.12)*0.24);
    float t = t0, T = 1.0, sunS = 0.0, ambS = 0.0, dAcc = 0.0;
    for (int i = 0; i < STEPS; i++) {
      float dt = clamp(t*GROW, MINSTEP, MAXSTEP);
      vec3 p = uCamPos + rd*(t + dt*jit);
      float hf; float den = density(p, t < 5000.0 ? DETAIL : 1.0, hf);
      if (den < 0.0) { t += max(dt, SKIP); if (t > t1) break; continue; }
      if (den > 0.003) {
        float od = 0.0, ls = 55.0, h2; vec3 lp = p;
        for (int j = 0; j < LSTEPS; j++) { lp += uSunDir*ls; od += max(density(lp, 0.0, h2), 0.0)*ls; ls *= LGROW; }
        float tau = (od + den*30.0)*0.03;
        // three-octave multiple-scattering approximation with sugar-powder darkening
        float powder = mix(1.0, 1.0 - 0.72*exp(-(den*90.0 + od*0.5)*0.045), clamp(0.65 - mu*0.5, 0.0, 1.0));
        float L = (ph.x*exp(-tau) + ph.y*exp(-tau*0.32) + ph.z*exp(-tau*0.09))*powder;
        float a = 1.0 - exp(-den*0.034*dt);
        sunS += T*a*L; ambS += T*a*(0.26 + 0.74*sqrt(hf))*(0.45 + 0.55*exp(-od*0.006));
        dAcc += T*a*min(t + dt*0.5, MAXD);
        T *= 1.0 - a;
        if (T < 0.012) { T = 0.0; break; }
        t += dt;
      } else t += dt*1.35;
      if (t > t1) break;
    }
    res = vec4(sunS, ambS, T, dAcc/MAXD);
  }
  gl_FragColor = res;
}`;

// Rebuilds the full cloud image from 1/4 of its pixels per frame using reprojected history.
const RESOLVE_FS = /* glsl */`
uniform sampler2D tTrace; uniform sampler2D tHist; uniform vec2 uHist; uniform vec2 uOfs; uniform float uReset;
uniform mat4 uPrevVP; uniform vec3 uCamDelta; uniform vec3 uRd0; uniform vec3 uRdX; uniform vec3 uRdY; varying vec2 vUv;
void main(){
  vec2 tr = uHist*0.5, px = floor(gl_FragCoord.xy);
  vec2 suv = (gl_FragCoord.xy - uOfs + 0.5 - 0.0)/uHist; // undo this frame's sub-pixel offset
  vec4 cur = texture2D(tTrace, suv);
  vec2 e = 1.0/tr; vec2 cuv = (floor(px*0.5) + 0.5)/tr;
  vec4 a = texture2D(tTrace, cuv), b = texture2D(tTrace, cuv + vec2(e.x, 0.0)), c = texture2D(tTrace, cuv - vec2(e.x, 0.0)), d = texture2D(tTrace, cuv + vec2(0.0, e.y)), f = texture2D(tTrace, cuv - vec2(0.0, e.y));
  vec4 mn = min(a, min(min(b, c), min(d, f))), mx = max(a, max(max(b, c), max(d, f)));
  float al = 1.0 - cur.b; float cd = al > 0.02 ? cur.a/al*48000.0 : 24000.0;
  vec3 rd = normalize(uRd0 + uRdX*vUv.x + uRdY*vUv.y);
  vec4 pc = uPrevVP*vec4(rd*cd + uCamDelta, 1.0); vec2 pu = pc.xy/pc.w*0.5 + 0.5;
  bool ok = pc.w > 0.0 && uReset < 0.5 && all(greaterThan(pu, vec2(0.0))) && all(lessThan(pu, vec2(1.0)));
  vec2 md = abs(mod(px, 2.0) - uOfs); float exact = 1.0 - min(md.x + md.y, 1.0);
  if (!ok) { gl_FragColor = cur; return; }
  vec4 h = texture2D(tHist, pu); vec4 pad = (mx - mn)*0.12 + vec4(0.004);
  h = clamp(h, mn - pad, mx + pad);
  float mv = length((pu - vUv)*uHist);
  gl_FragColor = mix(h, mix(cur, a, exact*0.7), mix(0.07, 0.2, exact) + min(mv*0.004, 0.12));
}`;

const COMPOSE_FS = /* glsl */`
${ATMO_GLSL}
${DEPTH_GLSL}
uniform sampler2D tScene; uniform sampler2D tCloud; uniform vec3 uCamPos; varying vec2 vUv; varying vec3 vRd;
void main(){
  vec3 rd = normalize(vRd); vec3 col = texture2D(tScene, vUv).rgb;
  #ifdef CLOUDS
  vec4 c = texture2D(tCloud, vUv); float a = 1.0 - c.b;
  if (a > 0.004) {
    float cd = c.a/a*48000.0, sd = sceneDistance(texture2D(tDepth, vUv).x, rd);
    float k = clamp((sd - cd*0.8)/(cd*0.3 + 25.0), 0.0, 1.0);
    vec3 cl = (uSunColor*c.r + (uAmbSky*1.35 + uAmbGround*0.7)*c.g)/a;
    col = mix(col, col*c.b + atmoFog(cl, rd, cd, uCamPos.y)*a, k);
  }
  #endif
  gl_FragColor = vec4(min(col, vec3(200.0)), 1.0);
}`;

const PREFILTER_FS = /* glsl */`
uniform sampler2D tComp; varying vec2 vUv; uniform vec2 uTexel;
void main(){
  vec3 c = texture2D(tComp, vUv + uTexel*vec2(-1.0, -1.0)).rgb + texture2D(tComp, vUv + uTexel*vec2(1.0, -1.0)).rgb
         + texture2D(tComp, vUv + uTexel*vec2(-1.0, 1.0)).rgb + texture2D(tComp, vUv + uTexel*vec2(1.0, 1.0)).rgb;
  c *= 0.25; float br = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c*clamp((br - 2.6)/3.0, 0.0, 1.0), vec3(40.0)), 1.0);
}`;
const RAYS_FS = /* glsl */`
uniform sampler2D tDepth; uniform sampler2D tCloud; uniform vec3 uSunScreen; uniform float uAspect; uniform float uSeed; varying vec2 vUv;
void main(){
  vec2 d = (uSunScreen.xy - vUv); float j = fract(52.98*fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))) + uSeed);
  float s = 0.0; float l = length(d*vec2(uAspect, 1.0)); d *= min(1.0, 0.9/max(l, 0.01))/14.0;
  for (int i = 0; i < 14; i++) { vec2 p = vUv + d*(float(i) + j); float v = step(0.9999, texture2D(tDepth, p).x);
    #ifdef CLOUDS
    v *= texture2D(tCloud, p).b;
    #endif
    s += v*(1.0 - float(i)*0.045); }
  gl_FragColor = vec4(vec3(s/10.0*exp(-l*1.7)), 1.0);
}`;
const DOWN_FS = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb*4.0;
  c += texture2D(tSrc, vUv + uTexel*vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1.0, -1.0)).rgb
     + texture2D(tSrc, vUv + uTexel*vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c/8.0, 1.0);
}`;
const UP_FS = /* glsl */`
uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv + uTexel*vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1.0, -1.0)).rgb
         + texture2D(tSrc, vUv + uTexel*vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c*0.25 + texture2D(tAdd, vUv).rgb, 1.0);
}`;

const FINAL_VS = /* glsl */`
uniform mat4 uInvVP; varying vec2 vUv; varying vec3 vRd; varying float vSunVis;
uniform sampler2D tDepth; uniform sampler2D tCloud; uniform vec3 uSunScreen;
void main(){ vUv = position.xy*0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0);
  vec4 w = uInvVP*vec4(position.xy, 1.0, 1.0); vRd = w.xyz/w.w;
  vSunVis = 0.0;
  #ifdef FLARE
  if (uSunScreen.z > 0.5) {
    vec2 su = uSunScreen.xy;
    float v = 0.0;
    for (int i = 0; i < 5; i++) {
      vec2 o = su + vec2(float(i == 1) - float(i == 2), float(i == 3) - float(i == 4))*0.006;
      float d = texture2D(tDepth, o).x;
      float vis = step(0.9999, (d - 0.05)/0.95);
      #ifdef CLOUDS
      vis *= texture2D(tCloud, o).b;
      #endif
      v += vis;
    }
    vec2 e = smoothstep(vec2(0.0), vec2(0.06), su)*smoothstep(vec2(0.0), vec2(0.06), 1.0 - su);
    vSunVis = v*0.2*e.x*e.y;
  }
  #endif
}`;
const FINAL_FS = /* glsl */`
${DEPTH_GLSL}
uniform sampler2D tComp; uniform sampler2D tRays; uniform vec3 uSunColor; uniform mat4 uPrevVP; uniform vec3 uCamDelta; uniform float uBlur; uniform float uRadial; uniform float uSelfR; uniform float uRays; uniform float uDayK;
varying vec2 vUv; varying vec3 vRd; varying float vSunVis;
uniform sampler2D tBloom; uniform float uExposure; uniform float uBloom; uniform vec3 uSunScreen; uniform float uAspect;
uniform float uBlackout; uniform float uRedout; uniform float uFlash; uniform float uFrame;
vec3 aces(vec3 x){ return clamp((x*(2.51*x + 0.03))/(x*(2.43*x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 rd = normalize(vRd);
  vec2 cuv = vUv - 0.5;
  float r2 = dot(cuv, cuv);
  vec3 col = texture2D(tComp, vUv).rgb;
  #ifdef MBLUR
  float sd0 = sceneDistance(texture2D(tDepth, vUv).x, rd);
  if (sd0 > uSelfR) {
    vec4 pc = uPrevVP*vec4(rd*min(sd0, 60000.0) + uCamDelta, 1.0);
    vec2 vel = pc.w > 0.0 ? (vUv - (pc.xy/pc.w*0.5 + 0.5))*uBlur : vec2(0.0);
    vel += cuv*r2*uRadial;
    float vl = length(vel); vel *= min(1.0, 0.045/max(vl, 1e-5));
    if (vl > 0.0012) {
      float jt = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; float w = 1.0;
      for (int i = 0; i < MBLUR; i++) {
        vec2 q = vUv + vel*((float(i) + 0.5 + jt)/float(MBLUR) - 0.5);
        float ok = step(uSelfR, sceneDistance(texture2D(tDepth, q).x, rd)); // keep own jet and cockpit crisp
        col += texture2D(tComp, q).rgb*ok; w += ok;
      }
      col /= w;
    }
  }
  #endif
  #ifdef CHROMA
  vec2 off = cuv*r2*0.006;
  col.r = mix(col.r, texture2D(tComp, vUv - off).r, 0.5);
  col.b = mix(col.b, texture2D(tComp, vUv + off).b, 0.5);
  #endif
  #ifdef BLOOM
  col += texture2D(tBloom, vUv).rgb*uBloom;
  #endif
  #ifdef RAYS
  if (uRays > 0.0) col += uSunColor*texture2D(tRays, vUv).r*uRays;
  #endif
  #ifdef FLARE
  if (vSunVis > 0.001) {
    vec2 sp = uSunScreen.xy - 0.5; vec2 asp = vec2(uAspect, 1.0);
    vec2 d0 = (cuv - sp)*asp; float l0 = length(d0);
    vec3 f = uSunColor*0.075/(1.0 + l0*l0*38.0);
    f += uSunColor*0.03*pow(max(1.0 - abs(l0 - 0.34)*9.0, 0.0), 2.0)*vec3(1.0, 0.8, 0.6);
    float ang = atan(d0.y, d0.x);
    f += uSunColor*0.025*pow(abs(sin(ang*3.0 + 0.4)), 24.0)/(1.0 + l0*14.0);
    for (int i = 0; i < 4; i++) {
      float k = -0.35 - float(i)*0.42; float sz = 0.035 + float(i)*0.022;
      float g = smoothstep(sz, sz*0.6, length((cuv - sp*k)*asp));
      f += g*vec3(0.035, 0.05, 0.065)*(1.0 + float(i)*0.25)*vec3(1.0 - float(i)*0.2, 0.8, 0.5 + float(i)*0.17);
    }
    col += f*vSunVis;
  }
  #endif
  col *= uExposure;
  col = aces(col);
  #ifdef GRADING
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.06 + 0.16*(1.0 - uDayK));
  col = col*col*(3.0 - 2.0*col)*0.42 + col*0.58;
  col *= vec3(1.02, 1.0, 0.975);
  #endif
  col = pow(max(col, 0.0), vec3(1.0/2.2));
  #ifdef VIGNETTE
  col *= 1.0 - r2*0.55;
  #endif
  float tunnel = smoothstep(0.75 - uBlackout*0.75, 1.15 - uBlackout*0.8, sqrt(r2)*1.6);
  col = mix(col, vec3(0.0), tunnel*step(0.001, uBlackout));
  col = mix(col, vec3(dot(col, vec3(0.33))), clamp(uBlackout*1.2, 0.0, 0.9));
  col = mix(col, vec3(0.5, 0.0, 0.0), min(uRedout*(0.05 + 1.9*smoothstep(0.06, 0.55, r2)), 0.62));
  col += vec3(1.0, 0.75, 0.5)*uFlash;
  #ifdef GRAIN
  float n = fract(sin(dot(gl_FragCoord.xy + uFrame*vec2(13.1, 7.7), vec2(12.9898, 78.233)))*43758.5453);
  col += (n - 0.5)*0.014;
  #endif
  gl_FragColor = vec4(col, 1.0);
}`;
const FXAA_FS = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uSharp; varying vec2 vUv;
void main(){
  vec3 nw = texture2D(tSrc, vUv + vec2(-1.0, -1.0)*uTexel).rgb, ne = texture2D(tSrc, vUv + vec2(1.0, -1.0)*uTexel).rgb;
  vec3 sw = texture2D(tSrc, vUv + vec2(-1.0, 1.0)*uTexel).rgb, se = texture2D(tSrc, vUv + vec2(1.0, 1.0)*uTexel).rgb;
  vec3 m = texture2D(tSrc, vUv).rgb;
  const vec3 L = vec3(0.299, 0.587, 0.114);
  float lnw = dot(nw, L), lne = dot(ne, L), lsw = dot(sw, L), lse = dot(se, L), lm = dot(m, L);
  float lmin = min(lm, min(min(lnw, lne), min(lsw, lse))), lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));
  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  float red = max((lnw + lne + lsw + lse)*0.03125, 0.0078125);
  float rmin = 1.0/(min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir*rmin, vec2(-8.0), vec2(8.0))*uTexel;
  vec3 a = 0.5*(texture2D(tSrc, vUv + dir*(1.0/3.0 - 0.5)).rgb + texture2D(tSrc, vUv + dir*(2.0/3.0 - 0.5)).rgb);
  vec3 b = a*0.5 + 0.25*(texture2D(tSrc, vUv + dir*-0.5).rgb + texture2D(tSrc, vUv + dir*0.5).rgb);
  float lb = dot(b, L);
  vec3 r = (lb < lmin || lb > lmax) ? a : b;
  r += clamp((m - (nw + ne + sw + se)*0.25)*uSharp, -0.06, 0.06);
  gl_FragColor = vec4(r, 1.0);
}`;

const CQ = [null,
  { s: 34, l: 2, min: 80, grow: 0.13, lg: 3.2, max: 420, skip: 620, d: 1 },
  { s: 48, l: 3, min: 55, grow: 0.09, lg: 2.4, max: 300, skip: 480, d: 2 },
  { s: 64, l: 4, min: 42, grow: 0.065, lg: 2.05, max: 230, skip: 400, d: 2 }];
const OFS = [[0, 0], [1, 1], [1, 0], [0, 1]];

export class Post {
  sceneRT!: THREE.WebGLRenderTarget; compRT!: THREE.WebGLRenderTarget; traceRT: THREE.WebGLRenderTarget | null = null; hist: THREE.WebGLRenderTarget[] = []; raysRT: THREE.WebGLRenderTarget | null = null; ldrRT: THREE.WebGLRenderTarget | null = null;
  bloomRTs: THREE.WebGLRenderTarget[] = [];
  tri: THREE.Mesh; cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); scene = new THREE.Scene();
  m: Record<string, THREE.ShaderMaterial> = {};
  shared: Record<string, { value: any }>;
  w = 1; h = 1; hdr: boolean; small: boolean; frame = 0; reset = true; radial = 0; selfR = 0;
  prevPos = new THREE.Vector3(); prevVP = new THREE.Matrix4();
  constructor(public renderer: THREE.WebGLRenderer, public gfx: Gfx, noise3: THREE.Data3DTexture) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.tri = new THREE.Mesh(geo); this.tri.frustumCulled = false; this.scene.add(this.tri); this.scene.matrixWorldAutoUpdate = false;
    this.small = renderer.extensions.has('EXT_color_buffer_float');
    this.hdr = this.small || renderer.extensions.has('EXT_color_buffer_half_float');
    const v3 = () => ({ value: new THREE.Vector3() });
    this.shared = atmoUniforms({
      uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uCamDelta: v3(), uRd0: v3(), uRdX: v3(), uRdY: v3(),
      tDepth: { value: null }, tScene: { value: null }, tCloud: { value: null }, tBloom: { value: null }, tComp: { value: null }, tRays: { value: null }, tTrace: { value: null }, tHist: { value: null },
      uNear: { value: 1 }, uFar: { value: 1 }, uCamFwd: v3(), uCamPos: v3(), uSeed: { value: 0 }, uHist: { value: new THREE.Vector2() }, uOfs: { value: new THREE.Vector2() }, uReset: { value: 1 },
      uNoise3: { value: noise3 }, uWOff: v3(), uWind: v3(), uExposure: { value: 0.7 }, uBloom: { value: 0.5 }, uSunScreen: v3(), uAspect: { value: 1 },
      uBlur: { value: 0 }, uRadial: { value: 0 }, uSelfR: { value: 0 }, uRays: { value: 0 },
      uBlackout: { value: 0 }, uRedout: { value: 0 }, uFlash: { value: 0 }, uFrame: { value: 0 },
    });
    this.buildMaterials();
  }
  mk(fs: string, extra: Record<string, { value: any }> = {}, defines: Record<string, any> = {}, vs = VS) {
    return new THREE.ShaderMaterial({ uniforms: { ...this.shared, ...extra }, vertexShader: vs, fragmentShader: fs, defines, depthTest: false, depthWrite: false });
  }
  buildMaterials() {
    const g = this.gfx, tx = () => ({ value: new THREE.Vector2() });
    for (const k in this.m) this.m[k].dispose();
    this.m = {};
    const D: Record<string, any> = {}; if (g.cloudQuality > 0) D.CLOUDS = 1;
    const q = CQ[g.cloudQuality];
    if (q) {
      this.m.cloud = this.mk(CLOUD_FS, {}, { STEPS: q.s, LSTEPS: q.l, MINSTEP: q.min.toFixed(1), GROW: q.grow.toFixed(3), LGROW: q.lg.toFixed(2), MAXSTEP: q.max.toFixed(1), SKIP: q.skip.toFixed(1), DETAIL: q.d.toFixed(1) });
      this.m.resolve = this.mk(RESOLVE_FS);
    }
    this.m.compose = this.mk(COMPOSE_FS, {}, D);
    this.m.pre = this.mk(PREFILTER_FS, { uTexel: tx() });
    this.m.rays = this.mk(RAYS_FS, {}, D);
    this.m.down = this.mk(DOWN_FS, { tSrc: { value: null }, uTexel: tx() });
    this.m.up = this.mk(UP_FS, { tSrc: { value: null }, tAdd: { value: null }, uTexel: tx() });
    const F = { ...D } as Record<string, any>;
    if (g.bloom > 0) F.BLOOM = 1; if (g.lensFlare) F.FLARE = 1; if (g.godRays) F.RAYS = 1; if (g.grain) F.GRAIN = 1; if (g.vignette) F.VIGNETTE = 1; if (g.chroma) F.CHROMA = 1; if (g.grading) F.GRADING = 1;
    if (g.motionBlur > 0) F.MBLUR = g.motionBlur > 1 ? 9 : 5;
    this.m.final = this.mk(FINAL_FS, {}, F, FINAL_VS);
    this.m.fxaa = this.mk(FXAA_FS, { tSrc: { value: null }, uTexel: tx(), uSharp: { value: 0.22 } });
    if (this.w > 1) this.setSize(this.w, this.h);
  }
  freeRTs() { for (const r of [this.sceneRT, this.compRT, this.traceRT, this.raysRT, this.ldrRT, ...this.hist, ...this.bloomRTs]) r?.dispose(); this.hist = []; this.bloomRTs = []; this.traceRT = this.raysRT = null; }
  setSize(w: number, h: number) {
    this.w = w; this.h = h; const g = this.gfx; this.freeRTs(); this.reset = true;
    const lin = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false, generateMipmaps: false } as const;
    const rgba = { ...lin, type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false };
    // R11F_G11F_B10F halves HDR bandwidth on tile-based mobile GPUs
    const rgb: any = this.small ? { ...lin, type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false } : rgba;
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { ...rgb, depthBuffer: true });
    const dt = this.sceneRT.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.compRT = new THREE.WebGLRenderTarget(w, h, rgb);
    if (g.cloudQuality > 0) {
      const tw = Math.max(32, Math.round(w * g.cloudRes / 2)), th = Math.max(18, Math.round(h * g.cloudRes / 2));
      this.traceRT = new THREE.WebGLRenderTarget(tw, th, rgba);
      this.hist = [new THREE.WebGLRenderTarget(tw * 2, th * 2, rgba), new THREE.WebGLRenderTarget(tw * 2, th * 2, rgba)];
      this.shared.uHist.value.set(tw * 2, th * 2);
    } else this.shared.tCloud.value = null;
    if (g.bloom > 0) {
      const levels = g.bloom > 1 ? 5 : 3; let bw = Math.max(32, w >> 2), bh = Math.max(18, h >> 2);
      for (let i = 0; i < levels; i++) { this.bloomRTs.push(new THREE.WebGLRenderTarget(bw, bh, rgb)); bw = Math.max(8, bw >> 1); bh = Math.max(4, bh >> 1); }
      for (let i = levels - 2; i >= 0; i--) this.bloomRTs.push(new THREE.WebGLRenderTarget(this.bloomRTs[i].width, this.bloomRTs[i].height, rgb));
    }
    if (g.godRays) this.raysRT = new THREE.WebGLRenderTarget(Math.max(32, w >> 2), Math.max(18, h >> 2), rgb);
    this.ldrRT = g.fxaa ? new THREE.WebGLRenderTarget(w, h, { ...lin, depthBuffer: false }) : null;
    const s = this.shared; s.tScene.value = this.sceneRT.texture; s.tDepth.value = dt; s.tComp.value = this.compRT.texture; s.tRays.value = this.raysRT ? this.raysRT.texture : null; s.uAspect.value = w / h;
  }
  pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) { this.tri.material = mat; this.renderer.setRenderTarget(target); this.renderer.render(this.scene, this.cam); }
  /** floating-origin shift: keep history valid */
  shift(dx: number, dz: number) { this.prevPos.x -= dx; this.prevPos.z -= dz; }
  render(camera: THREE.PerspectiveCamera, near: number, far: number, dt: number) {
    const s = this.shared, g = this.gfx, m = this.m; this.frame++;
    _m.copy(camera.matrixWorld).setPosition(0, 0, 0);
    s.uInvVP.value.copy(_m).multiply(camera.projectionMatrixInverse);
    const at = (x: number, y: number, o: THREE.Vector3) => o.set(x, y, 1).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(_m);
    at(-1, -1, s.uRd0.value); at(1, -1, s.uRdX.value).sub(s.uRd0.value); at(-1, 1, s.uRdY.value).sub(s.uRd0.value);
    s.uNear.value = near; s.uFar.value = far; camera.getWorldDirection(s.uCamFwd.value); s.uCamPos.value.copy(camera.position);
    s.uFrame.value = this.frame % 64; s.uSeed.value = (this.frame * 0.61803) % 1;
    s.uCamDelta.value.copy(camera.position).sub(this.prevPos); if (s.uCamDelta.value.lengthSq() > 250000) this.reset = true;
    s.uPrevVP.value.copy(this.prevVP); s.uReset.value = this.reset ? 1 : 0;
    s.uBlur.value = this.reset ? 0 : (g.motionBlur > 1 ? 0.75 : 0.5) * Math.min(1.4, 0.0167 / Math.max(dt, 0.004)); s.uRadial.value = g.motionBlur > 0 ? this.radial : 0; s.uSelfR.value = Math.max(this.selfR, 0.001);
    _v.copy(s.uSunDir.value).multiplyScalar(1e6).add(camera.position).project(camera);
    const fd = _v2.copy(s.uSunDir.value).dot(s.uCamFwd.value);
    s.uSunScreen.value.set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5, fd > 0.05 && Math.abs(_v.x) < 1 && Math.abs(_v.y) < 1 ? 1 : 0);
    if (this.traceRT && m.cloud) {
      const o = OFS[this.frame & 3]; s.uOfs.value.set(o[0], o[1]);
      this.pass(m.cloud, this.traceRT);
      s.tTrace.value = this.traceRT.texture; s.tHist.value = this.hist[this.frame & 1].texture;
      const dst = this.hist[(this.frame + 1) & 1]; this.pass(m.resolve, dst); s.tCloud.value = dst.texture;
    }
    this.pass(m.compose, this.compRT);
    if (g.bloom > 0 && this.bloomRTs.length) {
      const levels = g.bloom > 1 ? 5 : 3, B = this.bloomRTs;
      m.pre.uniforms.uTexel.value.set(1 / this.w, 1 / this.h); this.pass(m.pre, B[0]);
      for (let i = 1; i < levels; i++) { m.down.uniforms.tSrc.value = B[i - 1].texture; m.down.uniforms.uTexel.value.set(1 / B[i - 1].width, 1 / B[i - 1].height); this.pass(m.down, B[i]); }
      let src = B[levels - 1];
      for (let i = levels - 2, k = levels; i >= 0; i--, k++) { m.up.uniforms.tSrc.value = src.texture; m.up.uniforms.tAdd.value = B[i].texture; m.up.uniforms.uTexel.value.set(0.5 / src.width, 0.5 / src.height); this.pass(m.up, B[k]); src = B[k]; }
      s.tBloom.value = src.texture; s.uBloom.value = g.bloom > 1 ? 0.2 : 0.3;
    }
    s.uRays.value = 0;
    if (this.raysRT && fd > 0.1 && Math.abs(_v.x) < 2 && Math.abs(_v.y) < 2) { this.pass(m.rays, this.raysRT); s.uRays.value = (0.07 + 0.09 * Math.min(1, s.uSunDir.value.y * 2)) * Math.min(1, (fd - 0.1) * 2.2); }
    if (this.ldrRT) {
      this.pass(m.final, this.ldrRT);
      m.fxaa.uniforms.tSrc.value = this.ldrRT.texture; m.fxaa.uniforms.uTexel.value.set(1 / this.w, 1 / this.h); this.pass(m.fxaa, null);
    } else this.pass(m.final, null);
    this.prevPos.copy(camera.position); this.prevVP.multiplyMatrices(camera.projectionMatrix, _m.invert()); this.reset = false;
  }
  dispose() { this.freeRTs(); for (const k in this.m) this.m[k].dispose(); }
}
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
