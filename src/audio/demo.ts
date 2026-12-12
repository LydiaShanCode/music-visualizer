/**
 * Built-in demo track: 32-bar cycle = flat intro / build / arching drop / decay.
 * Alternates E major and C minor so the colour rules can be checked.
 */
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const MAJ = [0, 4, 7], MIN = [0, 3, 7];

export class DemoTrack {
  readonly out: GainNode;
  private noise: AudioBuffer;
  private t0: number;
  private stepN = 0;
  private timer: number;

  constructor(private ac: AudioContext, dest: AudioNode[], readonly bpm = 124) {
    this.out = ac.createGain(); this.out.gain.value = 0.7;
    for (const d of dest) this.out.connect(d);
    this.noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.t0 = ac.currentTime + 0.15;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }
  stop() { clearInterval(this.timer); try { this.out.disconnect(); } catch { /* already gone */ } }

  private schedule() {
    const sx = 60 / this.bpm / 4;
    while (this.t0 + this.stepN * sx < this.ac.currentTime + 0.15) { this.step(this.stepN, this.t0 + this.stepN * sx, sx); this.stepN++; }
  }
  private tone(type: OscillatorType, f: number, t: number, dur: number, g: number, cut?: number) {
    const ac = this.ac, o = ac.createOscillator(); o.type = type; o.frequency.value = f;
    const gn = ac.createGain(); gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(g, t + 0.02);
    gn.gain.setTargetAtTime(0, t + dur * 0.75, dur * 0.12);
    let n: AudioNode = o; if (cut) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cut; o.connect(fl); n = fl; }
    n.connect(gn); gn.connect(this.out); o.start(t); o.stop(t + dur + 0.6);
  }
  private kick(t: number, g: number) {
    const ac = this.ac, o = ac.createOscillator(), gn = ac.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    gn.gain.setValueAtTime(g, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(gn); gn.connect(this.out); o.start(t); o.stop(t + 0.4);
  }
  private hat(t: number, g: number, len: number) {
    const ac = this.ac, s = ac.createBufferSource(); s.buffer = this.noise;
    const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const gn = ac.createGain(); gn.gain.setValueAtTime(g, t); gn.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f); f.connect(gn); gn.connect(this.out); s.start(t, Math.random() * 0.5); s.stop(t + len + 0.02);
  }
  private step(i: number, t: number, sx: number) {
    const bar = Math.floor(i / 16), st = i % 16, cyc = Math.floor(bar / 32), b32 = bar % 32, sec = Math.floor(b32 / 8), pos = (b32 % 8) + st / 16;
    const minor = cyc % 2 === 1, root = minor ? 0 : 4;
    let lev: number;
    if (sec === 0) lev = 0.25; else if (sec === 1) lev = 0.05 + 0.95 * Math.pow(pos / 8, 1.7);
    else if (sec === 2) lev = 0.28 + 0.72 * Math.sin(Math.PI * pos / 8); else lev = 0.04 + 0.85 * Math.pow(1 - pos / 8, 1.5);
    if (sec === 1 && b32 % 8 === 7) { if (st % 2 === 0) this.hat(t, 0.03 + 0.2 * (st / 16), 0.1); return; } // pre-drop gap: just a riser
    const prog: [number, number[]][] = minor ? [[0, MIN], [8, MAJ], [5, MIN], [7, MAJ]] : [[0, MAJ], [7, MAJ], [9, MIN], [5, MAJ]];
    const [deg, q] = prog[bar % 4], r = root + deg;
    if (st === 0) {
      for (const iv of q) {
        this.tone('sawtooth', mtof(48 + ((r + iv) % 12)), t, sx * 16, 0.03 * lev, 300 + 1200 * lev);
        this.tone('triangle', mtof(60 + ((r + iv) % 12)), t, sx * 16, 0.05 * (0.3 + lev));
      }
      this.tone('sine', mtof(36 + (r % 12)), t, sx * 16, 0.25 * lev);
    }
    if (sec === 0 && st % 4 === 0) this.tone('triangle', mtof(60 + ((r + q[(st / 4) % 3]) % 12)), t, sx * 3, 0.06);
    if (sec === 1) { const dn = pos < 3 ? 4 : pos < 6 ? 2 : 1; if (st % dn === 0) this.hat(t, 0.3 * lev, 0.04); if (pos > 6 && st % 4 === 0) this.kick(t, 0.6 * lev); }
    if (sec >= 2) { if (st % 4 === 0) this.kick(t, 0.9 * lev); if (st % 4 === 2) this.hat(t, 0.35 * lev, 0.06); }
    if (sec === 2 && st % 2 === 0) this.tone('triangle', mtof(72 + ((r + q[(st / 2) % 3]) % 12)), t, sx * 1.6, 0.07 * lev);
  }
}
