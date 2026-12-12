import { angDiff, clamp } from './math';
import type { RGB } from './types';

export interface Background { name: string; rgb: RGB; fg: string }
export const BACKGROUNDS: Background[] = [
  { name: 'white', rgb: [255, 255, 255], fg: '#111111' },
  { name: 'black', rgb: [10, 10, 10], fg: '#EDEBE6' },
  { name: 'blue', rgb: [31, 59, 255], fg: '#F4EBD0' },
];

export interface HSL { h: number; s: number; l: number }

export function hsl2rgb(h: number, s: number, l: number): RGB {
  h = (((h % 360) + 360) % 360) / 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a: RGB, b: RGB) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function shiftToward(h: number, target: number, amt: number) {
  const d = angDiff(h * Math.PI / 180, target * Math.PI / 180) * 180 / Math.PI;
  return h + Math.sign(d) * Math.min(Math.abs(d), amt);
}

/** key + mode → HSL (before background clamping) */
export function keyHSL(tonic: number, minor: boolean, conf: number): HSL {
  const major = minor ? (tonic + 3) % 12 : tonic;      // relative major/minor share a hue
  let h = ((major * 7) % 12) * 30;                      // circle of fifths × 30°
  h = shiftToward(h, minor ? 240 : 60, 15);             // minor cools toward blue, major warms toward yellow
  const s = (minor ? 45 : 75) * conf;                   // ambiguity drifts to grey
  const l = minor ? 35 : 60;
  return { h, s, l };
}

const CREAM: RGB = [244, 235, 208];
/** pick an ink with at least 3:1 contrast on the chosen background */
export function inkOn(hsl: HSL, bgI: number, nudge: number): RGB {
  const bg = BACKGROUNDS[bgI].rgb; const { h, s } = hsl; let l = clamp(hsl.l + nudge, 4, 96);
  let c = hsl2rgb(h, s, l);
  if (bgI === 0) { while (contrast(c, bg) < 3 && l > 0) { l -= 1; c = hsl2rgb(h, s, l); } }
  else if (bgI === 1) { while (contrast(c, bg) < 3 && l < 100) { l += 1; c = hsl2rgb(h, s, l); } }
  else {
    l = Math.max(l + 30, 62); c = hsl2rgb(h, s, l);
    while (contrast(c, bg) < 3 && l < 96) { l += 1; c = hsl2rgb(h, s, l); }
    if (contrast(c, bg) < 3) { const t = hsl2rgb(h, 60, 70); c = CREAM.map((v, i) => v * 0.85 + t[i] * 0.15) as RGB; }
  }
  return c;
}
