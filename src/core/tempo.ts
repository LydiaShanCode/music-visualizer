import { clamp } from './math';

/** Tempo by autocorrelation of the onset envelope (60 Hz ticks, 8 s window), with hysteresis. */
export class TempoTracker {
  bpm = 120;
  private cand = 0;
  private candN = 0;
  private lin = new Float32Array(480);
  private r = new Float32Array(56);

  /**
   * `oenvAt(k)` returns the onset envelope k ticks ago. Returns 'jump' when the tempo
   * changed by more than 8 % (a hint that the song changed).
   */
  estimate(oenvAt: (k: number) => number): 'none' | 'steady' | 'jump' {
    const n = 480, o = this.lin;
    let m = 0; for (let k = 0; k < n; k++) { o[k] = oenvAt(n - 1 - k); m += o[k]; } m /= n;
    let r0 = 0; for (let k = 0; k < n; k++) r0 += (o[k] - m) ** 2; r0 /= n; if (r0 < 1e-6) return 'none';
    const r = this.r; let best = -1e9, bL = 0;
    for (let L = 19; L <= 53; L++) {
      let s = 0; for (let k = 0; k < n - L; k++) s += (o[k] - m) * (o[k + L] - m);
      r[L] = s / (n - L);
      const w = Math.exp(-0.5 * (Math.log2((3600 / L) / 120) / 0.9) ** 2); // prior centred on 120 bpm
      if (L >= 20 && L <= 52 && r[L] * w > best) { best = r[L] * w; bL = L; }
    }
    if (!bL || r[bL] / r0 < 0.06) return 'none';
    const den = r[bL - 1] - 2 * r[bL] + r[bL + 1];
    const Lf = den < 0 ? bL + 0.5 * (r[bL - 1] - r[bL + 1]) / den : bL;
    const cand = clamp(3600 / Lf, 70, 180);
    if (Math.abs(cand - this.bpm) / this.bpm < 0.06) { this.bpm = this.bpm * 0.8 + cand * 0.2; this.candN = 0; return 'steady'; }
    if (Math.abs(cand - this.cand) / cand < 0.04) this.candN++; else { this.cand = cand; this.candN = 1; }
    if (this.candN >= 3) {
      const jump = Math.abs(cand - this.bpm) / this.bpm; this.bpm = cand; this.candN = 0;
      if (jump > 0.08) return 'jump';
    }
    return 'steady';
  }
}
