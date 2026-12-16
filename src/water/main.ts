import { AudioInput } from '../audio/input';
import { Features } from '../core/features';
import { clamp } from '../core/math';
import { WaterSurface, type Drop } from './surface';

/*
 * Water: the camera seen through a simulated water surface. The microphone drives it:
 *   kick / low thump  → one big drop
 *   any other attack  → a smaller drop somewhere else (consonants, claps, hats)
 *   loudness          → steady fine rain, heavier as it gets louder
 * Touching or dragging also stirs the water.
 */

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('gl'), video = $<HTMLVideoElement>('cam');
const startEl = $('start'), bar = $('bar'), msg = $('msg'), lvl = $('lvl');

const audio = new AudioInput();
const F = new Features();
let water: WaterSurface;
try { water = new WaterSurface(canvas); }
catch (e) { msg.textContent = `This browser can't run the water effect (${(e as Error).message}).`; $('go').remove(); throw e; }

const ui = { sens: 1, calm: 0.5, facing: 'user' as 'user' | 'environment' };
let camStream: MediaStream | null = null;
const pending: Drop[] = [];
const drop = (x: number, y: number, radius: number, strength: number) => { if (pending.length < 24) pending.push({ x, y, radius, strength }); };

async function openCamera() {
  camStream?.getTracks().forEach(t => t.stop());
  camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: ui.facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
  video.srcObject = camStream; await video.play();
  // a front camera reads naturally as a mirror
  const facing = camStream.getVideoTracks()[0].getSettings().facingMode;
  water.mirror = facing ? facing === 'user' : ui.facing === 'user';
  water.setSource(video);
}

async function start() {
  const problems: string[] = [];
  try { await openCamera(); } catch { problems.push('camera'); }
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    audio.useStream(mic);
  } catch { problems.push('microphone'); }
  startEl.classList.add('off'); bar.hidden = false; wakeBar();
  if (problems.length) {
    lvl.textContent = `${problems.join(' and ')} blocked: allow ${problems.length > 1 ? 'them' : 'it'} in the browser, then reload. Touch still makes ripples.`;
  }
}
$('go').onclick = () => void start();
$('flip').onclick = () => { ui.facing = ui.facing === 'user' ? 'environment' : 'user'; void openCamera().catch(() => {}); };
$<HTMLInputElement>('sens').oninput = e => { ui.sens = +(e.target as HTMLInputElement).value; };
$<HTMLInputElement>('calm').oninput = e => { ui.calm = +(e.target as HTMLInputElement).value; };

/* touch / mouse stirs the water */
let down = false;
const poke = (e: PointerEvent, s: number) => drop(e.clientX / innerWidth, 1 - e.clientY / innerHeight, 0.04, s);
canvas.addEventListener('pointerdown', e => { down = true; poke(e, 0.5); });
canvas.addEventListener('pointermove', e => { wakeBar(); if (down) poke(e, 0.12); });
addEventListener('pointerup', () => { down = false; });
addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 'f') { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
});
let barT = 0;
function wakeBar() { bar.classList.remove('idle'); clearTimeout(barT); barT = window.setTimeout(() => bar.classList.add('idle'), 4000); }
bar.addEventListener('pointermove', wakeBar);

function resize() { water.resize(innerWidth, innerHeight, Math.min(2, devicePixelRatio || 1)); }
addEventListener('resize', resize); resize();

/* sound → drops */
let rainAcc = 0;
function soundDrops(dt: number) {
  const s = ui.sens;
  if (F.kick) drop(0.3 + 0.4 * Math.random(), 0.3 + 0.4 * Math.random(), 0.09 + 0.05 * F.lowS, clamp((0.45 + 0.5 * F.env) * s, 0, 1.4));
  else if (F.onset) drop(Math.random(), Math.random(), 0.035 + 0.04 * F.fluxN, clamp((0.2 + 0.45 * F.env) * s, 0, 1));
  // rain: louder → more and stronger fine drops; brighter sound → smaller drops
  rainAcc += dt * F.env * F.env * 40 * s;
  while (rainAcc >= 1) { rainAcc -= 1; drop(Math.random(), Math.random(), 0.012 + 0.02 * (1 - F.cenS), 0.1 + 0.25 * F.env); }
}

let last = performance.now() / 1000, meterT = 0;
function frame(ts: number) {
  const now = ts / 1000, dt = clamp(now - last, 0.001, 0.1); last = now;
  F.analyze(audio.read(), dt, now);
  if (audio.kind !== 'none') soundDrops(dt);
  // calm ↔ wild: how long ripples live, and how strongly they bend the picture
  water.damping = 0.972 + 0.024 * ui.calm;
  water.refraction = 0.6 + 1.6 * ui.calm;
  water.step(pending); pending.length = 0;
  water.render(now);
  if (audio.kind !== 'none' && now - meterT > 0.1) {
    meterT = now; const m = Math.round(clamp(F.env, 0, 1) * 10);
    lvl.textContent = `${'▮'.repeat(m)}${'▯'.repeat(10 - m)} ${F.active ? 'hearing sound' : 'quiet'}`;
  }
  if (Math.round(now * 60) % 120 === 0) audio.keepAlive();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
Object.assign(window, { __water: { water, F, audio, drop, ui } });
