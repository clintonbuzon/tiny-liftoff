/**
 * Procedural Web Audio synthesizer for Tiny Liftoff.
 * Zero external audio assets; unlocks cleanly on first pointer interaction.
 */
export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Continuous engine roar channel
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineSubGain: GainNode | null = null;

  // Continuous wind / re-entry channel
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private muted = false;
  private initialized = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.82, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupContinuousChannels();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = Math.max(-1, Math.min(1, lastOut * 3.4));
      } else {
        data[i] = white * 0.55;
      }
    }
    return buffer;
  }

  private setupContinuousChannels(): void {
    if (!this.ctx || this.initialized) return;
    const ctx = this.ctx;
    this.initialized = true;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.82;
    this.masterGain.connect(ctx.destination);

    // 1. Engine rumble: brown noise through resonant lowpass + sub-bass saw/sine rumble
    const brownBuf = this.createNoiseBuffer(ctx, 2.5, true);
    const engineNoise = ctx.createBufferSource();
    engineNoise.buffer = brownBuf;
    engineNoise.loop = true;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 380;
    this.engineFilter.Q.value = 1.6;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    engineNoise.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    engineNoise.start();

    this.engineSubOsc = ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 46;

    this.engineSubGain = ctx.createGain();
    this.engineSubGain.gain.value = 0;
    this.engineSubOsc.connect(this.engineSubGain);
    this.engineSubGain.connect(this.masterGain);
    this.engineSubOsc.start();

    // 2. Wind / re-entry plasma roar: white/pink noise through bandpass filter
    const whiteBuf = this.createNoiseBuffer(ctx, 2.0, false);
    const windNoise = ctx.createBufferSource();
    windNoise.buffer = whiteBuf;
    windNoise.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 1.1;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;

    windNoise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windNoise.start();
  }

  public updateContinuous(params: {
    throttle: number;
    altitudeMeters: number;
    stage2Active: boolean;
    reentryHeat: number;
    chuteWind: number;
  }): void {
    if (!this.ctx || !this.engineGain || !this.engineFilter || !this.engineSubGain || !this.engineSubOsc || !this.windGain || !this.windFilter) {
      return;
    }
    const now = this.ctx.currentTime;

    // Atmospheric attenuation: thick roaring rumble on pad -> muffled in thin air -> gentle hum in space
    const airDensity = Math.exp(-params.altitudeMeters / 28_000);
    const stageFactor = params.stage2Active ? 0.58 : 1.0;

    const targetEngineGain = params.throttle * stageFactor * (0.14 + 0.42 * airDensity);
    const targetCutoff = params.stage2Active
      ? 240 + 420 * airDensity
      : 210 + 780 * airDensity;
    const targetSub = params.throttle * stageFactor * (0.1 + 0.16 * airDensity);

    this.engineGain.gain.setTargetAtTime(targetEngineGain, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(targetCutoff, now, 0.1);
    this.engineSubGain.gain.setTargetAtTime(targetSub, now, 0.08);
    this.engineSubOsc.frequency.setTargetAtTime(params.stage2Active ? 64 : 44 + params.throttle * 12, now, 0.1);

    // Re-entry plasma roar + calm parachute breeze
    const targetWindGain = Math.min(0.38, params.reentryHeat * 0.34 + params.chuteWind * 0.08);
    const targetWindFreq = params.reentryHeat > 0.05 ? 360 + params.reentryHeat * 680 : 620;
    this.windGain.gain.setTargetAtTime(targetWindGain, now, 0.1);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.12);
  }

  public playCountdownBeep(count: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(count === 1 ? 880 : 660, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.24, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playLiftoffHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [220, 330, 440];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.11, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.68);
    }
  }

  public playStageSeparation(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Mechanical pneumatic clunk
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(165, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    thumpGain.gain.setValueAtTime(0.32, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.22);

    // Pneumatic psssht burst
    const buf = this.createNoiseBuffer(this.ctx, 0.35, false);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1600, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playStage2IgniterWhoosh(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Crisp TEA-TEB hypergolic igniter crack transient
    const crackOsc = this.ctx.createOscillator();
    const crackGain = this.ctx.createGain();
    crackOsc.type = 'sawtooth';
    crackOsc.frequency.setValueAtTime(380, now);
    crackOsc.frequency.exponentialRampToValueAtTime(92, now + 0.11);
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.exponentialRampToValueAtTime(0.22, now + 0.012);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    crackOsc.connect(crackGain);
    crackGain.connect(this.masterGain);
    crackOsc.start(now);
    crackOsc.stop(now + 0.15);

    const crackBuf = this.createNoiseBuffer(this.ctx, 0.14, false);
    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = crackBuf;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(2400, now);
    crackFilter.Q.value = 1.4;
    const crackNoiseGain = this.ctx.createGain();
    crackNoiseGain.gain.setValueAtTime(0.26, now);
    crackNoiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    crackSrc.connect(crackFilter);
    crackFilter.connect(crackNoiseGain);
    crackNoiseGain.connect(this.masterGain);
    crackSrc.start(now);

    // 2. Energetic vacuum engine light-up fwoosh swell
    const whooshBuf = this.createNoiseBuffer(this.ctx, 0.9, false);
    const whooshSrc = this.ctx.createBufferSource();
    whooshSrc.buffer = whooshBuf;
    const whooshFilter = this.ctx.createBiquadFilter();
    whooshFilter.type = 'bandpass';
    whooshFilter.Q.value = 0.95;
    whooshFilter.frequency.setValueAtTime(320, now + 0.02);
    whooshFilter.frequency.exponentialRampToValueAtTime(1480, now + 0.16);
    whooshFilter.frequency.exponentialRampToValueAtTime(460, now + 0.82);
    const whooshGain = this.ctx.createGain();
    whooshGain.gain.setValueAtTime(0.001, now + 0.02);
    whooshGain.gain.exponentialRampToValueAtTime(0.32, now + 0.12);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, now + 0.86);
    whooshSrc.connect(whooshFilter);
    whooshFilter.connect(whooshGain);
    whooshGain.connect(this.masterGain);
    whooshSrc.start(now + 0.02);

    // 3. Warm sub-bass ignition punch
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(132, now + 0.02);
    subOsc.frequency.exponentialRampToValueAtTime(56, now + 0.42);
    subGain.gain.setValueAtTime(0.001, now + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.26, now + 0.06);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now + 0.02);
    subOsc.stop(now + 0.48);
  }

  public playOrbitChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6 sparkle
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.14, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  public playRetroBurst(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const buf = this.createNoiseBuffer(this.ctx, 0.85, false);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playParachuteSnap(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Fabric whoomp-snap
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.25);
    oscGain.gain.setValueAtTime(0.32, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);

    const buf = this.createNoiseBuffer(this.ctx, 0.45, true);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playChuteDisreefSnap(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Crisp reefing-line cutter release snap
    const snapBuf = this.createNoiseBuffer(this.ctx, 0.12, false);
    const snapSrc = this.ctx.createBufferSource();
    snapSrc.buffer = snapBuf;
    const snapFilter = this.ctx.createBiquadFilter();
    snapFilter.type = 'highpass';
    snapFilter.frequency.setValueAtTime(1350, now);
    const snapGain = this.ctx.createGain();
    snapGain.gain.setValueAtTime(0.24, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    snapSrc.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(this.masterGain);
    snapSrc.start(now);

    // 2. Deep satisfying secondary canopy air-catch whoomp
    const thumpOsc = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(118, now + 0.025);
    thumpOsc.frequency.exponentialRampToValueAtTime(38, now + 0.38);
    thumpGain.gain.setValueAtTime(0.001, now + 0.025);
    thumpGain.gain.exponentialRampToValueAtTime(0.38, now + 0.065);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thumpOsc.start(now + 0.025);
    thumpOsc.stop(now + 0.44);

    // 3. Wide billowing triple-canopy fabric rush
    const billowBuf = this.createNoiseBuffer(this.ctx, 0.68, true);
    const billowSrc = this.ctx.createBufferSource();
    billowSrc.buffer = billowBuf;
    const billowFilter = this.ctx.createBiquadFilter();
    billowFilter.type = 'bandpass';
    billowFilter.Q.value = 0.85;
    billowFilter.frequency.setValueAtTime(260, now + 0.03);
    billowFilter.frequency.exponentialRampToValueAtTime(620, now + 0.14);
    billowFilter.frequency.exponentialRampToValueAtTime(210, now + 0.62);
    const billowGain = this.ctx.createGain();
    billowGain.gain.setValueAtTime(0.001, now + 0.03);
    billowGain.gain.exponentialRampToValueAtTime(0.38, now + 0.12);
    billowGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    billowSrc.connect(billowFilter);
    billowFilter.connect(billowGain);
    billowGain.connect(this.masterGain);
    billowSrc.start(now + 0.03);
  }

  public playSplashdownCelebration(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Soft water splash
    const buf = this.createNoiseBuffer(this.ctx, 0.7, false);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.65);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);

    // Joyful 3-note celebration chime
    const notes = [587.33, 783.99, 1174.66]; // D5 G5 D6
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + 0.25 + idx * 0.14;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.64);
    });
  }

  public playRocketTapBoop(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }
}
