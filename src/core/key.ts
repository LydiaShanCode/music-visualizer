import { clamp, ema } from './math';

/** Krumhansl–Schmuckler key finding over a rolling 8 s chroma window (10 Hz frames). */
export const KS_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
export const KS_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const KF = 80;

export function pearson(a: ArrayLike<number>, b: ArrayLike<number>, rot: number) {
  let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; } ma /= 12; mb /= 12;
  let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < 12; i++) { const x = a[(i + rot) % 12] - ma, y = b[i] - mb; s += x * y; sa += x * x; sb += y * y; }
  return s / Math.sqrt(sa * sb + 1e-12);
}

export class KeyDetector {
  tonic = 0; minor = false; conf = 0; r = 0;
  sum = new Float32Array(12);
  /** short and long chroma averages, used to spot song changes */
  chShort = new Float32Array(12);
  chLong = new Float32Array(12);
  frames = 0;
  private ring = new Float32Array(KF * 12);

  /** call at 10 Hz while music is present; returns true when the estimate was refreshed */
  push(chroma: ArrayLike<number>): boolean {
    const o = (this.frames % KF) * 12; for (let c = 0; c < 12; c++) this.ring[o + c] = chroma[c];
    this.frames++;
    for (let c = 0; c < 12; c++) { this.chShort[c] = ema(this.chShort[c], chroma[c], 4, 0.1); this.chLong[c] = ema(this.chLong[c], chroma[c], 40, 0.1); }
    if (this.frames % 5 === 0) return this.detect();
    return false;
  }

  /** shorter key window until the 8 s ring refills */
  restart() { this.frames = 0; }

  private detect(): boolean {
    const n = Math.min(this.frames, KF); if (n < 15) return false;
    const sum = this.sum; sum.fill(0);
    for (let f = 0; f < n; f++) for (let c = 0; c < 12; c++) sum[c] += this.ring[f * 12 + c];
    const sc: { t: number; m: boolean; r: number }[] = [];
    for (let t = 0; t < 12; t++) { sc.push({ t, m: false, r: pearson(sum, KS_MAJ, t) }); sc.push({ t, m: true, r: pearson(sum, KS_MIN, t) }); }
    sc.sort((a, b) => b.r - a.r);
    const best = sc[0], relT = best.m ? (best.t + 3) % 12 : (best.t + 9) % 12;
    const second = sc.find(s => !(s.t === relT && s.m !== best.m) && s !== best)!;
    this.tonic = best.t; this.minor = best.m; this.r = best.r;
    this.conf = clamp((best.r - 0.2) / 0.6, 0, 1) * clamp((best.r - second.r) / 0.12, 0.3, 1);
    return true;
  }
}
