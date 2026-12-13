/*
 * Short synthesized sample tracks, one per pattern: each is written to set off the
 * trigger its tile listens for (kicks, hats, accents, a build and drop, a fade …).
 * All sound is made with Web Audio, so there are no audio files to load.
 */

const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
// chords as MIDI notes
const E = [52, 56, 59, 64], Am = [57, 60, 64, 69], C = [48, 52, 55, 60], F = [53, 57, 60, 65], G = [55, 59, 62, 67], Cm = [48, 51, 55, 60];

/** A tiny drum + synth kit that schedules sounds on one AudioContext into `out`. */
export function makeKit(ac, out) {
  const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const env = (t, g, a, d) => { const n = ac.createGain(); n.gain.setValueAtTime(0.0001, t); n.gain.linearRampToValueAtTime(g, t + a); n.gain.exponentialRampToValueAtTime(0.0001, t + a + d); return n; };
  const noiseSrc = (t, len) => { const s = ac.createBufferSource(); s.buffer = noise; s.start(t, Math.random() * 0.5); s.stop(t + len + 0.05); return s; };
  const filt = (type, f, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const osc = (type, f, t, len) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); o.stop(t + len + 0.1); return o; };
  return {
    kick(t, g = 0.9) {
      const o = ac.createOscillator(), n = ac.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      n.gain.setValueAtTime(g, t); n.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(n).connect(out); o.start(t); o.stop(t + 0.4);
    },
    hat(t, g = 0.3, len = 0.05) { const f = filt('highpass', 7000), n = env(t, g, 0.002, len); noiseSrc(t, len).connect(f).connect(n).connect(out); },
    snare(t, g = 0.4) {
      const f = filt('bandpass', 1800, 0.8), n = env(t, g, 0.002, 0.16); noiseSrc(t, 0.2).connect(f).connect(n).connect(out);
      const o = osc('triangle', 190, t, 0.12), m = env(t, g * 0.5, 0.002, 0.1); o.connect(m).connect(out);
    },
    /** a short, bright, loud chord hit: the "accent" */
    stab(notes, t, g = 0.22) {
      const f = filt('lowpass', 5000), n = env(t, g, 0.003, 0.35); f.connect(n).connect(out);
      for (const m of notes) for (const d of [-7, 7]) { const o = osc('sawtooth', mtof(m + 12), t, 0.4); o.detune.value = d; o.connect(f); }
      this.hat(t, g * 1.2, 0.12);
    },
    /** a sustained chord whose loudness follows `levels` (0..1) across `dur` seconds */
    pad(notes, t, dur, g = 0.08, levels = [1, 1], cut = 1800) {
      const f = filt('lowpass', cut), n = ac.createGain(); f.connect(n).connect(out);
      const curve = Float32Array.from(levels, v => Math.max(0.0001, v * g));
      n.gain.setValueAtTime(0.0001, t); n.gain.setValueCurveAtTime(curve, t + 0.01, Math.max(0.05, dur - 0.05));
      for (const m of notes) for (const [type, oct, d] of [['sawtooth', 0, -6], ['triangle', 12, 5]]) { const o = osc(type, mtof(m + oct), t, dur); o.detune.value = d; o.connect(f); }
      return f;
    },
    /** a chord whose filter opens from f0 to f1 and back: brightness without loudness */
    sweep(notes, t, dur, g, f0, f1) {
      const f = filt('lowpass', f0, 4), n = env(t, g, 0.2, dur);
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur / 2); f.frequency.exponentialRampToValueAtTime(f0, t + dur);
      f.connect(n).connect(out);
      for (const m of notes) osc('sawtooth', mtof(m), t, dur).connect(f);
    },
    bass(m, t, len, g = 0.35) { const f = filt('lowpass', 400), n = env(t, g, 0.01, len); osc('sawtooth', mtof(m), t, len).connect(f).connect(n).connect(out); },
    lead(m, t, len, g = 0.16, type = 'triangle') { const n = env(t, g, 0.02, len); osc(type, mtof(m), t, len).connect(n).connect(out); },
    /** white noise rising in pitch and loudness: the riser before a drop */
    riser(t, dur, g = 0.12) {
      const f = filt('bandpass', 400, 2), n = ac.createGain();
      f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(9000, t + dur);
      n.gain.setValueAtTime(0.0001, t); n.gain.exponentialRampToValueAtTime(g, t + dur);
      noiseSrc(t, dur).connect(f).connect(n).connect(out); n.gain.setValueAtTime(0, t + dur);
    },
  };
}

/* helpers used by the recipes: `b` = seconds per beat, `t` = start time */
const each = (n, fn) => { for (let i = 0; i < n; i++) fn(i); };
const fourFloor = (K, t, b, beats, g = 0.9) => each(beats, i => K.kick(t + i * b, typeof g === 'function' ? g(i) : g));
const offHats = (K, t, b, beats, g = 0.25) => each(beats, i => K.hat(t + (i + 0.5) * b, g));

/** build → short gap → drop, used by all the "energy rise" tiles */
function buildDrop(K, t, b) {
  // 4 bars of build: hats double every bar (4ths → 8ths → 16ths → 32nds), snare roll, riser, kicks from bar 2
  each(4, bar => {
    const t0 = t + bar * 4 * b, div = [1, 2, 4, 8][bar];
    each(4 * div, i => K.hat(t0 + i * b / div, 0.12 + 0.05 * bar));
    if (bar >= 1) fourFloor(K, t0, b, 4, 0.5 + 0.1 * bar);
    if (bar >= 2) each(2 * div, i => K.snare(t0 + i * 2 * b / div, 0.12 + 0.08 * bar));
  });
  K.pad(E, t, 16 * b, 0.07, [0.2, 0.4, 0.7, 1], 900);
  K.riser(t + 8 * b, 8 * b, 0.14);
  // half a bar of near silence, then the drop
  const d = t + 18 * b;
  K.stab(E, d, 0.3);
  fourFloor(K, d, b, 8); offHats(K, d, b, 8, 0.3);
  K.pad(E, d, 8 * b, 0.1, [1, 0.8], 2500);
  each(8, i => K.bass(40, d + i * b, b * 0.8));
  return 26 * b;
}

/*
 * One recipe per tile, keyed by the tile's name. `play(K, t, b)` schedules the sounds
 * and returns the clip length in seconds.
 */
export const SAMPLES = {
  'Kick ripple': { bpm: 124, desc: 'four-on-the-floor kicks over a quiet pad', play(K, t, b) { fourFloor(K, t, b, 16); K.pad(E, t, 16 * b, 0.04); return 16 * b; } },
  'Starburst rays': { bpm: 124, desc: 'kicks under a pad that swells up and back', play(K, t, b) { fourFloor(K, t, b, 16, i => 0.5 + 0.4 * Math.sin(Math.PI * i / 15)); K.pad(E, t, 16 * b, 0.12, [0.1, 0.4, 1, 0.9, 0.3, 0.1]); return 16 * b; } },
  'Petal bloom': { bpm: 110, desc: 'one phrase that rises to a peak and resolves (an arch)', play(K, t, b) { fourFloor(K, t, b, 16, i => 0.3 + 0.6 * Math.sin(Math.PI * i / 15)); K.pad(Am, t, 16 * b, 0.14, [0.05, 0.2, 0.6, 1, 1, 0.6, 0.2, 0.05]); each(8, i => K.lead([69, 72, 76, 79, 81, 79, 76, 72][i], t + i * 2 * b, 2 * b, 0.1)); return 16 * b; } },
  'Vine surge': { bpm: 124, desc: 'kicks, off-beat hats and a chord stab every two bars', play(K, t, b) { fourFloor(K, t, b, 16); offHats(K, t, b, 16); each(2, i => K.stab(E, t + i * 8 * b)); each(4, i => K.snare(t + (i * 4 + 3.75) * b, 0.25)); K.pad(E, t, 16 * b, 0.05, [0.4, 1]); return 16 * b; } },
  'Breathing rings': { bpm: 96, desc: 'a long sustained chord with soft kicks (a flat phrase)', play(K, t, b) { fourFloor(K, t, b, 16, 0.35); K.pad(C, t, 16 * b, 0.12, [0.8, 1, 0.85, 1, 0.9]); return 16 * b; } },
  'Gather → drop burst': { bpm: 124, desc: 'two bars of groove, a one-bar breakdown with a riser, then the drop', play(K, t, b) {
    fourFloor(K, t, b, 8); offHats(K, t, b, 8); K.pad(E, t, 8 * b, 0.08);
    K.riser(t + 8 * b, 4 * b, 0.1); each(4, i => K.hat(t + (8 + i) * b, 0.05));
    const d = t + 12 * b; K.stab(E, d, 0.32); fourFloor(K, d, b, 8); offHats(K, d, b, 8, 0.3); K.pad(E, d, 8 * b, 0.12, [1, 0.8]); each(8, i => K.bass(40, d + i * b, b * 0.8));
    return 20 * b; } },
  'Falling drift': { bpm: 120, desc: 'a loud bar, then everything fades away over four bars', play(K, t, b) { fourFloor(K, t, b, 12, i => Math.max(0.05, 0.9 - i * 0.075)); offHats(K, t, b, 12, 0.2); K.pad(Cm, t, 20 * b, 0.14, [1, 1, 0.7, 0.45, 0.25, 0.1, 0.03]); return 20 * b; } },
  'Ghost thinning': { bpm: 124, desc: 'a new chord every bar, so the phrase keeps turning over', play(K, t, b) { fourFloor(K, t, b, 16); offHats(K, t, b, 16, 0.18); [E, Am, C, G].forEach((ch, i) => { K.pad(ch, t + i * 4 * b, 4 * b, 0.1); K.stab(ch, t + i * 4 * b, 0.15); }); return 16 * b; } },
  'Sparkle accents': { bpm: 118, desc: 'hats and snares only, no kick drum', play(K, t, b) { each(32, i => { if ([1, 3, 5, 6, 7].includes(i % 8)) K.hat(t + i * b / 2, 0.3); }); each(8, i => K.snare(t + (i * 2 + 1) * b, 0.35)); K.pad(F, t, 16 * b, 0.04); return 16 * b; } },
  'High-band dust': { bpm: 124, desc: 'busy 16th-note hats and rising air over a soft pad', play(K, t, b) { each(64, i => K.hat(t + i * b / 4, 0.1 + 0.15 * (i % 4 === 2 ? 1 : 0) + i / 400, 0.03)); K.riser(t, 16 * b, 0.08); K.pad(E, t, 16 * b, 0.05, [1, 1], 1200); return 16 * b; } },
  'Silence static': { bpm: 124, desc: 'two bars of groove, then three seconds of nothing', play(K, t, b) { fourFloor(K, t, b, 8); offHats(K, t, b, 8); K.pad(E, t, 8 * b, 0.08); return 8 * b + 3; } },
  'Key → ink': { bpm: 100, desc: 'chords that move through different keys', play(K, t, b) { fourFloor(K, t, b, 16, 0.5); [E, Cm, G, Am].forEach((ch, i) => K.pad(ch, t + i * 4 * b, 4 * b, 0.12)); return 16 * b; } },
  'Chroma rosette': { bpm: 90, desc: 'four clear chords, arpeggiated (C, F, G, A minor)', play(K, t, b) { [C, F, G, Am].forEach((ch, i) => { K.pad(ch, t + i * 4 * b, 4 * b, 0.1); each(8, k => K.lead(ch[k % 4] + 12, t + i * 4 * b + k * b / 2, b / 2, 0.08)); }); return 16 * b; } },
  'Band lattice': { bpm: 122, desc: 'a deep bassline, a mid pad and top-end hats, each moving separately', play(K, t, b) { each(16, i => K.bass([40, 40, 43, 38][Math.floor(i / 4)], t + i * b, b * 0.9, 0.4)); K.pad(E, t, 16 * b, 0.08, [0.3, 1, 0.4, 1]); each(32, i => K.hat(t + i * b / 2, i % 2 ? 0.25 : 0.1)); return 16 * b; } },
  'Step ring': { bpm: 120, desc: 'a syncopated drum loop, so the step pattern shows', play(K, t, b) { each(4, bar => { const t0 = t + bar * 4 * b; [0, 3, 6, 10, 12].forEach(s => K.kick(t0 + s * b / 4, 0.85)); [2, 6, 10, 14].forEach(s => K.hat(t0 + s * b / 4, 0.3)); K.snare(t0 + 4 * b / 4 * 3, 0.3); }); return 16 * b; } },
  'Echo stamps': { bpm: 100, desc: 'sparse kicks with a chord stab on each bar', play(K, t, b) { each(4, bar => { const t0 = t + bar * 4 * b; K.kick(t0); K.kick(t0 + 2 * b, 0.7); K.stab(bar % 2 ? Am : E, t0, 0.3); }); return 16 * b; } },
  'Brightness horizon': { bpm: 120, desc: 'a chord whose filter opens wide and closes again (a sweep)', play(K, t, b) { K.sweep(E, t, 16 * b, 0.12, 150, 9000); fourFloor(K, t, b, 16, 0.4); return 16 * b; } },
  'Bass terrain': { bpm: 120, desc: 'a rolling eighth-note bassline with kicks', play(K, t, b) { each(32, i => K.bass([40, 40, 52, 40, 43, 43, 55, 38][i % 8], t + i * b / 2, b * 0.45, 0.45)); fourFloor(K, t, b, 16, 0.7); return 16 * b; } },
  'Mandala pen': { bpm: 110, desc: 'a wandering mid-range arpeggio with an occasional kick', play(K, t, b) { const line = [64, 67, 71, 74, 72, 69, 67, 64, 62, 66, 69, 72, 71, 67, 64, 60]; each(32, i => K.lead(line[i % 16], t + i * b / 2, b / 2, 0.12, 'sawtooth')); each(8, i => K.kick(t + i * 2 * b, 0.6)); K.pad(E, t, 16 * b, 0.04); return 16 * b; } },
  'Dithered flash': { bpm: 124, desc: 'groove, a one-bar gap, then a big drop hit', play(K, t, b) { fourFloor(K, t, b, 4); offHats(K, t, b, 4); K.riser(t + 4 * b, 4 * b, 0.1); const d = t + 8 * b; K.stab(E, d, 0.35); K.stab(E, d + 4 * b, 0.3); fourFloor(K, d, b, 8); offHats(K, d, b, 8, 0.3); return 16 * b; } },
  'Tempo orbit': { bpm: 124, desc: 'a steady kick and hat loop to lock the beat clock', play(K, t, b) { fourFloor(K, t, b, 20); offHats(K, t, b, 20); return 20 * b; } },
  'Density flood': { bpm: 128, desc: 'a 4-bar build (hats doubling, snare roll, riser), a short gap, then the drop', play: buildDrop },
  'Motif multiply': { bpm: 128, desc: 'a 4-bar build with doubling hats and snare roll, then the drop', play: buildDrop },
  'Wind-up spiral': { bpm: 128, desc: 'a 4-bar tension build, then the drop', play: buildDrop },
  'Rush tunnel': { bpm: 132, desc: 'a fast build where hits come quicker and quicker, then the drop', play: buildDrop },
  'Melody vine': { bpm: 72, desc: 'a soft pad and a slow melody, no drums', play(K, t, b) {
    K.pad(E, t, 16 * b, 0.06, [0.6, 1, 0.8, 1], 1200);
    const mel = [[76, 2], [78, 1], [80, 1], [83, 3], [81, 1], [80, 2], [76, 2], [75, 1], [76, 3]];
    let at = t; for (const [m, len] of mel) { K.lead(m, at, len * b * 0.95, 0.2, 'sine'); at += len * b; }
    return 16 * b; } },
};
