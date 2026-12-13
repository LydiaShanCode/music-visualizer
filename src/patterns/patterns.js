'use strict';
import { SAMPLES, makeKit } from './samples.js';
/* Interaction-pattern playground: every audio → visual mapping on its own small dot grid. */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const ema = (a, b, tau, dt) => a + (b - a) * (1 - Math.exp(-dt / Math.max(tau, 1e-4)));
const ar = (a, b, dt, at, rl) => ema(a, b, b > a ? at : rl, dt);
function rnd(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------------- colour (same rules as the tool) ---------------- */
const BGS = [[255, 255, 255], [10, 10, 10], [31, 59, 255]], FG = ['#111111', '#EDEBE6', '#F4EBD0'];
function hsl2rgb(h, s, l) { h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100; const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]; }
const lin = c => { c /= 255; return c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); }, lum = c => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
function keyHSL(tonic, minor, conf = 1) {
  const maj = minor ? (tonic + 3) % 12 : tonic; let h = ((maj * 7) % 12) * 30;
  const tgt = minor ? 240 : 60, d = ((tgt - h + 540) % 360) - 180; h += Math.sign(d) * Math.min(Math.abs(d), 15);
  return { h, s: (minor ? 45 : 75) * conf, l: minor ? 35 : 60 };
}
function inkOn({ h, s, l }, bgI) {
  const bg = BGS[bgI]; let c = hsl2rgb(h, s, l);
  if (bgI === 0) while (contrast(c, bg) < 3 && l > 0) c = hsl2rgb(h, s, --l);
  else if (bgI === 1) while (contrast(c, bg) < 3 && l < 100) c = hsl2rgb(h, s, ++l);
  else { l = Math.max(l + 30, 62); c = hsl2rgb(h, s, l); while (contrast(c, bg) < 3 && l < 96) c = hsl2rgb(h, s, ++l); if (contrast(c, bg) < 3) c = [244, 235, 208]; }
  return c.map(v => Math.round(v));
}
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/* ---------------- shared signal ---------------- */
const ST = { bg: 0, dither: 'bayer', bpm: 124, play: true, src: 'sim' };
const A = { t: 0, dt: 0, env: 0, pulse: 0, hatP: 0, accP: 0, kick: false, hat: false, accent: false, low: 0, mid: 0, high: 0, cen: .5,
  chroma: new Float32Array(12), pitch: .5, note: false, calm: 0, rate: 0, charge: 0, tension: 0, release: false, section: 'groove', sectionT: 0, changed: false, beat: 0, step: 0, stepChanged: false, silent: false, rise: 0 };
const manual = { kick: false, hat: false, accent: false };
// 16-bar loop, as a DJ set would phrase it
const LOOP = ['groove', 'groove', 'groove', 'groove', 'build', 'build', 'build', 'gap', 'drop', 'drop', 'drop', 'drop', 'decay', 'decay', 'silence', 'groove'];
let simBeats = 0, lastStep = -1;
function simulate(dt) {
  const spb = 60 / ST.bpm;
  if (ST.play) simBeats += dt / spb;
  const bar = Math.floor(simBeats / 4) % 16, inBar = (simBeats / 4) % 1, step = Math.floor(simBeats * 4) % 16;
  const sec = ST.play ? LOOP[bar] : 'groove';
  let secStart = bar; while (secStart > 0 && LOOP[secStart - 1] === sec) secStart--;
  const secLen = LOOP.filter((s, i) => s === sec && i >= secStart && (i === secStart || LOOP[i - 1] === sec)).length;
  const prog = clamp((bar - secStart + inBar) / secLen, 0, 1);
  const stepNew = step !== lastStep && ST.play; lastStep = step;
  let env = 0, cen = .5, kick = false, hat = false, accent = false;
  if (!ST.play) { env = 0; cen = .5; }
  else if (sec === 'groove') { env = .62 + .06 * Math.sin(simBeats * Math.PI); cen = .5; if (stepNew) { kick = step % 4 === 0; hat = step % 4 === 2; } }
  else if (sec === 'build') { env = .2 + .75 * prog; cen = .3 + .5 * prog; if (stepNew) { kick = step % 4 === 0 && prog > .3; const dn = prog < .35 ? 4 : prog < .7 ? 2 : 1; hat = step % dn === (dn > 1 ? dn / 2 : 0); } }
  else if (sec === 'gap') { env = .06 + .18 * prog; cen = .75 + .2 * prog; if (stepNew) hat = step % 2 === 0 && Math.random() < .6; }
  else if (sec === 'drop') { env = .7 + .3 * Math.sin(Math.PI * prog); cen = .62; if (stepNew) { kick = step % 4 === 0; hat = step % 2 === 1; accent = step === 0 && (bar - secStart) % 2 === 0; } }
  else if (sec === 'decay') { env = .8 * (1 - prog) + .1; cen = .5 - .25 * prog; if (stepNew) { kick = step % 4 === 0 && prog < .6; hat = step % 4 === 2; } }
  else env = 0;
  const chord = [[4, 8, 11], [11, 3, 6], [1, 4, 8], [9, 1, 4]][bar % 4];
  for (let i = 0; i < 12; i++) A.chroma[i] = ema(A.chroma[i], (chord.includes(i) ? .8 + .2 * Math.random() : .1 * Math.random()) * (env > .05 ? 1 : 0), .25, dt);
  // a simple lead line: one note per beat in groove/drop, held notes in decay
  let note = false; if (stepNew && env > .1 && sec !== 'gap' && (sec === 'decay' ? step % 8 === 0 : step % 4 === 2)) note = true;
  return { env, cen, kick, hat, accent, sec, prog, step, stepNew, note };
}
/* soft, atmospheric source: slow swells and a long melody line, no drums */
const AMB = { nextNote: 0, deg: 4, t: 0 }, SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
function simulateAmbient(dt) {
  AMB.t += dt; simBeats += dt / (60 / 72);
  const env = .3 + .14 * Math.sin(AMB.t * .45) + .06 * Math.sin(AMB.t * 1.3);
  let note = false;
  if (AMB.t >= AMB.nextNote) { note = true; AMB.deg = clamp(AMB.deg + [-2, -1, -1, 1, 1, 2, 0][(Math.random() * 7) | 0], 0, SCALE.length - 1); AMB.nextNote = AMB.t + [.45, .7, .9, 1.4, 2.2][(Math.random() * 5) | 0]; }
  const pc = (4 + SCALE[AMB.deg]) % 12;
  for (let i = 0; i < 12; i++) A.chroma[i] = ema(A.chroma[i], i === pc ? 1 : [4, 11, 8].includes(i) ? .55 : .05, .3, dt);
  const step = Math.floor(simBeats * 4) % 16, stepNew = step !== lastStep; lastStep = step;
  return { env, cen: .3 + .3 * AMB.deg / SCALE.length, kick: false, hat: false, accent: false, sec: 'ambient', prog: 0, step, stepNew, note, pitch: AMB.deg / (SCALE.length - 1) };
}
/* ---- mic analysis (compact version of the tool's) ---- */
const MEL = { cur: -1, cand: -1, candT: 0, pitch: .5 };
let ac, an, anF, fdb, fdbF, pF, tdom, micStream;
const M = { floor: .001, active: false, quietT: 0, peak: .02, avg: .02, fPk: 1, fMean: 0, pf: 0, lPk: .3, lMean: 0, pl: 0, hPk: .3, hMean: 0, ph: 0, lastOn: -9, lastK: -9, lastH: -9, gapT: 0, sec: 'silence', secT: 0, beatPh: 0 };
let inBus;
/** one analysis chain shared by the mic and the sample tracks */
async function ensureAudio() {
  if (!ac) {
    ac = new AudioContext();
    an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = .8; anF = ac.createAnalyser(); anF.fftSize = 1024; anF.smoothingTimeConstant = 0;
    inBus = ac.createGain(); inBus.connect(an); inBus.connect(anF);
    fdb = new Float32Array(1024); fdbF = new Float32Array(512); pF = new Float32Array(512); tdom = new Float32Array(2048);
  }
  await ac.resume();
}
/** forget what the live analysis learned, so a new source starts clean */
function resetLive() { Object.assign(M, { active: false, quietT: 0, peak: .02, avg: .02, gapT: 0, sec: 'silence', secT: 0, beatPh: 0, lastOn: -9, lastK: -9, lastH: -9 }); Object.assign(MEL, { cur: -1, cand: -1, candT: 0 }); }
async function startMic() {
  stopSample(false);
  try {
    await ensureAudio();
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    ac.createMediaStreamSource(micStream).connect(inBus);
    resetLive(); ST.src = 'mic'; syncBar();
  } catch (e) { alert('Microphone not available: ' + e.message); }
}
function stopMic() { if (micStream) micStream.getTracks().forEach(t => t.stop()); micStream = null; ST.src = 'sim'; syncBar(); }

/* ---- sample tracks: a short clip per pattern, heard and analysed like the mic ---- */
const SMP = { cur: null };
async function playSample(tile) {
  const rec = SAMPLES[tile.p.name]; if (!rec) return;
  const again = SMP.cur && SMP.cur.tile === tile;
  const prev = SMP.cur ? SMP.cur.prev : ST.src === 'mic' ? 'sim' : ST.src;
  stopSample(false); if (ST.src === 'mic') stopMic();
  if (again) { ST.src = prev; syncBar(); return; }          // second click stops it
  await ensureAudio();
  const master = ac.createGain(); master.gain.value = .8; master.connect(inBus); master.connect(ac.destination);
  ST.bpm = rec.bpm; document.getElementById('bpm').value = rec.bpm; document.getElementById('bpmv').textContent = rec.bpm;
  const dur = rec.play(makeKit(ac, master), ac.currentTime + .1, 60 / rec.bpm);
  resetLive(); ST.src = 'sample'; ST.play = true;
  // keep listening a moment after the clip, so releases and fades finish on screen
  SMP.cur = { tile, master, prev, timer: setTimeout(() => stopSample(true), (dur + 1.6) * 1000) };
  syncBar();
}
function stopSample(restore) {
  const c = SMP.cur; if (!c) return; SMP.cur = null;
  clearTimeout(c.timer); try { c.master.disconnect(); } catch (e) { /* already gone */ }
  if (restore) { ST.src = c.prev; syncBar(); }
}
function analyseMic(dt, now) {
  an.getFloatTimeDomainData(tdom); let ss = 0; for (const v of tdom) ss += v * v; const rms = Math.sqrt(ss / 2048);
  an.getFloatFrequencyData(fdb); anF.getFloatFrequencyData(fdbF);
  const hz = ac.sampleRate / 2048, hzF = ac.sampleRate / 1024; let num = 0, den = 0, e0 = 0, e2 = 0;
  const ch = new Float32Array(12);
  for (let i = 1; i < 1024; i++) { const m = fdb[i] > -140 ? Math.pow(10, fdb[i] / 20) : 0, f = i * hz; num += f * m; den += m; if (f < 250) e0 += m * m; else if (f > 2000) e2 += m * m; }
  for (let i = 2; i < 1023; i++) { const f = i * hz; if (f < 127 || f > 4067) continue; if (fdb[i] <= fdb[i - 1] || fdb[i] < fdb[i + 1] || fdb[i] < -70) continue; const pc = ((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12; ch[pc] += Math.pow(10, fdb[i] / 20) * 400 / f; }
  let flux = 0, lf = 0, hf = 0;
  for (let i = 1; i < 512; i++) { const lm = fdbF[i] > -140 ? Math.log1p(Math.pow(10, fdbF[i] / 20) * 1000) : 0, d = lm - pF[i]; pF[i] = lm; if (d > 0) { flux += d; const f = i * hzF; if (f < 150) lf += d; else if (f > 6000) hf += d; } }
  if (rms < M.floor) M.floor = ema(M.floor, rms, .4, dt); else if (!M.active && rms < M.floor * 6) M.floor = ema(M.floor, rms, 2.5, dt);
  M.fPk = Math.max(flux, M.fPk * Math.exp(-dt / 10), 1); const fn = flux / M.fPk; M.fMean = ema(M.fMean, fn, .35, dt);
  let onset = false; if (fn > M.fMean * 1.35 + .1 && M.pf <= M.fMean * 1.35 + .1 && now - M.lastOn > .11) { onset = true; M.lastOn = now; } M.pf = fn;
  const on = M.floor * 2.4 + .0025, rhythmic = now - M.lastOn < 2;
  if (rms > on && (rhythmic || rms > on * 3)) { M.active = true; M.quietT = 0; } else if (rms < M.floor * 1.7 + .0018 || !rhythmic) { M.quietT += dt; if (M.quietT > .3) M.active = false; }
  M.peak = Math.max(rms, M.peak * Math.exp(-dt / 25), .01); if (M.active) M.avg = ema(M.avg, rms, 8, dt);
  M.lPk = Math.max(lf, M.lPk * Math.exp(-dt / 8), .3); const ln = lf / M.lPk; M.lMean = ema(M.lMean, ln, .3, dt);
  let kick = false; if (M.active && ln > M.lMean * 1.4 + .2 && M.pl <= M.lMean * 1.4 + .2 && now - M.lastK > .18) { kick = true; M.lastK = now; } M.pl = ln;
  M.hPk = Math.max(hf, M.hPk * Math.exp(-dt / 8), .3); const hn = hf / M.hPk; M.hMean = ema(M.hMean, hn, .3, dt);
  let hat = false; if (M.active && !kick && hn > M.hMean * 1.4 + .2 && M.ph <= M.hMean * 1.4 + .2 && now - M.lastH > .07) { hat = true; M.lastH = now; } M.ph = hn;
  const env = M.active ? clamp(rms / M.peak, 0, 1) : 0;
  const accent = onset && fn > .85 && env > .7;
  // coarse sections: silence / gap (breakdown) / drop (return) / groove
  let sec = M.sec; const prev = sec;
  if (!M.active) sec = 'silence';
  else if (rms < .3 * M.avg) { M.gapT += dt; if (M.gapT > .4) sec = 'gap'; }
  else { M.gapT = 0; if (prev === 'gap' || prev === 'silence') sec = 'drop'; else if (prev === 'drop' && M.secT > 4 * 240 / ST.bpm / 4) sec = 'groove'; }
  if (sec !== prev) M.secT = 0; else M.secT += dt;
  M.sec = sec;
  // beat clock nudged by kicks for the beat-driven tiles
  const spb = 60 / ST.bpm; M.beatPh += dt / spb;
  if (kick) { const fr = M.beatPh % 1, err = fr < .5 ? fr : fr - 1; M.beatPh -= err * .4; }
  const mx = Math.max(...ch, 1e-9); for (let i = 0; i < 12; i++) A.chroma[i] = ema(A.chroma[i], ch[i] / mx, .25, dt);
  const cen = clamp(Math.log2(Math.max(den > 0 ? num / den : 1, 1) / 150) / Math.log2(40), 0, 1);
  const step = Math.floor(M.beatPh * 4) % 16, stepNew = step !== lastStep; lastStep = step;
  A.low = ema(A.low, Math.min(1, Math.sqrt(e0) * 20), .1, dt); A.high = ema(A.high, Math.min(1, Math.sqrt(e2) * 60), .15, dt);
  // dominant pitch 150–1500 Hz → melody note events
  let note = false, bi = -1, bv = -200; for (let i = Math.ceil(150 / hz); i < 1500 / hz; i++) if (fdb[i] > bv) { bv = fdb[i]; bi = i; }
  if (M.active && bi > 0 && bv > -75) { const midi = Math.round(69 + 12 * Math.log2(bi * hz / 440)); if (midi !== MEL.cur) { if (midi === MEL.cand) { MEL.candT += dt; if (MEL.candT > .08) { MEL.cur = midi; note = true; MEL.pitch = clamp((midi - 50) / 36, 0, 1); } } else { MEL.cand = midi; MEL.candT = 0; } } }
  return { env, cen, kick, hat: hat || (onset && !kick && !accent), accent, sec, prog: clamp(M.secT / (8 * spb), 0, 1), step, stepNew, beat: M.beatPh, note, pitch: MEL.pitch };
}
function updateSignal(dt, now) {
  const live = (ST.src === 'mic' || ST.src === 'sample') && an;
  const r = live ? analyseMic(dt, now) : ST.src === 'ambient' ? simulateAmbient(dt) : simulate(dt);
  A.t = now; A.dt = dt;
  A.kick = r.kick || manual.kick; A.hat = r.hat || manual.hat; A.accent = r.accent || manual.accent;
  manual.kick = manual.hat = manual.accent = false;
  A.env = ar(A.env, Math.max(r.env, A.accent ? .95 : 0), dt, .03, .3);
  if (A.kick) A.pulse = 1; else A.pulse *= Math.exp(-dt / .14);
  if (A.hat) A.hatP = 1; else A.hatP *= Math.exp(-dt / .08);
  if (A.accent) A.accP = 1; else A.accP *= Math.exp(-dt / .4);
  A.cen = ema(A.cen, r.cen, .6, dt);
  if (!live) { A.low = clamp(A.env * .45 + A.pulse * .6, 0, 1); A.high = clamp(A.hatP * .8 + (r.sec === 'gap' ? .3 : 0) + (r.sec === 'build' ? .4 * r.prog : 0), 0, 1); }
  A.mid = A.env;
  A.changed = r.sec !== A.section; if (A.changed) A.sectionT = 0; else A.sectionT += dt;
  A.section = r.sec; A.rise = r.prog; A.silent = r.sec === 'silence';
  A.step = r.step; A.stepChanged = r.stepNew; A.beat = r.beat != null ? r.beat : simBeats;
  A.note = !!r.note; if (r.pitch != null) A.pitch = ema(A.pitch, r.pitch, .12, dt); else if (A.note) A.pitch = clamp(A.pitch + (Math.random() - .5) * .3, .15, .85);
  // energy rise: hit density + brightness + loudness, and whether it is climbing
  const hits = (A.kick ? 1 : 0) + (A.hat ? 1 : 0) + (A.accent ? 1 : 0);
  A.rate = A.rate * Math.exp(-dt / 1) + hits;                       // ≈ hits per second
  A.calm = ema(A.calm, 1 - clamp(A.rate / 5, 0, 1), .8, dt);       // sustained, un-percussive sound
  const prevC = A.charge; A.charge = ema(A.charge, clamp(.45 * clamp(A.rate / 9, 0, 1) + .3 * A.cen + .25 * A.env, 0, 1), 1, dt);
  const climbing = live ? (A.charge - prevC) / dt > .02 : (A.section === 'build' || A.section === 'gap');
  A.release = A.changed && A.section === 'drop';
  A.tension = A.release ? 0 : ar(A.tension, climbing ? Math.max(A.charge, live ? 0 : A.rise) : 0, dt, .25, live ? 1.5 : .5);
}

/* ---------------- drawing helpers (white tone on black, at 1 px per dot cell) ---------------- */
const GW = 72, GH = 48, CX = 36, CY = 24;
function disc(c, x, y, r) { c.beginPath(); c.arc(x, y, Math.max(.1, r), 0, TAU); c.fill(); }
function petal(c, x, y, a, r0, len, wid) {
  const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca, bx = x + ca * r0, by = y + sa * r0, tx = x + ca * (r0 + len), ty = y + sa * (r0 + len);
  c.beginPath(); c.moveTo(bx, by);
  c.bezierCurveTo(bx + ca * len * .3 + nx * wid, by + sa * len * .3 + ny * wid, tx - ca * len * .35 + nx * wid * .8, ty - sa * len * .35 + ny * wid * .8, tx, ty);
  c.bezierCurveTo(tx - ca * len * .35 - nx * wid * .8, ty - sa * len * .35 - ny * wid * .8, bx + ca * len * .3 - nx * wid, by + sa * len * .3 - ny * wid, bx, by);
}
function star(c, x, y, s, rot = 0) { if (s < .5) return; c.save(); c.translate(x, y); c.rotate(rot); const w = s * .13; c.beginPath(); c.moveTo(s, 0); c.quadraticCurveTo(w, w, 0, s); c.quadraticCurveTo(-w, w, -s, 0); c.quadraticCurveTo(-w, -w, 0, -s); c.quadraticCurveTo(w, -w, s, 0); c.fill(); c.restore(); }
function rays(c, x, y, n, len, w, rot = 0, a0 = 1) {
  for (let i = 0; i < n; i++) {
    const m = i % 4 === 0 ? 1 : i % 2 ? .45 : .7, a = i / n * TAU + rot, L = len * m, ca = Math.cos(a), sa = Math.sin(a);
    const g = c.createLinearGradient(x, y, x + ca * L, y + sa * L); g.addColorStop(0, `rgba(255,255,255,${a0})`); g.addColorStop(1, 'rgba(255,255,255,.04)');
    c.strokeStyle = g; c.lineWidth = w * (m === 1 ? 1 : .7); c.beginPath(); c.moveTo(x + ca * 2, y + sa * 2); c.lineTo(x + ca * L, y + sa * L); c.stroke();
  }
}
function rosette(c, x, y, n, r, open = 1, rot = 0, fill = .2) {
  for (let k = 0; k < n; k++) { petal(c, x, y, k / n * TAU + rot, r * .2, r * (.4 + .6 * open), r * (.12 + .2 * open)); c.fillStyle = `rgba(255,255,255,${fill})`; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = .9; c.stroke(); }
  c.fillStyle = '#fff'; disc(c, x, y, r * .16);
}
function ring(c, x, y, r, al, lw, sc = 0, amp = 0, ph = 0) {
  c.strokeStyle = `rgba(255,255,255,${al})`; c.lineWidth = lw; c.beginPath();
  for (let s = 0; s <= 96; s++) { const a = s / 96 * TAU, rr = r + amp * Math.sin(a * sc + ph); s ? c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.stroke();
}
/* a small vine: kick surges, hat tendrils, accent splits */
function vineInit(s, seed) { s.rng = rnd(seed); s.br = []; s.budget = 6; s.acc = 0; s.age = 0; s.leaves = []; vineAdd(s, 3, GH - 6, -.55, 0, 70, 1); }
function vineAdd(s, x, y, h, depth, maxLen, side) { if (s.br.length > 34) return null; const b = { p: [x, y], h, depth, len: 0, maxLen, state: 0, side, ck: 0, ca: 0, ph: s.rng() * TAU }; s.br.push(b); return b; }
function vineStep(s, b) {
  const p = b.p, n = p.length; let x = p[n - 2], y = p[n - 1], ds = .6;
  if (b.state === 0) {
    let k = Math.sin(b.len * .08 + b.ph) * (.03 + .05 * A.cen) * (b.depth ? 1.6 : 1);
    if (!b.depth) k += Math.atan2(Math.sin(Math.atan2(CY - 4 - y, CX + 6 - x) - b.h), Math.cos(Math.atan2(CY - 4 - y, CX + 6 - x) - b.h)) * .04; else k += b.side * .02;
    b.h += k * ds; b.len += ds; if (b.len >= b.maxLen) { b.state = 1; b.ck = b.depth ? .14 : .07; }
  } else { b.ck = Math.min(1.3, b.ck * (1 + (.05 + .25 * A.cen) * ds)); b.h += b.side * b.ck * ds; b.ca += b.ck * ds; if (b.ca > TAU * 1.5) b.state = 2; }
  p.push(x + Math.cos(b.h) * ds, y + Math.sin(b.h) * ds);
}
function vineTendril(s) { const g = s.br.filter(b => b.state === 0 && b.depth < 2); if (!g.length) return; const b = g[0].depth === 0 && s.rng() < .7 ? g[0] : g[Math.floor(s.rng() * g.length)]; const p = b.p, x = p[p.length - 2], y = p[p.length - 1]; b.side = -b.side; if (vineAdd(s, x, y, b.h + b.side * .9, b.depth + 1, 4 + s.rng() * 8, b.side) && s.rng() < .5) s.leaves.push({ x, y, a: b.h - b.side * 1.1, g: 0 }); }
function vineSplit(s) { const g = s.br.filter(b => b.state === 0); if (!g.length) return; const b = g[Math.floor(s.rng() * g.length)], p = b.p, sd = s.rng() < .5 ? -1 : 1; vineAdd(s, p[p.length - 2], p[p.length - 1], b.h + sd * .75, Math.min(2, b.depth + 1), 14 + s.rng() * 10, sd); }
function vineUpdate(s, kickSurge = true) {
  s.age += A.dt; for (const l of s.leaves) l.g = Math.min(1, l.g + A.dt * 1.5);
  if (kickSurge && A.kick) s.budget = Math.min(s.budget + 5 + 10 * A.env, 30);
  if (A.hat) vineTendril(s); if (A.accent) vineSplit(s);
  const burst = Math.min(s.budget, A.dt * 70); s.budget -= burst; s.acc += burst + (kickSurge ? .8 + 2 * A.env : 12 * A.env) * A.dt;
  let n = Math.min(40, Math.floor(s.acc / .6)); s.acc -= n * .6;
  while (n-- > 0) for (const b of s.br) if (b.state !== 2) vineStep(s, b);
  if (s.br.every(b => b.state === 2) && s.age > 2) vineInit(s, (Math.random() * 1e9) | 0);
}
function vineDraw(c, s) {
  c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.fillStyle = '#fff';
  for (const b of s.br) { const p = b.p; c.lineWidth = b.depth ? .8 : 1.2 + 1.6 * A.low; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); if (b.state === 0) disc(c, p[p.length - 2], p[p.length - 1], 1 + A.pulse); }
  for (const l of s.leaves) { petal(c, l.x, l.y, l.a, .3, 5 * l.g, 1.8 * l.g); c.fillStyle = 'rgba(255,255,255,.25)'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = .7; c.stroke(); }
}

/* ---------------- the patterns ---------------- */
const PATTERNS = [
  { name: 'Kick ripple', use: 1, trig: 'Kick (sub-150 Hz attack), or the predicted beat once locked', resp: 'A ring leaves the focal point and fades within 0.9 s, so the four-on-the-floor reads at a glance.',
    init(s) { s.r = []; }, update(s) { if (A.kick) s.r.push(0); s.r = s.r.map(v => v + A.dt).filter(v => v < .9); },
    draw(c, s) { c.fillStyle = '#fff'; disc(c, CX, CY, 1.6 + 2 * A.pulse); for (const t of s.r) { const k = t / .9; ring(c, CX, CY, 2 + 30 * Math.pow(k, .7), .9 * Math.pow(1 - k, 1.5), 1.3); } } },
  { name: 'Starburst rays', use: 1, trig: 'Loudness (continuous) + kick', resp: 'Ray length follows loudness; each kick makes the rays jump about 25% and settle within 150 ms.',
    init(s) { s.len = 0; s.rot = 0; }, update(s) { s.len = ema(s.len, 22 * (.3 + .75 * A.env), .05, A.dt); s.rot += A.dt * .04; },
    draw(c, s) { const g = c.createRadialGradient(CX, CY, 0, CX, CY, 26); g.addColorStop(0, 'rgba(255,255,255,.16)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; disc(c, CX, CY, 26); rays(c, CX, CY, 40, s.len * (1 + .25 * A.pulse), .8 + .8 * A.low, s.rot); c.fillStyle = '#fff'; disc(c, CX, CY, 1.6 + 1.2 * A.pulse); } },
  { name: 'Petal bloom', use: 1, trig: 'Loudness relative to the phrase peak (ARCH phrases)', resp: 'Petals open as the phrase reaches its peak and close as it resolves.',
    init(s) { s.o = 0; s.pk = .1; }, update(s) { s.pk = Math.max(s.pk * Math.exp(-A.dt / 8), A.env, .1); s.o = ema(s.o, Math.pow(A.env / s.pk, 2.2), .35, A.dt); },
    draw(c, s) { for (let L = 0; L < 2; L++) for (let k = 0; k < 10; k++) { petal(c, CX, CY, k / 10 * TAU + (L ? Math.PI / 10 : 0), 3, (4 + 14 * s.o) * (L ? .7 : 1), (1 + 4 * s.o) * (L ? .7 : 1)); c.fillStyle = `rgba(255,255,255,${L ? .07 : .15})`; c.fill(); c.strokeStyle = `rgba(255,255,255,${L ? .55 : 1})`; c.lineWidth = .9; c.stroke(); } c.fillStyle = '#fff'; disc(c, CX, CY, 2.5); } },
  { name: 'Vine surge', use: 1, trig: 'Kick → growth surge · hat → tendril curl · accent → new branch', resp: 'The vine lurches forward on the kick, creeps between, and curls tendrils on off-beats. Only spawned on a real build.',
    init(s) { vineInit(s, 7); }, update(s) { vineUpdate(s, true); }, draw(c, s) { vineDraw(c, s); } },
  { name: 'Breathing rings', use: 1, trig: 'Loudness (30 ms attack / 300 ms release) + kick', resp: 'Scalloped rings slowly emanate and swell with loudness; kicks push them outward. Used for flat, sustained phrases.',
    init(s) { s.b = .3; s.ph = 0; }, update(s) { s.b = ar(s.b, A.env + .45 * A.pulse, A.dt, .03, .3); s.ph += A.dt * (.2 + ST.bpm / 600); },
    draw(c, s) { for (let i = 0; i < 9; i++) { const r = (i + (s.ph * .5) % 1) * 3.2 * (.8 + .5 * s.b); if (r > 28) continue; ring(c, CX, CY, r, (.3 + .7 * (.5 + .5 * Math.cos(i * .9 - s.ph * 3))) * Math.pow(1 - r / 28, .5), 1 + A.low * .8, 8, .8 * (.3 + s.b), s.ph * (i % 2 ? 1 : -1)); } rosette(c, CX, CY, 8, 5 * (.8 + .4 * s.b), 1, s.ph * .2, .3); } },
  { name: 'Gather → drop burst', use: 1, trig: 'Breakdown (loudness < 30% of average for a beat), then the first strong hit after it', resp: 'In the gap, streaks are pulled inward, tightening with the riser. On the drop, a starburst blooms in 0.3 s with a ripple.',
    init(s) { s.rise = 0; s.R = 30; s.b = 0; s.mode = 'idle'; }, update(s) {
      if (A.section === 'gap') { s.mode = 'gap'; s.rise = ema(s.rise, clamp(A.rise * .7 + A.cen * .4, 0, 1), .2, A.dt); s.R = ema(s.R, 30 * (1 - .7 * s.rise), .15, A.dt); }
      else if (s.mode === 'gap' || (A.changed && A.section === 'drop')) { s.mode = 'burst'; s.b = 0; s.rise = 0; s.R = 30; }
      if (s.mode === 'burst') { s.b = Math.min(1, s.b + A.dt / .3); if (A.section === 'groove' && A.sectionT > 1) s.mode = 'idle'; } },
    draw(c, s) {
      if (s.mode === 'gap') { c.lineWidth = .9; for (let i = 0; i < 48; i++) { const a = i / 48 * TAU, r = s.R * (.6 + .4 * ((i * 37) % 11) / 11), r2 = r + 4 + 6 * s.rise, g = c.createLinearGradient(CX + Math.cos(a) * r, CY + Math.sin(a) * r, CX + Math.cos(a) * r2, CY + Math.sin(a) * r2); g.addColorStop(0, `rgba(255,255,255,${.35 + .65 * s.rise})`); g.addColorStop(1, 'rgba(255,255,255,0)'); c.strokeStyle = g; c.beginPath(); c.moveTo(CX + Math.cos(a) * r, CY + Math.sin(a) * r); c.lineTo(CX + Math.cos(a) * r2, CY + Math.sin(a) * r2); c.stroke(); } c.fillStyle = '#fff'; disc(c, CX, CY, .8 + 3 * s.rise); }
      else if (s.mode === 'burst') { const e = 1 - Math.pow(1 - s.b, 3); rays(c, CX, CY, 48, 26 * e * (.4 + .6 * A.env) * (1 + .25 * A.pulse), 1); rosette(c, CX, CY, 10, 7 * e, A.env, 0, .15); }
      else { c.fillStyle = 'rgba(255,255,255,.6)'; disc(c, CX, CY, 1.2); ring(c, CX, CY, 6, .3, .8); } } },
  { name: 'Falling drift', use: 1, trig: 'FALLING phrase (loudness slope < −18% per bar)', resp: 'The current image switches to error diffusion; columns drip downward at different speeds and dots drop out.',
    init(s) { s.p = 0; }, update(s) { s.p = A.section === 'decay' ? clamp(A.sectionT / (8 * 60 / ST.bpm), 0, 1) : Math.max(0, s.p - A.dt * 2); },
    draw(c) { ring(c, CX, CY, 18, .6, 1, 10, 1.2); ring(c, CX, CY, 12, .5, .9); rosette(c, CX, CY, 12, 9, .9, 0, .3); rays(c, CX, CY, 24, 22, .8); },
    post(t, s) { if (s.p <= 0) return; const tmp = t.slice(); for (let x = 0; x < GW; x++) { const sh = Math.floor(Math.pow(s.p, 1.4) * GH * .6 * (.25 + .75 * ((x * 73) % 17) / 17)); for (let y = 0; y < GH; y++) { const i = y * GW + x, sy = y - sh; let v = sy >= 0 ? tmp[sy * GW + x] : 0; if (((x * 131 + y * 71) % 97) / 97 < s.p * .85) v = 0; t[i] = v; } } },
    dither(s) { return s.p > 0 ? 'diffusion' : null; } },
  { name: 'Ghost thinning', use: 1, trig: 'Phrase boundary (novelty peak, breakdown, or 8 bars)', resp: 'The old composition stays as a ghost in the old ink and thins out through the Bayer threshold while the new one grows from its tips.',
    init(s) { s.m = 0; s.g = null; s.age = 0; s.lastBar = -1; }, update(s) { s.age += A.dt; const bar = Math.floor(A.beat / 4); if (bar !== s.lastBar && bar % 2 === 0) { s.snap = true; s.m = (s.m + 1) % 3; s.age = 0; } s.lastBar = bar; },
    draw(c, s) { const g = Math.min(1, s.age / .8); if (s.m === 0) rays(c, CX, CY, 32, 26 * g, 1); else if (s.m === 1) { for (let i = 1; i < 6; i++) ring(c, CX, CY, i * 5 * g, .8, 1, 6, .8); } else rosette(c, CX, CY, 8, 14 * g, 1, 0, .25); },
    postLv(lv, s, tile) { if (s.snap) { s.g = s.prev ? s.prev.slice() : null; s.snap = false; } s.prev = lv.slice(); if (!s.g) return; const gp = clamp(s.age / (8 * 60 / ST.bpm), 0, 1); for (let i = 0; i < lv.length; i++) if (!lv[i] && s.g[i] && s.g[i] < 4 && tile.bay[i] >= gp) lv[i] = s.g[i] + 4; } },
  { name: 'Sparkle accents', use: 1, trig: 'Attacks that are not kicks, when there is no vine to curl', resp: 'A 4-point glyph pops near the composition, floats up and fades.',
    init(s) { s.sp = []; }, update(s) { if (A.hat || A.accent) s.sp.push({ x: 8 + Math.random() * 56, y: 8 + Math.random() * 32, s: 2 + Math.random() * 3 + (A.accent ? 3 : 0), t: 0, l: .5 + Math.random() * .7 }); for (const p of s.sp) { p.t += A.dt; p.y -= A.dt * 2; } s.sp = s.sp.filter(p => p.t < p.l).slice(-30); },
    draw(c, s) { c.fillStyle = 'rgba(255,255,255,.35)'; disc(c, CX, CY, 1); c.fillStyle = '#fff'; for (const p of s.sp) star(c, p.x, p.y, p.s * Math.pow(Math.sin(Math.PI * p.t / p.l), .6)); } },
  { name: 'High-band dust', use: 1, trig: 'Energy above 2 kHz (hats, air, risers)', resp: 'Sparse single dots scatter across the frame, more as the top end gets busier.',
    init() {}, update() {}, draw(c) { c.fillStyle = 'rgba(255,255,255,.5)'; disc(c, CX, CY, 1.2); },
    postLv(lv) { const n = Math.floor(Math.pow(A.high, 1.5) * lv.length * .03); for (let k = 0; k < n; k++) { const i = (Math.random() * lv.length) | 0; if (!lv[i]) lv[i] = Math.random() < .2 ? 2 : 1; } } },
  { name: 'Silence static', use: 1, trig: 'No music: below the learned noise floor, or no attacks for 2 s', resp: 'Everything dissolves to a few short-lived specks. Music returning after a gap is treated as a drop.',
    init(s) { s.p = 0; s.sp = []; }, update(s) { s.p = ar(s.p, A.silent ? 0 : 1, A.dt, .06, .35); },
    draw(c, s) { if (s.p < .02) return; c.globalAlpha = s.p; rosette(c, CX, CY, 10, 12 * (.6 + .4 * A.env), A.env, 0, .2); ring(c, CX, CY, 17, .6, 1, 10, .8); c.globalAlpha = 1; },
    postLv(lv, s) { const n = Math.round(lv.length * .004 * (1 - s.p)); for (const p of s.sp) p.t += A.dt; s.sp = s.sp.filter(p => p.t < p.l).slice(0, n); while (s.sp.length < n) s.sp.push({ i: (Math.random() * lv.length) | 0, t: 0, l: .08 + Math.random() * .6 }); for (const p of s.sp) if (!lv[p.i]) lv[p.i] = 1; } },
  { name: 'Key → ink', use: 1, trig: 'Key and mode (Krumhansl–Schmuckler over 8 s of chroma), committed at phrase boundaries', resp: 'Hue = position on the circle of fifths × 30°. Major warms (s75 l60), minor cools and darkens (s45 l35). Crossfades over 1.5 s. Demo cycles keys every 2 bars.',
    init(s) { s.k = 0; s.lastBar = -1; }, update(s, tile) { const KEYS = [[4, 0], [0, 1], [7, 0], [9, 1], [2, 0], [1, 1], [9, 0], [6, 1]]; const bar = Math.floor(A.beat / 4); if (bar !== s.lastBar && bar % 2 === 0) s.k = (s.k + 1) % KEYS.length; s.lastBar = bar; const [t, m] = KEYS[s.k], h = keyHSL(t, !!m); tile.inkHSL = h; tile.live.textContent = `${NOTE[t]} ${m ? 'minor' : 'major'} → hue ${Math.round(h.h)}°, s${h.s}, l${h.l}`; },
    draw(c) { rosette(c, CX, CY, 12, 14, 1, 0, .3); ring(c, CX, CY, 19, .7, 1.1, 12, 1); for (let i = 0; i < 12; i++) { c.fillStyle = '#fff'; disc(c, CX + Math.cos(i / 12 * TAU) * 22, CY + Math.sin(i / 12 * TAU) * 22, 1); } } },

  /* ---------------- ideas ---------------- */
  { name: 'Chroma rosette', use: 0, trig: '12-bin chroma (pitch-class energy)', resp: 'Twelve petals on the circle of fifths; each grows with its pitch class, so chords show as a shape and key changes rotate the bloom.',
    init(s) { s.v = new Float32Array(12); }, update(s) { for (let i = 0; i < 12; i++) s.v[i] = ema(s.v[i], A.chroma[(i * 7) % 12], .15, A.dt); },
    draw(c, s) { for (let i = 0; i < 12; i++) { petal(c, CX, CY, i / 12 * TAU - Math.PI / 2, 2.5, 3 + 18 * s.v[i], 1 + 2.5 * s.v[i]); c.fillStyle = `rgba(255,255,255,${.1 + .3 * s.v[i]})`; c.fill(); c.strokeStyle = `rgba(255,255,255,${.4 + .6 * s.v[i]})`; c.lineWidth = .9; c.stroke(); } c.fillStyle = '#fff'; disc(c, CX, CY, 2); } },
  { name: 'Band lattice', use: 0, fit: 'deep house / techno: repetitive, bass-led loops; the grid repeats as the groove does', trig: 'Low / mid / high band energy', resp: 'A standing-wave lattice split into three registers: bass swells big slow dots at the bottom, mids breathe the middle, highs twinkle the top.',
    init(s) { s.ph = 0; }, update(s) { s.ph += A.dt; },
    draw(c, s) { for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 12; gx++) { const x = 3 + gx * 6, y = 3 + gy * 6, band = gy < 3 ? A.high : gy < 5 ? A.mid : A.low, w = Math.cos(gx * .9 + s.ph * (gy < 3 ? 6 : gy < 5 ? 2 : 1)) * Math.cos(gy * .7 - s.ph); c.fillStyle = '#fff'; disc(c, x, y, (.3 + 2.2 * Math.abs(w) * band) * (gy < 3 ? .6 : gy < 5 ? .9 : 1.3)); } } },
  { name: 'Step ring', use: 0, fit: '4/4 grooves where the drum pattern is the hook', trig: 'Beat clock (16th steps) + kick / hat hits', resp: 'Sixteen dots around a ring act like a sequencer: the current step is lit, and steps where hits land stay marked, revealing the groove pattern.',
    init(s) { s.h = new Float32Array(16); }, update(s) { for (let i = 0; i < 16; i++) s.h[i] *= Math.exp(-A.dt / 3); if (A.kick) s.h[A.step] = Math.max(s.h[A.step], 1); else if (A.hat) s.h[A.step] = Math.max(s.h[A.step], .55); },
    draw(c, s) { ring(c, CX, CY, 18, .25, .8); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU - Math.PI / 2, x = CX + Math.cos(a) * 18, y = CY + Math.sin(a) * 18; c.fillStyle = '#fff'; disc(c, x, y, .7 + 2.2 * s.h[i] + (i === A.step ? 1.2 : 0)); } c.fillStyle = '#fff'; disc(c, CX, CY, 1 + 3 * A.pulse); } },
  { name: 'Echo stamps', use: 0, trig: 'Accent or kick', resp: 'Each hit stamps the motif; copies scale outward and thin away, leaving a decaying trail of the rhythm.',
    init(s) { s.e = []; }, update(s) { if (A.kick || A.accent) s.e.push({ t: 0, big: A.accent }); for (const e of s.e) e.t += A.dt; s.e = s.e.filter(e => e.t < 1.4).slice(-8); },
    draw(c, s) { for (const e of s.e) { const k = e.t / 1.4; c.globalAlpha = Math.pow(1 - k, 1.5); c.fillStyle = '#fff'; star(c, CX, CY, (e.big ? 10 : 6) * (1 + 2.2 * k), k * .6); } c.globalAlpha = 1; c.fillStyle = '#fff'; star(c, CX, CY, 4 + 3 * A.pulse); } },
  { name: 'Brightness horizon', use: 0, trig: 'Spectral centroid over the last few seconds', resp: 'A scrolling horizon: brighter sound lifts the line, so builds read as climbing terrain and filtered breakdowns as valleys.',
    init(s) { s.h = new Float32Array(GW); s.acc = 0; }, update(s) { s.acc += A.dt; while (s.acc > .05) { s.acc -= .05; s.h.copyWithin(0, 1); s.h[GW - 1] = A.cen * (.3 + .7 * A.env); } },
    draw(c, s) { for (let x = 0; x < GW; x++) { const y = GH - 4 - s.h[x] * (GH - 10); const g = c.createLinearGradient(0, y, 0, GH); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(x, y, 1, GH - y); c.fillStyle = '#fff'; c.fillRect(x, y, 1, 1); } } },
  { name: 'Bass terrain', use: 0, fit: 'bass-heavy tracks (dub, deep house)', trig: 'Low-band energy history', resp: 'A mirrored waveform of the bass scrolls past; kicks print as tall spikes, rolling basslines as ridges.',
    init(s) { s.h = new Float32Array(GW); s.acc = 0; }, update(s) { s.acc += A.dt; while (s.acc > .033) { s.acc -= .033; s.h.copyWithin(0, 1); s.h[GW - 1] = A.low; } },
    draw(c, s) { for (let x = 0; x < GW; x++) { const a = s.h[x] * 20; c.fillStyle = `rgba(255,255,255,${.25 + .6 * s.h[x]})`; c.fillRect(x, CY - a, 1, a * 2 + .5); } } },
  { name: 'Mandala pen', use: 0, trig: 'Mids steer a pen, centroid sets its radius, kicks reverse its turn', resp: 'The pen trail is mirrored eight ways into a kaleidoscopic ornament that slowly fades, drawn by the music.',
    init(s) { s.a = 0; s.dir = 1; s.pts = []; }, update(s) { if (A.kick && Math.random() < .3) s.dir = -s.dir; s.a += A.dt * (.6 + 2.5 * A.mid) * s.dir; s.pts.push([s.a, 4 + 17 * A.cen + 3 * Math.sin(s.a * 3) * A.env]); if (s.pts.length > 90) s.pts.shift(); },
    draw(c, s) { c.lineWidth = .9; for (let m = 0; m < 8; m++) { const rot = m / 8 * TAU, f = m % 2 ? -1 : 1; for (let i = 1; i < s.pts.length; i++) { const [a0, r0] = s.pts[i - 1], [a1, r1] = s.pts[i]; c.strokeStyle = `rgba(255,255,255,${i / s.pts.length})`; c.beginPath(); c.moveTo(CX + Math.cos(f * a0 + rot) * r0, CY + Math.sin(f * a0 + rot) * r0); c.lineTo(CX + Math.cos(f * a1 + rot) * r1, CY + Math.sin(f * a1 + rot) * r1); c.stroke(); } } } },
  { name: 'Dithered flash', use: 0, trig: 'The drop hit (at most once per bar)', resp: 'The frame floods with dense dots and dissolves back through the dither within 0.6 s. A strong punctuation without a hard strobe.',
    init(s) { s.f = 0; s.last = -9; }, update(s) { if ((A.accent || (A.changed && A.section === 'drop')) && A.t - s.last > 240 / ST.bpm) { s.f = 1; s.last = A.t; } s.f *= Math.exp(-A.dt / .2); },
    draw(c, s) { if (s.f > .02) { const g = c.createRadialGradient(CX, CY, 0, CX, CY, 45); g.addColorStop(0, `rgba(255,255,255,${s.f})`); g.addColorStop(1, `rgba(255,255,255,${s.f * .4})`); c.fillStyle = g; c.fillRect(0, 0, GW, GH); } c.fillStyle = '#fff'; star(c, CX, CY, 5); } },
  { name: 'Tempo orbit', use: 0, trig: 'Beat clock (phase-locked to kicks)', resp: 'Three moons orbit at beat, half-bar and bar speed. When the lock is good they line up on the downbeat.',
    init() {}, update() {},
    draw(c) { const b = A.beat; for (const [r, per, sz] of [[8, 1, 1.4], [14, 2, 1.8], [20, 4, 2.4]]) { ring(c, CX, CY, r, .2, .7); const a = (b / per) % 1 * TAU - Math.PI / 2; c.fillStyle = '#fff'; disc(c, CX + Math.cos(a) * r, CY + Math.sin(a) * r, sz * (1 + .4 * A.pulse)); for (let k = 1; k < 6; k++) { c.fillStyle = `rgba(255,255,255,${.5 - k * .08})`; const ak = a - k * .12; disc(c, CX + Math.cos(ak) * r, CY + Math.sin(ak) * r, sz * .6); } } c.fillStyle = '#fff'; disc(c, CX, CY, 1.5); } },

  /* ---- builds: energy rise should take over the frame, not just a line ---- */
  { name: 'Density flood', use: 0, fit: 'builds and risers (EDM, house, techno)', group: 'build', trig: 'Rise in energy (hit density + brightness + loudness, while climbing)', resp: 'Grain spreads from the edges until the whole frame is dense with dots; the drop wipes it clean and the burst takes over. Coverage of the screen is the meter.',
    init(s) { s.ph = 0; s.flash = 0; }, update(s) { s.ph += A.dt * (.5 + 3 * A.tension); if (A.release) s.flash = 1; s.flash *= Math.exp(-A.dt / .25); },
    draw(c, s) { const T = A.tension; if (T > .01) { const im = c.createImageData(GW, GH), d = im.data; for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const edge = Math.max(Math.abs(x - CX) / CX, Math.abs(y - CY) / CY), reach = 1 - T * 1.15, n = .5 + .5 * Math.sin(x * .55 + s.ph * 1.3) * Math.sin(y * .6 - s.ph) * Math.sin((x + y) * .21 + s.ph * .7); let v = edge > reach ? clamp((edge - reach) * 4, 0, 1) * (.35 + .65 * n) * (.5 + .5 * T) : 0; v = Math.min(1, v * (1 + .5 * A.hatP)); const o = (y * GW + x) * 4; d[o] = d[o + 1] = d[o + 2] = v * 255; d[o + 3] = 255; } c.putImageData(im, 0, 0); }
      if (s.flash > .02) { rays(c, CX, CY, 48, 34 * (1.2 - s.flash * .2), 1.2); c.fillStyle = `rgba(255,255,255,${s.flash})`; disc(c, CX, CY, 4 + 10 * s.flash); } else if (T < .05) { c.fillStyle = 'rgba(255,255,255,.5)'; disc(c, CX, CY, 1.2 + A.pulse); } } },
  { name: 'Motif multiply', use: 0, fit: 'builds with snare rolls that double', group: 'build', trig: 'Rise in energy, quantised to bars', resp: 'One motif becomes 2, 4, 8, 16, 32 as the build climbs, the way snare rolls double. Each copy flickers on hats; the drop collapses them back into one big bloom.',
    init(s) { s.n = 0; s.b = 0; }, update(s) { const lv = Math.min(5, Math.floor(A.tension * 6)); s.n = lv; if (A.release) s.b = 1; s.b *= Math.exp(-A.dt / .5); },
    draw(c, s) { if (s.b > .05 || s.n === 0) { rosette(c, CX, CY, 10, 6 + 14 * s.b, .5 + .5 * s.b, 0, .2); if (s.b > .05) rays(c, CX, CY, 40, 30 * s.b, 1); return; }
      const cols = [1, 2, 2, 4, 4, 8][s.n], rows = [1, 1, 2, 2, 4, 4][s.n], w = GW / cols, h = GH / rows, r = Math.min(w, h) * .42;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const k = ((x * 7 + y * 13 + A.step) % 5) / 5; c.fillStyle = '#fff'; star(c, (x + .5) * w, (y + .5) * h, r * (.65 + .35 * (A.hatP > k ? 1 : .6)), A.beat * .25); } } },
  { name: 'Wind-up spiral', use: 0, fit: 'long tension builds before a drop', group: 'build', trig: 'Rise in energy', resp: 'Spiral arms multiply, wind tighter and spin faster as tension builds, like a spring being wound. On the drop it unwinds into a starburst.',
    init(s) { s.rot = 0; s.un = 0; }, update(s) { const T = A.tension; s.rot += A.dt * (.2 + 7 * T * T); if (A.release) s.un = 1; s.un *= Math.exp(-A.dt / .4); },
    draw(c, s) { const T = A.tension, arms = 2 + Math.round(T * 5), turns = .6 + 1.6 * T + 1.2 * s.un; c.lineWidth = .8 + .5 * T; c.strokeStyle = '#fff';
      for (let a = 0; a < arms; a++) { c.beginPath(); for (let k = 0; k <= 60; k++) { const u = k / 60, ang = a / arms * TAU + s.rot + u * turns * TAU * (1 - s.un) , r = 2 + u * (10 + 18 * Math.max(T, s.un)); k ? c.lineTo(CX + Math.cos(ang) * r, CY + Math.sin(ang) * r) : c.moveTo(CX + Math.cos(ang) * r, CY + Math.sin(ang) * r); } c.stroke(); }
      c.fillStyle = '#fff'; disc(c, CX, CY, 1.5 + 2 * T + 3 * s.un); } },
  { name: 'Rush tunnel', use: 0, fit: "fast builds, drum'n'bass, techno peaks", group: 'build', trig: 'Hit rate + rise in energy', resp: 'Each hit launches a ring from the centre; as the build speeds up the rings come faster and accelerate, so the frame fills and feels like forward motion. Silence on the drop, then one big ring.',
    init(s) { s.r = []; }, update(s) { const T = A.tension; if ((A.hat || A.kick) && T > .05) s.r.push({ z: .05, w: A.kick ? 1.6 : 1 }); if (A.release) { s.r = [{ z: .05, w: 3 }]; } for (const q of s.r) q.z *= Math.exp(A.dt * (1 + 3.5 * T + (q.w > 2 ? 1.5 : 0))); s.r = s.r.filter(q => q.z < 1.3).slice(-40); },
    draw(c, s) { for (const q of s.r) { const r = q.z * 44; ring(c, CX, CY, r, Math.min(1, q.z * 2.5), q.w * (.5 + 1.8 * q.z), 6, q.z * 2, q.z * 3); } c.fillStyle = '#fff'; disc(c, CX, CY, 1 + 2 * A.tension); } },

  /* ---- soft, melodic music: the vine follows the melody ---- */
  { name: 'Melody vine', use: 0, fit: 'slow, soft, atmospheric songs with a long melody line', group: 'soft', trig: 'Sustained, un-percussive sound (low hit rate) + melody notes (dominant pitch)', resp: 'One long line that drifts across the frame: higher notes steer it up, lower notes down. Each new note curls a tendril or unfolds a leaf, so phrases read as a continuous stem. Try the "ambient" signal; on the groove it barely moves.',
    init(s) { s.p = [[2, CY]]; s.h = 0; s.off = 0; s.curls = []; s.side = 1; s.t = 0; },
    update(s) {
      const grow = A.env * (.15 + .85 * A.calm) * 16 * A.dt; s.t += A.dt;
      const tgt = -(A.pitch - .5) * .9 + .2 * Math.sin(s.t * .7);
      s.h = ema(s.h, tgt, .5, A.dt);
      let n = Math.ceil(grow / .5); const ds = n ? grow / n : 0;
      while (n-- > 0) { const [x, y] = s.p[s.p.length - 1]; let h = s.h; if (y < 10) h = Math.min(h, -.25); if (y > GH - 10) h = Math.max(h, .25); s.p.push([x + Math.cos(h) * ds, y + Math.sin(-h) * ds]); }
      if (A.note && A.env > .05 && A.calm > .3) { const [x, y] = s.p[s.p.length - 1]; s.side = -s.side; s.curls.push({ x, y, a: -s.h + s.side * 1.2, side: s.side, g: 0, leaf: Math.random() < .45, size: 6 + 6 * A.env }); }
      for (const q of s.curls) q.g = Math.min(1, q.g + A.dt * 1.4);
      const hx = s.p[s.p.length - 1][0]; s.off = Math.max(s.off, hx - (GW - 16));
      while (s.p.length > 2 && s.p[0][0] < s.off - 2) s.p.shift(); s.curls = s.curls.filter(q => q.x > s.off - 10);
      if (s.p.length > 3000) { s.p = s.p.slice(-1500); }
    },
    draw(c, s) {
      const o = s.off; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.lineWidth = 1.1 + .8 * (1 - A.pitch);
      c.beginPath(); s.p.forEach(([x, y], i) => i ? c.lineTo(x - o, y) : c.moveTo(x - o, y)); c.stroke();
      for (const q of s.curls) { const x = q.x - o; if (q.leaf) { petal(c, x, q.y, q.a, .3, q.size * q.g, q.size * .38 * q.g); c.fillStyle = 'rgba(255,255,255,.22)'; c.fill(); c.lineWidth = .7; c.stroke(); }
        else { c.lineWidth = .7; c.beginPath(); let a = q.a, px = x, py = q.y, k = .18; c.moveTo(px, py); const steps = Math.floor(28 * q.g); for (let i = 0; i < steps; i++) { a += q.side * k; k *= 1.07; px += Math.cos(a) * .55 * q.size / 6; py += Math.sin(a) * .55 * q.size / 6; c.lineTo(px, py); } c.stroke(); } }
      const [hx, hy] = s.p[s.p.length - 1]; c.fillStyle = '#fff'; disc(c, hx - o, hy, 1 + .8 * A.env);
    } },
];

/* ---------------- tiles: tone → dither → hard-edged dots ---------------- */
const BAYER8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
const BAY = new Float32Array(GW * GH); for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) BAY[y * GW + x] = (BAYER8[(y & 7) * 8 + (x & 7)] + .5) / 64;
const TONE = new Float32Array(256); for (let i = 0; i < 256; i++) TONE[i] = Math.pow(i / 255, 1.3);
const spriteCache = new Map();
function sprites(rgb, cp) {
  const bg = BGS[ST.bg], key = rgb.join() + '|' + ST.bg + '|' + cp;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const R = [0, .19, .31, .45], out = [];
  for (let gh = 0; gh < 2; gh++) for (let l = 1; l < 4; l++) {
    const cv = document.createElement('canvas'); cv.width = cv.height = cp; const x = cv.getContext('2d'), im = x.createImageData(cp, cp);
    const col = gh ? rgb.map((v, i) => lerp(v, bg[i], .45)) : rgb;
    for (let py = 0; py < cp; py++) for (let px = 0; px < cp; px++) { const dx = (px + .5) / cp - .5, dy = (py + .5) / cp - .5; if (Math.hypot(dx, dy) < R[l]) { const o = (py * cp + px) * 4; im.data[o] = col[0]; im.data[o + 1] = col[1]; im.data[o + 2] = col[2]; im.data[o + 3] = 255; } }
    x.putImageData(im, 0, 0); out[gh * 4 + l] = cv;
  }
  if (spriteCache.size > 200) spriteCache.clear();
  spriteCache.set(key, out); return out;
}
function quantBayer(t, lv) { for (let i = 0; i < t.length; i++) { const v = t[i] * 3; if (v <= .002) { lv[i] = 0; continue; } const b = Math.floor(v); lv[i] = Math.min(3, b + ((v - b) > BAY[i] ? 1 : 0)); } }
function quantFS(t, lv) { const e = Float32Array.from(t); for (let y = 0; y < GH; y++) { const l2r = !(y & 1), d = l2r ? 1 : -1; for (let k = 0; k < GW; k++) { const x = l2r ? k : GW - 1 - k, i = y * GW + x, o = e[i], on = o >= .5; lv[i] = on ? (t[i] > .7 ? 3 : t[i] > .35 ? 2 : 1) : 0; const er = o - (on ? 1 : 0), xn = x + d; if (xn >= 0 && xn < GW) e[i + d] += er * .4375; if (y + 1 < GH) { const j = i + GW; e[j] += er * .3125; if (x - d >= 0 && x - d < GW) e[j - d] += er * .1875; if (xn >= 0 && xn < GW) e[j + d] += er * .0625; } } } }
class Tile {
  constructor(p, host) {
    this.p = p; this.s = {}; p.init(this.s, this); this.visible = false; this.bay = BAY;
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<canvas></canvas><div class="hd"><b></b><span class="chip ${p.use ? '' : 'idea'}">${p.use ? 'in the tool' : 'idea'}</span></div><dl><dt>trigger</dt><dd></dd><dt>response</dt><dd></dd>${p.fit ? '<dt>best for</dt><dd></dd>' : ''}</dl><div class="smp"><button class="play">▶ sample</button><span></span></div><div class="live"></div>`;
    el.querySelector('b').textContent = p.name; const dd = el.querySelectorAll('dd'); dd[0].textContent = p.trig; dd[1].textContent = p.resp; if (p.fit) dd[2].textContent = p.fit;
    const smp = SAMPLES[p.name]; this.playBtn = el.querySelector('.play');
    if (smp) { el.querySelector('.smp span').textContent = smp.desc; this.playBtn.onclick = () => playSample(this); } else el.querySelector('.smp').remove();
    this.live = el.querySelector('.live'); this.cv = el.querySelector('canvas'); this.ctx = this.cv.getContext('2d');
    this.tone = document.createElement('canvas'); this.tone.width = GW; this.tone.height = GH; this.tc = this.tone.getContext('2d', { willReadFrequently: true });
    this.t = new Float32Array(GW * GH); this.lv = new Uint8Array(GW * GH); host.appendChild(el);
    new IntersectionObserver(es => { this.visible = es[0].isIntersecting; }).observe(el);
  }
  frame(ink) {
    const { p, s } = this; p.update(s, this);
    if (!this.visible) return;
    const c = this.tc; c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, GW, GH); c.globalCompositeOperation = 'lighter';
    p.draw(c, s, this);
    const d = c.getImageData(0, 0, GW, GH).data; for (let i = 0; i < this.t.length; i++) this.t[i] = TONE[d[i * 4]];
    if (p.post) p.post(this.t, s, this);
    const mode = (p.dither && p.dither(s)) || ST.dither;
    mode === 'diffusion' ? quantFS(this.t, this.lv) : quantBayer(this.t, this.lv);
    if (p.postLv) p.postLv(this.lv, s, this);
    // draw
    const w = this.cv.clientWidth; if (!w) return;
    const dpr = Math.min(2, devicePixelRatio || 1), cp = Math.max(2, Math.floor(w * dpr / GW));
    if (this.cv.width !== cp * GW) { this.cv.width = cp * GW; this.cv.height = cp * GH; }
    const col = this.inkHSL ? inkOn(this.inkHSL, ST.bg) : ink, sp = sprites(col, cp), x = this.ctx;
    x.fillStyle = `rgb(${BGS[ST.bg]})`; x.fillRect(0, 0, this.cv.width, this.cv.height);
    for (let i = 0; i < this.lv.length; i++) { const l = this.lv[i]; if (l) x.drawImage(sp[l], (i % GW) * cp, ((i / GW) | 0) * cp); }
  }
}
const tiles = PATTERNS.map(p => new Tile(p, document.getElementById(p.use ? 'gUse' : 'gIdea')));

/* ---------------- controls ---------------- */
function syncBar() {
  document.getElementById('bSim').classList.toggle('on', ST.src === 'sim' && ST.play); document.getElementById('bSim').textContent = ST.play ? 'groove ▶' : 'groove ❚❚';
  document.getElementById('bMic').classList.toggle('on', ST.src === 'mic');
  document.getElementById('bAmb').classList.toggle('on', ST.src === 'ambient');
  for (const t of tiles || []) if (t.playBtn) { const on = SMP.cur && SMP.cur.tile === t; t.playBtn.classList.toggle('on', !!on); t.playBtn.textContent = on ? '■ stop' : '▶ sample'; }
  document.querySelectorAll('[data-bg]').forEach(b => b.classList.toggle('on', +b.dataset.bg === ST.bg));
  document.getElementById('bBay').classList.toggle('on', ST.dither === 'bayer'); document.getElementById('bDif').classList.toggle('on', ST.dither === 'diffusion');
  const r = document.documentElement.style; r.setProperty('--bg', `rgb(${BGS[ST.bg]})`); r.setProperty('--fg', FG[ST.bg]);
  r.setProperty('--dim', ST.bg === 0 ? 'rgba(17,17,17,.55)' : ST.bg === 1 ? 'rgba(237,235,230,.55)' : 'rgba(244,235,208,.7)');
  r.setProperty('--line', ST.bg === 0 ? 'rgba(17,17,17,.2)' : ST.bg === 1 ? 'rgba(237,235,230,.22)' : 'rgba(244,235,208,.35)');
}
document.getElementById('bSim').onclick = () => { if (SMP.cur) { stopSample(false); ST.src = 'sim'; ST.play = true; syncBar(); return; } if (ST.src === 'mic') stopMic(); if (ST.src === 'ambient') { ST.src = 'sim'; ST.play = true; } else ST.play = !ST.play; syncBar(); };
document.getElementById('bAmb').onclick = () => { stopSample(false); if (ST.src === 'mic') stopMic(); ST.src = ST.src === 'ambient' ? 'sim' : 'ambient'; syncBar(); };
document.getElementById('bMic').onclick = () => ST.src === 'mic' ? stopMic() : startMic();
document.querySelectorAll('[data-ev]').forEach(b => b.onclick = () => { manual[b.dataset.ev] = true; });
document.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => { stopSample(false); if (ST.src === 'mic') stopMic(); ST.src = 'sim'; ST.play = true; simBeats = +b.dataset.jump * 4; syncBar(); });
document.querySelectorAll('[data-bg]').forEach(b => b.onclick = () => { ST.bg = +b.dataset.bg; syncBar(); });
document.getElementById('bBay').onclick = () => { ST.dither = 'bayer'; syncBar(); };
document.getElementById('bDif').onclick = () => { ST.dither = 'diffusion'; syncBar(); };
document.getElementById('bpm').oninput = e => { ST.bpm = +e.target.value; document.getElementById('bpmv').textContent = ST.bpm; };
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase();
  if (k === 'k') manual.kick = true; else if (k === 'h') manual.hat = true; else if (k === 'a') manual.accent = true;
  else if (k === ' ') { e.preventDefault(); ST.play = !ST.play; syncBar(); } else if ('123'.includes(k) && k) { ST.bg = +k - 1; syncBar(); }
});

/* ---------------- loop ---------------- */
const defaultInk = keyHSL(4, false); // E major, as in the tool's demo
let last = performance.now();
function loop(now) {
  const dt = clamp((now - last) / 1000, .001, .1); last = now;
  updateSignal(dt, now / 1000);
  const ink = inkOn(defaultInk, ST.bg);
  for (const t of tiles) t.frame(ink);
  document.getElementById('sec').textContent = `${ST.src === 'sim' ? 'groove' : ST.src === 'sample' && SMP.cur ? SMP.cur.tile.p.name : ST.src} · ${A.section}${A.section === 'build' || A.section === 'gap' ? ' ' + Math.round(A.rise * 100) + '%' : ''}`;
  document.getElementById('mEnv').style.width = (A.env * 100) + '%'; document.getElementById('mLow').style.width = (A.low * 100) + '%'; document.getElementById('mHigh').style.width = (A.high * 100) + '%';
  requestAnimationFrame(loop);
}
syncBar(); requestAnimationFrame(loop);
window.__pp = { A, ST, tiles };
