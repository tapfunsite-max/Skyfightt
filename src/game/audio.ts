/** Fully procedural WebAudio: engine, wind, gun, missile, explosions, warning tones. */
export class GameAudio {
  ctx: AudioContext | null = null; master!: GainNode; noise!: AudioBuffer;
  eng!: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode; og: GainNode; o2: OscillatorNode }; wind!: { g: GainNode; f: BiquadFilterNode };
  tone!: { o: OscillatorNode; g: GainNode }; gunT = 0; muted = false;
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    try {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext; if (!AC) return;
      const c: AudioContext = new AC(); this.ctx = c;
      this.master = c.createGain(); this.master.gain.value = 0.55; this.master.connect(c.destination);
      const len = c.sampleRate * 2; this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0); let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.04 * w) / 1.04; d[i] = b * 2.6 + w * 0.25; }
      const loop = (f: number, type: BiquadFilterType, q = 0.7) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.master); s.start(); return { g, f: fl }; };
      const e = loop(300, 'lowpass');
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 60; const og = c.createGain(); og.gain.value = 0; const lf = c.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 400; o.connect(lf); lf.connect(og); og.connect(this.master); o.start();
      const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 2400; const o2g = c.createGain(); o2g.gain.value = 0.006; o2.connect(o2g); o2g.connect(this.master); o2.start();
      this.eng = { ...e, o, og, o2 };
      this.wind = loop(900, 'bandpass', 0.5);
      const to = c.createOscillator(); to.type = 'square'; to.frequency.value = 900; const tg = c.createGain(); tg.gain.value = 0; to.connect(tg); tg.connect(this.master); to.start();
      this.tone = { o: to, g: tg };
    } catch { this.ctx = null; }
  }
  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.value = m ? 0 : 0.55; }
  update(thr: number, ab: number, speed: number, g: number, cockpit: boolean, lock: number, warn: boolean, time: number) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    const k = cockpit ? 0.6 : 1;
    this.eng.g.gain.setTargetAtTime((0.1 + thr * 0.22 + ab * 0.5) * k, t, 0.1);
    this.eng.f.frequency.setTargetAtTime((180 + thr * 500 + ab * 900) * (cockpit ? 0.7 : 1), t, 0.1);
    this.eng.o.frequency.setTargetAtTime(38 + thr * 55, t, 0.1); this.eng.og.gain.setTargetAtTime(0.04 + thr * 0.05, t, 0.1);
    this.eng.o2.frequency.setTargetAtTime(1500 + thr * 2600, t, 0.2);
    this.wind.g.gain.setTargetAtTime(Math.min(0.35, speed / 1500 + Math.abs(g) * 0.012) * (cockpit ? 1 : 0.6), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(500 + speed * 2.5, t, 0.1);
    let tv = 0, tf = 900;
    if (warn) { tv = (time * 9) % 1 < 0.5 ? 0.05 : 0; tf = 1400; }
    else if (lock >= 1) { tv = 0.035; tf = 1050; }
    else if (lock > 0) { tv = (time * (2 + lock * 8)) % 1 < 0.35 ? 0.03 : 0; tf = 780; }
    this.tone.g.gain.setTargetAtTime(tv, t, 0.01); this.tone.o.frequency.setTargetAtTime(tf, t, 0.01);
  }
  burst(freq: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass', sweep = 1) {
    const c = this.ctx; if (!c || vol < 0.004) return; const t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.6 + Math.random() * 0.8;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  chime() { const c = this.ctx; if (!c) return; [880, 1320].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.09; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.13, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.35); o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.4); }); }
  zip() { this.burst(3800, 0.13, 0.22, 'bandpass', 0.25); }
  clunk() { this.burst(260, 0.16, 0.7, 'lowpass', 0.4); this.burst(1800, 0.05, 0.25, 'bandpass'); }
  ignite() { this.burst(420, 2.2, 0.85, 'lowpass', 7); this.burst(1500, 1.1, 0.35, 'bandpass', 0.3); }
  boost() { this.burst(160, 1.1, 0.95, 'lowpass', 5); }
  marker() { this.burst(5200, 0.05, 0.22, 'bandpass', 0.7); }
  gun(vol = 1) { const c = this.ctx; if (!c || c.currentTime - this.gunT < 0.034) return; this.gunT = c.currentTime; this.burst(1500, 0.08, 0.6 * vol, 'lowpass', 0.22); }
  missile(vol = 1) { this.burst(600, 1.6, 0.5 * vol, 'bandpass', 4); }
  explosion(vol = 1) { this.burst(700, 1.8, 0.9 * vol, 'lowpass', 0.08); }
  hit() { this.burst(2500, 0.12, 0.35, 'bandpass', 0.5); }
  idle() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const g of [this.eng.g, this.eng.og, this.wind.g, this.tone.g]) g.gain.setTargetAtTime(0, t, 0.1); }
  stop() { if (this.ctx) { this.ctx.close(); this.ctx = null; } }
}
