import { inkOn, keyHSL, type HSL } from './color';
import { bayerMap, quantBayer, quantFS } from './dither';
import { Features } from './features';
import { KeyDetector } from './key';
import { TAU, ar, clamp, ema, hash2, lerp, mulberry32, type Rng } from './math';
import type { Ctx2D, Ornament, Pt, SceneEnv } from './scene/env';
import { Gather } from './scene/gather';
import { Rings } from './scene/rings';
import { Sparkle } from './scene/sparkle';
import { Starburst } from './scene/starburst';
import { Vine } from './scene/vine';
import { TempoTracker } from './tempo';
import type { AudioFrame, DitherMode, DotFrame, Grid, RGB, Shape, VisEvent } from './types';

/** A tone canvas at grid resolution. The core draws on it; the host decides what backs it. */
export interface ToneSurface {
  ctx: Ctx2D;
  /** RGBA pixels, W×H×4 */
  read(): Uint8ClampedArray;
}
export type SurfaceFactory = (w: number, h: number) => ToneSurface;

export interface VisSettings {
  dither: DitherMode;
  reduced: boolean;
  bg: number;
}

const TICK = 1 / 60, HN = 1200;
const TONE = new Float32Array(256); for (let i = 0; i < 256; i++) TONE[i] = Math.pow(i / 255, 1.3);

interface PhraseLog { shape: Shape; bars: number; reason: string }

/**
 * Music → dot frame. Pipeline per step:
 *   audio features → tempo / key / novelty → phrase engine → ornaments drawn as a soft
 *   "tone" image at grid resolution → ordered / error-diffusion dither into 4 dot sizes.
 * Displays (WebGL, e-ink, …) consume the resulting DotFrame and the musical events.
 */
export class Visualizer implements SceneEnv {
  readonly settings: VisSettings;
  readonly F = new Features();
  readonly key = new KeyDetector();
  readonly tempo = new TempoTracker();
  get bpm() { return this.tempo.bpm; }
  get reduced() { return this.settings.reduced; }
  get phrasePeak() { return this.comp.peak; }
  get falling() { return this.comp.fall >= 0; }
  get gapRef() { return this.comp.gap ? this.comp.gap.ref : null; }

  now = 0;
  listening = false;
  /** 0..1 presence of music; silence dissolves everything */
  presence = 0;
  g: Grid = { W: 1, H: 1, WH: 1, U: 1, UZ: 1, SW: 1 };

  // ---- 60 Hz tick histories (also read by the debug overlay) ----
  tickN = 0;
  readonly hist = { rms: new Float32Array(HN), nov: new Float32Array(HN), thr: new Float32Array(HN), f: new Float32Array(HN) };
  readonly boundaries: { tick: number; reason: string }[] = [];
  private oenv = new Float32Array(HN);
  private tickAcc = 0; private fsm = 0; private novMean = 0.5; private novVar = 0.3;

  // ---- song change ----
  private songStart = 0; private driftT = 0; private silentT = 0; private pendingNewSong = false;
  lastSong = '-';

  // ---- phrases ----
  readonly P = {
    idx: 0, t0: 0, beats: [] as number[], beatSum: 0, beatN: 0, beatClock: 0,
    live: null as Shape | null, pend: null as Shape | null, pendN: 0,
    transforms: 0, armedB: true, prevShape: 'FLAT' as Shape,
    trans: {} as Record<string, number>, barsHist: {} as Record<number, number>, log: [] as PhraseLog[],
  };
  /** beat prediction: how reliably kicks land on the tempo grid */
  readonly BT = { conf: 0, lastPulse: -9 };

  // ---- composition ----
  readonly comp = {
    elems: [] as Ornament[], sp: [] as Sparkle[], rip: [] as { t: number; x: number; y: number }[],
    shape: 'ARCH' as Shape, focal: { x: 0, y: 0 } as Pt, rng: Math.random as Rng, peak: 0,
    fall: -1, fallDur: 8, gap: null as { ref: number; t0: number } | null, tb: 0, fast: false,
  };

  // ---- colour ----
  readonly ink = { hsl: { h: 40, s: 0, l: 60 } as HSL, from: [200, 200, 200] as RGB, t0: -10, dur: 1.5, cur: [200, 200, 200] as RGB, nudge: 0 };
  /** ghost of the previous phrase */
  private G = { on: false, age: 0, dur: 8, fx: 0, fy: 0, rot: 1, gp: 1, ink0: [200, 200, 200] as RGB };
  private specks: { i: number; t: number; life: number; l: number }[] = [];
  private absentT = 99; private wasActive = false;

  // ---- grid buffers ----
  private surface!: ToneSurface;
  private cur = new Float32Array(1); private cur2 = new Float32Array(1);
  private ghostB = new Float32Array(1); private gtmp = new Float32Array(1);
  private lvC = new Uint8Array(1); private lvG = new Uint8Array(1); private errB = new Float32Array(1);
  private bay = new Float32Array(1); private cellH = new Float32Array(1); private colH = new Float32Array(1);
  private frame!: DotFrame;
  private events: VisEvent[] = [];

  constructor(private makeSurface: SurfaceFactory, settings: Partial<VisSettings> = {}) {
    this.settings = { dither: 'bayer', reduced: false, bg: 0, ...settings };
  }

  /** set the dot grid size (cells), e.g. viewport / cell size */
  resize(W: number, H: number) {
    W = Math.max(1, Math.floor(W)); H = Math.max(1, Math.floor(H));
    const WH = W * H, U = Math.min(W, H);
    this.g = { W, H, WH, U, UZ: Math.min(U * 1.35, Math.max(W, H) * 0.6), SW: clamp(U / 150, 0.75, 1.5) };
    this.surface = this.makeSurface(W, H);
    this.cur = new Float32Array(WH); this.cur2 = new Float32Array(WH); this.ghostB = new Float32Array(WH); this.gtmp = new Float32Array(WH);
    this.lvC = new Uint8Array(WH); this.lvG = new Uint8Array(WH); this.errB = new Float32Array(WH);
    this.bay = bayerMap(W, H); this.cellH = new Float32Array(WH); this.colH = new Float32Array(W);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.cellH[y * W + x] = hash2(x, y);
    for (let x = 0; x < W; x++) this.colH[x] = 0.25 + 0.75 * hash2(x, 9137);
    this.frame = { w: W, h: H, levels: new Uint8Array(WH), ghost: new Uint8Array(WH), ink: [200, 200, 200], ghostInk: [200, 200, 200], bg: this.settings.bg, time: this.now };
    const C = this.comp;
    this.G.on = false; C.elems = []; C.sp = []; C.fall = -1;
    C.focal = { x: W / 2, y: H / 2 };
    C.rng = mulberry32(7); this.spawn(C.shape, [C.focal], false);
  }

  /** call when the audio source changes (mic, file, demo) */
  onSourceChange() {
    const P = this.P;
    this.songStart = this.now; this.key.restart(); P.trans = {}; P.barsHist = {}; P.idx = 0; P.beats = []; P.t0 = this.now;
  }

  /** the background colour changed: fade the ink to the new contrast target */
  onBackgroundChange(bg: number, dur = 0.9) {
    this.settings.bg = bg; this.ink.from = this.ink.cur.slice() as RGB; this.ink.t0 = this.now; this.ink.dur = dur;
  }

  barsSince() { return (this.P.beats.length + this.P.beatClock * this.bpm / 60) / 4; }
  predictedBars() {
    let b = 8, c = 0; for (const k in this.P.barsHist) if (this.P.barsHist[k] > c) { c = this.P.barsHist[k]; b = +k; }
    return Math.max(2, b);
  }
  private phraseSecs() { return this.predictedBars() * 4 * 60 / this.bpm; }
  /** value of a tick history `k` ticks ago */
  histAt(arr: Float32Array, k: number) { return arr[((this.tickN - 1 - k) % HN + HN) % HN]; }

  /**
   * Advance by `dt` seconds. `audio` is null when nothing is listening.
   * Returns the new dot frame and the musical events that happened during this step.
   */
  step(audio: AudioFrame | null, dt: number, now: number): { frame: DotFrame; events: VisEvent[] } {
    this.events = [];
    this.now = now; this.listening = audio !== null;
    const F = this.F, P = this.P, C = this.comp;
    F.analyze(audio, dt, now);
    this.tickAcc += dt; while (this.tickAcc >= TICK) { this.tickAcc -= TICK; this.tick(); }
    P.beatSum += F.rms * dt; P.beatN += dt; P.beatClock += dt;
    const bl = 60 / this.bpm; while (P.beatClock >= bl) { P.beatClock -= bl; this.onBeat(); }
    C.peak = Math.max(C.peak * Math.exp(-dt / 30), F.rmsS);
    this.songWatch(dt, now);
    // presence: music arriving after a gap is a hit; long silence wipes the slate
    this.presence = ar(this.presence, F.active ? 1 : 0, dt, 0.06, 0.35);
    if (F.active && !this.wasActive && this.absentT > 0.4) this.boundary(this.absentT > 2.5 ? 'start' : 'drop', 'ARCH');
    if (F.active) this.absentT = 0;
    else {
      this.absentT += dt;
      if (this.absentT > 2.5 && C.elems.length) {
        C.elems = []; C.sp = []; C.rip = []; this.G.on = false; C.gap = null; C.fall = -1; C.focal = { x: this.g.W / 2, y: this.g.H / 2 };
        this.events.push({ type: 'silence' });
      }
    }
    this.wasActive = F.active;
    if (C.gap && F.active && (F.kick || F.onset) && F.rmsS > 0.5 * C.gap.ref && now - C.gap.t0 > 0.25) this.boundary('drop', 'ARCH'); // the drop lands
    if (F.active) { if (F.kick) this.onKick(); else if (F.onset) this.onOnset(); }
    this.updateInk(dt);
    this.drawTone(dt);
    this.buildLevels(dt);
    const fr = this.frame;
    fr.ink = this.ink.cur; fr.bg = this.settings.bg; fr.time = now;
    const gp = Math.sqrt(this.G.on ? this.G.gp : 1);
    fr.ghostInk = this.G.ink0.map((v, i) => lerp(v, this.ink.cur[i], gp)) as RGB;
    return { frame: fr, events: this.events };
  }

  /* ======================= TEMPO / NOVELTY / KEY ======================= */
  private tick() {
    const F = this.F, h = this.hist, i = this.tickN % HN;
    this.oenv[i] = F.active ? Math.max(0, F.fluxN - F.fluxMean) : 0;
    this.fsm = ema(this.fsm, 0.5 * F.rmsN + 0.5 * Math.min(1, F.fluxN), 0.12, TICK);
    h.f[i] = this.fsm; h.rms[i] = this.listening ? clamp(F.rms / F.rmsPeak, 0, 1) : F.rmsN;
    this.tickN++;
    // novelty: last beat vs the two bars before it, in units of that window's spread
    const bF = Math.max(8, Math.round(3600 / this.bpm));
    let nov = 0, diff = 0;
    if (this.tickN > bF * 9) {
      let a = 0; for (let k = 0; k < bF; k++) a += this.histAt(h.f, k); a /= bF;
      let b = 0, b2 = 0; const n = bF * 8;
      for (let k = bF; k < bF + n; k++) { const v = this.histAt(h.f, k); b += v; b2 += v * v; }
      b /= n; const sd = Math.sqrt(Math.max(0, b2 / n - b * b));
      diff = Math.abs(a - b); nov = diff / (sd + 0.05);
    }
    h.nov[i] = nov;
    this.novMean = ema(this.novMean, nov, 10, TICK); this.novVar = ema(this.novVar, (nov - this.novMean) ** 2, 10, TICK);
    let thr = Math.max(1.4, this.novMean + 2.2 * Math.sqrt(this.novVar));
    // prediction: near the phrase length this song has been using, accept weaker evidence
    const bs = this.barsSince(), pb = this.predictedBars();
    if (bs >= 2 && Math.abs(bs - Math.round(bs / pb) * pb) < 0.35 && bs > pb * 0.6) thr *= 0.72;
    h.thr[i] = thr;
    const n0 = this.histAt(h.nov, 0), n1 = this.histAt(h.nov, 1), n2 = this.histAt(h.nov, 2);
    if (this.listening && F.active && n1 > thr && n1 >= n0 && n1 > n2 && diff > 0.08 && bs >= 2) this.boundary('a');
    if (this.tickN % 30 === 0 && this.tickN >= 480 && this.listening) {
      if (this.tempo.estimate(k => this.histAt(this.oenv, k)) === 'jump' && this.now - this.songStart > 25) this.newSong('tempo');
    }
    if (this.tickN % 6 === 0 && F.active) {
      const { tonic, minor } = this.key;
      if (this.key.push(F.chroma) && (tonic !== this.key.tonic || minor !== this.key.minor)) {
        this.events.push({ type: 'key', tonic: this.key.tonic, minor: this.key.minor });
      }
    }
  }

  /** song change: chroma drift, tempo jump or a silence gap → reset what was learned */
  private songWatch(dt: number, now: number) {
    if (!this.listening) return;
    if (!this.F.active) { this.silentT += dt; if (this.silentT > 2.5) this.pendingNewSong = true; }
    else {
      this.silentT = 0;
      if (this.pendingNewSong) { this.pendingNewSong = false; this.newSong('silence'); return; }
    }
    const { chShort, chLong } = this.key;
    let d = 0, na = 0, nb = 0; for (let c = 0; c < 12; c++) { d += chShort[c] * chLong[c]; na += chShort[c] ** 2; nb += chLong[c] ** 2; }
    const cs = d / Math.sqrt(na * nb + 1e-12);
    if (this.F.active && now - this.songStart > 25 && cs < 0.8) this.driftT += dt; else this.driftT = Math.max(0, this.driftT - dt);
    if (this.driftT > 3) this.newSong('chroma');
  }
  private newSong(why: string) {
    this.songStart = this.now; this.driftT = 0; this.key.restart();
    this.key.chLong.set(this.key.chShort); this.P.trans = {}; this.P.barsHist = {}; this.P.idx = 0; this.lastSong = why;
    if (why !== 'silence' && this.barsSince() >= 1) this.boundary('s'); // after silence the return itself starts the phrase
  }

  /* ============================ PHRASES ============================ */
  private onBeat() {
    const F = this.F, P = this.P, C = this.comp;
    const m = P.beatN > 0 ? P.beatSum / P.beatN : 0; P.beatSum = 0; P.beatN = 0;
    C.tb = 0;
    if (!F.active) return;
    // live audio has no lookahead, so once the kick is locked, pulse on the predicted beat
    if (this.BT.conf > 0.55) { this.firePulse(); this.BT.lastPulse = this.now; }
    if (this.now - F.lastKick > 0.75 * 60 / this.bpm) this.BT.conf = Math.max(0, this.BT.conf - 0.05);
    P.beats.push(m);
    const index = P.beats.length - 1;
    this.events.push({ type: 'beat', index, downbeat: index % 4 === 0 });
    if (this.listening) {
      if (P.armedB && !C.gap && F.rmsAvg > 0.004 && m < 0.3 * F.rmsAvg && this.barsSince() >= 1) { P.armedB = false; this.boundary('b', 'GAP'); return; }
      if (m > 0.5 * F.rmsAvg) P.armedB = true;
    }
    if (P.beats.length >= 32) { this.boundary('c'); return; }
    if (P.beats.length >= 4) {
      const s = classifyShape(P.beats);
      if (s !== P.live) {
        if (s === P.pend) P.pendN++; else { P.pend = s; P.pendN = 1; }
        if (P.pendN >= 2 || (P.live === null && P.beats.length >= 6)) this.setLive(s);
      } else { P.pend = null; P.pendN = 0; }
    }
    if (Math.random() < 0.12) this.spawnSparkle();
  }
  private predictShape(prev: Shape): Shape {
    const row: [Shape, number][] = []; let tot = 0;
    for (const k in this.P.trans) if (k.startsWith(prev + '>')) { row.push([k.split('>')[1] as Shape, this.P.trans[k]]); tot += this.P.trans[k]; }
    if (tot >= 2) { row.sort((a, b) => b[1] - a[1]); if (row[0][0] !== 'GAP') return row[0][0]; }
    const lvl = this.F.rmsS / Math.max(1e-4, this.F.rmsAvg);
    if (this.listening && lvl > 1.15) return 'ARCH';
    if (this.listening && lvl < 0.55) return 'FLAT';
    return ({ RISING: 'ARCH', ARCH: 'FLAT', FLAT: 'RISING', FALLING: 'RISING' } as Record<string, Shape>)[prev] || 'ARCH';
  }
  private boundary(reason: string, forced?: Shape) {
    const P = this.P, C = this.comp;
    const fin: Shape = C.shape === 'GAP' ? 'GAP' : (P.live || C.shape);
    const bars = P.beats.length / 4, bucket = bars <= 1.5 ? 1 : bars <= 3 ? 2 : bars <= 6 ? 4 : 8;
    if (reason !== 's' && !forced && fin !== 'GAP' && this.listening) {
      P.barsHist[bucket] = (P.barsHist[bucket] || 0) + 1;
      const key = P.prevShape + '>' + fin; P.trans[key] = (P.trans[key] || 0) + 1;
    }
    P.log.push({ shape: fin, bars: +bars.toFixed(1), reason }); if (P.log.length > 12) P.log.shift();
    this.boundaries.push({ tick: this.tickN, reason }); if (this.boundaries.length > 40) this.boundaries.shift();
    P.prevShape = fin; P.idx++;
    P.t0 = this.now; P.beats = []; P.beatSum = 0; P.beatN = 0; P.live = null; P.pend = null; P.pendN = 0; P.transforms = 0;
    this.newComposition(forced || this.predictShape(fin), reason);
    this.events.push({ type: 'phrase', shape: C.shape, reason });
  }
  private setLive(s: Shape) {
    const P = this.P; P.live = s; P.pend = null; P.pendN = 0;
    if (!this.comp.gap && s !== this.comp.shape && P.transforms < 2) { P.transforms++; this.transformTo(s); }
  }

  /* ============================ COLOUR ============================ */
  private commitInk(dur?: number) {
    const I = this.ink; I.from = I.cur.slice() as RGB; I.hsl = keyHSL(this.key.tonic, this.key.minor, this.key.conf); I.t0 = this.now; I.dur = dur || 1.5;
  }
  private updateInk(dt: number) {
    const I = this.ink;
    I.nudge = ema(I.nudge, (this.F.cenS - 0.5) * 16, 2, dt);         // centroid nudges lightness ±8
    const tgt = inkOn(I.hsl, this.settings.bg, I.nudge);
    const e = clamp((this.now - I.t0) / I.dur, 0, 1), k = e * e * (3 - 2 * e);
    I.cur = I.from.map((v, i) => lerp(v, tgt[i], k)) as RGB;
  }

  /* ============================ COMPOSITION ============================ */
  private collectAnchors(): Pt[] {
    let a: Pt[] = []; for (const e of this.comp.elems) a = a.concat(e.anchors());
    return a.length ? a : [this.comp.focal];
  }
  private edgePoint(dir: number): Pt {
    const { W, H } = this.g, cx = W / 2, cy = H / 2, dx = Math.cos(dir), dy = Math.sin(dir);
    const t = Math.min(dx ? (dx > 0 ? (W - cx) : -cx) / dx : 1e9, dy ? (dy > 0 ? (H - cy) : -cy) / dy : 1e9);
    return { x: clamp(cx + dx * t, 0, W - 1), y: clamp(cy + dy * t, 0, H - 1) };
  }
  /** every new composition grows out of the anchors (tips, focal points) of what was on screen */
  private spawn(shape: Shape, anchors: Pt[], mid: boolean) {
    const C = this.comp, { W, H, U } = this.g;
    const rng = C.rng, a = anchors[Math.floor(rng() * anchors.length)] || { x: W / 2, y: H / 2 };
    const cy = H * (0.6 - 0.2 * this.F.cenS);                        // brighter sound sits higher
    if (shape === 'ARCH') {
      const x = clamp(lerp(a.x, W / 2, 0.35), W * 0.3, W * 0.7), y = clamp(lerp(a.y, cy, mid ? 0.2 : 0.5), H * 0.35, H * 0.65);
      C.elems.push(new Starburst(this, x, y, rng, C.fast)); C.focal = { x, y };
    } else if (shape === 'RISING') {
      const tx = lerp(W / 2, C.focal.x, 0.35), ty = cy;
      if (mid) C.elems.push(new Vine(this, a.x, a.y, Math.atan2(ty - a.y, tx - a.x) + (rng() - 0.5), tx, ty, rng));
      else {
        let dir = Math.hypot(a.x - W / 2, a.y - H / 2) > U * 0.08 ? Math.atan2(a.y - H / 2, a.x - W / 2) : rng() * TAU;
        if (rng() < 0.4) dir = Math.round(dir / (Math.PI / 2) + 0.5) * (Math.PI / 2) - Math.PI / 4; // from a corner
        const e = this.edgePoint(dir);
        C.elems.push(new Vine(this, e.x, e.y, Math.atan2(ty - e.y, tx - e.x) + (rng() - 0.5) * 0.8, tx, ty, rng));
        if (rng() < 0.6) { // mirrored partner: ornaments read as drawn, symmetric
          const mtx = W - tx;
          C.elems.push(new Vine(this, W - 1 - e.x, e.y, Math.atan2(ty - e.y, mtx - (W - 1 - e.x)) - (rng() - 0.5) * 0.8, mtx, ty, mulberry32((rng() * 1e9) | 0)));
        }
      }
      C.focal = { x: tx, y: ty };
    } else if (shape === 'FLAT') {
      const x = clamp(lerp(a.x, W / 2, 0.35), W * 0.28, W * 0.72), y = clamp(lerp(a.y, cy, 0.35), H * 0.35, H * 0.65);
      C.elems.push(new Rings(this, x, y, rng)); C.focal = { x, y };
    } else if (shape === 'FALLING') this.startFall();
    while (C.elems.length > 4) C.elems.shift();
  }
  private startFall() { const C = this.comp; if (C.fall < 0) { C.fall = this.now; C.fallDur = clamp(this.phraseSecs(), 4, 16); } }
  private snapshotGhost(dur?: number) {
    const G = this.G, gp = G.on ? clamp(G.age / G.dur, 0, 1) : 1;
    for (let i = 0; i < this.g.WH; i++) this.ghostB[i] = Math.max(this.cur[i], this.ghostB[i] * (1 - gp));
    G.on = true; G.age = 0; G.dur = dur || clamp(this.phraseSecs(), 4, 20); G.fx = this.comp.focal.x; G.fy = this.comp.focal.y;
    G.rot = this.comp.rng() < 0.5 ? -1 : 1;
    G.ink0 = this.ink.cur.slice() as RGB; // the ghost starts in the old ink and drifts into the new one
  }
  private newComposition(shape: Shape, reason: string) {
    const C = this.comp, F = this.F, { W, H } = this.g;
    const anchors = this.collectAnchors();
    C.rng = mulberry32(((this.P.idx * 2654435761) ^ ((this.key.tonic + (this.key.minor ? 12 : 0) + 1) * 40503)) >>> 0); // phrase + key seed
    C.peak = F.rmsS; C.gap = null; C.rip = [];
    if (shape === 'GAP') { // breakdown: clear quickly and gather toward the focal point
      this.snapshotGhost(2 * 60 / this.bpm); C.elems = []; C.fall = -1; C.shape = 'GAP';
      const f = C.focal; C.elems.push(new Gather(this, clamp(f.x, W * 0.3, W * 0.7), clamp(f.y, H * 0.35, H * 0.65), C.rng));
      C.gap = { ref: Math.max(F.rmsAvg, 1e-4), t0: this.now };
      return;
    }
    const hit = reason === 'drop' || reason === 'start';
    if (shape === 'FALLING' && C.elems.length) { C.shape = shape; this.startFall(); }
    else {
      this.snapshotGhost(hit ? 1.2 : undefined); C.elems = []; C.fall = -1;
      C.shape = shape === 'FALLING' ? 'FLAT' : shape;
      C.fast = hit; this.spawn(C.shape, anchors, false); C.fast = false;
      if (hit) { F.pulse = 1; C.rip.push({ t: 0, x: C.focal.x, y: C.focal.y }); }
    }
    this.commitInk(hit ? 0.5 : 1.5);
  }
  private transformTo(s: Shape) {
    const C = this.comp;
    C.shape = s;
    this.events.push({ type: 'phrase', shape: s, reason: 'transform' });
    if (s === 'FALLING') { this.startFall(); return; }
    const anchors = this.collectAnchors();
    if (C.fall >= 0) { this.snapshotGhost(); C.elems = []; C.fall = -1; }
    this.spawn(s, anchors, true);
  }
  private spawnSparkle() {
    const C = this.comp; if (C.sp.length > 40) return;
    let p: Pt;
    const vines = C.elems.filter((e): e is Vine => e.kind === 'vine');
    if (vines.length && Math.random() < 0.5) p = vines[Math.floor(Math.random() * vines.length)].randomPoint();
    else { const a = this.collectAnchors(); p = a[Math.floor(Math.random() * a.length)]; }
    const r = this.g.U * (0.04 + 0.12 * Math.random()), th = Math.random() * TAU;
    C.sp.push(new Sparkle(p.x + Math.cos(th) * r, p.y + Math.sin(th) * r, 2.2 + Math.random() * 4.5 + this.F.highS * 3, 0.6 + Math.random() * 0.9, this.reduced));
  }
  /* musical hooks: kicks pulse (on the predicted beat once locked), off-beat attacks draw detail */
  private firePulse() {
    const C = this.comp, F = this.F;
    F.pulse = 1; if (C.gap) return;
    C.rip.push({ t: 0, x: C.focal.x, y: C.focal.y }); if (C.rip.length > 6) C.rip.shift();
    for (const e of C.elems) if (e instanceof Vine) e.push(6 + 16 * F.env);
  }
  private onKick() {
    // phase-lock the beat clock so its beat lands ~50 ms before the kick is detected (detection lag)
    const P = this.P, BT = this.BT, bl = 60 / this.bpm, ph = P.beatClock, err = (ph < bl / 2 ? ph : ph - bl) - 0.05;
    if (Math.abs(err) < bl * 0.22) { P.beatClock -= err * 0.35; BT.conf = Math.min(1, BT.conf + 0.12); }
    else BT.conf = Math.max(0, BT.conf - 0.08);
    if (this.now - BT.lastPulse > 0.12) this.firePulse();
    this.events.push({ type: 'kick' });
  }
  private onOnset() {
    const C = this.comp, F = this.F;
    this.events.push({ type: 'onset' });
    const vines = C.elems.filter((e): e is Vine => e instanceof Vine);
    if (vines.length && C.fall < 0) {
      const v = vines[Math.floor(Math.random() * vines.length)];
      if (F.fluxN > 0.85 && F.env > 0.6 && v.split()) return;         // strong accent → full branch
      if (C.tb < 2 && v.tendril()) { C.tb++; return; }                // hats / snares → tendril curls
    }
    this.spawnSparkle();
  }

  /* ============================ DRAW + DITHER ============================ */
  private drawTone(dt: number) {
    const C = this.comp, F = this.F, { W, H, UZ, SW } = this.g;
    for (const e of C.elems) e.update(dt);
    for (const s of C.sp) s.update(dt);
    C.sp = C.sp.filter(s => s.t < s.life);
    const c = this.surface.ctx;
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'lighter';
    for (const e of C.elems) e.draw(c);
    for (const s of C.sp) s.draw(c);
    for (const r of C.rip) { // kick ripples from the focal point
      r.t += dt; const k = r.t / 0.9; if (k >= 1) continue;
      c.strokeStyle = `rgba(255,255,255,${0.8 * Math.pow(1 - k, 1.6)})`; c.lineWidth = (0.8 + 1.4 * F.lowS) * SW;
      c.beginPath(); c.arc(r.x, r.y, UZ * (0.03 + 0.6 * Math.pow(k, 0.7)), 0, TAU); c.stroke();
    }
    C.rip = C.rip.filter(r => r.t < 0.9);
  }

  private buildLevels(dt: number) {
    const { W, H, WH } = this.g, F = this.F, C = this.comp, G = this.G, S = this.settings;
    const { cur, cur2, lvC, lvG, bay } = this;
    const img = this.surface.read();
    const Pres = this.presence;
    const gain = Pres * (1 + 0.28 * F.pulse); // silence dissolves everything; kicks swell dot sizes
    for (let i = 0; i < WH; i++) cur[i] = Math.min(1, TONE[img[i * 4]] * gain);
    // FALLING: columns drip downward at different speeds and dots drop out
    if (C.fall >= 0) {
      const fp = clamp((this.now - C.fall) / C.fallDur, 0, 1), drift = S.reduced ? 0 : Math.pow(fp, 1.4) * H * 0.55;
      for (let x = 0; x < W; x++) {
        const sh = Math.floor(drift * this.colH[x]);
        for (let y = 0; y < H; y++) {
          const i = y * W + x, sy = y - sh; let v = sy >= 0 ? cur[sy * W + x] : 0;
          if (this.cellH[i] < fp * 0.85) v = 0; cur2[i] = v;
        }
      }
      cur.set(cur2);
    }
    if (S.dither === 'diffusion' || C.fall >= 0) quantFS(cur, lvC, W, H, this.errB); else quantBayer(cur, lvC, bay);
    // ghost of the previous phrase: drifts open slightly and thins out through the Bayer threshold
    let gp = 1;
    if (G.on) {
      G.age += dt; gp = clamp(G.age / G.dur, 0, 1); G.gp = gp;
      if (gp >= 1) G.on = false;
      else {
        const z = S.reduced ? 1 : 1 + 0.07 * gp, rot = S.reduced ? 0 : 0.035 * gp * G.rot, cs = Math.cos(rot) / z, sn = Math.sin(rot) / z;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const dx = x - G.fx, dy = y - G.fy, sx = Math.round(G.fx + dx * cs - dy * sn), sy = Math.round(G.fy + dx * sn + dy * cs);
          this.gtmp[y * W + x] = (sx >= 0 && sy >= 0 && sx < W && sy < H) ? this.ghostB[sy * W + sx] * Pres : 0;
        }
        if (S.dither === 'diffusion') quantFS(this.gtmp, lvG, W, H, this.errB); else quantBayer(this.gtmp, lvG, bay);
      }
    }
    const { levels, ghost } = this.frame;
    for (let i = 0; i < WH; i++) {
      let l = lvC[i], g = 0;
      if (l === 0 && G.on) { const q = lvG[i]; if (q && bay[i] >= gp) { l = q; g = 1; } }
      levels[i] = l; ghost[i] = g;
    }
    // high band → sparse dust (only while music is present)
    const dust = F.active && F.highS > 0.15 ? Math.floor(Math.pow(F.highS, 1.5) * WH * 0.005 * Pres) : 0;
    for (let k = 0; k < dust; k++) { const i = (Math.random() * WH) | 0; if (levels[i] === 0) { levels[i] = 1; ghost[i] = 0; } }
    // no music: background static, a few short-lived specks
    const nS = Math.round(WH * 0.0006 * (1 - Pres)), Sp = this.specks;
    for (let k = Sp.length - 1; k >= 0; k--) { const s = Sp[k]; s.t += dt; if (s.t > s.life) Sp.splice(k, 1); }
    while (Sp.length > nS) Sp.pop();
    while (Sp.length < nS) Sp.push({ i: (Math.random() * WH) | 0, t: 0, life: 0.08 + Math.random() * 0.7, l: Math.random() < 0.1 ? 2 : 1 });
    for (const s of Sp) if (levels[s.i] === 0) { levels[s.i] = s.l; ghost[s.i] = 1; }
  }
}

/** fit the RMS envelope (one value per beat) of the phrase so far */
export function classifyShape(b: number[]): Shape {
  const n = b.length; let mean = 0; for (const v of b) mean += v; mean /= n;
  if (mean < 1e-5) return 'FLAT';
  let sx = 0, sy = 0, sxy = 0, sxx = 0, v2 = 0;
  for (let i = 0; i < n; i++) { const y = b[i] / mean; sx += i; sy += y; sxy += i * y; sxx += i * i; v2 += (y - 1) ** 2; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx + 1e-9) * 4; // relative change per bar
  const cv = Math.sqrt(v2 / n);
  let pk = 0, pv = -1;
  for (let i = 0; i < n; i++) { const v = (b[Math.max(0, i - 1)] + b[i] * 2 + b[Math.min(n - 1, i + 1)]) / 4; if (v > pv) { pv = v; pk = i; } }
  const sm = (i: number) => (b[Math.max(0, i - 1)] + b[i] + b[Math.min(n - 1, i + 1)]) / 3;
  if (n >= 8 && pk >= n / 3 && pk < 2 * n / 3 && pv > sm(0) * 1.25 && pv > sm(n - 1) * 1.2) return 'ARCH';
  if (cv < 0.12 && Math.abs(slope) < 0.1) return 'FLAT';
  const q = Math.max(1, Math.floor(n / 3)); let fm = 0, lm = 0;
  for (let i = 0; i < q; i++) { fm += b[i]; lm += b[n - 1 - i]; }
  if (slope > 0.18 && lm > fm * 1.3) return 'RISING';    // a real build, not a wobble
  if (slope < -0.18 && lm < fm * 0.77) return 'FALLING';
  return 'FLAT';
}

