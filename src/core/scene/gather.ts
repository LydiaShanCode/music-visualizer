import { TAU, clamp, ema, type Rng } from '../math';
import { disc, type Ctx2D, type Ornament, type Pt, type SceneEnv } from './env';

/** Breakdown + riser: streaks pulled in toward the focal point, building to the drop. */
export class Gather implements Ornament {
  readonly kind = 'gather';
  private t = 0; private rise = 0; private cen0: number; private R: number; private ph: number;
  private pr: { a: number; k: number; l: number }[] = [];

  constructor(private env: SceneEnv, public x: number, public y: number, rng: Rng) {
    this.cen0 = env.F.cenS; this.R = env.g.UZ * 0.62; this.ph = rng() * TAU;
    for (let i = 0; i < 72; i++) this.pr.push({ a: i / 72 * TAU + (rng() - 0.5) * 0.06, k: 0.55 + 0.45 * rng(), l: 0.03 + 0.06 * rng() });
  }
  update(dt: number) {
    const { F, g, bpm, reduced } = this.env;
    this.t += dt; const prog = clamp(this.t / (8 * 60 / bpm), 0, 1);
    const ref = this.env.gapRef ?? 1e-3;
    const riser = clamp((F.cenS - this.cen0) * 5 + (F.rmsS / ref) * 0.7 + F.fluxN * 0.25, 0, 1); // brighter + louder = closer to the drop
    this.rise = ema(this.rise, F.active ? riser : 0, 0.2, dt);
    this.R = ema(this.R, g.UZ * 0.62 * (1 - 0.7 * Math.max(prog * 0.5, this.rise)), 0.15, dt);
    this.ph += dt * (0.2 + this.rise) * (reduced ? 0.3 : 1);
  }
  draw(c: Ctx2D) {
    const { x, y } = this, { UZ, SW } = this.env.g, al = 0.35 + 0.65 * this.rise;
    c.lineWidth = (0.9 + 0.7 * this.rise) * SW;
    for (const p of this.pr) {
      const a = p.a + this.ph * 0.15, r = this.R * p.k, r2 = r + UZ * p.l * (0.5 + this.rise), ca = Math.cos(a), sa = Math.sin(a);
      const g = c.createLinearGradient(x + ca * r, y + sa * r, x + ca * r2, y + sa * r2);
      g.addColorStop(0, `rgba(255,255,255,${al})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.strokeStyle = g; c.beginPath(); c.moveTo(x + ca * r, y + sa * r); c.lineTo(x + ca * r2, y + sa * r2); c.stroke();
    }
    c.fillStyle = `rgba(255,255,255,${0.3 + 0.7 * this.rise})`; disc(c, x, y, UZ * 0.008 * (1 + 4 * this.rise));
  }
  anchors(): Pt[] { return [{ x: this.x, y: this.y }]; }
}
