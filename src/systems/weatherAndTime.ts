import * as THREE from 'three';
import { TimeOfDayType, WeatherType } from '../types/game';
import { clamp, lerp } from '../world/noise';
import { WorldEnvironment } from '../world/worldBuilder';

export const TIME_PRESET_HOURS: Record<TimeOfDayType, number> = {
  sunrise: 6.2,
  morning: 9.6,
  afternoon: 14.5,
  sunset: 18.4,
  night: 22.8,
};

interface TimePalette {
  top: THREE.Color;
  horizon: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  stars: number;
}

const KEYFRAMES: Array<{ hour: number; p: TimePalette }> = [
  {
    hour: 0,
    p: {
      top: new THREE.Color(0x060b16),
      horizon: new THREE.Color(0x111b2c),
      sunColor: new THREE.Color(0x88a8dc),
      sunIntensity: 0.35,
      hemiSky: new THREE.Color(0x1e2c44),
      hemiGround: new THREE.Color(0x0c1118),
      hemiIntensity: 0.42,
      sunElevationDeg: 28,
      sunAzimuthDeg: 220,
      stars: 0.95,
    },
  },
  {
    hour: 6.2, // Sunrise
    p: {
      top: new THREE.Color(0x2d5488),
      horizon: new THREE.Color(0xf09c6b),
      sunColor: new THREE.Color(0xffb878),
      sunIntensity: 1.55,
      hemiSky: new THREE.Color(0xffc99e),
      hemiGround: new THREE.Color(0x3a342c),
      hemiIntensity: 0.65,
      sunElevationDeg: 10,
      sunAzimuthDeg: 68,
      stars: 0.1,
    },
  },
  {
    hour: 9.6, // Morning (airy sunlit countryside blue sky matching reference atmosphere)
    p: {
      top: new THREE.Color(0x5296ec),
      horizon: new THREE.Color(0xc2e0fb),
      sunColor: new THREE.Color(0xfff4df),
      sunIntensity: 1.75,
      hemiSky: new THREE.Color(0xaed4f8),
      hemiGround: new THREE.Color(0x4a4c32),
      hemiIntensity: 0.78,
      sunElevationDeg: 40,
      sunAzimuthDeg: 118,
      stars: 0.0,
    },
  },
  {
    hour: 14.5, // Afternoon
    p: {
      top: new THREE.Color(0x4a8ee8),
      horizon: new THREE.Color(0xbcdaf8),
      sunColor: new THREE.Color(0xfff7ea),
      sunIntensity: 1.82,
      hemiSky: new THREE.Color(0xaad2f6),
      hemiGround: new THREE.Color(0x4e5034),
      hemiIntensity: 0.8,
      sunElevationDeg: 55,
      sunAzimuthDeg: 185,
      stars: 0.0,
    },
  },
  {
    hour: 18.4, // Sunset
    p: {
      top: new THREE.Color(0x1e335c),
      horizon: new THREE.Color(0xd96e43),
      sunColor: new THREE.Color(0xff8e4a),
      sunIntensity: 1.3,
      hemiSky: new THREE.Color(0xe69568),
      hemiGround: new THREE.Color(0x241d1c),
      hemiIntensity: 0.48,
      sunElevationDeg: 9,
      sunAzimuthDeg: 266,
      stars: 0.16,
    },
  },
  {
    hour: 22.8, // Night
    p: {
      top: new THREE.Color(0x060b16),
      horizon: new THREE.Color(0x121d30),
      sunColor: new THREE.Color(0x90b2e6),
      sunIntensity: 0.36,
      hemiSky: new THREE.Color(0x20314c),
      hemiGround: new THREE.Color(0x0c1118),
      hemiIntensity: 0.44,
      sunElevationDeg: 34,
      sunAzimuthDeg: 240,
      stars: 0.96,
    },
  },
  {
    hour: 24,
    p: {
      top: new THREE.Color(0x060b16),
      horizon: new THREE.Color(0x111b2c),
      sunColor: new THREE.Color(0x88a8dc),
      sunIntensity: 0.35,
      hemiSky: new THREE.Color(0x1e2c44),
      hemiGround: new THREE.Color(0x0c1118),
      hemiIntensity: 0.42,
      sunElevationDeg: 28,
      sunAzimuthDeg: 220,
      stars: 0.95,
    },
  },
];

export interface WeatherAtmosphereTargets {
  fogDensity: number;
  cloudOpacity: number;
  cloudTint: number;
  sunDim: number;
  roadWetness: number; // 0 dry -> 1 soaked
  snowCover: number; // 0 -> 1
  rainAmount: number; // 0 -> 1
  snowParticles: number; // 0 -> 1
  overcastBlend: number; // 0 -> 1
  overcastColor: THREE.Color;
}

const WEATHER_PROFILES: Record<WeatherType, WeatherAtmosphereTargets> = {
  clear: {
    fogDensity: 0.00038,
    cloudOpacity: 0.42,
    cloudTint: 1.0,
    sunDim: 1.0,
    roadWetness: 0.0,
    snowCover: 0.0,
    rainAmount: 0.0,
    snowParticles: 0.0,
    overcastBlend: 0.0,
    overcastColor: new THREE.Color(0xaac4d8),
  },
  cloudy: {
    fogDensity: 0.00105,
    cloudOpacity: 0.85,
    cloudTint: 0.78,
    sunDim: 0.52,
    roadWetness: 0.08,
    snowCover: 0.0,
    rainAmount: 0.0,
    snowParticles: 0.0,
    overcastBlend: 0.55,
    overcastColor: new THREE.Color(0x8a9aa9),
  },
  rain: {
    fogDensity: 0.0021,
    cloudOpacity: 0.92,
    cloudTint: 0.6,
    sunDim: 0.34,
    roadWetness: 0.75,
    snowCover: 0.0,
    rainAmount: 0.65,
    snowParticles: 0.0,
    overcastBlend: 0.72,
    overcastColor: new THREE.Color(0x697886),
  },
  heavy_rain: {
    fogDensity: 0.0034,
    cloudOpacity: 0.96,
    cloudTint: 0.44,
    sunDim: 0.22,
    roadWetness: 1.0,
    snowCover: 0.0,
    rainAmount: 1.0,
    snowParticles: 0.0,
    overcastBlend: 0.86,
    overcastColor: new THREE.Color(0x4c5966),
  },
  fog: {
    fogDensity: 0.0056,
    cloudOpacity: 0.75,
    cloudTint: 0.84,
    sunDim: 0.38,
    roadWetness: 0.25,
    snowCover: 0.0,
    rainAmount: 0.0,
    snowParticles: 0.0,
    overcastBlend: 0.82,
    overcastColor: new THREE.Color(0xa8b4be),
  },
  snow: {
    fogDensity: 0.0028,
    cloudOpacity: 0.88,
    cloudTint: 0.88,
    sunDim: 0.46,
    roadWetness: 0.35,
    snowCover: 1.0,
    rainAmount: 0.0,
    snowParticles: 1.0,
    overcastBlend: 0.76,
    overcastColor: new THREE.Color(0xbac6d3),
  },
};

export function hoursToTimeOfDay(hours: number): TimeOfDayType {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 5.2 && h < 7.8) return 'sunrise';
  if (h >= 7.8 && h < 12.2) return 'morning';
  if (h >= 12.2 && h < 17.0) return 'afternoon';
  if (h >= 17.0 && h < 19.8) return 'sunset';
  return 'night';
}

export class WeatherAndTimeController {
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;
  public fog: THREE.FogExp2;
  public currentHours: number;
  public currentWeather: WeatherType;
  public isNight = false;
  public lightningFlash = 0;

  private snowPoints: THREE.Points;
  private snowMat: THREE.PointsMaterial;
  private snowPositions: Float32Array;

  // Smoothed atmospheric scalars for seamless transitions
  private curFogDensity = 0.00055;
  private curRoadWetness = 0.0;
  private curSnowCover = 0.0;
  private curRainAmount = 0.0;
  private curSnowParticles = 0.0;
  private curOvercast = 0.0;
  private curSunDim = 1.0;
  private curCloudOpacity = 0.48;
  private curCloudTint = 1.0;
  private curOvercastCol = new THREE.Color(0x9ab3c8);
  private nextThunderTimer = 8;

  // Scratch colors to avoid per-frame GC
  private _topCol = new THREE.Color();
  private _horCol = new THREE.Color();
  private _sunCol = new THREE.Color();
  private _hemiSky = new THREE.Color();
  private _hemiGnd = new THREE.Color();
  private _sunDir = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    initialWeather: WeatherType,
    initialTime: TimeOfDayType,
    isSoftwareGl: boolean,
  ) {
    this.currentWeather = initialWeather;
    this.currentHours = TIME_PRESET_HOURS[initialTime];

    this.sunLight = new THREE.DirectionalLight(0xfff4df, 2.2);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 220;
    const d = 62;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    scene.add(this.sunLight, this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x9ecdf5, 0x3f4c36, 0.85);
    scene.add(this.hemiLight);

    this.fog = new THREE.FogExp2(0xb6daf5, 0.00055);
    scene.fog = this.fog;

    // Pooled Zero-GC 3D Snow Particle System (rain is handled by GPU GpuRainStreaks shader)
    const snowCount = 750;
    this.snowPositions = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 70;
      this.snowPositions[i * 3 + 1] = Math.random() * 26;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    this.snowMat = new THREE.PointsMaterial({
      color: 0xf4f8ff,
      size: 0.36,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;
    scene.add(this.snowPoints);

    // Snap initial weather scalars immediately on boot
    this.snapToWeather(initialWeather);
  }

  public snapToWeather(weather: WeatherType) {
    this.currentWeather = weather;
    const p = WEATHER_PROFILES[weather];
    this.curFogDensity = p.fogDensity;
    this.curRoadWetness = p.roadWetness;
    this.curSnowCover = p.snowCover;
    this.curRainAmount = p.rainAmount;
    this.curSnowParticles = p.snowParticles;
    this.curOvercast = p.overcastBlend;
    this.curSunDim = p.sunDim;
    this.curCloudOpacity = p.cloudOpacity;
    this.curCloudTint = p.cloudTint;
    this.curOvercastCol.copy(p.overcastColor);
  }

  public get roadWetness(): number {
    return this.curRoadWetness;
  }

  public get rainAmount(): number {
    return this.curRainAmount;
  }

  public setTimeOfDay(time: TimeOfDayType) {
    this.currentHours = TIME_PRESET_HOURS[time];
  }

  public setWeather(weather: WeatherType) {
    this.currentWeather = weather;
  }

  public setVisibleForGarage(inGarage: boolean) {
    this.sunLight.visible = !inGarage;
    this.hemiLight.visible = !inGarage;
    this.snowPoints.visible = !inGarage && this.curSnowParticles > 0.03;
  }

  public update(
    dt: number,
    elapsed: number,
    world: WorldEnvironment,
    carPos: THREE.Vector3,
    dynamicTimeCycle: boolean,
    viewDistance: number,
    inGarage: boolean,
    onThunder?: () => void,
  ): void {
    if (inGarage) {
      this.setVisibleForGarage(true);
      this.fog.density = 0;
      return;
    }

    if (dynamicTimeCycle) {
      // Smooth scenic 24-hour progression (~1 game hour every 22 seconds)
      this.currentHours = (this.currentHours + dt * (1 / 22)) % 24;
    }

    const target = WEATHER_PROFILES[this.currentWeather];
    const smooth = 1 - Math.exp(-2.2 * dt);

    this.curFogDensity = lerp(this.curFogDensity, target.fogDensity, smooth);
    this.curRoadWetness = lerp(this.curRoadWetness, target.roadWetness, smooth);
    this.curSnowCover = lerp(this.curSnowCover, target.snowCover, smooth);
    this.curRainAmount = lerp(this.curRainAmount, target.rainAmount, smooth);
    this.curSnowParticles = lerp(this.curSnowParticles, target.snowParticles, smooth);
    this.curOvercast = lerp(this.curOvercast, target.overcastBlend, smooth);
    this.curSunDim = lerp(this.curSunDim, target.sunDim, smooth);
    this.curCloudOpacity = lerp(this.curCloudOpacity, target.cloudOpacity, smooth);
    this.curCloudTint = lerp(this.curCloudTint, target.cloudTint, smooth);
    this.curOvercastCol.lerp(target.overcastColor, smooth);

    // Occasional lightning flash & thunder during Heavy Rain
    if (this.currentWeather === 'heavy_rain') {
      this.nextThunderTimer -= dt;
      if (this.nextThunderTimer <= 0) {
        this.lightningFlash = 1.0;
        this.nextThunderTimer = 10 + Math.random() * 14;
        onThunder?.();
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);

    // Interpolate Time-of-Day lighting keyframes
    const h = ((this.currentHours % 24) + 24) % 24;
    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, k1.hour - k0.hour);
    const alpha = clamp((h - k0.hour) / span, 0, 1);

    this._topCol.copy(k0.p.top).lerp(k1.p.top, alpha);
    this._horCol.copy(k0.p.horizon).lerp(k1.p.horizon, alpha);
    this._sunCol.copy(k0.p.sunColor).lerp(k1.p.sunColor, alpha);
    this._hemiSky.copy(k0.p.hemiSky).lerp(k1.p.hemiSky, alpha);
    this._hemiGnd.copy(k0.p.hemiGround).lerp(k1.p.hemiGround, alpha);

    const baseSunInt = lerp(k0.p.sunIntensity, k1.p.sunIntensity, alpha);
    const baseHemiInt = lerp(k0.p.hemiIntensity, k1.p.hemiIntensity, alpha);
    const elevRad = THREE.MathUtils.degToRad(lerp(k0.p.sunElevationDeg, k1.p.sunElevationDeg, alpha));
    const azimRad = THREE.MathUtils.degToRad(lerp(k0.p.sunAzimuthDeg, k1.p.sunAzimuthDeg, alpha));
    const starStrength = lerp(k0.p.stars, k1.p.stars, alpha) * (1 - this.curOvercast * 0.85);

    this.isNight = h < 5.7 || h > 19.6;

    // Blend overcast weather colors respecting night darkness
    const nightDarken = this.isNight ? 0.16 : 1.0;
    const weatherHorizon = this._sunCol.clone().copy(this.curOvercastCol).multiplyScalar(nightDarken);
    const weatherTop = weatherHorizon.clone().multiplyScalar(0.75);

    this._topCol.lerp(weatherTop, this.curOvercast);
    this._horCol.lerp(weatherHorizon, this.curOvercast);

    if (this.lightningFlash > 0.01) {
      this._topCol.lerp(new THREE.Color(0xdbeafe), this.lightningFlash * 0.45);
      this._horCol.lerp(new THREE.Color(0xe0f2fe), this.lightningFlash * 0.4);
    }

    // Update Sky Dome & Fog
    world.skyUniforms.uTopColor.value.copy(this._topCol);
    world.skyUniforms.uHorizonColor.value.copy(this._horCol);
    world.skyUniforms.uBottomColor.value.copy(this._horCol).multiplyScalar(0.68);
    world.skyUniforms.uSunColor.value.copy(this._sunCol);
    world.skyUniforms.uSunIntensity.value = this.isNight ? 0.18 : this.curSunDim;

    this._sunDir.set(
      Math.cos(elevRad) * Math.sin(azimRad),
      Math.sin(elevRad),
      Math.cos(elevRad) * Math.cos(azimRad),
    ).normalize();
    world.skyUniforms.uSunDir.value.copy(this._sunDir);

    // Move shadow-casting sun along with the car for crisp localized shadows
    this.sunLight.visible = true;
    this.hemiLight.visible = true;
    this.sunLight.position.set(
      carPos.x + this._sunDir.x * 115,
      carPos.y + Math.max(25, this._sunDir.y * 115),
      carPos.z + this._sunDir.z * 115,
    );
    this.sunLight.target.position.copy(carPos);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.color.copy(this._sunCol);
    this.sunLight.intensity = baseSunInt * this.curSunDim + this.lightningFlash * 2.2;

    this.hemiLight.color.copy(this._hemiSky).lerp(weatherHorizon, this.curOvercast * 0.65);
    this.hemiLight.groundColor.copy(this._hemiGnd);
    this.hemiLight.intensity = baseHemiInt * lerp(1.0, 0.78, this.curOvercast * 0.4);

    // View distance scales clear fog smoothly across the expanded ~4km natural world
    const viewScale = clamp(1650 / Math.max(650, viewDistance), 0.68, 2.2);
    this.fog.color.copy(this._horCol);
    this.fog.density = this.curFogDensity * viewScale;

    // Stars & Clouds
    world.starMaterial.opacity = starStrength;
    world.starField.visible = starStrength > 0.02;

    if (world.cloudSprites.length > 0) {
      const cloudMat = world.cloudSprites[0].material as THREE.SpriteMaterial;
      cloudMat.opacity = this.curCloudOpacity * (this.isNight ? 0.32 : 1.0);
      const tint = this.curCloudTint * (this.isNight ? 0.3 : 1.0);
      cloudMat.color.setRGB(tint, tint * 0.99, tint * 1.02);
    }

    // Wet road sheen, GPU puddle shader uniforms & terrain snow cover
    world.roadMaterial.roughness = lerp(0.84, 0.26, this.curRoadWetness);
    world.roadMaterial.metalness = lerp(0.06, 0.28, this.curRoadWetness);
    world.bridgeMaterial.roughness = lerp(0.78, 0.28, this.curRoadWetness);
    world.puddleUniforms.uRoadWetness.value = this.curRoadWetness;
    world.puddleUniforms.uRainAmount.value = this.curRainAmount;
    world.puddleUniforms.uTime.value = elapsed;
    world.snowUniform.value = this.curSnowCover;

    // Natural countryside lake blue with subtle sky aerial tint
    for (const wMat of world.waterMaterials) {
      wMat.roughness = lerp(0.16, 0.28, this.curRainAmount);
      wMat.color.setHex(this.isNight ? 0x0b1f34 : 0x2f649c).lerp(this._horCol, 0.14);
      wMat.emissive.setHex(this.isNight ? 0x030d18 : 0x102f54);
      wMat.emissiveIntensity = this.isNight ? 0.1 : lerp(0.28, 0.14, this.curOvercast);
    }

    // Animate Snow Particles around vehicle
    this.snowPoints.visible = this.curSnowParticles > 0.03;
    if (this.snowPoints.visible) {
      this.snowMat.opacity = this.curSnowParticles * 0.82;
      this.snowPoints.position.set(carPos.x, carPos.y, carPos.z);
      const count = this.snowPositions.length / 3;
      for (let i = 0; i < count; i++) {
        let px = this.snowPositions[i * 3] + Math.sin(elapsed * 1.4 + i) * 1.6 * dt;
        let py = this.snowPositions[i * 3 + 1] - 4.2 * dt;
        if (py < -2) {
          py = 22 + Math.random() * 4;
          px = (Math.random() - 0.5) * 70;
          this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 70;
        }
        this.snowPositions[i * 3] = px;
        this.snowPositions[i * 3 + 1] = py;
      }
      (this.snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public dispose() {
    this.snowPoints.geometry.dispose();
    this.snowMat.dispose();
  }
}
