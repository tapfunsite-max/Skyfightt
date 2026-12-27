import type { GameAudio } from './audio';
/** Radio subtitles always work. Speech is used only when a named natural/neural voice exists — never the OS default robotic voice. */
export class Radio {
  voices: SpeechSynthesisVoice[] = []; onVoices: (() => void) | null = null; voice: SpeechSynthesisVoice | null = null; enabled = true;
  constructor(public audio: GameAudio) {
    if (!('speechSynthesis' in window)) return;
    const load = () => { this.voices = speechSynthesis.getVoices(); this.voice = this.voices.find(v => /natural|neural|google (us|uk) english|samantha|daniel|karen|moira|ava|serena/i.test(v.name) && v.lang.startsWith('en')) || null; };
    this.onVoices = load; load(); speechSynthesis.addEventListener('voiceschanged', load);
  }
  say(text: string) {
    this.audio.burst(1600, 0.09, 0.12, 'bandpass', 0.35);
    if (!this.enabled || !this.voice || !('speechSynthesis' in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = this.voice; u.lang = this.voice.lang; u.rate = 1.08; u.pitch = 0.88; u.volume = 0.8; speechSynthesis.speak(u); } catch { /* subtitles remain */ }
  }
  stop() { if (this.onVoices && 'speechSynthesis' in window) speechSynthesis.removeEventListener('voiceschanged', this.onVoices); this.onVoices = null; try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch { /* ignore */ } }
}
