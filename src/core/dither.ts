/** Tone (0..1 per cell) → dot level (0..3 per cell). */

export const BAYER8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];

export function bayerMap(W: number, H: number) {
  const bay = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) bay[y * W + x] = (BAYER8[(y & 7) * 8 + (x & 7)] + 0.5) / 64;
  return bay;
}

/** ordered dither into 4 dot sizes */
export function quantBayer(src: Float32Array, out: Uint8Array, bay: Float32Array) {
  for (let i = 0; i < src.length; i++) {
    const v = src[i] * 3; if (v <= 0.002) { out[i] = 0; continue; }
    const b = Math.floor(v); out[i] = Math.min(3, b + ((v - b) > bay[i] ? 1 : 0));
  }
}

/** serpentine Floyd–Steinberg: placement by diffusion, size by tone */
export function quantFS(src: Float32Array, out: Uint8Array, W: number, H: number, err: Float32Array) {
  err.set(src);
  for (let y = 0; y < H; y++) {
    const ltr = (y & 1) === 0, d = ltr ? 1 : -1;
    for (let k = 0; k < W; k++) {
      const x = ltr ? k : W - 1 - k, i = y * W + x, old = err[i], on = old >= 0.5;
      const t = src[i]; out[i] = on ? (t > 0.7 ? 3 : t > 0.35 ? 2 : 1) : 0;
      const e = old - (on ? 1 : 0);
      const xn = x + d;
      if (xn >= 0 && xn < W) err[i + d] += e * 0.4375;
      if (y + 1 < H) {
        const j = i + W; err[j] += e * 0.3125;
        if (x - d >= 0 && x - d < W) err[j - d] += e * 0.1875;
        if (xn >= 0 && xn < W) err[j + d] += e * 0.0625;
      }
    }
  }
}
