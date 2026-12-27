import { buildChunk, genCloudNoise, genWeather, genDetailNoise, genWaves } from './terrainGen';

let sun = [0.5, 0.5, 0.5];
const ctx: any = self as any;
ctx.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') { sun = m.sun; }
  else if (m.type === 'chunk') {
    const r = buildChunk(m, sun);
    ctx.postMessage({ type: 'chunk', ...r }, [r.pos.buffer, r.loc.buffer, r.col.buffer, r.tex.buffer, r.con.buffer, r.bro.buffer]);
  } else if (m.type === 'noise') {
    const n3 = genCloudNoise(m.s3), w = genWeather(m.sw), d = genDetailNoise(m.sd), v = genWaves(m.sd);
    ctx.postMessage({ type: 'noise', n3, w, d, v });
  }
};
