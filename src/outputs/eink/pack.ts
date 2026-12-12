import type { PanelImage } from './raster';

/**
 * Pack a panel image into the byte layouts e-paper drivers expect
 * (row-major, MSB = leftmost pixel, rows padded to whole bytes).
 */

/** 1 bit per pixel. By default a set bit is white paper, as on most Waveshare / Good Display panels. */
export function pack1bpp(img: PanelImage, setBitIsWhite = true): Uint8Array {
  const stride = Math.ceil(img.w / 8), out = new Uint8Array(stride * img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const ink = img.px[y * img.w + x] >= 2;
    if (ink !== setBitIsWhite) out[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return out;
}

/** 2 bits per pixel, 4 greys: 00 = black … 11 = white, leftmost pixel in the top bits. */
export function pack2bpp(img: PanelImage): Uint8Array {
  const stride = Math.ceil(img.w / 4), out = new Uint8Array(stride * img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const grey = 3 - img.px[y * img.w + x];
    out[y * stride + (x >> 2)] |= grey << (6 - 2 * (x & 3));
  }
  return out;
}

/** number of pixels that differ: drivers can skip a refresh that changes nothing */
export function diffCount(a: PanelImage, b: PanelImage): number {
  let n = 0; for (let i = 0; i < a.px.length; i++) if (a.px[i] !== b.px[i]) n++;
  return n;
}
