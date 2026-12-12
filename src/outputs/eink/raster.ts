import type { DotFrame } from '../../core/types';

/** A panel-resolution image: one byte per pixel, 0 = paper … 3 = full ink. */
export interface PanelImage { w: number; h: number; px: Uint8Array }

/** dot radius per level, as a fraction of the cell (same as the screen shader) */
const RADII = [0, 0.19, 0.31, 0.45];

/**
 * Draw a dot frame onto a w×h panel at `cell` px per dot. Each dot becomes a disc.
 * With greys = 4, ghost dots (the fading previous phrase) are drawn in mid grey.
 * The frame is centred; cells outside the panel are dropped.
 */
export function rasterize(frame: DotFrame, w: number, h: number, cell: number, greys: 2 | 4, out?: PanelImage): PanelImage {
  const img = out && out.w === w && out.h === h ? out : { w, h, px: new Uint8Array(w * h) };
  img.px.fill(0);
  const masks = RADII.map(r => discMask(cell, r));
  const ox = Math.floor((w - frame.w * cell) / 2), oy = Math.floor((h - frame.h * cell) / 2);
  for (let cy = 0; cy < frame.h; cy++) for (let cx = 0; cx < frame.w; cx++) {
    const i = cy * frame.w + cx, lv = frame.levels[i]; if (!lv) continue;
    const ink = greys === 4 && frame.ghost[i] ? 2 : 3, m = masks[lv], x0 = ox + cx * cell, y0 = oy + cy * cell;
    for (let y = 0; y < cell; y++) {
      const py = y0 + y; if (py < 0 || py >= h) continue;
      for (let x = 0; x < cell; x++) {
        const px = x0 + x; if (px < 0 || px >= w || !m[y * cell + x]) continue;
        img.px[py * w + px] = ink;
      }
    }
  }
  return img;
}

const maskCache = new Map<string, Uint8Array>();
function discMask(cell: number, r: number): Uint8Array {
  const k = cell + ':' + r; let m = maskCache.get(k);
  if (m) return m;
  m = new Uint8Array(cell * cell);
  if (r > 0) {
    const rr = r * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const dx = x + 0.5 - cell / 2, dy = y + 0.5 - cell / 2;
      m[y * cell + x] = Math.hypot(dx, dy) < Math.max(rr, 0.5) ? 1 : 0;
    }
  }
  maskCache.set(k, m); return m;
}

/** an inverted panel (light dots on dark paper), for the dark backgrounds */
export function invert(img: PanelImage, greys: 2 | 4): PanelImage {
  const px = new Uint8Array(img.px.length);
  for (let i = 0; i < px.length; i++) px[i] = greys === 4 ? 3 - img.px[i] : (img.px[i] >= 2 ? 0 : 3);
  return { w: img.w, h: img.h, px };
}
