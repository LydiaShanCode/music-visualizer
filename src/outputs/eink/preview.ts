import type { DotFrame, VisEvent } from '../../core/types';
import type { Output } from '../types';
import { pack1bpp, pack2bpp } from './pack';
import { panelById, type PanelSpec } from './panels';
import { RefreshPolicy, type RefreshKind, type RefreshMode } from './policy';
import { invert, rasterize, type PanelImage } from './raster';
import { MemoryTransport, type FrameTransport } from './transport';

const PAPER = [233, 231, 224], INK = [29, 29, 31];
const GREYS4 = [PAPER, [176, 174, 168], [110, 109, 106], INK];

/**
 * Shows, in the browser, what an e-paper panel would show: panel resolution, 1-bit or
 * 4-grey, redrawn only when the refresh policy says so, with the flash of a full
 * refresh and the faint ghosting of partial ones. Every refresh is also packed in the
 * panel's byte format and handed to a transport, ready for real hardware.
 */
export class EinkPreviewOutput implements Output {
  readonly name = 'eink';
  panel: PanelSpec;
  readonly policy = new RefreshPolicy();
  transport: FrameTransport = new MemoryTransport();
  private ctx: CanvasRenderingContext2D;
  private buf: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private shown: PanelImage | null = null;
  private residue: PanelImage | null = null;
  private flash: { t0: number; dur: number } | null = null;
  private latest: DotFrame | null = null;
  private scratch: PanelImage | undefined;
  private seq = 0;
  private lastKind: RefreshKind = 'none';
  private cssW = 1; private cssH = 1; private dpr = 1;

  constructor(private canvas: HTMLCanvasElement, panelId = '4in2', private label?: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    this.buf = document.createElement('canvas'); this.bctx = this.buf.getContext('2d')!;
    this.panel = panelById(panelId);
    this.applyPanel();
  }

  setPanel(id: string) { this.panel = panelById(id); this.applyPanel(); this.shown = null; }
  setMode(m: RefreshMode) { this.policy.opts.mode = m; }

  private applyPanel() {
    const p = this.panel;
    this.buf.width = p.w; this.buf.height = p.h;
    this.policy.opts.partialSecs = p.partialSecs; this.policy.opts.fullSecs = p.fullSecs;
  }

  gridSize() { return { W: Math.floor(this.panel.w / this.panel.cell), H: Math.floor(this.panel.h / this.panel.cell) }; }

  resize(cssW: number, cssH: number, dpr: number) {
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr;
    this.canvas.width = Math.floor(cssW * dpr); this.canvas.height = Math.floor(cssH * dpr);
    this.shown = null;
  }

  setVisible(on: boolean) { this.canvas.style.display = on ? 'block' : 'none'; }

  present(frame: DotFrame, events: VisEvent[], now: number) {
    this.latest = frame;
    let kind = this.policy.update(events, now);
    if (!this.shown) kind = 'full';
    if (kind !== 'none') this.refresh(kind, now);
    this.paint(now);
  }

  private refresh(kind: Exclude<RefreshKind, 'none'>, now: number) {
    const p = this.panel, f = this.latest!;
    let img = rasterize(f, p.w, p.h, p.cell, p.greys, this.scratch); this.scratch = img;
    if (f.bg !== 0) img = invert(img, p.greys);                // dark backgrounds: light dots on dark paper
    else img = { w: img.w, h: img.h, px: img.px.slice() };
    // a partial refresh leaves a faint trace of what was there; a full one clears it
    this.residue = kind === 'partial' && this.shown ? this.shown : null;
    this.shown = img;
    this.flash = kind === 'full' ? { t0: now, dur: Math.min(1.2, p.fullSecs * 0.4) } : null;
    this.lastKind = kind;
    const bpp = p.greys === 4 ? 2 : 1;
    void this.transport.send({ panel: p, kind, bpp, data: bpp === 2 ? pack2bpp(img) : pack1bpp(img), seq: ++this.seq });
  }

  private paint(now: number) {
    const p = this.panel, img = this.shown; if (!img) return;
    const data = this.bctx.createImageData(p.w, p.h), d = data.data;
    const fl = this.flash ? Math.min(1, (now - this.flash.t0) / this.flash.dur) : 1;
    const phase = fl < 1 ? Math.floor(fl * 4) : -1; // full refresh: invert, black, white, then the image
    const pal = p.greys === 4 ? GREYS4 : [PAPER, PAPER, INK, INK];
    for (let i = 0; i < img.px.length; i++) {
      let c = pal[img.px[i]];
      if (phase === 0) c = pal[3 - img.px[i]];
      else if (phase === 1) c = INK;
      else if (phase === 2) c = PAPER;
      else if (this.residue && img.px[i] === 0 && this.residue.px[i] >= 2) c = [212, 210, 203];
      d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
    }
    if (phase === 3 || phase === -1) this.flash = null;
    this.bctx.putImageData(data, 0, 0);

    const ctx = this.ctx, cw = this.cssW, ch = this.cssH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#2b2b2d'; ctx.fillRect(0, 0, cw, ch);
    const scale = Math.max(1, Math.floor(Math.min((cw - 80) / p.w, (ch - 140) / p.h) * this.dpr) / this.dpr);
    const w = p.w * scale, h = p.h * scale, x = Math.round((cw - w) / 2), y = Math.round((ch - h) / 2) - 10;
    ctx.fillStyle = '#f4f3ef'; ctx.fillRect(x - 18, y - 18, w + 36, h + 46);           // bezel
    ctx.strokeStyle = '#c9c7c0'; ctx.strokeRect(x - 18.5, y - 18.5, w + 37, h + 47);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(this.buf, x, y, w, h);
    ctx.fillStyle = '#8b8a85'; ctx.font = '10px ui-monospace,Menlo,monospace'; ctx.textAlign = 'left';
    ctx.fillText(`${p.label} · ${p.greys === 4 ? '4 grey' : '1-bit'}`, x, y + h + 18);
    ctx.textAlign = 'right';
    ctx.fillText(`${this.lastKind} · partial ${this.policy.partials} · full ${this.policy.fulls}`, x + w, y + h + 18);
    if (this.label) this.label.textContent = `${this.policy.busyFor(now) > 0 ? 'refreshing' : 'idle'}`;
  }
}
