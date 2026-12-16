/*
 * Movement in the camera picture, found by comparing each small frame with the one before.
 * It does not recognise hands as such: anything that moves in view stirs the water, and a
 * waving hand is simply the biggest, fastest thing in front of a camera.
 */

export interface MotionCell { /** 0–1 from the left of the picture */ x: number; /** 0–1 from the top */ y: number; /** 0–1 how much it changed */ amount: number }

export interface MotionOptions {
  /** brightness change (0–1) below which a cell counts as still: hides camera noise */
  threshold?: number;
  /** if more than this share of the picture changes at once, treat it as the camera moving or the light changing */
  maxCoverage?: number;
}

/** Cells whose brightness changed between two greyscale frames of w × h values (0–255). */
export function motionCells(prev: ArrayLike<number>, cur: ArrayLike<number>, w: number, h: number, opts: MotionOptions = {}): MotionCell[] {
  const threshold = opts.threshold ?? 0.09, maxCoverage = opts.maxCoverage ?? 0.45;
  const out: MotionCell[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = Math.abs(cur[i] - prev[i]) / 255;
    if (d > threshold) out.push({ x: (x + 0.5) / w, y: (y + 0.5) / h, amount: Math.min(1, (d - threshold) / 0.3) });
  }
  return out.length > w * h * maxCoverage ? [] : out;
}

/** Reads a video element at low resolution and reports where it moved since the last read. */
export class MotionSense {
  readonly w: number; readonly h: number;
  private ctx: CanvasRenderingContext2D;
  private prev: Float32Array; private cur: Float32Array;
  private primed = false;

  constructor(w = 48, h = 27) {
    this.w = w; this.h = h;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    this.ctx = c.getContext('2d', { willReadFrequently: true })!;
    this.prev = new Float32Array(w * h); this.cur = new Float32Array(w * h);
  }

  /** forget the last frame, e.g. after switching cameras */
  reset() { this.primed = false; }

  read(video: HTMLVideoElement, opts?: MotionOptions): MotionCell[] {
    if (video.readyState < 2 || !video.videoWidth) return [];
    const { w, h } = this;
    this.ctx.drawImage(video, 0, 0, w, h);
    const px = this.ctx.getImageData(0, 0, w, h).data;
    const cur = this.prev; this.prev = this.cur; this.cur = cur;       // swap: prev ← last, cur ← new
    for (let i = 0, j = 0; i < w * h; i++, j += 4) cur[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
    if (!this.primed) { this.primed = true; return []; }
    return motionCells(this.prev, cur, w, h, opts);
  }
}
