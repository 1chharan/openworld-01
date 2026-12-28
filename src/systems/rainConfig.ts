import { GraphicsPreset } from '../types/game';

export interface RainQualityProfile {
  preset: GraphicsPreset;
  maxRainDrops: number;
  streakLengthScale: number;
  streakWidthScale: number;
  puddleEnabled: boolean;
  puddleReflectionStrength: number;
  puddleRipples: boolean;
  tyreSprayEnabled: boolean;
  maxTyreSprayParticles: number;
  windshieldDropletsEnabled: boolean;
  windshieldDetail: number; // 0 (off) .. 1 (full multi-layer rivulets)
}

/**
 * Pure graphics-preset scaling profile for all rain effects.
 * Scales GPU rain streak density, wet-road puddle reflections/ripples,
 * tyre spray particle budgets, and cockpit windshield droplet detail.
 */
export function getRainQualityProfile(preset: GraphicsPreset): RainQualityProfile {
  switch (preset) {
    case 'low':
      return {
        preset: 'low',
        maxRainDrops: 650,
        streakLengthScale: 0.85,
        streakWidthScale: 1.0,
        puddleEnabled: false,
        puddleReflectionStrength: 0.0,
        puddleRipples: false,
        tyreSprayEnabled: false,
        maxTyreSprayParticles: 0,
        windshieldDropletsEnabled: false,
        windshieldDetail: 0.0,
      };
    case 'medium':
      return {
        preset: 'medium',
        maxRainDrops: 1400,
        streakLengthScale: 1.0,
        streakWidthScale: 1.0,
        puddleEnabled: true,
        puddleReflectionStrength: 0.55,
        puddleRipples: false,
        tyreSprayEnabled: true,
        maxTyreSprayParticles: 48,
        windshieldDropletsEnabled: true,
        windshieldDetail: 0.48,
      };
    case 'ultra':
      return {
        preset: 'ultra',
        maxRainDrops: 3800,
        streakLengthScale: 1.32,
        streakWidthScale: 1.08,
        puddleEnabled: true,
        puddleReflectionStrength: 1.0,
        puddleRipples: true,
        tyreSprayEnabled: true,
        maxTyreSprayParticles: 144,
        windshieldDropletsEnabled: true,
        windshieldDetail: 1.0,
      };
    case 'high':
    default:
      return {
        preset: 'high',
        maxRainDrops: 2400,
        streakLengthScale: 1.15,
        streakWidthScale: 1.04,
        puddleEnabled: true,
        puddleReflectionStrength: 0.85,
        puddleRipples: true,
        tyreSprayEnabled: true,
        maxTyreSprayParticles: 96,
        windshieldDropletsEnabled: true,
        windshieldDetail: 0.82,
      };
  }
}

/**
 * Computes active GPU raindrop instance count without reallocating buffers.
 */
export function computeActiveRainDrops(
  maxDrops: number,
  rainAmount: number,
  isSoftwareGl: boolean,
): number {
  const clamped = Math.max(0, Math.min(1, rainAmount));
  if (clamped <= 0.02 || maxDrops <= 0) return 0;
  // Slightly trim max count on CPU SwiftShader while keeping full GPU visual richness
  const cap = isSoftwareGl ? Math.min(maxDrops, 900) : maxDrops;
  return Math.max(1, Math.round(cap * (0.25 + clamped * 0.75)));
}

/**
 * Computes wet-road tyre spray intensity (0..1) based on road wetness, speed, and surface.
 */
export function computeTyreSprayIntensity(
  speedKmh: number,
  roadWetness: number,
  offRoad: boolean,
  inDeepWater: boolean,
  airborne: boolean,
): number {
  if (offRoad || inDeepWater || airborne) return 0;
  if (roadWetness <= 0.22 || speedKmh <= 12) return 0;
  const wetFactor = Math.max(0, Math.min(1, (roadWetness - 0.22) / 0.78));
  const speedFactor = Math.max(0, Math.min(1, (speedKmh - 12) / 95));
  return Math.max(0, Math.min(1, wetFactor * speedFactor));
}

/**
 * Computes subtle rain streak backward tilt multiplier driven by forward vehicle speed.
 */
export function computeRainStreakTilt(speedMs: number): number {
  const clamped = Math.max(0, Math.min(60, Math.abs(speedMs)));
  return clamped * 0.24;
}
