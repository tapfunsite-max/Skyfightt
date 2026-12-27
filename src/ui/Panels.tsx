import { useState } from 'react';
import { PRESETS } from '../game/settings';
import type { Gfx } from '../game/settings';
import type { ControlOpts } from '../game/input';

type Opt = { k: keyof Gfx; label: string; opts?: [string, number | boolean][]; range?: [number, number, number]; fmt?: (v: number) => string; note?: string };
const GROUPS: { title: string; items: Opt[] }[] = [
  { title: 'Rendering', items: [
    { k: 'renderScale', label: 'Render scale', range: [0.4, 1, 0.05], fmt: v => Math.round(v * 100) + '%' },
    { k: 'dynamicRes', label: 'Dynamic resolution', opts: [['Off', false], ['On', true]] },
    { k: 'fpsCap', label: 'Frame cap', opts: [['30', 30], ['60', 60], ['Max', 0]] },
    { k: 'shadows', label: 'Jet & cockpit shadows', opts: [['Off', 0], ['Low', 1], ['High', 2]] },
    { k: 'textureRes', label: 'Jet textures', opts: [['1K', 1024], ['2K', 2048]], note: 'next mission' },
    { k: 'particles', label: 'Particles', opts: [['Low', 0.5], ['High', 1]], note: 'next mission' },
  ] },
  { title: 'World', items: [
    { k: 'terrainRes', label: 'Terrain detail', opts: [['Low', 32], ['Med', 48], ['High', 64], ['Max', 96]], note: 'next mission' },
    { k: 'lodFactor', label: 'Terrain LOD range', range: [1.3, 2.6, 0.1], fmt: v => v.toFixed(1) + '×' },
    { k: 'viewRoots', label: 'View distance', opts: [['24 km', 1], ['40 km', 2]] },
    { k: 'treeDensity', label: 'Forest density', range: [0, 1, 0.05], fmt: v => Math.round(v * 100) + '%' },
    { k: 'treeDistance', label: 'Tree draw range', opts: [['Off', 0], ['Near', 1], ['Far', 2]] },
    { k: 'cloudQuality', label: 'Volumetric clouds', opts: [['Off', 0], ['Low', 1], ['Med', 2], ['High', 3]] },
    { k: 'cloudRes', label: 'Cloud resolution', opts: [['40%', 0.4], ['50%', 0.5], ['65%', 0.65], ['80%', 0.8]] },
  ] },
  { title: 'Post effects', items: [
    { k: 'motionBlur', label: 'Motion blur', opts: [['Off', 0], ['Low', 1], ['High', 2]] },
    { k: 'godRays', label: 'God rays', opts: [['Off', false], ['On', true]] },
    { k: 'bloom', label: 'Bloom', opts: [['Off', 0], ['Low', 1], ['High', 2]] },
    { k: 'fxaa', label: 'Anti-aliasing (FXAA)', opts: [['Off', false], ['On', true]] },
    { k: 'lensFlare', label: 'Lens flare', opts: [['Off', false], ['On', true]] },
    { k: 'grading', label: 'Filmic grading', opts: [['Off', false], ['On', true]] },
    { k: 'vignette', label: 'Vignette', opts: [['Off', false], ['On', true]] },
    { k: 'chroma', label: 'Chromatic aberration', opts: [['Off', false], ['On', true]] },
    { k: 'grain', label: 'Film grain', opts: [['Off', false], ['On', true]] },
    { k: 'showFps', label: 'FPS counter', opts: [['Off', false], ['On', true]] },
  ] },
];

export function Seg<T extends string | number | boolean>({ value, opts, onChange }: { value: T; opts: [string, T][]; onChange: (v: T) => void }) {
  return (
    <div className="flex shrink-0 overflow-hidden rounded-md border border-white/15">
      {opts.map(([l, v]) => (
        <button key={l} onClick={() => onChange(v)} className={`whitespace-nowrap px-2.5 py-1 text-[11px] font-semibold tracking-wide transition-colors ${value === v ? 'bg-sky-400 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}>{l}</button>
      ))}
    </div>
  );
}

export function GfxPanel({ gfx, setGfx, startOpen }: { gfx: Gfx; setGfx: (g: Gfx) => void; startOpen: boolean }) {
  const set = (k: keyof Gfx, v: any) => setGfx({ ...gfx, [k]: v, preset: 'custom' });
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] uppercase tracking-[0.2em] text-slate-400">Preset</span>
        <Seg value={gfx.preset} opts={[['LOW', 'low'], ['MEDIUM', 'medium'], ['HIGH', 'high']]} onChange={v => setGfx({ ...PRESETS[v as string], showFps: gfx.showFps })} />
        {gfx.preset === 'custom' && <span className="rounded bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">CUSTOM</span>}
        <button onClick={() => setOpen(o => !o)} className="ml-auto rounded-md border border-white/20 px-2.5 py-1 text-[10px] font-bold tracking-widest text-slate-200">{open ? 'HIDE ADVANCED ▴' : 'ADVANCED ▾'}</button>
      </div>
      {open && <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {GROUPS.map(gr => (
          <div key={gr.title}>
            <div className="mb-1.5 border-b border-white/10 pb-1 text-[10px] font-bold uppercase tracking-[0.25em] text-sky-300">{gr.title}</div>
            <div className="space-y-1.5">
              {gr.items.map(it => (
                <div key={it.k} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-[11px] leading-tight text-slate-300">{it.label}{it.note && <span className="ml-1 text-[9px] text-slate-500">({it.note})</span>}</span>
                  {it.opts ? <Seg value={gfx[it.k] as any} opts={it.opts as any} onChange={v => set(it.k, v)} /> : (
                    <div className="flex items-center gap-2">
                      <input type="range" min={it.range![0]} max={it.range![1]} step={it.range![2]} value={gfx[it.k] as number} onChange={e => set(it.k, parseFloat(e.target.value))} className="h-1 w-24 accent-sky-400" />
                      <span className="w-9 text-right text-[11px] tabular-nums text-slate-200">{it.fmt!(gfx[it.k] as number)}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>}
    </div>
  );
}

const KEYS_A = [['Mouse / WASD', 'Point where to fly'], ['Shift', 'Afterburner'], ['Ctrl', 'Air brake'], ['L-click / Space', 'Cannons'], ['R-click / F', 'Missile'], ['X', 'Flares'], ['T / R', 'Next / nearest target'], ['C', 'Cockpit view'], ['Q / E', 'Extra roll'], ['Esc', 'Pause']];
const KEYS_P = [['W / S', 'Pitch'], ['A / D', 'Roll'], ['Q / E', 'Rudder'], ['Shift / Ctrl', 'Throttle'], ['G', 'Afterburner'], ['B', 'Air brake'], ['Space', 'Cannons'], ['F', 'Missile'], ['X', 'Flares'], ['T / R', 'Target'], ['C', 'Cockpit view'], ['Esc', 'Pause']];
const KEYS_T = [['Left thumb', 'Steer'], ['GUN', 'Cannons (drag to fine-aim)'], ['MSL', 'Missile when SHOOT shows'], ['BOOST', 'Afterburner'], ['FLARE', 'Decoy missiles'], ['Drag screen', 'Look around']];

export function CtlPanel({ c, set, touch }: { c: ControlOpts; set: (c: ControlOpts) => void; touch: boolean }) {
  const row = (label: string, note: string, el: React.ReactNode) => <div className="flex items-center justify-between gap-3"><div className="min-w-0"><div className="text-[12px] font-semibold text-slate-100">{label}</div><div className="text-[10.5px] leading-tight text-slate-400">{note}</div></div>{el}</div>;
  return (
    <div className="space-y-2.5">
      {row('Flight model', c.assist ? 'Point and the jet banks, levels and avoids the ground' : 'Raw pitch, roll and rudder with full loops', <Seg value={c.assist} opts={[['Assisted', true], ['Pro', false]]} onChange={v => set({ ...c, assist: v })} />)}
      {row('Aim assist', 'Pulls your nose toward the gun solution', <Seg value={c.aimAssist} opts={[['Off', 0], ['Low', 1], ['Strong', 2]]} onChange={v => set({ ...c, aimAssist: v })} />)}
      {row('Auto cannon', 'Fires for you when the pipper is on target', <Seg value={c.autoGun} opts={[['Off', false], ['On', true]]} onChange={v => set({ ...c, autoGun: v })} />)}
      {row('Vertical axis', 'Swap up and down', <Seg value={c.invertY} opts={[['Normal', false], ['Inverted', true]]} onChange={v => set({ ...c, invertY: v })} />)}
      {row('Sensitivity', Math.round(c.sens * 100) + '%', <input aria-label="Sensitivity" type="range" min={0.5} max={1.8} step={0.05} value={c.sens} onChange={e => set({ ...c, sens: parseFloat(e.target.value) })} className="h-1 w-32 accent-sky-400" />)}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-white/10 pt-2 lg:grid-cols-3">{(touch ? KEYS_T : c.assist ? KEYS_A : KEYS_P).map(([k, d]) => <div key={k} className="text-[10.5px] text-slate-400"><b className="mr-1 rounded bg-white/10 px-1 py-0.5 font-mono text-slate-100">{k}</b>{d}</div>)}</div>
    </div>
  );
}

