import { NOTE, clamp } from '../core/math';
import type { Visualizer } from '../core/visualizer';

/** The 'd' overlay: loudness, novelty and phrase boundaries over the last 10 s, plus the key histogram. */
export function drawDebug(c: CanvasRenderingContext2D, v: Visualizer, dpr: number, fps: number) {
  const w = innerWidth, h = innerHeight; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  const pw = Math.min(w - 24, 860), ph = 170, x0 = 12, y0 = h - ph - 12, N = 600, K = v.key;
  c.fillStyle = 'rgba(0,0,0,0.78)'; c.fillRect(x0, y0 - 34, pw + 210, ph + 34);
  c.font = '9px ui-monospace,Menlo,monospace';
  const plot = (arr: Float32Array, col: string, sc: number) => {
    c.strokeStyle = col; c.lineWidth = 1; c.beginPath();
    for (let k = 0; k < N; k++) {
      const val = v.histAt(arr, N - 1 - k) * sc, px = x0 + k / N * pw, py = y0 + ph - 18 - clamp(val, 0, 1) * (ph - 40);
      if (k) c.lineTo(px, py); else c.moveTo(px, py);
    }
    c.stroke();
  };
  plot(v.hist.f, 'rgba(255,255,255,0.35)', 1); plot(v.hist.rms, '#ffffff', 1);
  const ik = `rgb(${v.ink.cur.map(x => x | 0)})`;
  plot(v.hist.nov, '#ffcc33', 1 / 5); c.setLineDash([3, 3]); plot(v.hist.thr, 'rgba(255,204,51,0.6)', 1 / 5); c.setLineDash([]);
  for (const b of v.boundaries) {
    const age = v.tickN - b.tick; if (age > N) continue; const px = x0 + (1 - age / N) * pw;
    c.strokeStyle = '#ff4d6d'; c.beginPath(); c.moveTo(px, y0 + 4); c.lineTo(px, y0 + ph - 14); c.stroke(); c.fillStyle = '#ff4d6d'; c.fillText(b.reason, px + 2, y0 + 12);
  }
  c.fillStyle = '#fff'; c.fillText('rms', x0 + 4, y0 + ph - 4); c.fillStyle = 'rgba(255,255,255,.5)'; c.fillText('rms+flux', x0 + 34, y0 + ph - 4);
  c.fillStyle = '#ffcc33'; c.fillText('novelty / thr', x0 + 94, y0 + ph - 4);
  c.fillStyle = '#ff4d6d'; c.fillText('boundary a=novelty b=breakdown c=8 bars s=song drop=return start', x0 + 190, y0 + ph - 4);
  const cx = x0 + pw + 14, bw = 13, mx = Math.max(1e-6, ...K.sum);
  for (let k = 0; k < 12; k++) {
    const val = K.sum[k] / mx; c.fillStyle = k === K.tonic ? ik : 'rgba(255,255,255,0.7)';
    c.fillRect(cx + k * (bw + 2), y0 + 110 - val * 90, bw, val * 90); c.fillStyle = '#aaa'; c.fillText(NOTE[k], cx + k * (bw + 2), y0 + 124);
  }
  c.fillStyle = '#fff';
  c.fillText(`${NOTE[K.tonic]} ${K.minor ? 'min' : 'maj'}  conf ${K.conf.toFixed(2)}  ${v.bpm.toFixed(1)}bpm`, cx, y0 + 142);
  c.fillText(`${v.comp.shape}${v.P.live ? ' (' + v.P.live + ')' : ''} #${v.P.idx} bar ${v.barsSince().toFixed(1)}`, cx, y0 + 156);
  c.fillText(`fps ${fps.toFixed(0)}  grid ${v.g.W}×${v.g.H}  last song change: ${v.lastSong}  music ${v.F.active ? 'yes' : 'no'}  floor ${v.F.floor.toFixed(4)}  beat-lock ${v.BT.conf.toFixed(2)}`, x0 + 4, y0 - 20);
  c.fillText('phrases ' + v.P.log.slice(-8).map(l => l.shape + ' ' + l.bars + 'bar/' + l.reason).join('  '), x0 + 4, y0 - 6);
}
