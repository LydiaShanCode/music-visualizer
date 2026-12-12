import { clamp } from '../math';
import type { Ctx2D } from './env';

/** 4-point glyph accent */
export class Sparkle {
  t = 0;
  private rot: number; private vy: number;
  constructor(private x: number, private y: number, private s: number, readonly life: number, reduced: boolean) {
    this.rot = Math.random() < 0.75 ? 0 : Math.PI / 4;
    this.vy = reduced ? 0 : -(0.8 + Math.random() * 2);
  }
  update(dt: number) { this.t += dt; this.y += this.vy * dt; }
  draw(c: Ctx2D) {
    const k = Math.sin(Math.PI * clamp(this.t / this.life, 0, 1)), s = this.s * Math.pow(k, 0.6); if (s < 0.6) return;
    c.save(); c.translate(this.x, this.y); c.rotate(this.rot); c.fillStyle = '#fff';
    const star = (s: number, w: number) => {
      c.beginPath(); c.moveTo(s, 0); c.quadraticCurveTo(w, w, 0, s); c.quadraticCurveTo(-w, w, -s, 0);
      c.quadraticCurveTo(-w, -w, 0, -s); c.quadraticCurveTo(w, -w, s, 0); c.fill();
    };
    star(s, s * 0.12);
    if (this.s > 5) { c.rotate(Math.PI / 4); c.globalAlpha = 0.55; star(s * 0.42, s * 0.08); c.globalAlpha = 1; }
    c.restore();
  }
}
