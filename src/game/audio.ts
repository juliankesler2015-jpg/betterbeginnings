// Audio engine: all sounds are synthesized with the WebAudio API —
// footsteps, digging, mobs, music, weather. No audio files needed.

import { clamp } from "./math";

export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  sfxGain: GainNode | null = null;
  musicGain: GainNode | null = null;
  ambientGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private listener = { x: 0, y: 0, z: 0, fx: 0, fz: 0 };
  masterVol = 0.8;
  musicVol = 0.5;
  sfxVol = 1;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicBar = 0;
  private night = false;
  private windSrc: AudioBufferSourceNode | null = null;
  private windGain: GainNode | null = null;
  private rainSrc: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private cricketTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  /** Must be called from a user gesture. */
  ensure(): void {
    if (this.started && this.ctx) return;
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.masterVol;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVol;
      this.musicGain.connect(this.master);
      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 1;
      this.ambientGain.connect(this.master);
      // noise buffer
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.started = true;
      this.startAmbientLoops();
      this.musicTimer = setInterval(() => this.musicTick(), 2400);
      this.cricketTimer = setInterval(() => {
        if (this.night && this.ctx) this.chirp();
      }, 3200);
    } catch {
      this.ctx = null;
    }
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.masterVol = master;
    this.musicVol = music;
    this.sfxVol = sfx;
    if (this.master) this.master.gain.value = master;
    if (this.musicGain) this.musicGain.gain.value = music;
    if (this.sfxGain) this.sfxGain.gain.value = sfx;
  }

  setListener(x: number, y: number, z: number, yaw: number): void {
    this.listener.x = x;
    this.listener.y = y;
    this.listener.z = z;
    this.listener.fx = -Math.sin(yaw);
    this.listener.fz = -Math.cos(yaw);
  }

  setNight(night: boolean): void {
    this.night = night;
  }

  private spatial(x: number, y: number, z: number, vol: number): { gain: number; pan: number } {
    const dx = x - this.listener.x;
    const dy = y - this.listener.y;
    const dz = z - this.listener.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const gain = clamp(vol / (1 + d * 0.22), 0.005, 1);
    const rx = this.listener.fz;
    const rz = -this.listener.fx;
    const pan = clamp(((dx * rx + dz * rz) / Math.max(1, d)) * 0.75, -1, 1);
    return { gain, pan };
  }

  private noise(
    dur: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    vol: number,
    out: AudioNode,
    attack = 0.005,
    pan = 0,
    rate = 1,
  ): void {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = rate;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    src.connect(f);
    f.connect(g);
    g.connect(panner);
    panner.connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    out: AudioNode,
    delay = 0,
    pan = 0,
  ): void {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    const t = this.ctx.currentTime + delay;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    o.connect(g);
    g.connect(panner);
    panner.connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Main sound dispatcher. */
  play(name: string, x?: number, y?: number, z?: number, vol = 1): void {
    if (!this.ctx || !this.sfxGain) return;
    let out: AudioNode = this.sfxGain;
    let pan = 0;
    let v = vol;
    if (x !== undefined && y !== undefined && z !== undefined) {
      const s = this.spatial(x, y, z, vol);
      v = s.gain;
      if (v < 0.006) return;
      pan = s.pan;
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(this.sfxGain);
      out = p;
    }
    switch (name) {
      // --- blocks ---
      case "step_grass":
        this.noise(0.09, "bandpass", 700 + Math.random() * 200, 1.2, 0.16 * v, out, 0.003, pan);
        break;
      case "step_stone":
        this.noise(0.07, "bandpass", 1400 + Math.random() * 300, 2, 0.13 * v, out, 0.002, pan);
        break;
      case "step_sand":
        this.noise(0.1, "lowpass", 500, 1, 0.16 * v, out, 0.004, pan);
        break;
      case "step_wood":
        this.noise(0.08, "bandpass", 900, 2, 0.15 * v, out, 0.003, pan);
        this.tone("triangle", 160, 120, 0.06, 0.05 * v, out, 0, pan);
        break;
      case "step_snow":
        this.noise(0.09, "lowpass", 350, 1, 0.14 * v, out, 0.004, pan);
        break;
      case "dig":
        this.noise(0.06, "bandpass", 1100 + Math.random() * 400, 1.5, 0.12 * v, out, 0.002, pan);
        break;
      case "break":
        this.noise(0.18, "bandpass", 900, 1, 0.24 * v, out, 0.003, pan);
        this.noise(0.14, "highpass", 2000, 1, 0.1 * v, out, 0.002, pan);
        break;
      case "place":
        this.tone("sine", 140, 80, 0.09, 0.22 * v, out, 0, pan);
        this.noise(0.06, "lowpass", 700, 1, 0.1 * v, out, 0.003, pan);
        break;
      case "pickup":
        this.tone("sine", 620, 900, 0.09, 0.14 * v, out, 0, pan);
        this.tone("sine", 930, 1250, 0.08, 0.1 * v, out, 0.06, pan);
        break;
      // --- player ---
      case "player_hurt":
        this.tone("sawtooth", 260, 130, 0.18, 0.22 * v, out, 0, pan);
        this.noise(0.1, "bandpass", 500, 1, 0.14 * v, out, 0.003, pan);
        break;
      case "player_die":
        this.tone("sawtooth", 220, 60, 0.9, 0.24 * v, out, 0, pan);
        break;
      case "eat":
        for (let i = 0; i < 3; i++) {
          this.noise(
            0.08,
            "lowpass",
            420 + Math.random() * 180,
            1,
            0.2 * v,
            out,
            0.004,
            pan,
            0.6 + Math.random() * 0.3,
          );
        }
        break;
      case "burp":
        this.tone("sawtooth", 110, 70, 0.3, 0.16 * v, out, 0.5, pan);
        break;
      case "splash":
        this.noise(0.3, "bandpass", 1200, 0.8, 0.25 * v, out, 0.01, pan);
        break;
      case "bow_shoot":
        this.noise(0.14, "highpass", 1500, 1, 0.16 * v, out, 0.004, pan);
        this.tone("triangle", 240, 90, 0.12, 0.12 * v, out, 0, pan);
        break;
      case "bow_hit":
        this.tone("sine", 500, 200, 0.07, 0.16 * v, out, 0, pan);
        this.noise(0.06, "bandpass", 800, 2, 0.12 * v, out, 0.002, pan);
        break;
      case "arrow_hit":
        this.tone("square", 800, 300, 0.04, 0.1 * v, out, 0, pan);
        break;
      case "sword_swing":
        this.noise(0.12, "bandpass", 2400, 0.6, 0.1 * v, out, 0.008, pan);
        break;
      case "tool_break":
        this.noise(0.2, "highpass", 2200, 1, 0.2 * v, out, 0.004, pan);
        this.tone("square", 400, 120, 0.15, 0.12 * v, out, 0.03, pan);
        break;
      case "fizz":
        this.noise(0.5, "highpass", 2500, 0.5, 0.14 * v, out, 0.01, pan);
        break;
      case "click":
        this.tone("square", 900, 700, 0.035, 0.08 * v, out, 0, pan);
        break;
      case "chest_open":
        this.tone("triangle", 220, 320, 0.16, 0.12 * v, out, 0, pan);
        this.noise(0.14, "lowpass", 500, 1, 0.08 * v, out, 0.01, pan);
        break;
      case "level_up":
        this.tone("sine", 520, 520, 0.12, 0.16 * v, out, 0, pan);
        this.tone("sine", 660, 660, 0.12, 0.16 * v, out, 0.12, pan);
        this.tone("sine", 880, 880, 0.2, 0.16 * v, out, 0.24, pan);
        break;
      // --- mobs ---
      case "zombie":
        this.zombieVoice(90, out, pan, v);
        break;
      case "zombie_hurt":
        this.zombieVoice(130, out, pan, v * 1.2, true);
        break;
      case "zombie_death":
        this.zombieVoice(80, out, pan, v * 1.3, false, 1.1);
        break;
      case "skeleton":
        for (let i = 0; i < 4; i++)
          this.noise(0.03, "highpass", 2600, 3, 0.1 * v, out, 0.002, pan, 1.4);
        break;
      case "skeleton_hurt":
        for (let i = 0; i < 6; i++)
          this.noise(0.035, "highpass", 3000, 3, 0.14 * v, out, 0.002, pan, 1.6);
        break;
      case "skeleton_death":
        for (let i = 0; i < 10; i++)
          this.noise(0.04, "highpass", 2200 + i * 100, 3, 0.12 * v, out, 0.002, pan, 1.2);
        break;
      case "spider":
        this.noise(0.25, "highpass", 3200, 2, 0.1 * v, out, 0.02, pan, 0.9);
        break;
      case "spider_hurt":
        this.noise(0.16, "highpass", 3600, 2, 0.16 * v, out, 0.004, pan, 1.3);
        break;
      case "spider_death":
        this.noise(0.4, "highpass", 2600, 2, 0.16 * v, out, 0.01, pan, 0.7);
        break;
      case "creeper_hiss":
        this.noise(0.4, "highpass", 3000, 1, 0.12 * v, out, 0.02, pan);
        break;
      case "creeper_fuse":
        this.noise(1.5, "highpass", 2200, 0.8, 0.2 * v, out, 0.4, pan);
        break;
      case "creeper_hurt":
        this.noise(0.2, "highpass", 2800, 2, 0.15 * v, out, 0.005, pan, 1.2);
        break;
      case "creeper_death":
        this.noise(0.4, "bandpass", 1600, 1, 0.2 * v, out, 0.01, pan, 0.8);
        break;
      case "pig":
        this.tone("square", 320, 210, 0.1, 0.14 * v, out, 0, pan);
        this.tone("square", 340, 220, 0.1, 0.12 * v, out, 0.14, pan);
        break;
      case "pig_hurt":
        this.tone("square", 380, 180, 0.16, 0.18 * v, out, 0, pan);
        break;
      case "sheep":
        this.sheepVoice(480, out, pan, v);
        break;
      case "sheep_hurt":
        this.sheepVoice(560, out, pan, v * 1.2);
        break;
      case "cow":
        this.tone("sawtooth", 190, 140, 0.55, 0.16 * v, out, 0, pan);
        this.tone("sawtooth", 95, 70, 0.55, 0.1 * v, out, 0.05, pan);
        break;
      case "cow_hurt":
        this.tone("sawtooth", 240, 150, 0.3, 0.2 * v, out, 0, pan);
        break;
      case "chicken":
        this.tone("square", 880, 760, 0.07, 0.08 * v, out, 0, pan);
        this.tone("square", 760, 840, 0.07, 0.07 * v, out, 0.1, pan);
        break;
      case "chicken_hurt":
        this.tone("square", 980, 420, 0.14, 0.12 * v, out, 0, pan);
        break;
      case "wolf":
        this.tone("sawtooth", 160, 110, 0.35, 0.14 * v, out, 0, pan);
        this.noise(0.25, "bandpass", 800, 2, 0.1 * v, out, 0.02, pan);
        break;
      case "wolf_hurt":
        this.tone("sawtooth", 220, 140, 0.22, 0.18 * v, out, 0, pan);
        break;
      case "wolf_death":
        this.tone("sawtooth", 180, 70, 0.6, 0.18 * v, out, 0, pan);
        break;
      case "howl":
        this.tone("sine", 380, 520, 0.7, 0.1 * v, out, 0, pan);
        this.tone("sine", 520, 380, 0.6, 0.08 * v, out, 0.75, pan);
        break;
      // --- world ---
      case "explode":
        this.noise(1.2, "lowpass", 900, 0.5, 0.6 * v, out, 0.008, pan, 0.7);
        this.tone("sine", 70, 30, 0.9, 0.5 * v, out, 0, pan);
        this.noise(0.25, "highpass", 2500, 0.5, 0.25 * v, out, 0.002, pan);
        break;
      case "thunder":
        this.noise(2.4, "lowpass", 380, 0.5, 0.55 * v, out, 0.05, pan, 0.5);
        this.noise(0.3, "highpass", 2000, 0.5, 0.2 * v, out, 0.002, pan);
        break;
      case "door":
        this.tone("triangle", 300, 200, 0.12, 0.12 * v, out, 0, pan);
        break;
      case "sizzle":
        this.noise(0.4, "bandpass", 3000, 1, 0.08 * v, out, 0.02, pan);
        break;
      case "hiss_steam":
        this.noise(0.6, "highpass", 1800, 0.6, 0.12 * v, out, 0.03, pan);
        break;
    }
  }

  private zombieVoice(
    base: number,
    out: AudioNode,
    pan: number,
    vol: number,
    short = false,
    dur = 0.7,
  ): void {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = "sawtooth";
    const t = this.ctx.currentTime;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 0.7, t + dur);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = base * 0.08;
    lfo.connect(lfoGain);
    lfoGain.connect(o.frequency);
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 480;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol * 0.2, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + (short ? dur * 0.7 : dur));
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    o.connect(f);
    f.connect(g);
    g.connect(panner);
    panner.connect(out);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.1);
    lfo.stop(t + dur + 0.1);
  }

  private sheepVoice(base: number, out: AudioNode, pan: number, vol: number): void {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = "sawtooth";
    const t = this.ctx.currentTime;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 0.85, t + 0.45);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 9;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = base * 0.06;
    lfo.connect(lfoGain);
    lfoGain.connect(o.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol * 0.14, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    o.connect(g);
    g.connect(panner);
    panner.connect(out);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.6);
    lfo.stop(t + 0.6);
  }

  private chirp(): void {
    if (!this.ctx || !this.sfxGain) return;
    const out = this.sfxGain;
    const times = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < times; i++) {
      this.tone(
        "sine",
        4200 + Math.random() * 600,
        4000,
        0.04,
        0.02,
        out,
        i * 0.09,
        (Math.random() - 0.5) * 1.6,
      );
    }
  }

  // ---- Ambient loops ----

  private startAmbientLoops(): void {
    if (!this.ctx || !this.noiseBuf || !this.ambientGain) return;
    // Wind
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    const wf = this.ctx.createBiquadFilter();
    wf.type = "bandpass";
    wf.frequency.value = 320;
    wf.Q.value = 0.4;
    const wg = this.ctx.createGain();
    wg.gain.value = 0.02;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoG = this.ctx.createGain();
    lfoG.gain.value = 0.012;
    lfo.connect(lfoG);
    lfoG.connect(wg.gain);
    wind.connect(wf);
    wf.connect(wg);
    wg.connect(this.ambientGain);
    wind.start();
    lfo.start();
    this.windSrc = wind;
    this.windGain = wg;
    // Rain (silent until raining)
    const rain = this.ctx.createBufferSource();
    rain.buffer = this.noiseBuf;
    rain.loop = true;
    const rf = this.ctx.createBiquadFilter();
    rf.type = "highpass";
    rf.frequency.value = 1400;
    const rg = this.ctx.createGain();
    rg.gain.value = 0;
    rain.connect(rf);
    rf.connect(rg);
    rg.connect(this.ambientGain);
    rain.start();
    this.rainSrc = rain;
    this.rainGain = rg;
  }

  setRainLevel(level: number): void {
    if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(level * 0.16, this.ctx.currentTime, 1.2);
    }
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(0.02 + level * 0.01, this.ctx.currentTime, 2);
    }
  }

  // ---- Generative music ----

  private musicTick(): void {
    if (!this.ctx || !this.musicGain || this.musicVol <= 0) return;
    const ctx = this.ctx;
    const bar = this.musicBar++;
    const out = this.musicGain;
    // chord progression (semitones from root)
    const dayChords = [
      [0, 4, 7],
      [-3, 2, 5],
      [-5, 0, 4],
      [-1, 4, 7],
    ];
    const nightChords = [
      [0, 3, 7],
      [-4, 0, 3],
      [-7, -3, 0],
      [-2, 3, 7],
    ];
    const root = this.night ? 55 : 65.4; // A1 vs C2
    const chord = (this.night ? nightChords : dayChords)[bar % 4]!;
    const vol = 0.045;
    // Pad
    for (const semi of chord) {
      const f = root * Math.pow(2, semi / 12);
      const o1 = ctx.createOscillator();
      o1.type = "triangle";
      o1.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.type = "triangle";
      o2.frequency.value = f * 1.004;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.9);
      g.gain.linearRampToValueAtTime(0.0001, t + 2.35);
      o1.connect(g);
      o2.connect(g);
      g.connect(out);
      o1.start(t);
      o2.start(t);
      o1.stop(t + 2.4);
      o2.stop(t + 2.4);
    }
    // Sparse melody notes on pentatonic
    const pent = this.night ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    if (Math.random() < 0.65) {
      const n = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) {
        const semi =
          pent[Math.floor(Math.random() * pent.length)]! + (Math.random() < 0.3 ? 12 : 0);
        const f = root * 4 * Math.pow(2, semi / 12);
        const delay = Math.random() * 1.4;
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = f;
        const g = ctx.createGain();
        const t = ctx.currentTime + delay;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.055, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 1.6);
      }
    }
  }

  dispose(): void {
    if (this.musicTimer) clearInterval(this.musicTimer);
    if (this.cricketTimer) clearInterval(this.cricketTimer);
    try {
      this.windSrc?.stop();
      this.rainSrc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.started = false;
  }
}
