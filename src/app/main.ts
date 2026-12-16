import { AudioInput } from '../audio/input';
import { BACKGROUNDS } from '../core/color';
import { NOTE, clamp, ema } from '../core/math';
import type { DitherMode } from '../core/types';
import { Visualizer } from '../core/visualizer';
import { EinkPreviewOutput } from '../outputs/eink/preview';
import { PANELS } from '../outputs/eink/panels';
import type { RefreshMode } from '../outputs/eink/policy';
import { ScreenOutput } from '../outputs/screen';
import type { Output } from '../outputs/types';
import { drawDebug } from './debug';
import { browserSurface } from './surface';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);

const ui = { cell: 7, debug: false, panel: false };
const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');
const vis = new Visualizer(browserSurface, { reduced: reducedMq.matches });
const audio = new AudioInput();
const screen = new ScreenOutput($<HTMLCanvasElement>('gl'));
const eink = new EinkPreviewOutput($<HTMLCanvasElement>('eink'), params.get('panel') ?? '4in2');
let output: Output = screen;

const dbg = $<HTMLCanvasElement>('dbg'), dctx = dbg.getContext('2d')!;
const panel = $('panel'), ro = $('ro'), hintEl = $('hint');
let dpr = 1;

function hint(t: string | null) { if (t) { hintEl.textContent = t; hintEl.classList.remove('off'); } else hintEl.classList.add('off'); }

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = innerWidth, ch = innerHeight;
  dbg.width = Math.floor(cw * dpr); dbg.height = Math.floor(ch * dpr);
  output.resize(cw, ch, dpr, ui.cell);
  const { W, H } = output.gridSize(cw, ch, ui.cell);
  vis.resize(W, H);
}

function setOutput(o: Output) {
  if (o === output) return;
  output.setVisible(false); output = o; output.setVisible(true);
  document.body.classList.toggle('eink', o === eink);
  resize(); syncPanel();
}

function setBg(i: number) {
  if (i === vis.settings.bg) return;
  vis.onBackgroundChange(i);
  const b = BACKGROUNDS[i];
  document.body.style.setProperty('--fg', b.fg); document.body.style.setProperty('--bgc', `rgb(${b.rgb})`);
  document.body.style.background = `rgb(${b.rgb})`; syncPanel();
}

async function listDevices() {
  const ds = await audio.listDevices(), sel = $<HTMLSelectElement>('dev');
  sel.innerHTML = '<option value="">default input</option>' + ds.map(d => `<option value="${d.deviceId}">${(d.label || 'input').replace(/</g, '')}</option>`).join('');
  sel.value = audio.device;
}

let wakeLock: WakeLockSentinel | null = null;
async function wake() {
  try {
    if (!wakeLock && 'wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.onrelease = () => { wakeLock = null; }; }
  } catch { /* not allowed here */ }
}

audio.onHint = hint;
audio.onChange = () => {
  if (audio.kind !== 'none') { vis.onSourceChange(); void wake(); }
  if (audio.kind === 'mic') void listDevices();
  syncPanel();
};

/* ---------------- panel ---------------- */
const einkSel = $<HTMLSelectElement>('einkPanel');
einkSel.innerHTML = PANELS.map(p => `<option value="${p.id}">${p.label}</option>`).join('');
einkSel.value = eink.panel.id;

function syncPanel() {
  const m = $('bMic'); m.classList.toggle('on', audio.kind === 'mic'); m.textContent = audio.kind === 'mic' ? 'mic ●' : 'mic ○';
  $('bDemo').classList.toggle('on', audio.kind === 'demo');
  $('bUp').classList.toggle('on', audio.kind === 'file');
  document.querySelectorAll<HTMLElement>('.sw').forEach(b => b.classList.toggle('on', +b.dataset.i! === vis.settings.bg));
  $('bBay').classList.toggle('on', vis.settings.dither === 'bayer');
  $('bDif').classList.toggle('on', vis.settings.dither === 'diffusion');
  $<HTMLInputElement>('cell').value = String(ui.cell); $('cellv').textContent = ui.cell + 'px';
  $('bScreen').classList.toggle('on', output === screen);
  $('bEink').classList.toggle('on', output === eink);
  document.querySelectorAll<HTMLElement>('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === eink.policy.opts.mode));
}

function readout() {
  const F = vis.F, K = vis.key, g = F.floor * 2.4 + 0.0025, m = clamp(Math.round(F.rms / (g * 4) * 10), 0, 10);
  $('lvl').textContent = audio.kind === 'none' ? '' : `${'▮'.repeat(m)}${'▯'.repeat(10 - m)} ${F.active ? 'music' : 'quiet'}`;
  const n = Math.round(K.conf * 10), bar = '▮'.repeat(n) + '▯'.repeat(10 - n);
  const P = vis.P, shape = vis.comp.shape;
  ro.textContent =
`key    ${K.conf > 0.02 ? NOTE[K.tonic] + (K.minor ? ' minor' : ' major') : '—'}
conf   ${K.conf.toFixed(2)} ${bar}
bpm    ${vis.bpm.toFixed(1)}
shape  ${shape}${P.live && P.live !== shape ? '  (live ' + P.live + ')' : ''}
bar    ${vis.barsSince().toFixed(1)} / ~${vis.predictedBars()}   phrase #${P.idx}
source ${audio.kind}
output ${output.name}${output === eink ? `  ${eink.panel.w}×${eink.panel.h}` : ''}`;
}

const stop = (e: Event) => e.stopPropagation();
$('bMic').onclick = e => { stop(e); if (audio.kind === 'mic') audio.stop(); else void audio.startMic(); };
$('bUp').onclick = e => { stop(e); $('file').click(); };
$<HTMLInputElement>('file').onchange = e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) audio.playFile(f); };
$('bDemo').onclick = e => { stop(e); if (audio.kind === 'demo') audio.stop(); else audio.startDemo(); };
document.querySelectorAll<HTMLElement>('.sw').forEach(b => b.onclick = e => { stop(e); setBg(+b.dataset.i!); });
const setDither = (d: DitherMode) => { vis.settings.dither = d; syncPanel(); };
$('bBay').onclick = () => setDither('bayer');
$('bDif').onclick = () => setDither('diffusion');
$<HTMLInputElement>('cell').oninput = e => { ui.cell = +(e.target as HTMLInputElement).value; resize(); syncPanel(); };
$<HTMLInputElement>('gain').oninput = e => {
  audio.gain = +(e.target as HTMLInputElement).value; $('gainv').textContent = audio.gain.toFixed(1) + '×';
};
$<HTMLSelectElement>('dev').onchange = e => { audio.device = (e.target as HTMLSelectElement).value; if (audio.kind === 'mic') void audio.startMic(); };
$('bScreen').onclick = () => setOutput(screen);
$('bEink').onclick = () => setOutput(eink);
einkSel.onchange = () => { eink.setPanel(einkSel.value); resize(); };
document.querySelectorAll<HTMLElement>('[data-mode]').forEach(b => b.onclick = () => { eink.setMode(b.dataset.mode as RefreshMode); syncPanel(); });

navigator.mediaDevices?.addEventListener('devicechange', () => void listDevices());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && audio.kind !== 'none') void wake(); });
let mouseT = 0;
addEventListener('mousemove', () => { mouseT = performance.now(); document.body.style.cursor = ''; });
panel.addEventListener('click', stop);
$('views').addEventListener('click', stop);
addEventListener('click', () => {
  if (audio.kind !== 'none') return;
  if (audio.micBlocked) audio.startDemo(); else void audio.startMic();
});
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'v') { e.preventDefault(); ui.panel = !ui.panel; panel.classList.toggle('on', ui.panel); syncPanel(); readout(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === '1' || k === '2' || k === '3') setBg(+k - 1);
  else if (k === 'd') { ui.debug = !ui.debug; dbg.style.display = ui.debug ? 'block' : 'none'; }
  else if (k === 'b') setDither(vis.settings.dither === 'bayer' ? 'diffusion' : 'bayer');
  else if (k === 'e') setOutput(output === eink ? screen : eink);
  else if (k === 'f') { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) audio.playFile(f); });
addEventListener('resize', resize);
reducedMq.addEventListener('change', e => { vis.settings.reduced = e.matches; });

/* ---------------- loop ---------------- */
let last = performance.now() / 1000, fps = 60;
function frame(ts: number) {
  const now = ts / 1000, dt = clamp(now - last, 0.001, 0.1); last = now; fps = ema(fps, 1 / dt, 0.5, dt);
  const { frame: f, events } = vis.step(audio.read(), dt, now);
  output.present(f, events, now);
  if (vis.tickN % 120 === 0) audio.keepAlive();
  if (!ui.panel && performance.now() - mouseT > 2500) document.body.style.cursor = 'none';
  if (ui.debug) drawDebug(dctx, vis, dpr, fps);
  if (ui.panel && vis.tickN % 6 === 0) readout();
  requestAnimationFrame(frame);
}

if (params.get('output') === 'eink') { screen.setVisible(false); output = eink; eink.setVisible(true); document.body.classList.add('eink'); }
resize(); syncPanel();
if (params.has('demo')) addEventListener('pointerdown', () => { if (audio.kind === 'none') audio.startDemo(); }, { once: true });
Object.assign(window, { __dp: { vis, audio, eink, screen, setBg, setOutput, startDemo: () => audio.startDemo() } });
requestAnimationFrame(t => { last = t / 1000; frame(t); });
