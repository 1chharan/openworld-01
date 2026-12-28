import { VehicleState } from '../physics/vehiclePhysics';
import { AudioSettings, WeatherType } from '../types/game';
import { clamp, lerp } from '../world/noise';
import { getDistanceToNearestLake } from '../world/terrain';

/**
 * 100% procedural Web Audio API sound engine for OpenDrive 3D:
 * - BMW S58 Inline-6 engine harmonics (idle, revving, acceleration, gear shift burble)
 * - Tyre friction / drift squeal & braking hiss
 * - Wind rush, forest ambience & gentle birds, lake water lapping, rain & thunder
 * - Soft optional chill driving ambient pad (Music channel)
 */
export class ProceduralAudioSystem {
  private ctx: AudioContext | null = null;
  private initialized = false;

  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private envGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  // Engine synth nodes
  private oscBase: OscillatorNode | null = null;
  private oscHarm: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineAmp: GainNode | null = null;

  // Tyre / drift noise
  private tyreGain: GainNode | null = null;
  private tyreFilter: BiquadFilterNode | null = null;

  // Environment noise channels
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private waterGain: GainNode | null = null;
  private wadeGain: GainNode | null = null;
  private wadeFilter: BiquadFilterNode | null = null;

  // Ambient music pad
  private padOscs: OscillatorNode[] = [];
  private padGain: GainNode | null = null;

  private lastGear = 0;
  private birdTimer = 3.5;
  private splashCooldown = 0;
  private impactCooldown = 0;
  private settings: AudioSettings;
  private suspendedByPause = false;

  constructor(initialSettings: AudioSettings) {
    this.settings = { ...initialSettings };
  }

  public unlockAndStart() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.suspendedByPause) {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.engineGain = ctx.createGain();
      this.envGain = ctx.createGain();
      this.musicGain = ctx.createGain();

      this.engineGain.connect(this.masterGain);
      this.envGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      // Shared white-noise buffer for tyre, wind, rain, water
      const noiseLen = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const makeNoiseLoop = () => {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        return src;
      };

      // --- 1. BMW S58 Inline-6 Engine Synthesizer ---
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 320;
      this.engineFilter.Q.value = 2.4;

      this.engineAmp = ctx.createGain();
      this.engineAmp.gain.value = 0.08;

      this.oscBase = ctx.createOscillator();
      this.oscBase.type = 'sawtooth';
      this.oscBase.frequency.value = 55;

      this.oscHarm = ctx.createOscillator();
      this.oscHarm.type = 'triangle';
      this.oscHarm.frequency.value = 110;

      this.oscSub = ctx.createOscillator();
      this.oscSub.type = 'sine';
      this.oscSub.frequency.value = 27.5;

      const harmGain = ctx.createGain();
      harmGain.gain.value = 0.45;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.6;

      this.oscBase.connect(this.engineFilter);
      this.oscHarm.connect(harmGain);
      harmGain.connect(this.engineFilter);
      this.oscSub.connect(subGain);
      subGain.connect(this.engineFilter);

      this.engineFilter.connect(this.engineAmp);
      this.engineAmp.connect(this.engineGain);

      this.oscBase.start();
      this.oscHarm.start();
      this.oscSub.start();

      // --- 2. Tyre Friction / Drift Squeal ---
      const tyreSrc = makeNoiseLoop();
      this.tyreFilter = ctx.createBiquadFilter();
      this.tyreFilter.type = 'bandpass';
      this.tyreFilter.frequency.value = 1150;
      this.tyreFilter.Q.value = 5.5;
      this.tyreGain = ctx.createGain();
      this.tyreGain.gain.value = 0;
      tyreSrc.connect(this.tyreFilter);
      this.tyreFilter.connect(this.tyreGain);
      this.tyreGain.connect(this.engineGain);
      tyreSrc.start();

      // --- 3. Wind / Forest Breeze ---
      const windSrc = makeNoiseLoop();
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.value = 280;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.03;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.envGain);
      windSrc.start();

      // --- 4. Rain Patter ---
      const rainSrc = makeNoiseLoop();
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1800;
      rainFilter.Q.value = 0.7;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.envGain);
      rainSrc.start();

      // --- 5. Lake Water Lapping ---
      const waterSrc = makeNoiseLoop();
      const waterFilter = ctx.createBiquadFilter();
      waterFilter.type = 'bandpass';
      waterFilter.frequency.value = 520;
      waterFilter.Q.value = 1.4;
      this.waterGain = ctx.createGain();
      this.waterGain.gain.value = 0;
      waterSrc.connect(waterFilter);
      waterFilter.connect(this.waterGain);
      this.waterGain.connect(this.envGain);
      waterSrc.start();

      // --- 5b. Vehicle Water Wading & Tire Spray ---
      const wadeSrc = makeNoiseLoop();
      this.wadeFilter = ctx.createBiquadFilter();
      this.wadeFilter.type = 'bandpass';
      this.wadeFilter.frequency.value = 880;
      this.wadeFilter.Q.value = 0.85;
      this.wadeGain = ctx.createGain();
      this.wadeGain.gain.value = 0;
      wadeSrc.connect(this.wadeFilter);
      this.wadeFilter.connect(this.wadeGain);
      this.wadeGain.connect(this.envGain);
      wadeSrc.start();

      // --- 6. Calm Original Procedural Ambient Synth Pad (Music) ---
      const chordFreqs = [130.81, 196.0, 246.94, 293.66]; // Cmaj9 peaceful open-road voicing
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 540;
      this.padGain = ctx.createGain();
      this.padGain.gain.value = 0.032;
      padFilter.connect(this.padGain);
      this.padGain.connect(this.musicGain);

      for (const f of chordFreqs) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.connect(padFilter);
        o.start();
        this.padOscs.push(o);
      }

      this.initialized = true;
      this.applySettings(this.settings);
    } catch {
      // AudioContext unavailable or blocked
    }
  }

  public applySettings(s: AudioSettings) {
    this.settings = { ...s };
    if (!this.ctx || !this.masterGain || !this.engineGain || !this.envGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const master = s.muted ? 0 : clamp(s.masterVolume, 0, 1);
    this.masterGain.gain.setTargetAtTime(master, now, 0.05);
    this.engineGain.gain.setTargetAtTime(clamp(s.engineVolume, 0, 1), now, 0.05);
    this.envGain.gain.setTargetAtTime(clamp(s.environmentVolume, 0, 1), now, 0.05);
    this.musicGain.gain.setTargetAtTime(clamp(s.musicVolume, 0, 1), now, 0.05);
  }

  public setPaused(paused: boolean) {
    this.suspendedByPause = paused;
    if (!this.ctx) return;
    if (paused) {
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public playThunder() {
    if (!this.ctx || !this.envGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dur = 2.6;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const env = Math.pow(1 - i / d.length, 1.8);
      d[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(42, now + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.envGain);
    src.start(now);
  }

  public playWaterSplash(intensity = 0.65) {
    if (!this.ctx || !this.envGain || this.ctx.state !== 'running' || this.splashCooldown > 0) return;
    this.splashCooldown = 0.35;
    const now = this.ctx.currentTime;
    const dur = 0.55;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const t = i / d.length;
      const env = Math.sin(Math.min(1, t * 7) * Math.PI * 0.5) * Math.pow(1 - t, 1.5);
      d[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + dur);
    filter.Q.value = 0.9;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(clamp(intensity * 0.28, 0.05, 0.32), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.envGain);
    src.start(now);
  }

  public playBarrierImpact(intensity = 0.5) {
    if (!this.ctx || !this.engineGain || this.ctx.state !== 'running' || this.impactCooldown > 0) return;
    this.impactCooldown = 0.22;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(clamp(intensity * 0.24, 0.04, 0.26), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.engineGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  private playGearShiftBurble() {
    if (!this.ctx || !this.engineGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.engineGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  private playBirdChirp() {
    if (!this.ctx || !this.envGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = 2400 + Math.random() * 900;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.018, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(g);
    g.connect(this.envGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public update(
    dt: number,
    car: VehicleState,
    throttle: number,
    weather: WeatherType,
    isPlaying: boolean,
    isNight: boolean,
  ) {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 1. Engine pitch & growl (BMW inline-6 firing frequency)
    const rpmNorm = clamp((car.rpm - 850) / (7200 - 850), 0, 1);
    const baseFreq = lerp(44, 215, rpmNorm);
    const engineActive = isPlaying ? 1.0 : 0.25;

    this.oscBase?.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.oscHarm?.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.04); // inline-6 3rd harmonic purr
    this.oscSub?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);

    const filterCut = lerp(220, 1650, rpmNorm) + throttle * 420;
    this.engineFilter?.frequency.setTargetAtTime(filterCut, now, 0.05);
    const amp = (lerp(0.045, 0.16, rpmNorm) + throttle * 0.055) * engineActive;
    this.engineAmp?.gain.setTargetAtTime(amp, now, 0.05);

    if (isPlaying && car.gearIndex !== this.lastGear && car.gearIndex > 0 && this.lastGear > 0) {
      this.playGearShiftBurble();
    }
    this.lastGear = car.gearIndex;

    // 2. Tyre friction & drift screech
    const tyreScreech =
      isPlaying && !car.offRoad
        ? clamp(car.driftIntensity * 0.18 + (car.brakingLights && car.speedKmh > 55 ? 0.04 : 0), 0, 0.2)
        : 0;
    this.tyreGain?.gain.setTargetAtTime(tyreScreech, now, 0.05);
    this.tyreFilter?.frequency.setTargetAtTime(lerp(950, 1450, car.driftIntensity), now, 0.05);

    // 3. Wind & ambient breeze
    const speedWind = clamp(car.speedKmh / 200, 0, 1);
    this.windGain?.gain.setTargetAtTime(lerp(0.025, 0.18, speedWind), now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(lerp(240, 920, speedWind), now, 0.08);

    // 4. Rain ambience
    const rainTarget = weather === 'heavy_rain' ? 0.22 : weather === 'rain' ? 0.11 : 0;
    this.rainGain?.gain.setTargetAtTime(rainTarget, now, 0.2);

    this.splashCooldown = Math.max(0, this.splashCooldown - dt);
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);

    // 5. Lake water ambience when close to lakes + active tire wading spray
    const distLake = getDistanceToNearestLake(car.x, car.z);
    const lakeProx = clamp(1 - distLake / 110, 0, 1);
    this.waterGain?.gain.setTargetAtTime(lakeProx * 0.085, now, 0.2);

    const wadeTarget = isPlaying && car.waterDepth > 0.04 ? clamp(car.waterSplashIntensity * 0.24, 0, 0.26) : 0;
    this.wadeGain?.gain.setTargetAtTime(wadeTarget, now, 0.06);
    this.wadeFilter?.frequency.setTargetAtTime(lerp(620, 1420, car.waterSplashIntensity), now, 0.08);
    if (isPlaying && car.waterSplashIntensity > 0.35 && car.speedKmh > 12) {
      this.playWaterSplash(car.waterSplashIntensity);
    }
    if (isPlaying && car.barrierHit && car.collisionImpulse > 0.15) {
      this.playBarrierImpact(car.collisionImpulse);
    }

    // 6. Forest / meadow bird chirps in calm daytime weather
    if (!isNight && weather !== 'rain' && weather !== 'heavy_rain' && weather !== 'snow') {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 3.2 + Math.random() * 5.5;
        if (car.speedKmh < 85) {
          this.playBirdChirp();
        }
      }
    }
  }

  public dispose() {
    try {
      this.oscBase?.stop();
      this.oscHarm?.stop();
      this.oscSub?.stop();
      this.padOscs.forEach((o) => o.stop());
      this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.initialized = false;
  }
}
