import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Game } from './game/Game';
import type { UIState } from './game/Game';
import { Input, loadControls, saveControls } from './game/input';
import type { ControlOpts } from './game/input';
import { GameAudio } from './game/audio';
import { loadGfx, saveGfx, isMobile } from './game/settings';
import type { Gfx, Mission } from './game/settings';
import { OPS, CAMPAIGN_MINUTES } from './game/ops';
import type { OpDef } from './game/ops';
import { GfxPanel, CtlPanel } from './ui/Panels';
import hero from './assets/hero.jpg';

type Panel = 'campaign' | 'graphics' | 'controls';
const kindName = { air: 'AIR SUPERIORITY', strike: 'GROUND STRIKE', naval: 'FLEET ATTACK', escort: 'ESCORT', carrier: 'CARRIER OPS' };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const readBest = () => { try { return JSON.parse(localStorage.getItem('ss_ops') || '{}'); } catch { return {}; } };

export default function App() {
  const touchDev = useMemo(() => isMobile(), []);
  const [screen, setScreen] = useState<'menu' | 'game'>('menu');
  const [panel, setPanel] = useState<Panel>('campaign');
  const [ptab, setPtab] = useState<'controls' | 'graphics'>('controls');
  const [selected, setSelected] = useState<OpDef>(OPS[0]);
  const [gfx, setGfxState] = useState<Gfx>(() => loadGfx());
  const [ctl, setCtlState] = useState<ControlOpts>(() => loadControls(isMobile()));
  const [ui, setUi] = useState<UIState>({ phase: 'loading', progress: 0, allies: 10, enemies: 10, kills: 0, canTakeover: false, fps: 60, scale: 100, hp: 100 });
  const [paused, setPaused] = useState(false), [rot, setRot] = useState(false), [muted, setMuted] = useState(false), [err, setErr] = useState('');
  const [view, setView] = useState<'chase' | 'cockpit'>('chase'), [run, setRun] = useState(0), [best, setBest] = useState<Record<number, number>>(readBest);
  const glRef = useRef<HTMLCanvasElement>(null), hudRef = useRef<HTMLCanvasElement>(null), gameRef = useRef<Game | null>(null), missionRef = useRef<Mission>({ time: 'golden', clouds: 2, difficulty: 1, attract: true });
  const input = useMemo(() => new Input(), []), audio = useMemo(() => new GameAudio(), []); input.opts = ctl;
  const setGfx = useCallback((g: Gfx) => { setGfxState(g); saveGfx(g); gameRef.current?.applyGfx({ ...g }); }, []);
  const setCtl = useCallback((c: ControlOpts) => { setCtlState(c); saveControls(c); input.opts = c; const g = gameRef.current; if (g?.player) g.player.forward(g.aimDir); }, [input]);
  const releaseMouse = useCallback(() => { input.mouseFire = false; if (document.pointerLockElement) document.exitPointerLock(); }, [input]);
  const togglePause = useCallback((p: boolean) => { gameRef.current?.setPaused(p); setPaused(p); if (p) releaseMouse(); }, [releaseMouse]);
  const goFullscreen = useCallback(async () => { try { const el: any = document.documentElement; if (!document.fullscreenElement) await el.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* unsupported */ } try { await (window.screen.orientation as any)?.lock?.('landscape'); } catch { /* unsupported */ } }, []);
  const lockMouse = useCallback(() => { const g = gameRef.current; if (touchDev || document.pointerLockElement || !g || g.phase !== 'playing') return; try { const r: any = (document.getElementById('look') as any)?.requestPointerLock?.(); r?.catch?.(() => {}); } catch { /* unsupported */ } }, [touchDev]);

  useEffect(() => {
    const f = () => { setRot(touchDev && innerHeight > innerWidth); setTimeout(() => gameRef.current?.resize(), 60); };
    f(); addEventListener('resize', f); addEventListener('orientationchange', f); const cm = (e: Event) => e.preventDefault(); addEventListener('contextmenu', cm);
    return () => { removeEventListener('resize', f); removeEventListener('orientationchange', f); removeEventListener('contextmenu', cm); };
  }, [touchDev]);

  const start = useCallback((op?: OpDef, tutorial = false) => {
    audio.start(); if (touchDev) goFullscreen(); releaseMouse();
    missionRef.current = tutorial ? { time: 'day', clouds: 1, difficulty: 0, tutorial: true } : op ? { time: op.time, clouds: op.clouds, difficulty: op.difficulty, opId: op.id } : { time: 'golden', clouds: 2, difficulty: 0.82 };
    setErr(''); setPaused(false); setView('chase'); setRun(r => r + 1); setScreen('game');
  }, [audio, touchDev, goFullscreen, releaseMouse]);
  const quit = useCallback(() => { releaseMouse(); audio.idle(); setBest(readBest()); setPaused(false); setScreen('menu'); setRun(r => r + 1); }, [releaseMouse, audio]);

  useEffect(() => {
    if (!glRef.current || !hudRef.current) return;
    const menu = screen === 'menu'; if (menu) missionRef.current = { time: 'golden', clouds: 2, difficulty: 0.95, attract: true };
    setUi(u => ({ ...u, phase: 'loading', progress: 0, tut: undefined, op: undefined, cine: undefined, result: undefined })); setErr('');
    Object.assign(input.touch, { fire: false, boost: false, brake: false, active: false, x: 0, y: 0 }); input.edges.clear();
    const g = new Game(glRef.current, hudRef.current, { ...gfx }, missionRef.current, input, audio, setUi); gameRef.current = g; (window as any).__game = g;
    g.onLost = () => { setErr('Graphics memory was exhausted. Try Medium or Low.'); setUi(u => ({ ...u, phase: 'loading' })); };
    g.init().catch(e => { console.error(e); setErr(String(e?.message || e)); });
    const onVis = () => { if (document.hidden && !menu) togglePause(true); };
    const onLock = () => { if (!document.pointerLockElement && g.phase === 'playing' && !g.paused && !menu) togglePause(true); };
    const mm = (e: MouseEvent) => { if (!document.pointerLockElement || g.paused || g.phase !== 'playing') return; if (e.buttons & 4) { input.touch.looking = true; input.touch.lookX = Math.max(-1, Math.min(1, input.touch.lookX + e.movementX / 420)); input.touch.lookY = Math.max(-0.6, Math.min(0.7, input.touch.lookY - e.movementY / 420)); } else { input.touch.looking = false; if (input.opts.assist) input.aimMove(e.movementX, e.movementY, 0.0018); } };
    document.addEventListener('visibilitychange', onVis); document.addEventListener('pointerlockchange', onLock); document.addEventListener('mousemove', mm);
    const id = setInterval(() => { if (input.take('pause') && g.phase !== 'intro') togglePause(!g.paused); setView(g.view); if (['dead', 'won', 'lost', 'intro'].includes(g.phase)) releaseMouse(); }, 100);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('pointerlockchange', onLock); document.removeEventListener('mousemove', mm); g.dispose(); if (gameRef.current === g) gameRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, run]);

  // keep the highlighted operation visible when it changes (keyboard, double-click, next op)
  useEffect(() => {
    if (screen !== 'menu' || panel !== 'campaign') return;
    const el = document.querySelector(`[data-mission="${selected.id}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected, panel, screen]);

  const map = (dx: number, dy: number): [number, number] => rot ? [dy, -dx] : [dx, dy];
  const stick = useRef({ id: -1, ox: 0, oy: 0 }), look = useRef({ id: -1, ox: 0, oy: 0, sx: 0, sy: 0 }), gunP = useRef({ x: 0, y: 0 });
  const knob = useRef<HTMLDivElement>(null), base = useRef<HTMLDivElement>(null), thrFill = useRef<HTMLDivElement>(null), SR = 54;
  // drag tracking lives on window-level native listeners: the browser can never cancel the stick mid-drag
  const stickDrag = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent) => void } | null>(null);
  const lookDrag = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent) => void } | null>(null);
  const endStickDrag = useCallback(() => {
    const d = stickDrag.current; if (d) { window.removeEventListener('pointermove', d.move); window.removeEventListener('pointerup', d.end); window.removeEventListener('pointercancel', d.end); stickDrag.current = null; }
    stick.current.id = -1; input.touch.x = 0; input.touch.y = 0; input.touch.active = false;
    if (knob.current) knob.current.style.transform = 'translate(0,0)';
    if (base.current) base.current.style.opacity = '0.55';
  }, [input]);
  const stickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stick.current.id !== -1 || paused) return;
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* window listeners cover this */ }
    stick.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    const r = e.currentTarget.getBoundingClientRect();
    const lx = rot ? e.clientY - r.top : e.clientX - r.left, ly = rot ? r.right - e.clientX : e.clientY - r.top;
    if (base.current) { base.current.style.left = lx - SR - 12 + 'px'; base.current.style.top = ly - SR - 12 + 'px'; base.current.style.bottom = 'auto'; base.current.style.opacity = '1'; }
    input.touch.active = true; input.touch.x = 0; input.touch.y = 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== stick.current.id) return;
      let [dx, dy] = map(ev.clientX - stick.current.ox, ev.clientY - stick.current.oy);
      const l = Math.hypot(dx, dy); if (l > SR) { dx *= SR / l; dy *= SR / l; }
      input.touch.x = dx / SR; input.touch.y = dy / SR;
      if (knob.current) knob.current.style.transform = `translate(${dx}px,${dy}px)`;
    };
    const end = (ev: PointerEvent) => { if (ev.pointerId === stick.current.id) endStickDrag(); };
    stickDrag.current = { move, end };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  const thrSet = (e: React.PointerEvent<HTMLDivElement>) => { if (e.type === 'pointerdown') { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } } else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const r = e.currentTarget.getBoundingClientRect(), v = Math.max(0, Math.min(1, rot ? (e.clientX - r.left) / r.width : 1 - (e.clientY - r.top) / r.height)); input.touch.throttle = v; if (thrFill.current) thrFill.current.style.height = v * 100 + '%'; };
  const endLookDrag = useCallback(() => {
    const d = lookDrag.current; if (d) { window.removeEventListener('pointermove', d.move); window.removeEventListener('pointerup', d.end); window.removeEventListener('pointercancel', d.end); lookDrag.current = null; }
    look.current.id = -1; input.touch.looking = false;
  }, [input]);
  const lookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!touchDev) { if (ui.phase !== 'playing') return; if (!document.pointerLockElement) { lockMouse(); return; } if (e.button === 0) input.mouseFire = true; if (e.button === 2) input.press('missile'); return; }
    if (look.current.id !== -1 || paused) return;
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* window listeners cover this */ }
    look.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY, sx: input.touch.lookX, sy: input.touch.lookY }; input.touch.looking = true;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== look.current.id) return;
      const [dx, dy] = map(ev.clientX - look.current.ox, ev.clientY - look.current.oy);
      input.touch.lookX = Math.max(-1, Math.min(1, look.current.sx + dx / 320)); input.touch.lookY = Math.max(-0.6, Math.min(0.7, look.current.sy - dy / 320));
    };
    const end = (ev: PointerEvent) => { if (ev.pointerId === look.current.id) endLookDrag(); };
    lookDrag.current = { move, end };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  const lookUp = (e: React.PointerEvent<HTMLDivElement>) => { if (!touchDev && e.button === 0) input.mouseFire = false; };
  useEffect(() => { endStickDrag(); endLookDrag(); input.touch.brake = false; input.touch.boost = false; input.touch.fire = false; input.touch.yaw = 0; }, [ui.phase, paused, endStickDrag, endLookDrag, input]);
  const hint = ui.tut?.hint;
  const hold = (k: 'fire' | 'boost' | 'brake') => ({ onPointerDown: (e: React.PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); gunP.current = { x: e.clientX, y: e.clientY }; input.touch[k] = true; }, onPointerMove: (e: React.PointerEvent) => { if (k !== 'fire' || !input.touch.fire || !ctl.assist) return; const [dx, dy] = map(e.clientX - gunP.current.x, e.clientY - gunP.current.y); gunP.current = { x: e.clientX, y: e.clientY }; input.aimMove(dx, dy, 0.0038); }, onPointerUp: () => { input.touch[k] = false; }, onPointerCancel: () => { input.touch[k] = false; }, onLostPointerCapture: () => { input.touch[k] = false; } });
  const tap = (name: string) => ({ onPointerDown: (e: React.PointerEvent) => { e.stopPropagation(); input.press(name); } });
  const yawB = (v: number) => ({ onPointerDown: (e: React.PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); input.touch.yaw = v; }, onPointerUp: () => { input.touch.yaw = 0; }, onLostPointerCapture: () => { input.touch.yaw = 0; } });
  const btn = 'flex select-none items-center justify-center rounded-full border border-white/25 bg-slate-950/35 font-bold tracking-wider text-white/90 active:bg-white/30';
  const Btn = (label: string, size: number, right: number, bottom: number, ev: object, h = '') => <div key={label} {...ev} className={`${btn} absolute ${h && hint === h ? 'animate-pulse ring-4 ring-amber-300' : ''}`} style={{ width: size, height: size, right, bottom, fontSize: Math.max(10, size * 0.17), background: ({ GUN: 'rgba(220,40,40,0.38)', MSL: 'rgba(245,158,11,0.34)', BOOST: 'rgba(249,115,22,0.42)' } as Record<string, string>)[label] }}>{label}</div>;

  const wrapStyle: React.CSSProperties = rot ? { position: 'fixed', top: 0, left: 0, width: '100dvh', height: '100dvw', transformOrigin: 'top left', transform: 'rotate(90deg) translateY(-100%)' } : { position: 'fixed', inset: 0 };
  const menu = screen === 'menu', loading = !menu && (ui.phase === 'loading' || ui.phase === 'streaming'), ended = ui.phase === 'won' || ui.phase === 'lost', cine = ui.phase === 'intro' && ui.cine;
  const nav = (p: Panel, label: string) => <button key={p} onClick={() => setPanel(p)} className={`relative pb-2 text-[11px] font-semibold uppercase tracking-[0.18em] transition-colors ${panel === p ? 'text-white' : 'text-white/45 hover:text-white/80'}`}>{label}{panel === p && <span className="absolute inset-x-0 bottom-0 h-px bg-white" />}</button>;
  const currentOp = OPS.find(o => o.id === missionRef.current.opId), nextOp = currentOp && OPS[currentOp.id];

  return (
    <div style={wrapStyle} className="overflow-hidden bg-black font-sans text-white">
      <img src={hero} alt="" className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${menu && ui.phase === 'attract' ? 'opacity-0' : menu ? 'opacity-100' : 'opacity-0'}`} />
      <canvas key={'g' + screen + run} ref={glRef} className="absolute inset-0 h-full w-full" />
      <canvas key={'h' + screen + run} ref={hudRef} className={`pointer-events-none absolute inset-0 h-full w-full ${menu || cine ? 'hidden' : ''}`} />
      {!menu && <div id="look" className="absolute inset-0" onPointerDown={lookDown} onPointerUp={lookUp} />}

      {menu && (
        <div className="absolute inset-0 cursor-default">
          <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(2,5,10,0.94) 0%, rgba(2,5,10,0.78) 24%, rgba(2,5,10,0.20) 50%, rgba(2,5,10,0.10) 68%, rgba(2,5,10,0.68) 100%)' }} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/70 to-transparent" />
          <div className="relative flex h-full flex-col px-6 py-5 sm:px-9 lg:px-14 lg:py-8">
            <header className="flex items-center justify-between">
              <div className="menu-in text-[10px] font-medium uppercase tracking-[0.38em] text-white/55">Single-player air combat</div>
              <div className="flex items-center gap-2 text-[9px] uppercase tracking-[0.22em] text-white/50"><span className={`h-1.5 w-1.5 rounded-full ${ui.phase === 'attract' ? 'bg-red-400' : 'bg-white/30'}`} />{ui.phase === 'attract' ? 'Live combat' : 'Preparing airspace'}</div>
            </header>
            <div className="flex min-h-0 flex-1 items-stretch gap-8 lg:gap-16">
              <section className="menu-in w-[270px] shrink-0 self-center lg:w-[340px]">
                <h1 className="text-[54px] font-black italic leading-none tracking-[-0.055em] lg:text-[76px]">SKY<span className="font-light not-italic text-white/75">STRIKE</span></h1>
                <div className="mt-3 h-px w-12 bg-white/70" />
                <p className="mt-4 max-w-[290px] text-[13px] leading-relaxed text-white/60">Twenty operations. One pilot. No safe altitude.</p>
                <button onClick={() => start(selected)} className="group mt-6 flex w-full items-center justify-between border border-white/80 bg-white px-5 py-3 text-left text-slate-950 transition-all hover:bg-amber-300 active:scale-[0.985]">
                  <span><span className="block text-[9px] font-bold uppercase tracking-[0.2em] opacity-55">Operation {String(selected.id).padStart(2, '0')}</span><span className="block text-sm font-black uppercase tracking-[0.12em]">Launch mission</span></span><span className="text-xl transition-transform group-hover:translate-x-1">→</span>
                </button>
                <button onClick={() => start()} className="mt-2 w-full border border-white/20 bg-black/20 px-5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.16em] text-white/80 transition-colors hover:border-white/50 hover:text-white">Free dogfight · 10 v 10</button>
                <button onClick={() => start(undefined, true)} className="mt-3 text-[10px] uppercase tracking-[0.16em] text-white/45 underline decoration-white/20 underline-offset-4 hover:text-white">New pilot? Flight school</button>
              </section>
              <section className="menu-in2 mission-scroll scroll-pane flex min-h-0 min-w-0 max-w-[620px] flex-1 flex-col justify-start overflow-y-auto py-4">
                <nav className="mb-4 flex gap-6 border-b border-white/10">{nav('campaign', 'Campaign')}{nav('controls', 'Controls')}{nav('graphics', 'Graphics')}</nav>
                {panel === 'campaign' && <>
                  <div className="mb-2 flex items-end justify-between"><div><div className="text-[10px] uppercase tracking-[0.2em] text-white/45">Selected operation</div><div className="mt-1 text-xl font-semibold tracking-tight">{String(selected.id).padStart(2, '0')} / {selected.name}</div></div><div className="text-right text-[10px] leading-relaxed text-white/45">{OPS.length} missions<br />≈ {Math.round(CAMPAIGN_MINUTES / 60)} hours</div></div>
                  <p className="mb-3 hidden text-[12px] leading-snug text-white/55 lg:block">{selected.brief}</p>
                  <div className="mission-scroll scroll-pane min-h-0 flex-1 overflow-y-auto border-y border-white/10 pr-1">
                    {OPS.map(o => <button key={o.id} data-mission={o.id} onClick={() => setSelected(o)} onDoubleClick={() => start(o)} className={`flex w-full items-center gap-3 border-b border-white/[0.07] px-2 py-2 text-left transition-colors ${selected.id === o.id ? 'bg-white/[0.13] text-white' : 'text-white/60 hover:bg-white/[0.06] hover:text-white'}`}>
                      <span className="w-6 text-[10px] tabular-nums text-white/35">{String(o.id).padStart(2, '0')}</span><span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-semibold">{o.name}</span><span className="block text-[8.5px] uppercase tracking-[0.12em] text-white/35">{kindName[o.kind]}{o.takeoff ? ' · CATAPULT' : ''}</span></span><span className="text-[9px] tabular-nums text-white/35">{best[o.id] ? `BEST ${clock(best[o.id])}` : `${o.minutes} MIN`}</span><span className={`w-1.5 h-1.5 rounded-full ${best[o.id] ? 'bg-emerald-300' : o.difficulty > 0.9 ? 'bg-red-400/70' : 'bg-white/20'}`} />
                    </button>)}
                  </div>
                </>}
                {panel === 'controls' && <div className="mission-scroll scroll-pane min-h-0 flex-1 overflow-y-auto rounded-sm bg-black/35 p-4"><CtlPanel c={ctl} set={setCtl} touch={touchDev} /></div>}
                {panel === 'graphics' && <div className="mission-scroll scroll-pane min-h-0 flex-1 overflow-y-auto rounded-sm bg-black/35 p-4"><GfxPanel gfx={gfx} setGfx={setGfx} startOpen /></div>}
              </section>
            </div>
            <footer className="flex justify-between text-[9px] uppercase tracking-[0.16em] text-white/30"><span>Procedural endless theatre</span><span>{touchDev ? 'Touch · fullscreen landscape' : 'Mouse · keyboard · gamepad'}</span></footer>
          </div>
        </div>
      )}

      {cine && <div className="pointer-events-none absolute inset-0 z-20 cursor-default">
        <div className="absolute inset-x-0 top-0 h-[8%] bg-black" /><div className="absolute inset-x-0 bottom-0 h-[12%] bg-black" />
        <div className="absolute left-[4%] top-[10%] cine-in"><div className="text-[10px] uppercase tracking-[0.35em] text-amber-200/80">Incoming transmission</div><div className="mt-1 text-xl font-semibold tracking-wide">{cine.title}</div><div className="mt-1 text-[10px] uppercase tracking-[0.25em] text-white/45">{cine.sub}</div></div>
        <div className="absolute inset-x-0 bottom-[3.2%] text-center"><span className="mr-3 text-[11px] font-bold tracking-[0.18em] text-amber-300">{cine.speaker}</span><span className="text-[15px] text-white/90">{cine.line}</span><div className="mx-auto mt-2 h-px w-40 bg-white/20"><div className="h-px bg-amber-300" style={{ width: `${cine.t / 12 * 100}%` }} /></div></div>
        <button className="pointer-events-auto absolute right-[3%] top-[2.2%] cursor-pointer text-[10px] uppercase tracking-[0.2em] text-white/60 hover:text-white" onClick={() => gameRef.current?.finishIntro()}>Skip intro →</button>
      </div>}

      {!menu && ui.op && ui.phase === 'playing' && <div className="pointer-events-none absolute left-3 top-[148px] w-64 border-l border-white/30 bg-black/30 px-3 py-2">
        <div className="text-[9px] uppercase tracking-[0.2em] text-white/45">{ui.op.name} · phase {ui.op.stage}/{ui.op.stages}</div><div className="mt-1 text-[12px] font-semibold">{ui.op.objective}</div>
        <div className="mt-1.5 h-0.5 bg-white/15"><div className="h-0.5 bg-emerald-300" style={{ width: `${Math.min(100, ui.op.value / ui.op.total * 100)}%` }} /></div><div className="mt-1 flex justify-between text-[9px] tabular-nums text-white/45"><span>{ui.op.value} / {ui.op.total}</span><span>{clock(ui.op.elapsed)}{ui.op.protect !== undefined ? ` · ATLAS ${ui.op.protect}%` : ''}</span></div>
      </div>}
      {gfx.showFps && !loading && !menu && <div className="pointer-events-none absolute left-1/2 top-9 -translate-x-1/2 font-mono text-[10px] text-lime-300/90">{ui.fps} FPS · {ui.scale}% res</div>}
      {!menu && !loading && !ended && !cine && <div className="absolute right-3 top-2 z-30 flex gap-2">
        <button aria-label="Sound" className={`${btn} h-9 w-9 text-[10px]`} onClick={() => { const m = !muted; setMuted(m); audio.setMuted(m); if (gameRef.current?.radio) gameRef.current.radio.enabled = !m; }}>{muted ? 'OFF' : '♪'}</button>
        {touchDev && <button aria-label="Fullscreen" className={`${btn} h-9 w-9`} onClick={goFullscreen}>⛶</button>}<button aria-label="Pause" className={`${btn} h-9 w-9 text-sm`} onClick={() => togglePause(true)}>II</button>
      </div>}

      {touchDev && !menu && !loading && !paused && ui.phase === 'playing' && <>
        <div className="absolute bottom-0 left-0 h-[66%] w-[42%]" style={{ marginLeft: ctl.assist ? 0 : 58 }} onPointerDown={stickDown} data-stick="1"><div ref={base} className={`pointer-events-none absolute rounded-full border border-white/25 bg-white/5 ${hint === 'stick' ? 'animate-pulse ring-4 ring-amber-300' : ''}`} style={{ width: SR * 2 + 24, height: SR * 2 + 24, left: 34, bottom: 26, opacity: 0.55 }}><div ref={knob} className="absolute rounded-full border border-white/50 bg-white/25" style={{ width: 52, height: 52, left: SR + 12 - 26, top: SR + 12 - 26 }} /></div></div>
        {!ctl.assist && <div className="absolute bottom-5 left-3 h-[52%] w-11 rounded-xl border border-white/25 bg-slate-900/35" onPointerDown={thrSet} onPointerMove={thrSet}><div ref={thrFill} className="pointer-events-none absolute inset-x-1 bottom-1 max-h-[96%] rounded-lg bg-sky-400/70" style={{ height: '80%' }} /><div className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[9px] font-bold">THR</div></div>}
        {Btn('GUN', 98, 14, 14, hold('fire'), 'gun')}{Btn('MSL', 74, 22, 122, tap('missile'), 'msl')}{Btn('BOOST', 78, 122, 14, hold('boost'), 'boost')}{Btn('FLARE', 60, 108, 104, tap('flare'), 'flare')}{Btn('BRAKE', 54, 210, 14, hold('brake'), 'brake')}{Btn('TARGET', 52, 180, 78, tap('target'))}{Btn(view === 'chase' ? 'VIEW' : 'CHASE', 48, 36, 206, tap('view'), 'view')}{!ctl.assist && Btn('◀ Y', 42, 178, 140, yawB(-1))}{!ctl.assist && Btn('Y ▶', 42, 128, 172, yawB(1))}
      </>}

      {ui.tut && !loading && !paused && <div className="absolute inset-x-0 top-2 z-30 flex justify-center px-4"><div className="pointer-events-auto w-full max-w-md rounded-lg border border-white/15 bg-slate-950/80 px-4 py-2" style={{ marginLeft: touchDev ? 60 : 0 }}><div className="flex justify-between"><b className="text-sm tracking-wider text-amber-300">{ui.tut.title}</b><span className="text-[11px] text-white/45">{ui.tut.done ? '' : `${ui.tut.i + 1} / ${ui.tut.n}`}</span></div><div className="text-[12px] leading-snug">{ui.tut.body}</div>{ui.tut.done ? <button className="mt-2 rounded bg-amber-400 px-4 py-1.5 text-xs font-black text-slate-950" onClick={() => start(OPS[0])}>START CAMPAIGN</button> : <div className="mt-2 flex items-center gap-3"><div className="h-1 flex-1 bg-white/15"><div className="h-1 bg-emerald-400" style={{ width: `${ui.tut.p * 100}%` }} /></div><button className="text-[11px] underline" onClick={() => gameRef.current?.tut?.next()}>Skip</button></div>}</div></div>}

      {loading && <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-950"><img src={hero} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" /><div className="relative text-[10px] uppercase tracking-[0.4em] text-white/50">Preparing operation</div><div className="relative mt-4 h-px w-64 bg-white/15"><div className="h-px bg-white transition-all" style={{ width: `${ui.progress * 100}%` }} /></div>{err && <div className="relative mt-4 text-center text-xs text-red-300">{err}<br /><button className="mt-3 cursor-pointer underline" onClick={quit}>Back to menu</button></div>}</div>}

      {!menu && ui.phase === 'dead' && !paused && <div className="absolute inset-0 z-40 flex cursor-default items-center justify-center bg-black/20" onPointerDown={e => e.stopPropagation()}><div className="pointer-events-auto flex flex-col items-center gap-3"><div className="text-3xl font-black tracking-[0.2em] text-red-400">SHOT DOWN</div>{ui.canTakeover && <button className="cursor-pointer rounded bg-white px-6 py-2.5 text-sm font-black text-slate-950" onClick={() => gameRef.current?.takeover()}>TAKE OVER WINGMAN ({ui.allies})</button>}<button className="cursor-pointer border border-white/30 bg-black/50 px-5 py-2 text-xs font-bold" onClick={quit}>ABORT TO MENU</button></div></div>}
      {!menu && ended && <div className="absolute inset-0 z-40 flex cursor-default items-center justify-center bg-slate-950/55" onPointerDown={e => e.stopPropagation()}><div className="pointer-events-auto w-[380px] max-w-[90%] border border-white/15 bg-slate-950/90 p-7 text-center"><div className="text-[10px] uppercase tracking-[0.3em] text-white/45">{currentOp ? `Operation ${String(currentOp.id).padStart(2, '0')}` : 'Free dogfight'}</div><div className={`mt-2 text-4xl font-black italic ${ui.phase === 'won' ? 'text-emerald-300' : 'text-red-400'}`}>{ui.phase === 'won' ? 'COMPLETE' : 'FAILED'}</div><div className="mt-2 text-xs text-white/55">{ui.result?.reason}</div><div className="mx-auto mt-5 grid max-w-[260px] grid-cols-3 gap-2 border-y border-white/10 py-3 text-[11px]"><span className="text-white/40">TIME<br /><b className="text-white">{clock(ui.result?.time || 0)}</b></span><span className="text-white/40">KILLS<br /><b className="text-white">{ui.kills}</b></span><span className="text-white/40">ALLIES<br /><b className="text-white">{ui.allies}</b></span></div><div className="mt-5 flex justify-center gap-2"><button className="cursor-pointer bg-white px-5 py-2 text-xs font-black text-slate-950" onClick={() => start(currentOp)}>RETRY</button>{ui.phase === 'won' && nextOp && <button className="cursor-pointer bg-amber-400 px-5 py-2 text-xs font-black text-slate-950" onClick={() => start(nextOp)}>NEXT OP</button>}<button className="cursor-pointer border border-white/30 px-5 py-2 text-xs font-bold" onClick={quit}>MENU</button></div></div></div>}

      {!menu && paused && <div className="absolute inset-0 z-50 flex cursor-default items-center justify-center bg-slate-950/70 p-3" onPointerDown={e => e.stopPropagation()}><div className="mission-scroll scroll-pane max-h-full w-full max-w-4xl overflow-y-auto rounded-lg border border-white/15 bg-slate-950/95 p-4"><div className="mb-3 flex items-center gap-2"><div className="mr-auto text-xl font-black italic">PAUSED</div>{(['controls', 'graphics'] as const).map(t => <button key={t} className={`cursor-pointer rounded px-3 py-1.5 text-[11px] font-bold ${ptab === t ? 'bg-white/20' : 'text-white/60'}`} onClick={() => setPtab(t)}>{t}</button>)}<button className="cursor-pointer border border-white/25 px-3 py-1.5 text-[11px]" onClick={quit}>Quit</button><button className="cursor-pointer bg-white px-4 py-1.5 text-[11px] font-black text-slate-950" onClick={() => { togglePause(false); lockMouse(); }}>RESUME</button></div>{ptab === 'graphics' ? <GfxPanel gfx={gfx} setGfx={setGfx} startOpen /> : <CtlPanel c={ctl} set={setCtl} touch={touchDev} />}</div></div>}
    </div>
  );
}
