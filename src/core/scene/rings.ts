import { TAU, ar, clamp, ema, type Rng } from '../math';
import { disc, petalPath, type Ctx2D, type Ornament, type Pt, type SceneEnv } from './env';

/** FLAT / sustained phrases: breathing concentric rings or a dot lattice around a rosette. */
export class Rings implements Ornament {
  readonly kind = 'rings';
  x: number; y: number; private y0: number;
  private lat: boolean; private sp: number; private n: number; private sc: number; private ph: number;
  private grow = 0; private breath = 0.3; private lw = 1; private Rmax: number; private ros: number;

  constructor(private env: SceneEnv, x: number, y: number, rng: Rng) {
    const UZ = env.g.UZ;
    this.x = x; this.y = y; this.y0 = y;
    this.lat = rng() < 0.4; this.sp = UZ * (0.03 + 0.017 * rng()); this.n = 12 + Math.floor(rng() * 6);
    this.sc = [0, 6, 8, 12][Math.floor(rng() * 4)]; this.ph = rng() * 10;
    this.Rmax = UZ * (0.5 + 0.15 * rng()); this.ros = [6, 8, 12][Math.floor(rng() * 3)];
  }
  update(dt: number) {
    const { F, reduced, g, bpm } = this.env;
    this.grow = Math.min(1, this.grow + dt / (reduced ? 4 : 2));
    this.breath = ar(this.breath, F.env + 0.45 * F.pulse, dt, 0.03, 0.3); // breathes with RMS, kicks push it
    this.ph += dt * (0.18 + bpm / 600) * (reduced ? 0.35 : 1);
    this.lw = ema(this.lw, (0.8 + 1.8 * F.lowS) * g.SW, 0.15, dt);
    this.y = ema(this.y, clamp(this.y0 + (0.5 - F.cenS) * g.H * 0.08, g.H * 0.3, g.H * 0.7), 3, dt);
  }
  draw(c: Ctx2D) {
    const { x, y } = this, ge = 1 - Math.pow(1 - this.grow, 2), R = this.Rmax * ge * (0.85 + 0.3 * this.breath);
    if (this.lat) {
      const L = this.sp * 1.15, k = TAU / (L * 6);
      c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 0.8;
      const m = Math.ceil(R / L);
      for (let gx = -m; gx <= m; gx++) for (let gy = -m; gy <= m; gy++) {
        const px = x + gx * L, py = y + gy * L, d = Math.hypot(px - x, py - y); if (d > R) continue;
        const fall = 1 - d / R, amp = Math.cos(gx * L * k + this.ph * 2) * Math.cos(gy * L * k - this.ph * 1.6);
        const r = (0.3 + 1.7 * Math.abs(amp) * (0.35 + 0.9 * this.breath)) * fall * (L / 7);
        c.fillStyle = `rgba(255,255,255,${0.5 + 0.5 * fall})`; disc(c, px, py, r);
        if (((gx + gy) & 1) === 0 && fall > 0.25) {
          c.beginPath(); c.moveTo(px - L * 0.5, py); c.lineTo(px, py - L * 0.5); c.lineTo(px + L * 0.5, py); c.lineTo(px, py + L * 0.5); c.closePath(); c.stroke();
        }
      }
    } else {
      const fr = (this.ph * 0.5) % 1;
      for (let i = 0; i < this.n; i++) {
        const r = (i + fr) * this.sp * (0.8 + 0.5 * this.breath); if (r > R || r < 1) continue;
        const al = (0.25 + 0.75 * (0.5 + 0.5 * Math.cos(i * 0.9 - this.ph * 3))) * Math.pow(1 - r / R, 0.5);
        c.strokeStyle = `rgba(255,255,255,${al})`; c.lineWidth = this.lw * (i % 3 === 0 ? 1.4 : 0.8);
        c.beginPath();
        const amp = this.sc ? this.sp * 0.22 * (0.3 + this.breath) : 0;
        for (let s = 0; s <= 120; s++) {
          const a = s / 120 * TAU, rr = r + amp * Math.sin(a * this.sc + this.ph * (i % 2 ? 1 : -1));
          const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
          if (s) c.lineTo(px, py); else c.moveTo(px, py);
        }
        c.stroke();
      }
    }
    // central rosette medallion
    const cr = this.sp * 2.2 * ge * (0.8 + 0.4 * this.breath);
    for (let k = 0; k < this.ros; k++) {
      petalPath(c, x, y, k / this.ros * TAU + this.ph * 0.2, cr * 0.25, cr, cr * 0.32);
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 0.9; c.stroke();
    }
    c.fillStyle = '#fff'; disc(c, x, y, cr * 0.22);
  }
  anchors(): Pt[] {
    const r = this.Rmax * 0.7, out = [{ x: this.x, y: this.y }];
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + 0.5 + this.ph * 0.1; out.push({ x: this.x + Math.cos(a) * r, y: this.y + Math.sin(a) * r }); }
    return out;
  }
}
