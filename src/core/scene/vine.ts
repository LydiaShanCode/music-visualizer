import { TAU, angDiff, type Rng } from '../math';
import { disc, petalPath, type Ctx2D, type Ornament, type Pt, type SceneEnv } from './env';

interface Branch {
  pts: number[]; h: number; depth: number; len: number; maxLen: number;
  state: 0 | 1 | 2; side: number; curlK: number; curlAcc: number; ph: number; tsd: number;
}
interface Leaf { x: number; y: number; a: number; s: number; g: number }

/** RISING phrases: a vine grows toward a target, in surges on kicks, curling into scrolls. */
export class Vine implements Ornament {
  readonly kind = 'vine';
  private br: Branch[] = [];
  private leaves: Leaf[] = [];
  private budget: number; private acc = 0;

  constructor(private env: SceneEnv, x: number, y: number, h: number, private tx: number, private ty: number, private rng: Rng) {
    const d = Math.hypot(tx - x, ty - y);
    this.budget = 10 * env.g.SW;
    this.addBranch(x, y, h, 0, d * (1.05 + 0.25 * rng()), rng() < 0.5 ? -1 : 1);
  }
  private width(depth: number) {
    const F = this.env.F;
    return (depth === 0 ? 0.9 + 2.2 * F.lowS : depth === 1 ? 0.8 + 0.7 * F.lowS : 0.7) * this.env.g.SW;
  }
  private addBranch(x: number, y: number, h: number, depth: number, maxLen: number, side: number) {
    if (this.br.length >= 48) return null;
    const b: Branch = { pts: [x, y, this.width(depth)], h, depth, len: 0, maxLen, state: 0, side, curlK: 0, curlAcc: 0, ph: this.rng() * TAU, tsd: side };
    this.br.push(b); return b;
  }
  update(dt: number) {
    for (const l of this.leaves) l.g = Math.min(1, l.g + dt * 1.2);
    if (this.env.falling) return;
    // growth comes in surges: each kick adds a push (spent fast), loudness adds a slow creep between
    const k = this.env.reduced ? 0.4 : 1, burst = Math.min(this.budget, dt * 80 * k); this.budget -= burst;
    this.acc += (0.8 + 2.5 * this.env.F.env) * k * dt + burst;
    const ds = 0.7, steps = Math.min(40, Math.floor(this.acc / ds)); this.acc -= steps * ds;
    for (let s = 0; s < steps; s++) for (let j = 0; j < this.br.length; j++) { const b = this.br[j]; if (b.state !== 2) this.step(b, ds); }
  }
  private step(b: Branch, ds: number) {
    const { F, g } = this.env;
    const p = b.pts, n = p.length; let x = p[n - 3], y = p[n - 2];
    if (b.state === 0) {
      const wob = (0.016 + 0.05 * F.cenS) * (b.depth ? 1.6 : 1);
      let k = Math.sin(b.len * 0.06 + b.ph) * wob;
      if (b.depth === 0) k += angDiff(b.h, Math.atan2(this.ty - y, this.tx - x)) * 0.035; else k += b.side * 0.018;
      b.h += k * ds; b.len += ds;
      if (b.len >= b.maxLen || (b.depth === 0 && Math.hypot(this.tx - x, this.ty - y) < g.U * 0.04)) { b.state = 1; b.curlK = b.depth ? 0.12 : 0.06; }
    } else {
      const tight = 0.04 + 0.22 * F.cenS;                     // brighter → tighter scroll
      b.curlK = Math.min(1.3, b.curlK * (1 + tight * ds)); b.h += b.side * b.curlK * ds; b.curlAcc += b.curlK * ds;
      if (b.curlAcc > TAU * 1.6) b.state = 2;
    }
    x += Math.cos(b.h) * ds; y += Math.sin(b.h) * ds;
    const wt = b.state === 1 ? Math.max(0.6, p[n - 1] * 0.975) : this.width(b.depth);
    p.push(x, y, p[n - 1] + (wt - p[n - 1]) * 0.08);
    if (x < -6 || y < -6 || x > g.W + 6 || y > g.H + 6) b.state = 2;
  }
  /** a kick: spend a burst of growth */
  push(n: number) { this.budget = Math.min(this.budget + n * this.env.g.SW, 50 * this.env.g.SW); }
  /** an off-beat attack (hat, snare, stab) curls a short tendril off a growing tip */
  tendril() {
    const g = this.br.filter(b => b.state === 0 && b.depth < 2); if (!g.length) return false;
    const trunk = g.find(b => b.depth === 0), b = trunk && this.rng() < 0.7 ? trunk : g[Math.floor(this.rng() * g.length)];
    const p = b.pts, n = p.length, x = p[n - 3], y = p[n - 2]; b.tsd = -b.tsd;
    const SW = this.env.g.SW;
    const nb = this.addBranch(x, y, b.h + b.tsd * (0.8 + 0.4 * this.rng()), b.depth + 1, ((b.depth ? 4 : 7) + this.rng() * (b.depth ? 5 : 12)) * SW, b.tsd);
    if (nb && this.rng() < 0.5) this.leaves.push({ x, y, a: b.h - b.tsd * 1.1, s: 1.8 + this.env.F.lowS * 1.5 + this.rng() * 1.6, g: 0 });
    return !!nb;
  }
  /** a strong accent: a full new branch */
  split() {
    const g = this.br.filter(b => b.state === 0); if (!g.length) return false;
    const b = g[Math.floor(this.rng() * g.length)], p = b.pts, n = p.length, side = this.rng() < 0.5 ? -1 : 1;
    return !!this.addBranch(p[n - 3], p[n - 2], b.h + side * 0.75, Math.min(2, b.depth + 1), Math.max(10, (b.maxLen - b.len) * 0.6) + this.rng() * 12, side);
  }
  draw(c: Ctx2D) {
    c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.fillStyle = '#fff';
    for (const b of this.br) {
      const p = b.pts, n = p.length / 3; if (n < 2) continue;
      for (let s = 0; s < n - 1; s += 6) {
        const e = Math.min(n - 1, s + 6); c.lineWidth = p[s * 3 + 2];
        c.beginPath(); c.moveTo(p[s * 3], p[s * 3 + 1]); for (let j = s + 1; j <= e; j++) c.lineTo(p[j * 3], p[j * 3 + 1]); c.stroke();
      }
      if (b.state === 0) disc(c, p[p.length - 3], p[p.length - 2], p[p.length - 1] * 0.7 + 0.7);
    }
    for (const l of this.leaves) {
      if (l.g < 0.05) continue;
      petalPath(c, l.x, l.y, l.a, 0.4, l.s * 2.4 * l.g, l.s * 0.85 * l.g);
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 0.8; c.stroke();
    }
  }
  anchors(): Pt[] {
    const out: Pt[] = [];
    for (const b of this.br) if (b.depth === 0 || this.rng() < 0.15) { const p = b.pts; out.push({ x: p[p.length - 3], y: p[p.length - 2] }); }
    return out;
  }
  randomPoint(): Pt {
    const b = this.br[Math.floor(this.rng() * this.br.length)], p = b.pts, k = Math.floor(this.rng() * p.length / 3) * 3;
    return { x: p[k], y: p[k + 1] };
  }
}
