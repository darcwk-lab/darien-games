// WebAudio 合成音效（无需任何音频文件，离线可用）
export class Sfx {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  muted = false;
  private noiseBuf: AudioBuffer | null = null;

  unlock() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.8;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 1.5;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch { /* no audio */ }
    }
    if (this.ctx && this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }
  private noise(dur: number, type: BiquadFilterType, freq: number, q: number, gain: number, delay = 0, freqEnd?: number) {
    const c = this.ctx; if (!c || !this.master || !this.noiseBuf) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  private tone(dur: number, f0: number, f1: number, gain: number, type: OscillatorType = "sine", delay = 0) {
    const c = this.ctx; if (!c || !this.master) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  gunshot(far = false) {
    const k = far ? 0.45 : 1;
    this.noise(0.08, "highpass", 1200, 0.7, 0.9 * k);
    this.noise(0.5, "lowpass", far ? 900 : 2600, 0.8, 1.0 * k, 0, 200);
    this.tone(0.35, 140, 38, 0.9 * k, "sine");
    this.noise(1.2, "bandpass", 500, 0.5, 0.18 * k, 0.05, 150); // 回声
  }
  whoosh(dur = 1.4) {
    this.noise(dur, "bandpass", 300, 2.5, 0.25, 0, 1800);
  }
  metal() {
    this.noise(0.25, "bandpass", 3200, 3, 0.6);
    [820, 1390, 2210].forEach((f, i) => this.tone(0.6 + i * 0.1, f, f * 0.97, 0.12, "triangle"));
    this.tone(0.2, 180, 60, 0.4);
  }
  glass() {
    for (let i = 0; i < 6; i++) this.noise(0.12 + Math.random() * 0.2, "highpass", 4000 + Math.random() * 3000, 1, 0.35, i * 0.035);
    this.tone(0.5, 2600, 2400, 0.06, "sine", 0.02);
  }
  flesh() {
    this.tone(0.25, 110, 40, 0.9);
    this.noise(0.2, "lowpass", 700, 1, 0.7, 0, 120);
  }
  xray() {
    this.tone(0.6, 300, 90, 0.25, "sawtooth");
    this.noise(0.6, "lowpass", 400, 1, 0.3);
  }
  beep() { this.tone(0.12, 1200, 1200, 0.08, "square"); }
  win() { [523, 659, 784, 1046].forEach((f, i) => this.tone(0.3, f, f, 0.18, "triangle", i * 0.12)); }
  lose() { [392, 330, 262].forEach((f, i) => this.tone(0.4, f, f * 0.98, 0.18, "triangle", i * 0.18)); }
}
