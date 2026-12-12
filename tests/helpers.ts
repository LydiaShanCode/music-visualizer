import type { AudioFrame } from '../src/core/types';
import type { SurfaceFactory } from '../src/core/visualizer';

/** a 2D context that accepts every call and draws nothing: lets the core run headless */
export const nullSurface: SurfaceFactory = (w, h) => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const px = new Uint8ClampedArray(w * h * 4);
  return { ctx, read: () => px };
};

const SR = 48000;
/** synthetic analysis frames: a kick every beat plus a sustained chord (MIDI notes) */
export function synthFrames(opts: { bpm: number; notes: number[]; seconds: number; fps?: number }) {
  const fps = opts.fps ?? 60, beat = 60 / opts.bpm, hz = SR / 2048, frames: AudioFrame[] = [];
  const bins = opts.notes.map(m => 440 * Math.pow(2, (m - 69) / 12) / hz);
  for (let n = 0; n < opts.seconds * fps; n++) {
    const t = n / fps, e = Math.exp(-(t % beat) / 0.07);
    const timeDomain = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) timeDomain[i] = (0.05 + 0.3 * e) * Math.sin(i * 0.05);
    const freqDb = new Float32Array(1024).fill(-110);
    for (let i = 1; i < 8; i++) freqDb[i] = -100 + 60 * e;
    for (const b of bins) for (let i = Math.floor(b) - 1; i <= Math.ceil(b) + 1; i++) {
      if (i > 0 && i < 1024) freqDb[i] = Math.max(freqDb[i], -30 - 12 * (i - b) ** 2);
    }
    const fastFreqDb = new Float32Array(512).fill(-110);
    for (let i = 1; i < 512; i++) fastFreqDb[i] = i <= 4 ? -100 + 85 * e : -100 + 25 * e;
    frames.push({ sampleRate: SR, timeDomain, freqDb, fastFreqDb });
  }
  return frames;
}
