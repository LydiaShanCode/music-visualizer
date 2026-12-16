import type { AudioFrame } from '../core/types';
import { DemoTrack } from './demo';

export type SourceKind = 'none' | 'mic' | 'file' | 'demo';

/**
 * Web Audio front end: owns the context and two analysers, switches between
 * mic / file / demo, and hands the core one AudioFrame per animation frame.
 * Another platform would replace only this file (e.g. an ALSA capture + FFT).
 */
export class AudioInput {
  kind: SourceKind = 'none';
  device = '';
  /** the last mic request was refused (or mics are unavailable here) */
  micBlocked = false;
  onChange: () => void = () => {};
  onHint: (text: string | null) => void = () => {};

  private ac: AudioContext | null = null;
  private an!: AnalyserNode;
  private anF!: AnalyserNode;
  private inGain!: GainNode;
  private src: AudioNode | null = null;
  private mic: MediaStream | null = null;
  private media: HTMLAudioElement | null = null;
  private demo: DemoTrack | null = null;
  private frame!: AudioFrame;
  private td = new Float32Array(2048);
  private fd = new Float32Array(1024);
  private ff = new Float32Array(512);
  private _gain = 1;

  get gain() { return this._gain; }
  set gain(v: number) { this._gain = v; if (this.ac) this.inGain.gain.value = v; }

  private ensure(): AudioContext {
    if (!this.ac) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ac = this.ac = new AC();
      this.an = ac.createAnalyser(); this.an.fftSize = 2048; this.an.smoothingTimeConstant = 0.8;   // spectral features, key
      // a second, unsmoothed analyser for transients: smoothing 0.8 blurs attacks by ~100 ms
      this.anF = ac.createAnalyser(); this.anF.fftSize = 1024; this.anF.smoothingTimeConstant = 0;
      this.inGain = ac.createGain(); this.inGain.gain.value = this._gain; this.inGain.connect(this.an); this.inGain.connect(this.anF);
      this.frame = { sampleRate: ac.sampleRate, timeDomain: this.td, freqDb: this.fd, fastFreqDb: this.ff };
    }
    if (this.ac.state === 'suspended') void this.ac.resume();
    return this.ac;
  }

  /** current analysis, or null when nothing is playing */
  read(): AudioFrame | null {
    if (!this.ac || this.kind === 'none') return null;
    this.an.getFloatTimeDomainData(this.td);
    this.an.getFloatFrequencyData(this.fd);
    this.anF.getFloatFrequencyData(this.ff);
    return this.frame;
  }

  /** browsers suspend audio in background tabs; nudge it back */
  keepAlive() { if (this.ac && this.ac.state === 'suspended' && this.kind !== 'none') void this.ac.resume(); }

  stop() {
    if (this.demo) { this.demo.stop(); this.demo = null; }
    if (this.src) { try { this.src.disconnect(); } catch { /* ignore */ } this.src = null; }
    if (this.mic) { this.mic.getTracks().forEach(t => t.stop()); this.mic = null; }
    if (this.media) { this.media.pause(); this.media = null; }
    this.kind = 'none'; this.onChange();
  }

  async startMic() {
    const ac = this.ensure(); this.stop();
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: this.device ? { exact: this.device } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.src = ac.createMediaStreamSource(this.mic); this.src.connect(this.inGain); // analysed only, never monitored (no feedback)
      this.kind = 'mic'; this.micBlocked = false; this.onHint(null);
      this.mic.getAudioTracks()[0].onended = () => {
        this.onHint('input lost — reconnecting');
        setTimeout(() => { if (this.kind === 'mic') void this.startMic(); }, 1000);
      };
    } catch {
      this.micBlocked = true;
      this.onHint('mic blocked — click again for the demo, or drop an audio file');
    }
    this.onChange();
  }

  /** listen to a stream the page already has (e.g. one request for camera + mic together) */
  useStream(stream: MediaStream) {
    const ac = this.ensure(); this.stop();
    this.mic = stream;
    this.src = ac.createMediaStreamSource(stream); this.src.connect(this.inGain); // analysed only, never played back
    this.kind = 'mic'; this.micBlocked = false; this.onHint(null); this.onChange();
  }

  playFile(file: File) {
    const ac = this.ensure(); this.stop();
    this.media = new Audio(URL.createObjectURL(file)); this.media.loop = true;
    const s = ac.createMediaElementSource(this.media); s.connect(this.inGain); s.connect(ac.destination); this.src = s;
    void this.media.play(); this.kind = 'file'; this.onHint(null); this.onChange();
  }

  startDemo() {
    const ac = this.ensure(); this.stop();
    this.demo = new DemoTrack(ac, [this.inGain, ac.destination]);
    this.kind = 'demo'; this.onHint(null); this.onChange();
  }

  async listDevices(): Promise<MediaDeviceInfo[]> {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); }
    catch { return []; }
  }
}
