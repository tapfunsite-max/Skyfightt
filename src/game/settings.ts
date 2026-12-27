export interface Gfx {
  preset: 'low' | 'medium' | 'high' | 'custom';
  renderScale: number; dynamicRes: boolean; fpsCap: number;
  terrainRes: number; lodFactor: number; viewRoots: number; minChunk: number;
  treeDensity: number; treeDistance: number;
  cloudQuality: number; cloudRes: number;
  shadows: number; textureRes: number; particles: number;
  bloom: number; fxaa: boolean; lensFlare: boolean; grain: boolean; vignette: boolean; chroma: boolean; grading: boolean; motionBlur: number; godRays: boolean;
  showFps: boolean;
}

export const PRESETS: Record<string, Gfx> = {
  low: {
    preset: 'low', renderScale: 0.7, dynamicRes: false, fpsCap: 60,
    terrainRes: 48, lodFactor: 1.5, viewRoots: 1, minChunk: 512,
    treeDensity: 0.35, treeDistance: 1,
    cloudQuality: 1, cloudRes: 0.4,
    shadows: 0, textureRes: 1024, particles: 0.5,
    bloom: 0, fxaa: true, lensFlare: false, grain: false, vignette: true, chroma: false, grading: true, motionBlur: 0, godRays: false, showFps: false,
  },
  medium: {
    preset: 'medium', renderScale: 0.85, dynamicRes: false, fpsCap: 60,
    terrainRes: 64, lodFactor: 1.8, viewRoots: 1, minChunk: 512,
    treeDensity: 0.6, treeDistance: 2,
    cloudQuality: 2, cloudRes: 0.5,
    shadows: 1, textureRes: 1024, particles: 1,
    bloom: 1, fxaa: true, lensFlare: true, grain: false, vignette: true, chroma: false, grading: true, motionBlur: 1, godRays: true, showFps: false,
  },
  high: {
    preset: 'high', renderScale: 1, dynamicRes: false, fpsCap: 60,
    terrainRes: 64, lodFactor: 2.2, viewRoots: 2, minChunk: 512,
    treeDensity: 1, treeDistance: 2,
    cloudQuality: 3, cloudRes: 0.65,
    shadows: 2, textureRes: 2048, particles: 1,
    bloom: 2, fxaa: true, lensFlare: true, grain: true, vignette: true, chroma: true, grading: true, motionBlur: 2, godRays: true, showFps: false,
  },
};

export const isMobile = () => typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.matchMedia('(pointer: coarse)').matches));

export function loadGfx(): Gfx {
  try {
    const s = localStorage.getItem('ss_gfx4');
    if (s) return { ...PRESETS.medium, ...JSON.parse(s) };
  } catch { /* ignore */ }
  return { ...(isMobile() ? PRESETS.medium : PRESETS.high) };
}
export function saveGfx(g: Gfx) { try { localStorage.setItem('ss_gfx4', JSON.stringify(g)); } catch { /* ignore */ } }

export interface Mission { time: 'day' | 'golden' | 'dusk'; clouds: number; difficulty: number; tutorial?: boolean; opId?: number; attract?: boolean; }

export const TIMES: Record<string, { elev: number; az: number; exposure: number }> = {
  day: { elev: 52, az: 140, exposure: 0.62 },
  golden: { elev: 16, az: 235, exposure: 0.56 },
  dusk: { elev: 5.5, az: 262, exposure: 0.74 },
};
