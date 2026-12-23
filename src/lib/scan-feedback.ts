/**
 * Short beep and vibration for barcode scan results.
 * Runs only in the browser and never throws. Audio needs one user interaction on mobile.
 */
export type ScanTone = 'success' | 'error';

let audio: AudioContext | null = null;

export function scanTone(tone: ScanTone) {
  if (typeof window === 'undefined') return;
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(tone === 'error' ? [140, 60, 140] : 45);
    }
  } catch { /* Vibration is optional. */ }
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audio ??= new Ctor();
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
    const ctx = audio;
    const now = ctx.currentTime;
    const beep = (freq: number, start: number, length: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone === 'error' ? 'square' : 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.08, now + start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + length);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + length + 0.02);
    };
    if (tone === 'success') beep(880, 0, 0.09);
    else { beep(240, 0, 0.14); beep(180, 0.16, 0.16); }
  } catch { /* Sound is optional. */ }
}
