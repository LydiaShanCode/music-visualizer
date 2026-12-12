import { TAU, clamp, ema, type Rng } from '../math';
import { disc, petalPath, type Ctx2D, type Ornament, type Pt, type SceneEnv } from './env';

/** ARCH phrases: rays whose length follows loudness, with a flower that opens at the phrase peak. */
export class Starburst implements Ornament {
  readonly kind = 'burst';
  x: number; y: number; private y0: number; private bloomT: number;
  private rays: { a: number; m: number; w: number; al: number; bead: number }[] = [];
  private maxR: number; private core: number; private pet: number; private rot: number; private spin: number;
  private len = 0; private open = 0; private bloom = 0; private lw = 1; private beads: boolean;

  constructor(private env: SceneEnv, x: number, y: number, rng: Rng, fast: boolean) {
    this.bloomT = fast ? 0.3 : 1.4; this.x = x; this.y = y; this.y0 = y;
    const n = [32, 40, 48, 56, 64][Math.floor(rng() * 5)], pat = [1, 0.4, 0.68, 0.4];
    for (let i = 0; i < n; i++) {
      const p = pat[i % 4];
      this.rays.push({ a: i / n * TAU + (rng() - 0.5) * 0.03, m: p * (0.85 + 0.3 * rng()), w: p === 1 ? 1.25 : 0.75, al: p === 1 ? 1 : 0.7, bead: p === 1 && rng() < 0.55 ? 0.5 + rng() * 0.4 : 0 });
    }
    const UZ = env.g.UZ;
    this.maxR = UZ * (0.55 + 0.2 * rng()); this.core = UZ * (0.016 + 0.007 * rng());
    this.pet = [6, 8, 10, 12][Math.floor(rng() * 4)]; this.rot = rng() * TAU; this.spin = (rng() < 0.5 ? -1 : 1) * 0.04;
    this.beads = rng() < 0.6;
  }
  update(dt: number) {
    const { F, reduced, g } = this.env;
    this.bloom = Math.min(1, this.bloom + dt / (reduced ? this.bloomT * 2.5 : this.bloomT));
    const be = 1 - Math.pow(1 - this.bloom, 3);
    this.len = ema(this.len, this.maxR * (0.3 + 0.75 * F.env) * be, 0.05, dt);              // ray length ← live RMS
    const pk = this.env.phrasePeak;
    const openT = pk > 1e-5 ? Math.pow(clamp(F.rmsS / pk, 0, 1), 2.2) : 0;                 // opens at the phrase peak
    this.open = ema(this.open, openT * be, 0.35, dt);
    this.rot += this.spin * dt * (reduced ? 0.3 : 1);
    this.lw = ema(this.lw, (0.6 + 1.2 * F.lowS) * g.SW, 0.1, dt);                           // bass → stroke width
    const ty = clamp(this.y0 + (0.5 - F.cenS) * g.H * 0.08, g.H * 0.3, g.H * 0.7);          // centroid → height
    this.y = ema(this.y, ty, 3, dt);
  }
  draw(c: Ctx2D) {
    const F = this.env.F, { x, y } = this;
    const R = this.len * (1 + 0.22 * F.pulse), core = this.core * (0.8 + 0.5 * F.lowS + 0.5 * F.pulse) * Math.min(1, this.bloom * 2); // kick → rays jump
    const g = c.createRadialGradient(x, y, 0, x, y, Math.max(1, R * 0.85));
    g.addColorStop(0, 'rgba(255,255,255,0.14)'); g.addColorStop(0.5, 'rgba(255,255,255,0.04)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; disc(c, x, y, R * 0.85);
    for (const r of this.rays) {
      const a = r.a + this.rot, L = R * r.m, ca = Math.cos(a), sa = Math.sin(a);
      const x1 = x + ca * core * 2.1, y1 = y + sa * core * 2.1, x2 = x + ca * L, y2 = y + sa * L;
      const lg = c.createLinearGradient(x1, y1, x2, y2);
      lg.addColorStop(0, `rgba(255,255,255,${r.al})`); lg.addColorStop(0.55, `rgba(255,255,255,${r.al * 0.55})`); lg.addColorStop(1, 'rgba(255,255,255,0.04)');
      c.strokeStyle = lg; c.lineWidth = r.w * this.lw * 0.6;
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      if (r.bead) { c.fillStyle = '#fff'; disc(c, x + ca * L * r.bead, y + sa * L * r.bead, 0.7 + this.lw * 0.45); }
    }
    if (this.beads) {
      c.fillStyle = 'rgba(255,255,255,0.9)'; const n = this.rays.length / 2, rr = R * 0.6;
      for (let i = 0; i < n; i++) { const a = i / n * TAU - this.rot * 0.5; disc(c, x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0.55); }
    }
    const o = this.open;
    if (o > 0.02) {
      for (let layer = 0; layer < 2; layer++) {
        const off = layer ? Math.PI / this.pet : 0, sc = layer ? 0.7 : 1;
        for (let k = 0; k < this.pet; k++) {
          const a = k / this.pet * TAU + off - this.rot * 0.3;
          petalPath(c, x, y, a, core * 1.1, core * (1.2 + 3.6 * o) * sc, core * (0.25 + 0.75 * o) * sc);
          c.fillStyle = `rgba(255,255,255,${layer ? 0.06 : 0.14})`; c.fill();
          c.strokeStyle = `rgba(255,255,255,${layer ? 0.55 : 1})`; c.lineWidth = 0.8 + 0.3 * this.lw; c.stroke();
        }
      }
    }
    c.fillStyle = 'rgba(255,255,255,0.95)'; disc(c, x, y, core);
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1; c.beginPath(); c.arc(x, y, core * 1.5 + 1, 0, TAU); c.stroke();
  }
  anchors(): Pt[] {
    const out = [{ x: this.x, y: this.y }];
    this.rays.forEach((r, i) => {
      if (r.m > 0.85 && i % 8 === 0) { const a = r.a + this.rot, L = this.len * r.m * 0.8; out.push({ x: this.x + Math.cos(a) * L, y: this.y + Math.sin(a) * L }); }
    });
    return out;
  }
}
