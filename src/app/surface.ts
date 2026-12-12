import type { SurfaceFactory } from '../core/visualizer';

/** Browser tone surface: an offscreen 2D canvas at grid resolution. */
export const browserSurface: SurfaceFactory = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true })!;
    return { ctx, read: () => ctx.getImageData(0, 0, w, h).data };
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return { ctx, read: () => ctx.getImageData(0, 0, w, h).data };
};
