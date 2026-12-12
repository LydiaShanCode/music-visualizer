import { ar, clamp, ema } from './math';
import type { AudioFrame } from './types';

/**
 * Per-frame audio features: loudness, spectral centroid, band energies, chroma,
 * onsets and kicks, plus a presence gate that tells music from room noise.
 */
export class Features {
  rms = 0; rmsS = 0; rmsN = 0; rmsNS = 0; rmsPeak = 0.02; rmsAvg = 0.02;
  cenHz = 0; cen = 0.5; cenS = 0.5;
  flux = 0; fluxN = 0; fluxPeak = 1; fluxMean = 0; prevFluxN = 0;
  low = 0; mid = 0; high = 0; lowS = 0; midS = 0; highS = 0;
  lowPk = 1e-3; midPk = 1e-3; highPk = 1e-3;
  chroma = new Float32Array(12);
  onset = false; lastOnset = 0; lastOnsetRaw = -9; active = false;
  floor = 0.001; quietT = 0; env = 0; pulse = 0;
  kick = false; lastKick = -9; lfPk = 0.3; lfMean = 0; prevLf = 0;

  private sr = 0;
  private nb = 0;
  private mag = new Float32Array(0);
  private binPc = new Int8Array(0);
  private binBand = new Int8Array(0);
  private binW = new Float32Array(0);
  private pmagF = new Float32Array(512);
  private kickBin = 3;
  private chTmp = new Float32Array(12);

  private setup(sr: number, nb: number) {
    this.sr = sr; this.nb = nb;
    this.mag = new Float32Array(nb); this.binPc = new Int8Array(nb); this.binBand = new Int8Array(nb); this.binW = new Float32Array(nb);
    this.kickBin = Math.max(2, Math.round(150 / (sr / 1024)));
    const hz = sr / (nb * 2);
    for (let i = 0; i < nb; i++) {
      const f = i * hz;
      // octave-aligned band (C3−½ st … C8−½ st) so every pitch class gets equal coverage
      this.binPc[i] = (f >= 127.1 && f < 4067) ? ((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12 : -1;
      this.binW[i] = 400 / Math.max(f, 1); // equal weight per semitone, not per bin
      this.binBand[i] = f < 20 ? -1 : f < 250 ? 0 : f < 2000 ? 1 : f < 12000 ? 2 : -1;
    }
  }

  /** `frame` null means nothing is listening: nothing to draw. */
  analyze(frame: AudioFrame | null, dt: number, now: number) {
    this.onset = false;
    this.kick = false;
    if (!frame) {
      this.rms = 0; this.rmsN = 0; this.low = this.mid = this.high = 0; this.fluxN = 0; this.active = false;
    } else {
      const { timeDomain: tdom, freqDb: fdb, fastFreqDb: fdbF, sampleRate } = frame;
      const NB = fdb.length;
      if (sampleRate !== this.sr || NB !== this.nb) this.setup(sampleRate, NB);
      const { mag, binPc, binBand, binW, pmagF, chTmp } = this;
      let ss = 0; for (let i = 0; i < tdom.length; i++) { const v = tdom[i]; ss += v * v; }
      const rms = Math.sqrt(ss / tdom.length);
      const hz = sampleRate / (NB * 2); let num = 0, den = 0, flux = 0, e0 = 0, e1 = 0, e2 = 0; chTmp.fill(0);
      for (let i = 1; i < NB; i++) {
        const db = fdb[i], m = db > -140 ? Math.pow(10, db / 20) : 0;
        num += i * m; den += m;
        const e = m * m, b = binBand[i]; if (b === 0) e0 += e; else if (b === 1) e1 += e; else if (b === 2) e2 += e;
        mag[i] = m;
      }
      // chroma from spectral peaks: interpolate each peak's true frequency (bins are ~22 Hz wide,
      // wider than a semitone below ~370 Hz), then fold to its pitch class
      let mmax = 0; for (let i = 1; i < NB; i++) if (binPc[i] >= 0 && mag[i] > mmax) mmax = mag[i];
      for (let i = 2; i < NB - 1; i++) {
        if (binPc[i] < 0) continue; const b = mag[i];
        if (b < mmax * 0.03 || b <= mag[i - 1] || b < mag[i + 1]) continue;
        const a = fdb[i - 1], bb = fdb[i], c = fdb[i + 1], d = a - 2 * bb + c;
        const fr = (i + (d < 0 ? 0.5 * (a - c) / d : 0)) * hz;
        const pc = ((Math.round(12 * Math.log2(fr / 440)) + 69) % 12 + 12) % 12;
        chTmp[pc] += b * binW[i];
      }
      // transients from the unsmoothed analyser: overall flux (onsets) and sub-150 Hz flux (kicks)
      let lflux = 0;
      for (let i = 1; i < fdbF.length; i++) {
        const db = fdbF[i], lm = db > -140 ? Math.log1p(Math.pow(10, db / 20) * 1000) : 0, d = lm - pmagF[i]; pmagF[i] = lm;
        if (d > 0) { flux += d; if (i <= this.kickBin) lflux += d; }
      }
      this.rms = rms;
      // presence gate: learn the room / line noise floor only while nothing musical is happening,
      // and call it music when it is above that floor AND has attacks (or is clearly loud)
      if (rms < this.floor) this.floor = ema(this.floor, rms, 0.4, dt);
      else if (!this.active && rms < this.floor * 6) this.floor = ema(this.floor, rms, 2.5, dt);
      else if (rms < this.floor * 1.6) this.floor = ema(this.floor, rms, 4, dt);
      const gOn = this.floor * 2.4 + 0.0025, gOff = this.floor * 1.7 + 0.0018;
      const rhythmic = now - this.lastOnsetRaw < 2;
      if (rms > gOn && (rhythmic || rms > gOn * 3)) { this.active = true; this.quietT = 0; }
      else if (rms < gOff || !rhythmic) { this.quietT += dt; if (this.quietT > 0.3) this.active = false; }
      else this.quietT = 0;
      this.rmsPeak = Math.max(rms, this.rmsPeak * Math.exp(-dt / 25), 0.01); this.rmsN = clamp(rms / this.rmsPeak, 0, 1);
      if (this.active) this.rmsAvg = ema(this.rmsAvg, rms, 8, dt);
      this.cenHz = den > 1e-9 ? num / den * hz : 0;
      this.cen = clamp(Math.log2(Math.max(this.cenHz, 1) / 150) / Math.log2(40), 0, 1);
      this.flux = flux; this.fluxPeak = Math.max(flux, this.fluxPeak * Math.exp(-dt / 10), 1); this.fluxN = flux / this.fluxPeak;
      const lo = Math.sqrt(e0), mi = Math.sqrt(e1), hi = Math.sqrt(e2);
      this.lowPk = Math.max(lo, this.lowPk * Math.exp(-dt / 15), 1e-4);
      this.midPk = Math.max(mi, this.midPk * Math.exp(-dt / 15), 1e-4);
      this.highPk = Math.max(hi, this.highPk * Math.exp(-dt / 15), 1e-4);
      this.low = lo / this.lowPk; this.mid = mi / this.midPk; this.high = hi / this.highPk;
      let mx = 1e-9; for (let c = 0; c < 12; c++) mx = Math.max(mx, chTmp[c]);
      for (let c = 0; c < 12; c++) this.chroma[c] = chTmp[c] / mx;
      this.fluxMean = ema(this.fluxMean, this.fluxN, 0.35, dt);
      const thr = this.fluxMean * 1.35 + 0.1;
      if (this.fluxN > thr && this.prevFluxN <= thr && now - this.lastOnsetRaw > 0.11) {
        this.lastOnsetRaw = now; if (this.active) { this.onset = true; this.lastOnset = now; }
      }
      this.prevFluxN = this.fluxN;
      this.lfPk = Math.max(lflux, this.lfPk * Math.exp(-dt / 8), 0.3); const lfn = lflux / this.lfPk;
      this.lfMean = ema(this.lfMean, lfn, 0.3, dt);
      const kt = this.lfMean * 1.4 + 0.2;
      if (this.active && lfn > kt && this.prevLf <= kt && now - this.lastKick > 0.18) { this.kick = true; this.lastKick = now; }
      this.prevLf = lfn;
      if (!this.active) { this.low *= 0.5; this.high *= 0.5; }
    }
    this.rmsS = ema(this.rmsS, this.rms, 0.12, dt); this.rmsNS = ema(this.rmsNS, this.rmsN, 0.1, dt);
    this.env = ar(this.env, this.active ? this.rmsN : 0, dt, 0.03, 0.3);
    this.pulse *= Math.exp(-dt / 0.14);
    this.cenS = ema(this.cenS, this.cen, 1.2, dt);
    this.lowS = ema(this.lowS, this.low, 0.15, dt); this.midS = ema(this.midS, this.mid, 0.15, dt); this.highS = ema(this.highS, this.high, 0.2, dt);
  }
}
