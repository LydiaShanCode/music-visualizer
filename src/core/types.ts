/**
 * Platform-neutral data that crosses layer boundaries.
 * Nothing here touches the DOM or Web Audio, so the same core can run in a browser,
 * a worker, or (with a spectrum provider) on a small computer driving a panel.
 */

export type RGB = [number, number, number];

/** One analysis snapshot from whatever is listening (Web Audio today, anything tomorrow). */
export interface AudioFrame {
  sampleRate: number;
  /** time-domain samples, length = fftSize (2048) */
  timeDomain: Float32Array;
  /** smoothed magnitude spectrum in dB, length = fftSize / 2 (1024) */
  freqDb: Float32Array;
  /** unsmoothed magnitude spectrum in dB from a 1024-point FFT, length 512 (transients) */
  fastFreqDb: Float32Array;
}

/** The visualizer's output: a grid of dot cells, independent of how it is shown. */
export interface DotFrame {
  w: number;
  h: number;
  /** dot size per cell: 0 none, 1 small, 2 medium, 3 large */
  levels: Uint8Array;
  /** 1 where the dot belongs to the fading ghost of the previous phrase */
  ghost: Uint8Array;
  ink: RGB;
  ghostInk: RGB;
  /** index into BACKGROUNDS */
  bg: number;
  /** seconds, same clock as the visualizer */
  time: number;
}

export type Shape = 'ARCH' | 'RISING' | 'FLAT' | 'FALLING' | 'GAP';

/** Musical moments. Slow displays (e-ink) refresh on these instead of every frame. */
export type VisEvent =
  | { type: 'beat'; index: number; downbeat: boolean }
  | { type: 'kick' }
  | { type: 'onset' }
  | { type: 'phrase'; shape: Shape; reason: string }
  | { type: 'key'; tonic: number; minor: boolean }
  | { type: 'silence' };

export type DitherMode = 'bayer' | 'diffusion';

export interface Grid {
  W: number; H: number; WH: number;
  /** min(W, H) */
  U: number;
  /** zoomed unit used by ornaments */
  UZ: number;
  /** stroke scale so lines stay fine on big grids */
  SW: number;
}
