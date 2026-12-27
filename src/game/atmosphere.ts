import * as THREE from 'three';

export const CLOUD_BASE = 1700, CLOUD_TOP = 4300, WEATHER_SCALE = 65536;

/** Uniform objects shared (by reference) between every material in the game. */
export const U: Record<string, { value: any }> = {
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() },
  uSunColor: { value: new THREE.Vector3(3, 2.8, 2.5) },
  uSunE: { value: new THREE.Vector3(18, 18, 18) },
  uAmbSky: { value: new THREE.Vector3(0.25, 0.36, 0.6) },
  uAmbGround: { value: new THREE.Vector3(0.12, 0.11, 0.08) },
  uFogDensity: { value: 3.1e-5 },
  uViewDist: { value: 40000 },
  uTime: { value: 0 },
  uNoise: { value: null },
  uWaves: { value: null },
  uSkyLUT: { value: null },
  uOrg: { value: new THREE.Vector2() },
  uDayK: { value: 1 },
  uWeather: { value: null },
  uCloudOff: { value: new THREE.Vector2() },
  uCovT: { value: 0.5 },
};

export function setSun(elevDeg: number, azDeg: number) {
  const e = elevDeg * Math.PI / 180, a = azDeg * Math.PI / 180;
  const d = U.uSunDir.value as THREE.Vector3;
  d.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).normalize();
  const ms = 1 / (Math.max(d.y, 0) + 0.075);
  const low = Math.pow(1 - Math.max(d.y, 0), 6), tau = [0.091, 0.153 * (1 + 0.55 * low), 0.31];
  const S = 3.3;
  const c = tau.map(t => S * Math.exp(-t * ms * 0.8));
  U.uSunColor.value.set(c[0], c[1], c[2]);
  U.uSunE.value.set(S * 5.6, S * 5.6, S * 5.6);
  U.uDayK.value = Math.max(0, Math.min(1, (d.y - 0.03) * 5));
  const day = Math.min(1, d.y * 2.2 + 0.25);
  U.uAmbSky.value.set(0.2 * day + c[0] * 0.035, 0.31 * day + c[1] * 0.03, 0.52 * day + c[2] * 0.02);
  U.uAmbGround.value.set(c[0] * 0.05 * (d.y + 0.2), c[1] * 0.05 * (d.y + 0.2), c[2] * 0.045 * (d.y + 0.2));
}

/** The sky only depends on (sun angle, elevation) → bake it once, sample it everywhere (fog, water, clouds, IBL). */
export function bakeSkyLUT() {
  const W = 128, H = 64, d = new Uint16Array(W * H * 4), sy = Math.max((U.uSunDir.value as THREE.Vector3).y, 0), E = U.uSunE.value as THREE.Vector3;
  const tR = [0.046, 0.108, 0.265], tM = 0.03, g = 0.76, ms = 1 / (sy + 0.075), blue = [0.55, 0.75, 1.0], e = [E.x, E.y, E.z];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = i / (W - 1), v = j / (H - 1), mu = 1 - 2 * (1 - u) * (1 - u), y = v * v, mv = 1 / (y + 0.075);
    const pR = 0.0597 * (1 + mu * mu), pM = 0.0796 * (1 - g * g) / Math.pow(1 + g * g - 2 * g * mu, 1.5);
    for (let c = 0; c < 3; c++) { const tau = tR[c] + tM, ext = Math.exp(-tau * ms * (0.5 + 0.62 * Math.pow(1 - sy, 5)) * (c === 1 ? 1 + 0.5 * Math.pow(1 - sy, 6) : 1)), sc = 1 - Math.exp(-tau * mv); d[(j * W + i) * 4 + c] = THREE.DataUtils.toHalfFloat(e[c] * ((tR[c] * pR + tM * pM) / tau) * sc * ext + e[c] * 0.022 * sc * blue[c] * (0.35 + 0.65 * ext)); }
    d[(j * W + i) * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; U.uSkyLUT.value?.dispose(); U.uSkyLUT.value = t;
}

export const ATMO_GLSL = /* glsl */`
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSunE; uniform vec3 uAmbSky; uniform vec3 uAmbGround;
uniform float uFogDensity; uniform float uViewDist; uniform float uTime;
uniform sampler2D uNoise; uniform sampler2D uWeather; uniform vec2 uCloudOff; uniform float uCovT;
uniform sampler2D uSkyLUT;
vec3 atmoSky(vec3 rd){
  float mu = dot(rd, uSunDir);
  return textureLod(uSkyLUT, (vec2(1.0 - sqrt(max(0.5 - 0.5*mu, 0.0)), sqrt(max(rd.y, 0.0)))*vec2(127.0, 63.0) + 0.5)/vec2(128.0, 64.0), 0.0).rgb;
}
vec3 atmoFog(vec3 col, vec3 rd, float dist, float camY){
  float hf = 1.0/1900.0;
  float k = uFogDensity*exp(-max(camY, 0.0)*hf);
  float t = rd.y*hf*dist;
  float od = k*dist*(abs(t) > 0.002 ? (1.0 - exp(-t))/t : 1.0);
  vec3 T = exp(-od*vec3(0.62, 0.92, 1.4));
  T *= 1.0 - smoothstep(0.72*uViewDist, uViewDist, dist);
  vec3 hc = atmoSky(normalize(vec3(rd.x, 0.02 + max(rd.y, 0.0)*0.3, rd.z)));
  return col*T + hc*(1.0 - T);
}
float cloudShadow(vec3 wp){
  vec3 p = wp + uSunDir*((2700.0 - wp.y)/max(uSunDir.y, 0.2));
  vec4 w = texture2D(uWeather, (p.xz + uCloudOff)/${WEATHER_SCALE.toFixed(1)}); float c = w.r + (w.b - 0.5)*0.24;
  return 1.0 - smoothstep(uCovT + 0.02, uCovT + 0.17, c)*0.74;
}
`;

export function atmoUniforms(extra: Record<string, { value: any }> = {}) {
  return { ...U, ...extra };
}

/** Patch a built-in material so it gets the same aerial perspective as the custom shaders. */
export function patchFog<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh: any, r: any) => {
    if (prev) prev.call(m, sh, r);
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + ATMO_GLSL)
      .replace('#include <fog_fragment>', `{
        float fd = length(vViewPosition);
        vec3 frd = normalize((vec4(-vViewPosition, 0.0)*viewMatrix).xyz);
        gl_FragColor.rgb = atmoFog(gl_FragColor.rgb, frd, fd, cameraPosition.y);
      }`);
  };
  return m;
}

export function createSky() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: atmoUniforms({ uInvVP: { value: new THREE.Matrix4() } }),
    vertexShader: /* glsl */`
      uniform mat4 uInvVP; varying vec3 vRd;
      void main(){
        gl_Position = vec4(position.xy, 1.0, 1.0);
        vec4 w = uInvVP*vec4(position.xy, 1.0, 1.0);
        vRd = w.xyz/w.w;
      }`,
    fragmentShader: /* glsl */`
      ${ATMO_GLSL}
      varying vec3 vRd; uniform float uDayK;
      void main(){
        vec3 rd = normalize(vRd);
        vec3 c = atmoSky(rd);
        if (rd.y < 0.0) c = mix(c, c*vec3(0.62, 0.68, 0.78), smoothstep(0.0, -0.5, rd.y));
        float mu = dot(rd, uSunDir);
        if (rd.y > 0.015) { // high cirrus sheet, lit by the sun with forward scatter
          vec2 q = (cameraPosition.xz + uCloudOff*0.6 + rd.xz*(9500.0 - cameraPosition.y)/rd.y)/52000.0;
          vec2 wq = q + (texture2D(uNoise, q*0.7).ga - 0.5)*0.10;
          float a = texture2D(uNoise, wq*vec2(0.55, 1.5)).r*0.6 + texture2D(uNoise, wq*vec2(1.7, 5.2) + 0.3).a*0.28 + texture2D(uNoise, wq*vec2(5.0, 17.0)).r*0.12;
          float m = texture2D(uWeather, q*0.35 + 0.4).g;
          float ci = smoothstep(0.42, 0.8, a*(0.55 + 0.75*m))*smoothstep(0.015, 0.16, rd.y);
          float fw = 0.5 + 0.9*pow(max(mu, 0.0), 6.0) + 2.0*pow(max(mu, 0.0), 60.0);
          c = mix(c, uSunColor*0.42*fw + uAmbSky*0.9, ci*0.62);
        }
        if (uDayK < 0.6) { vec3 sp = floor(rd*260.0); float st = fract(sin(dot(sp, vec3(12.99, 78.23, 37.72)))*43758.5); c += vec3(0.7, 0.8, 1.0)*step(0.9985, st)*(0.6 - uDayK)*smoothstep(0.1, 0.5, rd.y)*0.8; }
        c += uSunColor*(pow(max(mu, 0.0), 420.0)*0.5 + pow(max(mu, 0.0), 40.0)*0.05)*(0.35 + 0.65*uDayK);
        float disc = smoothstep(0.99990, 0.99997, mu);
        c += uSunColor*(disc*55.0 + pow(max(mu, 0.0), 2500.0)*4.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.onBeforeRender = (_r, _s, cam: any) => {
    // view-projection without translation → direction per pixel
    const m = _m1.copy(cam.matrixWorld); m.setPosition(0, 0, 0);
    mat.uniforms.uInvVP.value.copy(m).multiply(cam.projectionMatrixInverse);
  };
  mesh.layers.enableAll();
  return mesh;
}
const _m1 = new THREE.Matrix4();

/** Environment map (IBL) rendered from the analytic sky. */
export function buildEnvMap(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    uniforms: atmoUniforms(), side: THREE.BackSide,
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `${ATMO_GLSL} varying vec3 vD; void main(){ vec3 rd = normalize(vD); vec3 c = atmoSky(rd);
      vec3 gnd = (uSunColor*max(uSunDir.y,0.0) + uAmbSky)*vec3(0.09,0.1,0.06);
      c = mix(c, mix(c*0.6, gnd, 0.75), smoothstep(0.02, -0.25, rd.y));
      c += uSunColor*pow(max(dot(rd,uSunDir),0.0), 900.0)*10.0;
      gl_FragColor = vec4(c,1.0); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), mat));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0, 1, 100);
  pm.dispose(); mat.dispose();
  return rt.texture;
}
