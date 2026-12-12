import type { Features } from '../features';
import type { Grid } from '../types';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface Pt { x: number; y: number }

/** What an ornament may read about the world. Implemented by the Visualizer. */
export interface SceneEnv {
  readonly g: Grid;
  readonly F: Features;
  readonly bpm: number;
  readonly reduced: boolean;
  /** loudest smoothed RMS of the current phrase */
  readonly phrasePeak: number;
  /** true while the falling (dripping) phase runs */
  readonly falling: boolean;
  /** loudness reference of the breakdown, if one is running */
  readonly gapRef: number | null;
}

export interface Ornament {
  readonly kind: string;
  update(dt: number): void;
  draw(c: Ctx2D): void;
  anchors(): Pt[];
}

export function petalPath(c: Ctx2D, x: number, y: number, a: number, r0: number, len: number, wid: number) {
  const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca;
  const bx = x + ca * r0, by = y + sa * r0, tx = x + ca * (r0 + len), ty = y + sa * (r0 + len);
  c.beginPath(); c.moveTo(bx, by);
  c.bezierCurveTo(bx + ca * len * 0.3 + nx * wid, by + sa * len * 0.3 + ny * wid, tx - ca * len * 0.35 + nx * wid * 0.8, ty - sa * len * 0.35 + ny * wid * 0.8, tx, ty);
  c.bezierCurveTo(tx - ca * len * 0.35 - nx * wid * 0.8, ty - sa * len * 0.35 - ny * wid * 0.8, bx + ca * len * 0.3 - nx * wid, by + sa * len * 0.3 - ny * wid, bx, by);
  c.closePath();
}
export function disc(c: Ctx2D, x: number, y: number, r: number) { c.beginPath(); c.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); c.fill(); }
